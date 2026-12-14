// Package uci is a small client for UCI chess engines (written against Stockfish) over stdin/stdout.
//
// One Engine wraps one engine process. Each process has exactly one reader goroutine, which exits when
// the process's stdout closes or the Engine is closed, so a closed Engine leaks nothing. Searches are
// bounded by a node count (reproducible with Threads=1) and by the caller's context: when the context
// ends, the engine is told to "stop"; if it does not answer with "bestmove" within a grace period the
// process is killed and the Engine is marked dead (Alive reports false; a Pool replaces it).
package uci

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Options configure a new engine process.
type Options struct {
	Path    string   // engine binary
	Args    []string // extra command-line arguments (tests use these)
	Env     []string // extra environment (tests use these); nil inherits the parent environment
	Threads int      // UCI "Threads"; 0 leaves the engine default (1 for Stockfish)
	HashMB  int      // UCI "Hash" in MB; 0 leaves the engine default (16 for Stockfish)
	// StopGrace is how long to wait for "bestmove" after "stop" before killing the process. Default 2s.
	StopGrace time.Duration
	// StartTimeout bounds the uci/isready handshake. Default 10s.
	StartTimeout time.Duration
}

// Request is one search.
type Request struct {
	FEN         string   // start position; "" or "startpos" means the standard start position
	Moves       []string // UCI moves played from FEN
	Nodes       int64    // node budget ("go nodes N"); must be > 0
	MultiPV     int      // number of lines; <1 means 1
	SearchMoves []string // restrict the root to these moves ("go ... searchmoves")
}

// Score is an evaluation from the side to move's point of view.
type Score struct {
	CP     int  `json:"cp,omitempty"`
	Mate   int  `json:"mate,omitempty"` // moves to mate; >0 the side to move mates, <0 it gets mated, 0 with IsMate = already mated
	IsMate bool `json:"isMate,omitempty"`
}

// MateValue is the magnitude used to place mate scores on the centipawn scale in Value.
const MateValue = 100000

// Value maps the score onto one integer scale: a mate in n is MateValue-n, being mated in n is -(MateValue-n),
// already mated (mate 0) is -MateValue. Centipawn scores are returned unchanged.
func (s Score) Value() int {
	if !s.IsMate {
		return s.CP
	}
	switch {
	case s.Mate > 0:
		return MateValue - s.Mate
	case s.Mate < 0:
		return -MateValue - s.Mate
	default:
		return -MateValue
	}
}

func (s Score) String() string {
	if s.IsMate {
		return "mate " + strconv.Itoa(s.Mate)
	}
	return "cp " + strconv.Itoa(s.CP)
}

// Line is the last "info ... multipv k ... pv ..." line seen for index k.
type Line struct {
	MultiPV int      `json:"multipv"`
	Depth   int      `json:"depth"`
	Score   Score    `json:"score"`
	Bound   string   `json:"bound,omitempty"` // "lowerbound" / "upperbound" when the score is not exact
	Nodes   int64    `json:"nodes"`
	PV      []string `json:"pv"`
}

// Result of one search.
type Result struct {
	BestMove string // "" when the side to move has no legal move (engine answered "bestmove (none)")
	Lines    []Line // sorted by MultiPV index; may be shorter than requested (few legal moves)
	Nodes    int64  // nodes reported by the last info line
}

// Searcher is what a Pool holds and what callers search with. *Engine implements it; tests use fakes.
type Searcher interface {
	Analyze(ctx context.Context, req Request) (*Result, error)
	NewGame(ctx context.Context) error // "ucinewgame" + "isready": clears hash so results do not depend on history
	Alive() bool
	Name() string // engine id name, e.g. "Stockfish 19"
	Close() error
}

// ErrDead is returned when the engine process has exited or was killed.
var ErrDead = errors.New("uci: engine process is dead")

// Engine is one engine process. It is safe for use by one goroutine at a time (calls are serialized).
type Engine struct {
	opts   Options
	cmd    *exec.Cmd
	stdin  io.WriteCloser
	lines  chan string   // stdout lines; closed by the reader when stdout ends
	quit   chan struct{} // closed by Close; unblocks the reader if nobody is reading
	exited chan struct{} // closed once cmd.Wait returns

	mu      sync.Mutex // serializes commands
	name    string
	multipv int

	stateMu sync.Mutex
	dead    bool
	closed  bool
}

