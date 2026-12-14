package uci

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"os"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// The test binary doubles as a scripted fake UCI engine (the os/exec helper-process pattern):
// when PAWNUP_FAKE_UCI is set, TestMain runs fakeEngine instead of the tests.
//
//	PAWNUP_FAKE_UCI=normal  answers every "go" at once with two lines (or mate 0 for the "mated" FEN)
//	PAWNUP_FAKE_UCI=slow    answers "go" only after "stop"
//	PAWNUP_FAKE_UCI=deaf    never answers "go", ignores "stop" (forces a kill)
//	PAWNUP_FAKE_UCI=crash   exits on "go"
//	PAWNUP_FAKE_UCI=dieidle exits on its own 200 ms after the handshake, while idle
func TestMain(m *testing.M) {
	if mode := os.Getenv("PAWNUP_FAKE_UCI"); mode != "" {
		fakeEngine(mode)
		os.Exit(0)
	}
	os.Exit(m.Run())
}

const matedFEN = "R5k1/5ppp/8/8/8/8/8/6K1 b - - 1 1"

func fakeEngine(mode string) {
	in := bufio.NewScanner(os.Stdin)
	out := bufio.NewWriter(os.Stdout)
	say := func(s string) { fmt.Fprintln(out, s); out.Flush() }
	mpv, pos := 1, ""
	searching := false
	for in.Scan() {
		f := strings.Fields(in.Text())
		if len(f) == 0 {
			continue
		}
		switch f[0] {
		case "uci":
			say("id name FakeFish 1")
			say("option name MultiPV type spin default 1 min 1 max 500")
			say("uciok")
		case "isready":
			say("readyok")
			if mode == "dieidle" {
				go func() { time.Sleep(200 * time.Millisecond); os.Exit(4) }()
			}
		case "setoption":
			if len(f) == 5 && f[2] == "MultiPV" {
				fmt.Sscan(f[4], &mpv)
			}
		case "position":
			pos = strings.Join(f[1:], " ")
		case "go":
			switch mode {
			case "crash":
				os.Exit(3)
			case "slow", "deaf":
				searching = true
				continue
			}
			answer(say, pos, mpv)
		case "stop":
			if mode == "slow" && searching {
				searching = false
				answer(say, pos, mpv)
			}
		case "quit":
			return
		}
	}
}

func answer(say func(string), pos string, mpv int) {
	if strings.Contains(pos, matedFEN) {
		say("info depth 0 score mate 0")
		say("bestmove (none)")
		return
	}
	say("info string NNUE evaluation using nn-fake.nnue")
	say("info depth 1 currmove e2e4 currmovenumber 1")
	for k := 1; k <= mpv && k <= 2; k++ {
		say(fmt.Sprintf("info depth 9 seldepth 12 multipv %d score cp %d nodes 1000 nps 1 time 1 pv %s e7e5", k, 50-40*k, []string{"", "e2e4", "d2d4"}[k]))
	}
	say("bestmove e2e4 ponder e7e5")
}

func fakeOpts(mode string) Options {
	exe, _ := os.Executable()
	return Options{Path: exe, Env: append(os.Environ(), "PAWNUP_FAKE_UCI="+mode), StopGrace: 300 * time.Millisecond, Threads: 1, HashMB: 16}
}

func TestParseInfo(t *testing.T) {
	cases := []struct {
		in   string
		ok   bool
		want Line
	}{
		{"info depth 20 seldepth 31 multipv 2 score cp -25 upperbound nodes 300012 nps 789505 hashfull 95 tbhits 0 time 380 pv e2e4 c7c5",
			true, Line{MultiPV: 2, Depth: 20, Score: Score{CP: -25}, Bound: "upperbound", Nodes: 300012, PV: []string{"e2e4", "c7c5"}}},
		{"info depth 5 score mate 3 pv h5f7 e8e7 f7e6", true, Line{MultiPV: 1, Depth: 5, Score: Score{Mate: 3, IsMate: true}, PV: []string{"h5f7", "e8e7", "f7e6"}}},
		{"info depth 7 multipv 1 score mate -2 wdl 0 0 1000 nodes 10 pv a1a2", true, Line{MultiPV: 1, Depth: 7, Score: Score{Mate: -2, IsMate: true}, Nodes: 10, PV: []string{"a1a2"}}},
		{"info depth 0 score mate 0", true, Line{MultiPV: 1, Score: Score{IsMate: true}}},
		{"info string NNUE evaluation using nn.nnue enabled", false, Line{}},
		{"info depth 12 currmove e2e4 currmovenumber 1", false, Line{}},
		{"bestmove e2e4", false, Line{}},
		{"info score cp", false, Line{}},
		{"info score foo 3", false, Line{}},
	}
	for _, c := range cases {
		got, ok := ParseInfo(c.in)
		if ok != c.ok {
			t.Errorf("%q: ok=%v want %v", c.in, ok, c.ok)
			continue
		}
		if ok && fmt.Sprint(got) != fmt.Sprint(c.want) {
			t.Errorf("%q:\n got %+v\nwant %+v", c.in, got, c.want)
		}
	}
}

