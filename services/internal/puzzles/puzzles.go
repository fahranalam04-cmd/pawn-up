// Package puzzles loads the page's puzzle set (src/puzzles.json, format v3), the difficulty tiers
// (src/tiers.json) and, optionally, a verify manifest (JSONL from cmd/verify), and answers queries.
package puzzles

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/rand/v2"
	"os"
	"strconv"
	"strings"
)

// alpha must match ALPHA in src/puzzle.head.js: each character of a puzzle's theme codes is an index into t.
// (It contains a backtick, so it cannot be a raw string literal.)
const alpha = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!#$%&()*+,-./:;<=>?@[]^_`{|}~"

// Puzzle is one decoded puzzle. Moves[0] is the opponent's setup move; the solver plays the odd indices.
type Puzzle struct {
	ID       string   `json:"id"`
	FEN      string   `json:"fen"`
	Moves    []string `json:"moves"`
	Rating   int      `json:"rating"`
	Themes   []string `json:"themes"`
	Game     string   `json:"game,omitempty"`
	GameURL  string   `json:"gameUrl,omitempty"`
	Tier     string   `json:"tier,omitempty"`
	Verified *bool    `json:"verified,omitempty"` // set only when a verify manifest covers this puzzle
	GapCp    *int     `json:"gapCp,omitempty"`    // smallest PV1-PV2 gap over the solver's moves, from the manifest
}

// Tier is a rating band, as in src/tiers.json.
type Tier struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Min   int    `json:"min"`
	Max   int    `json:"max"`
	Blurb string `json:"blurb,omitempty"`
	Count int    `json:"count"`
}

// DefaultTiers are used when no tiers.json is present. They mirror src/tiers.json (a test keeps them in step);
// src/tiers.json, when it exists, replaces them.
var DefaultTiers = []Tier{
	{ID: "starter", Name: "Starter", Min: 0, Max: 899, Blurb: "One- and two-move tactics: 9 in 10 puzzles take one or two of your moves. Spot the single forcing idea, like a fork, a pin or mate in one."},
	{ID: "improver", Name: "Improver", Min: 900, Max: 1199, Blurb: "Short combinations: most puzzles are two moves, and about 1 in 5 runs to three or more. Work out your opponent's replies before you move."},
	{ID: "club", Name: "Club", Min: 1200, Max: 1499, Blurb: "About a third of puzzles need three or more moves, and sacrifices get more common. Hold a short line in your head, even when not every move is a check or capture."},
	{ID: "advanced", Name: "Advanced", Min: 1500, Max: 1799, Blurb: "Three-move lines are almost as common as two-move ones. Calculate accurately, often after a first-move sacrifice or a defensive resource."},
	{ID: "expert", Name: "Expert", Min: 1800, Max: 2099, Blurb: "Usually three moves deep, and 1-move puzzles all but vanish. About 1 in 11 key moves is defensive and 1 in 17 is a quiet move rather than a check or capture."},
	{ID: "master", Name: "Master", Min: 2100, Max: 2399, Blurb: "Two-thirds of puzzles are long lines. About 1 in 10 key moves is quiet and 1 in 7 is defensive: the winning move often isn't a check, capture or threat."},
	{ID: "grandmaster", Name: "Grandmaster", Min: 2400, Max: 2699, Blurb: "Over a third are very long (four or more of your moves). About 1 in 6 key moves is quiet and 1 in 5 is a defensive only-move; mates are rare."},
	{ID: "supergm", Name: "Super-GM", Min: 2700, Max: 3399, Blurb: "Deep, non-forcing calculation, mostly in endgames: nearly half are very long, about 1 in 4 key moves is quiet and 1 in 4 is defensive. The first move rarely looks like a tactic."},
}

type file struct {
	V int                 `json:"v"`
	T []string            `json:"t"`
	P [][]json.RawMessage `json:"p"`
}