// Start launches the engine and completes the uci/isready handshake, applying Threads and Hash.
func Start(ctx context.Context, opts Options) (*Engine, error) {
	if opts.StopGrace <= 0 {
		opts.StopGrace = 2 * time.Second
	}
	if opts.StartTimeout <= 0 {
		opts.StartTimeout = 10 * time.Second
	}
	cmd := exec.Command(opts.Path, opts.Args...)
	if opts.Env != nil {
		cmd.Env = opts.Env
	}
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("uci: start %s: %w", opts.Path, err)
	}
	e := &Engine{opts: opts, cmd: cmd, stdin: stdin, lines: make(chan string, 64), quit: make(chan struct{}), exited: make(chan struct{}), multipv: 1}
	go e.read(stdout)
	// The process exiting marks the engine dead at once, so an engine that dies while idle (killed, out of
	// memory) is not reported alive or handed out by the pool until a request trips over it.
	go func() { _ = cmd.Wait(); e.markDead(); close(e.exited) }()

	hctx, cancel := context.WithTimeout(ctx, opts.StartTimeout)
	defer cancel()
	if err := e.handshake(hctx); err != nil {
		_ = e.Close()
		return nil, err
	}
	return e, nil
}

func (e *Engine) read(r io.Reader) {
	defer close(e.lines)
	sc := bufio.NewScanner(r)
	sc.Buffer(make([]byte, 64*1024), 1024*1024)
	for sc.Scan() {
		select {
		case e.lines <- strings.TrimRight(sc.Text(), "\r"):
		case <-e.quit:
			return
		}
	}
}

func (e *Engine) send(cmd string) error {
	if _, err := io.WriteString(e.stdin, cmd+"\n"); err != nil {
		e.markDead()
		return fmt.Errorf("%w: write %q: %v", ErrDead, cmd, err)
	}
	return nil
}

// waitFor reads lines until one satisfies done, passing every line to each (if non-nil).
func (e *Engine) waitFor(ctx context.Context, each func(string), done func(string) bool) error {
	for {
		select {
		case l, ok := <-e.lines:
			if !ok {
				e.markDead()
				return ErrDead
			}
			if each != nil {
				each(l)
			}
			if done(l) {
				return nil
			}
		case <-ctx.Done():
			return ctx.Err()
		}
	}
}

func (e *Engine) handshake(ctx context.Context) error {
	if err := e.send("uci"); err != nil {
		return err
	}
	err := e.waitFor(ctx, func(l string) {
		if n, ok := strings.CutPrefix(l, "id name "); ok {
			e.name = n
		}
	}, func(l string) bool { return l == "uciok" })
	if err != nil {
		return fmt.Errorf("uci: handshake: %w", err)
	}
	if e.opts.Threads > 0 {
		if err := e.send("setoption name Threads value " + strconv.Itoa(e.opts.Threads)); err != nil {
			return err
		}
	}
	if e.opts.HashMB > 0 {
		if err := e.send("setoption name Hash value " + strconv.Itoa(e.opts.HashMB)); err != nil {
			return err
		}
	}
	return e.isready(ctx)
}

func (e *Engine) isready(ctx context.Context) error {
	if err := e.send("isready"); err != nil {
		return err
	}
	if err := e.waitFor(ctx, nil, func(l string) bool { return l == "readyok" }); err != nil {
		return fmt.Errorf("uci: isready: %w", err)
	}
	return nil
}

// Name is the engine's "id name".
func (e *Engine) Name() string { return e.name }

// Alive reports whether the process is still usable.
func (e *Engine) Alive() bool {
	e.stateMu.Lock()
	defer e.stateMu.Unlock()
	return !e.dead && !e.closed
}

func (e *Engine) markDead() {
	e.stateMu.Lock()
	e.dead = true
	e.stateMu.Unlock()
}

