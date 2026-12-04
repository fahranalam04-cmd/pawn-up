# Pawn Up: optional progression system (research + spec)

## 1. What others do (and what matters for a beginner)

Verified from web sources (cited) plus general knowledge (marked *gk*).

- **Chess.com puzzles**: rating moves after every rated puzzle, by how hard the puzzle was versus you; a session graph shows rating relative to where you started, with clickable dots to review each puzzle ([support](https://support.chess.com/en/articles/8602396-how-do-puzzle-ratings-work), [puzzles hub](https://support.chess.com/en/articles/8608686-how-do-puzzles-work-on-chess-com)). Puzzle Rush ends at 3 strikes and does NOT change your rating, so the score is a separate fun channel. Daily-puzzle streak has a 48h grace window; the overall activity streak only resets after 3 idle days ([streaks](https://support.chess.com/en/articles/9714718-what-are-streaks)). Note the lenient resets: chess.com itself avoids harsh streak loss.
- **Lichess**: Puzzle Dashboard per theme with solved count, performance rating, "strengths" and "improvement areas", a time window, and "replay failed puzzles" ([blog](https://lichess.org/@/lichess/blog/some-puzzling-analysis/YAMFfhUA)). No XP, no levels. Ratings use Glicko-2.
- **Duolingo**: XP, streak, streak freeze, leagues. Its own blog says the streak leans on loss aversion ([blog](https://blog.duolingo.com/how-duolingo-streak-builds-habit)); qualitative research documents gamification misuse where users chase points over learning ([arXiv 2203.16175](https://arxiv.org/pdf/2203.16175)). Streak-loss distress is anecdotal but plausible.
- **ChessKid / Chessable / Aimchess** (*gk*): ChessKid uses stars/badges for kids; Chessable MoveTrainer uses spaced repetition with a "due today" count (the single most useful number); Aimchess shows per-skill scores with "what to work on next".

**What actually motivates a ~400-rated beginner**: (1) a visible rating trend, (2) a small daily target that is easy to finish, (3) seeing a weak theme turn green, (4) "what next" guidance. **Noise**: leaderboards, leagues, currencies, loot, 100-level ladders, badges for trivia, loud animations.

## 2. Minimal model

All state in `pawnup.v2.prog` (or a sibling key `pawnup.prog`), plain JSON. Dates as local `YYYY-MM-DD`.

```
prog = { mode:'full'|'minimal'|'off', xp, goal:5, day:{d,solved,xp},
         streak:{n,best,freezes,last}, themes:{fork:{a,b,n,t}}, hist:[[ts,rating],...] }
```

**XP per finished puzzle** (never negative, hints never reduce it):
```
base  = 10
diff  = clamp(round((puzRating - userRating)/25), -4, +8)      // harder = more
solve = base + diff                                             // min 6
clean = +3 if solved first try with no hint (a bonus, not a penalty)
fail  = 2   (you reviewed the solution; effort counts)
xp    = solved ? solve + clean : fail
```
Solving after a hint or a wrong move still gives full `solve` XP. Cap only against farming: puzzles already seen/replayed give 0 XP.

**Level curve** (gentle, early levels fast): XP needed to go from level L to L+1 = `100 + 25*L`. Cumulative XP to reach level L = `12.5*L*(L-1) + 87.5*(L-1)`; precompute a table. Level 5 needs about 700 XP (roughly 60-70 puzzles at ~11 XP), then each level takes ~12-25 puzzles. Show level only as a number plus bar.

**Daily goal**: default 5 solved puzzles (or lesson steps) per local day; options 3/5/10/20. Ring = `min(1, solved/goal)`. Lessons/openings count 1 each. Reaching the goal fires one quiet celebration; extra work just keeps filling XP.

**Streak with grace** (a day counts when the goal ring closes):
- Gap of 1 missed day: consume a freeze if available, streak survives.
- Earn 1 freeze per 7 streak days, max 2 held. Freezes are auto-applied; no purchase, no prompt.
- Gap beyond freezes: streak resets to 0 silently, `best` is kept and shown ("Best: 12"). On return show "Welcome back", never "You lost your streak!".

**Rating**: keep your existing Elo. Sparkline stores one point per rated puzzle, cap `hist` at 300 (drop oldest, or halve resolution of old half). Display: current rating, delta over last 7 days, small line.

**Theme mastery** (Beta posterior with decay, per theme; cheap, robust for small n):
```
on attempt of theme t (for each of the puzzle's themes, weight w = 1/sqrt(numThemes)):
  a *= 0.98; b *= 0.98                     // forgetting, per attempt in that theme
  s = firstTryClean ? 1 : solvedWithHelp ? 0.5 : 0
  a += w*s;  b += w*(1-s);  n += 1
mastery = (a + 2) / (a + b + 4)            // prior Beta(2,2) = 0.5
effN    = a + b                             // evidence
```
Labels: `effN < 5` -> "New" (grey, no judgment); `mastery >= 0.80 && effN >= 12` -> Strong (green); `mastery <= 0.50 && effN >= 8` -> "Needs practice" (amber); else "Learning". Also decay by time: if last practice > 30 days ago, show "rusty" (dotted outline) rather than changing the number. This is the lichess strengths/improvement idea with a smaller, explainable formula. A single button "Practice weakest" starts a theme-filtered session; this directly attacks the repetitiveness complaint.

## 3. The 5 UI elements

1. **Level bar** (level number + XP bar, header).
2. **Daily goal ring** with streak flame number beside it.
3. **Rating sparkline** (last 50-300 puzzles, current rating, 7-day delta).
4. **Theme mastery grid** (tiles coloured by label, tap = practice that theme).
5. **Milestone toasts** (level up, goal reached, theme becomes Strong, streak 7/30). Max one at a time.
6. (Optional) "Due/Next" suggestion line: "Try: Pins (weak)".

## 4. Focus / zen mode

Three-way setting, stored in `prog.mode`, toggle in puzzle header and settings:
- **Full**: everything.
- **Minimal**: only the tiny HUD counter (solved today) and the rating number; no toasts, no ring.
- **Zen/Off**: no XP UI, no toasts, no per-puzzle rating delta animation, no streak prompts. Puzzle -> auto-next after a correct solve (300-500 ms, configurable). The panel is hidden. **Data still accrues silently** so turning it back on shows true history (cheap, and it's the user's trust anchor). Provide "pause tracking" separately only if wanted.

Speed rules for all modes:
- No modals during puzzles, ever. Toasts are `position:fixed`, `pointer-events:none`, auto-dismiss in 1.5 s, and never take focus, so board clicks/keys pass through.
- Queue celebrations: if the user solves another puzzle within 2 s, merge/drop them; show deferred milestones in a one-line "Session recap" when they leave the puzzle screen or after 10 puzzles.
- Updates are a single `requestAnimationFrame` DOM write; save to localStorage debounced (e.g. every 5 puzzles and on `visibilitychange`/`pagehide`).
- Keyboard: Space/Enter = next, H = hint, unchanged from current.

## 5. Pitfalls (don't do these)

- **No XP loss, ever.** Penalising hints/solution views teaches users to avoid the learning tool. Hints give full XP (only the +3 clean bonus is skipped).
- **No streak guilt**: no push-style "you'll lose your streak" banners, no red countdown, no shaming copy. Grace and silent reset as above.
- No leaderboards/leagues (offline anyway), no fake social proof, no random loot/variable-reward slots.
- No XP for retrying the same puzzle in a loop; no daily-goal inflation (don't raise the goal automatically).
- Don't show mastery % for tiny samples; "New" is better than a noisy 20%.
- Don't let rating drop feel punishing: show the number, not a red animation; consider not showing per-puzzle delta in Minimal mode.
- Don't block or delay the next puzzle for animations. Don't gate content behind levels.
- Avoid the chess.com assets/badges art (copyright); use plain CSS shapes/emoji-free icons.

## 6. Wireframes

Progression panel (full mode):
```
+--------------------------------------------------------+
| Lv 7  [########------] 140/275 XP         [ Full v ]  |
+--------------------------------------------------------+
|  Today          Streak         Rating                  |
|   ( 4/5 )        5 days        512  (+38 this week)    |
|   ring           best 12       /\/\_/\__/^^  sparkline |
+--------------------------------------------------------+
| Themes                          [Practice weakest]     |
| [Fork  ###  Strong ] [Pin   ##  Learning]              |
| [Mate1 ##   Learning] [Skewer #  Needs practice]       |
| [Hanging ## Strong ] [Deflect .  New ]                 |
+--------------------------------------------------------+
| Try next: Skewer (weak, 7 attempts)                    |
+--------------------------------------------------------+
```

In-puzzle HUD (full | minimal | zen):
```
FULL    : [Lv7 ####--]  Rating 512 (+9)   Today 4/5 (o)   [Zen]
MINIMAL :               Rating 512        4 today          [Zen]
ZEN     :                                                  [ . ]
          (toast, bottom centre, non-blocking:  +13 XP  )
```

## 7. Implementation notes

- One module `progress.js` with `record(puzzle, result)` called from the puzzle solve/fail handler; it returns a small event list the HUD may render or ignore (mode decides).
- Migrate by adding `prog` lazily; default `mode:'full'` for new users, remember last choice.
- Test: unit-test XP, streak gap/freeze, and Beta update; they are pure functions.