// Decode reads a v3 puzzle file: { v:3, t:[theme names], p:[[id, fen, uciMoves, rating, themeCodes, gameId]] }.
func Decode(r io.Reader) ([]Puzzle, error) {
	var f file
	if err := json.NewDecoder(r).Decode(&f); err != nil {
		return nil, fmt.Errorf("puzzles: %w", err)
	}
	if f.V != 3 {
		return nil, fmt.Errorf("puzzles: format v%d, want v3", f.V)
	}
	out := make([]Puzzle, 0, len(f.P))
	for i, row := range f.P {
		if len(row) < 5 {
			return nil, fmt.Errorf("puzzles: row %d has %d fields", i, len(row))
		}
		var p Puzzle
		var moves, codes string
		if err := firstErr(json.Unmarshal(row[0], &p.ID), json.Unmarshal(row[1], &p.FEN), json.Unmarshal(row[2], &moves),
			json.Unmarshal(row[3], &p.Rating), json.Unmarshal(row[4], &codes)); err != nil {
			return nil, fmt.Errorf("puzzles: row %d: %w", i, err)
		}
		if len(row) > 5 {
			_ = json.Unmarshal(row[5], &p.Game)
		}
		p.Moves = strings.Fields(moves)
		if len(p.Moves) < 2 {
			return nil, fmt.Errorf("puzzles: %s has %d moves", p.ID, len(p.Moves))
		}
		for _, c := range codes {
			k := strings.IndexRune(alpha, c)
			if k < 0 || k >= len(f.T) {
				return nil, fmt.Errorf("puzzles: %s: theme code %q out of range", p.ID, c)
			}
			p.Themes = append(p.Themes, f.T[k])
		}
		p.GameURL = gameURL(p)
		out = append(out, p)
	}
	return out, nil
}

func firstErr(errs ...error) error {
	for _, e := range errs {
		if e != nil {
			return e
		}
	}
	return nil
}

// gameURL mirrors gameUrl() in src/puzzle.head.js: the colour and ply follow from the FEN.
func gameURL(p Puzzle) string {
	if p.Game == "" {
		return ""
	}
	if strings.Contains(p.Game, "/") {
		return "https://lichess.org/" + p.Game
	}
	f := strings.Fields(p.FEN)
	if len(f) < 6 {
		return ""
	}
	n, _ := strconv.Atoi(f[5])
	colour, ply := "white", 2*(n-1)+1
	if f[1] == "b" {
		colour, ply = "black", ply+1
	}
	return "https://lichess.org/" + p.Game + "/" + colour + "#" + strconv.Itoa(ply)
}

// LoadTiers reads a tiers file shaped like [{"id","name","min","max","blurb"}]. An empty path or a
// missing file yields DefaultTiers.
func LoadTiers(path string) ([]Tier, error) {
	if path == "" {
		return cloneTiers(DefaultTiers), nil
	}
	b, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return cloneTiers(DefaultTiers), nil
	}
	if err != nil {
		return nil, err
	}
	var t []Tier
	if err := json.Unmarshal(b, &t); err != nil {
		return nil, fmt.Errorf("tiers: %w", err)
	}
	if len(t) == 0 {
		return nil, errors.New("tiers: empty")
	}
	seen := map[string]bool{}
	for _, x := range t {
		if x.ID == "" || x.Min > x.Max || seen[x.ID] {
			return nil, fmt.Errorf("tiers: bad tier %+v", x)
		}
		seen[x.ID] = true
	}
	return t, nil
}

func cloneTiers(t []Tier) []Tier { return append([]Tier(nil), t...) }

// ManifestEntry is the part of a cmd/verify JSONL record the API uses.
type ManifestEntry struct {
	ID       string `json:"id"`
	OK       bool   `json:"ok"`
	MinGapCp *int   `json:"minGapCp"`
}

// LoadManifest reads cmd/verify output. Malformed lines (e.g. a truncated last line) are skipped.
func LoadManifest(path string) (map[string]ManifestEntry, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	m := map[string]ManifestEntry{}
	sc := bufio.NewScanner(f)
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	for sc.Scan() {
		var e ManifestEntry
		if json.Unmarshal(sc.Bytes(), &e) == nil && e.ID != "" {
			m[e.ID] = e
		}
	}
	return m, sc.Err()
}

