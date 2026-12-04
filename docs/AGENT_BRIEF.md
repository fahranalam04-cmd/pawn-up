# Pawn Up: shared brief for agents

## What it is now (v23, published 2026-10-31)

Pawn Up is a single-file browser chess trainer, published as a claude.ai artifact. It is built from `src/` by `node src/build.js`, which writes `pawn-up.html`.

The user is a beginner, about 393 on chess.com. They compare everything to chess.com.

What already exists:
- **Puzzles** (`src/puzzle.head.js` + `src/puzzle.tail.js`; data in `src/puzzles.json`):
  - 21,000 Lichess puzzles (CC0), stored as `[id, fen, uciMoves, rating, themes, gameUrl]`.
  - An Elo-style puzzle rating, saved in localStorage key `pawnup.v2`.
  - A theme filter, hint (shows the full move), show solution, and "seen" tracking so puzzles don't repeat.
- **Play vs bots** (`src/play.js`): 14 bots, rated 250 to 3000, each with a name, bio and greeting chat line. They use Stockfish 19 lite (WASM, single thread) with depth, MultiPV and softmax-temperature weakening, plus a random "human" blunder rate. Coaches Ada, Leo and Mira comment on moves and can speak through speechSynthesis.
- **Game Review**: every move gets a label (Book, Best, Brilliant, Great, Excellent, Good, Inaccuracy, Mistake, Miss, Blunder) with a plain-English explanation from `src/coach.js`. It also shows an accuracy figure and an eval graph, and a "retry your mistakes" mode.
- **Openings**: lessons built on lichess-org/chess-openings (CC0) plus a book (`src/book.json`), with a practice mode and "Five opening rules".
- Look and sounds: a chess.com-like dark green theme and Classic (cburnett) pieces. The sounds were hand-picked by the user, so **do not change sounds, the default pieces, the one-click hint or the move badge**.

## The user's complaints

1. Puzzles feel repetitive, with no variety. Measured: about 70% of puzzles in the 400–600 band are tagged endgame, mostly pawn pushes and mate-in-N.
2. There's no sense of progression like chess.com's (points, levels, a progress board). They want progression to be optional, so they can grind fast without it.
3. They want real learning material for a beginner, not just puzzles: lessons, openings, structured practice against the bot.
4. The move labels are sometimes wrong (for example "Brilliant" given wrongly).
5. They want the bot to be much better, especially in how it is presented.

## Constraints

- Everything must ship inside the single-file artifact. There is no backend. Per-user state goes in localStorage.
- Free or open licences only. Chess.com's assets are copyrighted, so never copy them.
- The PC is shared and low on RAM. Don't run heavy jobs in parallel.
