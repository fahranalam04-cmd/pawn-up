// Package verify re-checks a puzzle's solution with a UCI engine at a fixed node budget.
//
// Lichess puzzles are already generated and checked by an engine; this is not a proof of correctness. It is a
// reproducible re-check (fixed node budget, Threads=1, cleared hash per puzzle) that each solver move is still
// the engine's choice — or an equally good one — under this budget, plus a measure of how "only" the move is.
package verify

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/fahranalam04-cmd/pawn-up/services/internal/puzzles"
	"github.com/fahranalam04-cmd/pawn-up/services/internal/uci"
)

// GapCap is the largest recorded PV1-PV2 gap. It also stands for "only legal move" and "mate vs no mate".
const GapCap = 10000

// Config sets the search budget and the acceptance tolerance.
type Config struct {
	Nodes int64 // node budget per search
	TolCp int   // a non-best solver move passes if it scores within TolCp of the best move
	// PuzzleTimeout bounds one puzzle in Run (0 = none). A puzzle that times out is reported as an error, not written.
	PuzzleTimeout time.Duration
}

// Record is one line of the JSONL manifest.
type Record struct {
	ID        string `json:"id"`
	OK        bool   `json:"ok"`
	Plies     int    `json:"plies"`    // solver moves checked
	MinGapCp  int    `json:"minGapCp"` // smallest PV1-PV2 gap over the solver's moves, capped at GapCap
	Nodes     int64  `json:"nodes"`    // nodes searched for this puzzle, all searches
	SFVersion string `json:"sfVersion"`
	Reason    string `json:"reason"` // "best" when every solver move was the engine's best; otherwise how it passed or why it failed
}

// Check replays the puzzle. At each solver ply (odd index) it searches the position with MultiPV 2. The solver
// move passes if it is the engine's best move; or it keeps a forced mate when the best move mates (any mating
// move is accepted, which covers alternative checkmates on the final ply); or its score is within cfg.TolCp of
// the best. A move outside the top two lines is scored with a second search restricted to it ("searchmoves").
func Check(ctx context.Context, s uci.Searcher, p puzzles.Puzzle, cfg Config) (Record, error) {
	rec := Record{ID: p.ID, OK: true, MinGapCp: GapCap, SFVersion: s.Name()}
	if err := s.NewGame(ctx); err != nil {
		return rec, err
	}
	var notes []string
	for i := 1; i < len(p.Moves); i += 2 {
		played, sol := p.Moves[:i], p.Moves[i]
		r, err := s.Analyze(ctx, uci.Request{FEN: p.FEN, Moves: played, Nodes: cfg.Nodes, MultiPV: 2})
		if err != nil {
			return rec, err
		}
		rec.Nodes += r.Nodes
		rec.Plies++
		if r.BestMove == "" || len(r.Lines) == 0 || len(r.Lines[0].PV) == 0 {
			return fail(rec, fmt.Sprintf("ply %d: no legal move for the solver", i)), nil
		}
		best := r.Lines[0]
		gap := GapCap
		if len(r.Lines) > 1 {
			gap = clamp(best.Score.Value()-r.Lines[1].Score.Value(), 0, GapCap)
		}
		rec.MinGapCp = min(rec.MinGapCp, gap)

		var score uci.Score
		found := false
		for _, l := range r.Lines {
			if len(l.PV) > 0 && l.PV[0] == sol {
				score, found = l.Score, true
				break
			}
		}
		if !found {
			r2, err := s.Analyze(ctx, uci.Request{FEN: p.FEN, Moves: played, Nodes: cfg.Nodes, MultiPV: 1, SearchMoves: []string{sol}})
			if err != nil {
				return rec, err
			}
			rec.Nodes += r2.Nodes
			if r2.BestMove != sol || len(r2.Lines) == 0 {
				return fail(rec, fmt.Sprintf("ply %d: %s is not a legal move", i, sol)), nil
			}
			score = r2.Lines[0].Score
		}

		last := i == len(p.Moves)-1
		bs := best.Score
		switch {
		case sol == r.BestMove:
		case score.IsMate && score.Mate > 0 && bs.IsMate && bs.Mate > 0:
			notes = append(notes, fmt.Sprintf("mate@%d", i))
		case last && score.IsMate && score.Mate == 1:
			notes = append(notes, fmt.Sprintf("checkmate@%d", i))
		case bs.Value()-score.Value() <= cfg.TolCp:
			notes = append(notes, fmt.Sprintf("tolerance@%d(%+dcp)", i, score.Value()-bs.Value()))
		default:
			return fail(rec, fmt.Sprintf("ply %d: %s scores %s, engine prefers %s at %s", i, sol, score, r.BestMove, bs)), nil
		}
	}
	rec.Reason = "best"
	if len(notes) > 0 {
		rec.Reason = strings.Join(notes, ",")
	}
	return rec, nil
}

func fail(r Record, why string) Record {
	r.OK = false
	r.Reason = why
	return r
}

func clamp(v, lo, hi int) int { return max(lo, min(v, hi)) }