func TestScoreValueOrdering(t *testing.T) {
	order := []Score{{IsMate: true}, {Mate: -1, IsMate: true}, {Mate: -5, IsMate: true}, {CP: -300}, {CP: 0}, {CP: 900}, {Mate: 7, IsMate: true}, {Mate: 1, IsMate: true}}
	for i := 1; i < len(order); i++ {
		if order[i-1].Value() >= order[i].Value() {
			t.Errorf("%v (%d) should be below %v (%d)", order[i-1], order[i-1].Value(), order[i], order[i].Value())
		}
	}
}

func TestValidMove(t *testing.T) {
	for s, want := range map[string]bool{"e2e4": true, "e7e8q": true, "a1h8": true, "e7e8k": false, "e9e4": false, "e2": false, "e2e4 quit": false, "": false} {
		if ValidMove(s) != want {
			t.Errorf("ValidMove(%q) != %v", s, want)
		}
	}
}

func TestEngineAnalyze(t *testing.T) {
	ctx := context.Background()
	e, err := Start(ctx, fakeOpts("normal"))
	if err != nil {
		t.Fatal(err)
	}
	defer e.Close()
	if e.Name() != "FakeFish 1" {
		t.Errorf("name %q", e.Name())
	}
	tests := []struct {
		name  string
		req   Request
		best  string
		lines int
		err   bool
	}{
		{"multipv 2", Request{FEN: "startpos", Nodes: 1000, MultiPV: 2}, "e2e4", 2, false},
		{"multipv 1", Request{Nodes: 1000}, "e2e4", 1, false},
		{"mated", Request{FEN: matedFEN, Nodes: 1000, MultiPV: 2}, "", 1, false},
		{"zero nodes", Request{Nodes: 0}, "", 0, true},
		{"bad move", Request{Nodes: 1, Moves: []string{"e2e4\nquit"}}, "", 0, true},
		{"fen injection", Request{Nodes: 1, FEN: "8/8 w\ngo infinite"}, "", 0, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			r, err := e.Analyze(ctx, tc.req)
			if (err != nil) != tc.err {
				t.Fatalf("err = %v", err)
			}
			if err != nil {
				return
			}
			if r.BestMove != tc.best || len(r.Lines) != tc.lines {
				t.Fatalf("got best %q, %d lines: %+v", r.BestMove, len(r.Lines), r.Lines)
			}
		})
	}
	r, _ := e.Analyze(ctx, Request{FEN: matedFEN, Nodes: 1})
	if s := r.Lines[0].Score; !s.IsMate || s.Mate != 0 {
		t.Errorf("mated score %+v", s)
	}
	if err := e.NewGame(ctx); err != nil {
		t.Fatal(err)
	}
}

func TestEngineCancelStopsAndStaysUsable(t *testing.T) {
	e, err := Start(context.Background(), fakeOpts("slow"))
	if err != nil {
		t.Fatal(err)
	}
	defer e.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	if _, err := e.Analyze(ctx, Request{Nodes: 1e9}); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("want deadline exceeded, got %v", err)
	}
	if !e.Alive() {
		t.Fatal("engine answered stop, should still be alive")
	}
	// the drained bestmove must not leak into the next search
	if err := e.NewGame(context.Background()); err != nil {
		t.Fatal(err)
	}
}

func TestEngineDeafIsKilled(t *testing.T) {
	e, err := Start(context.Background(), fakeOpts("deaf"))
	if err != nil {
		t.Fatal(err)
	}
	defer e.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	if _, err := e.Analyze(ctx, Request{Nodes: 1}); err == nil {
		t.Fatal("want error")
	}
	if e.Alive() {
		t.Fatal("engine ignoring stop should be killed")
	}
	if _, err := e.Analyze(context.Background(), Request{Nodes: 1}); !errors.Is(err, ErrDead) {
		t.Fatalf("want ErrDead, got %v", err)
	}
}

func TestEngineCrash(t *testing.T) {
	e, err := Start(context.Background(), fakeOpts("crash"))
	if err != nil {
		t.Fatal(err)
	}
	defer e.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := e.Analyze(ctx, Request{Nodes: 1}); !errors.Is(err, ErrDead) {
		t.Fatalf("want ErrDead, got %v", err)
	}
	if e.Alive() {
		t.Fatal("crashed engine reported alive")
	}
}