// NewGame sends "ucinewgame" and waits for "readyok".
func (e *Engine) NewGame(ctx context.Context) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	if !e.Alive() {
		return ErrDead
	}
	if err := e.send("ucinewgame"); err != nil {
		return err
	}
	if err := e.isready(ctx); err != nil {
		e.kill()
		return err
	}
	return nil
}

// Analyze runs one search and returns the final lines and best move.
func (e *Engine) Analyze(ctx context.Context, req Request) (*Result, error) {
	if req.Nodes <= 0 {
		return nil, errors.New("uci: Nodes must be > 0")
	}
	mpv := max(req.MultiPV, 1)
	for _, m := range append(append([]string(nil), req.Moves...), req.SearchMoves...) {
		if !ValidMove(m) {
			return nil, fmt.Errorf("uci: bad move %q", m)
		}
	}
	if strings.ContainsAny(req.FEN, "\r\n") {
		return nil, errors.New("uci: bad FEN")
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if !e.Alive() {
		return nil, ErrDead
	}
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if mpv != e.multipv {
		if err := e.send("setoption name MultiPV value " + strconv.Itoa(mpv)); err != nil {
			return nil, err
		}
		e.multipv = mpv
	}
	pos := "position startpos"
	if req.FEN != "" && req.FEN != "startpos" {
		pos = "position fen " + req.FEN
	}
	if len(req.Moves) > 0 {
		pos += " moves " + strings.Join(req.Moves, " ")
	}
	if err := e.send(pos); err != nil {
		return nil, err
	}
	gocmd := "go nodes " + strconv.FormatInt(req.Nodes, 10)
	if len(req.SearchMoves) > 0 {
		gocmd += " searchmoves " + strings.Join(req.SearchMoves, " ")
	}
	if err := e.send(gocmd); err != nil {
		return nil, err
	}

	res := &Result{}
	byIdx := map[int]Line{}
	each := func(l string) {
		if il, ok := ParseInfo(l); ok {
			byIdx[il.MultiPV] = il
			res.Nodes = il.Nodes
		}
	}
	best := ""
	isBest := func(l string) bool {
		rest, ok := strings.CutPrefix(l, "bestmove")
		if ok {
			if f := strings.Fields(rest); len(f) > 0 && f[0] != "(none)" {
				best = f[0]
			}
		}
		return ok
	}
	err := e.waitFor(ctx, each, isBest)
	if err != nil && ctx.Err() != nil {
		// Cancelled mid-search: ask the engine to stop and drain to "bestmove" so the process is reusable.
		// If it will not stop in time, kill it; the pool replaces dead engines.
		if e.send("stop") == nil {
			gctx, cancel := context.WithTimeout(context.Background(), e.opts.StopGrace)
			derr := e.waitFor(gctx, nil, isBest)
			cancel()
			if derr != nil {
				e.kill()
			}
		}
		return nil, err
	}
	if err != nil {
		return nil, err
	}
	res.BestMove = best
	for k := 1; k <= mpv; k++ {
		if l, ok := byIdx[k]; ok {
			res.Lines = append(res.Lines, l)
		}
	}
	// "info depth 0 score mate 0" (checkmated) / "score cp 0" (stalemate) comes without multipv; ParseInfo files it under 1.
	return res, nil
}

// kill terminates the process and marks the engine dead. Caller holds e.mu or owns the engine.
func (e *Engine) kill() {
	e.markDead()
	if e.cmd.Process != nil {
		_ = e.cmd.Process.Kill()
	}
}

// Close asks the engine to quit, kills it if it does not exit within a second, and releases the reader goroutine.
func (e *Engine) Close() error {
	e.stateMu.Lock()
	if e.closed {
		e.stateMu.Unlock()
		return nil
	}
	e.closed = true
	e.stateMu.Unlock()
	close(e.quit)
	_, _ = io.WriteString(e.stdin, "quit\n")
	_ = e.stdin.Close()
	select {
	case <-e.exited:
	case <-time.After(time.Second):
		if e.cmd.Process != nil {
			_ = e.cmd.Process.Kill()
		}
		<-e.exited
	}
	return nil
}
