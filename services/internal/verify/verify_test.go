package verify

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/fahranalam04-cmd/pawn-up/services/internal/puzzles"
	"github.com/fahranalam04-cmd/pawn-up/services/internal/uci"
)

// fake answers searches from a script keyed by "moves|searchmoves".
type fake struct {
	script map[string]*uci.Result
	calls  int
}

func (f *fake) Analyze(_ context.Context, r uci.Request) (*uci.Result, error) {
	f.calls++
	k := strings.Join(r.Moves, " ") + "|" + strings.Join(r.SearchMoves, " ")
	if res, ok := f.script[k]; ok {
		return res, nil
	}
	// searchmoves with a move the engine does not know: it searches everything instead (what Stockfish does)
	if res, ok := f.script[strings.Join(r.Moves, " ")+"|"]; ok {
		return res, nil
	}
	return &uci.Result{}, nil
}
func (f *fake) NewGame(context.Context) error { return nil }
func (f *fake) Alive() bool                   { return true }
func (f *fake) Name() string                  { return "Fake 1" }
func (f *fake) Close() error                  { return nil }

func cp(v int) uci.Score   { return uci.Score{CP: v} }
func mate(n int) uci.Score { return uci.Score{Mate: n, IsMate: true} }
func line(k int, s uci.Score, pv ...string) uci.Line {
	return uci.Line{MultiPV: k, Score: s, PV: pv, Nodes: 100}
}
func res(best string, lines ...uci.Line) *uci.Result {
	return &uci.Result{BestMove: best, Lines: lines, Nodes: 100}
}

var pz = puzzles.Puzzle{ID: "t1", FEN: "x", Moves: []string{"a7a6", "b1b2", "a6a5", "c1c2"}}