func TestStartBadPath(t *testing.T) {
	if _, err := Start(context.Background(), Options{Path: "/definitely/not/an/engine"}); err == nil {
		t.Fatal("want error")
	}
}

func TestPoolReplacesDeadAndBoundsConcurrency(t *testing.T) {
	var mu sync.Mutex
	started := 0
	mode := "normal"
	factory := func(ctx context.Context) (Searcher, error) {
		mu.Lock()
		started++
		m := mode
		mu.Unlock()
		return Start(ctx, fakeOpts(m))
	}
	before := runtime.NumGoroutine()
	p, err := NewPool(context.Background(), 2, factory)
	if err != nil {
		t.Fatal(err)
	}
	if p.Name() != "FakeFish 1" || p.Alive() != 2 {
		t.Fatalf("name %q alive %d", p.Name(), p.Alive())
	}
	a, _ := p.Acquire(context.Background())
	b, _ := p.Acquire(context.Background())
	if p.InUse() != 2 {
		t.Fatalf("in use %d", p.InUse())
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	if _, err := p.Acquire(ctx); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("third acquire should time out, got %v", err)
	}
	cancel()
	_ = a.Close() // simulate a dead engine
	p.Release(a)
	p.Release(b)
	ctx, cancel = context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	for i := 0; i < 4; i++ { // both slots usable again, one of them a fresh process
		if _, err := p.Analyze(ctx, Request{Nodes: 1}); err != nil {
			t.Fatal(err)
		}
	}
	mu.Lock()
	if started != 3 {
		t.Errorf("started %d engines, want 3 (2 + 1 replacement)", started)
	}
	mu.Unlock()
	p.Close()
	if _, err := p.Acquire(context.Background()); !errors.Is(err, ErrPoolClosed) {
		t.Fatalf("want ErrPoolClosed, got %v", err)
	}
	deadline := time.Now().Add(3 * time.Second)
	for runtime.NumGoroutine() > before && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if n := runtime.NumGoroutine(); n > before {
		t.Errorf("goroutines: %d before, %d after Close", before, n)
	}
}

