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

// WinCp is the least score (cp, solver's view) that counts as winning.
const WinCp = 150

// KeepWinCp is the bar for the engine's best move at later solver plies (the first ply must reach WinCp).
const KeepWinCp = 100

// AmbiguousGapCp: at a solver ply that is not a forced mate, a PV1-PV2 gap below this marks the puzzle ambiguous.
const AmbiguousGapCp = 50

// Config sets the search budget and the acceptance tolerance.
type Config struct {
	Nodes int64 // node budget per search
	TolCp int   // a non-best solver move passes if it scores within TolCp of the best move
	// PuzzleTimeout bounds one puzzle in Run (0 = none). A puzzle that times out is reported as an error, not written.
	PuzzleTimeout time.Duration
}

// Record is one line of the JSONL manifest.
type Record struct {
	ID       string `json:"id"`
	OK       bool   `json:"ok"`
	Plies    int    `json:"plies"`    // solver moves checked
	MinGapCp int    `json:"minGapCp"` // smallest PV1-PV2 gap over the solver's moves, capped at GapCap
	// Ambiguous: at some solver ply that is not a forced mate, the best two moves are within AmbiguousGapCp of each
	// other, so an equally good alternative exists that the page would mark wrong. Informational; it does not fail.
	Ambiguous bool   `json:"ambiguous,omitempty"`
	Nodes     int64  `json:"nodes"` // nodes searched for this puzzle, all searches
	SFVersion string `json:"sfVersion"`
	Reason    string `json:"reason"` // "best" when every solver move was the engine's best; otherwise how it passed or why it failed
}

// Check replays the puzzle. At each solver ply (odd index) it searches the position with MultiPV 2 and applies
// these rules (see services/README.md):
//
//   - First solver ply: the best line must be winning for the solver (>= WinCp or a positive mate), else "not winning".
//   - Every solver ply: the position after the solver's move must still be winning (>= WinCp or a positive mate);
//     for the engine's own best move after the first ply the bar is KeepWinCp, so a +1.4 finish is not rejected.
//   - Best line is mate in N: the solver move passes if it is the best move, or it also mates in at most N+2.
//     On the final solver ply the only other move that passes is a checkmating move (mate in 1).
//   - Otherwise the solver move passes if it is the best move, or scores within cfg.TolCp of the best.
//
// A move outside the top two lines is scored with a second search restricted to it ("searchmoves"). The record is
// marked Ambiguous when, at a solver ply that is not a forced mate, the best two lines are less than AmbiguousGapCp
// apart (an equally good alternative exists, which the page would mark wrong). That does not fail the puzzle.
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
		bs := best.Score
		bestMate := bs.IsMate && bs.Mate > 0
		gap := GapCap
		if len(r.Lines) > 1 {
			gap = clamp(bs.Value()-r.Lines[1].Score.Value(), 0, GapCap)
		}
		rec.MinGapCp = min(rec.MinGapCp, gap)
		if !bestMate && gap < AmbiguousGapCp {
			rec.Ambiguous = true
		}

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

		need := WinCp
		if i > 1 && sol == r.BestMove {
			need = KeepWinCp // the engine's own move after the first ply only has to keep a clear edge
		}
		if i == 1 && !winning(bs, WinCp) {
			return fail(rec, fmt.Sprintf("ply %d: not winning, best play scores %s", i, bs)), nil
		}
		if !winning(score, need) {
			return fail(rec, fmt.Sprintf("ply %d: not winning after %s, it scores %s (engine best %s at %s)", i, sol, score, r.BestMove, bs)), nil
		}
		last := i == len(p.Moves)-1
		switch {
		case sol == r.BestMove:
		case bestMate && last && score.IsMate && score.Mate == 1:
			notes = append(notes, fmt.Sprintf("checkmate@%d", i))
		case bestMate && last:
			return fail(rec, fmt.Sprintf("ply %d: %s scores %s, only a checkmate passes on the final ply (engine %s at %s)", i, sol, score, r.BestMove, bs)), nil
		case bestMate && score.IsMate && score.Mate <= bs.Mate+2:
			notes = append(notes, fmt.Sprintf("mate@%d", i))
		case bestMate:
			return fail(rec, fmt.Sprintf("ply %d: %s scores %s, slow mate: needs mate in at most %d (engine %s at %s)", i, sol, score, bs.Mate+2, r.BestMove, bs)), nil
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

// winning reports whether a score (from the solver's point of view) is a win: at least minCp, or a positive mate.
func winning(s uci.Score, minCp int) bool {
	if s.IsMate {
		return s.Mate > 0
	}
	return s.CP >= minCp
}

func fail(r Record, why string) Record {
	r.OK = false
	r.Reason = why
	return r
}

func clamp(v, lo, hi int) int { return max(lo, min(v, hi)) }
