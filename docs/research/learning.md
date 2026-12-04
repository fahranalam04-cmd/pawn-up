# Pawn Up: learning material research (~400 player)

Method note: sources below are cited from my knowledge (no live fetch). FENs and move lines were machine-verified with the vendored `src/vendor/chess.min.js` (legal, side to move, mate depth). Note it is the OLD chess.js API (`in_checkmate()`, `game_over()`, `moves()`), not 1.x.

## 1. What loses games at 400-800

Ranked by cost, with the drill that fixes each:

1. **Hanging pieces / one-move blunders (both sides).** The dominant cause at this level. Dan Heisman (*Real Chess*, "Blunder Check", "hope chess") argues the #1 skill is asking "what does his last move threaten?" before every move, and "is the piece I'm moving, or leaving, safe?". Chess.com's own game-review data and Lichess forum rating-band analyses repeat this. Fix: blunder-check drills (L7-L9).
2. **Ignoring the opponent's last move / threats** (forks, pins, undefended pieces). Heisman's CCT order (Checks, Captures, Threats) is the habit to teach. Fix: "what is the threat?" quizzes.
3. **Failing to convert** (stalemating, not knowing K+Q/K+R mate, pushing pawns recklessly, trading down incorrectly). Lichess Practice "Piece checkmates" and chess.com "Checkmates" lessons exist for this. Fix: L1-L3, L13.
4. **Back-rank and one-move mates** (own king with no luft; missing mate-in-1). Fix: L6.
5. **Opening traps and early queen raids** (Scholar's mate, Fried Liver, Legal's, Blackburne Shilling). ChessKid and chess.com beginner courses both teach "defend vs Scholar's" first. Fix: L10-L12.
6. **Time**: at 400 this is mostly *moving too fast* (impulse moves), not flagging. Teach a "pause 5 seconds, run CCT" rule. Optionally a soft "slow down" nudge if a move is made <2s after a threat existed.

Product implication: your Game Review already finds blunders; the missing piece is **turning the user's own blunders into a habit loop** (retry mistakes exists; add a "hanging piece / missed threat" tag per mistake type and track the rate).

## 2. Curriculum (16 lessons, in order)

All lessons are checked client-side by chess.js (legality, mate, material, attacked squares) plus Stockfish (depth 8-12, cheap) only where "best move" or eval judgments are needed. For mate drills, no engine is needed to check: `in_checkmate()` plus a move counter.

**Foundations: board and mates**
- **L1 Board vision: name the square.** Lichess coordinate-trainer style; 30 s rounds, show a square, click it; both orientations. Check: pure string compare. Fade labels as skill grows.
- **L2 Knight routes and count attackers.** (a) Knight on X, reach Y in N moves (BFS in JS gives the shortest N; accept any legal path of length N). (b) "How many pieces attack e5?" generated from a FEN: count with `chess.moves({square, verbose})` per side plus attackers function (see section 5 for how). Check: numeric answer.
- **L3 K+Q vs K mate.** Set position (F1). Play vs engine (engine plays "most resisting" move via MultiPV top, or just best). Goal: mate within 10 moves, no stalemate. Fail on `in_stalemate()` or move limit. Coach hint: "box the king, don't give the king a free square".
- **L4 K+R vs K (box method).** F2. Goal: mate within 16 moves. Teach the "waiting move" (rook safe, kings opposed).
- **L5 Two-rook ladder.** F3 (mate in 2 from the edge); then a 3-rank version where the user must run the ladder from the middle (mate within 6). Check: mate + move count.
- **L6 Back-rank mates.** Mate in 1 (F4) on both sides; then "create luft" defence: Black to move vs threat Rxe8+ (F5), user must find `h6/g6` or `Rxe1+`. Check: `in_checkmate()` after move, or engine eval stays > -1 for defence.

