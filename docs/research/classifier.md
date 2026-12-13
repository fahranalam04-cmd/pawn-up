# Move classifier: diagnosis and fix

Branch `fix/classifier`, merged into main on 2026-12-04 ("Merge M1: classifier fix", then "Merge classifier review fixes"). The files that changed are `src/coach.js`, the engine/analysis section of `src/play.js` and its classify call sites, and the new tools in `src/tools/`.

## How the page fed the classifier (v23)

- **One analysis path for everything.** `analysis(fen)` in play.js does `go depth 14 movetime 2500` with MultiPV 3 and Hash 32. The live coach (`rateMove` → `liveFeedback` / `oppFeedback`), Game Review (`computeReview`) and "retry your mistakes" all use it. A is the position before the move, B the position after.
- **The time cap made the depth vary.** The cap is 2.5 s, and in live play the same single-thread worker also runs the bot's searches. On a busy PC the search could stop at whatever depth it had reached, so labels changed with machine load. Even idle Node only reached depth 12 on some positions.
- **Two searches compared against each other.** When the played move was not one of A's top 3 lines, `classify` measured its loss against `B.e`. B is a different search: one ply deeper, with the other side to move.

## Root causes found

1. **Brilliant on fake sacrifices.** `sacrifice()` ran a one-square static exchange count (SEE) on every piece. It missed counter-captures, x-ray defenders, queen trades and pieces that were already lost. Real cases from the bench:
   - Nd7, where the knight was already attacked by a pawn and Qxd7 is met by Qxe3+.
   - Nxe4, where the queen "hangs" but Bxd8 Nxd2 trades it back.
   - Qxe7, an x-ray defence (Qxe7 Nxe7 Rxe6).
