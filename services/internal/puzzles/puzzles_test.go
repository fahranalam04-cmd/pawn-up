package puzzles

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const fixture = "../../testdata/puzzles.json"

func load(t *testing.T, tiers, manifest string) *Store {
	t.Helper()
	s, err := Load(fixture, tiers, manifest)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestDecodeFixture(t *testing.T) {
	s := load(t, "../../testdata/tiers.json", "")
	if s.Len() != 8 {
		t.Fatalf("len %d", s.Len())
	}
	p, ok := s.Get("2DVeh")
	if !ok {
		t.Fatal("2DVeh missing")
	}
	// values cross-checked against decode()/gameUrl() in src/puzzle.head.js
	if p.Rating != 400 || len(p.Moves) != 2 || strings.Join(p.Themes, ",") != "endgame,hangingPiece,mateIn1,oneMove" ||
		p.GameURL != "https://lichess.org/s3U6k0u2/white#63" || p.Tier != "starter" {
		t.Fatalf("%+v", p)
	}
	if p, _ := s.Get("perIN"); p.GameURL != "https://lichess.org/iGJU7ZBs/black#130" {
		t.Fatalf("black game url %q", p.GameURL)
	}
	counts := map[string]int{}
	for _, t := range s.Tiers() {
		counts[t.ID] = t.Count
	}
	if counts["starter"] != 3 || counts["club"] != 2 || counts["strong"] != 3 {
		t.Fatalf("counts %v", counts)
	}
}

func TestDecodeErrors(t *testing.T) {
	cases := map[string]string{
		"not json":    `{`,
		"v2":          `{"v":2,"t":[],"p":[]}`,
		"short row":   `{"v":3,"t":["a"],"p":[["x","fen"]]}`,
		"bad code":    `{"v":3,"t":["a"],"p":[["x","fen","e2e4 e7e5",500,"5",""]]}`,
		"one move":    `{"v":3,"t":["a"],"p":[["x","fen","e2e4",500,"0",""]]}`,
		"rating type": `{"v":3,"t":["a"],"p":[["x","fen","e2e4 e7e5","500","0",""]]}`,
	}
	for name, in := range cases {
		if _, err := Decode(strings.NewReader(in)); err == nil {
			t.Errorf("%s: want error", name)
		}
	}
}

func TestTiersDefaultAndInvalid(t *testing.T) {
	d, err := LoadTiers(filepath.Join(t.TempDir(), "missing.json"))
	if err != nil || len(d) != len(DefaultTiers) {
		t.Fatalf("missing file should give defaults: %v %d", err, len(d))
	}
	for name, body := range map[string]string{"empty": `[]`, "dup": `[{"id":"a","min":0,"max":1},{"id":"a","min":2,"max":3}]`, "inverted": `[{"id":"a","min":5,"max":1}]`, "json": `{`} {
		p := filepath.Join(t.TempDir(), name+".json")
		os.WriteFile(p, []byte(body), 0o644)
		if _, err := LoadTiers(p); err == nil {
			t.Errorf("%s: want error", name)
		}
	}
}

func TestRandomQueries(t *testing.T) {
	s := load(t, "../../testdata/tiers.json", "")
	tests := []struct {
		name string
		q    Query
		ok   bool
		ids  []string // allowed results
	}{
		{"any", Query{}, true, nil},
		{"tier", Query{Tier: "club"}, true, []string{"i5J4u", "RD5wA"}},
		{"theme", Query{Theme: "mateIn1"}, true, []string{"2DVeh"}},
		{"rating band", Query{MinRating: 1500, MaxRating: 1750}, true, []string{"Dd7Nr", "Dm5Ed"}},
		{"tier+theme", Query{Tier: "strong", Theme: "fork"}, true, []string{"Dm5Ed"}},
		{"none", Query{Tier: "starter", Theme: "skewer"}, false, nil},
		{"unknown tier", Query{Tier: "nope"}, false, nil},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			seen := map[string]bool{}
			for range 50 {
				p, ok := s.Random(tc.q)
				if ok != tc.ok {
					t.Fatalf("ok=%v", ok)
				}
				if !ok {
					return
				}
				seen[p.ID] = true
				if tc.ids != nil && !contains(tc.ids, p.ID) {
					t.Fatalf("got %s, want one of %v", p.ID, tc.ids)
				}
			}
			if tc.ids != nil && len(seen) != len(tc.ids) {
				t.Errorf("50 draws saw %v of %v", seen, tc.ids)
			}
		})
	}
}

