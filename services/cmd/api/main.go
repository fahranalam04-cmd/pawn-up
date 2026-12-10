// Command api serves puzzles, tiers and Stockfish analysis over HTTP. Configuration is by environment
// variable (see services/README.md); logs are JSON on stdout; SIGTERM drains and shuts down gracefully.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/fahranalam04-cmd/pawn-up/services/internal/api"
	"github.com/fahranalam04-cmd/pawn-up/services/internal/puzzles"
	"github.com/fahranalam04-cmd/pawn-up/services/internal/uci"
)

func main() {
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	if err := run(log); err != nil {
		log.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}

func envInt(k string, def int) (int, error) {
	v := os.Getenv(k)
	if v == "" {
		return def, nil
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		return 0, fmt.Errorf("%s: %w", k, err)
	}
	return n, nil
}

func envDur(k string, def time.Duration) (time.Duration, error) {
	v := os.Getenv(k)
	if v == "" {
		return def, nil
	}
	d, err := time.ParseDuration(v)
	if err != nil {
		return 0, fmt.Errorf("%s: %w", k, err)
	}
	return d, nil
}

func run(log *slog.Logger) error {
	cfg := api.DefaultConfig
	var errs []error
	get := func(k string, def int) int { n, err := envInt(k, def); errs = append(errs, err); return n }
	poolSize := get("ENGINE_POOL_SIZE", 2)
	threads := get("ENGINE_THREADS", 1)
	hash := get("ENGINE_HASH_MB", 32)
	cfg.MaxInFlight = get("ANALYZE_MAX_INFLIGHT", poolSize*2)
	cfg.MaxNodes = int64(get("ANALYZE_MAX_NODES", int(cfg.MaxNodes)))
	cfg.DefaultNodes = int64(get("ANALYZE_DEFAULT_NODES", int(cfg.DefaultNodes)))
	timeout, err := envDur("ANALYZE_TIMEOUT", cfg.AnalyzeTimeout)
	errs = append(errs, err)
	cfg.AnalyzeTimeout = timeout
	shutdownGrace, err := envDur("SHUTDOWN_GRACE", 15*time.Second)
	errs = append(errs, err)
	// DRAIN_DELAY: after SIGTERM, keep serving (with /readyz failing) this long so endpoints stop routing here first.
	drainDelay, err := envDur("DRAIN_DELAY", 0)
	errs = append(errs, err)
	if err := errors.Join(errs...); err != nil {
		return err
	}
	if cfg.DefaultNodes > cfg.MaxNodes {
		cfg.DefaultNodes = cfg.MaxNodes
	}

	start := time.Now()
	store, err := puzzles.Load(env("PUZZLES_PATH", "../src/puzzles.json"), env("TIERS_PATH", "../src/tiers.json"), os.Getenv("MANIFEST_PATH"))
	if err != nil {
		return fmt.Errorf("load puzzles: %w", err)
	}
	log.Info("puzzles loaded", "count", store.Len(), "tiers", len(store.Tiers()), "verified", store.VerifiedCount(), "ms", time.Since(start).Milliseconds())

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	var engine api.Engine
	if path := os.Getenv("STOCKFISH_PATH"); path != "" {
		pool, err := uci.NewPool(ctx, poolSize, func(ctx context.Context) (uci.Searcher, error) {
			return uci.Start(ctx, uci.Options{Path: path, Threads: threads, HashMB: hash})
		})
		if err != nil {
			return fmt.Errorf("start engine pool: %w", err)
		}
		defer pool.Close()
		engine = api.PoolEngine{Pool: pool}
		log.Info("engine pool up", "engine", pool.Name(), "size", poolSize, "threads", threads, "hashMB", hash, "maxInFlight", cfg.MaxInFlight)
	} else {
		log.Warn("STOCKFISH_PATH not set: /v1/analyze disabled and /readyz reports not ready")
	}

	srv := api.New(store, engine, cfg, log)
	addr := ":" + env("PORT", "8080")
	hs := &http.Server{
		Addr:              addr,
		Handler:           srv.Handler(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      cfg.AnalyzeTimeout + 10*time.Second,
		IdleTimeout:       60 * time.Second,
		MaxHeaderBytes:    16 << 10,
		BaseContext:       func(net.Listener) context.Context { return context.Background() },
	}
	errc := make(chan error, 1)
	go func() {
		log.Info("listening", "addr", addr)
		errc <- hs.ListenAndServe()
	}()
	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	log.Info("shutting down", "drainDelay", drainDelay.String(), "grace", shutdownGrace.String())
	srv.SetDraining()
	time.Sleep(drainDelay)
	sctx, cancel := context.WithTimeout(context.Background(), shutdownGrace)
	defer cancel()
	if err := hs.Shutdown(sctx); err != nil {
		return fmt.Errorf("shutdown: %w", err)
	}
	log.Info("stopped")
	return nil
}
