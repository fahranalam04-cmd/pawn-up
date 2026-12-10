# Difficulty tiers for Pawn Up: census-backed ladder

Scale note: every rating below is on the **Lichess puzzle rating scale**. It is not a FIDE, Lichess-game, or chess.com rating (section 6).
Data: `src/tools/tier-census.js` over `data/lichess_db_puzzle.csv.zst` (6,157,341 rows, ratings 399-3323); full numbers in `docs/research/tier-census.json`.
Quality definitions: strict = RD<=90, plays>=500, popularity>=85. Relaxed = RD<=90, plays>=300, popularity>=70 (superset of strict).
"Solver moves" = ceil((Moves-1)/2). A puzzle with M solver moves has 2M-1 solver plies, so the current `reject()` cap of 8 plies allows at most 4 solver moves; 5 solver moves needs 9 plies, 6 needs 11, 7 needs 13.

## 1. Recommended ladder

| # | Tier (name) | Lichess-puzzle band | Strict supply | Relaxed supply | In pool today | Add | Target total |
|---|---|---|---|---|---|---|---|
| 1 | Starter | 400-899 | 66,993 | 150,646 | ~7,700 | 0 | ~7,700 |
| 2 | Improver | 900-1199 | 454,936 | 625,382 | 3,700 | 0 | 3,700 |
| 3 | Club | 1200-1499 | 581,453 | 704,063 | 2,150 | 0 | 2,150 |
| 4 | Advanced | 1500-1799 | 567,735 | 662,687 | 1,150 | +1,000 | 2,150 |
| 5 | Expert | 1800-2099 | 406,788 | 479,643 | 450 | +1,800 | 2,250 |
| 6 | Master | 2100-2399 | 197,217 | 241,886 | 0 | +2,200 | 2,200 |
| 7 | Grandmaster | 2400-2699 | 45,743 | 61,088 | 0 | +2,000 | 2,000 |
| 8 | Super-GM (top tier) | 2700+ (really 2700-2999) | 3,730 | 5,741 | 0 | +400 | 400 |

"In pool today" is the sum of the existing `QUOTA` per 100-bucket in `make-puzzles.js` (the 300 bucket holds only ratings 399, so it is merged into Starter (nominal quotas sum to 15,150; actual file has 15,074 because some cells run short)).

**Why these edges rather than 800/900/1200/1500/2000/2100/2400/2700.** The requested floors are kept where the data separates them (900, 1200, 1500, 2100, 2400, 2700). Two changes:
- 800 is merged into Starter. 400-899 holds only 67k strict puzzles and is already the densest band in the pool.
- 2000 and 2100 are merged into one 1800-2099 tier. Puzzle ratings carry noise: with RD=90 the 95% interval is about +-175 points, so a 100-point tier is indistinguishable from its neighbour. Tiers should be >=300 wide. If you want a hard 2000 floor, an alternative is 1500-1999 / 2000-2299 / 2300-2599 / 2600+; this trades the clean 2100 and 2400 floors for an earlier 2000 one.

**Top-tier ceiling: 2700+ (effectively 2700-2999).** Strict supply collapses fast above 2700:
- 2600-2699: 8,231 strict
- 2700-2799: 3,328 strict (61,676 raw rows, so 95% fail RD/plays/popularity)
- 2800-2899: 362 strict
- 2900-2999: 39 strict
- 3000+: 1 strict row (1,620 raw)

Above 2800 there are only ~400 strict puzzles (587 relaxed), so a 2800+ tier cannot be filled to 400. The 2700+ tier should use the **relaxed** filter (5,741 puzzles) and take 400 of them (about 7% of relaxed supply, ~11% of strict), de-duplicated by game and by position as make-puzzles.js already does.

## 2. What each level tests (grounded in the census)

Per-tier strict-subset figures (percent of puzzles; "med/mean" = solver moves):