func TestManifestAttach(t *testing.T) {
	m := filepath.Join(t.TempDir(), "m.jsonl")
	os.WriteFile(m, []byte(`{"id":"2DVeh","ok":true,"plies":1,"minGapCp":10000,"nodes":5,"sfVersion":"x","reason":"best"}
{"id":"cL21T","ok":false,"plies":2,"minGapCp":12,"reason":"ply 3"}
{"id":"trunc`), 0o644)
	s := load(t, "", m)
	if s.VerifiedCount() != 2 {
		t.Fatalf("verified %d", s.VerifiedCount())
	}
	p, _ := s.Get("2DVeh")
	if p.Verified == nil || !*p.Verified || p.GapCp == nil || *p.GapCp != 10000 {
		t.Fatalf("%+v", p)
	}
	p, _ = s.Get("cL21T")
	if p.Verified == nil || *p.Verified {
		t.Fatalf("%+v", p)
	}
	if p, _ := s.Get("perIN"); p.Verified != nil {
		t.Fatal("uncovered puzzle should have no verified field")
	}
}

// The real data file, if present: every row decodes, ids are unique, mate-in-1 puzzles have exactly 2 moves.
func TestRealPuzzleFile(t *testing.T) {
	path := "../../../src/puzzles.json"
	if _, err := os.Stat(path); err != nil {
		t.Skip("src/puzzles.json not present")
	}
	s, err := Load(path, "../../../src/tiers.json", "")
	if err != nil {
		t.Fatal(err)
	}
	if s.Len() < 1000 {
		t.Fatalf("only %d puzzles", s.Len())
	}
	untiered := 0
	for _, p := range s.All() {
		if len(p.Moves)%2 != 0 {
			t.Errorf("%s: odd move count %d", p.ID, len(p.Moves))
		}
		if contains(p.Themes, "mateIn1") && len(p.Moves) != 2 {
			t.Errorf("%s: mateIn1 with %d moves", p.ID, len(p.Moves))
		}
		if p.Tier == "" {
			untiered++
		}
	}
	if len(s.byID) != s.Len() {
		t.Errorf("duplicate ids: %d unique of %d", len(s.byID), s.Len())
	}
	if untiered > 0 {
		// reported, not failed: the tier ladder is a product decision (src/tiers.json), not a data error
		t.Logf("WARNING: %d puzzles fall outside every tier in src/tiers.json", untiered)
	}
}

func contains(xs []string, x string) bool {
	for _, y := range xs {
		if y == x {
			return true
		}
	}
	return false
}

// The built-in fallback must not drift from the page's src/tiers.json.
func TestDefaultTiersMatchSrcTiers(t *testing.T) {
	const path = "../../../src/tiers.json"
	if _, err := os.Stat(path); err != nil { // LoadTiers would silently fall back to DefaultTiers
		t.Fatal(err)
	}
	got, err := LoadTiers(path)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != len(DefaultTiers) {
		t.Fatalf("src/tiers.json has %d tiers, DefaultTiers %d", len(got), len(DefaultTiers))
	}
	for i := range got {
		if got[i] != DefaultTiers[i] {
			t.Errorf("tier %d: src/tiers.json %+v, DefaultTiers %+v", i, got[i], DefaultTiers[i])
		}
	}
}
