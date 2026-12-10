# Puzzle variety and matching for a 400-800 beginner

Sources: database.lichess.org (puzzle CSV: Popularity -100..100 from votes; Moves[0] is the opponent's move; OpeningTags only for puzzles before move 20; solves are Glicko-2 games); support.chess.com "How do puzzles work" (rated, Rush, Battle, Daily, Custom = former Learning mode, no rating risk); lichess.org/training/themes (403 to fetch; theme names below come from the known lichess theme list). NbPlays and RatingDeviation are not defined on the docs page; read them as attempt count and Glicko-2 uncertainty.

## 1. Modes

| Mode | What / why it helps | Client-only cost |
|---|---|---|
| Rated puzzles (exists) | Adaptive Elo; the core loop | done |
| Themed / custom practice | Pick a motif, no rating risk. Best for learning a pattern (chess.com Custom, lichess themes) | Low: a theme filter exists; add "unrated" flag and a 10-puzzle set with a result card |
| Retry failed (lichess "replay", chess.com review) | Spaced repetition on own mistakes; highest learning value per minute | Low-medium: localStorage queue (section 3) |
| Daily puzzle | Habit and streak. Make it deterministic: `hash(dateString) % pool`, same for everyone, no server | Very low |
| Puzzle Rush / Storm (3 min, 3 strikes, rising difficulty) | Fluency and speed; fun, optional progression. Use easy puzzles only (rating <= user rating) so it trains pattern recognition, not guessing | Low: timer + strikes + local best score |
| Streak (lichess: unlimited, one miss ends it) | Same idea without time pressure; nice for a calm beginner | Very low |
| Puzzle Battle | Needs a live opponent | Skip (could fake with a bot "ghost" score, not worth it) |
| Dashboard | Per-theme success rate; drives weakness targeting | Medium: store per-theme attempts and solves |

**Build these 5:** (1) Rated Journey (default), (2) Themed Practice, (3) Review Mistakes (spaced), (4) Rush (3 min, 3 strikes, easier pool), (5) Daily Puzzle. Add a per-theme stats screen as a side feature, because it feeds modes 2 and 3. Rush and Daily are the optional-progression, grind-fast outlets the user asked for.

## 2. Variety algorithm

Facts from the user: about 70% of 400-600 puzzles are tagged endgame (mostly pawn pushes and mate-in-N). Fix this by stratified sampling, not by the raw distribution.

**Rating window.** For player rating R (puzzle Elo): draw from [R-150, R+100], centred about R-25. Beginners need a high success rate (target 65-75%). Start new users near 500 on the Lichess scale. Widen to [R-250, R+150] if a stratum is empty. Lichess puzzle ratings differ from chess.com puzzle ratings, so call this scale "Pawn Up rating", not chess.com's. K = 32 for the first 20 puzzles, then 16-24.

**Tags to derive at load time** (cheap string split of Themes):
- phase = opening | middlegame | endgame (one of three tags, one per puzzle)
- motif = first matching entry of the beginner motif list (section 4), in priority order mate-pattern > fork/pin/skewer/... > hangingPiece
- length = oneMove (1 reply) | short | long | veryLong
- side = side to move from FEN (after Moves[0] is applied, the solver's side is the opposite of FEN's turn)
- piece = piece making the first solver move (from UCI square plus FEN)

**Target mix for the 400-1000 band** (per 100 puzzles, as soft targets):
- Phase: middlegame 50, opening 20, endgame 30. Most beginner games are decided in the opening/middlegame, so this is deliberately opposite to the raw data. Within endgame, cap pawn-only endgames at 5 of the 30.
- Motif: mateIn1/mateIn2 and mate patterns 25 (backRank 6, smothered/Anastasia/arabian etc. 4, other mates 15), hangingPiece/capture-free-piece 20, fork 15, pin 10, skewer 5, discoveredAttack 5, removeDefender/trappedPiece/deflection 10 combined, advanced themes (quiet move, attraction, sacrifice) 5, wildcards 5.
- Length: oneMove 25, short (2-3 moves of solver) 55, long 20, veryLong 0 at under 700; allow up to 5 at 800+.
- Side to move: 50/50 white/black, strictly alternating at random with a streak cap of 3.
- First-mover piece: cap any single piece type at about 35% of a 30-puzzle window; knights and bishops especially must show up, since queen-capture puzzles dominate otherwise.

**Algorithm (weighted sampling with cooldowns):**
1. Pool = puzzles in the rating window, not seen (or seen more than 30 days ago), passing the quality filters.
2. Maintain a ring buffer of the last 12 served puzzles with (motif, phase, side, piece, length).
3. Score each candidate: `w = base * cat(phase) * cat(motif) * cat(length)`, where `cat` = target share / actual share in the last 30 served (clamped to 0.3-3). This is deficit-weighted: under-served categories rise.
4. Cooldowns (hard): same motif not within the last 3; same phase at most 3 in a row; same side at most 3 in a row; same first piece at most 3 in a row; same opening tag not within the last 10.
5. Weakness boost: x1.5 for motifs where the user's recent solve rate is under 50% (needs at least 5 attempts). This keeps the mix balanced but nudges practice toward weakness.
6. Sample proportionally to `w` (no argmax, so it stays surprising). If the filtered pool is under 20, drop rules in order: piece cap, side cap, motif cooldown.
7. Every 8th puzzle is a "recycled success" from a solved-long-ago pool, for confidence. Optional.
- Themed Practice uses interleaving across 2-4 chosen themes, not one (section 3).

## 3. Learning science

- **Spaced repetition of failures.** Leitner boxes, in puzzle counts and days: miss -> requeue in the same session after 4-6 puzzles; then after 1 day, 3 days, 7 days, 21 days. Correct unaided on review: promote a box. Wrong: back to box 1. Retire after box 5. Hints or "show solution" count as a miss. Store `{id, box, due}` in localStorage; show a "due: N" badge. Cap 15 reviews per day so the queue never feels like debt.
- **Interleaving vs blocked.** Blocked practice (10 forks in a row) feels fluent but the user learns "it is a fork" from the label, not by recognising it. Interleaving (Rohrer and Taylor, math studies; Kornell and Bjork, 2008, on category learning) gives better transfer when the learner must discriminate between problem types. Recommendation: introduce a new motif blocked for the first 3-5 examples with a teaching blurb and the theme label shown, then switch to interleaved with the label hidden (reveal after the solve). Hide motif names in Rated mode; show them in Themed mode.
- **Session size.** 10 puzzles = one "set" with a summary card (solved, time, themes met, one takeaway); 20-30 puzzles is a good daily dose, 15-25 minutes. Offer "keep going" after each set. Stop-and-reflect beats grinding: after 3 consecutive failures, serve one easy puzzle (R-300) and optionally suggest a break.
- **Feedback.** After a wrong move, show why in one line (the theme blurb) and let the user try again once before revealing; the one-click hint stays untouched as requested.

## 4. Beginner themes (Lichess theme names)

**Great (the core list):**
- mateIn1: find the checkmate in one move. Check every checking move first.
- mateIn2: set up a mate that cannot be stopped.
- backRankMate: a king behind its own pawns, mated by a rook or queen on the back rank.
- hangingPiece: an undefended piece; take it for free.
- capturingDefender / removeDefender: take or chase the piece guarding something.
- fork: one piece attacks two or more targets (knight forks are the classic).
- pin: a piece cannot move because something more valuable stands behind it.
- skewer: attack the big piece so it moves and lose the one behind it.
- discoveredAttack and doubleCheck: move one piece to open a line for another.
- trappedPiece: a piece with no safe square; win it.
- attraction / deflection: lure or force a defender away.
- smotheredMate, anastasiaMate, arabianMate, hookMate, bodenMate: named mate shapes (teach after plain mates; keep to 3-5 patterns).
- exposedKing, advantage / crushing: "win material or a decisive edge" puzzles; good filler once the user has the basics.
- Phase tags for navigation: opening, middlegame, endgame (use the first two heavily).

**OK only above about 700 and with short length:** sacrifice, quietMove, interference, intermezzo, defensiveMove, clearance, xRayAttack, promotion (short only), rookEndgame (basics only), queenEndgame (tiny weight).

**Bad for true beginners (exclude or heavily downweight):** zugzwang, longstanding "pawnEndgame" with veryLong lines, `veryLong` in general, `enPassant` (rare and confusing, use only as a rare tip), `underPromotion`, `castling` tactics, `equality` goal puzzles (defend a draw feels like failure), `bishopEndgame`, `knightEndgame`, `queenRookEndgame`, `mateIn4`, `mateIn5`, `epic` multi-move sacrifices, `master`/`superGM` tags, puzzles with a single non-obvious quiet move in an endgame.
- The 70% endgame stat is almost certainly dominated by pawn-push and mate-in-N puzzles, which are the least rewarding. Strip pawn-only endgames to about 5% and mateIn3+ completely under rating 800.

## 5. Dataset curation

Filters (apply offline in the build script):
- RatingDeviation <= 90 (many lichess tools use < 100; lower means a trustworthy rating). Preferred: <= 80 for 400-800.
- NbPlays >= 500 for the target band (>= 1000 if the pool stays large), so ratings have converged.
- Popularity >= 85 (the Lichess scale tops at 100; this typically keeps a quarter to a third of puzzles). For thin buckets, relax to >= 70.
- Moves length: at most 6 solver plies in 400-700, at most 8 up to 1000 (drop veryLong).
- Drop banned themes (section 4) and puzzles whose only tags are the bad ones.
- De-duplicate by GameUrl (same game gives several near-identical puzzles): keep at most 1 per game, and at most 1 per OpeningTags sequence per rating decile where possible.
- Include the full rating span 300-1100 only: nothing above 1100 for a ~400 beginner, plus buffer.

**Size.** The current 21k puzzles is 2.9 MB (about 138 bytes each). Recommended: 12-15k, about 1.7-2.1 MB, stratified so that every (rating 100-point bucket) x (phase) x (top motif) cell has at least 40 puzzles, with 1.5k per 100-point bucket between 400 and 1000 (about 9k) and 3-5k spread across 300-400 and 1000-1200. Compress with a compact format: omit GameUrl (store the 8-char game id plus the colour and ply, or drop it), use a theme-code table (int ids instead of strings), and store UCI moves space-joined. This should be about 90-100 bytes/puzzle, so 15k stays below 1.5 MB. Do not go beyond about 20k; extra puzzles in the same cell add no variety, while they do cost load time and RAM on the shared PC.
