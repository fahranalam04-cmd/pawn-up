// Package api is the HTTP API: puzzles, tiers and engine analysis.
package api

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"sync/atomic"
	"time"

	"github.com/fahranalam04-cmd/pawn-up/services/internal/chessfen"
	"github.com/fahranalam04-cmd/pawn-up/services/internal/puzzles"
	"github.com/fahranalam04-cmd/pawn-up/services/internal/uci"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/collectors"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

// Engine is what the API needs from the engine pool. *PoolEngine adapts a *uci.Pool; tests use a fake.
type Engine interface {
	Analyze(ctx context.Context, req uci.Request) (*uci.Result, error)
	Name() string
	Stats() (inUse, alive, size int)
}

// PoolEngine adapts *uci.Pool to Engine.
type PoolEngine struct{ *uci.Pool }

// Stats reports engines in use, alive and configured. It first retires idle engines whose process died,
// so /readyz and the pool gauges never count a dead engine as alive.
func (p PoolEngine) Stats() (int, int, int) {
	p.Sweep()
	return p.InUse(), p.Alive(), p.Size()
}

// Config limits analysis.
type Config struct {
	DefaultNodes   int64         // used when a request omits nodes
	MaxNodes       int64         // upper bound accepted from requests
	MaxMultiPV     int           // upper bound accepted from requests
	AnalyzeTimeout time.Duration // per request, including time waiting for a free engine
	MaxInFlight    int           // analyze requests admitted at once (running + waiting); beyond this: 429
}

// DefaultConfig matches the documented limits.
var DefaultConfig = Config{DefaultNodes: 500_000, MaxNodes: 2_000_000, MaxMultiPV: 3, AnalyzeTimeout: 10 * time.Second, MaxInFlight: 4}

// Server holds the handlers' dependencies.
type Server struct {
	store    *puzzles.Store
	engine   Engine // nil: analysis disabled, /readyz reports not ready
	cfg      Config
	log      *slog.Logger
	sem      chan struct{}
	draining atomic.Bool
	reg      *prometheus.Registry
	m        metrics
}

type metrics struct {
	requests *prometheus.CounterVec
	latency  *prometheus.HistogramVec
	rejected prometheus.Counter
	analyze  *prometheus.CounterVec
}

// New builds a Server. engine may be nil.
func New(store *puzzles.Store, engine Engine, cfg Config, log *slog.Logger) *Server {
	if cfg.MaxInFlight < 1 {
		cfg.MaxInFlight = 1
	}
	s := &Server{store: store, engine: engine, cfg: cfg, log: log, sem: make(chan struct{}, cfg.MaxInFlight), reg: prometheus.NewRegistry()}
	s.m.requests = prometheus.NewCounterVec(prometheus.CounterOpts{Name: "pawnup_http_requests_total", Help: "HTTP requests by route pattern, method and status code."}, []string{"route", "method", "code"})
	s.m.latency = prometheus.NewHistogramVec(prometheus.HistogramOpts{Name: "pawnup_http_request_duration_seconds", Help: "HTTP request latency by route pattern.",
		Buckets: []float64{.001, .005, .01, .05, .1, .25, .5, 1, 2.5, 5, 10}}, []string{"route"})
	s.m.rejected = prometheus.NewCounter(prometheus.CounterOpts{Name: "pawnup_analyze_rejected_total", Help: "Analyze requests rejected with 429 because the in-flight limit was reached."})
	s.m.analyze = prometheus.NewCounterVec(prometheus.CounterOpts{Name: "pawnup_analyze_total", Help: "Analyze requests admitted, by outcome."}, []string{"outcome"})
	s.reg.MustRegister(s.m.requests, s.m.latency, s.m.rejected, s.m.analyze,
		collectors.NewGoCollector(), collectors.NewProcessCollector(collectors.ProcessCollectorOpts{}),
		prometheus.NewGaugeFunc(prometheus.GaugeOpts{Name: "pawnup_engine_pool_in_use", Help: "Engines currently searching."}, func() float64 { u, _, _ := s.stats(); return float64(u) }),
		prometheus.NewGaugeFunc(prometheus.GaugeOpts{Name: "pawnup_engine_pool_alive", Help: "Live engine processes."}, func() float64 { _, a, _ := s.stats(); return float64(a) }),
		prometheus.NewGaugeFunc(prometheus.GaugeOpts{Name: "pawnup_engine_pool_size", Help: "Configured engine processes."}, func() float64 { _, _, z := s.stats(); return float64(z) }),
		prometheus.NewGaugeFunc(prometheus.GaugeOpts{Name: "pawnup_analyze_in_flight", Help: "Analyze requests admitted (running or waiting for an engine)."}, func() float64 { return float64(len(s.sem)) }),
		prometheus.NewGaugeFunc(prometheus.GaugeOpts{Name: "pawnup_puzzles_loaded", Help: "Puzzles loaded at startup."}, func() float64 { return float64(store.Len()) }),
	)
	return s
}