2. **Brilliant in already-won games.** The only "not completely winning" check was best-line win chance ≤ 95%, which is about +8. Beginner-game positions at +5 to +7 that left a piece en prise were called Brilliant: 4 of the 4 Brilliants in the beginner-game sample.
3. **That same check blocked real mating sacrifices.** When the sacrifice leads to forced mate, the win chance is 100%, so it could never be Brilliant (for example Qe8+ Rxe8 Rxe8#). It was called Great instead.
4. **Cross-search scoring.** The played move was scored from B when it wasn't in A's lines. Combined with cause 1, moves outside the top 3 got "Best", and then "Brilliant" (Bf5 and Nd4 in the beginner games).
5. **Load-dependent depth (live coach).** With a 300 ms cap, roughly a heavily loaded PC, depth fell to 9. v23's labels then differed from its own 2.5 s labels on 22.7% of moves (131/577). 15 of those moved in or out of Brilliant/Great or Mistake/Miss/Blunder.
6. **Mates compared as win chances.** Once the played move is scored properly, a win chance of 0.00002 against 0 rounds to "equal". So "walk into mate in 2 when lost" or "skip a forced mate" could be called Best. This is now handled explicitly.

## Changes

### coach.js

- **`qGain(g)`:** a small material-only capture search covering every capture on the board, so pins, x-rays and counter-captures are handled. Captures that walk into mate still count as winning the piece.
- **`sacrifice()` is rebuilt on `qGain`.** A move counts as a sacrifice only when all of these hold:
  - the opponent's best capture sequence nets at least 2 more than the move took;
  - that gain also beats the best capture elsewhere on the board;
  - the first thing taken is a piece, not a pawn;
  - that piece wasn't already hanging (the moved piece at its old square, or a piece left where it hung);
  - the move isn't a promotion;
  - when the move answers a check, only the moved piece counts.
- **`classify()` accepts `P`:** the played move searched with `searchmoves` at the same depth. `playedEval` uses A's lines first, then P, then B as a legacy fallback. Only the first two count as `same`, and Best, Great and Brilliant now require `same`.
- **A played move scored above A's best counts as Best**, and the loss is clamped at 0.
- **`isBest` respects mates.** A move is not Best if it gives up a forced mate or walks into one that the best move avoided.
- **Brilliant** now requires:
  - a sacrifice (as defined above);
  - Best, or loss ≤ 0.01;
  - not losing afterwards (win chance ≥ 50%);
  - the best alternative from A stays below +4 (81%). This replaces the best-line ≤ 95% rule, so mating sacrifices can be Brilliant.
- **Great** compares against the best other move rather than `lines[1]`.
- **Depth guard:** if A's shallowest line is below depth 10, neither Great nor Brilliant is awarded.
- **Unchanged:** the chess.com expected-points bands (0 / 0.02 / 0.05 / 0.10 / 0.20) and the explanation text. `explain` now uses the best alternative for the Great text. coach.js still loads as UMD in the page and in Node.

### play.js (engine/analysis section and classify call sites only)

- **Searches run to full depth.** `analysis()` keeps depth 14 and MultiPV 3. The cap is now 8 s, as a safety net only.
- **Lines record their depth** (`d`), and `slim()` keeps it.
- **`Engine` passes `searchmoves`.**
- **New `scoreMove(fen, u, A)`:** a cached `searchmoves` search at the same depth, run only when A's lines lack the move.
- **`rateMove` (live coach)** passes P. It also returns early if a new game or take-back happened while it waited.
- **`retryMove` passes P.**
- **Game Review** computes `rec.pm` (P for each move that needs it) and stores it with `anV = 3`. Older saved analyses (`anV 2`) are redone once.
- **Not changed:** `play.game.js` also calls classify, but `build.js` doesn't use it. (`play.old.js` did too; it has since been deleted.)

### Tools (`src/tools/`)

| File | What it is |
|---|---|
| `sf-page.js` | Node Stockfish with the page's exact settings, info parsing and result shape, plus `scoreMove`. It has a disk cache keyed by settings and an override for the time cap. |
| `classify-bench.js` | The regression bench. |
| `classify-cases.js` | 16 hand-checked positions, all verified legal by chess.js. |
| `make-bench-games.js` | Generates `classify-games.json`: 8 beginner-like games, 543 plies. |
| `classify-bench.out.txt` | Bench output, after. |
| `classify-bench.v23.out.txt` | Bench output, before. |

`coach-test.out.txt` was regenerated.

## Results

Same Stockfish, depth 14, MultiPV 3. The puzzle sample is 150 Lichess puzzles in 6 rating bands, 40% tagged sacrifice.

| Group (label counts) | v23 | after |
|---|---|---|
| Puzzle setup move (opponent's error): mistake/blunder/miss | 145/150 | 146/150 (the other 4 are in already-lost positions, where any move is "best") |
| Puzzle solver moves rated inaccuracy or worse | 0/391 | 0/391 |
| First solver move Brilliant, sacrifice-tagged puzzles | 24/60 | 39/60 |
| First solver move Brilliant, untagged puzzles | 7/90 | 1/90 (a deflection rook sacrifice) |
| Solver moves (sacrifice-tagged): brilliant / great / best / excellent | 28 / 73 / 65 / 1 | 46 / 56 / 64 / 1 |
| Solver moves (other): brilliant / great / best | 8 / 88 / 128 | 2 / 92 / 130 |
| Beginner games, 543 moves: brilliant / best / excellent / good / inaccuracy / mistake / miss / blunder | 4 / 224 / 155 / 84 / 33 / 20 / 5 / 18 | 0 / 231 / 150 / 79 / 40 / 18 / 4 / 21 |
| Hand-made cases | 7/16 | 16/16 |

The hand-made cases are 3 real sacrifices (Legal's mate Nxe5, back-rank Qe8+, Rxg6+) and 13 traps:
- already-hanging piece, queen traded back, x-ray, block check with the queen;
- promotion with check, recapture, even trade;
- 5 "won game, piece left en prise";
- lost position walking into mate in 2.

- **Live-coach stability.** v23 with a 300 ms cap (a busy PC) changed 22.7% of labels against v23 at 2.5 s. The new page doesn't stop early, so its labels don't depend on PC speed unless a search takes over 8 s. A browser check of the built page (live game, then Game Review) found depth 14/14/14 on every position and a `searchmoves` score stored (2.g4: mate −1). There were no console errors.
- **Run-to-run noise.** 17% of labels differ between the v23 run and the new run, but 96 of those are best↔excellent swaps. That is depth-14 noise plus a different hash state, not a classifier effect.
- **Run time.** A cold-cache bench run takes about 19 minutes, mostly the one-off searches. With the cache warm (`%TEMP%\pawnup-classify-bench-cache.json`) it takes about 2 minutes. Use `--n 60` for a cold run under 10 minutes.

How to rerun:

```
node src/tools/classify-bench.js                                         # new page settings + new coach
node src/tools/classify-bench.js --coach <old coach.js> --inputs v23     # v23 behaviour
node src/tools/classify-bench.js --movetime 300 --vs labels.json         # busy-PC stability, after a run with --out labels.json
```

## Review fixes (second commit, coach.js and tools only)

- **No Great or Brilliant when the move ends the game.** That covers mate, stalemate, insufficient material and `B.terminal`. Example: Bxf7 into bishop vs bare king. In level positions (win chance under 55%) a Brilliant also needs the strict best move.
- **The played-move score P now has to be deep enough.** P is `{ u, e, d }`; the page must pass `d`, the depth the searchmoves search reached.
  - P is comparable only when `d >= max(10, depth of A - 1)`.
  - A shallower P still sets the loss bands, but can't give Best, Great or Brilliant.
  - A P that scores above A's best gives Best only.
  - `classify` now returns `src`: `A`, `P`, `P-shallow`, `P>A` or `B`.
- **Mate distances count.** If you're being mated either way, letting it come sooner is at least an Inaccuracy, and a Mistake if it is 2 or more moves sooner. A slower mate is Excellent, not Best.
- **The capture search is rewritten on a plain board array.**
  - The old version used chess.js move lists, which cost about 1 ms each because chess.js builds move notation for every move.
  - The bench now averages 0.08 ms per call with a 1 ms maximum, and no call ran out of time or nodes. Before, 29 of 480 game-position calls timed out, with a worst case of 72 ms.
  - It is still capped at 60 ms or 20k nodes. If the cap is hit the result is "unknown", which means no sacrifice. Results are cached per position and move, so `explain` reuses them.
- **Removed the unreachable text** "Checkmate! And with a sacrifice on the way."
- **New `needsPlayedScore({ fen, u, A, inBook })` helper.** It returns false for book moves, a missing or terminal A, a move already in A's lines, forced moves, and moves that end the game. The page can skip the extra searchmoves search in those cases.
- **Bench after these fixes** (warm cache, all 150 puzzles plus games):
  - Hand-made cases: 18/18, with two new ones (the Bxf7 draw and mate in 5 cut to 4).
  - 6 of 1341 labels changed. 3 changed from Best to Inaccuracy or Mistake because they let a mate come sooner, and 3 changed from Best to Excellent because they mate more slowly.
  - The number of Brilliants is unchanged.
  - coach-test output is unchanged.

## Remaining known weaknesses

- **Noise between neighbouring labels.** Best/Excellent and Good/Inaccuracy still flip near the band edges at depth 14. That is the engine, not the classifier.
- **Win chances are rating-blind.** The Lichess formula is used for everyone, whereas chess.com's expected points depend on rating. For a 400-rated player, +3 is not "winning".
- **Great is still a gap rule** (best minus the best other line ≥ 0.2). It fires often in tactical positions; for example, 92 of 224 untagged solver moves are Great.
- **The +4 "already winning" cutoff is a judgement call.** Chess.com doesn't publish its number.
- **Pawn sacrifices are never Brilliant.** Neither are sacrifices that answer a check, except the moved piece.
- **Sacrifices beyond 10 plies of captures are missed.** `qGain` sees only captures, so a "sacrifice" whose material comes back after a quiet move is still counted, and one whose cost appears only after quiet moves is missed.
- **Live play is slower.** It now waits for the full-depth B search plus an occasional extra `searchmoves` search, about 0.3–1 s on an idle PC.
- **Some hand-made cases are regression-mined.** Several came from positions this classifier got wrong, so they are not an unbiased sample. The beginner games are engine-generated, not real games against the bots.