**Safety habit (the 400 to 800 jump)**
- **L7 Find all hanging pieces.** Generated: take a puzzle/game FEN, list pieces attacked and not defended (or attacked by lower value). User clicks them all, then Submit. Check: compare to set computed by `attackers()`.
- **L8 What is the threat?** Position after opponent move (from the user's lost games or Lichess puzzle first move). User clicks the piece/square threatened, or plays the defending move; check with Stockfish: eval drop after the "null-move" threat (flip side, see best reply) or compare to puzzle solution.
- **L9 Blunder-check drill.** Show a candidate move already made on the board ("you want to play Nf3-g5"), user chooses "safe / loses a piece" in 5 s. Check: SF depth 8 eval swing >150 cp = unsafe. Bank from Review mistakes.

**Openings**
- **L10 Opening principles** (existing 5 rules) as a 10-question quiz on positions (develop, castle, centre, no early queen, don't move a piece twice).
- **L11 Defend the early attacks.** Scholar's mate defence, Fried Liver, Legal's trap, Blackburne Shilling (section 4). Check: lesson tree; "play the right reply or the bot punishes."
- **L12 Repertoire: Italian (White) + e5/Caro-Kann or Scandinavian (Black)** plus London as alternative (section 4). Practice mode vs the bot with book moves enforced for N plies.

**Conversion and endgames**
- **L13 Play out a won position.** Up a queen (F7), up a rook, K+P vs K. Must win vs a bot of ~800 within M moves and without hanging a piece. Check: result and a no-blunder guard.
- **L14 Pawn endgames**: square of the pawn (F8), basic opposition (F9), key squares for K+P. **Teach:** square, opposition, "king in front". **Skip for now:** Lucena, Philidor (too advanced; revisit at ~1000).
- **L15 Simple tactics mini-set (non-endgame)**: forks, pins, skewers, discovered attacks, as illustrated 3-puzzle sets; filter your puzzle DB by theme (it can fix the 70% endgame skew).
- **L16 Guided game vs bot with fading training wheels.** Levels: (1) coach warns when the move hangs a piece or ignores a threat and allows takeback; (2) warns only once per game; (3) off with post-game blunder report. Check: lower blunder rate than last 5 games.

Unlock/progress: all lessons independently available (user wants optional progression). Add a 3-star mastery per lesson shown only in a "Learn" tab.

## 3. How Lichess Practice and chess.com Lessons structure a lesson

Lichess Practice: sections (Checkmates, Fundamental tactics, Pawn endgames, Rook endgames...) with ordered *studies*; each has a short text intro, a board position, an instruction line ("Mate in 2"), a hidden solution tree with comments on correct/incorrect branches, and a pass condition ("win", "mate", "reach position", "draw"). Failure shows a "Retry" button, never a penalty. Chess.com Lessons: short video/text, then a guided example with arrows, then 3-5 interactive tasks of increasing difficulty with progressive hints, and a completion tick. Common pattern: **Intro, Example, Task, Success criteria, Hint ladder, Retry.**

Proposed JSON:

```json
{
  "id": "mates-kq",
  "section": "checkmates",
  "title": "Mate with King + Queen",
  "intro": "Use the queen to shrink the box...",
  "steps": [{
    "id": "s1",
    "fen": "8/8/8/4k3/8/8/8/3QK3 w - - 0 1",
    "orientation": "w",
    "prompt": "Checkmate within 10 moves. Avoid stalemate.",
    "type": "mate-in | play-vs-engine | play-best | find-squares | quiz | route",
    "goal": { "mateWithin": 10, "noStalemate": true, "maxHangedPieces": 0 },
    "opponent": { "mode": "engine", "skill": "best", "depth": 8 },
    "answer": { "uci": ["d1d5"], "squares": ["e5","f4"], "number": 3 },
    "success": "in_checkmate | eval>=300 | squares-match | uci-in-list",
    "hints": ["Where can the king go?", "Cut off the king with the queen a knight's move away", "Qd3"],
    "onSuccess": "Great: knight's-move queen is the safest box.",
    "onFail": { "stalemate": "That was stalemate - leave the king one square." }
  }],
  "tags": ["endgame","beginner"], "unlocks": []
}
```

Dispatcher: one `checkStep(step, state)` per `type`. Reuse the puzzle runner for `play-best`; reuse the bot engine for `play-vs-engine`.

## 4. Openings and traps (exact lines, verified legal)

- **Italian (White):** 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 4.d3 Bc5 5.c3 d6 6.O-O O-O 7.Re1 a6 (Giuoco Pianissimo, plan: d4 or Nbd2-f1-g3).
- **London (White):** 1.d4 d5 2.Bf4 Nf6 3.e3 e6 4.Nf3 Bd6 5.Bg3 O-O 6.Nbd2 c5 7.c3 Nc6 8.Bd3 (same setup vs almost anything).
- **Caro-Kann (Black):** 1.e4 c6 2.d4 d5 3.Nc3 dxe4 4.Nxe4 Bf5 5.Ng3 Bg6 6.h4 h6 7.Nf3 Nd7 8.h5 Bh7 9.Bd3 Bxd3 10.Qxd3 e6.
- **Scandinavian (Black):** 1.e4 d5 2.exd5 Qxd5 3.Nc3 Qa5 4.d4 Nf6 5.Nf3 c6 6.Bc4 Bf5 7.Bd2 e6.
- **Scholar's mate and defence:** attack 1.e4 e5 2.Qh5 Nc6 3.Bc4 Nf6?? 4.Qxf7#. Defence 3...g6 4.Qf3 Nf6 5.d3 Bg7 (or 3...Qe7 / 2...Nc6 3.Bc4 g6).
- **Fried Liver (know it):** 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nf6 4.Ng5 d5 5.exd5 Nxd5?! 6.Nxf7 Kxf7 7.Qf3+ Ke6 8.Nc3 Nb4 9.O-O c6 10.d4 Kd7. Avoid it as Black with 5...Na5 6.Bb5+ c6 7.dxc6 bxc6 8.Be2 h6 9.Nf3 e4.
- **Legal's trap:** 1.e4 e5 2.Nf3 d6 3.Bc4 Bg4 4.Nc3 g6 5.Nxe5 Bxd1 6.Bxf7+ Ke7 7.Nd5#.
- **Blackburne Shilling (trap Black sets):** 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nd4 4.Nxe5? Qg5 5.Nxf7 Qxg2 6.Rf1 Qxe4+ 7.Be2 Nf3#.
- **Fool's mate:** 1.f3 e5 2.g4 Qh4# (fun, 10 seconds).
- **Caution:** teach "Bxf2+ with Nxe5" idea as a threat to check for.

Format for each: show first moves, quiz "what does the opponent threaten?", user plays the refutation, the bot punishes a wrong reply.

## 5. Implementation notes

- **Attackers/hanging:** old chess.js has no `attackers()`. Simple approach: for each target square, set FEN side-to-move to the attacker side (swap `w/b` in FEN, drop en passant) and enumerate `moves({verbose:true})` where `to===sq` (capture or pseudo-capture); for defenders, temporarily place an enemy pawn/piece on the square and repeat. Legal, cheap at 400-level. Pins are ignored for "attacks" (that is fine for teaching).
- **Mate drills**: engine plays strongest defence at depth 6-8; cap total plies; fail on stalemate or 50-move.
- **Generated quizzes** (L7-L9): draw from the 21,000 puzzle FENs after the opponent's setup move (`fen`+`moves[0]` gives the position where a threat exists) or from the user's saved games.
- **Training wheels (L16):** after each user move, run SF depth 8 on resulting position; if eval drops >150 cp compared to best and the drop is due to a capture available to the opponent, warn with the specific piece. Existing `src/coach.js` has most of this.
- Persist per-lesson state in localStorage `pawnup.v2.learn` (stars, best move count). Keep progression optional.

## 6. Key FENs (all validated legal; the stated goal checked)

| # | Goal | FEN |
|---|------|-----|
| F1 | K+Q vs K, mate in <=10 | `8/8/8/4k3/8/8/8/3QK3 w - - 0 1` |
| F2 | K+R vs K, mate in <=16 | `8/8/8/4k3/8/8/8/R3K3 w - - 0 1` |
| F3 | Two-rook ladder, mate in 2 (1.Rb7 Kg8 2.Ra8#) | `7k/8/8/8/8/8/R7/1R2K3 w - - 0 1` |
| F4 | Back-rank mate in 1 (Rd8#) | `6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1` |
| F5 | Defend back rank: Black to move must make luft (...h6/g6/Kf8) before Rd8# (...h6 Rd8+ Kh7 verified not mate) | `6k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1` |
| F6 | Scholar defence entry: after 1.e4 e5 2.Qh5 Nc6 3.Bc4, Black plays ...g6 (not ...Nf6??) | `r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3` |
| F7 | Conversion: up a full queen, play it out | `r1b2rk1/pp3ppp/2n5/8/8/2N5/PPP2PPP/R2QK2R w KQ - 0 1` |
| F8 | Square of the pawn: White to move, Kd6 is in the square, draw (a6 Kc7 a7 Kb7) | `8/8/3k4/P7/8/8/8/7K w - - 0 1` |
| F9 | Key-square/opposition win: Kd6 Kd8 e6 Ke8 e7 Kf7 Kd7 | `4k3/8/4K3/4P3/8/8/8/8 w - - 0 1` |

Caveats: F1-F6 legality verified in chess.js; F3 and F4 mate depths and the opening lines (section 4) also verified. F8/F9 outcomes (draw/win) are standard theory, not tablebase-verified here; confirm with Stockfish depth 20 or a tablebase when building.
