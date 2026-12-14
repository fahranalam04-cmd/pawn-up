package api

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/fahranalam04-cmd/pawn-up/services/internal/puzzles"
	"github.com/fahranalam04-cmd/pawn-up/services/internal/uci"
)

type fakeEngine struct {
	mu    sync.Mutex
	last  uci.Request
	block chan struct{} // if non-nil, Analyze waits on it (or ctx)
	err   error
	alive int
}

func (f *fakeEngine) Analyze(ctx context.Context, req uci.Request) (*uci.Result, error) {
	f.mu.Lock()
	f.last = req
	f.mu.Unlock()
	if f.block != nil {
		select {
		case <-f.block:
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	if f.err != nil {
		return nil, f.err
	}
	lines := []uci.Line{{MultiPV: 1, Depth: 12, Score: uci.Score{Mate: 1, IsMate: true}, PV: []string{"a1a8"}, Nodes: req.Nodes}}
	if req.MultiPV > 1 {
		lines = append(lines, uci.Line{MultiPV: 2, Depth: 12, Score: uci.Score{CP: 30}, PV: []string{"g1f1"}, Nodes: req.Nodes})
	}
	return &uci.Result{BestMove: "a1a8", Lines: lines, Nodes: req.Nodes}, nil
}
func (f *fakeEngine) Name() string           { return "FakeFish 1" }
func (f *fakeEngine) Stats() (int, int, int) { return 0, f.alive, 2 }

func newServer(t *testing.T, eng Engine, cfg Config) *httptest.Server {
	t.Helper()
	store, err := puzzles.Load("../../testdata/puzzles.json", "../../testdata/tiers.json", "")
	if err != nil {
		t.Fatal(err)
	}
	s := New(store, eng, cfg, slog.New(slog.NewJSONHandler(io.Discard, nil)))
	ts := httptest.NewServer(s.Handler())
	t.Cleanup(ts.Close)
	return ts
}

func do(t *testing.T, method, url, body string) (int, map[string]any, http.Header) {
	t.Helper()
	req, _ := http.NewRequest(method, url, strings.NewReader(body))
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	var m map[string]any
	if strings.HasPrefix(resp.Header.Get("Content-Type"), "application/json") {
		if err := json.Unmarshal(b, &m); err != nil {
			t.Fatalf("%s %s: bad JSON %q", method, url, b)
		}
	}
	return resp.StatusCode, m, resp.Header
}

const mate1 = "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1"

func TestEndpoints(t *testing.T) {
	ts := newServer(t, &fakeEngine{alive: 2}, DefaultConfig)
	tests := []struct {
		name, method, path, body string
		code                     int
		check                    func(t *testing.T, m map[string]any)
	}{
		{"healthz", "GET", "/healthz", "", 200, func(t *testing.T, m map[string]any) { eq(t, m["status"], "ok") }},
		{"readyz", "GET", "/readyz", "", 200, func(t *testing.T, m map[string]any) { eq(t, m["engine"], "FakeFish 1") }},
		{"tiers", "GET", "/v1/tiers", "", 200, func(t *testing.T, m map[string]any) {
			tiers := m["tiers"].([]any)
			eq(t, len(tiers), 3)
			eq(t, tiers[1].(map[string]any)["id"], "club")
			eq(t, tiers[1].(map[string]any)["count"], 2.0)
		}},
		{"random any", "GET", "/v1/puzzles/random", "", 200, func(t *testing.T, m map[string]any) {
			if m["id"] == "" || m["fen"] == "" || len(m["moves"].([]any)) < 2 {
				t.Errorf("%v", m)
			}
		}},
		{"random tier", "GET", "/v1/puzzles/random?tier=club", "", 200, func(t *testing.T, m map[string]any) { eq(t, m["tier"], "club") }},
		{"random theme", "GET", "/v1/puzzles/random?theme=mateIn1", "", 200, func(t *testing.T, m map[string]any) { eq(t, m["id"], "2DVeh") }},
		{"random band", "GET", "/v1/puzzles/random?minRating=1850&maxRating=1950", "", 200, func(t *testing.T, m map[string]any) { eq(t, m["id"], "ZSOUP") }},
		{"random none", "GET", "/v1/puzzles/random?tier=starter&theme=skewer", "", 404, nil},
		{"random bad tier", "GET", "/v1/puzzles/random?tier=nope", "", 400, nil},
		{"random bad rating", "GET", "/v1/puzzles/random?minRating=abc", "", 400, nil},
		{"random inverted", "GET", "/v1/puzzles/random?minRating=1500&maxRating=1000", "", 400, nil},
		{"puzzle by id", "GET", "/v1/puzzles/perIN", "", 200, func(t *testing.T, m map[string]any) {
			eq(t, m["rating"], 900.0)
			eq(t, m["gameUrl"], "https://lichess.org/iGJU7ZBs/black#130")
			if _, ok := m["verified"]; ok {
				t.Error("no manifest loaded, verified should be absent")
			}
		}},
		{"puzzle missing", "GET", "/v1/puzzles/zzzzz", "", 404, nil},
		{"wrong method", "POST", "/v1/tiers", "", 405, nil},
		{"unknown route", "GET", "/v2/nothing", "", 404, nil},
		{"analyze", "POST", "/v1/analyze", `{"fen":"` + mate1 + `","multipv":2,"nodes":100000}`, 200, func(t *testing.T, m map[string]any) {
			eq(t, m["bestmove"], "a1a8")
			lines := m["lines"].([]any)
			eq(t, len(lines), 2)
			eq(t, lines[0].(map[string]any)["mate"], 1.0)
			eq(t, lines[1].(map[string]any)["scoreCp"], 30.0)
		}},
		{"analyze defaults", "POST", "/v1/analyze", `{"fen":"6k1/5ppp/8/8/8/8/8/R5K1 w - -"}`, 200, func(t *testing.T, m map[string]any) {
			eq(t, m["fen"], mate1)
			eq(t, m["nodes"], float64(DefaultConfig.DefaultNodes))
		}},
		{"analyze bad fen", "POST", "/v1/analyze", `{"fen":"8/8/8 w - - 0 1"}`, 400, nil},
		{"analyze no kings", "POST", "/v1/analyze", `{"fen":"8/8/8/8/8/8/8/8 w - - 0 1"}`, 400, nil},
		{"analyze multipv 4", "POST", "/v1/analyze", `{"fen":"` + mate1 + `","multipv":4}`, 400, nil},
		{"analyze nodes too many", "POST", "/v1/analyze", `{"fen":"` + mate1 + `","nodes":2000001}`, 400, nil},
		{"analyze negative nodes", "POST", "/v1/analyze", `{"fen":"` + mate1 + `","nodes":-5}`, 400, nil},
		{"analyze unknown field", "POST", "/v1/analyze", `{"fen":"` + mate1 + `","depth":30}`, 400, nil},
		{"analyze not json", "POST", "/v1/analyze", `fen=x`, 400, nil},
		{"analyze huge body", "POST", "/v1/analyze", `{"fen":"` + strings.Repeat("8", 5000) + `"}`, 400, nil},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			code, m, _ := do(t, tc.method, ts.URL+tc.path, tc.body)
			if code != tc.code {
				t.Fatalf("status %d want %d: %v", code, tc.code, m)
			}
			if tc.check != nil {
				tc.check(t, m)
			}
		})
	}
}