func (s *Server) stats() (int, int, int) {
	if s.engine == nil {
		return 0, 0, 0
	}
	return s.engine.Stats()
}

// SetDraining makes /readyz fail so load balancers stop sending traffic during shutdown.
func (s *Server) SetDraining() { s.draining.Store(true) }

// Handler returns the routed, instrumented handler.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", s.healthz)
	mux.HandleFunc("GET /readyz", s.readyz)
	mux.HandleFunc("GET /v1/tiers", s.tiers)
	mux.HandleFunc("GET /v1/puzzles/random", s.random)
	mux.HandleFunc("GET /v1/puzzles/{id}", s.puzzle)
	mux.HandleFunc("POST /v1/analyze", s.analyze)
	mux.Handle("GET /metrics", promhttp.HandlerFor(s.reg, promhttp.HandlerOpts{}))
	return s.instrument(mux)
}

type statusWriter struct {
	http.ResponseWriter
	code int
}

func (w *statusWriter) WriteHeader(c int) { w.code = c; w.ResponseWriter.WriteHeader(c) }

// instrument records metrics and a JSON access log. The route label is the matched pattern (r.Pattern, set by
// the mux on the same *Request), never the raw path, so label cardinality stays bounded.
// methodLabel keeps the metric's method label to a fixed set. Go's server accepts any token as a method, so
// labelling by the raw string would let any client add time series without limit.
func methodLabel(m string) string {
	switch m {
	case http.MethodGet, http.MethodHead, http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete, http.MethodOptions:
		return m
	}
	return "other"
}

func (s *Server) instrument(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		sw := &statusWriter{ResponseWriter: w, code: http.StatusOK}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		next.ServeHTTP(sw, r)
		route := r.Pattern
		if route == "" {
			route = "unmatched"
		}
		el := time.Since(start)
		s.m.requests.WithLabelValues(route, methodLabel(r.Method), strconv.Itoa(sw.code)).Inc()
		s.m.latency.WithLabelValues(route).Observe(el.Seconds())
		if route != "GET /healthz" && route != "GET /readyz" && route != "GET /metrics" {
			s.log.Info("request", "method", r.Method, "path", r.URL.Path, "route", route, "status", sw.code, "durMs", el.Milliseconds())
		}
	})
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]string{"error": msg})
}

func (s *Server) healthz(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

func (s *Server) readyz(w http.ResponseWriter, _ *http.Request) {
	_, alive, size := s.stats()
	body := map[string]any{"puzzles": s.store.Len(), "enginesAlive": alive, "enginesConfigured": size}
	switch {
	case s.draining.Load():
		body["status"] = "draining"
		writeJSON(w, http.StatusServiceUnavailable, body)
	case s.engine == nil:
		body["status"] = "no engine configured"
		writeJSON(w, http.StatusServiceUnavailable, body)
	case alive == 0:
		body["status"] = "no live engine"
		writeJSON(w, http.StatusServiceUnavailable, body)
	default:
		body["status"] = "ready"
		body["engine"] = s.engine.Name()
		writeJSON(w, http.StatusOK, body)
	}
}

func (s *Server) tiers(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"tiers": s.store.Tiers(), "total": s.store.Len(), "verified": s.store.VerifiedCount()})
}

func (s *Server) random(w http.ResponseWriter, r *http.Request) {
	v := r.URL.Query()
	q := puzzles.Query{Tier: v.Get("tier"), Theme: v.Get("theme")}
	var err error
	if q.MinRating, err = intParam(v.Get("minRating")); err != nil {
		writeErr(w, http.StatusBadRequest, "minRating: "+err.Error())
		return
	}
	if q.MaxRating, err = intParam(v.Get("maxRating")); err != nil {
		writeErr(w, http.StatusBadRequest, "maxRating: "+err.Error())
		return
	}
	if q.MaxRating > 0 && q.MinRating > q.MaxRating {
		writeErr(w, http.StatusBadRequest, "minRating > maxRating")
		return
	}
	if q.Tier != "" && !s.store.HasTier(q.Tier) {
		writeErr(w, http.StatusBadRequest, "unknown tier "+strconv.Quote(q.Tier))
		return
	}
	if len(q.Theme) > 40 {
		writeErr(w, http.StatusBadRequest, "theme too long")
		return
	}
	p, ok := s.store.Random(q)
	if !ok {
		writeErr(w, http.StatusNotFound, "no puzzle matches")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, p)
}