// Store is an immutable, query-able puzzle set. Safe for concurrent use.
type Store struct {
	puzzles  []Puzzle
	byID     map[string]int
	tiers    []Tier
	verified int
}

// New builds a Store, assigning each puzzle to the first tier containing its rating and attaching manifest results.
func New(ps []Puzzle, tiers []Tier, manifest map[string]ManifestEntry) *Store {
	s := &Store{puzzles: ps, byID: make(map[string]int, len(ps)), tiers: cloneTiers(tiers)}
	for i := range s.tiers {
		s.tiers[i].Count = 0
	}
	for i := range s.puzzles {
		p := &s.puzzles[i]
		s.byID[p.ID] = i
		for j := range s.tiers {
			if p.Rating >= s.tiers[j].Min && p.Rating <= s.tiers[j].Max {
				p.Tier = s.tiers[j].ID
				s.tiers[j].Count++
				break
			}
		}
		if e, ok := manifest[p.ID]; ok {
			v := e.OK
			p.Verified = &v
			p.GapCp = e.MinGapCp
			s.verified++
		}
	}
	return s
}

// Load reads the puzzle file, the tiers file (optional) and the manifest (optional, "" to skip).
func Load(puzzlesPath, tiersPath, manifestPath string) (*Store, error) {
	f, err := os.Open(puzzlesPath)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	ps, err := Decode(bufio.NewReaderSize(f, 1<<20))
	if err != nil {
		return nil, err
	}
	tiers, err := LoadTiers(tiersPath)
	if err != nil {
		return nil, err
	}
	var m map[string]ManifestEntry
	if manifestPath != "" {
		if m, err = LoadManifest(manifestPath); err != nil {
			return nil, err
		}
	}
	return New(ps, tiers, m), nil
}

// Len is the number of puzzles.
func (s *Store) Len() int { return len(s.puzzles) }

// VerifiedCount is the number of puzzles covered by the manifest.
func (s *Store) VerifiedCount() int { return s.verified }

// Tiers returns the tiers with their puzzle counts.
func (s *Store) Tiers() []Tier { return cloneTiers(s.tiers) }

// HasTier reports whether id names a tier.
func (s *Store) HasTier(id string) bool {
	for _, t := range s.tiers {
		if t.ID == id {
			return true
		}
	}
	return false
}

// Get looks a puzzle up by id.
func (s *Store) Get(id string) (Puzzle, bool) {
	i, ok := s.byID[id]
	if !ok {
		return Puzzle{}, false
	}
	return s.puzzles[i], true
}

// All returns the puzzles (shared slice; do not modify).
func (s *Store) All() []Puzzle { return s.puzzles }

// Query filters Random. Zero values match everything.
type Query struct {
	Tier      string
	Theme     string // a Lichess theme name, e.g. "fork", "mateIn2"
	MinRating int
	MaxRating int // 0 = no upper bound
}

// Match reports whether p satisfies q.
func (q Query) Match(p *Puzzle) bool {
	if q.Tier != "" && p.Tier != q.Tier {
		return false
	}
	if p.Rating < q.MinRating || (q.MaxRating > 0 && p.Rating > q.MaxRating) {
		return false
	}
	if q.Theme != "" {
		for _, t := range p.Themes {
			if t == q.Theme {
				return true
			}
		}
		return false
	}
	return true
}

// Random returns a uniformly random puzzle matching q (reservoir sampling over one pass), or false if none match.
func (s *Store) Random(q Query) (Puzzle, bool) {
	pick, n := -1, 0
	for i := range s.puzzles {
		if q.Match(&s.puzzles[i]) {
			n++
			if rand.IntN(n) == 0 {
				pick = i
			}
		}
	}
	if pick < 0 {
		return Puzzle{}, false
	}
	return s.puzzles[pick], true
}