func TestCheck(t *testing.T) {
	// solver plies: 1 (b1b2) and 3 (c1c2, the final one)
	tests := []struct {
		name   string
		script map[string]*uci.Result
		ok     bool
		reason string // substring
		gap    int
		plies  int
		amb    bool
	}{
		{"best at every ply", map[string]*uci.Result{
			"a7a6|":           res("b1b2", line(1, cp(300), "b1b2"), line(2, cp(50), "h2h3")),
			"a7a6 b1b2 a6a5|": res("c1c2", line(1, mate(1), "c1c2"), line(2, cp(400), "h2h3")),
		}, true, "best", 250, 2, false},
		{"first ply not winning", map[string]*uci.Result{
			"a7a6|": res("b1b2", line(1, cp(100), "b1b2"), line(2, cp(-50), "h2h3")),
		}, false, "ply 1: not winning, best play scores cp 100", 150, 1, false},
		{"best move in an equal position gets no free pass", map[string]*uci.Result{
			"a7a6|": res("b1b2", line(1, cp(0), "b1b2"), line(2, cp(-300), "h2h3")),
		}, false, "not winning", 300, 1, false},
		{"just below the winning line", map[string]*uci.Result{
			"a7a6|": res("b1b2", line(1, cp(149), "b1b2"), line(2, cp(0), "h2h3")),
		}, false, "not winning", 149, 1, false},
		{"later ply stops being winning", map[string]*uci.Result{
			"a7a6|":           res("b1b2", line(1, cp(300), "b1b2"), line(2, cp(50), "h2h3")),
			"a7a6 b1b2 a6a5|": res("c1c2", line(1, cp(20), "c1c2"), line(2, cp(-200), "h2h3")),
		}, false, "ply 3: not winning", 220, 2, false},
		{"later best move keeps a clear edge (cp 143)", map[string]*uci.Result{
			"a7a6|":           res("b1b2", line(1, cp(300), "b1b2"), line(2, cp(50), "h2h3")),
			"a7a6 b1b2 a6a5|": res("c1c2", line(1, cp(143), "c1c2"), line(2, cp(-300), "h2h3")),
		}, true, "best", 250, 2, false},
		{"later best move below the bar (cp 90)", map[string]*uci.Result{
			"a7a6|":           res("b1b2", line(1, cp(300), "b1b2"), line(2, cp(50), "h2h3")),
			"a7a6 b1b2 a6a5|": res("c1c2", line(1, cp(90), "c1c2"), line(2, cp(-300), "h2h3")),
		}, false, "ply 3: not winning", 250, 2, false},
		{"alternative checkmate on the final ply", map[string]*uci.Result{
			"a7a6|":               res("b1b2", line(1, mate(2), "b1b2"), line(2, cp(0), "h2h3")),
			"a7a6 b1b2 a6a5|":     res("d1d2", line(1, mate(1), "d1d2"), line(2, mate(1), "e1e2")),
			"a7a6 b1b2 a6a5|c1c2": res("c1c2", line(1, mate(1), "c1c2")),
		}, true, "checkmate@3", 0, 2, false},
		{"final ply: slower mate fails", map[string]*uci.Result{
			"a7a6|":               res("b1b2", line(1, mate(3), "b1b2"), line(2, cp(0), "h2h3")),
			"a7a6 b1b2 a6a5|":     res("d1d2", line(1, mate(2), "d1d2"), line(2, cp(500), "e1e2")),
			"a7a6 b1b2 a6a5|c1c2": res("c1c2", line(1, mate(3), "c1c2")),
		}, false, "only a checkmate passes", GapCap, 2, false},
		{"mate within N+2 passes", map[string]*uci.Result{
			"a7a6|":           res("h2h3", line(1, mate(2), "h2h3"), line(2, mate(4), "b1b2")),
			"a7a6 b1b2 a6a5|": res("c1c2", line(1, mate(1), "c1c2")),
		}, true, "mate@1", 2, 2, false},
		{"slow mate fails", map[string]*uci.Result{
			"a7a6|": res("h2h3", line(1, mate(2), "h2h3"), line(2, mate(5), "b1b2")),
		}, false, "slow mate", 3, 1, false},
		{"within tolerance while winning", map[string]*uci.Result{
			"a7a6|":           res("h2h3", line(1, cp(320), "h2h3"), line(2, cp(300), "b1b2")),
			"a7a6 b1b2 a6a5|": res("c1c2", line(1, cp(500), "c1c2")),
		}, true, "tolerance@1(-20cp)", 20, 2, true},
		{"within tolerance but no longer winning", map[string]*uci.Result{
			"a7a6|": res("h2h3", line(1, cp(160), "h2h3"), line(2, cp(140), "b1b2")),
		}, false, "not winning after b1b2", 20, 1, true},
		{"outside tolerance fails at ply 1", map[string]*uci.Result{
			"a7a6|":     res("h2h3", line(1, cp(400), "h2h3"), line(2, cp(350), "g2g3")),
			"a7a6|b1b2": res("b1b2", line(1, cp(200), "b1b2")),
		}, false, "ply 1: b1b2 scores cp 200, engine prefers h2h3 at cp 400", 50, 1, false},
		{"illegal solver move", map[string]*uci.Result{
			"a7a6|": res("h2h3", line(1, cp(400), "h2h3"), line(2, cp(350), "g2g3")),
		}, false, "not a legal move", 50, 1, false},
		{"no legal move", map[string]*uci.Result{
			"a7a6|": res("", line(1, mate(0))),
		}, false, "no legal move", GapCap, 1, false},
		{"only legal move gives capped gap", map[string]*uci.Result{
			"a7a6|":           res("b1b2", line(1, cp(300), "b1b2")),
			"a7a6 b1b2 a6a5|": res("c1c2", line(1, mate(3), "c1c2"), line(2, cp(200), "h2h3")),
		}, true, "best", GapCap, 2, false},
		{"ambiguous: an equally good alternative", map[string]*uci.Result{
			"a7a6|":           res("b1b2", line(1, cp(300), "b1b2"), line(2, cp(260), "h2h3")),
			"a7a6 b1b2 a6a5|": res("c1c2", line(1, cp(500), "c1c2"), line(2, cp(100), "h2h3")),
		}, true, "best", 40, 2, true},
		{"not ambiguous at exactly 50cp", map[string]*uci.Result{
			"a7a6|":           res("b1b2", line(1, cp(300), "b1b2"), line(2, cp(250), "h2h3")),
			"a7a6 b1b2 a6a5|": res("c1c2", line(1, cp(500), "c1c2"), line(2, cp(100), "h2h3")),
		}, true, "best", 50, 2, false},
		{"forced mate with equal alternatives is not ambiguous", map[string]*uci.Result{
			"a7a6|":           res("b1b2", line(1, mate(2), "b1b2"), line(2, mate(2), "h2h3")),
			"a7a6 b1b2 a6a5|": res("c1c2", line(1, mate(1), "c1c2"), line(2, mate(1), "h2h3")),
		}, true, "best", 0, 2, false},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			f := &fake{script: tc.script}
			r, err := Check(context.Background(), f, pz, Config{Nodes: 1000, TolCp: 30})
			if err != nil {
				t.Fatal(err)
			}
			if r.OK != tc.ok || !strings.Contains(r.Reason, tc.reason) || r.MinGapCp != tc.gap || r.Plies != tc.plies || r.Ambiguous != tc.amb {
				t.Fatalf("got %+v", r)
			}
			if r.SFVersion != "Fake 1" || r.Nodes == 0 {
				t.Fatalf("meta %+v", r)
			}
		})
	}
}

func TestOpenForAppendRepairsTruncatedLine(t *testing.T) {
	p := filepath.Join(t.TempDir(), "m.jsonl")
	os.WriteFile(p, []byte(`{"id":"a","ok":true}`+"\n"+`{"id":"b","o`), 0o644)
	f, err := OpenForAppend(p)
	if err != nil {
		t.Fatal(err)
	}
	f.WriteString(`{"id":"c","ok":false}` + "\n")
	f.Close()
	recs, _ := ReadManifest(p)
	if len(recs) != 2 || recs[0].ID != "a" || recs[1].ID != "c" {
		t.Fatalf("%+v", recs)
	}
	if recs, err := ReadManifest(filepath.Join(t.TempDir(), "none")); err != nil || recs != nil {
		t.Fatal("missing manifest should be empty")
	}
}

