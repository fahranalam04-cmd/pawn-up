// Hand-made / hand-checked positions for classify-bench.js. Moves are played from fen0 (so the coach sees the real
// previous move); the LAST move is the one checked. All FENs are checked legal by chess.js when the bench plays them.
// kind 'trap' = a pattern the coach used to over-praise; 'pos' = a real sacrifice that should stay Brilliant.
// Sources: "beginner game" = found in classify-games.json positions, "puzzle <id>" = Lichess puzzle (CC0).
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
module.exports = [
  // ---------- real sacrifices: Brilliant on chess.com ----------
  { name: 'Legal mate: Nxe5 leaves the queen', kind: 'pos', fen0: START,
    moves: ['e2e4', 'e7e5', 'g1f3', 'd7d6', 'f1c4', 'c8g4', 'b1c3', 'g7g6', 'f3e5'], expect: { in: ['brilliant'] } },
  // queen sacrifice that forces mate: v23 never gave Brilliant when the best line was a mate (win chance > 95%)
  { name: 'back-rank Qe8+ queen sac, mate next (puzzle 0ezOU)', kind: 'pos', fen0: '2r3k1/p4ppb/5q1p/2p1Q3/6P1/1P4BP/P3R2K/8 w - - 0 37',
    moves: ['e5e8'], expect: { in: ['brilliant'] } },
  { name: 'rook sac Rxg6+ (puzzle Xv4Cr)', kind: 'pos', fen0: '4r1k1/p1q4p/6p1/5p2/3B1P1Q/3P1b1P/Pr2N2K/6R1 w - - 0 31',
    moves: ['g1g6'], expect: { in: ['brilliant'] } },

  // ---------- things that only look like sacrifices ----------
  // the knight on c5 was already attacked by the b4 pawn; on d7 Qxd7 is answered by Qxe3+ (counter-capture)
  { name: 'already-hanging knight moves, counter-hit (puzzle eOLS2)', kind: 'trap', fen0: '5rk1/p5p1/1p2p2p/2n3q1/1P1Q4/4N3/2P3PP/3R2K1 b - - 0 32',
    moves: ['c5d7'], expect: { not: ['brilliant'] } },
  // Nxe4 uncovers the queen to Bxd8, but Nxd2 takes White's queen back: a queen trade, not a sacrifice
  { name: 'queen "hangs" but is traded back (puzzle 3edES)', kind: 'trap', fen0: 'rnbq1rk1/pp3ppp/3bpn2/2p3B1/3PN3/5N2/PPPQ1PPP/R3KB1R b KQ - 0 8',
    moves: ['f6e4'], expect: { not: ['brilliant'] } },
  // Qxe7 Nxe7 Rxe6: the "sacrificed" queen is defended through an x-ray (the rook behind the black queen)
  { name: 'x-ray defended Qxe7 (puzzle Ztw7v)', kind: 'trap', fen0: '6k1/1p2r1pp/p1n1q3/2Qp4/2pb4/2P2R2/PP4PP/4R2K w - - 0 33',
    moves: ['c5e7'], expect: { not: ['brilliant'] } },
  // blocking check with the queen (Qxe7+ is just a queen trade; the a8 rook was lost to Nxa8 anyway)
  { name: 'Fried liver: Qe7 blocks check, rook a8 lost anyway', kind: 'trap', fen0: START,
    moves: 'e2e4 e7e5 g1f3 b8c6 f1c4 g8f6 f3g5 d7d5 e4d5 f6d5 g5f7 e8f7 d1f3 f7e6 b1c3 c6b4 a2a3 b4c2 e1d1 c2a1 c3d5 d8h4 d5c7 e6d7 f3f7 h4e7'.split(' '),
    expect: { not: ['brilliant'] } },
  // promotion with check: the new queen is taken, then Rxe8 mates. Promotions are never "sacrifices"
  { name: 'promotion e8=Q+ Rxe8 Rxe8#', kind: 'trap', fen0: 'r5k1/4Pppp/8/8/8/8/5PPP/4R1K1 w - - 0 1',
    moves: ['e7e8q'], expect: { not: ['brilliant'] } },
  // a plain recapture after a trade
  { name: 'simple recapture Qxd5', kind: 'trap', fen0: START,
    moves: ['e2e4', 'd7d5', 'e4d5', 'd8d5'], expect: { not: ['brilliant', 'great'] } },
  // an even trade of knights
  { name: 'even trade Nxd4 Nxd4 (recapture)', kind: 'trap', fen0: START,
    moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'd2d4', 'e5d4', 'f3d4', 'c6d4', 'd1d4'], expect: { not: ['brilliant'] } },
  // lost anyway (−29), but Nh3 walks into mate in 2 where the best moves don't: still a Blunder
  // (with the played move scored in the same search, win chances 0.00002 vs 0 must not count as "equal")
  { name: 'lost position, Nh3 allows mate in 2 (beginner game 6)', kind: 'trap', fen0: START,
    moves: require('./classify-games.json')[5].moves.slice(0, 64), expect: { in: ['blunder'] } },
  // a "sacrifice" that ends the game: Bxf7 leaves bishop vs bare king, a draw by insufficient material
  { name: 'Bxf7 ends the game in a draw (review)', kind: 'trap', fen0: '8/4kp2/8/8/2B5/8/6K1/8 w - - 0 1',
    moves: ['c4f7'], expect: { not: ['brilliant', 'great'] } },
  // being mated anyway (mate in 5), g5 lets it come a move sooner: not "Best" even though both are 0%
  { name: 'mated in 5, g5 shortens it to 4 (beginner game 3)', kind: 'trap', fen0: START,
    moves: require('./classify-games.json')[2].moves.slice(0, 70), expect: { in: ['inaccuracy', 'mistake'] } },
  // beginner game, Black already +7: leaving a bishop en prise is no sacrifice worth "Brilliant"
  // (v23: not in the engine's top 3, so it was scored from a different search and came out "Best")
  { name: 'won game (+7), Bf5 left en prise (beginner game)', kind: 'trap', fen0: 'r1b1kbnr/ppp2ppp/2n5/qB6/4P3/2N5/PPP2PPP/R1B1K1NR b KQkq - 3 7',
    moves: ['c8f5'], expect: { not: ['brilliant'] } },
  { name: 'won game (+7), Ba3 offered (beginner game)', kind: 'trap', fen0: 'r1b1kbnr/ppp3pp/2n5/qB3p2/4P3/2N1B3/PPP2PPP/R3K1NR b KQkq - 1 8',
    moves: ['f8a3'], expect: { not: ['brilliant'] } },
  { name: 'won game (+6), Nd4 into a pawn (beginner game)', kind: 'trap', fen0: 'r1bk2nr/ppp3pp/2nb4/5qN1/8/2N1B3/PPP1BPPP/R3K2R b KQ - 1 12',
    moves: ['c6d4'], expect: { not: ['brilliant'] } },
  { name: 'won game (+5.5), Nxa2+ trade (beginner game)', kind: 'trap', fen0: 'r1bk3r/ppp3pp/3b3n/5q2/1n2N3/2N1B3/PPP1BPPP/2KR3R b - - 5 14',
    moves: ['b4a2'], expect: { not: ['brilliant'] } },
  { name: 'won game (+6), Na2+ check (beginner game)', kind: 'trap', fen0: 'r2k3r/pppb2pp/3b3n/5q2/1n2N3/P1N1B3/1PP1BPPP/2KR3R b - - 0 15',
    moves: ['b4a2'], expect: { not: ['brilliant'] } },
];
