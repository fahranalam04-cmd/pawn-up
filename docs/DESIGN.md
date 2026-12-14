# Pawn Up revamp: design (2026-12-04)

> **Status (2026-12-13):** this is the plan as written on Dec 4, kept for the record. What shipped went further. Notably, the puzzle set became 22,475 puzzles in eight tiers up to Super-GM (2700+), not about 15k rated 300–2000; the Maia bots (1100–1900), listed below as a possible follow-up, shipped; and features this plan does not cover were added, among them the 78-stop puzzle path and the Go puzzle and analysis service. M1 merged on Dec 4. The README describes what exists now.

Inputs: `docs/research/{puzzles,progression,learning,tech}.md`. Context: `docs/AGENT_BRIEF.md`.

Ground rules:
- The output is a single-file page built by `node src/build.js`.
- New features go in new files. One owner per file.
- Leave the user's sounds, the Classic pieces, the one-click hint and the move badge exactly as they are.
- Saved state in `pawnup.v2` must be migrated, never reset.

## Milestones and owners

| # | Milestone | Files owned |
|---|---|---|
| M1 | Classifier fix | `coach.js`, `tools/*`, the engine/analysis section of `play.js` (branch `fix/classifier`, in progress) |
| M2 | Puzzles revamp + progression | `tools/make-puzzles.js`, `puzzles.json`, `puzzle.head.js`, `puzzle.tail.js`, `puzzles.css`, `progress.js`, `progress.css`, the puzzle `<main id="view-puzzles">` block in `body.html` |
| M3 | Learn hub | `learn.js`, `learn.html`, `learn.css` |
| M4 | Bot revamp (starts after M1 merges) | `play.js` (bot/game parts), `bot.css`, the play view block in `body.html` |
| Review | after each milestone | read-only |

## Cross-module contracts (implement exactly; guard for absence with `window.PU && PU.x`)

```js
// progress.js (M2) -> window.PU.progress
PU.progress.record({ kind: 'puzzle', id, rating, userRating, themes, solved, clean, hinted, rated, replay })
  // -> events: [{ type: 'xp'|'level'|'goal'|'streak'|'mastery', ... }]
PU.progress.recordLesson({ id, stars /*0-3*/, firstTime /*bool*/ })  // -> events (counts toward the daily goal, gives XP)
PU.progress.state()        // read-only snapshot { level, xp, xpInLevel, xpForNext, today, goal, streak, best, themes, hist, mode }
PU.progress.mode           // 'full' | 'minimal' | 'zen'
PU.progress.onChange(fn)   // subscribe; returns an unsubscribe function
PU.progress.toast(text)    // non-blocking toast, respects mode (silent in zen)

// puzzle.tail.js (M2) -> window.PU.puzzles
PU.puzzles.query({ themes: ['fork'], minRating, maxRating, phase, limit, excludeSeen }) // -> puzzle objects { id, fen, moves[], rating, themes[] }
PU.puzzles.practice(themes /*array*/)   // switch to the Puzzles tab in Themed Practice mode on those themes
PU.puzzles.rating()                     // the current puzzle rating

// play.js (already exported in the scaffold commit)
PU.Engine, PU.BOTS, PU.showView(view)
document 'pu:view' CustomEvent, detail = view name

// play.js (M4) -> window.PU.playFrom
PU.playFrom({ fen, botId | botRating, you: 'w'|'b', title, goal })  // start a bot game from a position (Learn conversion drills)
```

## M2: puzzles