| Tier | med/mean | 1 move | 2 | 3 | 4 | 5+ | long+veryLong | veryLong | quietMove | defensiveMove | zugzwang | sacrifice | mateIn3+ | mateIn4+ | endgame |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Starter 400-899 | 1-2 / 1.70 | 38.9 | 53.3 | 7.0 | 0.5 | 0.2 | 7.7 | 0.7 | 0.4 | 0.5 | 0.2 | 3.0 | 3.1 | 0.1 | 52 |
| Improver 900-1199 | 2 / 2.06 | 16.4 | 63.4 | 18.2 | 1.6 | 0.4 | 20.1 | 1.9 | 0.7 | 1.9 | 0.5 | 5.5 | 5.5 | 0.3 | 51 |
| Club 1200-1499 | 2 / 2.31 | 7.7 | 58.8 | 28.9 | 3.8 | 0.8 | 33.2 | 4.6 | 1.8 | 3.5 | 0.6 | 8.5 | 5.7 | 0.8 | 48 |
| Advanced 1500-1799 | 2 / 2.50 | 3.1 | 52.6 | 36.8 | 6.1 | 1.3 | 43.9 | 7.4 | 3.4 | 5.3 | 0.9 | 11.0 | 5.4 | 1.1 | 45 |
| Expert 1800-2099 | 3 / 2.73 | 0.7 | 43.1 | 42.7 | 10.5 | 3.0 | 55.9 | 13.4 | 6.0 | 9.3 | 1.7 | 11.7 | 5.0 | 1.5 | 46 |
| Master 2100-2399 | 3 / 3.00 | 0 | 32.3 | 44.9 | 16.1 | 6.7 | 67.3 | 22.6 | 10.1 | 13.7 | 2.6 | 12.6 | 4.5 | 2.1 | 48 |
| Grandmaster 2400-2699 | 3 / 3.36 | 0 | 20.7 | 43.7 | 21.9 | 13.6 | 78.8 | 35.4 | 16.2 | 18.8 | 3.9 | 14.1 | 3.9 | 2.6 | 55 |
| Super-GM 2700+ | 3-4 / 3.69 | 0 | 15.1 | 38.3 | 25.5 | 21.1 | 84.2 | 46.1 | 23.0 | 24.2 | 5.4 | 12.3 | 0.7 | 0.6 | 63 |

Tier descriptions (suggested UI copy and rationale):

