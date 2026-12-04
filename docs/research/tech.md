# Pawn Up: technology research (2026-12-04)

Verified = fetched/measured today. "From memory" = not re-checked; confirm before building on it.

## 1. Human-like low-rated bots

**(a) Current approach** (MultiPV 6 + softmax T + random "fun" move). Weakness: the `rand` branch plays moves no 400 would, and softmax over engine scores blunders "by eval", not in the typical beginner way (hanging a piece, missing a one-move threat).

**(b) Stockfish `UCI_LimitStrength`/`UCI_Elo`/`Skill Level`.** Verified: `UCI_Elo` has min 1320, max 3190, and only works with `UCI_LimitStrength` on ([UCI wiki](https://github.com/official-stockfish/Stockfish/wiki/UCI-&-Commands)). So it cannot reach 250-1300. `Skill Level` goes 0-20 (lichess fishnet maps its levels 1-8 to skill -9..20 with depth 5 for levels 1-5 and 50-300 ms, verified in [fishnet api.rs](https://github.com/lichess-org/fishnet/blob/master/src/api.rs)). From memory it adds random noise to MultiPV scores, i.e. the same trade-off as (a), not human error patterns. Elo labels are CCRL-based, not chess.com. Verdict: skip as the main mechanism.

**(c) Maia** ([CSSLab/maia-chess](https://github.com/CSSLab/maia-chess), GPL-3.0). Nine lc0 nets, maia-1100 to 1900; `maia-1100.pb.gz` is 1,313,193 bytes (verified). An f32 ONNX conversion (`maia-1100.onnx`, 3,483,872 bytes) is at [huggingface.co/cstr/maia-chess-onnx-opset15](https://huggingface.co/cstr/maia-chess-onnx-opset15), declared GPL-3.0-or-later. Do NOT use the `-opset15` files there: the card says they are mis-converted. Use the plain `maia-1100.onnx`. Its tensors: input `/input/planes` [1,112,8,8] f32; outputs `/output/policy` [1,1858] (already in lc0 move-vocabulary order) and `/output/wdl` [1,3]. Sanity check from the card: Maia-1500 at the start position ranks e2e4 > d2d4 > c2c4.

- **Option A (preferred): own JS forward pass.** About 0.87M parameters (3.48 MB / 4); a 64-wide residual tower on 8x8 is tens of millions of multiply-adds (my estimate; confirm layer shapes), so plain Float32Array JS should take tens of ms. Build once (Python `onnx` package): dump initializers plus the policy gather table, store as fp16, gzip, base64-inline, decode with `DecompressionStream('gzip')`. Adds about 2.3 MB, under the 5 MB extra budget. Validate against `onnxruntime-node` at build time on about 100 positions (black to move, castling, en passant, promotions); the e2e4 check alone cannot catch flip/mirror/castling-plane bugs.
- **Option B: onnxruntime-web from a CDN** plus the inlined 3.5 MB model. Measured: `ort-wasm-simd.wasm` v1.17.1 is 10.55 MB on jsDelivr, so a 10.5 MB runtime download, no offline use, and the same sandbox/CSP question as section 5 (script tags work, wasm fetch is untested). Simpler code, worse runtime.
- Risks: policy head is a conv mapped to 1858 moves by a gather table inside the ONNX (extract it); the 112-plane encoding must be exact. Time-box a spike to one day.

**Encoding sketch (lc0 "classical" input, from memory; verify with the sanity check):**
```
// side to move = "us". If black to move, mirror the board vertically and swap colours.
planes[0..5]   = our P,N,B,R,Q,K bitboards      planes[6..11] = their P,N,B,R,Q,K
planes[12]     = repetition flag (0)
// history slots 1-7: feed the real previous 7 positions (the game is in progress); slot 0 = current
planes[104..107] = castling: us-queenside, us-kingside, them-queenside, them-kingside (all-ones plane if allowed)
planes[108] = 1 if black to move   planes[109] = halfmove clock   planes[110] = 0   planes[111] = 1
logits = forward(planes)                       // Float32Array(1858)
for each legal move m: i = IDX[uciForPerspective(m)]   // mirror ranks for black; queen promos = plain move
p = softmax(logits[i] / temp) over legal moves only
```
`IDX` is the lc0 policy vocabulary (underpromotions as `a7a8n/b/r`); take it from lc0's `policy_index.py` (GPL-3, from memory) or the ONNX.

**How strong is it?** Maia-1100 is a *prediction* of 1100-lichess-rated humans, and it has no search. The lichess bots maia1/maia5/maia9 play at roughly 1500-1700 lichess blitz (from memory; check their profiles). That is far above a 400 chess.com player, so raw Maia is the wrong strength for Pip/Mo/Tess. It is the right *error model*.

**(d) chess.com/lichess bots:** lichess uses Skill Level + depth + short movetime (above). chess.com publishes no method (from memory: engine limits plus scripted personality). Nothing better than (a).

**Recommendation: hybrid "plausible blunder" sampler** for bots <= ~1000:
1. Maia-1100 policy over legal moves (temperature 1 to 2 for flatter). Keep the top 6 to 8 moves: these are moves real humans consider.
2. Score only those candidates with Stockfish at depth 3-4 (`go searchmoves ...`, cheap).
3. Pick with weight `maia_p^a * exp(-loss_cp / T)`. For low bots use a large T (about 250-400 cp) and a >= 1, so they do hang pieces, but only via moves Maia thinks humans play.
4. Bots >= 1200 can stay on the current approach.
Fallback if the spike fails: keep (a), but make the `rand` branch pick only moves that Stockfish depth 2 says lose >= 150 cp AND that capture, check or develop, so errors look like real hanging pieces.

**Licence note:** Stockfish is already GPL-3 and is inlined, so the page is already a GPL-3 combined work. Maia weights and chessground are also GPL-3, so adding them adds no new class of obligation. You must still ship the licence texts and a source link/notice in the page footer.

## 2. Bot presentation (chess.com-style; from memory)

Already done: avatar + bio, coach commentary, review with accuracy and retry. Add: an **assist panel** with independent toggles (Hints, Takebacks, Eval bar, Show threats/hanging pieces, live move labels) and an "unassisted" badge; **adaptive difficulty as an offer only** (after 2 wins suggest the next bot; after 3 losses suggest one ~150 lower).

**Chat triggers** (3-4 variants per bot voice; max one line per 2 moves): game start; opening recognised; bot captures / loses a piece; user hangs a piece (bot notices only if rated > 700); bot hangs a piece ("oops"); check; castling; promotion; queen trade; user blunder (swing >= 20 pts) vs. great move; bot eval turning winning/losing (confident vs. nervous); user moving very fast 3x; user takebacks 2+; endgame reached; draw/resign; mate/stalemate/win/loss; rematch.

**Move time** (log-normal: mostly quick, long tail): `t = clamp(median * c * exp(0.45 * N(0,1)), 0.4s, 9s)`; median 1.6 s for bots <= 700, 1.2 s for 1000-1600, 0.9 s for 1800+. Multipliers `c`: single legal move 0.25; recapture 0.4; book move 0.5; check/king attacked 1.4; >= 35 legal moves with a capture 1.5; top two moves within 30 cp 1.7; eval just swung >= 100 cp 1.8. Hold 300-600 ms after the user's capture.

## 3. Move classification

**chess.com** (verified from [their help article](https://support.chess.com/en/articles/8572705-how-are-moves-classified-what-is-a-blunder-or-brilliant)): by expected points (win chance 0..1) lost vs. the best move: Best 0; Excellent <= 0.02; Good 0.02-0.05; Inaccuracy 0.05-0.10; Mistake 0.10-0.20; Blunder >= 0.20. Great = move critical to the outcome (turns losing to equal / equal to winning, or the only good move). Brilliant = a good piece sacrifice that is best or near best; you must not be in a bad position afterwards or already completely winning before it; both are more generous for newer players. Miss = failing to exploit an opponent's mistake so you end equal/worse instead of winning. Eval-to-win-chance depends on rating.

**lichess** (verified in [lila Advice.scala](https://github.com/lichess-org/lila/blob/master/modules/tree/src/main/Advice.scala) and [scalachess eval.scala](https://github.com/lichess-org/scalachess/blob/master/core/src/main/scala/eval.scala)): `winningChances(cp) = 2/(1+exp(-0.00368208*cp)) - 1`, range [-1,1], cp ceiled (to +-1000, from memory); `winPercent = 50 + 50*that`. Thresholds on the [-1,1] scale are 0.1 / 0.2 / 0.3 for inaccuracy / mistake / blunder. **That equals 5 / 10 / 15 win-percentage points, not 10/20/30** (the brief's figure is wrong by 2x). Accuracy per move = `103.1668 * exp(-0.04354 * winDiff) - 3.1669 (+1 bonus)`, winDiff in win-% points.

**Recommended thresholds** (win-% points lost, mover's POV, lichess sigmoid; chess.com's bands x 100 are used as the numbers, but its curve is rating-dependent, so this is an approximation):
| Label | Rule |
|---|---|
| Best | played = engine top move, or loss <= 0.5 |
| Excellent | loss < 2 |
| Good | loss < 5 |
| Inaccuracy | 5 to <10 |
| Mistake | 10 to <20 |
| Blunder | >= 20 |
| Miss | loss >= 10 and opponent's last move was an inaccuracy or worse and win% before your move >= 70 and after <= 60 (replaces Mistake/Blunder label) |
| Great | played = top move AND (second-best line loses >= 15 pts vs best, from the SAME MultiPV search at depth >= 14, more than one legal move, not a plain recapture) OR the move changes the result class (losing<->equal<->winning) |
| Brilliant | see below |

**Brilliant (strict):** top-1 or within 3 pts of best; win% after >= 45 and before <= 85; and a *real* sacrifice tested on the engine PV, not SEE: play the first 6 PV plies, require mover net material <= -2 at the end AND the opponent's PV reply actually takes it. Exclude recaptures, promotions, book moves, mate-avoidance (those are Great). Cap about 2 per game.

**Pitfalls of homemade classifiers:**
1. *Mixed depths:* `analysis()` uses `depth 14` AND `movetime 2500`; on a loaded PC the time cap hits first and depth varies. Use depth-only (or fixed nodes) for review and one search per position (before = parent, after = child, sign-flipped), as the code does.
2. *MultiPV:* compare lines only within one search (lines[0] vs lines[1]) at depth >= 12-14; a single legal move is forced, not Great. Drop lowerbound/upperbound lines (your wrapper does).
3. *Naive SEE brilliancies:* capture-recapture, or a "hanging" piece the opponent cannot take (pin, mate threat), looks like a sacrifice. Test on the PV.
4. *Mate scores:* map mate to +-1000 cp before the sigmoid (mate-in-3 vs mate-in-9 is no loss, but winning mate -> +300 cp is a real loss; allowing forced mate is a Blunder). Keep one sign convention; checkmated = mated, stalemate = 0. Label book moves before any math.

## 4. Libraries

| Library | Licence | Verdict |
|---|---|---|
| chessground 9.2.1 | GPL-3.0-or-later (verified) | Optional. Excellent board (arrows, drag, animation), but GPL-3 is fine only because Stockfish is already GPL-3; then the whole page is offered under GPL-3. If the owner wants a permissive release, avoid. |
| chess.js 1.4.0 | BSD-2-Clause (verified) | **Adopt** when convenient: you are on 0.10.3 (BSD-2 too). API names changed (`in_check()` became `isCheck()`, etc.); budget a migration plus test run. No urgency. |
| cm-chessboard 8.15.8 | MIT (verified) | Fine if you ever replace the custom board; you do not need to. |
| lichess chess-openings | CC0 (verified) | Already used. |

## 5. Tablebase

Verified by curl today: `GET https://tablebase.lichess.ovh/standard?fen=<FEN, _ for spaces>` (the host the API spec documents is `tablebase.lichess.org`, which returned the same 200 and `Access-Control-Allow-Origin: *`; prefer `.org`). Headers: `Access-Control-Allow-Methods: GET,OPTIONS`, `Cache-Control: max-age=1209600`. A KQK position returned `category: win, dtm: 13`; fields are `category`, `dtz`, `dtm`, and `moves[]` with `uci`, `san`, `category`, `dtz`, `dtm`; `/standard/mainline` gives the optimal line. Coverage is Syzygy 7-man (from memory). The [spec](https://github.com/lichess-org/api/blob/master/doc/specs/tags/tablebase/standard.yaml) states no rate limit: use one request at a time, cache per FEN, back off on 429.

**Untested caveat:** CORS permits it, but I did not test inside the claude.ai artifact sandbox, whose CSP may block `fetch()` to other hosts (the repo has no external fetch today; only script tags from cdnjs, and `core.js` already notes a sandboxed page may not allow some fetches). Make one test fetch before designing around it, and always fall back to Stockfish offline. Drill use: after each user move, check the new position's `category` is still a win for the user; if not, say "that throws away the win" and show the best `dtm` move.