func TestReadyz(t *testing.T) {
	tests := []struct {
		name string
		eng  Engine
		code int
	}{
		{"no engine", nil, 503},
		{"engines dead", &fakeEngine{alive: 0}, 503},
		{"ready", &fakeEngine{alive: 1}, 200},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			ts := newServer(t, tc.eng, DefaultConfig)
			if code, m, _ := do(t, "GET", ts.URL+"/readyz", ""); code != tc.code {
				t.Fatalf("%d %v", code, m)
			}
		})
	}
	if code, _, _ := do(t, "POST", newServer(t, nil, DefaultConfig).URL+"/v1/analyze", `{"fen":"`+mate1+`"}`); code != 503 {
		t.Fatalf("analyze without engine: %d", code)
	}
}

func TestAnalyzeSaturationTimeoutAndErrors(t *testing.T) {
	eng := &fakeEngine{alive: 2, block: make(chan struct{})}
	cfg := DefaultConfig
	cfg.MaxInFlight = 2
	cfg.AnalyzeTimeout = 2 * time.Second
	ts := newServer(t, eng, cfg)
	body := `{"fen":"` + mate1 + `"}`
	var wg sync.WaitGroup
	codes := make([]int, 2)
	for i := range 2 {
		wg.Add(1)
		go func() { defer wg.Done(); codes[i], _, _ = do(t, "POST", ts.URL+"/v1/analyze", body) }()
	}
	// wait until both are admitted, then a third must be rejected
	deadline := time.Now().Add(2 * time.Second)
	for {
		_, _, _ = do(t, "GET", ts.URL+"/healthz", "")
		if m := metric(t, ts.URL, "pawnup_analyze_in_flight"); m == "2" || time.Now().After(deadline) {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	code, _, h := do(t, "POST", ts.URL+"/v1/analyze", body)
	if code != 429 || h.Get("Retry-After") == "" {
		t.Fatalf("third request: %d", code)
	}
	close(eng.block)
	wg.Wait()
	if codes[0] != 200 || codes[1] != 200 {
		t.Fatalf("admitted requests: %v", codes)
	}
	if got := metric(t, ts.URL, "pawnup_analyze_rejected_total"); got != "1" {
		t.Fatalf("rejected metric %q", got)
	}
	if got := metric(t, ts.URL, `pawnup_http_requests_total{code="429",method="POST",route="POST /v1/analyze"}`); got != "1" {
		t.Fatalf("429 request metric %q", got)
	}
	if got := metric(t, ts.URL, `pawnup_http_requests_total{code="404",method="GET",route="unmatched"}`); got != "" {
		t.Fatalf("unexpected unmatched metric %q", got)
	}

	// timeout
	slow := &fakeEngine{alive: 1, block: make(chan struct{})}
	cfg.AnalyzeTimeout = 50 * time.Millisecond
	if code, _, _ := do(t, "POST", newServer(t, slow, cfg).URL+"/v1/analyze", body); code != 504 {
		t.Fatalf("timeout: %d", code)
	}
	// engine failure
	broken := &fakeEngine{alive: 1, err: uci.ErrDead}
	if code, _, _ := do(t, "POST", newServer(t, broken, cfg).URL+"/v1/analyze", body); code != 502 {
		t.Fatalf("engine error: %d", code)
	}
}

// metric returns the value of the first exposition line starting with name followed by a space or "{".
func metric(t *testing.T, base, name string) string {
	t.Helper()
	resp, err := http.Get(base + "/metrics")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	for _, l := range strings.Split(string(b), "\n") {
		if rest, ok := strings.CutPrefix(l, name+" "); ok {
			return rest
		}
	}
	return ""
}

func eq(t *testing.T, got, want any) {
	t.Helper()
	if got != want {
		t.Errorf("got %v (%T), want %v (%T)", got, got, want, want)
	}
}

// Integration: the real pool behind the real handler, gated on STOCKFISH_PATH.
func TestStockfishAnalyze(t *testing.T) {
	path := os.Getenv("STOCKFISH_PATH")
	if path == "" {
		t.Skip("STOCKFISH_PATH not set")
	}
	pool, err := uci.NewPool(context.Background(), 1, func(ctx context.Context) (uci.Searcher, error) {
		return uci.Start(ctx, uci.Options{Path: path, Threads: 1, HashMB: 16})
	})
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	ts := newServer(t, PoolEngine{pool}, DefaultConfig)
	code, m, _ := do(t, "POST", ts.URL+"/v1/analyze", `{"fen":"`+mate1+`","multipv":2,"nodes":200000}`)
	if code != 200 || m["bestmove"] != "a1a8" {
		t.Fatalf("%d %v", code, m)
	}
	if !strings.HasPrefix(m["engine"].(string), "Stockfish") {
		t.Errorf("engine %v", m["engine"])
	}
}

// Illegal-but-well-shaped FENs used to crash Stockfish; they must be refused before reaching the pool.
func TestStockfishRejectsCrashFENs(t *testing.T) {
	path := os.Getenv("STOCKFISH_PATH")
	if path == "" {
		t.Skip("STOCKFISH_PATH not set")
	}
	pool, err := uci.NewPool(context.Background(), 1, func(ctx context.Context) (uci.Searcher, error) {
		return uci.Start(ctx, uci.Options{Path: path, Threads: 1, HashMB: 16})
	})
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	ts := newServer(t, PoolEngine{pool}, DefaultConfig)
	for _, fen := range []string{"4k3/8/8/8/8/8/4Q3/4K3 w - - 0 1", "8/8/8/8/8/8/8/Kk6 w - - 0 1"} {
		for i := 0; i < 3; i++ {
			if code, m, _ := do(t, "POST", ts.URL+"/v1/analyze", `{"fen":"`+fen+`","nodes":1000}`); code != 400 {
				t.Fatalf("%s: %d %v", fen, code, m)
			}
		}
	}
	if pool.Alive() != 1 {
		t.Fatalf("alive %d after crash FENs", pool.Alive())
	}
	if code, m, _ := do(t, "POST", ts.URL+"/v1/analyze", `{"fen":"`+mate1+`","nodes":10000}`); code != 200 || m["bestmove"] != "a1a8" {
		t.Fatalf("%d %v", code, m)
	}
}

func TestMetricMethodLabelIsBounded(t *testing.T) {
	ts := newServer(t, &fakeEngine{alive: 2}, DefaultConfig)
	for _, m := range []string{"BREW", "MADEUP1", "MADEUP2", "GET"} {
		do(t, m, ts.URL+"/v1/tiers", "")
	}
	resp, err := http.Get(ts.URL + "/metrics")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	body := string(b)
	for _, m := range []string{"BREW", "MADEUP1", "MADEUP2"} {
		if strings.Contains(body, `method="`+m+`"`) {
			t.Errorf("made-up method %q became its own metric label", m)
		}
	}
	if !strings.Contains(body, `method="other"`) || !strings.Contains(body, `method="GET"`) {
		t.Errorf("want method=\"other\" and method=\"GET\" in /metrics")
	}
	for in, want := range map[string]string{"GET": "GET", "POST": "POST", "OPTIONS": "OPTIONS", "BREW": "other", "get": "other"} {
		if got := methodLabel(in); got != want {
			t.Errorf("methodLabel(%q) = %q, want %q", in, got, want)
		}
	}
}