1. **Starter (400-899).** One- and two-move tactics: 92% of puzzles are 1-2 solver moves and 3% involve a sacrifice. Half are endgames, mostly mates and simple material wins. The skill is seeing a single forcing idea (fork, pin, mate in 1-2). This matches the lowest steps of graded schemes, where a single motif is shown with hints (Chess Steps, Heisman's single-motif levels).
2. **Improver (900-1199).** Two-move combinations dominate (63%) and three-move lines appear (18%). Mate-in-3+ and long lines start to show up, but quiet or defensive key moves are still under 2%. The skill is calculating a short forced sequence and checking the opponent's replies, not finding a hidden move.
3. **Club (1200-1499).** A third of puzzles are 3+ solver moves ("long" or longer: 33%), sacrifices reach 8.5%, and 4% need 4+ moves. Quiet moves (1.8%) and defences (3.5%) still barely register. The skill is holding a 3-move line in the head without a visible check or capture at every step.
4. **Advanced (1500-1799).** Three-move lines are as common as two-move ones (37% vs 53%). Quiet moves 3.4%, defensive moves 5.3%, sacrifices 11%. Zugzwang is still ~1%. The skill is accurate calculation with a first-move sacrifice or a defensive resource that is not the most forcing move. The ceiling at which puzzle length itself is the main difficulty.
5. **Expert (1800-2099).** First tier where median is 3 solver moves and 1-move puzzles all but vanish (0.7%). veryLong (4+ moves) reaches 13%, defensiveMove 9%, quiet 6%. The skill is mixed calculation: forcing lines plus the occasional quiet or defensive only-move.
6. **Master (2100-2399).** Over two-thirds are long or veryLong, 1 in 10 have a quiet key move, 1 in 7 are defensive, zugzwang ~2.6%. 23% of puzzles are veryLong. The skill is deep calculation plus recognising that the winning move is not a check, capture or threat.
7. **Grandmaster (2400-2699).** 79% long+; 36% veryLong; 1 in 6 has a quiet key move, 1 in 5 is a defensive only-move; 14% have 5+ solver moves. Mate puzzles drop to under 4% (the hard puzzles are positional or defensive). The skill is quiet and defensive precision over a long line, i.e. what the calculation literature calls quiet moves, prophylaxis and comparison of candidates.
8. **Super-GM (2700+).** 84% long+, 46% veryLong, 47% have 4+ solver moves, 23% quiet, 24% defensive, 5% zugzwang, and mate-in-3+ nearly gone (0.7%). Endgames reach 63%. The skill is deep, non-forcing calculation, usually in an endgame, where the first move of the line does not look like a tactic.

**Important data finding for the descriptions.** Difficulty above ~1800 is not "longer mates". Mate-in-3+ is flat at about 5% from 900 to 2100 and then falls; the real gradient is quiet, defensive and zugzwang themes plus veryLong lines (all rise 5-20x). Also note mean solver length only grows from 1.7 to 3.7 across the whole ladder: "short puzzles with bigger numbers" is exactly what a length-only filter would produce, so the implementers should stratify on the themes below, not just on plies.

The `master`, `masterVsMaster`, `superGM` tags are about 13-16% in every band (14% at 2700+), so they carry no difficulty signal; do not use them for tiering. `equality` is **0** in the strict and relaxed sets in every bucket (no equality puzzle passes RD<=90, plays>=300, popularity>=70), so the "equality" theme cannot be supplied at any tier. I did not investigate why (probably low popularity, since the lichess definition says "come back from a losing position"); the implementers should not plan a tier around it. `underPromotion` is ~0.1% at all tiers and is not worth a rule.

## 3. Filters and quotas per tier

Baseline: `reject()` today caps solver plies at 6 (<700) and 8 (>=700), drops underPromotion/mateIn5 outright, and drops puzzles whose real themes are all in HOSTILE (zugzwang, equality, enPassant, underPromotion, castling, bishopEndgame, knightEndgame, queenRookEndgame, mateIn4, mateIn5, veryLong). `catShare('zugzwang')` is 0.005 for >=1200 and 0 below. Everything below only concerns the new or changed tiers; tiers 1-3 should keep current behaviour.

| Tier | Quality | Max solver plies | Rules to relax / add | New quota |
|---|---|---|---|---|
| 1 Starter | tierOf as today (tier3 relaxation <700) | 6 (<700), 8 | none | 0 |
| 2 Improver | strict/tier 2 | 8 | none (HOSTILE already applies only below 1000) | 0 |
| 3 Club | strict/tier 2 | 9 (5 solver moves) | lift 8 to 9 plies; allow veryLong and mateIn4 on non-all-hostile puzzles | 0 |
| 4 Advanced | strict | 9 | allow veryLong and mateIn4; zugzwang share 1% (natural 0.9%) | +1,000 |
| 5 Expert | strict | 11 (6 moves) | allow veryLong, mateIn4, bishop/knight endgames; zugzwang share 2%; stop treating `quiet`, `defence` in ADVANCED as a rejection reason | +1,800 |
| 6 Master | strict | 13 (7 moves) | as tier 5; require at least ~10% quiet and ~13% defensive (do not let the category balancer down-sample them below natural rate); zugzwang 3% | +2,200 |
| 7 Grandmaster | strict (relaxed if a cell runs dry) | 15 (8 moves) | HOSTILE rule off entirely except enPassant/castling; quiet >=16%, defensive >=18%, zugzwang 4%; mateIn4 (2.6%) allowed | +2,000 |
| 8 Super-GM | relaxed (RD<=90, plays>=300, pop>=70) | 17 | no HOSTILE rule; no mate-in-3+ target (0.7% natural); quiet >=22%, defensive >=24%, zugzwang 5%; endgames ~60% | +400 |

Size: the existing file averages 107.6 bytes (rating <500 range), 111.5 (500-999), 115.6 (1000-1499), 117.2 (1500-1999). That is about 5-6 extra bytes per extra solver ply (mean plies 2.0 -> 3.7 added ~9.6 bytes). High tiers have mean solver moves of 2.7-3.7 (4-6 plies on the solver side, more with replies), so assume ~130-140 bytes each. 7,400 new puzzles x 140 B = ~1.04 MB, inside the 1.2 MB budget with about 1,400 puzzles of headroom (about 190 KB). If the real average comes out above ~160 B, trim tier 5 or tier 6 first.

Quota rationale: tiers 6 and 7 get the most because that is where users selecting "hard" will spend time and the strict supply is deep enough (197k and 46k); tier 8 is capped by supply (3.7k strict, 5.7k relaxed). Tiers 1-3 are already large; the pool has ~12k puzzles below 1500, which does not need to grow.

## 4. Easier / Normal / Harder / Hardest offsets

Lichess's own selector (`PuzzleDifficulty.scala` in lila) defines a rating delta per level relative to the player's puzzle rating:

| Level | Offset |
|---|---|
| Easiest | -600 |
| Easier | -300 |
| Normal | 0 (default) |
| Harder | +300 |
| Hardest | +600 |

Recommendation for Pawn Up (four buttons): **Easier -300, Normal 0, Harder +300, Hardest +600** (the Lichess values minus "Easiest"). Clamp the target to [400, 2850]. For a 400-rated user, Easier simply shows the Starter floor. At the top, where the pool is thin, clamp rather than skip: a user at 2500 asking for Hardest (3100) should get the 2700+ tier.

Context: according to a Lichess search-result summary of the "Puzzles update" blog (page itself returned 403 to the fetcher), Lichess later removed the selector from the live site because it conflicts with spaced repetition and because custom puzzle sets were planned; I could not independently confirm the date. Chess.com's equivalent, as described in its announcement, has Standard, Hard, Extra Hard and a planned Extreme level, all relative to the user's puzzle rating, with no numeric offsets published; harder levels give more rating points but a lower solve rate.

I did not find (and did not read in the lila source) the exact search window Lichess uses around `rating + delta`; the implementers should pick their own (suggested: +-100).

## 5. Methodology notes and caveats

- Census is a single pass (16 s), counting only. Theme shares use the strict subset; flag percentages for relaxed are in the JSON.
- Buckets above 2700 are noisy: strict counts 3,328 / 362 / 39 / 1 for 2700 / 2800 / 2900 / 3000.
- The relaxed-vs-strict ratio is 1.15-1.5x for most tiers but 1.5x at 2700+; relaxed puzzles have lower popularity (more likely to be disliked or unclear), so spot-check the 2700+ tier by hand.
- Rating tags: the 399 rating row alone constitutes the 300 bucket; there is no lower bound under 399.

## 6. How the rating scale works

- The Lichess puzzle DB page says each attempt is a Glicko-2 rated game between the player and the puzzle; popularity is 100 x (upvotes - downvotes) / votes; every non-mate-in-1 solver move is an "only move".
- Puzzle and game ratings are not directly comparable. There is no official mapping. One forum analysis of about 230 players with self-reported FIDE ratings found median gaps of 81 (puzzle), 127 (blitz) and 196 (classical) points above FIDE. The poster called it a small, highly imperfect sample; other threads call the correlation weak. Treat as anecdote only.
- Chess.com puzzle ratings use Glicko-style logic too but on a separate scale (re-rated recently, with the old scale inflated). No conversion is published.
- The Lichess puzzle scale is therefore a relative measure of how often rated players of a given strength fail the puzzle. That is why this document labels every band "Lichess puzzle rating".

## 7. Sources

Primary (read in full or in part by the research agent):
- Lichess puzzle database page (fields, Glicko-2 per attempt, popularity formula, only-move rule): https://database.lichess.org/#puzzles
- lila source, PuzzleDifficulty enum with -600/-300/0/300/600: https://raw.githubusercontent.com/lichess-org/lila/master/modules/puzzle/src/main/PuzzleDifficulty.scala
- lila source, theme descriptions (quietMove, defensiveMove, zugzwang, equality, long, veryLong, master tags): https://raw.githubusercontent.com/lichess-org/lila/master/translation/source/puzzleTheme.xml
- Chess.com announcement of the new puzzle rating system and difficulty levels: https://www.chess.com/news/view/announcing-new-puzzles-rating-system
- Chess.com support, how puzzle ratings work: https://support.chess.com/en/articles/8602396-how-do-puzzle-ratings-work

Found via search, only the search-result summary was read (treat as secondary):
- Lichess "Puzzles update" blog (difficulty selector removal; fetch returned 403): https://lichess.org/@/lichess/blog/puzzles-update/WDY6cCEA
- Lichess forum, puzzle and rating discussions and Lichess-vs-FIDE analysis: https://lichess.org/forum/general-chess-discussion/data-analysis-lichess-vs-fide-ratings and https://lichess.org/forum/general-chess-discussion/puzzle-ratings-accuracy
- Toadofsky, "Lichess ratings are not Glicko-2" (community critique): https://lichess.org/@/Toadofsky/blog/lichess-ratings-are-not-glicko-2/x1bpwn38
- Chess Steps method (Brunia and van Wijgerden), level overview: https://lichess.org/@/HanSchut/blog/the-steps-method-for-learning-and-teaching-chess/L74I4Ihq
- Woodpecker Method (Smith and Tikkanen), easy/intermediate/advanced sets: https://www.simonandschuster.com/books/The-Woodpecker-Method-2nd-Edition/Axel-Smith/9781784832773 and https://www.chess.com/blog/SheldonOfOsaka/the-woodpecker-method-a-review
- Aagaard, Grandmaster Preparation: Calculation (chapters on candidate moves, prophylaxis, intermediate moves): https://www.newinchess.com/gm-preparation-calculation
- Heisman, "Real Chess" and tactic levels: https://www.chesscafe.com/text/real.txt and https://www.chess.com/blog/danheisman/spotting-and-avoiding-tactics
- Expertise research (de Groot; Chase and Simon 1973; Charness 1981; Campitelli and Gobet on depth-of-search skill effects): https://pmc.ncbi.nlm.nih.gov/articles/PMC3217924 and https://bura.brunel.ac.uk/bitstream/2438/822/4/1791.pdf

Not retrieved: lichess.org/@/lichess/blog/new-puzzles-are-here (403) and the Peter_the_Head FIDE-conversion blog (403). No source was found that defines "difficulty at each rating" as a published standard; the tier descriptions come from the census, with the cited literature used only for the general ideas (calculation depth, quiet moves, defence, candidate moves).