// Integration: real Stockfish, gated on STOCKFISH_PATH.
func TestStockfishMateInOne(t *testing.T) {
	path := os.Getenv("STOCKFISH_PATH")
	if path == "" {
		t.Skip("STOCKFISH_PATH not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	e, err := Start(ctx, Options{Path: path, Threads: 1, HashMB: 16})
	if err != nil {
		t.Fatal(err)
	}
	defer e.Close()
	if !strings.HasPrefix(e.Name(), "Stockfish") {
		t.Errorf("name %q", e.Name())
	}
	r, err := e.Analyze(ctx, Request{FEN: "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", Nodes: 100000, MultiPV: 2})
	if err != nil {
		t.Fatal(err)
	}
	if r.BestMove != "a1a8" || !r.Lines[0].Score.IsMate || r.Lines[0].Score.Mate != 1 {
		t.Fatalf("got %q %+v", r.BestMove, r.Lines)
	}
	r, err = e.Analyze(ctx, Request{FEN: "6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1", Moves: []string{"a1a8"}, Nodes: 1000})
	if err != nil {
		t.Fatal(err)
	}
	if r.BestMove != "" || len(r.Lines) != 1 || !r.Lines[0].Score.IsMate || r.Lines[0].Score.Mate != 0 {
		t.Fatalf("mated position: %q %+v", r.BestMove, r.Lines)
	}
}

// An engine that dies mid-search gives that request a clean error and is replaced; the pool keeps serving.
func TestPoolEngineDiesMidSearch(t *testing.T) {
	var mu sync.Mutex
	started := 0
	factory := func(ctx context.Context) (Searcher, error) {
		mu.Lock()
		started++
		m := "normal"
		if started == 1 {
			m = "crash"
		}
		mu.Unlock()
		return Start(ctx, fakeOpts(m))
	}
	p, err := NewPool(context.Background(), 1, factory)
	if err != nil {
		t.Fatal(err)
	}
	defer p.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if _, err := p.Analyze(ctx, Request{Nodes: 1}); err == nil {
		t.Fatal("want an error from the crashed engine")
	}
	for i := 0; i < 3; i++ { // Acquire waits for the replacement
		if _, err := p.Analyze(ctx, Request{Nodes: 1}); err != nil {
			t.Fatalf("after replacement: %v", err)
		}
	}
	if p.Alive() != 1 {
		t.Errorf("alive %d, want 1", p.Alive())
	}
}

// countingSearcher tracks how many instances are open so a leak after Close shows up.
type countingSearcher struct {
	open  *atomic.Int64
	dead  atomic.Bool
	close sync.Once
}

func (c *countingSearcher) Analyze(context.Context, Request) (*Result, error) { return &Result{}, nil }
func (c *countingSearcher) NewGame(context.Context) error                     { return nil }
func (c *countingSearcher) Alive() bool                                       { return !c.dead.Load() }
func (c *countingSearcher) Name() string                                      { return "Count" }
func (c *countingSearcher) Close() error {
	c.close.Do(func() { c.open.Add(-1) })
	return nil
}

// Many goroutines Acquire/Release (some engines "die") while Close runs: no panic, and every engine is closed.
func TestPoolCloseRacesRelease(t *testing.T) {
	for round := 0; round < 50; round++ {
		var open atomic.Int64
		factory := func(context.Context) (Searcher, error) {
			open.Add(1)
			return &countingSearcher{open: &open}, nil
		}
		p, err := NewPool(context.Background(), 4, factory)
		if err != nil {
			t.Fatal(err)
		}
		var wg sync.WaitGroup
		for g := 0; g < 16; g++ {
			wg.Add(1)
			go func(g int) {
				defer wg.Done()
				for i := 0; i < 20; i++ {
					ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
					s, err := p.Acquire(ctx)
					cancel()
					if err != nil {
						if errors.Is(err, ErrPoolClosed) {
							return
						}
						continue
					}
					if (g+i)%3 == 0 {
						s.(*countingSearcher).dead.Store(true)
					}
					p.Release(s)
				}
			}(g)
		}
		time.Sleep(time.Duration(round%5) * time.Millisecond)
		p.Close()
		wg.Wait()
		p.Close() // idempotent
		deadline := time.Now().Add(2 * time.Second)
		for open.Load() != 0 && time.Now().Before(deadline) {
			time.Sleep(5 * time.Millisecond)
		}
		if n := open.Load(); n != 0 {
			t.Fatalf("round %d: %d engines left open after Close", round, n)
		}
		if p.Alive() != 0 {
			t.Fatalf("round %d: alive %d after Close", round, p.Alive())
		}
	}
}

// waitNotAlive waits for s to notice that its process has exited.
func waitNotAlive(t *testing.T, s Searcher) {
	t.Helper()
	deadline := time.Now().Add(5 * time.Second)
	for s.Alive() && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if s.Alive() {
		t.Fatal("the engine's process exited but Alive() is still true")
	}
}

// dieIdlePool builds a pool whose first engine exits on its own soon after starting; the rest are normal.
func dieIdlePool(t *testing.T, size int) (p *Pool, first Searcher, started *atomic.Int32) {
	t.Helper()
	started = new(atomic.Int32)
	var mu sync.Mutex
	factory := func(ctx context.Context) (Searcher, error) {
		n := started.Add(1)
		mode := "normal"
		if n == 1 {
			mode = "dieidle"
		}
		s, err := Start(ctx, fakeOpts(mode))
		if n == 1 && err == nil {
			mu.Lock()
			first = s
			mu.Unlock()
		}
		return s, err
	}
	p, err := NewPool(context.Background(), size, factory)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(p.Close)
	mu.Lock()
	defer mu.Unlock()
	return p, first, started
}

func TestEngineThatDiesIdleIsNotAlive(t *testing.T) {
	e, err := Start(context.Background(), fakeOpts("dieidle"))
	if err != nil {
		t.Fatal(err)
	}
	defer e.Close()
	waitNotAlive(t, e)
}

func TestPoolDoesNotHandOutEngineThatDiedIdle(t *testing.T) {
	p, first, started := dieIdlePool(t, 1)
	waitNotAlive(t, first)
	// Acquire must retire the dead engine and wait for its replacement, not hand it out to fail with ErrDead.
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if _, err := p.Analyze(ctx, Request{Nodes: 1}); err != nil {
		t.Fatalf("analyze after the only engine died idle: %v", err)
	}
	if n := started.Load(); n != 2 {
		t.Errorf("started %d engines, want 2 (1 + 1 replacement)", n)
	}
}

func TestPoolSweepRetiresEngineThatDiedIdle(t *testing.T) {
	p, first, started := dieIdlePool(t, 2)
	waitNotAlive(t, first)
	p.Sweep() // what /readyz and the pool gauges do before counting
	deadline := time.Now().Add(10 * time.Second)
	for (started.Load() < 3 || p.Alive() != 2) && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if n, a := started.Load(), p.Alive(); n != 3 || a != 2 {
		t.Fatalf("after Sweep: started %d engines (want 3), alive %d (want 2)", n, a)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	a, err := p.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	b, err := p.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if !a.Alive() || !b.Alive() {
		t.Errorf("acquired a dead engine after Sweep")
	}
	p.Release(a)
	p.Release(b)
}
