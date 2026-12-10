package uci

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"time"
)

// Factory starts one Searcher.
type Factory func(ctx context.Context) (Searcher, error)

// ErrPoolClosed is returned by Acquire after Close.
var ErrPoolClosed = errors.New("uci: pool closed")

// Pool holds a fixed number of engines. Acquire blocks (respecting ctx) until one is free, so the pool
// size is the hard bound on concurrent searches. A dead engine handed back to Release is closed and
// replaced in the background with exponential backoff.
type Pool struct {
	factory Factory
	size    int
	idle    chan Searcher
	done    chan struct{}
	wg      sync.WaitGroup
	inUse   atomic.Int64
	alive   atomic.Int64
	name    atomic.Value // string
	closeMu sync.Once
	mu      sync.Mutex // guards closed and wg.Add against Close
	closed  bool
}

// NewPool starts size engines. It fails if any engine fails to start.
func NewPool(ctx context.Context, size int, f Factory) (*Pool, error) {
	if size < 1 {
		size = 1
	}
	p := &Pool{factory: f, size: size, idle: make(chan Searcher, size), done: make(chan struct{})}
	p.name.Store("")
	for range size {
		s, err := f(ctx)
		if err != nil {
			p.Close()
			return nil, err
		}
		p.name.Store(s.Name())
		p.alive.Add(1)
		p.idle <- s
	}
	return p, nil
}

// Size is the configured number of engines.
func (p *Pool) Size() int { return p.size }

// InUse is the number of engines currently acquired.
func (p *Pool) InUse() int { return int(p.inUse.Load()) }

// Alive is the number of live engines (idle or in use); lower than Size while a replacement is starting.
func (p *Pool) Alive() int { return int(p.alive.Load()) }

// Name is the engine's id name, e.g. "Stockfish 19".
func (p *Pool) Name() string { return p.name.Load().(string) }

// Acquire takes an engine, waiting until one is free or ctx ends.
func (p *Pool) Acquire(ctx context.Context) (Searcher, error) {
	select {
	case <-p.done:
		return nil, ErrPoolClosed
	default:
	}
	select {
	case s := <-p.idle:
		p.inUse.Add(1)
		return s, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-p.done:
		return nil, ErrPoolClosed
	}
}

// Release returns an engine. Dead engines are closed and replaced asynchronously. After Close the engine is
// closed instead of being returned or replaced, so no process outlives the pool.
func (p *Pool) Release(s Searcher) {
	p.inUse.Add(-1)
	alive := s.Alive()
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		_ = s.Close()
		p.alive.Add(-1)
		return
	}
	if alive {
		p.idle <- s // never blocks: at most size engines exist; Close drains idle after setting closed
		p.mu.Unlock()
		return
	}
	p.wg.Add(1) // under mu, so it cannot land after Close has started wg.Wait
	p.mu.Unlock()
	_ = s.Close()
	p.alive.Add(-1)
	go p.replace()
}

func (p *Pool) replace() {
	defer p.wg.Done()
	backoff := 200 * time.Millisecond
	for {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		s, err := p.factory(ctx)
		cancel()
		if err == nil {
			select {
			case <-p.done:
				_ = s.Close()
			default:
				p.alive.Add(1)
				p.idle <- s
			}
			return
		}
		select {
		case <-p.done:
			return
		case <-time.After(backoff):
		}
		backoff = min(backoff*2, 10*time.Second)
	}
}

// Analyze acquires an engine, runs one search and releases it.
func (p *Pool) Analyze(ctx context.Context, req Request) (*Result, error) {
	s, err := p.Acquire(ctx)
	if err != nil {
		return nil, err
	}
	defer p.Release(s)
	return s.Analyze(ctx, req)
}

// Close stops all idle engines and waits for replacement goroutines. Engines still acquired are closed when released.
func (p *Pool) Close() {
	p.closeMu.Do(func() {
		p.mu.Lock()
		p.closed = true
		close(p.done)
		p.mu.Unlock()
		p.wg.Wait()
		for {
			select {
			case s := <-p.idle:
				_ = s.Close()
				p.alive.Add(-1)
			default:
				return
			}
		}
	})
}