func TestRunAndSummary(t *testing.T) {
	script := map[string]*uci.Result{
		"a7a6|":           res("b1b2", line(1, cp(300), "b1b2"), line(2, cp(50), "h2h3")),
		"a7a6 b1b2 a6a5|": res("c1c2", line(1, mate(1), "c1c2"), line(2, cp(400), "h2h3")),
	}
	pool, err := uci.NewPool(context.Background(), 2, func(context.Context) (uci.Searcher, error) { return &fake{script: script}, nil })
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	var ps []puzzles.Puzzle
	for i, r := range []int{450, 520, 1210, 1390} {
		p := pz
		p.ID, p.Rating = string(rune('a'+i)), r
		ps = append(ps, p)
	}
	ps[3].Moves = []string{"a7a6", "z9z9"} // fails: not legal
	var buf bytes.Buffer
	n := 0
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := Run(ctx, pool, ps, Config{Nodes: 10, TolCp: 30}, 2, &buf, func(done, total int, _ Record) { n = done }); err != nil {
		t.Fatal(err)
	}
	if n != 4 || strings.Count(buf.String(), "\n") != 4 {
		t.Fatalf("wrote %d: %s", n, buf.String())
	}
	path := filepath.Join(t.TempDir(), "m.jsonl")
	os.WriteFile(path, buf.Bytes(), 0o644)
	recs, _ := ReadManifest(path)
	bands, total, reasons := Summarize(recs, ps, 200)
	if len(bands) != 2 || bands[0].Lo != 400 || bands[0].N != 2 || bands[0].Pass != 2 || bands[1].Lo != 1200 || bands[1].Pass != 1 {
		t.Fatalf("bands %+v", bands)
	}
	if total.N != 4 || total.Pass != 3 || total.Clear != 3 || reasons["fail: illegal move"] != 1 {
		t.Fatalf("total %+v reasons %v", total, reasons)
	}
	var out bytes.Buffer
	WriteSummary(&out, bands, total, reasons)
	if !strings.Contains(out.String(), "400-599") || !strings.Contains(out.String(), "75.0%") {
		t.Fatalf("summary:\n%s", out.String())
	}
}

func TestSummaryCountsAmbiguousPerBand(t *testing.T) {
	ps := []puzzles.Puzzle{{ID: "a", Rating: 1500}, {ID: "b", Rating: 1550}, {ID: "c", Rating: 1700}}
	recs := []Record{{ID: "a", OK: true, Ambiguous: true, Reason: "best"}, {ID: "b", OK: false, Reason: "ply 1: not winning, best play scores cp 20"}, {ID: "c", OK: true, Ambiguous: true, Reason: "best"}}
	bands, total, reasons := Summarize(recs, ps, 200)
	if len(bands) != 2 || bands[0].Ambiguous != 1 || bands[1].Ambiguous != 1 || total.Ambiguous != 2 || reasons["fail: not winning"] != 1 {
		t.Fatalf("%+v %+v %v", bands, total, reasons)
	}
	var out bytes.Buffer
	WriteSummary(&out, bands, total, reasons)
	if !strings.Contains(out.String(), "ambiguous") {
		t.Fatal(out.String())
	}
}

// Integration: real Stockfish on the fixture puzzles, gated on STOCKFISH_PATH.
func TestStockfishFixture(t *testing.T) {
	path := os.Getenv("STOCKFISH_PATH")
	if path == "" {
		t.Skip("STOCKFISH_PATH not set")
	}
	s, err := puzzles.Load("../../testdata/puzzles.json", "", "")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Minute)
	defer cancel()
	e, err := uci.Start(ctx, uci.Options{Path: path, Threads: 1, HashMB: 16})
	if err != nil {
		t.Fatal(err)
	}
	defer e.Close()
	for _, p := range s.All() {
		r, err := Check(ctx, e, p, Config{Nodes: 200000, TolCp: 50})
		if err != nil {
			t.Fatal(err)
		}
		t.Logf("%s r=%d ok=%v gap=%d nodes=%d %s", p.ID, p.Rating, r.OK, r.MinGapCp, r.Nodes, r.Reason)
		if p.ID == "2DVeh" && (!r.OK || r.MinGapCp < 1000) { // mate in 1: must pass with a mate-vs-no-mate gap
			t.Errorf("mate-in-1 fixture: %+v", r)
		}
	}
	// negative control: the gate must reject a quiet move when mate in one is on the board
	bad := puzzles.Puzzle{ID: "neg", FEN: "6k1/5ppp/8/7n/8/8/8/R5K1 b - - 0 1", Moves: []string{"h5f4", "a1a2"}}
	if r, err := Check(ctx, e, bad, Config{Nodes: 200000, TolCp: 50}); err != nil || r.OK {
		t.Fatalf("negative control passed: %+v %v", r, err)
	} else {
		t.Logf("negative control: %s", r.Reason)
	}
}