func intParam(s string) (int, error) {
	if s == "" {
		return 0, nil
	}
	n, err := strconv.Atoi(s)
	if err != nil || n < 0 || n > 5000 {
		return 0, errors.New("must be an integer 0-5000")
	}
	return n, nil
}

func (s *Server) puzzle(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if len(id) > 16 {
		writeErr(w, http.StatusBadRequest, "bad id")
		return
	}
	p, ok := s.store.Get(id)
	if !ok {
		writeErr(w, http.StatusNotFound, "no such puzzle")
		return
	}
	w.Header().Set("Cache-Control", "public, max-age=3600")
	writeJSON(w, http.StatusOK, p)
}

// AnalyzeRequest is the POST /v1/analyze body.
type AnalyzeRequest struct {
	FEN     string `json:"fen"`
	MultiPV int    `json:"multipv"`
	Nodes   int64  `json:"nodes"`
}

// AnalyzeLine is one principal variation, scored from the side to move's point of view.
type AnalyzeLine struct {
	MultiPV int      `json:"multipv"`
	Depth   int      `json:"depth"`
	ScoreCp *int     `json:"scoreCp,omitempty"`
	Mate    *int     `json:"mate,omitempty"`
	Bound   string   `json:"bound,omitempty"`
	PV      []string `json:"pv"`
}

// AnalyzeResponse is the POST /v1/analyze reply.
type AnalyzeResponse struct {
	FEN       string        `json:"fen"`
	BestMove  string        `json:"bestmove"` // "" if the side to move has no legal move
	Lines     []AnalyzeLine `json:"lines"`
	Nodes     int64         `json:"nodes"`
	Engine    string        `json:"engine"`
	ElapsedMs int64         `json:"elapsedMs"`
}

func (s *Server) analyze(w http.ResponseWriter, r *http.Request) {
	if s.engine == nil {
		writeErr(w, http.StatusServiceUnavailable, "analysis disabled: no engine configured")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4<<10)
	dec := json.NewDecoder(r.Body)
	dec.DisallowUnknownFields()
	var req AnalyzeRequest
	if err := dec.Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "body must be JSON {fen, multipv, nodes}: "+err.Error())
		return
	}
	fen, err := chessfen.Normalize(req.FEN)
	if err != nil {
		writeErr(w, http.StatusBadRequest, "fen: "+err.Error())
		return
	}
	if req.MultiPV == 0 {
		req.MultiPV = 1
	}
	if req.MultiPV < 1 || req.MultiPV > s.cfg.MaxMultiPV {
		writeErr(w, http.StatusBadRequest, "multipv must be 1-"+strconv.Itoa(s.cfg.MaxMultiPV))
		return
	}
	if req.Nodes == 0 {
		req.Nodes = s.cfg.DefaultNodes
	}
	if req.Nodes < 1 || req.Nodes > s.cfg.MaxNodes {
		writeErr(w, http.StatusBadRequest, "nodes must be 1-"+strconv.FormatInt(s.cfg.MaxNodes, 10))
		return
	}

	select {
	case s.sem <- struct{}{}:
		defer func() { <-s.sem }()
	default:
		s.m.rejected.Inc()
		w.Header().Set("Retry-After", "1")
		writeErr(w, http.StatusTooManyRequests, "analysis is busy, retry shortly")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), s.cfg.AnalyzeTimeout)
	defer cancel()
	start := time.Now()
	res, err := s.engine.Analyze(ctx, uci.Request{FEN: fen, Nodes: req.Nodes, MultiPV: req.MultiPV})
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		s.m.analyze.WithLabelValues("timeout").Inc()
		writeErr(w, http.StatusGatewayTimeout, "analysis timed out")
		return
	case errors.Is(err, context.Canceled):
		s.m.analyze.WithLabelValues("canceled").Inc()
		return // client went away
	case err != nil:
		s.m.analyze.WithLabelValues("error").Inc()
		s.log.Error("analyze", "err", err, "fen", fen)
		writeErr(w, http.StatusBadGateway, "engine error")
		return
	}
	s.m.analyze.WithLabelValues("ok").Inc()
	out := AnalyzeResponse{FEN: fen, BestMove: res.BestMove, Nodes: res.Nodes, Engine: s.engine.Name(), ElapsedMs: time.Since(start).Milliseconds(), Lines: []AnalyzeLine{}}
	for _, l := range res.Lines {
		al := AnalyzeLine{MultiPV: l.MultiPV, Depth: l.Depth, Bound: l.Bound, PV: l.PV}
		if al.PV == nil {
			al.PV = []string{}
		}
		if l.Score.IsMate {
			m := l.Score.Mate
			al.Mate = &m
		} else {
			c := l.Score.CP
			al.ScoreCp = &c
		}
		out.Lines = append(out.Lines, al)
	}
	writeJSON(w, http.StatusOK, out)
}