**Dataset.**
- Regenerate from `data/lichess_db_puzzle.csv.zst` (from https://database.lichess.org/, puzzles section). Stream it frame by frame; don't hold all the decoded text.
- Target about 15k puzzles, rated 300–2000, weighted to 400–1200 so the user has room to grow.
- Stratify by 100-point bucket × phase (opening, middlegame, endgame) × motif.
- Filters:
  - RD ≤ 90, plays ≥ 500, popularity ≥ 85 (relax to 70 for thin cells).
  - One puzzle per game.
  - Solver plies ≤ 6 under 700, ≤ 8 above that.
  - Drop puzzles whose themes are only the beginner-hostile ones from research §4.
- Keep the phase and length tags.
- Ship a compact encoding (theme-code table) so the page doesn't grow.
- Keep ids from the old set where they still qualify (saved progress refers to them). Unknown ids must be ignored gracefully.

**Picker.** Deficit-weighted sampling with cooldowns (research puzzles.md §2):
- Draw from the window [R−150, R+100], widening if the pool is thin.
- Phase mix 20/50/30, pawn endgames ≤ 5%. Same motif not within 3 puzzles; side and phase runs ≤ 3.
- Weak motifs ×1.5. After 3 misses in a row, serve an easy puzzle.

**Modes** (a segmented control above the board):
1. Rated (default). The theme label is hidden until the puzzle is solved.
2. Practice (themed, unrated). Pick one or more themes. Each theme has a short teaching blurb.
3. Review (Leitner spaced repetition of misses: next one, +1d, 3d, 7d, 21d; at most 15 a day; a badge shows how many are due).
4. Rush (3 minutes, 3 strikes, starting easy and getting harder; best score kept; unrated).
5. Daily (one puzzle per date via hash(date); the same for everyone).

Rated mode remains the fast grind loop.

**Progression** (research progression.md):
- XP never goes negative. Level curve: 100 + 25·L. Daily goal 3/5/10/20 (default 5). Streak with earned freezes.
- Theme mastery uses a decaying Beta, labelled New / Learning / Needs practice / Strong.
- Rating sparkline. A "Practice weakest" button.
- Display mode Full / Minimal / Zen, selected in the puzzle header:
  - Zen hides all progression UI and auto-advances after a solve.
  - Data still accrues in Zen.
  - No modals ever. Toasts don't take clicks.

## M3: Learn hub

A lesson engine with the research learning.md §3 schema. It runs on its own `PU.Board` in `#view-learn`. Home is a grid of sections; each lesson shows stars (shown only when progression mode isn't zen).

Sections and lessons, roughly in order:
1. **Board basics**: Name the square (30-second rounds, both orientations); Knight routes.
2. **Checkmates**:
   - Back-rank mate (mate-in-1 positions from `PU.puzzles.query({themes:['backRankMate'], maxRating: 1000})` plus the authored F4/F5).
   - Two-rook ladder (F3, then from the middle).
   - K+Q vs K (F1, mate within 10, the engine defends).
   - K+R vs K (F2, mate within 16).
3. **Safety habits** (the 400→800 jump):
   - Find the hanging pieces: generated from puzzle FENs, click them all.
   - What's the threat? After the opponent's setup move, click the attacked piece.
   - Blunder check: is this move safe? Uses a shallow engine.
4. **Tactics primers**: fork, pin, skewer, discovered attack, remove the defender, mate in 2. Each has a 3-line explanation, then 5 themed puzzles via `PU.puzzles.query`, then a "Practice more" button via `PU.puzzles.practice`.
5. **Openings**:
   - Traps to know: Scholar's-mate defence, Legal's trap, Fried Liver (and how to avoid it), Blackburne Shilling. Exact lines are in research §4.
   - The user plays the correct side; a wrong move is explained.
   - Link to the Openings tab for full repertoires.
6. **Endgames**: Square of the pawn (F8), Opposition (F9), and Convert a won position (queen up, F7) using `PU.playFrom` if it exists, otherwise its own simple engine loop.

Lesson completion calls `PU.progress.recordLesson`. State lives in localStorage `pawnup.learn`.

## M4: bot (after M1 merges)

1. **Assist panel** with toggles: hints, takebacks, eval bar, threat arrows, live move labels. An "unassisted" badge shows when all of them are off.
2. **Training-wheels levels**: warn before a hanging-piece move; the warnings fade.
3. **Human move timing**: log-normal with multipliers (tech.md §2).
4. **Event-driven chat**: each bot gets 3–4 lines for each trigger in tech.md §2, at most one line per 2 moves.
5. **Plausible blunders for low bots** instead of random moves: candidates are the top MultiPV moves plus shallow "natural" moves (captures, checks, development). Errors look like real hanging pieces.
6. **Adaptive suggestions**: after 2 wins, offer the next bot up; after 3 losses, offer one about 150 lower.
7. **`PU.playFrom`** for Learn drills.
8. **Natural coach voice** (the user asked for this: "not some ugly AI voice"):
   - Primary voice: the artifact `tts` capability, `await claude.use("tts")`, with the voices buttery/airy/glassy/rounded. Each coach gets its own voice and rate.
   - It needs `capabilities: {tts: {}}` at publish. It only works after a user gesture, speaks up to 2,000 characters per call, and `speak()` replaces any line still playing. Always catch rejections. If the result is `null` or `not_granted`, use the fallback.
   - Fallback: `speechSynthesis`, ranking voices so that Natural/Neural/Online (Edge) come first, then Google, then the rest. Never use the default robotic voice when a better one exists.
   - Speak short lines only: the coach's reaction plus a one-sentence reason, not the whole explanation. The text always stays on screen.
   - Include a voice picker with a preview button.

Maia (a human-like neural-net bot) is a possible follow-up: about 2.3 MB, GPL-3, and a one-day spike. It is not in this pass.
