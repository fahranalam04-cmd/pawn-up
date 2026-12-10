// Learn hub: short, data-driven lessons on their own board in #view-learn.
// The lesson data and the pure chess logic (hanging pieces, threats, knight routes, the checkStep judge) come
// first and also load in Node, so src/tools/learn-verify.js checks exactly what ships. The page code follows.
// Lesson schema (docs/research/learning.md section 3): steps of type
//   info | quiz | mate-in | play-best | play-vs-engine | find-squares | route | coords | line | collect
// plus generated steps ({ gen: 'puzzles' | 'hanging' | 'threat' | 'blunder' }) that expand when a lesson opens.
// play-best extras: accept (list of UCI moves) | acceptIf: 'noMateIn1' | moves (a line, with setup: true the first one is
//   the opponent's); miss (text for a wrong move); onSuccess (text), or onSuccessBy { 'e1g1': text, p: text, k: text }
//   keyed by UCI or by the moved piece letter (placeholders {san} {from} {to}). A step with more than one accepted move
//   must have onSuccessBy for each of them, or say neutral: true (learn-verify.js checks this).
// collect: your side moves again and again on a board (kings optional); reach every star, or capture the target (n = most moves).
(function () {
  'use strict';

  // ================= DATA =================
  const SECTIONS = [
    { id: 'chess', title: 'Chess basics', blurb: 'New to chess? Start here: how every piece moves, check, castling and the special moves.' },
    { id: 'basics', title: 'Board basics', blurb: 'Square names and how the knight gets around.' },
    { id: 'mates', title: 'Checkmates', blurb: 'The mates every player must know, against a defender who fights back.' },
    { id: 'safety', title: 'Safety habits', blurb: 'The habits that take you from 400 to 800: stop hanging pieces.' },
    { id: 'tactics', title: 'Tactics primers', blurb: 'Forks, pins and friends: a quick idea, then real puzzles.' },
    { id: 'openings', title: 'Opening traps', blurb: 'Fall for none of them, and spring a few yourself.' },
    { id: 'endgames', title: 'Endgames', blurb: 'Turn a winning position into a win.' }
  ];

  const LESSONS = [
    // ---------- Chess basics ----------
    {
      id: 'cb-slide', section: 'chess', title: 'Rooks, bishops and queens', tag: 'The pieces that slide',
      intro: 'Rooks, bishops and queens slide as far as they like in a straight line, until something gets in the way. Let’s try each one. Tap a piece and little dots show every square it can reach.',
      remember: 'Rooks slide along rows and columns. Bishops slide along diagonals and always stay on one colour. Queens do both. None of them can jump: they stop in front of their own pieces, or capture an enemy piece by landing on its square.',
      steps: [
        { type: 'collect', fen: '8/8/8/8/8/8/8/R7 w - - 0 1', stars: ['h1', 'h8', 'a8'], title: 'The rook',
          text: 'The rook slides in straight lines: forwards, backwards or sideways, as far as it likes. Move your rook onto each star.',
          hints: ['Go along the bottom row first: the rook can reach h1 in one move.', 'From h1, slide up the h-column to h8.'],
          done: 'All three stars. Straight lines, any distance: that is the rook.' },
        { type: 'collect', fen: '8/8/8/8/8/8/8/2B5 w - - 0 1', stars: ['h6', 'f8', 'a3'], title: 'The bishop',
          text: 'The bishop slides along diagonals. It never changes colour: this one lives on the dark squares for the whole game. Move it onto each star.',
          hints: ['Slide up and to the right: h6 is on the same diagonal as c1.', 'From h6, the diagonal up and to the left reaches f8.'],
          done: 'The bishop never left its dark squares. Every bishop stays on one colour all game.' },
        { type: 'collect', fen: '8/8/8/8/8/8/8/3Q4 w - - 0 1', stars: ['a4', 'a8', 'h8'], title: 'The queen',
          text: 'The queen is a rook and a bishop in one: any straight line, any distance. Move her onto each star.',
          hints: ['From d1, the diagonal going up and left reaches a4.', 'From a4, the a-column goes straight up to a8, and then the 8th row leads to h8.'],
          done: 'Rook moves and bishop moves together: that is why the queen is the strongest piece.' },
        { type: 'collect', fen: '1n6/8/8/8/P7/8/8/R7 w - - 0 1', stars: ['b8'], title: 'No jumping',
          text: 'Sliding pieces can’t jump over anything. Your own pawn blocks the a-column, so go around it and capture the black knight on b8.',
          hints: ['The pawn on a4 is in the way, so leave the a-column.', 'Step to b1 first. Then the b-column is open all the way up.'],
          done: 'You captured by landing on the knight’s square. Pieces capture the way they move.' }
      ]
    },
    {
      id: 'cb-jump', section: 'chess', title: 'Knights and kings', tag: 'The jumper and the boss',
      intro: 'The knight is the odd one out: it jumps in an L shape and can hop over other pieces. The king moves just one square at a time, but it is the piece you must never lose.',
      remember: 'A knight moves two squares one way and one square to the side, and it can jump over anything. A king steps one square in any direction, but never onto a square an enemy piece attacks.',
      steps: [
        { type: 'collect', fen: '8/8/8/8/8/8/PPPP4/1N6 w - - 0 1', stars: ['c3', 'e4', 'f6'], title: 'The knight’s L',
          text: 'The knight moves two squares one way, then one square to the side, like the letter L. It jumps over other pieces, so those pawns can’t block it. Move it onto each star.',
          hints: ['From b1 the knight can jump to c3 (one to the side, two forwards).', 'From c3 jump to e4, then from e4 to f6.'],
          done: 'Three jumps, three stars. Notice that a knight always lands on a square of the opposite colour.' },
        { type: 'collect', fen: '8/8/4r3/3P4/2PN1P2/3P4/8/8 w - - 0 1', stars: ['e6'], n: 1, title: 'Knight captures',
          text: 'A knight captures by landing on an enemy piece, just like a jump. Your own pawns are right next to it, but it doesn’t care. Capture the black rook with one jump.',
          hints: ['Think of an L: two squares up and one to the right.'],
          fail: 'That jump missed the rook. Press Retry and look for the L-shape from d4: two squares up, one to the right.',
          done: 'Rook captured. A knight can take a piece two squares away without touching anything in between.' },
        { type: 'collect', fen: '8/8/8/8/8/2K5/8/8 w - - 0 1', stars: ['d4', 'e5', 'f5'], title: 'The king',
          text: 'The king moves one square in any direction: forwards, backwards, sideways or diagonally. Walk it onto each star, one step at a time.',
          hints: ['From c3, the king can step diagonally to d4.'],
          done: 'The king is slow but it can go anywhere, one square at a time.' },
        { type: 'collect', fen: '8/8/8/4p2r/8/4K3/8/8 w - - 0 1', stars: ['e7'], title: 'The king stays safe',
          text: 'A king can never step onto a square that an enemy piece attacks. The black rook guards the whole 5th row (and its pawn is protected by it), so you can’t go straight up. Walk your king to the star by a safe way. Tap the king to see where it may go.',
          hints: ['The pawn on e5 blocks the rook’s view along the 5th row, so the squares to its left are safe.', 'Go around the left side: d5 is safe, then d6, then e7.'],
          done: 'You found the safe path. In real games, always check which squares your king can step on.' }
      ]
    },
    {
      id: 'cb-pawn', section: 'chess', title: 'Pawns', tag: 'Small but sneaky',
      intro: 'Pawns are the foot soldiers. They are the only pieces that move one way and capture another. They only ever go forwards, and they can’t go back.',
      remember: 'Pawns move straight forward one square (two on their very first move) and capture one square diagonally forward. A pawn can’t capture a piece straight in front of it, and it never moves backwards.',
      steps: [
        { type: 'collect', fen: '8/8/8/8/8/8/4P3/8 w - - 0 1', stars: ['e4'], n: 1, title: 'The first move',
          text: 'Pawns march forward one square at a time. But a pawn that hasn’t moved yet may jump two squares. Reach the star in just one move.',
          hints: ['The pawn on e2 hasn’t moved yet, so it can go two squares.'],
          fail: 'That was one square. A pawn on its first move can jump two: press Retry and go straight to the star.',
          done: 'Two squares on the first move: a pawn’s special start.' },
        { type: 'quiz', fen: '8/8/8/8/4P3/8/8/8 w - - 0 1', loose: true, title: 'Only once',
          text: 'This pawn has already moved. How far can it go now?',
          options: [{ text: 'One square forwards', why: '' }, { text: 'Up to two squares forwards', why: '' }], answer: 0,
          explain: 'The two-square jump is only for a pawn that has never moved. After that, one square at a time.' },
        { type: 'collect', fen: '8/8/8/3pn3/3P4/8/8/8 w - - 0 1', stars: ['e5'], n: 1, title: 'Pawns capture sideways',
          text: 'Pawns move straight but capture diagonally, one square forwards. The black pawn on d5 is blocking yours, and a pawn can’t take what is right in front of it. Capture the knight on e5 instead.',
          hints: ['Look at the squares diagonally in front of your pawn.'],
          fail: 'Not that one. Press Retry: your pawn captures diagonally forwards, so the knight on e5 is the target.',
          done: 'Straight to move, diagonal to capture. The pawn on d5 stays in front of you, blocked.' },
        { type: 'quiz', fen: '8/8/8/8/8/8/3PP3/8 w - - 0 1', loose: true, title: 'The odd one out',
          text: 'Which of these can a pawn never do?',
          options: [{ text: 'Jump two squares on its first move', why: 'It can: that is a pawn’s special first move.' }, { text: 'Move backwards', why: '' }, { text: 'Capture a piece diagonally in front', why: 'It can: that is the only way a pawn captures.' }], answer: 1,
          explain: 'Pawns only ever go forwards. Think carefully before you push one, because it can never come back.' }
      ]
    },
    {
      id: 'cb-check', section: 'chess', title: 'Check!', tag: 'Three ways out',
      intro: 'When a piece attacks the enemy king, that king is in check. You can’t ignore it: you must get out of check on your very next move. There are exactly three ways.',
      remember: 'When your king is in check you can move the king, block the attack with another piece, or capture the piece that gives check. If you can’t do any of those, it is checkmate.',
      steps: [
        { type: 'info', fen: '4r1k1/8/8/8/8/8/8/4K3 w - - 0 1', arrows: [{ from: 'e8', to: 'e1', color: 'rgb(235, 97, 80)' }], title: 'This is check',
          text: 'The black rook attacks the white king along the e-column, shown by the red arrow. White is in check. There are three ways out: move the king, block the attack, or capture the attacker. Let’s try all three.' },
        { type: 'play-best', fen: '4r1k1/8/8/8/8/8/8/4K3 w - - 0 1', accept: ['e1d1', 'e1d2', 'e1f1', 'e1f2'], title: 'Way 1: move the king',
          text: 'Step the king out of the rook’s line. Only squares that are not attacked will work.',
          hints: ['Move the king one square sideways, off the e-column.'],
          neutral: true,
          onSuccess: 'Out of check! The king just stepped away from the rook’s line. This is the simplest way out.' },
        { type: 'play-best', fen: 'k7/8/8/8/8/8/4BPPP/2r3K1 w - - 0 1', accept: ['e2d1', 'e2f1'], title: 'Way 2: block',
          text: 'The rook checks along the bottom row, and your own pawns box the king in, so it can’t move. Put your bishop in between to block the check.',
          hints: ['Which squares lie between the rook on c1 and your king on g1?', 'Your bishop can reach d1 or f1.'],
          neutral: true,
          onSuccess: 'Blocked! The bishop stands between the rook and the king, so the check is gone.' },
        { type: 'play-best', fen: 'k7/8/8/8/8/5n2/5PPP/5BKR w - - 0 1', accept: ['g2f3'], title: 'Way 3: capture the attacker',
          text: 'A black knight on f3 gives check, and a knight’s check can’t be blocked because it jumps. The king has no free squares either. Capture the knight.',
          hints: ['Which of your pieces can take the knight on f3?', 'Your pawn on g2 captures diagonally.'],
          onSuccess: 'Captured! Taking the piece that gives check gets you out, and wins material too.' }
      ]
    },
    {
      id: 'cb-mate', section: 'chess', title: 'Checkmate or stalemate?', tag: 'How a game ends',
      intro: 'If you are in check and have no way out, it is checkmate: the game is over and you have lost. But if you are NOT in check and have no legal move at all, it is stalemate: a draw. They look alike, so learn to tell them apart.',
      remember: 'Checkmate: the king is in check and nothing can stop it. Stalemate: the king is not in check but the side to move has no legal move at all, and the game is a draw. Before every quiet move, make sure you are not stalemating them by accident.',
      steps: [
        { type: 'quiz', fen: 'R5k1/5ppp/8/8/8/8/8/6K1 b - - 0 1', status: 'mate', title: 'Black to move',
          text: 'It is Black’s move. Black’s king is attacked by the white rook. What is the situation?',
          options: [
            { text: 'Stalemate', why: 'Black is in check, and stalemate only happens when you are not in check.' },
            { text: 'Checkmate', why: '' },
            { text: 'Only check: Black can escape', why: 'Look closely: the king’s own pawns block the row below, the rook covers f8 and h8, and nothing can block or capture it. There is no escape.' }
          ], answer: 1,
          explain: 'The rook gives check. The king’s squares are covered by the rook or blocked by its own pawns, and nothing can block or capture. That is checkmate (the back-rank mate you will meet later).' },
        { type: 'quiz', fen: '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', status: 'stalemate', title: 'Black to move again',
          text: 'Black to move. Is the king in check? Does Black have a legal move? What is this?',
          options: [
            { text: 'Stalemate', why: '' },
            { text: 'Checkmate', why: 'The king is not attacked: the queen on f7 covers g8, g7 and h7 but not h8 itself. Checkmate needs a check.' },
            { text: 'Only check: Black can escape', why: 'There is no check, and the king can’t step anywhere: the queen and king cover all three squares around it.' }
          ], answer: 0,
          explain: 'The king isn’t attacked, but every square next to it is covered, and Black has no other pieces. No legal move and no check: stalemate, a draw.' },
        { type: 'quiz', fen: 'R5k1/5p1p/8/8/8/8/8/6K1 b - - 0 1', status: 'check', title: 'One square different',
          text: 'Almost the same as the first position, but the g-pawn is gone. What is it now?',
          options: [
            { text: 'Checkmate', why: 'The king has an escape: g7 is free.' },
            { text: 'Stalemate', why: 'Black is in check, so this can’t be stalemate.' },
            { text: 'Only check: Black can escape', why: '' }
          ], answer: 2,
          explain: 'The rook gives check, but the king steps to g7 and is safe. A check is not mate while the king still has an escape.' },
        { type: 'mate-in', n: 1, fen: '7k/8/6K1/8/8/8/8/1Q6 w - - 0 1', answer: ['b1b8'], title: 'Now you give mate',
          text: 'Your turn to finish the game. Black’s king is in the corner, and your king on g6 already guards g7 and h7. Find a queen move that gives check and leaves the king nowhere to go.',
          hints: ['Which row is the black king on? A check along it would cover the last square next to it.', 'The queen can reach the 8th row from far away. Qb8 is checkmate.'] }
      ]
    },
    {
      id: 'cb-castle', section: 'chess', title: 'Castling', tag: 'Two pieces, one move',
      intro: 'Castling is the only move where you move two pieces at once. The king slides two squares towards a rook, and the rook hops over to the other side of it. It tucks your king away and wakes up a rook in a single move.',
      remember: 'To castle: move the king two squares towards the rook. You can’t if the king or that rook has already moved, if there are pieces between them, if you are in check, or if the king would cross or land on an attacked square.',
      steps: [
        { type: 'play-best', pre: 'e4 e5 Nf3 Nc6 Bc4 Bc5 d3 Nf6', accept: ['e1g1'], title: 'Castle kingside',
          text: 'White’s king and rook have not moved, and the squares between them are empty. Castle on the short side: drag the king two squares towards the h1 rook.',
          hints: ['Click the king: one of the squares it can reach is two squares to the right.', 'Move the king from e1 to g1.'],
          onSuccess: 'Castled! The king went to g1 and the rook jumped to f1, in one move. The king is now behind its pawns.' },
        { type: 'play-best', pre: 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6 Bc4 Bf5 Bd2 e6 O-O Nbd7 Re1', accept: ['e8c8'], title: 'Castle queenside',
          text: 'Now you are Black. The long side works too: the king goes two squares towards the a8 rook, and the rook ends up next to it on d8.',
          hints: ['The king moves two squares towards the rook on a8.', 'Move the king from e8 to c8.'],
          onSuccess: 'Castled long. The king is on c8 and the rook on d8. This takes three empty squares, so it is slower to set up than the short side.' },
        { type: 'quiz', fen: '4kr2/8/8/8/8/8/8/R3K2R w KQ - 0 1', arrows: [{ from: 'f8', to: 'f1', color: 'rgb(235, 97, 80)' }], title: 'Not through danger',
          text: 'White to move. The king and both rooks have never moved. Can White castle on the short side, towards the h1 rook?',
          castle: { k: false, q: true },
          options: [{ text: 'Yes, nothing is in the way', why: '' }, { text: 'No: the king would cross a square the rook attacks', why: '' }], answer: 1,
          explain: 'The king passes over f1, which the black rook attacks, so it can’t castle that way. (The long side is fine here: the rook doesn’t cover those squares.)' },
        { type: 'quiz', fen: '4r1k1/8/8/8/8/8/8/R3K2R w KQ - 0 1', arrows: [{ from: 'e8', to: 'e1', color: 'rgb(235, 97, 80)' }], title: 'Not out of check',
          text: 'White to move, and the rook attacks the king. Can White castle?',
          castle: { k: false, q: false },
          options: [{ text: 'No: you can never castle while in check', why: '' }, { text: 'Yes, on either side', why: '' }], answer: 0,
          explain: 'You must deal with a check by moving the king, blocking or capturing. Castling is not one of the ways out.' },
        { type: 'quiz', fen: '4k3/8/8/8/8/8/8/R3K2R w Q - 0 1', title: 'Not after moving',
          text: 'White to move. Earlier in this game, the rook on h1 wandered off and came back, so only the long side is still available. Can White castle on the short side?',
          castle: { k: false, q: true },
          options: [{ text: 'Yes, the rook is back in its corner', why: '' }, { text: 'No: that rook has already moved', why: '' }], answer: 1,
          explain: 'If the king or a rook has ever moved, castling with that rook is gone for the rest of the game, even if the piece returns to its square.' }
      ]
    },
    {
      id: 'cb-pawn2', section: 'chess', title: 'En passant and promotion', tag: 'The pawn’s two secret moves',
      intro: 'Pawns have two special tricks. En passant is a strange capture that only works for one move. Promotion turns a pawn that reaches the far end of the board into a new piece.',
      remember: 'En passant: when a pawn jumps two squares and lands beside your pawn, you may capture it as if it had moved one square, but only on the very next move. Promotion: a pawn that reaches the last row becomes a queen, rook, bishop or knight (nearly always a queen).',
      steps: [
        { type: 'info', fen: '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', lastMove: { from: 'd7', to: 'd5' }, arrows: [{ from: 'e5', to: 'd6', color: 'rgb(129, 182, 76)' }], title: 'En passant',
          text: 'Black has just pushed the d-pawn two squares, right past your pawn on e5. For this one move, you may capture it as if it had moved only one square: your pawn goes to d6 and the black pawn disappears. This is called en passant (French for “in passing”).' },
        { type: 'play-best', fen: '4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1', setup: true, moves: ['d7d5', 'e5d6'], title: 'Capture en passant',
          text: 'Watch Black push the pawn two squares, then capture it en passant with your pawn on e5. Move it diagonally to d6, the square the black pawn jumped over.',
          hints: ['Your pawn captures one square diagonally forwards, to the square the black pawn skipped.', 'Move the pawn from e5 to d6.'],
          miss: 'Not that one. Take the pawn on d5 en passant, by moving your e5 pawn to d6. It only works right now, so don’t wait.',
          onSuccess: 'The black pawn on d5 was removed even though your pawn landed on d6. That is en passant. It only works on the move right after the two-square jump.' },
        { type: 'play-best', fen: '8/4P3/8/8/8/8/7k/K7 w - - 0 1', accept: ['e7e8q'], title: 'Promotion',
          text: 'Your pawn on e7 is one step from the last row. When it gets there it must turn into another piece. Push it to e8 and choose a queen from the box that pops up.',
          hints: ['The pawn moves forward one square to e8.', 'Pick the queen: the strongest piece.'],
          miss: 'Not quite. Push the pawn forward to e8 and, when the box opens, choose the queen.',
          onSuccess: 'A brand-new queen! You can choose a rook, bishop or knight instead, but a queen is nearly always best.' },
        { type: 'quiz', fen: '8/4P3/8/8/8/8/7k/K7 w - - 0 1', title: 'What can it become?',
          text: 'A pawn that reaches the last row can become almost any piece. Which one can it never become?',
          options: [{ text: 'A knight', why: 'It can: knights are sometimes the best choice.' }, { text: 'A king', why: '' }, { text: 'A rook', why: 'It can become a rook too.' }], answer: 1,
          explain: 'A pawn promotes to a queen, rook, bishop or knight, never a king (you only ever have one) and it can’t stay a pawn either.' }
      ]
    },

    // ---------- Board basics ----------
    {
      id: 'coords', section: 'basics', title: 'Name the square', tag: '30-second rounds',
      intro: 'Every square has a name: a letter for the column (a to h) and a number for the row (1 to 8). Knowing them by heart makes lessons, puzzles and reviews much easier to follow.',
      remember: 'Letters run across (a to h), numbers run up (1 to 8). White’s bottom-left corner is a1, and it is always a dark square.',
      steps: [
        { type: 'coords', orientation: 'w', seconds: 30, pass: 5, good: 12, title: 'Name the square: White’s view',
          text: 'A square name appears on the board. Click that square as fast as you can; you have 30 seconds. Name 5 to pass; 12 or more is a great score. Tip: a1 is White’s bottom-left corner.' },
        { type: 'coords', orientation: 'b', seconds: 30, pass: 5, good: 12, title: 'Name the square: Black’s view',
          text: 'Now the board is turned around, as when you play Black. a1 is in the top-right corner and h8 is bottom-left. Same task: click the square you’re shown.' }
      ]
    },
    {
      id: 'knight', section: 'basics', title: 'Knight routes', tag: 'Steer the trickiest piece',
      intro: 'The knight moves in an L: two squares one way, then one square to the side. It is the only piece that jumps over others, and the hardest to steer.',
      remember: 'Knights are slow over short distances: a square diagonally next to them takes 2 moves, and corners take ages. Keep your knights near the centre.',
      steps: [
        { type: 'route', from: 'g1', to: 'e5', n: 2, title: 'g1 to e5 in 2 moves',
          text: 'Bring the knight to the marked square in exactly 2 moves. Drag it, or tap it and then tap where it should land.' },
        { type: 'route', from: 'd4', to: 'e5', n: 2, title: 'One step diagonally: 2 moves',
          text: 'The square diagonally next to a knight is never one jump away. In the open it takes 2 moves (near a corner, even more). Try it: d4 to e5.' },
        { type: 'route', from: 'd4', to: 'd5', n: 3, title: 'One step forward: 3 moves',
          text: 'The square straight in front of a knight takes 3 moves. Find a route from d4 to d5.' },
        { type: 'route', from: 'a1', to: 'b2', n: 4, title: 'Stuck in the corner: 4 moves',
          text: 'Knights hate corners. From a1, the square b2 is right next to you, yet it takes 4 moves to get there. Can you find a way?' },
        { type: 'route', from: 'b1', to: 'f7', n: 4, title: 'Long trip: b1 to f7',
          text: 'A longer trip. Plan it backwards: which squares can jump to f7? Then get to one of those.' }
      ]
    },

    // ---------- Checkmates ----------
    {
      id: 'mate-backrank', section: 'mates', title: 'Back-rank mate', tag: 'The most common mate',
      intro: 'When a king hides behind its own pawns, a rook or queen landing on the back row can be checkmate: the pawns block every escape square.',
      remember: 'Check your back rank. Give your king an escape square (a “window” like h3 or h6) once the game settles down.',
      steps: [
        { type: 'mate-in', n: 1, fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', answer: ['d1d8'], title: 'Checkmate in 1',
          text: 'Black’s king is walled in by its own pawns. Find the move that checks it along the back row.',
          hints: ['Which of your pieces can reach Black’s back row (the 8th rank)?', 'The rook on d1 has an open road.'] },
        { type: 'mate-in', n: 1, fen: '3r2k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1', answer: ['d8d1'], title: 'Now as Black: mate in 1',
          text: 'It works both ways. This time you are Black, and White’s king is the one stuck behind its pawns.',
          hints: ['Look at White’s first rank.', 'The rook on d8 can go all the way down.'] },
        { type: 'play-best', fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1', acceptIf: 'noMateIn1', title: 'Defend: stop Rd8#',
          text: 'Now you are Black and White threatens Rd8, checkmate. You have no rook to block with. Make a move that gives your king an escape square.',
          hints: ['If White plays Rd8+, where could your king go? Nowhere yet!', 'Push one of the pawns in front of your king (h6 is the classic), so the king gets a square on the next row. Kf8, heading for e7, also works.'],
          onSuccessBy: {
            p: 'Your pawn move ({san}) frees {from} for the king, so if the rook checks, the king can run there. That little pawn move is called making “luft” (German for air).',
            k: 'Stepping the king off the back row ({san}) works too: if the rook checks on d8, the king slips away to e7. Making luft with a pawn move (like h6) is the long-term fix, because it gives the king a square without walking it out.'
          } },
        { gen: 'puzzles', themes: ['backRankMate', 'mateIn1'], bank: 'backRankMate', count: 3, min: 400, max: 1000,
          text: 'A real position from a game. Find the back-rank checkmate.' }
      ]
    },
    {
      id: 'mate-ladder', section: 'mates', title: 'Two-rook ladder', tag: 'Climb the king to the edge',
      intro: 'Two rooks mate a lone king easily: one rook holds a row, the other checks on the next row, and they take turns climbing like a ladder.',
      remember: 'Rooks take turns: one guards a row, the other checks on the next. If the king gets close to a rook, move that rook far away along its row.',
      steps: [
        { type: 'mate-in', n: 2, fen: '7k/8/8/8/8/8/R7/1R2K3 w - - 0 1', answer: ['b1b7'], opp: { depth: 8 }, title: 'Mate in 2',
          text: 'The king is on the top edge. One rook takes the 7th row away, then the other gives check on the 8th.',
          hints: ['Put a rook on the 7th row first. The king can’t come down then.', 'Rb7 holds the 7th row; next the a-rook checks on a8.'] },
        { type: 'play-vs-engine', fen: '8/8/8/4k3/8/8/8/R3K2R w - - 0 1', side: 'w', opp: { depth: 8 },
          goal: { mate: true, cap: 16, star3: 8, star2: 12 }, title: 'Ladder from the middle',
          text: 'Now do it from the middle of the board against a king that fights back. Push the king to an edge with the two rooks, then mate. Watch out: if the king walks up to a rook, move the rook far away.',
          hints: ['Use one rook to cut the king off along a row, and check with the other on the next row.', 'If the king attacks a rook, slide it to the far side of the board on the same row.'] }
      ]
    },
    {
      id: 'mate-kq', section: 'mates', title: 'King and queen mate', tag: 'Box the king in',
      intro: 'With a queen and king against a lone king you always win, if you avoid stalemate. Shrink the king’s box with the queen, then bring your own king up to help.',
      remember: 'Keep the queen a knight’s jump away from their king to shrink the box. When the king is on the edge, stop: bring your king up, and never leave them with no legal move unless it’s check.',
      steps: [
        { type: 'mate-in', n: 1, fen: 'k7/8/2K5/8/8/8/8/1Q6 w - - 0 1', answer: ['b1b7'], title: 'The finish: mate in 1',
          text: 'This is how the King and Queen mate ends. Your king protects the queen while the queen gives check right next to their king.',
          hints: ['Which squares next to the black king does your king already cover?', 'The queen can land on b7, protected by your king on c6.'] },
        { type: 'quiz', fen: 'k7/8/1K6/8/8/8/8/2Q5 w - - 0 1', title: 'Spot the stalemate trap',
          text: 'White to move. One of these moves throws the win away. Which one?',
          options: [
            { text: 'Qc7: queen next to the king', move: 'c1c7', expect: 'stalemate', why: 'Qc7 leaves Black with no legal move, and Black is not in check. That is stalemate: a draw!' },
            { text: 'Qc8+: check on the back row', move: 'c1c8', expect: 'mate', why: 'Qc8 is actually checkmate! The queen checks along the back row and your king on b6 covers a7 and b7. That wins.' },
            { text: 'Qg1: a quiet queen move', move: 'c1g1', expect: 'ok', why: 'Qg1 is fine: Black still has a move (Kb8), and you can mate next turn with Qg8.' }
          ], answer: 0,
          explain: 'A stalemate happens when the side to move has no legal move but is not in check. It is a draw, the worst result when you are a queen up. Before every quiet queen move, check that their king still has a square.' },
        { type: 'play-vs-engine', fen: '8/8/8/4k3/8/8/8/3QK3 w - - 0 1', side: 'w', opp: { depth: 8 },
          goal: { mate: true, cap: 30, star3: 10, star2: 16 }, title: 'Mate with King and Queen',
          text: 'Checkmate the lone king. Use the queen to make its box smaller, then walk your king over. Aim to mate within 10 moves; you have 30 before the round ends.',
          hints: ['Put the queen a knight’s jump from the black king: that cuts off whole rows and columns.', 'Once the king is stuck on an edge, bring your own king closer. Don’t chase with checks.', 'Careful: after every queen move, does their king still have a legal move?'] }
      ]
    },
    {
      id: 'mate-kr', section: 'mates', title: 'King and rook mate', tag: 'The box method',
      intro: 'A rook and king also beat a lone king. The rook builds a fence the king can’t cross; your king walks up, and the fence moves in one row at a time.',
      remember: 'The rook makes a box; your king helps shrink it. If the rook is attacked, move it to the far end of its row. Kings face to face, then the rook checks on the edge.',
      steps: [
        { type: 'mate-in', n: 1, fen: 'k7/8/1K6/8/8/8/8/7R w - - 0 1', answer: ['h1h8'], title: 'The finish: mate in 1',
          text: 'Here is the final picture. Your king on b6 guards a7 and b7, so their king can’t step forward. The rook checks along the back row.',
          hints: ['Which squares does your king take away from the black king?', 'The rook can check on the 8th row from far away.'] },
        { type: 'play-vs-engine', fen: '8/8/8/4k3/8/8/8/R3K3 w - - 0 1', side: 'w', opp: { depth: 8 },
          goal: { mate: true, cap: 50, star3: 20, star2: 30 }, title: 'Mate with King and Rook',
          text: 'Checkmate the lone king. Fence it in with the rook, bring your king up, and shrink the box. Aim to mate within 20 moves; you have 50.',
          hints: ['Cut the king off with the rook along a row or a column.', 'Walk your king toward theirs. When it attacks your rook, move the rook far away along the same line.', 'When the kings face each other with one square between them, the rook checks along the edge.'] }
      ]
    },

    // ---------- Safety habits ----------
    {
      id: 'safe-hanging', section: 'safety', title: 'Find the hanging pieces', tag: 'Click every free piece',
      intro: 'A hanging piece can be taken for free: it is attacked and nobody defends it, or it is attacked by something cheaper (a pawn hitting a knight). Most games under 800 are decided by hanging pieces.',
      remember: 'Before every move ask: what can be taken for free right now, mine or theirs?',
      steps: [
        { gen: 'hanging', count: 5,
          text: 'Click every piece, of either colour, that could be taken for free right now, then press Check. Click a piece again to unmark it. Kings don’t count.' }
      ]
    },
    {
      id: 'safe-threat', section: 'safety', title: 'What’s the threat?', tag: 'Read the last move',
      intro: 'Strong players ask one question after every move the opponent makes: what does that move attack? This single habit saves more games than any opening.',
      remember: 'After every move your opponent makes, ask: what does it attack? Deal with that before your own plans.',
      steps: [
        { gen: 'threat', count: 5,
          text: 'Your opponent just moved (the highlighted squares). Which of your pieces is now in danger? Click it, then press Check.' }
      ]
    },
    {
      id: 'safe-blunder', section: 'safety', title: 'Blunder check', tag: 'Is this move safe?',
      intro: 'Before you let go of a piece, do a blunder check: after my move, what can my opponent capture, and what checks do they have? It takes five seconds and saves whole games.',
      remember: 'Before you move: after this move, what can they take? If the piece you moved, or one you left behind, can be taken for free, pick another move.',
      steps: [
        { gen: 'blunder', count: 6,
          text: 'The arrow shows a move you are thinking about. Is it safe, or does it lose material?' }
      ]
    },

    // ---------- Tactics primers ----------
    {
      id: 'tac-fork', section: 'tactics', title: 'Forks', tag: 'One piece, two targets', theme: 'fork', task: 'Find the fork',
      intro: 'A fork is one piece attacking two things at once. Your opponent can only save one of them. Knights are the fork experts, but queens, pawns and even kings fork too.',
      remember: 'Look for a square where one of your pieces would attack two targets at once, especially the king and something else.',
      steps: [{ gen: 'puzzles', themes: ['fork'], bank: 'fork', count: 5, min: 400, max: 1000, example: true }]
    },
    {
      id: 'tac-pin', section: 'tactics', title: 'Pins', tag: 'Frozen in place', theme: 'pin', task: 'Use the pin',
      intro: 'A pin is when a piece can’t move, or shouldn’t, because something more valuable stands behind it. If the king is behind, moving is not even legal. Pinned pieces make great targets: attack them again.',
      remember: 'Line up a bishop, rook or queen with their piece and the king or queen behind it. Then pile up on the pinned piece.',
      steps: [{ gen: 'puzzles', themes: ['pin'], bank: 'pin', count: 5, min: 400, max: 1000, example: true }]
    },
    {
      id: 'tac-skewer', section: 'tactics', title: 'Skewers', tag: 'The pin in reverse', theme: 'skewer', task: 'Find the skewer',
      intro: 'A skewer is a pin the other way round: you attack a valuable piece, it has to move, and you take the piece behind it. A check along a line is the classic skewer.',
      remember: 'When their king or queen stands on a line with another piece behind it, look for a check or attack along that line.',
      steps: [{ gen: 'puzzles', themes: ['skewer'], bank: 'skewer', count: 5, min: 400, max: 1000, example: true }]
    },
    {
      id: 'tac-discovered', section: 'tactics', title: 'Discovered attacks', tag: 'Move one, attack with two', theme: 'discoveredAttack', task: 'Find the discovered attack',
      intro: 'A discovered attack happens when you move one piece out of the way and uncover an attack by the piece behind it. Now two of your pieces attack at once.',
      remember: 'If one of your pieces blocks your own bishop, rook or queen, moving it can unleash a double attack, especially if it moves with check or a threat.',
      steps: [{ gen: 'puzzles', themes: ['discoveredAttack'], bank: 'discoveredAttack', count: 5, min: 400, max: 1000, example: true }]
    },
    {
      id: 'tac-defender', section: 'tactics', title: 'Remove the defender', tag: 'Take the guard first', theme: 'capturingDefender', task: 'Remove the defender',
      intro: 'Sometimes a piece is safe only because one enemy piece guards it. Take that guard (or chase it away) and the piece it was protecting falls.',
      remember: 'Ask: what is defending that piece? Can I capture or chase away the defender first?',
      steps: [{ gen: 'puzzles', themes: ['capturingDefender'], bank: 'capturingDefender', count: 5, min: 400, max: 1100, example: true }]
    },
    {
      id: 'tac-mate2', section: 'tactics', title: 'Mate in 2', tag: 'Two moves to win', theme: 'mateIn2', task: 'Checkmate in 2',
      intro: 'Mate in 2 means: your move, their reply, then checkmate. Start with checks: a check leaves your opponent very few replies, so it is easy to see what comes next.',
      remember: 'Checks, captures, threats, in that order. Forcing moves make mates easy to calculate.',
      steps: [{ gen: 'puzzles', themes: ['mateIn2'], bank: 'mateIn2', count: 5, min: 400, max: 1100, example: true }]
    },

    // ---------- Opening traps ----------
    {
      id: 'trap-scholar', section: 'openings', title: 'Stop Scholar’s mate', tag: 'Every beginner meets it',
      intro: 'Scholar’s mate aims the queen and bishop at f7, the square next to Black’s king that only the king defends. It wins many beginner games in four moves. Here is how to stop it calmly.',
      remember: 'When the queen and bishop both aim at f7 (or f2), block or defend before anything else. Then kick the queen with your developing moves.',
      steps: [
        { type: 'line', side: 'b', title: 'Defend as Black',
          text: 'You are Black. Play the moves of the defence; White’s replies come automatically. Each move comes with the reason.',
          moves: [
            ['e4', 'White takes the centre.'],
            ['e5', 'You take your share of the centre.'],
            ['Qh5', 'The queen comes out early. It attacks e5 and eyes f7, the weak spot next to your king.'],
            ['Nc6', 'Defend e5 with a knight and develop at the same time.'],
            ['Bc4', 'Now the queen and bishop both aim at f7. White threatens Qxf7, checkmate!'],
            ['g6', 'Block the queen’s path to f7 and kick her at the same time. (Not Nf6?? which allows Qxf7#.)'],
            ['Qf3', 'The queen dodges and aims at f7 again: the same threat, from a new angle.'],
            ['Nf6', 'The knight blocks the f-file, so f7 is safe, and it develops.'],
            ['d3', 'White makes a quiet move.'],
            ['Bg7', 'Develop and get ready to castle. The attack is over and your pieces are coming out fast.']
          ],
          punish: [
            { ply: 5, san: 'Nf6', reply: ['Qxf7#'], text: 'Nf6 looks natural, but it doesn’t block the queen. Qxf7 is checkmate: the bishop on c4 protects the queen and your king can’t escape.' }
          ] },
        { type: 'play-best', pre: 'e4 e5 Bc4 Nc6 Qh5', title: 'Spot it again',
          text: 'Same idea, different move order. White’s queen and bishop both aim at f7. Find a move that stops Qxf7#.',
          accept: ['g7g6', 'd8e7', 'd8f6', 'g8h6'],
          hints: ['What is White threatening on f7?', 'Block the queen (g6) or defend f7 with your queen (Qe7).'],
          onSuccessBy: {
            g7g6: 'g6 blocks the queen’s path to f7 and kicks the queen at the same time. Now develop, castle, and enjoy chasing that queen around.',
            d8e7: 'Your queen now guards f7. That works, though she blocks your bishop on f8, so g6 (which kicks White’s queen too) is tidier.',
            d8f6: 'Your queen now guards f7, and she eyes the f2 pawn too. It works, but an early queen can be chased, so keep developing.',
            g8h6: 'The knight on h6 guards f7. It works, though a knight on the edge is awkward, so g6 is tidier.'
          } }
      ]
    },
    {
      id: 'trap-legal', section: 'openings', title: 'Legal’s trap', tag: 'The fake pin',
      intro: 'In Legal’s trap White “walks out of a pin” and lets Black take the queen, then mates with the minor pieces. It teaches a big lesson: a pin to a queen is not a real pin.',
      remember: 'A pin to the queen is not a real pin: the pinned piece can still move. Before grabbing a queen, ask what happens next.',
      steps: [
        { type: 'line', side: 'w', title: 'Spring the trap as White',
          text: 'You are White. Play the moves and watch the trap work. Black’s replies come automatically.',
          moves: [
            ['e4', 'Take the centre.'],
            ['e5', 'Black does the same.'],
            ['Nf3', 'Develop and attack e5.'],
            ['d6', 'Black defends e5 with a pawn.'],
            ['Bc4', 'The bishop aims at f7.'],
            ['Bg4', 'Black pins your knight to your queen.'],
            ['Nc3', 'Develop. You quietly prepare the trap.'],
            ['g6', 'A slow move. Black doesn’t see the danger.'],
            ['Nxe5', 'The surprise: the knight jumps out of the pin and grabs e5. Your queen is left hanging!'],
            ['Bxd1', 'Black takes the queen. Big mistake.'],
            ['Bxf7+', 'Check! The king has only one square.'],
            ['Ke7', 'Forced.'],
            ['Nd5#', 'Checkmate with three minor pieces. Black has a queen more and still lost.']
          ] },
        { type: 'play-best', pre: 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5', title: 'Don’t take the bait',
          text: 'Now you are Black after 5.Nxe5. The queen on d1 looks free, but you just saw where that leads. What should Black play instead?',
          accept: ['d6e5', 'g4e6'],
          hints: ['Taking the queen allows Bxf7+ and Nd5#.', 'Take the knight that just jumped (dxe5), or move your bishop away from the queen (Be6).'],
          onSuccessBy: {
            d6e5: 'You took the knight instead of the queen. After Qxg4 you are only a pawn down, which is far better than getting mated in two moves!',
            g4e6: 'You moved the bishop out of danger instead of grabbing the queen. You are a pawn down, but there is no mate and you have a solid position.'
          } }
      ]
    },
    {
      id: 'trap-fried', section: 'openings', title: 'The Fried Liver', tag: 'And how to avoid it',
      intro: 'The Fried Liver is a famous attack in the Two Knights. If Black takes back on d5 with the knight, White sacrifices a knight on f7 and drags the king into the open. Learn it from both sides.',
      remember: 'As Black, after Ng5 d5 exd5, don’t recapture with the knight: play Na5 and kick the bishop. As White, a king dragged into the open is worth a knight.',
      steps: [
        { type: 'line', side: 'w', title: 'The attack, as White',
          text: 'You are White. Play the moves of the Fried Liver; Black’s replies come automatically.',
          moves: [
            ['e4', 'Take the centre.'],
            ['e5', 'Black mirrors you.'],
            ['Nf3', 'Develop and attack e5.'],
            ['Nc6', 'Black defends.'],
            ['Bc4', 'The bishop aims at f7.'],
            ['Nf6', 'The Two Knights Defence.'],
            ['Ng5', 'Two pieces now hit f7.'],
            ['d5', 'Black blocks the bishop. The right idea.'],
            ['exd5', 'Take the pawn.'],
            ['Nxd5', 'The natural recapture, but it walks into the attack.'],
            ['Nxf7', 'The sacrifice! The knight takes on f7, forking the queen and rook.'],
            ['Kxf7', 'Black takes the knight.'],
            ['Qf3+', 'Check, and the queen attacks the pinned knight on d5.'],
            ['Ke6', 'The king has to come forward to defend the knight.'],
            ['Nc3', 'Pile up on the pinned knight. Black’s king is stranded in the middle and White’s attack is crushing.']
          ] },
        { type: 'line', side: 'b', title: 'Avoid it, as Black',
          text: 'Now you are Black. Play the safe line: after exd5, kick the bishop with Na5 instead of taking back.',
          moves: [
            ['e4', 'White takes the centre.'],
            ['e5', 'Take your share.'],
            ['Nf3', 'White attacks e5.'],
            ['Nc6', 'Defend it with a knight.'],
            ['Bc4', 'The bishop aims at f7.'],
            ['Nf6', 'Develop and hit e4.'],
            ['Ng5', 'Two white pieces attack f7.'],
            ['d5', 'Block the bishop’s line to f7.'],
            ['exd5', 'White takes.'],
            ['Na5', 'Don’t take back! Kick the bishop instead. Taking with the knight allows the Fried Liver.'],
            ['Bb5+', 'The bishop checks.'],
            ['c6', 'Block with a pawn and attack the bishop.'],
            ['dxc6', 'White takes.'],
            ['bxc6', 'Take back. You are a pawn down for now, but your pieces are fast.'],
            ['Be2', 'The bishop retreats.'],
            ['h6', 'Kick the knight from g5.'],
            ['Nf3', 'It goes back.'],
            ['e4', 'Chase it again. Black has lots of space and easy development for the pawn.']
          ],
          punish: [
            { ply: 9, san: 'Nxd5', reply: ['Nxf7', 'Kxf7', 'Qf3+'], text: 'That is the Fried Liver: Nxf7! Kxf7 Qf3+, and your king has to walk into the open to save the knight on d5. Kick the bishop with Na5 instead.' }
          ] }
      ]
    },
    {
      id: 'trap-blackburne', section: 'openings', title: 'Blackburne Shilling trap', tag: 'Greed gets punished',
      intro: 'The Blackburne Shilling is a cheeky trap for Black. The knight jumps to d4 and leaves e5 hanging. If White grabs the pawn, Black’s queen and knight crash in for a quick mate.',
      remember: 'A “free” pawn in the opening can be bait. When your opponent leaves something hanging for no reason, look for the trap before you take.',
      steps: [
        { type: 'line', side: 'b', title: 'Set the trap, as Black',
          text: 'You are Black. Play the trap; White’s greedy replies come automatically.',
          moves: [
            ['e4', 'White takes the centre.'],
            ['e5', 'You do the same.'],
            ['Nf3', 'White attacks e5.'],
            ['Nc6', 'Defend it.'],
            ['Bc4', 'The bishop aims at f7.'],
            ['Nd4', 'The trap. It looks like a blunder: e5 is now undefended.'],
            ['Nxe5', 'White grabs the pawn. Greedy!'],
            ['Qg5', 'Your queen attacks the knight and the pawn on g2.'],
            ['Nxf7', 'White forks your queen and rook, feeling clever.'],
            ['Qxg2', 'Take on g2 and attack the rook.'],
            ['Rf1', 'The rook runs.'],
            ['Qxe4+', 'Check!'],
            ['Be2', 'The bishop blocks.'],
            ['Nf3#', 'Smothered: the king is boxed in by its own pieces. Checkmate.']
          ] },
        { type: 'play-best', pre: 'e4 e5 Nf3 Nc6 Bc4 Nd4', title: 'Don’t take the bait, as White',
          text: 'You are White after 3...Nd4. The e5 pawn looks free. Play a good move that doesn’t fall for the trap.',
          accept: ['f3d4', 'e1g1', 'b1c3', 'd2d3', 'c2c3', 'c4b3', 'h2h3', 'a2a4'],
          hints: ['Taking on e5 lets the queen come to g5 with a double attack.', 'Take the knight, castle, or play c3: all good, simple moves.'],
          neutral: true,
          onSuccess: 'Good. A calm, safe move keeps you better, and you didn’t touch the bait on e5.',
          onSuccessBy: {
            f3d4: 'Good. Taking the knight removes the troublemaker, and you never go near the bait on e5.',
            e1g1: 'Good. Castling gets your king safe and your rook into the game, and you ignored the bait on e5.'
          } }
      ]
    },

    // ---------- Endgames ----------
    {
      id: 'end-square', section: 'endgames', title: 'The square of the pawn', tag: 'Can the king catch it?',
      intro: 'Can a king catch a runaway pawn? Draw a square from the pawn to its promotion row. If the king can step into that square, it catches the pawn. No counting needed.',
      remember: 'Draw the square from the pawn to the last row. If the king is in it (or can step into it on its move), the pawn gets caught.',
      steps: [
        { type: 'info', fen: '8/8/3k4/P7/8/8/8/7K w - - 0 1', zone: ['a5', 'b5', 'c5', 'd5', 'a6', 'b6', 'c6', 'd6', 'a7', 'b7', 'c7', 'd7', 'a8', 'b8', 'c8', 'd8'], title: 'The square',
          text: 'The pawn on a5 needs 3 moves to become a queen. The blue square runs from the pawn to the 8th row and is just as wide as it is tall. The black king on d6 is inside it, so it will catch the pawn.' },
        { type: 'quiz', fen: '8/8/4k3/P7/8/8/8/7K w - - 0 1', zone: ['a5', 'b5', 'c5', 'd5', 'a6', 'b6', 'c6', 'd6', 'a7', 'b7', 'c7', 'd7', 'a8', 'b8', 'c8', 'd8'], title: 'Can it catch the pawn?',
          text: 'White to move. The black king is on e6. Can it catch the pawn?',
          options: [{ text: 'Yes, the king catches it', why: 'The king on e6 is outside the square, and White moves first. The pawn runs: a6, a7, a8 and it becomes a queen.' }, { text: 'No, the pawn becomes a queen', why: '' }], answer: 1,
          explain: 'The king is one column outside the square and it is White’s move, so the pawn wins the race.' },
        { type: 'quiz', fen: '8/8/4k3/P7/8/8/8/7K b - - 0 1', zone: ['a5', 'b5', 'c5', 'd5', 'a6', 'b6', 'c6', 'd6', 'a7', 'b7', 'c7', 'd7', 'a8', 'b8', 'c8', 'd8'], title: 'Same position, Black to move',
          text: 'Same pieces, but now it is Black’s move. Can the king catch the pawn?',
          options: [{ text: 'Yes, the king catches it', why: '' }, { text: 'No, the pawn becomes a queen', why: 'Black moves first now: Kd6 steps into the square, and from there the king always catches the pawn.' }], answer: 0,
          explain: 'With the move, the king steps into the square (Kd6) and catches the pawn. Whose move it is matters!' },
        { type: 'play-vs-engine', fen: '8/8/3k4/P7/8/8/8/7K w - - 0 1', side: 'b', opp: { depth: 10 },
          goal: { catchPawn: true, cap: 8 }, title: 'Catch it!',
          text: 'You are Black. White pushes the pawn; walk your king over and capture it before it becomes a queen.',
          hints: ['Head for the corner the pawn is running to.', 'Kc7, then Kb7 (or b8): stay in front of the pawn.'] }
      ]
    },
    {
      id: 'end-opposition', section: 'endgames', title: 'The opposition', tag: 'Kings face to face',
      intro: 'When two kings stand face to face with one square between them, the one who has to move must step aside. Having the opposition means it is your opponent who has to give way.',
      remember: 'King in front of your pawn, kings face to face, and let them be the one who must move. Push the pawn only when their king has been pushed aside.',
      steps: [
        { type: 'info', fen: '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1', title: 'King in front of the pawn',
          text: 'Your king is in front of its pawn, on the 6th row. That is a winning set-up: your king clears the way, and the pawn follows. Black’s king can only shuffle on the back row.' },
        { type: 'quiz', fen: '8/4k3/8/3K4/4P3/8/8/8 w - - 0 1', title: 'Take the opposition',
          text: 'White to move. Only one of these moves wins; the others let Black draw. Which one?',
          options: [
            { text: 'Ke5: face their king', move: 'd5e5', sf: 'win', why: '' },
            { text: 'e5: push the pawn', move: 'e4e5', sf: 'draw', why: 'After e5, Black plays Kd7 and keeps the opposition. The pawn has run ahead of its king, and it is a draw.' },
            { text: 'Kc6: walk around', move: 'd5c6', sf: 'draw', why: 'Kc6 lets Black come forward with Ke6, blocking the pawn. Black holds the draw.' }
          ], answer: 0,
          explain: 'Ke5 puts the kings face to face with one square between them, and now Black has to move. Their king must step aside, and yours walks forward to the 6th row in front of the pawn.' },
        { type: 'quiz', fen: '8/8/4k3/8/8/4K3/4P3/8 b - - 0 1', title: 'Now defend with it',
          text: 'You are Black and it is your move. Only one move holds the draw. Which?',
          options: [
            { text: 'Ke5: face their king', move: 'e6e5', sf: 'draw', why: '' },
            { text: 'Kf5: step to the side', move: 'e6f5', sf: 'lose', why: 'After Kf5, White plays Kd4 and walks forward. White’s king gets in front of the pawn and wins.' },
            { text: 'Ke7: back off', move: 'e6e7', sf: 'lose', why: 'Backing off gives White’s king room: Ke4, then Ke5 or Kd5, and White wins.' }
          ], answer: 0,
          explain: 'Ke5 takes the opposition: White’s king can’t move forward. Keep facing their king, and when the pawn comes up, stay in front of it.' },
        { type: 'play-vs-engine', fen: '4k3/8/4K3/4P3/8/8/8/8 w - - 0 1', side: 'w', opp: { depth: 12 },
          goal: { promote: true, cap: 14, star3: 7, star2: 10 }, title: 'Make a queen',
          text: 'Now play it out. Escort the pawn to the 8th row and promote it safely, without stalemate.',
          hints: ['Step to the side with your king first (Kd6 or Kf6).', 'Push the pawn when it can’t be stopped, and keep your king next to it.'] }
      ]
    },
    {
      id: 'end-convert', section: 'endgames', title: 'Win when you’re ahead', tag: 'Way ahead: finish the job',
      intro: 'Being way ahead is not the same as winning. Many games are thrown away by hanging pieces or stalemating when far ahead. The plan: keep everything safe, trade pieces, and hunt the king.',
      remember: 'When you are ahead: blunder-check every move, trade pieces (not pawns), and use your extra force to attack the king. Avoid stalemate.',
      steps: [
        { type: 'info', fen: 'r1b2rk1/pp3ppp/2n5/8/8/2N5/PPP2PPP/R2QK2R w KQ - 0 1', lead: 7, title: 'You are 7 points ahead',
          text: 'White has a queen where Black has only a bishop (9 points against 3), and one extra pawn: that makes 7 points ahead. It is a huge advantage, but the game isn’t won yet. Castle, keep your pieces protected, and trade when you can.' },
        { type: 'play-vs-engine', fen: 'r1b2rk1/pp3ppp/2n5/8/8/2N5/PPP2PPP/R2QK2R w KQ - 0 1', side: 'w', opp: { depth: 6, multipv: 3, T: 60 },
          goal: { mate: true, cap: 60, star3: 40, star2: 50, minLead: 3 }, title: 'Convert the win',
          text: 'Play it out against a club-level opponent and checkmate. Don’t let your lead drop below 3 points (a knight’s worth). Aim to mate within 40 moves.',
          hints: ['Castle first and connect your rooks.', 'Before every move: what can they take after it?', 'Trade pieces when you can; then bring the queen and rooks up against the king.'],
          playFrom: { botRating: 800, title: 'Convert a won position', goal: 'Win with the extra material' } }
      ]
    }
  ];

  // Fallback positions from the Lichess puzzle database (CC0), picked and checked by src/tools/learn-pick.js.
  // Used when PU.puzzles is not available. Puzzles: [fen, uci moves]; moves[0] is the opponent's set-up move.
  // BANK:start
  const BANK = {"puzzles": {"fork":[["2b1r1k1/1pq2pbp/p5p1/B1pP4/2P5/P2B3P/4rPP1/2Q1R1K1 w - - 0 26",
    "a5c7 e2e1 c1e1 e8e1"],
    ["r2q1rk1/4bppp/p2p4/1ppPpP2/4Pn2/1P1Q4/PB1P2PP/R3NRK1 w - - 1 18",
    "d3g3 f4e2 g1h1 e2g3"],
    ["5bkr/pp4p1/4p2p/3pP2P/2rP2n1/2NQ4/PP3q2/R1BK1R2 w - - 7 21",
    "f1f2 g4f2 d1e2 f2d3"],
    ["r6r/4b1pk/7p/1ppnN3/8/P2PP1P1/1B4KP/R4R2 w - - 2 23",
    "e3e4 d5e3 g2h3 e3f1"],
    ["1r3rk1/1p1b1pp1/p2pnq1p/2pNp3/2P1P3/3P2P1/PP2QP1P/R2R2KB b - - 10 23",
    "f6g6 d5e7 g8h8 e7g6"],
    ["7r/2rpkpp1/p2Np3/1p2n2p/3n4/2NB2P1/PP1K3P/4R2R w - - 0 30",
    "e1e5 d4f3 d2e3 f3e5"],
    ["1n1q1r1k/r4Pp1/b6p/p1ppNB2/8/3Q4/PP3PPP/R4RK1 b - - 2 25",
    "a6d3 e5g6 h8h7 g6f8"]],
    "pin":[["4r3/Q1R1nk1p/B2p1pp1/3P2q1/PP2P3/5P1b/6P1/2R3K1 w - - 0 36",
    "c7e7 e8e7 a7e7 f7e7"],
    ["1rq3k1/4br2/2p1p1pp/2NnPp2/3P1P2/4B1PP/1R1Q3K/1R6 b - - 0 30",
    "e7c5 b2b8 c8b8 b1b8"],
    ["r2qkb1r/1bpp1ppp/pp6/8/3QP3/2N5/PPP2PPP/R1B2RK1 w kq - 2 10",
    "f2f4 f8c5 d4c5 b6c5"],
    ["r1b1k2r/2qp1p2/p3p1pp/np1P4/8/P4N2/1PPQBB2/2KR2R1 w kq - 2 21",
    "d5e6 a5b3 c1b1 b3d2"],
    ["r3k2r/1pq2p1p/p2bppn1/3p4/3P4/2N2N2/PPPQ1PPP/2KR3R w kq - 0 14",
    "h2h4 d6f4 c1b1 f4d2"],
    ["r1b1k2r/pppp1ppp/2q2n2/8/1b6/2N5/PPPBBP1P/R2QKR2 b Qkq - 7 11",
    "d7d5 e2b5 e8g8 b5c6"],
    ["r4b1r/p2q1kp1/2p2pp1/1p6/2b5/1P1NB3/P1P1Q1PP/R4RK1 b - - 0 18",
    "c4d5 d3e5 f7g8 e5d7"]],
    "skewer":[["r7/p4pPk/np1N2pp/2p5/P1b3r1/4B3/5P2/1R1Q1K2 w - - 2 33",
    "f1e1 g4g1 e1d2 g1d1"],
    ["r5k1/ppp3p1/n2p1p2/3P1bP1/7R/8/PPP2rP1/2K1N2R b - - 1 20",
    "f6g5 h4h8 g8f7 h8a8"],
    ["rn2k2r/ppR2ppp/2b2p2/3P4/8/5N2/PP2PPPP/4KB1R b Kkq - 0 14",
    "c6d5 c7c8 e8e7 c8h8"],
    ["4k1r1/5p1p/3p2p1/r2P4/b3P3/8/Pb1K1PPP/1R3B1R b - - 3 21",
    "b2a3 b1b8 e8e7 b8g8"],
    ["r3qk2/pp1n2r1/2p2p2/P1P2P2/2BpPb2/5K2/1PQ2P2/R6R b - - 5 31",
    "f4g5 h1h8 f8e7 h8e8"],
    ["2kr1bn1/pp3pp1/4p3/2P5/2p5/8/PP3PP1/RNB2KN1 w - - 0 18",
    "c1e3 d8d1 f1e2 d1g1"],
    ["4n3/1R4p1/n6p/5b2/1bN1k3/4P3/1P2K1PP/2R5 w - - 2 27",
    "c1d1 f5g4 e2f2 g4d1"]],
    "discoveredAttack":[["1nr3k1/r5p1/p2p1q1p/1p1P1R2/3P4/2P1P3/PPQ3PP/R5K1 b - - 0 20",
    "f6g6 f5f8 c8f8 c2g6"],
    ["r1b1k2r/ppp2ppp/3p1n2/8/3q4/3B4/PPP2PPP/R1BQ1RK1 b kq - 0 11",
    "e8g8 d3h7 f6h7 d1d4"],
    ["r4rk1/pp1nnppp/2p2q2/8/2PP4/3B1PB1/P1P4P/R2Q1R1K b - - 4 15",
    "f6d4 d3h7 g8h7 d1d4"],
    ["2k1r3/1bp2p2/p1np4/1p3r1p/3P4/2P2B2/PP1K2N1/R4R2 b - - 6 29",
    "c6a5 f3b7 c8b7 f1f5"],
    ["r2q2k1/pbp3pp/1p2pr2/3p4/2PPp3/1P2P3/PB3QB1/R4RK1 w - - 4 22",
    "f2h4 f6f1 a1f1 d8h4"],
    ["5rk1/1q2b1p1/p1r1P2p/1p2p3/1P3p2/PQ6/3N1PPP/2R2RK1 w - - 0 25",
    "d2e4 c6c1 f1c1 b7e4"],
    ["2kr3r/p4p2/2n1p2q/2PpP3/P2Pb3/5NPp/2p1BQ1P/R4R1K b - - 0 28",
    "h6d2 e2a6 c8c7 f2d2"]],
    "capturingDefender":[["r4rk1/2p3pp/p1p1bp2/1p1q4/3P1Q2/2P2N2/PP3PPP/R3R1K1 b - - 0 19",
    "d5d6 f4d6 c7d6 e1e6"],
    ["r3r1k1/pp3ppp/6q1/3Pn3/4N3/5R1P/PP2B1P1/R2Q1K2 w - - 7 21",
    "e4g3 e5f3 e2f3 g6g3"],
    ["r4rk1/p2qbppp/5n2/2pP4/8/2N1QP1P/PP3P1K/R1B2R2 b - - 0 17",
    "f6d5 c3d5 d7d5 e3e7"],
    ["4nrk1/pp3pp1/3p1q2/3Pp3/6b1/4Q1R1/PPP3P1/6KR b - - 2 24",
    "f6f4 e3f4 e5f4 g3g4"],
    ["r3k1nr/1pp2ppp/p1p3q1/4p1B1/4P1b1/P1PP1N2/2P2PPP/R2QK2R w KQkq - 3 10",
    "h2h3 g4f3 d1f3 g6g5"],
    ["6k1/pp2qppp/4p3/4P3/b2PpN2/6P1/nP1Q1P1P/2rB1RK1 b - - 5 20",
    "e7b4 d2b4 a2b4 d1a4"],
    ["r3k2r/p2qnpbp/1pn1p1p1/2ppP1B1/Q2P4/2P2N2/PP3PPP/RN2R1K1 b kq - 3 11",
    "e8g8 g5e7 d7e7 a4c6"]],
    "mateIn2":[["rn3rk1/4bpp1/1p5p/1P1pN3/3P4/4P3/3Q1PPP/q4RK1 w - - 0 20",
    "f1a1 a8a1 d2c1 a1c1"],
    ["5rk1/pp1n1r2/2p2q1p/2Pp2p1/1P1PpN2/P5P1/3QR1PP/4R1K1 w - - 0 30",
    "f4h5 f6f1 e1f1 f7f1"],
    ["2r3k1/1q5p/p3p1pQ/8/4b1P1/5r2/PP6/K2RR3 b - - 3 27",
    "c8c2 d1d8 f3f8 d8f8"],
    ["1k1r3r/pp1q1p2/nbp2p1p/1N1Pp3/PPQ1P3/8/4NPPP/R2R2K1 w - - 0 18",
    "d5c6 d7d1 a1d1 d8d1"],
    ["1r3rk1/ppb2ppp/1npqp1b1/2NB2N1/3P4/8/PPP1QPPP/R1B1R1K1 w - - 1 16",
    "d5b3 d6h2 g1f1 h2h1"],
    ["4r1k1/3r1ppp/5nb1/1p6/p2Q4/P1N1Rp1P/1PP3P1/2N1R2K b - - 0 26",
    "d7d4 e3e8 f6e8 e1e8"],
    ["r1b1k2r/ppq1bp2/4p3/2p5/2PnN1p1/3P1N2/PP2BPP1/R1BQR1K1 w kq - 0 15",
    "f3d4 c7h2 g1f1 h2h1"]],
    "backRankMate":[["r1br2k1/p4p1p/2p1p1p1/8/2P5/BPR1P3/P4PPP/1R1q2K1 w - - 0 19",
    "b1d1 d8d1"],
    ["2r1Q2k/1p4pp/p2P3q/2p5/P5b1/2N5/1P5P/3RR2K b - - 2 26",
    "c8e8 e1e8"],
    ["3r2k1/5ppp/2p1p3/3R4/1n6/4PP2/2Q3PP/2B3K1 b - - 0 24",
    "b4c2 d5d8"],
    ["r1br2k1/pp3ppp/4p3/3n4/8/PNQ1BP2/2P3PP/2KR3R b - - 0 16",
    "d5c3 d1d8"],
    ["4r1k1/2p2pp1/p1p5/P2p2p1/2P5/1B6/1P3PPP/1R2r1K1 w - - 1 25",
    "b1e1 e8e1"],
    ["1r4k1/1P3ppp/4p3/p7/P7/8/2R2PPP/5K2 b - - 0 32",
    "b8b7 c2c8"],
    ["2nk3r/6p1/7p/1pP1PQ2/1P1N4/2P1B3/5PPP/r5K1 w - - 3 34",
    "e3c1 a1c1"]]},
    "hanging":["3r3k/p3p1bp/3q2p1/2p5/4QB2/2N5/PPP2PPP/3R2K1 b - - 3 21",
    "r4rk1/p1qbbp1p/2p3p1/2ppp2Q/5P2/1P2P2R/PBPP2PP/RN4K1 w - - 0 14",
    "2kr1b1r/pb3pp1/1p1Pp2p/4N3/1PP3q1/8/P3B1PP/R1BQ1RK1 b - - 0 16",
    "7r/2rpkpp1/p2Np3/1p2R2p/3n4/2NB2P1/PP1K3P/7R b - - 0 30",
    "1Q6/p3rk2/1p4R1/5p1P/3Pq3/5N2/P1r1p3/3N3K w - - 2 40",
    "1k3r2/Nbp3p1/p4n1p/2b5/P7/1B6/1PPP1P1P/RNBK1R2 b - - 2 17",
    "r3kb1r/ppp1pppp/n1q5/5b2/2PN4/8/PP1P1PPP/R1BQKB1R b KQkq - 4 8",
    "2kr1bnr/p3pppp/2p5/5q2/5B2/5N2/PP2BPPP/R2R2K1 w - - 0 15",
    "2r2rnk/pp4p1/5q1p/3Nn3/1P2p2P/P3P1Q1/2PB1PR1/2KR4 b - - 0 22",
    "2r2rk1/p1q1bp2/1p2p1pp/3p3n/2NP4/1PPQ1P2/P4P1P/RB4RK w - - 0 19",
    "2r5/1bq1k1p1/2r1pp2/pBb5/7Q/P4N1P/2R2PP1/2R3K1 b - - 1 31",
    "r3r1k1/1p4p1/p1bQp2p/3p4/1P3P2/P1qB1R2/6PP/R5K1 w - - 0 24",
    "5rk1/6pp/2p1pp2/3p4/3Pn1q1/1PP2NR1/P4P2/2Q1R1K1 b - - 5 30",
    "r2q2k1/pp4pp/7r/4B1N1/3PbP2/8/PPPQ4/R3R1K1 b - - 0 24",
    "3Q1rk1/1p3pp1/p1p4p/5Q2/3R4/4r3/PqP3PP/2R3K1 b - - 0 22",
    "2r5/pp3kpp/1b2b1q1/8/3r1PP1/2Qp3P/PPPN3K/4RR2 w - - 4 30"],
    "threat":[["4r1k1/1p3ppp/b1p2n2/2P5/1P1q4/P3N1P1/Q4PBP/4R1K1 w - - 0 26",
    "b4b5",["a6b5",
    "d4c3"]],
    ["r5k1/p2b4/1ppb1rBp/3p2pP/3P4/2P1RP2/P1PB2K1/4R3 b - - 9 25",
    "d6f4",["e3e7",
    "e3e2"]],
    ["rnb1kbr1/ppp3pp/8/3p2q1/4p1N1/7P/PPPP1PP1/RNBQK2R b KQq - 0 7",
    "h7h5",["d2d4",
    "d2d3"]],
    ["2r1q1k1/1p3ppp/8/p2Rr1b1/2P5/1PN2BPb/P6P/R2Q3K w - - 5 31",
    "f3g2",["h3g2",
    "h3f5"]],
    ["r4rk1/pb2bp1p/1pq1p1p1/2p5/P2P4/3BPNP1/1PQ2PP1/2R2RK1 w - - 0 18",
    "d4d5",["e6d5"]],
    ["2r2r1k/4q1pp/3p1p2/p2BnRPP/1p3Q2/1P6/P1P2R1K/8 b - - 0 33",
    "c8c5",["f2d2",
    "d5e4",
    "f4e4",
    "d5c4"]],
    ["rn1qk2r/pp3p1p/2pb1np1/4p3/2B1P1b1/2N2N2/PPPP2PP/R1BQ1RK1 w kq - 4 9",
    "h2h3",["g4f3",
    "d6c5",
    "g4e6"]],
    ["r3r3/p1pp2kp/1pn3p1/5p2/2BP1P2/2P1qN2/P4Q2/R4K1R w - - 2 20",
    "c4f7",["g7f7",
    "e3f2",
    "e3d3"]],
    ["r1b1r1k1/p2p1ppp/1p1B4/8/4N1n1/5PP1/PP5P/3RR1K1 b - - 0 23",
    "f7f5",["e4c3",
    "f3g4",
    "e4c5",
    "e4d2"]],
    ["r2qkbnr/p5pp/4p1n1/1p1pPp1Q/2pP4/2P2N1P/PP1B1PP1/R3KB1R w KQkq - 0 13",
    "d2g5",["f8e7",
    "d8d7",
    "g8e7",
    "d8c7"]],
    ["1r3rk1/1p3ppp/2p2q2/p2pnP2/P7/1B5P/1PP2PP1/R2QR1K1 w - - 0 18",
    "f2f4",["e5d7"]],
    ["3k1r2/p1p3bb/Q2p2p1/6P1/3P1r1P/1P4q1/PBPN4/2K2R1R w - - 5 31",
    "a6d3",["f4f1",
    "g3d3"]]],
    "blunder":[["r5k1/4r1pp/pp3B2/2pn4/4N1b1/2P5/PPP2PPP/R3R1K1 b - - 0 20",
    "d5f6",false,
    "e4f6"],
    ["r1b2rk1/ppq2ppp/2nbp3/3p3n/3P4/2PB1NB1/PP1NQPPP/R3K2R w KQ - 5 11",
    "d3h7",false,
    "g8h7"],
    ["r2q2k1/pp4pp/5r2/3p4/P1pPb3/2P5/2PQB1PP/R4RK1 w - - 0 18",
    "d2g5",false,
    "f6f1"],
    ["r2q1rk1/1b1nbppp/4p3/3p4/p1P5/1P1B4/PB1NQPPP/R1R3K1 w - - 0 15",
    "d3h7",false,
    "g8h7"],
    ["r2qr1k1/ppp2ppp/2n5/8/3pNPPb/3P1Q1P/PPP5/R1BK3R b - - 4 16",
    "d8d5",false,
    "e4f6"],
    ["2r3k1/5r2/p5p1/1p1bP1P1/2n1pP2/P2p4/7R/1BBK3R b - - 3 42",
    "g8f8",false,
    "h2h8"],
    ["2q2bk1/r4r1p/4n1p1/pB1QPp2/1p1P1P2/1P6/P4BKR/7R w - - 1 37",
    "b5c4",false,
    "e6f4"],
    ["r2q1r2/4p1kp/p2p2p1/3bn3/1p1N1PP1/8/PPPQB3/R3K2R b KQ - 0 18",
    "d5h1",false,
    "d4e6"],
    ["2k1r2r/ppp4p/1b3N1p/4pn2/8/2PB3P/PP3P2/R4K1R b - - 1 19",
    "e8f8",false,
    "d3f5"],
    ["rn3rk1/pp3ppp/8/8/2n1NP2/1Q2PKP1/P2q3P/R3R3 w - - 0 20",
    "a1d1",true],
    ["r1b1k2r/pp2qpp1/7p/8/1nB5/5N2/PP2QPPP/R3K2R w KQkq - 2 14",
    "c4b5",true],
    ["1rb1r1k1/p1pp1p1p/1p4pB/2b1q3/2B1Q3/8/PPP2PPP/R4RK1 w - - 0 15",
    "e4f3",true],
    ["r3k2r/ppp1qppp/3pbn2/2b1p1B1/1P2P3/P1NP1B2/2P2PPP/1R1QK2R b Kkq - 0 10",
    "c5d4",true],
    ["r3kb1r/pp1bnppp/2n5/1B1p4/3N4/8/PPP2PPP/RNB1K2R w KQkq - 1 10",
    "d4b3",true],
    ["r1bq1rk1/1np2pp1/pb1p3p/1p2p3/3PP1n1/2P2N2/PPB1QPPP/RNBR3K w - - 1 14",
    "h2h3",true],
    ["r1bqkr2/1pp2p1Q/6n1/pP2B3/P1BbP3/8/2P2PPP/RN2K2R w KQq - 1 14",
    "e5g7",true],
    ["r2qkb1r/1bpp1ppp/pp6/8/3QP3/2N5/PPP2PPP/R1B2RK1 w kq - 2 10",
    "d4e5",true],
    ["3r2k1/2q1b1pp/p1P1p3/1p3p2/3P1P2/5B2/PP4PP/R1BR2K1 b - - 3 21",
    "g7g5",true]]};
  // BANK:end

  // ================= PURE LOGIC (page and Node) =================
  function makeLogic(Chess) {
    const FILES = 'abcdefgh';
    const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
    const other = (c) => (c === 'w' ? 'b' : 'w');
    const load = (fen) => { const g = new Chess(); return g.load(fen) ? g : null; };
    const withTurn = (fen, c) => { const p = fen.split(' '); p[1] = c; p[3] = '-'; return p.join(' '); };
    const toMove = (u) => (u.length > 4 ? { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] } : { from: u.slice(0, 2), to: u.slice(2, 4) });
    const uciOf = (m) => m.from + m.to + (m.promotion || '');
    const SQS = [];
    for (let r = 1; r <= 8; r++) for (let f = 0; f < 8; f++) SQS.push(FILES[f] + r);

    // pieces of `colors` that can be taken for free: attacked and not defended, or attacked by a cheaper piece.
    // Uses the side-to-move swap from research section 5: the attacker's captures are its legal moves with the
    // turn handed to it; "defended" means a legal recapture exists after the cheapest capture. When the side to
    // move is in check the swap would be illegal, so only the side to move's (legal) captures are counted then.
    function hangingInfo(fen, colors) {
      const g = load(fen);
      if (!g) return [];
      const inCheck = g.in_check(), turn = g.turn();
      const out = [];
      ['w', 'b'].forEach((atk) => {
        const vic = other(atk);
        if (colors.indexOf(vic) < 0) return;
        if (inCheck && atk !== turn) return; // the swap would leave a king in check: only the side to move can capture now
        const ga = load(withTurn(fen, atk));
        if (!ga) return;
        const by = {};
        ga.moves({ verbose: true }).forEach((m) => { if (m.captured && m.flags.indexOf('e') < 0) (by[m.to] = by[m.to] || []).push(m); });
        Object.keys(by).forEach((sq) => {
          const p = g.get(sq);
          if (!p || p.type === 'k' || p.color !== vic) return;
          const c = by[sq].sort((a, b) => VAL[a.piece] - VAL[b.piece])[0];
          let why = null;
          if (VAL[c.piece] < VAL[p.type]) why = 'cheaper';
          else {
            ga.move(c);
            const re = ga.moves({ verbose: true }).some((m) => m.to === sq);
            ga.undo();
            if (!re) why = 'free';
          }
          if (why) out.push({ sq, piece: p.type, color: p.color, by: c.from, byPiece: c.piece, why });
        });
      });
      return out.sort((a, b) => SQS.indexOf(a.sq) - SQS.indexOf(b.sq));
    }

    // after the opponent plays `uci` from fenBefore: which of the other side's pieces (worth 3+) are newly hanging?
    function threatsAfter(fenBefore, uci) {
      const g = load(fenBefore);
      if (!g || g.in_check()) return null;
      const vic = other(g.turn());
      const before = new Set(hangingInfo(fenBefore, [vic]).map((h) => h.sq));
      const m = g.move(toMove(uci));
      if (!m) return null;
      const fen = g.fen();
      if (g.in_check() || g.game_over()) return { fen, move: m, threats: [] };
      const threats = hangingInfo(fen, [vic]).filter((h) => !before.has(h.sq) && VAL[h.piece] >= 3);
      return { fen, move: m, threats };
    }

    function mateIn1(g) {
      const ms = g.moves({ verbose: true });
      for (const m of ms) { g.move(m); const mt = g.in_checkmate(); g.undo(); if (mt) return m; }
      return null;
    }

    // did the move `uci` (side to move in fen) save the threatened material? Fails if any piece that was hanging
    // before the move still hangs where it stood, or if a piece worth minVal or more now hangs, or if it allows mate.
    function saveCheck(fen, uci, minVal) {
      const g = load(fen);
      if (!g) return { ok: false };
      const side = g.turn();
      const before = new Set(hangingInfo(fen, [side]).map((h) => h.sq));
      const m = g.move(toMove(uci));
      if (!m) return { ok: false };
      if (g.in_checkmate()) return { ok: true, mate: true, move: m };
      const mate = mateIn1(g);
      if (mate) return { ok: false, mate, move: m };
      const still = hangingInfo(g.fen(), [side]).filter((h) => VAL[h.piece] >= minVal || (before.has(h.sq) && h.sq !== m.to));
      return { ok: !still.length, still, move: m };
    }

    // a fair "what's the threat?" drill: after the opponent's quiet move exactly one piece (worth 3+) is newly
    // hanging, nothing else of that side hangs (so the answer is unambiguous), and some move saves it
    function cleanThreat(before, uci) {
      const t = threatsAfter(before, uci);
      if (!t || t.threats.length !== 1) return null;
      const vic = t.threats[0];
      const all = hangingInfo(t.fen, [vic.color]);
      if (all.length !== 1 || all[0].sq !== vic.sq) return null;
      const minVal = VAL[vic.piece];
      if (!load(t.fen).moves({ verbose: true }).some((x) => saveCheck(t.fen, uciOf(x), minVal).ok)) return null;
      return { fen: t.fen, move: t.move, vic, minVal };
    }

    // choose n puzzles that carry every theme in `themes` from a query result (which may match any theme)
    // cheap theme filter first, then replay-check only as many as needed (a query can return hundreds)
    function pickPuzzles(list, themes, n, shuffleFn) {
      const th = (p) => (Array.isArray(p.themes) ? p.themes : String(p.themes || '').trim().split(/\s+/));
      const all = (Array.isArray(list) ? list : []).filter((p) => p && p.fen && themes.every((t) => th(p).indexOf(t) >= 0));
      const mid = all.filter((p) => th(p).indexOf('endgame') < 0);
      const pool = (mid.length >= n ? mid : all).slice();
      const seen = new Set(), out = [];
      for (const p of shuffleFn ? shuffleFn(pool) : pool) {
        if (out.length >= n) break;
        const q = normPuzzle(p);
        if (q && !seen.has(q.fen)) { seen.add(q.fen); out.push(q); }
      }
      return out;
    }

    function knightDist(from, to) {
      const idx = (s) => [FILES.indexOf(s[0]), +s[1] - 1];
      const key = (f, r) => FILES[f] + (r + 1);
      const J = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
      const prev = { [from]: null }, q = [from];
      while (q.length) {
        const s = q.shift();
        if (s === to) break;
        const [f, r] = idx(s);
        J.forEach(([a, b]) => { const nf = f + a, nr = r + b; if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) { const k = key(nf, nr); if (!(k in prev)) { prev[k] = s; q.push(k); } } });
      }
      const path = [];
      for (let s = to; s; s = prev[s]) path.unshift(s);
      return { n: path.length - 1, path };
    }
    function knightJumps(sq) {
      const f = FILES.indexOf(sq[0]), r = +sq[1] - 1, out = [];
      [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]].forEach(([a, b]) => { const nf = f + a, nr = r + b; if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8) out.push(FILES[nf] + (nr + 1)); });
      return out;
    }

    function count(g, color) {
      const c = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
      SQS.forEach((sq) => { const p = g.get(sq); if (p && p.color === color) c[p.type]++; });
      return c;
    }
    function material(g, color) { const c = count(g, color); return c.p + 3 * (c.n + c.b) + 5 * c.r + 9 * c.q; }
    function kingSq(g, color) { return SQS.find((sq) => { const p = g.get(sq); return p && p.type === 'k' && p.color === color; }); }
    function centerDist(sq) { const f = FILES.indexOf(sq[0]), r = +sq[1] - 1; return Math.max(Math.abs(f - 3.5), Math.abs(r - 3.5)); }

    // the success message for the move actually played in a play-best step: by exact UCI, then by the moved piece
    // (p, n, b, r, q, k), then the step's own onSuccess. {san}, {from} and {to} are filled in from the move.
    function successText(step, m) {
      const by = step.onSuccessBy || {};
      const t = by[uciOf(m)] || by[m.piece] || step.onSuccess || '';
      return t.replace(/\{(san|from|to)\}/g, (x, k) => (k === 'san' ? m.san : m[k]));
    }

    // 'collect' steps: your side keeps the move after every move of its own (the turn is handed back), so one piece can
    // wander the board. Returns the position after `m` with the turn handed back to `side`.
    function handBack(g, side) { return load(withTurn(g.fen(), side)); }
    // the shortest way (a list of UCI moves) to land on every star, by breadth-first search; null if there is none
    // within maxMoves. Stars are collected in any order; capturing an enemy piece on a star counts too.
    function collectPlan(fen, side, stars, maxMoves) {
      const g0 = load(fen);
      if (!g0) return null;
      const seen = new Set();
      let level = [{ fen, left: stars.slice().sort(), path: [] }];
      for (let d = 0; d <= (maxMoves || 8); d++) {
        const done = level.find((s) => !s.left.length);
        if (done) return done.path;
        const nextLevel = [];
        for (const s of level) {
          const g = load(s.fen);
          g.moves({ verbose: true }).forEach((m) => {
            if (m.promotion && m.promotion !== 'q') return;
            const h = load(s.fen);
            h.move(m);
            const left = s.left.filter((q) => q !== m.to);
            const f = withTurn(h.fen(), side);
            const key = f.split(' ')[0] + '|' + left.join(',');
            if (seen.has(key)) return;
            seen.add(key);
            nextLevel.push({ fen: f, left, path: s.path.concat(uciOf(m)) });
          });
        }
        level = nextLevel;
      }
      const done = level.find((s) => !s.left.length);
      return done ? done.path : null;
    }

    // a move without the engine: grab free material, avoid mate-in-1, love stalemate when defending, centralise
    function heuristicMove(g) {
      const ms = g.moves({ verbose: true });
      let best = null, bs = -Infinity;
      ms.forEach((m) => {
        let s = Math.random();
        if (m.captured) s += VAL[m.captured] * 50;
        g.move(m);
        if (g.in_checkmate()) s += 1e6;
        else if (g.in_draw()) s += material(g, m.color) < material(g, other(m.color)) ? 300 : -300;
        else if (mateIn1(g)) s -= 5000;
        else {
          if (!g.in_check() && hangingInfo(g.fen(), [m.color]).some((h) => h.sq === m.to)) s -= VAL[m.piece] * 40;
          const k = kingSq(g, m.color);
          if (m.piece === 'k' && k) s -= centerDist(k) * 6;
        }
        g.undo();
        if (s > bs) { bs = s; best = m; }
      });
      return best;
    }

    // ---------- the judge: one verdict per step type ----------
    // returns { result: 'success' | 'continue' | 'miss' (undo and try again) | 'fail' (step over, retry), reason, ... }
    function drawReason(g) { return g.in_threefold_repetition() ? 'repetition' : g.insufficient_material() ? 'insufficient' : 'draw'; }
    function checkStep(step, st) {
      const g = st.g;
      switch (step.type) {
        case 'mate-in':
          if (g.in_checkmate()) return { result: 'success', reason: 'mate' };
          if (g.in_stalemate()) return { result: 'fail', reason: 'stalemate' };
          if (g.in_draw()) return { result: 'fail', reason: drawReason(g) };
          if (st.userMoves >= step.n) return { result: step.n === 1 ? 'miss' : 'fail', reason: 'notmate' };
          return { result: 'continue' };
        case 'play-vs-engine': {
          const goal = step.goal || {}, me = st.side, op = other(me);
          if (g.in_checkmate()) return g.turn() === op ? { result: 'success', reason: 'mate' } : { result: 'fail', reason: 'mated' };
          if (g.in_stalemate()) return { result: 'fail', reason: 'stalemate' };
          if (goal.catchPawn) {
            const c = count(g, op);
            if (!c.p && !c.q && !c.r) return { result: 'success', reason: 'caught' };
            if (st.after === 'user' && (c.q || c.r)) return { result: 'fail', reason: 'promoted' };
          }
          if (goal.promote) {
            const c = count(g, me);
            if (st.after === 'user' && st.move && (st.move.promotion === 'q' || st.move.promotion === 'r') && !hangingInfo(g.fen(), [me]).some((h) => h.sq === st.move.to)) return { result: 'success', reason: 'promoted' };
            if (!c.p && !c.q && !c.r) return { result: 'fail', reason: 'lostpawn' };
          }
          if (g.in_draw()) return { result: 'fail', reason: drawReason(g) };
          if (goal.minLead != null && st.after === 'user' && material(g, me) - material(g, op) < goal.minLead) return { result: 'fail', reason: 'lead' };
          if (st.after === 'user' && goal.cap && st.userMoves >= goal.cap) return { result: 'fail', reason: 'cap' };
          return { result: 'continue' };
        }
        case 'play-best': {
          const u = st.uci;
          if (step.accept && step.accept.length) return step.accept.indexOf(u) >= 0 ? { result: 'success' } : { result: 'miss', reason: 'notbest' };
          if (step.acceptIf === 'noMateIn1') { const mt = mateIn1(g); return mt ? { result: 'miss', reason: 'mate', reply: mt } : { result: 'success' }; }
          const exp = step.moves[st.idx];
          if (u === exp || g.in_checkmate()) return { result: g.in_checkmate() || st.idx + 1 >= step.moves.length ? 'success' : 'continue' };
          return { result: 'miss', reason: 'notbest' };
        }
        case 'find-squares': {
          const want = new Set(step.answer), got = new Set(st.marks);
          const found = step.answer.filter((s) => got.has(s)), extra = st.marks.filter((s) => !want.has(s));
          return found.length === want.size && !extra.length ? { result: 'success' } : { result: 'miss', found, extra, missed: step.answer.filter((s) => !got.has(s)) };
        }
        case 'quiz':
          return st.answer === step.answer ? { result: 'success' } : { result: 'miss' };
        case 'collect':
          if (!st.left.length) return { result: 'success' };
          if (step.n && st.userMoves >= step.n) return { result: 'fail', reason: 'short' };
          return { result: 'continue' };
        case 'route':
          if (st.at === step.to) return st.userMoves <= step.n ? { result: 'success' } : { result: 'fail', reason: 'slow' };
          return st.userMoves >= step.n ? { result: 'fail', reason: 'short' } : { result: 'continue' };
        case 'line': {
          const exp = step.moves[st.ply][0].replace(/[+#]/g, '');
          if (st.san.replace(/[+#]/g, '') !== exp) return { result: 'miss' };
          return { result: st.ply + 1 >= step.moves.length ? 'success' : 'continue' };
        }
        default:
          return { result: 'success' };
      }
    }

    // stars from the lesson's mistakes: 3 = clean, 2 = a few slips, 1 = finished
    function starsFor(pen, graded) {
      if (pen <= 0) return 3;
      return pen <= Math.max(1, Math.round(graded * 0.4)) ? 2 : 1;
    }

    // replay a puzzle's moves to check it is usable; returns the normalised puzzle or null
    function normPuzzle(p) {
      if (!p || !p.fen) return null;
      const moves = Array.isArray(p.moves) ? p.moves.slice() : String(p.moves || '').trim().split(/\s+/);
      const themes = Array.isArray(p.themes) ? p.themes.slice() : String(p.themes || '').trim().split(/\s+/);
      if (moves.length < 2) return null;
      const g = load(p.fen);
      if (!g) return null;
      for (const u of moves) if (!g.move(toMove(u))) return null;
      return { id: p.id || p.fen, fen: p.fen, moves, rating: p.rating || 0, themes };
    }

    return { VAL, FILES, SQS, other, load, withTurn, toMove, uciOf, hangingInfo, threatsAfter, cleanThreat, pickPuzzles, mateIn1, saveCheck, knightDist, knightJumps, count, material, kingSq, successText, handBack, collectPlan, heuristicMove, checkStep, starsFor, normPuzzle };
  }

  if (typeof module !== 'undefined' && module.exports && typeof document === 'undefined') {
    module.exports = { SECTIONS, LESSONS, BANK, makeLogic };
    return;
  }
  if (typeof window === 'undefined' || typeof Chess === 'undefined' || !window.PU || !window.PU.Board || !document.getElementById('view-learn')) return;

  // ================= PAGE =================
  const PU = window.PU;
  const LG = makeLogic(Chess);
  const { VAL, other, load, toMove, uciOf } = LG;
  const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  const SIDE = { w: 'White', b: 'Black' };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const mv = (n) => n + (n === 1 ? ' move' : ' moves');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const sfx = (k) => { try { PU.sfx[k](); } catch (e) {} };
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const ARROW = { best: 'rgb(129, 182, 76)', next: 'rgb(72, 193, 249)', bad: 'rgb(235, 97, 80)' };
  const SVG = (d, extra) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (extra || '') + '>' + d + '</svg>';
  const ICO = {
    ok: SVG('<path d="m5 12.5 4.5 4.5L19 7.5"/>', ' stroke-width="3"'),
    bad: SVG('<path d="M6 6l12 12M18 6 6 18"/>', ' stroke-width="3"'),
    bulb: SVG('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>'),
    book: SVG('<path d="M4 6.5C6.5 5.3 9 5.3 12 7c3-1.7 5.5-1.7 8-.5V18c-2.5-1.2-5-1.2-8 .5-3-1.7-5.5-1.7-8-.5z"/><path d="M12 7v11"/>'),
    move: SVG('<path d="M5 12h14M13 6l6 6-6 6"/>'),
    back: SVG('<path d="m15 5-7 7 7 7"/>'),
    retry: SVG('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>')
  };

  // ---------- saved state: localStorage 'pawnup.learn' ----------
  const KEY = 'pawnup.learn';
  let ST = { v: 1, lessons: {}, coords: {} };
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (isObj(s)) {
      if (isObj(s.lessons)) Object.keys(s.lessons).forEach((k) => { const r = s.lessons[k]; if (isObj(r)) ST.lessons[k] = { done: !!r.done, stars: Math.max(0, Math.min(3, r.stars | 0)), last: r.last | 0, runs: r.runs | 0, at: +r.at || 0 }; });
      if (isObj(s.coords)) ['w', 'b'].forEach((c) => { if (Number.isFinite(s.coords[c])) ST.coords[c] = s.coords[c]; });
    }
  } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(ST)); } catch (e) {} };
  // a brand-new profile: nothing saved by Learn and no puzzle ever attempted (pawnup.v2 counts them in `played`;
  // a puzzle that was only shown is not an attempt). Checked each time the Learn home is drawn.
  function isNewProfile() {
    try {
      if (localStorage.getItem(KEY) !== null) return false;
      const v2 = JSON.parse(localStorage.getItem('pawnup.v2') || 'null');
      if (isObj(v2) && ((v2.played | 0) > 0 || (v2.solved || []).length || (v2.missed || []).length || (v2.history || []).length)) return false;
    } catch (e) { return false; }
    return !Object.keys(ST.lessons).length;
  }
  const zen = () => !!(PU.progress && PU.progress.mode === 'zen');
  const starHTML = (n) => '<span class="lrn-stars" aria-label="' + n + ' of 3 stars">' + [0, 1, 2].map((i) => '<i class="' + (i < n ? 'on' : '') + '">★</i>').join('') + '</span>';

  // ---------- DOM ----------
  const view = $('view-learn');
  const board = new PU.Board($('lrnBoard'), {
    movable: () => (S.step && S.waiting && !S.stepDone ? S.side : null),
    onMove: (from, to, promo, dragged) => { const T = S.step && TYPES[S.step.type]; if (T && T.move) T.move(from, to, promo, dragged); },
    // square-picking steps keep their own cursor below; every other step uses the board's keyboard play
    keyOff: () => !!pickStep(),
    // typed moves only where the step takes a move (the field keeps its space so the buttons never shift)
    typable: () => { const T = S.step && TYPES[S.step.type]; return !!(T && T.move && !T.square); }
  });
  const marksEl = document.createElement('div');
  marksEl.className = 'lrn-marks';
  $('lrnBoard').appendChild(marksEl);
  $('lrnBoard').addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    const T = S.step && TYPES[S.step.type];
    if (!T || !T.square || S.stepDone) return;
    const sq = board.sqAt(e.clientX, e.clientY);
    if (sq) T.square(sq);
  });
  // keyboard for square-picking steps: Tab to the board, arrows move a cursor, Space or Enter marks the square
  const boardEl = $('lrnBoard');
  boardEl.tabIndex = 0;
  const pickStep = () => { const T = S.step && TYPES[S.step.type]; return T && T.square && !S.stepDone ? T : null; };
  boardEl.addEventListener('keydown', (e) => {
    const T = pickStep();
    if (!T) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (d) {
      e.preventDefault();
      // the first arrow press just shows the cursor (on e4); mouse focus never shows it
      if (!S.kcur) S.kcur = 'e4';
      else {
        const [c, r] = board.cr(S.kcur);
        const nc = Math.max(0, Math.min(7, c + d[0])), nr = Math.max(0, Math.min(7, r + d[1]));
        S.kcur = LG.SQS.find((s) => { const x = board.cr(s); return x[0] === nc && x[1] === nr; }) || S.kcur;
      }
      boardEl.setAttribute('aria-label', 'Lesson board, square ' + S.kcur);
      renderMarks();
    } else if ((e.key === ' ' || e.key === 'Enter') && S.kcur) {
      e.preventDefault(); e.stopPropagation();
      T.square(S.kcur);
    }
  });
  boardEl.addEventListener('blur', () => { if (S.kcur) { S.kcur = null; renderMarks(); } });

  // ---------- lesson state ----------
  const S = {
    L: null, steps: [], i: 0, step: null, token: 0, pens: [], graded: 0, stepPen: 0, hintN: 0, stepDone: false,
    g: null, last: null, side: 'w', waiting: false, marks: {}, zone: [], big: '', userMoves: 0, idx: 0, ply: 0,
    timer: null, extra: {}, kcur: null
  };
  board.mountInput();   // "Type a move" under the board (needs S, so it comes after it)
  const engineOK = () => !!(PU.Engine && PU.Engine.analyse);
  const stopEngine = () => { try { if (PU.Engine && PU.Engine.cancel) PU.Engine.cancel('learn'); } catch (e) {} };
  function stopTimer() { if (S.timer) { clearInterval(S.timer); S.timer = null; } }

  // a game stand-in for boards without kings (square names, knight routes): only what PU.Board reads
  function fakeGame(pieces, knightFor) {
    return {
      get: (sq) => (pieces[sq] ? { color: pieces[sq][0], type: pieces[sq][1] } : null),
      fen: () => 'fake:' + JSON.stringify(pieces),
      in_check: () => false,
      turn: () => 'w',
      moves: (o) => {
        if (!knightFor || !o || !o.square || !pieces[o.square]) return [];
        return LG.knightJumps(o.square).map((to) => ({ from: o.square, to, color: 'w', piece: 'n', flags: 'n', san: 'N' + to }));
      }
    };
  }

  // ---------- overlays ----------
  function renderMarks() {
    let html = '';
    const put = (sq, cls) => { const [c, r] = board.cr(sq); html += '<i class="lrn-m ' + cls + '" style="left:' + c * 12.5 + '%;top:' + r * 12.5 + '%"></i>'; };
    S.zone.forEach((sq) => put(sq, 'zone'));
    Object.keys(S.marks).forEach((sq) => put(sq, S.marks[sq]));
    if (S.kcur && pickStep()) put(S.kcur, 'kcur');
    if (S.big) html += '<div class="lrn-big">' + esc(S.big) + '</div>';
    marksEl.innerHTML = html;
  }
  function showBoard(g, last) {
    S.g = g; S.last = last || null;
    board.set(g, S.last);
    renderMarks();
  }

  // ---------- panel ----------
  function setNote(kind, title, html, icon) {
    $('lrnNote').className = 'card feedback' + (kind ? ' ' + kind : '');
    $('lrnIco').innerHTML = icon || (kind === 'good' ? ICO.ok : kind === 'bad' ? ICO.bad : kind === 'hint' ? ICO.bulb : ICO.book);
    $('lrnNoteTitle').textContent = title;
    $('lrnNoteBody').innerHTML = html || '';
  }
  const P = (t) => '<p class="why">' + t + '</p>';
  function stepNote(extraHTML, kind, title) {
    const st = S.step;
    setNote(kind || '', title || st.title || 'Your move', P(esc(st.text || '')) + (extraHTML || ''), kind === 'good' ? ICO.ok : kind === 'bad' ? ICO.bad : kind === 'hint' ? ICO.bulb : null);
  }
  function meter(t) { const el = $('lrnMeter'); if (el.textContent !== (t || '')) el.textContent = t || ''; }
  function buttons(o) {
    $('lrnHint').hidden = !o.hint;
    $('lrnRetry').hidden = !o.retry;
    $('lrnCheck').hidden = !o.check;
    $('lrnNext').hidden = !o.next;
    if (o.next) $('lrnNext').textContent = o.next === true ? (S.i + 1 < S.steps.length ? 'Next step' : 'Finish lesson') : o.next;
  }
  function renderHead() {
    const L = S.L, sec = SECTIONS.find((s) => s.id === L.section);
    const n = S.steps.length;
    $('lrnHead').innerHTML = '<button class="lrn-back" type="button" data-lact="home">' + ICO.back + 'All lessons</button>' +
      '<div class="pills"><span class="pill">' + esc(sec ? sec.title : '') + '</span>' + (n ? '<span class="pill">Step ' + (S.i + 1) + ' of ' + n + '</span>' : '') + '</div>' +
      '<h2>' + esc(L.title) + '</h2>' + (S.i === 0 ? '<p>' + esc(L.intro) + '</p>' : '');
    $('lrnTitle').textContent = L.title;
    $('lrnSteps').innerHTML = S.steps.map((s, i) => '<i class="' + (i < S.i || (i === S.i && S.stepDone) ? 'done' : i === S.i ? 'cur' : '') + '"></i>').join('');
  }
  function sidePill(c) { $('lrnSide').innerHTML = c ? '<span class="side-dot ' + c + '"></span>You play ' + SIDE[c] : ''; $('lrnSide').hidden = !c; }

  // ---------- home ----------
  function renderHome() {
    S.token++; stopEngine(); stopTimer();
    S.L = null; S.step = null; S.waiting = false;
    view.classList.add('lrn-home');
    $('lrnHome').hidden = false; $('lrnLesson').hidden = true;
    const z = zen();
    const done = LESSONS.filter((l) => ST.lessons[l.id] && ST.lessons[l.id].done).length;
    const stars = LESSONS.reduce((s, l) => s + ((ST.lessons[l.id] && ST.lessons[l.id].stars) || 0), 0);
    $('lrnSummary').innerHTML = '<span class="pill">' + done + ' of ' + LESSONS.length + ' lessons done</span>' + (z ? '' : '<span class="pill">★ ' + stars + ' of ' + LESSONS.length * 3 + '</span>');
    // first visit: one welcome line and a "Start here" tag on the first lesson (no pop-up)
    const fresh = isNewProfile(), first = LESSONS[0];
    $('lrnWelcome').hidden = !fresh;
    $('lrnSections').innerHTML = SECTIONS.map((sec, si) => {
      const ls = LESSONS.filter((l) => l.section === sec.id);
      return '<section class="card lrn-sec"><div class="label">Section ' + (si + 1) + '</div><h3>' + esc(sec.title) + '</h3><p>' + esc(sec.blurb) + '</p><div class="lrn-tiles">' +
        ls.map((l) => {
          const rec = ST.lessons[l.id];
          const badge = rec && rec.done ? (z ? '<span class="lrn-tick" title="Done">' + ICO.ok + '</span>' : starHTML(rec.stars || 0)) : (z ? '' : starHTML(0));
          const start = fresh && l === first;
          return '<button class="lrn-tile' + (start ? ' lrn-first' : '') + '" type="button" data-lesson="' + l.id + '"><span><b>' + esc(l.title) + (start ? ' <span class="lrn-start">Start here</span>' : '') + '</b><small>' + esc(l.tag) + '</small></span>' + badge + '</button>';
        }).join('') + '</div>' +
        (sec.id === 'openings' ? '<button class="btn sm lrn-link" type="button" data-lact="openings">' + ICO.book + 'Full repertoires: Openings tab</button>' : '') +
        '</section>';
    }).join('');
  }

  // ---------- opening a lesson ----------
  async function openLesson(id) {
    const L = LESSONS.find((l) => l.id === id);
    if (!L) return renderHome();
    S.token++; stopEngine(); stopTimer();
    const tok = S.token;
    S.L = L; S.steps = []; S.i = 0; S.pens = []; S.step = null; S.stepDone = false;
    view.classList.remove('lrn-home');
    $('lrnHome').hidden = true; $('lrnLesson').hidden = false; $('lrnDone').hidden = true; $('lrnQuiz').hidden = true;
    renderHead();
    sidePill(null);
    S.marks = {}; S.zone = []; S.big = '';
    board.arrows = []; board.flip = false;
    showBoard(fakeGame({}), null);
    setNote('', 'Getting the lesson ready…', '');
    buttons({});
    meter('');
    if (window.innerWidth < 880) view.scrollIntoView({ behavior: PU.reduced && PU.reduced() ? 'auto' : 'smooth' });
    let steps;
    try { steps = await expand(L); } catch (e) { steps = []; }
    if (tok !== S.token) return;
    if (!steps.length) { setNote('bad', 'This lesson could not load', P('Something went wrong while preparing the positions. Try again in a moment.')); buttons({ next: 'Back to lessons' }); S.extra.onNext = renderHome; return; }
    S.steps = steps;
    S.graded = steps.filter((s) => s.type !== 'info').length;
    startStep(0);
  }

  // ---------- generated steps ----------
  async function puzzlesFor(spec, n) {
    let list = [];
    const seen = new Set();
    const add = (p) => { const q = LG.normPuzzle(p); if (q && !seen.has(q.fen)) { seen.add(q.fen); list.push(q); } };
    // query() matches ANY listed theme, so ask for the first theme (no limit) and keep puzzles that have them all
    if (PU.puzzles && PU.puzzles.query) {
      for (const excludeSeen of [true, false]) {
        if (list.length >= n) break;
        try {
          const r = await Promise.resolve(PU.puzzles.query({ themes: [spec.themes[0]], minRating: spec.min || 400, maxRating: spec.max || 1000, excludeSeen }));
          LG.pickPuzzles(r, spec.themes, n, shuffle).forEach(add);
        } catch (e) {}
      }
    }
    if (list.length < n) shuffle(((BANK.puzzles || {})[spec.bank] || []).slice()).forEach((x) => add({ fen: x[0], moves: x[1], themes: spec.themes }));
    return list.slice(0, n);
  }
  function puzzleStep(p, spec, L) {
    const g = load(p.fen);
    return {
      type: 'play-best', fen: p.fen, moves: p.moves, setup: true, side: other(g.turn()), puzzleId: p.id,
      title: spec.title || L.task || (spec.themes.indexOf('mateIn1') >= 0 ? 'Checkmate in 1' : 'Find the best move'),
      text: spec.text || ('Your opponent just moved. Your turn: ' + (L.task || 'find the best move').toLowerCase() + '. Tip: ' + (L.remember || ''))
    };
  }
  async function puzzlePositions(n) {
    // real game positions: the puzzle's start after the set-up move
    const out = [];
    const take = (list) => list.forEach((p) => {
      const q = LG.normPuzzle(p);
      if (!q) return;
      const g = load(q.fen); g.move(toMove(q.moves[0]));
      out.push({ fen: g.fen(), before: q.fen, moves: q.moves });
    });
    if (PU.puzzles && PU.puzzles.query) {
      try { const r = await Promise.resolve(PU.puzzles.query({ minRating: 400, maxRating: 1300, limit: n })); if (Array.isArray(r)) take(r); } catch (e) {}
    }
    return out;
  }
  async function hangingSteps(spec) {
    const n = spec.count || 5, steps = [];
    const pool = shuffle((await puzzlePositions(80)).map((p) => p.fen)).filter((fen) => {
      const g = load(fen);
      if (!g || g.in_check()) return false;
      const pcs = LG.SQS.filter((s) => g.get(s)).length;
      const h = LG.hangingInfo(fen, ['w', 'b']);
      return pcs >= 12 && h.length >= 1 && h.length <= 3;
    });
    const bank = shuffle((BANK.hanging || []).slice());
    const fens = pool.slice(0, n);
    while (fens.length < n && bank.length) fens.push(bank.shift());
    fens.forEach((fen) => {
      const info = LG.hangingInfo(fen, ['w', 'b']);
      steps.push({ type: 'find-squares', fen, answer: info.map((h) => h.sq), info, title: 'Find every hanging piece', text: spec.text, orientation: load(fen).turn() });
    });
    return steps;
  }
  async function threatSteps(spec) {
    const n = spec.count || 5, steps = [];
    // authored items (ok list given) were checked by learn-verify.js; live ones get the full clean-threat test
    const make = (before, u, ok) => {
      let t;
      if (ok) { t = LG.threatsAfter(before, u); if (!t || t.threats.length !== 1) return null; t.vic = t.threats[0]; }
      else { t = LG.cleanThreat(before, u); if (!t) return null; }
      const vic = t.vic;
      return { type: 'find-squares', fen: t.fen, before, setupMove: u, answer: [vic.sq], info: [vic], followUp: 'save', ok: ok || [], minVal: VAL[vic.piece], orientation: other(load(before).turn()), title: 'What’s the threat?', text: spec.text };
    };
    // live from puzzles: the solver's first move attacks something of the side that just moved
    // (time-boxed so opening the lesson stays snappy; the verified bank fills whatever is left)
    const t0 = Date.now();
    shuffle(await puzzlePositions(40)).forEach((p) => {
      if (steps.length >= Math.ceil(n / 2) || p.moves.length < 2 || Date.now() - t0 > 150) return;
      const m1 = p.moves[1], g = load(p.fen), mv = g.move(toMove(m1));
      if (!mv || mv.captured || g.in_check()) return;
      const s = make(p.fen, m1);
      if (s) steps.push(s);
    });
    shuffle((BANK.threat || []).slice()).forEach((b) => { if (steps.length < n) { const s = make(b[0], b[1], b[2]); if (s) steps.push(s); } });
    return shuffle(steps).slice(0, n);
  }
  function blunderSteps(spec) {
    const n = spec.count || 6;
    const bank = BANK.blunder || [];
    const safe = shuffle(bank.filter((b) => b[2])), bad = shuffle(bank.filter((b) => !b[2]));
    const pick = [];
    for (let i = 0; pick.length < n && (safe.length || bad.length); i++) { const src = i % 2 ? safe : bad; if (src.length) pick.push(src.shift()); else pick.push((safe.length ? safe : bad).shift()); }
    return shuffle(pick).map((b) => {
      const [fen, u, isSafe, ref] = b;
      const g = load(fen), m = g.move(toMove(u));
      let why;
      if (isSafe) why = esc(m.san) + ' is safe: after it, your opponent has no capture or check that wins material.';
      else {
        const r = g.move(toMove(ref));
        why = 'After ' + esc(m.san) + ', the reply <b>' + esc(r ? r.san : ref) + '</b> ' + (r && g.in_checkmate() ? 'is checkmate.' : r && r.captured ? 'takes your ' + NAME[r.captured] + ' and you come out behind.' : 'wins material: it attacks more than you can defend.');
      }
      return {
        type: 'quiz', fen, arrows: [{ from: u.slice(0, 2), to: u.slice(2, 4), color: ARROW.next }], candidate: u, refute: isSafe ? null : ref,
        title: 'Is ' + m.san + ' safe?', text: spec.text,
        options: [{ text: 'Safe', why: '' }, { text: 'Loses material', why: '' }], answer: isSafe ? 0 : 1, explain: why,
        hints: ['After this move, which of your pieces could they capture?', 'Look at the square the piece lands on, and at any piece it stops defending.']
      };
    });
  }
  async function expand(L) {
    const out = [];
    for (const st of L.steps) {
      if (!st.gen) { out.push(Object.assign({}, st)); continue; }
      if (st.gen === 'puzzles') {
        const ps = await puzzlesFor(st, (st.count || 5) + (st.example ? 1 : 0));
        if (st.example && ps.length > 1) {
          const ex = ps.shift();
          const g = load(ex.fen); const m0 = g.move(toMove(ex.moves[0]));
          const sol = load(g.fen()).move(toMove(ex.moves[1]));
          out.push({ type: 'info', puzzleId: ex.id, fen: g.fen(), lastMove: { from: m0.from, to: m0.to }, orientation: g.turn(), arrows: [{ from: sol.from, to: sol.to, color: ARROW.best }],
            title: 'The idea in a real game', text: 'Your opponent has just moved. The arrow shows the winning move, ' + sol.san + '. Look at what it attacks, then try the puzzles yourself.' });
        }
        ps.forEach((p) => out.push(puzzleStep(p, st, L)));
      } else if (st.gen === 'hanging') out.push(...(await hangingSteps(st)));
      else if (st.gen === 'threat') out.push(...(await threatSteps(st)));
      else if (st.gen === 'blunder') out.push(...blunderSteps(st));
    }
    return out;
  }

  // ---------- running a step ----------
  function gameFor(step) {
    if (step.pre) {
      const g = new Chess();
      let last = null;
      step.pre.split(' ').forEach((s) => { const m = g.move(s); if (m) last = { from: m.from, to: m.to }; });
      return { g, last };
    }
    return { g: (step.fen && load(step.fen)) || new Chess(), last: step.lastMove || null };
  }
  function startStep(i) {
    S.token++; stopEngine(); stopTimer();
    S.i = i; S.step = S.steps[i]; S.stepPen = 0; S.hintN = 0; S.stepDone = false; S.waiting = false;
    S.marks = {}; S.zone = S.step.zone ? S.step.zone.slice() : []; S.big = ''; S.userMoves = 0; S.idx = 0; S.ply = 0; S.extra = {};
    board.arrows = []; board.hints = []; board.badge = null; board.clearAnno();
    $('lrnBoard').classList.remove('lrn-nocoords');
    $('lrnQuiz').hidden = true; $('lrnDone').hidden = true;
    renderHead();
    meter('');
    const T = TYPES[S.step.type] || TYPES.info;
    T.start(S.step);
    renderHead();
  }
  // `success` is the message for the move actually played (see successText); it falls back to the step's own onSuccess
  function stepOK(html, title, success) {
    if (S.stepDone) return;
    S.stepDone = true; S.waiting = false;
    S.pens[S.i] = Math.min(3, S.stepPen);
    sfx(S.i + 1 < S.steps.length ? 'good' : 'solved');
    const st = S.step, extra = success === undefined ? st.onSuccess : success;
    setNote('good', title || (S.stepPen ? 'Done' : 'Well done!'), (html || '') + (extra ? P(esc(extra)) : ''), ICO.ok);
    buttons({ next: true });
    renderHead();
  }
  // the answer was shown after misses: the step is over, with its penalty
  function stepShown(html, title) {
    if (S.stepDone) return;
    S.stepDone = true; S.waiting = false;
    S.pens[S.i] = Math.min(3, S.stepPen);
    sfx('bad');
    setNote('bad', title, html, ICO.bad);
    buttons({ next: true });
    renderHead();
  }
  function stepFail(html, title) {
    S.stepPen++; S.waiting = false;
    sfx('bad');
    setNote('bad', title || 'Not this time', (html || '') + P('Press <b>Retry</b> to try the position again.'), ICO.bad);
    buttons({ retry: true, hint: false });
  }
  function miss(html, title) {
    S.stepPen++;
    sfx('bad');
    stepNote(html, 'bad', title || 'Not quite. Try again');
  }
  // a retry keeps the mistakes made so far, unless the step was already finished (a fresh attempt)
  function retry() { const i = S.i, keep = S.stepDone ? 0 : S.stepPen; startStep(i); S.stepPen = keep; }
  function next() {
    if (S.extra.onNext) { const f = S.extra.onNext; S.extra.onNext = null; f(); return; }
    if (!S.L) return renderHome();
    if (S.i + 1 < S.steps.length) startStep(S.i + 1); else finish();
  }

  // ---------- hints ----------
  const hintKey = (t) => String(t || '').trim().toLowerCase();
  async function hint() {
    const st = S.step;
    if (!st || S.stepDone) return;
    const T = TYPES[st.type];
    // the ladder never repeats itself: a hint that equals the one before it (or the one on screen) is skipped
    const texts = (T.hints ? T.hints(st) : st.hints || []).filter((t, i, a) => t && (i === 0 || hintKey(t) !== hintKey(a[i - 1])));
    while (S.hintN < texts.length && hintKey(texts[S.hintN]) === S.extra.lastHint) S.hintN++;
    if (S.hintN < texts.length) {
      S.stepPen++;
      const t = texts[S.hintN++];
      S.extra.lastHint = hintKey(t);
      stepNote(P('<b>Hint:</b> ' + esc(t)), 'hint', 'Hint');
      if (T.hintMarks) T.hintMarks(S.hintN);
      return;
    }
    if (S.extra.hintBusy) return;
    S.extra.hintBusy = true;
    const tok = S.token;
    // showAnswer: true = showed something (costs a hint), false = nothing to show, null = nothing now (it wrote its own note or it is not your turn)
    let shown = false;
    try { if (T.showAnswer) shown = await T.showAnswer(); } finally { if (tok === S.token) S.extra.hintBusy = false; }
    if (tok !== S.token) return;
    if (shown) { S.stepPen++; S.hintN++; return; }
    if (shown === false) stepNote(P('No more hints for this one. Take your time: look at every check and capture.'), 'hint', 'Hint');
  }
  // the engine's move for the current position; null if the engine is missing or the position moved on meanwhile
  async function engineBest(tok) {
    if (!engineOK() || !S.g) return null;
    const fen = S.g.fen();
    const r = await PU.Engine.analyse(fen, { depth: 12, multipv: 1, movetime: 1500, tag: 'learn' });
    if (tok !== S.token || !S.g || S.g.fen() !== fen) return null;
    return r && r.lines && r.lines.length ? r.lines[0].pv[0] : null;
  }
  function arrowFor(u, color) { board.arrows = [{ from: u.slice(0, 2), to: u.slice(2, 4), color: color || ARROW.best }]; board.render(); }

  // ---------- the opponent ----------
  const mateScore = (l) => (l.mate !== undefined ? (l.mate > 0 ? 100000 - l.mate * 100 : -100000 - l.mate * 100) : l.cp);
  async function pickOpp(g, opp, tok) {
    const legal = g.moves({ verbose: true });
    if (!legal.length) return null;
    if (legal.length === 1) return legal[0];
    if (engineOK()) {
      const r = await PU.Engine.analyse(g.fen(), { depth: opp.depth || 8, multipv: opp.multipv || 1, movetime: opp.movetime || 900, tag: 'learn' });
      if (tok !== S.token) return null;
      if (r && r.lines && r.lines.length) {
        const sgn = g.turn() === 'w' ? 1 : -1;
        const sc = r.lines.filter((l) => l.pv && l.pv.length).map((l) => ({ u: l.pv[0], v: sgn * mateScore(l) }));
        let u = sc.length ? sc[0].u : r.best;
        if (opp.T && sc.length > 1) {
          const top = Math.max(...sc.map((s) => s.v));
          const w = sc.map((s) => Math.exp(-Math.min(1500, top - s.v) / opp.T));
          let x = Math.random() * w.reduce((a, b) => a + b, 0);
          for (let k = 0; k < sc.length; k++) { x -= w[k]; if (x <= 0) { u = sc[k].u; break; } }
        }
        const m = legal.find((mm) => uciOf(mm) === u);
        if (m) return m;
      }
    }
    await sleep(250);
    if (tok !== S.token) return null;
    return LG.heuristicMove(g);
  }
  async function oppPlays(m, tok, delay) {
    await sleep(delay == null ? 450 : delay);
    if (tok !== S.token) return null;
    const r = S.g.move(typeof m === 'string' ? (m.length >= 4 && /^[a-h][1-8][a-h][1-8]/.test(m) ? toMove(m) : m) : m);
    if (!r) return null;
    S.last = { from: r.from, to: r.to };
    board.set(S.g, S.last);
    renderMarks();
    PU.moveSound && PU.moveSound(r, S.g, true);
    return r;
  }
  function userMove(from, to, promo) {
    const m = S.g.move(promo ? { from, to, promotion: promo } : { from, to });
    if (!m) { board.set(S.g, S.last); return null; }
    S.last = { from: m.from, to: m.to };
    board.arrows = [];
    board.set(S.g, S.last);
    renderMarks();
    PU.moveSound && PU.moveSound(m, S.g, false);
    return m;
  }
  function undoUser(delay) {
    const tok = S.token;
    S.waiting = false;
    return sleep(delay == null ? 700 : delay).then(() => {
      if (tok !== S.token) return;
      S.g.undo();
      const h = S.g.history({ verbose: true });
      const lm = h.length ? h[h.length - 1] : null;
      S.last = lm ? { from: lm.from, to: lm.to } : S.extra.startLast || null;
      board.set(S.g, S.last);
      renderMarks();
      S.waiting = true;
    });
  }
  const sqName = (sq, p) => (p ? (p.color === 'w' ? 'white ' : 'black ') + NAME[p.type] + ' on ' + sq : sq);

  // ---------- step types ----------
  const TYPES = {};

  TYPES.info = {
    start(st) {
      const { g, last } = gameFor(st);
      board.flip = (st.orientation || 'w') === 'b';
      board.arrows = (st.arrows || []).slice();
      st.fen || st.pre ? showBoard(g, last) : showBoard(fakeGame({}), null);
      sidePill(null);
      stepNote('', '', st.title);
      buttons({ next: 'Continue' });
      S.extra.onNext = () => { S.stepDone = true; next(); };
    }
  };

  TYPES.quiz = {
    start(st) {
      const { g, last } = gameFor(st);
      board.flip = (st.orientation || g.turn()) === 'b';
      board.arrows = (st.arrows || []).slice();
      showBoard(g, last);
      sidePill(null);
      stepNote('', '', st.title);
      $('lrnQuiz').hidden = false;
      $('lrnQuiz').innerHTML = st.options.map((o, i) => '<button class="lrn-opt" type="button" data-opt="' + i + '">' + esc(o.text) + '</button>').join('');
      buttons({ hint: !!st.hints });
    },
    hints: (st) => st.hints || [],
    answer(i) {
      const st = S.step;
      if (S.stepDone) return;
      const btn = $('lrnQuiz').querySelector('[data-opt="' + i + '"]');
      const v = LG.checkStep(st, { answer: i });
      if (v.result === 'success') {
        btn.classList.add('right');
        $('lrnQuiz').querySelectorAll('.lrn-opt').forEach((b) => { b.disabled = true; });
        this.reveal();
        stepOK(P(st.explain || ''), S.stepPen ? 'That’s it' : 'Correct!');
        return;
      }
      btn.classList.add('wrong'); btn.disabled = true;
      const left = [...$('lrnQuiz').querySelectorAll('.lrn-opt:not(:disabled)')];
      const why = st.options[i].why;
      if (left.length === 1) {
        S.stepPen++;
        left[0].classList.add('right'); left[0].disabled = true;
        this.reveal();
        stepShown((why ? P(esc(why)) : '') + P(st.explain || ''), 'Not quite');
        return;
      }
      miss(why ? P(esc(why)) : '');
    },
    reveal() {
      const st = S.step;
      if (st.refute) {
        board.arrows = [{ from: st.candidate.slice(0, 2), to: st.candidate.slice(2, 4), color: ARROW.next, op: 0.5 }];
        board.arrows.push({ from: st.refute.slice(0, 2), to: st.refute.slice(2, 4), color: ARROW.bad });
        board.render();
      }
    }
  };

  TYPES['mate-in'] = {
    start(st) {
      const { g, last } = gameFor(st);
      S.side = g.turn();
      board.flip = S.side === 'b';
      S.extra.startLast = last;
      showBoard(g, last);
      sidePill(S.side);
      stepNote('', '', st.title);
      meter(st.n === 1 ? 'Mate in 1' : 'Mate in ' + st.n + ' · move 1 of ' + st.n);
      S.waiting = true;
      buttons({ hint: true });
      if (st.n > 1 && engineOK()) PU.Engine.boot();
    },
    async move(from, to, promo) {
      const st = S.step, tok = S.token;
      const m = userMove(from, to, promo);
      if (!m) return;
      S.userMoves++;
      S.waiting = false;
      const v = LG.checkStep(st, { g: S.g, userMoves: S.userMoves });
      if (v.result === 'success') return stepOK(P('Checkmate! ' + esc(m.san) + (st.n > 1 ? ' finished it in ' + mv(S.userMoves) + '.' : '')));
      if (v.result === 'fail') return stepFail(P(v.reason === 'stalemate' ? 'Stalemate! The king had no legal move but was not in check, so it is a draw.' : v.reason === 'repetition' ? 'Draw by repetition.' : v.reason === 'draw' || v.reason === 'insufficient' ? 'That position is a draw.' : 'That was ' + st.n + ' moves and it is not checkmate yet.'));
      if (v.result === 'miss') {
        const ks = S.g.moves({ verbose: true }).filter((x) => x.piece === 'k').map((x) => x.to);
        const why = S.g.in_check() ? (ks.length ? 'Check, but not mate: the king can still escape to ' + ks.join(', ') + '.' : 'Check, but not mate: the check can be blocked or the checking piece captured.') : esc(m.san) + ' is not check. A checkmate move must attack the king.';
        miss(P(why));
        S.userMoves--;
        undoUser();
        return;
      }
      meter('Mate in ' + st.n + ' · move ' + (S.userMoves + 1) + ' of ' + st.n);
      const r = await pickOpp(S.g, st.opp || {}, tok);
      if (tok !== S.token || !r) return;
      await oppPlays(r, tok, 300);
      if (tok !== S.token) return;
      S.waiting = true;
    },
    hints: (st) => st.hints || ['Look at every check you can give.', 'Which squares can the king escape to? Take them away.'],
    async showAnswer() {
      const st = S.step, tok = S.token;
      if (!S.waiting) return null;
      const fen0 = S.g.fen();
      const u = S.userMoves === 0 && st.answer ? st.answer[0] : await engineBest(tok);
      if (tok !== S.token || S.g.fen() !== fen0) return null;
      if (!u) return false;
      arrowFor(u); stepNote(P('The arrow shows the move. Play it on the board.'), 'hint', 'Here’s the move');
      return true;
    }
  };

  TYPES['play-best'] = {
    start(st) {
      const { g, last } = gameFor(st);
      S.extra.startLast = last;
      S.side = st.setup ? other(g.turn()) : g.turn();
      board.flip = S.side === 'b';
      showBoard(g, last);
      sidePill(S.side);
      buttons({ hint: true });
      if (st.setup) {
        const tok = S.token;
        stepNote(P('Watch your opponent’s move…'), '', st.title);
        oppPlays(st.moves[0], tok, 650).then((r) => {
          if (!r || tok !== S.token) return;
          S.idx = 1; S.extra.startLast = S.last;
          stepNote('', '', st.title);
          S.waiting = true;
        });
      } else {
        stepNote('', '', st.title);
        S.waiting = true;
      }
    },
    async move(from, to, promo) {
      const st = S.step, tok = S.token;
      const m = userMove(from, to, promo);
      if (!m) return;
      S.waiting = false;
      const v = LG.checkStep(st, { g: S.g, uci: uciOf(m), idx: S.idx });
      if (v.result === 'success') return stepOK(P(S.g.in_checkmate() ? 'Checkmate!' : esc(m.san) + ' is right.'), S.stepPen ? 'Solved' : 'Excellent!', LG.successText(st, m));
      if (v.result === 'continue') {
        S.idx++;
        const r = await oppPlays(st.moves[S.idx], tok, 500);
        if (!r || tok !== S.token) return;
        S.idx++;
        stepNote(P(esc(m.san) + ' is right. Keep going: ' + esc(SIDE[S.g.turn()]) + ' to move.'), 'good', 'Good move');
        S.waiting = true;
        return;
      }
      // wrong: show why if it is obvious, then take it back
      if (v.reason === 'mate' && v.reply) {
        const reply = v.reply;
        miss(P('After ' + esc(m.san) + ', ' + SIDE[other(S.side)] + ' still has <b>' + esc(reply.san) + '</b>, checkmate. Your king needs an escape square.'));
        await oppPlays(reply, tok, 500);
        if (tok !== S.token) return;
        await sleep(900);
        if (tok !== S.token) return;
        S.g.undo(); S.g.undo();
        S.last = S.extra.startLast; board.set(S.g, S.last); renderMarks();
        S.waiting = true;
        return;
      }
      const mt = LG.mateIn1(S.g);
      miss(P(mt ? 'Careful: ' + esc(m.san) + ' allows checkmate (' + esc(mt.san) + ').' : st.miss ? esc(st.miss) : esc(m.san) + ' is not the best move here. Look again: checks, captures and threats first.'));
      undoUser();
    },
    hints(st) {
      if (st.accept || st.acceptIf) return st.hints || [];
      const u = st.moves[S.idx];
      const p = S.g && u ? S.g.get(u.slice(0, 2)) : null;
      return (st.hints || ['Checks, captures, threats: look at those first.']).concat(p ? ['Use your ' + NAME[p.type] + '.'] : []);
    },
    hintMarks() {},
    async showAnswer() {
      const st = S.step, tok = S.token;
      if (!S.waiting) return null;
      let u = st.moves ? st.moves[S.idx] : st.accept && st.accept.length ? st.accept[0] : null;
      const fen0 = S.g.fen();
      if (!u) u = await engineBest(tok);
      if (tok !== S.token || S.g.fen() !== fen0) return null;
      if (!u) return false;
      arrowFor(u);
      stepNote(P('The arrow shows the move. Play it on the board.'), 'hint', 'Here’s the move');
      return true;
    }
  };

  const FAIL_TEXT = {
    stalemate: 'Stalemate! Their king had no legal move but was not in check, so the game is a draw. Always leave the king a square, unless you are giving check.',
    draw: 'The game ended in a draw.',
    repetition: 'Draw by repetition: the same position came up three times. Try a different plan to make progress.',
    insufficient: 'Draw: there isn’t enough material left to checkmate.',
    mated: 'You were checkmated.',
    cap: 'You ran out of moves for this round.',
    promoted: 'The pawn became a queen. Head for the corner sooner next time.',
    lostpawn: 'Your pawn was captured, so it can’t become a queen any more.',
    lead: 'Your advantage slipped away: you are no longer clearly ahead in material.'
  };
  TYPES['play-vs-engine'] = {
    start(st) {
      const { g, last } = gameFor(st);
      S.side = st.side || g.turn();
      board.flip = S.side === 'b';
      showBoard(g, last);
      sidePill(S.side);
      stepNote('', '', st.title);
      buttons({ hint: true, retry: true });
      this.meter();
      if (engineOK()) PU.Engine.boot();
      if (g.turn() !== S.side) this.reply(S.token); else S.waiting = true;
    },
    meter() {
      const goal = S.step.goal || {};
      meter((goal.cap ? 'Move ' + Math.min(S.userMoves + 1, goal.cap) + ' of ' + goal.cap : '') + (goal.star3 && !zen() ? ' · ★★★ by move ' + goal.star3 : ''));
    },
    verdict(v) {
      const st = S.step, goal = st.goal || {};
      if (v.result === 'success') {
        let extra = 0;
        if (goal.star3 && S.userMoves > goal.star3) extra = goal.star2 && S.userMoves > goal.star2 ? 2 : 1;
        S.stepPen += extra;
        const hm = S.g.history({ verbose: true }), pm = hm.length ? hm[hm.length - 1].promotion : null;
        const what = v.reason === 'mate' ? 'Checkmate in ' + mv(S.userMoves) + '!' : v.reason === 'caught' ? 'You caught the pawn. Draw secured!' : 'A new ' + (pm === 'r' ? 'rook' : 'queen') + ', safely made. That wins.';
        stepOK(P(what + (extra && goal.star3 ? ' Next time, try to finish within ' + goal.star3 + ' moves.' : '')));
        return true;
      }
      if (v.result === 'fail') { stepFail(P(FAIL_TEXT[v.reason] || 'That didn’t work out.')); return true; }
      return false;
    },
    async reply(tok) {
      S.waiting = false;
      meter('Opponent is thinking…');
      const r = await pickOpp(S.g, S.step.opp || {}, tok);
      if (tok !== S.token || !r) return;
      await oppPlays(r, tok, 200);
      if (tok !== S.token) return;
      if (this.verdict(LG.checkStep(S.step, { g: S.g, side: S.side, after: 'opp', userMoves: S.userMoves }))) return;
      this.meter();
      S.waiting = true;
    },
    move(from, to, promo) {
      const tok = S.token;
      const m = userMove(from, to, promo);
      if (!m) return;
      S.userMoves++;
      S.waiting = false;
      if (this.verdict(LG.checkStep(S.step, { g: S.g, side: S.side, after: 'user', userMoves: S.userMoves, move: m }))) return;
      if (S.hintN) stepNote('', '', S.step.title);
      this.reply(tok);
    },
    hints: (st) => st.hints || [],
    async showAnswer() {
      const tok = S.token;
      if (!S.waiting) return null;
      const fen0 = S.g.fen();
      const u = await engineBest(tok);
      // you moved while it was thinking: the answer is for an old position, so show nothing
      if (tok !== S.token || S.g.fen() !== fen0) return null;
      if (u) { arrowFor(u); stepNote(P('The arrow shows a strong move here.'), 'hint', 'A good move'); return true; }
      stepNote(P('No more hints here. Keep their king boxed in and check for stalemate before every move.'), 'hint', 'Hint');
      return null;
    }
  };

  TYPES['find-squares'] = {
    start(st) {
      const tok = S.token;
      board.flip = (st.orientation || 'w') === 'b';
      sidePill(st.followUp ? st.orientation : null);
      buttons({ hint: true, check: true });
      S.phase = 'find';
      if (st.before && st.setupMove) {
        S.phase = 'wait';
        showBoard(load(st.before), null);
        stepNote(P('Watch your opponent’s move…'), '', st.title);
        S.g = load(st.before);
        oppPlays(st.setupMove, tok, 700).then((r) => { if (r && tok === S.token) { S.phase = 'find'; S.extra.startLast = S.last; stepNote('', '', st.title); } });
      } else {
        showBoard(load(st.fen), null);
        stepNote('', '', st.title);
      }
    },
    square(sq) {
      if (S.phase !== 'find') return;
      if (!S.g.get(sq)) return;
      if (S.marks[sq] === 'pick') delete S.marks[sq];
      else S.marks[sq] = 'pick';
      Object.keys(S.marks).forEach((k) => { if (S.marks[k] !== 'pick') delete S.marks[k]; });
      renderMarks();
    },
    explain() {
      return (S.step.info || []).map((h) => {
        const g = load(S.step.fen);
        const p = g.get(h.sq);
        return '<li>The ' + sqName(h.sq, p) + ' is attacked by the ' + NAME[h.byPiece] + ' on ' + h.by + (h.why === 'cheaper' ? ', which is worth less.' : ', and nothing defends it.') + '</li>';
      }).join('');
    },
    check() {
      const st = S.step;
      if (S.phase !== 'find' || S.stepDone) return;
      const picks = Object.keys(S.marks).filter((k) => S.marks[k] === 'pick');
      const v = LG.checkStep(st, { marks: picks });
      const list = '<ul class="lrn-list">' + this.explain() + '</ul>';
      if (v.result === 'success') {
        st.answer.forEach((s) => { S.marks[s] = 'good'; });
        renderMarks();
        if (st.followUp === 'save') return this.toSave(list);
        return stepOK(P(st.answer.length === 1 ? 'You found it.' : 'You found all ' + st.answer.length + '.') + list);
      }
      S.extra.misses = (S.extra.misses || 0) + 1;
      if (S.extra.misses >= 2) {
        S.stepPen++;
        v.missed.forEach((s) => { S.marks[s] = 'miss'; });
        v.extra.forEach((s) => { S.marks[s] = 'bad'; });
        v.found.forEach((s) => { S.marks[s] = 'good'; });
        renderMarks();
        if (st.followUp === 'save') { sfx('bad'); return this.toSave(list, true); }
        stepShown(P('The orange squares are the ones you missed' + (v.extra.length ? '; the red ones are safe' : '') + '.') + list, 'Here they are');
        return;
      }
      v.extra.forEach((s) => { S.marks[s] = 'bad'; });
      renderMarks();
      const parts = [];
      if (v.missed.length) parts.push(v.missed.length === 1 ? 'There is one more to find.' : 'There are ' + v.missed.length + ' more to find.');
      if (v.extra.length) parts.push('The red ' + (v.extra.length === 1 ? 'one is' : 'ones are') + ' not hanging: ' + (v.extra.length === 1 ? 'it is' : 'they are') + ' defended, or not attacked at all.');
      miss(P(parts.join(' ')));
const tok = S.token;
      setTimeout(() => { if (tok !== S.token) return; v.extra.forEach((s) => { if (S.marks[s] === 'bad') delete S.marks[s]; }); renderMarks(); }, 1400);
    },
    toSave(list, revealed) {
      const st = S.step, h = st.info[0];
      S.phase = 'save';
      S.g = load(st.fen);
      S.side = S.g.turn();
      S.waiting = true;
      buttons({ hint: true });
      const p = S.g.get(h.sq);
      sfx('good');
      setNote(revealed ? 'bad' : 'good', revealed ? 'That’s the threat' : 'Yes, that’s the threat', '<ul class="lrn-list">' + this.explain() + '</ul>' + P('<b>Now save it:</b> move your ' + NAME[p.type] + ' to a safe square, defend it, or take the attacker.'), revealed ? ICO.bad : ICO.ok);
    },
    move(from, to, promo) {
      const st = S.step;
      if (S.phase !== 'save') return;
      const fen = S.g.fen();
      const u = from + to + (promo || '');
      const okList = (st.ok || []).indexOf(u) >= 0;
      const r = LG.saveCheck(fen, u, st.minVal);
      const m = userMove(from, to, promo);
      if (!m) return;
      S.waiting = false;
      if (r.ok || okList) { S.marks = {}; renderMarks(); return stepOK(P(esc(m.san) + ' keeps your material safe.')); }
      let why = esc(m.san) + ' leaves something hanging';
      if (r.mate) why = esc(m.san) + ' allows checkmate with ' + esc(r.mate.san);
      else if (r.still && r.still.length) { const g = load(fen); why = 'After ' + esc(m.san) + ', the ' + sqName(r.still[0].sq, S.g.get(r.still[0].sq) || g.get(r.still[0].sq)) + ' can still be taken for free'; }
      miss(P(why + '.'));
      undoUser();
    },
    hints(st) {
      if (S.phase === 'save') return ['Can the piece move to a square where nothing attacks it?', 'Or can you capture the piece that attacks it?'];
      return st.followUp ? ['Look at the piece that just moved. What does it attack now?', 'Is that piece defended? Is it worth more than the attacker?'] : ['Go piece by piece. For each one: is it attacked? Is it defended?', 'There ' + (st.answer.length === 1 ? 'is 1 hanging piece' : 'are ' + st.answer.length + ' hanging pieces') + ' on the board.'];
    },
    hintMarks(n) {
      const st = S.step;
      if (S.phase === 'find' && st.followUp && n === 1 && S.last) { S.marks[S.last.to] = S.marks[S.last.to] || 'hintsq'; renderMarks(); }
    },
    async showAnswer() {
      const st = S.step;
      if (S.phase === 'find') {
        const sq = st.answer.find((s) => S.marks[s] !== 'pick');
        if (sq) { S.marks[sq] = 'miss'; renderMarks(); stepNote(P('One of them is marked in orange. Click it to mark it, then press Check.'), 'hint', 'Here’s one'); return true; }
        return false;
      }
      if (S.phase === 'save') {
        const g = load(S.g.fen());
        const m = g.moves({ verbose: true }).find((x) => (st.ok || []).indexOf(uciOf(x)) >= 0) || g.moves({ verbose: true }).find((x) => LG.saveCheck(S.g.fen(), uciOf(x), st.minVal).ok);
        if (m) { arrowFor(uciOf(m)); stepNote(P('The arrow shows one way to save it.'), 'hint', 'Here’s a move'); return true; }
      }
      return false;
    }
  };

  TYPES.route = {
    start(st) {
      board.flip = false;
      S.side = 'w';
      S.extra.at = st.from;
      S.extra.n = st.n || LG.knightDist(st.from, st.to).n;
      this.draw(null);
      sidePill(null);
      stepNote('', '', st.title);
      meter('Moves: 0 of ' + S.extra.n);
      S.waiting = true;
      buttons({ hint: true, retry: true });
    },
    draw(last) {
      const st = S.step;
      S.marks = {}; S.marks[st.to] = 'target';
      showBoard(fakeGame({ [S.extra.at]: 'wn' }, true), last);
    },
    move(from, to) {
      const st = S.step;
      S.extra.at = to; S.userMoves++;
      this.draw({ from, to });
      sfx('move');
      board.arrows = [];
      meter('Moves: ' + S.userMoves + ' of ' + S.extra.n);
      const v = LG.checkStep(Object.assign({}, st, { n: S.extra.n }), { at: to, userMoves: S.userMoves });
      if (v.result === 'success') return stepOK(P('There in ' + mv(S.userMoves) + ': the fastest way.'));
      if (v.result === 'fail') return stepFail(P(v.reason === 'slow' ? 'You got there in ' + mv(S.userMoves) + ', but it can be done in ' + S.extra.n + '.' : 'That’s ' + S.extra.n + ' moves and the knight isn’t there yet.'));
    },
    hints: (st) => ['Plan backwards: the marked squares can jump straight to ' + st.to + '. Can you reach one of them?'],
    hintMarks(n) {
      if (n === 1) { LG.knightJumps(S.step.to).forEach((s) => { if (!S.marks[s]) S.marks[s] = 'hintsq'; }); renderMarks(); }
    },
    showAnswer() {
      const p = LG.knightDist(S.extra.at, S.step.to).path;
      if (p.length > 1) { arrowFor(p[0] + p[1], ARROW.next); stepNote(P('The arrow shows a good first jump.'), 'hint', 'Here’s a jump'); return true; }
      return false;
    }
  };

  // reach every star (or capture the target) with your own pieces on a real board; nobody moves back, and after each
  // of your moves the turn is handed back to you. Moves that miss a star are fine unless the step limits them (n).
  TYPES.collect = {
    start(st) {
      const { g } = gameFor(st);
      S.side = st.side || g.turn();
      board.flip = S.side === 'b';
      S.extra.left = st.stars.slice();
      S.extra.total = st.stars.length;
      S.extra.startLast = null;
      S.g = g;
      this.draw();
      showBoard(g, null);
      sidePill(S.side);
      stepNote('', '', st.title);
      this.meter();
      S.waiting = true;
      buttons({ hint: true, retry: true });
    },
    draw() {
      S.marks = {};
      S.extra.left.forEach((sq) => { S.marks[sq] = S.g.get(sq) ? 'target' : 'star'; });
    },
    meter() {
      const st = S.step, got = S.extra.total - S.extra.left.length;
      meter([S.extra.total > 1 ? 'Stars: ' + got + ' of ' + S.extra.total : '', st.n ? 'Move ' + Math.min(S.userMoves + 1, st.n) + ' of ' + st.n : ''].filter(Boolean).join(' · '));
    },
    move(from, to, promo) {
      const st = S.step;
      const m = userMove(from, to, promo);
      if (!m) return;
      S.userMoves++;
      const back = LG.handBack(S.g, S.side);
      if (back) { S.g = back; board.set(back, S.last); }
      const i = S.extra.left.indexOf(m.to);
      if (i >= 0) S.extra.left.splice(i, 1);
      this.draw();
      renderMarks();
      this.meter();
      const v = LG.checkStep(st, { left: S.extra.left, userMoves: S.userMoves });
      if (v.result === 'success') return stepOK(P(esc(st.done || (S.extra.total > 1 ? 'You reached every star.' : 'You did it.'))));
      if (v.result === 'fail') return stepFail(P(esc(st.fail || 'That was your last move and the star is still there.')));
      if (i >= 0) stepNote(P('Nice, ' + S.extra.left.length + (S.extra.left.length === 1 ? ' star' : ' stars') + ' to go.'), 'good', 'Got one');
      else if (S.hintN) stepNote('', '', st.title);
      S.waiting = true;
    },
    hints: (st) => st.hints || ['Tap your piece: the dots show every square it can reach.'],
    async showAnswer() {
      const st = S.step;
      if (!S.waiting) return null;
      const plan = LG.collectPlan(S.g.fen(), S.side, S.extra.left, st.n ? Math.max(1, st.n - S.userMoves) : 8);
      if (plan && plan.length) { arrowFor(plan[0]); stepNote(P('The arrow shows a good move. Play it on the board.'), 'hint', 'Here’s a move'); return true; }
      return false;
    }
  };

  TYPES.coords = {
    start(st) {
      board.flip = st.orientation === 'b';
      $('lrnBoard').classList.add('lrn-nocoords');
      showBoard(fakeGame({}), null);
      sidePill(st.orientation);
      const best = ST.coords[st.orientation] || 0;
      stepNote(P('Press <b>Start</b> when you are ready.' + (best ? ' Your best: ' + best + '.' : '')), '', st.title);
      S.big = 'Ready?';
      renderMarks();
      meter(st.seconds + ' seconds');
      buttons({ next: 'Start' });
      S.extra.onNext = () => this.go();
    },
    go() {
      const st = S.step, tok = S.token;
      S.extra.score = 0; S.extra.end = Date.now() + st.seconds * 1000;
      this.newTarget();
      buttons({});
      stepNote('', '', st.title);
      stopTimer();
      S.timer = setInterval(() => {
        if (tok !== S.token) return stopTimer();
        const left = Math.max(0, Math.ceil((S.extra.end - Date.now()) / 1000));
        meter('⏱ ' + left + 's · Score ' + S.extra.score);
        if (left <= 0) { stopTimer(); this.done(); }
      }, 200);
    },
    newTarget() {
      let t;
      do t = LG.SQS[Math.floor(Math.random() * 64)]; while (t === S.extra.target);
      S.extra.target = t; S.big = t;
      renderMarks();
    },
    square(sq) {
      if (!S.extra.target || !S.timer) return;
      const ok = sq === S.extra.target;
      if (ok) S.extra.score++;
      S.marks = { [sq]: ok ? 'flash-ok' : 'flash-bad' };
      if (!ok) S.marks[S.extra.target] = 'miss';
      const tok = S.token;
      setTimeout(() => { if (tok === S.token) { S.marks = {}; renderMarks(); } }, ok ? 250 : 650);
      if (ok) this.newTarget(); else renderMarks();
      meter('⏱ ' + Math.max(0, Math.ceil((S.extra.end - Date.now()) / 1000)) + 's · Score ' + S.extra.score);
    },
    done() {
      const st = S.step, sc = S.extra.score;
      S.extra.target = null; S.big = String(sc); S.marks = {};
      renderMarks();
      meter('Score ' + sc);
      const best = ST.coords[st.orientation] || 0;
      if (sc > best) { ST.coords[st.orientation] = sc; save(); }
      if (sc < st.pass) {
        S.stepPen++;
        sfx('bad');
        setNote('bad', sc + ' squares', P('Aim for at least ' + st.pass + '. Say the square name out loud as you look for it: the letter tells you the column, the number the row.'), ICO.bad);
        buttons({ next: 'Try again' });
        S.extra.onNext = () => retry();
        return;
      }
      S.stepPen += sc >= st.good ? 0 : sc >= Math.round((st.pass + st.good) / 2) ? 1 : 2;
      stepOK(P('You named ' + sc + ' squares in ' + st.seconds + ' seconds' + (sc > best && best ? ', a new best!' : '.') + (sc < st.good ? ' Reach ' + st.good + ' for full marks.' : '')), sc >= st.good ? 'Great speed!' : 'Round complete');
      buttons({ next: true, retry: true });
    }
  };

  TYPES.line = {
    start(st) {
      S.g = new Chess();
      S.side = st.side;
      S.ply = 0;
      board.flip = st.side === 'b';
      showBoard(S.g, null);
      sidePill(st.side);
      stepNote('', '', st.title);
      buttons({ hint: true, retry: true });
      this.advance(S.token);
    },
    async advance(tok) {
      const st = S.step;
      while (S.ply < st.moves.length) {
        const turn = S.ply % 2 === 0 ? 'w' : 'b';
        meter('Move ' + (S.ply + 1) + ' of ' + st.moves.length);
        if (turn === S.side) { S.waiting = true; return; }
        const r = await oppPlays(st.moves[S.ply][0], tok, 650);
        if (!r || tok !== S.token) return;
        this.comment(S.ply, r.san, false);
        S.ply++;
      }
      meter('');
      stepOK(P('You played the whole line.'), 'Line complete!');
    },
    comment(ply, san, mine) {
      const st = S.step;
      const n = Math.floor(ply / 2) + 1;
      const lbl = (ply % 2 === 0 ? n + '. ' : n + '… ') + san;
      setNote(mine ? 'good' : '', lbl + (mine ? ' (your move)' : ''), P(esc(st.moves[ply][1] || '')), mine ? ICO.ok : ICO.move);
    },
    async move(from, to, promo) {
      const st = S.step, tok = S.token;
      const m = userMove(from, to, promo);
      if (!m) return;
      S.waiting = false;
      const v = LG.checkStep(st, { san: m.san, ply: S.ply });
      if (v.result !== 'miss') {
        S.extra.wrong = 0;
        this.comment(S.ply, m.san, true);
        S.ply++;
        await sleep(300);
        if (tok !== S.token) return;
        this.advance(tok);
        return;
      }
      S.extra.wrong = (S.extra.wrong || 0) + 1;
      const pun = (st.punish || []).find((p) => p.ply === S.ply && p.san.replace(/[+#]/g, '') === m.san.replace(/[+#]/g, ''));
      const mt = !pun && LG.mateIn1(S.g);
      if (pun || mt) {
        S.stepPen++;
        sfx('bad');
        setNote('bad', m.san + '? Watch what happens', P(pun ? esc(pun.text) : 'That allows checkmate: ' + esc(mt.san) + '.'), ICO.bad);
        let n = 0;
        for (const s of pun ? pun.reply : [mt]) { const r = await oppPlays(s, tok, 800); if (!r || tok !== S.token) return; n++; }
        await sleep(1800);
        if (tok !== S.token) return;
        for (let k = 0; k <= n; k++) S.g.undo();
        const h = S.g.history({ verbose: true }), lm = h[h.length - 1];
        S.last = lm ? { from: lm.from, to: lm.to } : null;
        board.set(S.g, S.last);
        stepNote(P('Try again: find a better move.'), 'hint', 'Your move');
        S.waiting = true;
        return;
      }
      miss(P(esc(m.san) + ' is a move, but not the one in this lesson.' + (S.extra.wrong >= 2 ? '' : ' Press Hint if you are stuck.')));
      undoUser(600);
    },
    hints(st) {
      const g = new Chess(S.g.fen());
      const m = S.ply < st.moves.length ? g.move(st.moves[S.ply][0]) : null;
      return m ? ['Move your ' + NAME[m.piece] + '.'] : [];
    },
    showAnswer() {
      const st = S.step;
      const m = new Chess(S.g.fen()).move(st.moves[S.ply][0]);
      if (m && S.waiting) { arrowFor(m.from + m.to); stepNote(P('The arrow shows the move: ' + esc(m.san) + '.'), 'hint', 'Here’s the move'); return true; }
      return false;
    }
  };

  // ---------- finishing ----------
  function finish() {
    const L = S.L;
    const stars = LG.starsFor(S.pens.reduce((a, b) => a + (b || 0), 0), S.graded);
    const rec = ST.lessons[L.id] || {};
    const firstTime = !rec.done;
    ST.lessons[L.id] = { done: true, stars: Math.max(rec.stars || 0, stars), last: stars, runs: (rec.runs || 0) + 1, at: Date.now() };
    save();
    // a replay only counts (daily goal) when it earns more stars than before
    const improved = firstTime || stars > (rec.stars || 0);
    try {
      if (PU.progress && PU.progress.recordLesson) {
        const ev = PU.progress.recordLesson({ id: L.id, stars: improved ? stars : 0, firstTime }) || [];
        const pick = (t) => ev.find((e) => e && e.type === t);
        const lv = pick('level'), goal = pick('goal'), stk = ev.find((e) => e && e.type === 'streak' && (e.n === 7 || e.n === 30));
        const text = lv ? 'Level ' + lv.level + '!' : stk ? stk.n + '-day streak!' : goal ? 'Daily goal reached' : '';
        if (text && PU.progress.toast) PU.progress.toast(text);
      }
    } catch (e) {}
    S.step = null; S.waiting = false;
    sfx('solved');
    $('lrnSteps').innerHTML = S.steps.map(() => '<i class="done"></i>').join('');
    meter('');
    buttons({});
    const z = zen();
    const idx = LESSONS.indexOf(L), nxt = LESSONS[idx + 1];
    let extra = '';
    if (L.theme) extra += '<button class="btn" type="button" data-lact="practice">Practice more ' + esc(L.title.toLowerCase()) + '</button>';
    if (L.section === 'openings') extra += '<button class="btn" type="button" data-lact="openings">Openings tab</button>';
    const pf = (L.steps.find((s) => s.playFrom) || {}).playFrom;
    if (pf && PU.playFrom) extra += '<button class="btn" type="button" data-lact="playfrom">Play it out vs a bot</button>';
    setNote('good', 'Lesson complete!', z ? '' : P(stars === 3 ? 'Perfect run: no mistakes and no hints.' : stars === 2 ? 'Nicely done. A cleaner run earns the third star.' : 'Finished! Run it again later for more stars.'), ICO.ok);
    $('lrnDone').hidden = false;
    $('lrnDone').innerHTML = (z ? '' : '<div class="lrn-bigstars">' + starHTML(stars) + '</div>') +
      '<div class="lrn-remember"><b>What to remember:</b> ' + esc(L.remember) + '</div>' +
      '<div class="actions lrn-done-btns">' + (nxt ? '<button class="btn primary" type="button" data-lact="next">Next: ' + esc(nxt.title) + '</button>' : '') +
      '<button class="btn" type="button" data-lact="again">Do it again</button><button class="btn" type="button" data-lact="home">All lessons</button>' + extra + '</div>';
    // phones: the finished card sits below the board, so bring it (and its Next lesson button) into view
    if (window.innerWidth <= 700) try { $('lrnDone').scrollIntoView({ block: 'center', behavior: PU.reduced && PU.reduced() ? 'auto' : 'smooth' }); } catch (e) {}
  }

  // ---------- events ----------
  view.addEventListener('click', (e) => {
    const t = e.target.closest('[data-lesson],[data-lact],[data-opt]');
    if (!t) return;
    if (t.dataset.lesson) return openLesson(t.dataset.lesson);
    if (t.dataset.opt !== undefined) return TYPES.quiz.answer(+t.dataset.opt);
    const a = t.dataset.lact, L = S.L;
    if (a === 'home') renderHome();
    else if (a === 'again' && L) openLesson(L.id);
    else if (a === 'next' && L) { const n = LESSONS[LESSONS.indexOf(L) + 1]; if (n) openLesson(n.id); }
    else if (a === 'openings') { if (PU.showView) PU.showView('openings'); }
    else if (a === 'practice' && L) {
      if (PU.puzzles && PU.puzzles.practice) { try { PU.puzzles.practice([L.theme]); } catch (err) { if (PU.showView) PU.showView('puzzles'); } } else if (PU.showView) PU.showView('puzzles');
    } else if (a === 'playfrom' && L && PU.playFrom) {
      const st = L.steps.find((s) => s.playFrom);
      try { PU.playFrom(Object.assign({ fen: st.fen, you: st.side || 'w' }, st.playFrom)); } catch (err) {}
    }
  });
  $('lrnHint').addEventListener('click', hint);
  $('lrnRetry').addEventListener('click', () => { if (S.step || S.steps.length) retry(); });
  $('lrnCheck').addEventListener('click', () => { const T = S.step && TYPES[S.step.type]; if (T && T.check) T.check(); });
  $('lrnNext').addEventListener('click', next);
  // h = hint, Enter = next step (same keys as Puzzles), only while the Learn tab is showing
  document.addEventListener('keydown', (e) => {
    if (document.body.dataset.view !== 'learn' || view.hidden) return;
    if (e.target.closest && e.target.closest('input,textarea,select')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.key === 'h' || e.key === 'H') && !$('lrnHint').hidden) { e.preventDefault(); hint(); }
    // Enter on a focused button or link already activates it
    else if (e.key === 'Enter' && !$('lrnNext').hidden && !(e.target.closest && e.target.closest('button,a'))) { e.preventDefault(); next(); }
  });
  document.addEventListener('pu:view', (e) => {
    if (e.detail === 'learn') { if (!S.L) renderHome(); return; }
    // leaving: the lesson stays where it was (engine replies are short and finish in the background);
    // a running square-naming round is stopped and starts again on return
    if (S.timer) { stopTimer(); if (S.step && S.step.type === 'coords') retry(); }
  });
  if (PU.progress && PU.progress.onChange) { try { PU.progress.onChange(() => { if (!S.L) renderHome(); }); } catch (e) {} }

  PU.learn = { open: openLesson, home: renderHome, lessons: LESSONS.map((l) => ({ id: l.id, title: l.title, section: l.section })), state: () => JSON.parse(JSON.stringify(ST)) };
  // for src/tools/learn-smoke.js (a headless browser run of every step)
  Object.defineProperty(PU.learn, '_t', { value: { S, TYPES, startStep, finish, next, hint, board, LG, LESSONS } });
  renderHome();
})();
