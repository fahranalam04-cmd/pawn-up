// Play bots, Game Review and Openings. Uses Stockfish 19 (WebAssembly, packed into the page) in a Web Worker,
// the shared board from core.js and the coach from coach.js.
(function () {
  'use strict';
  if (typeof Chess === 'undefined') return;
  const $ = (id) => document.getElementById(id);
  const FILES = 'abcdefgh';
  const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  const SIDE = { w: 'White', b: 'Black' };
  const other = (c) => (c === 'w' ? 'b' : 'w');
  const sound = (k) => { try { window.PU.sfx[k](); } catch (e) {} };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const uciOf = (m) => m.from + m.to + (m.promotion || '');
  const mv = (u) => (u.length > 4 ? { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] } : { from: u.slice(0, 2), to: u.slice(2, 4) });
  const sqIdx = (sq) => FILES.indexOf(sq[0]) + (+sq[1] - 1) * 8;
  const sqName = (i) => FILES[i % 8] + ((i >> 3) + 1);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pcSpan = (code) => '<span class="pc ' + code + '"></span>';
  // The Play tab is not on screen (the game and the bot's pending move carry on, but nothing speaks or plays a sound)
  const quietNow = () => document.body.dataset.view !== 'play';
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');

  const SVG = (d, extra) => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (extra || '') + '>' + d + '</svg>';
  const UI = {
    bulb: SVG('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>'),
    undo: SVG('<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>'),
    flip: SVG('<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>'),
    flag: SVG('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'),
    first: SVG('<path d="M6 5v14M18 5l-8 7 8 7"/>'),
    prev: SVG('<path d="m15 5-7 7 7 7"/>'),
    next: SVG('<path d="m9 5 7 7-7 7"/>'),
    last: SVG('<path d="M18 5v14M6 5l8 7-8 7"/>'),
    move: SVG('<path d="M5 12h14M13 6l6 6-6 6"/>'),
    ok: SVG('<path d="m5 12.5 4.5 4.5L19 7.5"/>', ' stroke-width="3"'),
    bad: SVG('<path d="M6 6l12 12M18 6 6 18"/>', ' stroke-width="3"'),
    chart: SVG('<path d="M4 19h16M7 15l3-4 3 2 4-6"/>'),
    eye: SVG('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
    book: SVG('<path d="M4 6.5C6.5 5.3 9 5.3 12 7c3-1.7 5.5-1.7 8-.5V18c-2.5-1.2-5-1.2-8 .5-3-1.7-5.5-1.7-8-.5z"/><path d="M12 7v11"/>')
  };
  const glyph = (t, size) => '<svg viewBox="0 0 24 24" aria-hidden="true"><text x="12" y="17" text-anchor="middle" font-size="' + (size || 14) + '" font-weight="800" fill="currentColor">' + t + '</text></svg>';
  // move classifications, in the order a review lists them
  const CLS = {
    brilliant: { label: 'Brilliant', ico: glyph('!!', 13), phrase: 'brilliant' },
    great: { label: 'Great', ico: glyph('!', 16), phrase: 'a great move' },
    best: { label: 'Best', ico: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3.6l2.5 5.2 5.6.7-4.1 3.9 1 5.6L12 16.3 7 19l1-5.6-4.1-3.9 5.6-.7z"/></svg>', phrase: 'the best move' },
    excellent: { label: 'Excellent', ico: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M7.5 10.5V20H4.2v-9.5zM9.3 20h7.4a2 2 0 0 0 2-1.6l1.1-5.3A2 2 0 0 0 17.8 11h-4l.7-3.5A1.7 1.7 0 0 0 11.6 6L9.3 10.6z"/></svg>', phrase: 'excellent' },
    good: { label: 'Good', ico: SVG('<path d="m5 12.5 4.5 4.5L19 7.5"/>', ' stroke-width="3.2"'), phrase: 'good' },
    book: { label: 'Book', ico: SVG('<path d="M4 6.5C6.5 5.3 9 5.3 12 7c3-1.7 5.5-1.7 8-.5V18c-2.5-1.2-5-1.2-8 .5-3-1.7-5.5-1.7-8-.5z"/><path d="M12 7v11"/>', ' stroke-width="2.4"'), phrase: 'a book move' },
    inaccuracy: { label: 'Inaccuracy', ico: glyph('?!', 13), phrase: 'an inaccuracy' },
    mistake: { label: 'Mistake', ico: glyph('?', 16), phrase: 'a mistake' },
    miss: { label: 'Miss', ico: SVG('<path d="M7 7l10 10M17 7 7 17"/>', ' stroke-width="3.2"'), phrase: 'a miss' },
    blunder: { label: 'Blunder', ico: glyph('??', 13), phrase: 'a blunder' }
  };
  const CLS_ORDER = Object.keys(CLS);
  window.PU.clsIco = (c) => (CLS[c] ? CLS[c].ico : '');
  const GOODISH = ['brilliant', 'great', 'best', 'excellent', 'good', 'book'];
  const ci = (c) => '<span class="ci" style="--cc:var(--c-' + c + ')">' + CLS[c].ico + '</span>';
  const ARROW = { best: 'rgb(129, 182, 76)', next: 'rgb(72, 193, 249)', bad: 'rgb(235, 97, 80)' };

  // Opening lessons. Each move has a short comment explaining why it is played.
  // group: w = openings for White, e4 = Black's defenses against 1.e4, d4 = Black's defenses against 1.d4
  const LESSONS = [
    {
      id: 'italian', name: 'Italian Game', side: 'w', group: 'w', tag: 'Best first opening for White',
      blurb: 'Fast development, a quick castle and a bishop aimed at Black’s weakest square, f7. Easy to learn and played at every level.',
      ideas: ['Put pawns on e4 and c3, then d3 or d4, for a strong center.', 'Your c4 bishop points at f7, which only Black’s king defends at the start.', 'Castle early, then bring the b1 knight round to g3 via d2 and f1.'],
      watch: 'If Black plays 3...Nf6 you can try 4.Ng5, attacking f7 twice. After 4...d5 5.exd5 Nxd5? 6.Nxf7! (the Fried Liver) is very dangerous for Black. Learn it in the Fried Liver lesson.',
      line: [
        ['e4', 'Take the center with a pawn. It also opens lines for your queen and your light-squared bishop.'],
        ['e5', 'Black claims an equal share of the center.'],
        ['Nf3', 'Develop a knight toward the center and attack the pawn on e5.'],
        ['Nc6', 'Black develops a knight and defends e5.'],
        ['Bc4', 'The bishop aims at f7. At the start of the game, only Black’s king protects that square.'],
        ['Bc5', 'Black copies you. This bishop eyes your f2 square. This is the Giuoco Piano, the “quiet game”.'],
        ['c3', 'Prepare d4 to build a big pawn center. It also takes the d4 square away from Black’s knight.'],
        ['Nf6', 'Black develops and attacks your e4 pawn.'],
        ['d3', 'The calm plan: protect e4 and keep a solid center. Playing d4 straight away is sharper.'],
        ['d6', 'Black supports e5 and opens a diagonal for the c8 bishop.'],
        ['O-O', 'Castle early. Your king is safe and your rook can join the game.'],
        ['O-O', 'Black castles too.'],
        ['Re1', 'The rook supports e4. The plan is Nbd2, Nf1 and Ng3, a classic Italian knight route toward Black’s king.'],
        ['a6', 'Black makes room for the bishop to drop back to a7, so it can’t be chased by b4 or d4.'],
        ['Nbd2', 'Develop your last minor piece. Next comes Nf1, then Ng3, or a4 and b4 to gain space on the queenside.']
      ]
    },
    {
      id: 'ruy', name: 'Ruy Lopez', side: 'w', group: 'w', tag: 'The classic for White',
      blurb: 'Also called the Spanish Opening. The bishop puts pressure on the knight that defends e5, and White builds slow, lasting pressure.',
      ideas: ['Bb5 attacks the knight that guards e5.', 'Re1 and c3 prepare d4 for a strong center.', 'Your bishop usually retreats to b3, then c2, and keeps aiming at Black’s king.'],
      watch: 'Don’t grab e5 too early. After 4.Bxc6 dxc6 5.Nxe5?, Black plays 5...Qd4!, attacking your knight and e4 at the same time, and wins the pawn back.',
      line: [
        ['e4', 'Take the center.'],
        ['e5', 'Black takes an equal share.'],
        ['Nf3', 'Develop and attack e5.'],
        ['Nc6', 'Black defends e5.'],
        ['Bb5', 'The Spanish bishop. It attacks the knight that defends e5, so e5 may become weak later.'],
        ['a6', 'The Morphy Defense: Black asks the bishop what it wants right away.'],
        ['Ba4', 'Keep the pressure on the knight. Taking it with 4.Bxc6 is the Exchange Variation.'],
        ['Nf6', 'Black develops and attacks e4.'],
        ['O-O', 'Castle. e4 looks loose, but after 5...Nxe4 6.d4 or 6.Re1 you win the pawn back with a strong game.'],
        ['Be7', 'The Closed Ruy Lopez. Black develops and gets ready to castle.'],
        ['Re1', 'Now e4 is protected, and Bxc6 followed by Nxe5 is a real threat.'],
        ['b5', 'Black chases the bishop and stops that threat.'],
        ['Bb3', 'The bishop keeps aiming at f7 from a safe square.'],
        ['d6', 'Black supports e5 and frees the c8 bishop.'],
        ['c3', 'Give the bishop a home on c2 later and prepare d4.'],
        ['O-O', 'Black castles.'],
        ['h3', 'Stop ...Bg4 from pinning your knight before you play d4. This is one of the most famous positions in chess.']
      ]
    },
    {
      id: 'scotch', name: 'Scotch Game', side: 'w', group: 'w', tag: 'Open and direct',
      blurb: 'White opens the center on move three. Easy to play: your pieces get active squares right away.',
      ideas: ['3.d4 opens the center before Black is ready.', 'Your knight on d4 is strong. Defend it with Be3 and c3.', 'Develop quickly, castle, and use your space.'],
      watch: 'If Black plays 4...Qh4, don’t panic about e4. Defend it with 5.Nc3 and keep developing.',
      line: [
        ['e4', 'Take the center.'],
        ['e5', 'Black takes an equal share.'],
        ['Nf3', 'Develop and attack e5.'],
        ['Nc6', 'Black defends e5.'],
        ['d4', 'Open the center right away and challenge e5.'],
        ['exd4', 'Black takes. Defending with 3...d6 would leave Black cramped.'],
        ['Nxd4', 'Recapture. Your knight now stands in the middle of the board.'],
        ['Bc5', 'Black attacks your knight.'],
        ['Be3', 'Defend the knight while developing a piece.'],
        ['Qf6', 'Black adds more pressure on d4.'],
        ['c3', 'Rock-solid support for the knight.'],
        ['Nge7', 'Black develops, keeping the f-file open for the queen.'],
        ['Bc4', 'Develop with an eye on f7, then castle.'],
        ['O-O', 'Black castles.'],
        ['O-O', 'Both kings are safe. You have more space in the center.']
      ]
    },
    {
      id: 'fried', name: 'Fried Liver Attack', side: 'w', group: 'w', tag: 'A trap that wins games',
      blurb: 'An aggressive line from the Italian. If Black makes one natural-looking mistake, White sacrifices a knight and hunts the king.',
      ideas: ['4.Ng5 attacks f7 twice: with the knight and the bishop.', 'If Black recaptures 5...Nxd5, 6.Nxf7! drags the king out.', 'Then Qf3+ and Nc3 attack the pinned knight on d5.'],
      watch: 'Black’s best reply to 4.Ng5 is 5...Na5 after 4...d5 5.exd5. Learn that line in the Two Knights Defense lesson so you know both sides.',
      line: [
        ['e4', 'Take the center.'],
        ['e5', 'Black takes an equal share.'],
        ['Nf3', 'Develop and attack e5.'],
        ['Nc6', 'Black defends e5.'],
        ['Bc4', 'Aim at f7.'],
        ['Nf6', 'The Two Knights Defense. Black attacks e4 instead of copying you.'],
        ['Ng5', 'Now f7 is attacked twice: by the knight and the bishop. It’s only defended once, by the king.'],
        ['d5', 'Black blocks the bishop’s path to f7. This is the right idea.'],
        ['exd5', 'Take the pawn, and open the bishop’s line again.'],
        ['Nxd5', 'This natural recapture is a mistake. 5...Na5 was correct.'],
        ['Nxf7', 'The Fried Liver! You give up the knight to pull Black’s king out.'],
        ['Kxf7', 'Black takes. The king is now stuck in the middle of the board.'],
        ['Qf3+', 'Check, and you attack the knight on d5 again.'],
        ['Ke6', 'The only way to keep the d5 knight. The king is very exposed.'],
        ['Nc3', 'Pile up on the pinned knight. White has a crushing attack.']
      ]
    },
    {
      id: 'qg', name: 'Queen’s Gambit', side: 'w', group: 'w', tag: 'Best d4 opening',
      blurb: 'White offers the c-pawn to pull Black’s d-pawn away from the center. It isn’t a real gambit: you usually win the pawn back.',
      ideas: ['c4 attacks d5 from the side.', 'Nc3 and Bg5 add more pressure on d5.', 'A common plan later: cxd5, then push the b-pawn up the board (the minority attack).'],
      watch: 'The Elephant Trap: if Black plays 4...Nbd7 and you go 5.cxd5 exd5 6.Nxd5??, then 6...Nxd5! 7.Bxd8 Bb4+ wins a piece for Black. Count the defenders before grabbing d5.',
      line: [
        ['d4', 'Take the center with the queen’s pawn. It’s protected by your queen.'],
        ['d5', 'Black takes an equal share.'],
        ['c4', 'The Queen’s Gambit. Attack d5 from the side.'],
        ['e6', 'The Queen’s Gambit Declined. Black holds d5 with a pawn.'],
        ['Nc3', 'Add a second attacker on d5.'],
        ['Nf6', 'Black adds a defender.'],
        ['Bg5', 'Pin the knight to the queen, so it defends d5 less well.'],
        ['Be7', 'Black breaks the pin.'],
        ['e3', 'Free your light-squared bishop and protect d4.'],
        ['O-O', 'Black castles.'],
        ['Nf3', 'Develop your last minor piece before castling.'],
        ['Nbd7', 'Black develops quietly.'],
        ['Rc1', 'The rook goes to the c-file, which will open after cxd5.'],
        ['c6', 'Black makes d5 even stronger.'],
        ['Bd3', 'Develop and get ready to castle. You have a little more space.']
      ]
    },
    {
      id: 'london', name: 'London System', side: 'w', group: 'w', tag: 'Same setup every game',
      blurb: 'A system, not a long line to memorize. White plays the same solid setup against almost anything.',
      ideas: ['Bring the dark bishop to f4 before playing e3.', 'Pawns go to d4, e3 and c3: a strong triangle.', 'Then Nbd2, Bd3 and castle. Later, Ne5 or e4 gives you play.'],
      watch: 'Watch out for an early ...Qb6 hitting your b2 pawn. Answer it with Qb3 or Qc1 instead of letting the pawn fall.',
      line: [
        ['d4', 'Take the center.'],
        ['d5', 'Black takes an equal share.'],
        ['Bf4', 'Develop the dark bishop first, before e3 locks it in.'],
        ['Nf6', 'Black develops.'],
        ['e3', 'Support d4 and free your light-squared bishop.'],
        ['e6', 'Black does the same.'],
        ['Nf3', 'Develop toward the center.'],
        ['c5', 'Black attacks your center.'],
        ['c3', 'Keep d4 strong. Your pawns now form a sturdy triangle.'],
        ['Nc6', 'Black adds pressure on d4.'],
        ['Nbd2', 'This knight supports e4 later and stays flexible.'],
        ['Bd6', 'Black offers to trade off your good bishop.'],
        ['Bg3', 'Keep your bishop on its diagonal. If ...Bxg3, hxg3 opens the h-file for your rook.'],
        ['O-O', 'Black castles.'],
        ['Bd3', 'Aim your bishop at Black’s king. Castle next, then think about Ne5 or e4.']
      ]
    },
    {
      id: 'scholar', name: 'Stopping Scholar’s Mate', side: 'b', group: 'e4', tag: 'Every beginner needs this',
      blurb: 'The four-move checkmate, Qxf7#, catches lots of new players. Here is how to stop it calmly and come out ahead.',
      ideas: ['The target is always f7, guarded only by your king.', 'Block the queen’s line with ...g6, or defend f7 with ...Qe7 or ...Nf6 at the right moment.', 'Develop with tempo: every move that attacks the queen wins you time.'],
      watch: 'Don’t play 3...Nf6?? in this exact position: Qxf7 is checkmate. Always ask, “what does the queen threaten?”',
      line: [
        ['e4', 'White takes the center.'],
        ['e5', 'You take an equal share.'],
        ['Qh5', 'The queen comes out early. It attacks e5 and eyes f7.'],
        ['Nc6', 'Defend e5 with a developing move.'],
        ['Bc4', 'Now Qxf7 is checkmate if you do nothing.'],
        ['g6', 'Block the queen’s diagonal and attack her at the same time.'],
        ['Qf3', 'The queen moves and attacks f7 again.'],
        ['Nf6', 'Block the f-file with a developing move. f7 is safe now.'],
        ['Qb3', 'White keeps trying: queen and bishop both aim at f7.'],
        ['Qe7', 'Calmly defend f7. Next ...Nd4 will chase the queen again.'],
        ['Nc3', 'White develops.'],
        ['Nd4', 'Hit the queen and gain more time. You are better developed and White’s queen is wandering.']
      ]
    },
    {
      id: 'twoknights', name: 'Two Knights Defense', side: 'b', group: 'e4', tag: 'Answer to the Italian',
      blurb: 'Meet 1.e4 e5 2.Nf3 Nc6 3.Bc4 with ...Nf6. You’ll need to know what to do against the dangerous 4.Ng5.',
      ideas: ['3...Nf6 counterattacks e4 instead of copying White.', 'Against 4.Ng5, block with 4...d5.', 'After 5.exd5, play 5...Na5! Never 5...Nxd5? (that allows the Fried Liver).'],
      watch: 'If White plays the quiet 4.d3, just develop: ...Be7 or ...Bc5, castle, then ...d6.',
      line: [
        ['e4', 'White takes the center.'],
        ['e5', 'You take an equal share.'],
        ['Nf3', 'White attacks e5.'],
        ['Nc6', 'Defend e5.'],
        ['Bc4', 'The Italian: White’s bishop aims at f7.'],
        ['Nf6', 'Counterattack e4 instead of copying White.'],
        ['Ng5', 'White attacks f7 twice.'],
        ['d5', 'Block the bishop’s line to f7.'],
        ['exd5', 'White takes the pawn.'],
        ['Na5', 'The key move! Attack the bishop instead of recapturing on d5.'],
        ['Bb5+', 'White keeps the extra pawn and gives check.'],
        ['c6', 'Block the check and attack the pawn on d5.'],
        ['dxc6', 'White takes.'],
        ['bxc6', 'Recapture. You are a pawn down, but your pieces will develop fast.'],
        ['Be2', 'The bishop retreats.'],
        ['h6', 'Chase the knight away from g5.'],
        ['Nf3', 'The knight goes back.'],
        ['e4', 'Gain space and kick the knight again.'],
        ['Ne5', 'The knight jumps forward.'],
        ['Bd6', 'Develop and attack the knight. Your active pieces make up for the pawn.']
      ]
    },
    {
      id: 'sicilian', name: 'Sicilian Defense', side: 'b', group: 'e4', tag: 'Fight for a win',
      blurb: 'The most popular answer to 1.e4. Black fights for the center from the side and gets an unbalanced game with chances for both players.',
      ideas: ['1...c5 controls d4 without copying White.', 'After ...cxd4 you have two center pawns against White’s one.', 'Black plays on the queenside (...a6, ...b5) and in the center (...e5 or ...d5).'],
      watch: 'Against the Smith-Morra Gambit (2.d4 cxd4 3.c3), taking 3...dxc3 is fine, but develop fast with ...Nc6, ...d6, ...e6 and ...Nf6 before grabbing more.',
      line: [
        ['e4', 'White takes the center.'],
        ['c5', 'Control d4 from the side. Unbalanced and ambitious.'],
        ['Nf3', 'White develops and prepares d4.'],
        ['d6', 'Control e5 and open a line for your c8 bishop.'],
        ['d4', 'White opens the center.'],
        ['cxd4', 'Trade your wing pawn for White’s center pawn.'],
        ['Nxd4', 'White recaptures. You now have two center pawns to White’s one.'],
        ['Nf6', 'Develop and attack e4.'],
        ['Nc3', 'White defends e4.'],
        ['a6', 'The Najdorf: control b5 and keep your options open.'],
        ['Be2', 'A calm development.'],
        ['e5', 'Kick the knight out of the center and claim space.'],
        ['Nb3', 'The knight retreats.'],
        ['Be7', 'Develop and get ready to castle.'],
        ['O-O', 'White castles.'],
        ['O-O', 'You castle. Next comes ...Be6, ...Nbd7 and later ...b5 or ...d5.']
      ]
    },
    {
      id: 'french', name: 'French Defense', side: 'b', group: 'e4', tag: 'Solid counterpunch',
      blurb: 'Black prepares ...d5 so it can challenge e4 with a pawn that is already supported, then attacks White’s pawn chain.',
      ideas: ['...e6 then ...d5 hits e4 straight away.', 'When White pushes e5, attack the chain at its base with ...c5.', 'Pile up on d4 with ...Nc6, ...Qb6 and ...cxd4.'],
      watch: 'Your c8 bishop is often stuck behind the e6 pawn. Plans like ...b6 and ...Ba6, or ...Bd7 and ...Be8, help it find a job.',
      line: [
        ['e4', 'White takes the center.'],
        ['e6', 'Prepare ...d5 with pawn support.'],
        ['d4', 'White builds a big center.'],
        ['d5', 'Challenge e4 right away.'],
        ['Nc3', 'White defends e4.'],
        ['Nf6', 'The Classical French: attack e4 again.'],
        ['e5', 'White gains space and kicks your knight.'],
        ['Nfd7', 'The knight steps back. It will support ...c5.'],
        ['f4', 'White supports e5 with another pawn.'],
        ['c5', 'Strike at the base of White’s pawn chain, d4.'],
        ['Nf3', 'White defends d4.'],
        ['Nc6', 'More pressure on d4.'],
        ['Be3', 'White defends d4 again.'],
        ['cxd4', 'Open the c-file.'],
        ['Nxd4', 'White recaptures.'],
        ['Bc5', 'Attack the knight again. You have good counterplay against White’s center.']
      ]
    },
    {
      id: 'caro', name: 'Caro-Kann Defense', side: 'b', group: 'e4', tag: 'Safe and sound',
      blurb: 'Like the French, but Black keeps the light-squared bishop free. Very solid, and good for players who don’t like early chaos.',
      ideas: ['...c6 prepares ...d5 without blocking the c8 bishop.', 'Develop the bishop to f5 before playing ...e6.', 'Build a sturdy structure, then castle and play ...c5 or ...e5 later.'],
      watch: 'Careful with 4...Nd7 5.Qe2: if you play 5...Ngf6??, then 6.Nd6# is a smothered checkmate.',
      line: [
        ['e4', 'White takes the center.'],
        ['c6', 'Prepare ...d5 while keeping the c8 bishop free.'],
        ['d4', 'White builds the center.'],
        ['d5', 'Challenge e4.'],
        ['Nc3', 'White defends e4.'],
        ['dxe4', 'Take, so you can develop your bishop with tempo.'],
        ['Nxe4', 'White recaptures.'],
        ['Bf5', 'Develop the bishop outside your pawn chain and hit the knight.'],
        ['Ng3', 'The knight attacks your bishop.'],
        ['Bg6', 'Keep the bishop on its good diagonal.'],
        ['h4', 'White threatens h5 to trap the bishop.'],
        ['h6', 'Give the bishop an escape square on h7.'],
        ['Nf3', 'White develops.'],
        ['Nd7', 'Develop, and stop Ne5 from hitting your bishop.'],
        ['h5', 'White gains space.'],
        ['Bh7', 'The bishop is safe on h7.'],
        ['Bd3', 'White offers a trade of bishops.'],
        ['Bxd3', 'Trade. Fewer pieces means less danger for you.'],
        ['Qxd3', 'White recaptures.'],
        ['e6', 'Now play ...e6. Next: ...Ngf6, ...Be7 or ...Qc7, and castle.']
      ]
    },
    {
      id: 'scandi', name: 'Scandinavian Defense', side: 'b', group: 'e4', tag: 'Simple to learn',
      blurb: 'Hit e4 on move one. The game opens up immediately and Black gets an easy, clear setup.',
      ideas: ['1...d5 attacks e4 at once.', 'After the trade, put your queen on a5, where it’s safe and pins the c3 knight.', 'Play ...c6 to give the queen a retreat, then ...Bf5, ...e6 and castle.'],
      watch: 'Your queen is out early. Keep an eye on Nd5, Nb5 and Bd2 tricks that hit her, and always know where she can retreat.',
      line: [
        ['e4', 'White takes the center.'],
        ['d5', 'Challenge e4 straight away.'],
        ['exd5', 'White takes.'],
        ['Qxd5', 'Recapture with the queen.'],
        ['Nc3', 'White attacks your queen while developing.'],
        ['Qa5', 'Step aside to a safe square. Your queen also pins the c3 knight against the king.'],
        ['d4', 'White takes the center.'],
        ['Nf6', 'Develop.'],
        ['Nf3', 'White develops.'],
        ['c6', 'Give your queen a retreat on c7 and control b5 and d5.'],
        ['Bc4', 'White develops the bishop.'],
        ['Bf5', 'Develop your bishop before ...e6 locks it in.'],
        ['Bd2', 'White unpins the knight.'],
        ['e6', 'A solid setup. Next ...Bb4, ...Nbd7 and castle.']
      ]
    },
    {
      id: 'qgd', name: 'Queen’s Gambit Declined', side: 'b', group: 'd4', tag: 'Rock solid',
      blurb: 'Hold d5 with a pawn and develop calmly. One of the most trusted defenses in chess history.',
      ideas: ['...e6 supports d5 so you never lose the center.', 'Develop ...Nf6, ...Be7, castle.', 'Your problem piece is the c8 bishop: ...b6 and ...Bb7 gives it a job.'],
      watch: 'The Elephant Trap works for you: after 4...Nbd7 5.cxd5 exd5, if White grabs 6.Nxd5??, play 6...Nxd5! 7.Bxd8 Bb4+ and you win a piece.',
      line: [
        ['d4', 'White takes the center.'],
        ['d5', 'Take an equal share.'],
        ['c4', 'The Queen’s Gambit.'],
        ['e6', 'Decline: hold d5 with a pawn.'],
        ['Nc3', 'White adds pressure on d5.'],
        ['Nf6', 'Add a defender.'],
        ['Bg5', 'White pins your knight.'],
        ['Be7', 'Break the pin.'],
        ['e3', 'White frees the light bishop.'],
        ['O-O', 'Castle early.'],
        ['Nf3', 'White develops.'],
        ['h6', 'Ask the bishop what it wants.'],
        ['Bh4', 'The bishop keeps the pin.'],
        ['b6', 'The Tartakower: your c8 bishop will go to b7, where it has a great diagonal.']
      ]
    },
    {
      id: 'slav', name: 'Slav Defense', side: 'b', group: 'd4', tag: 'Solid, active bishop',
      blurb: 'Support d5 with the c-pawn instead of the e-pawn, so your light-squared bishop can come out first.',
      ideas: ['...c6 supports d5 and keeps the c8 bishop free.', 'Develop the bishop to f5 or g4 before ...e6.', 'Then ...e6, ...Bb4 or ...Be7, and castle.'],
      watch: 'Don’t try to hold on to the c4 pawn with ...b5 once White has played a4. It usually costs you more than it’s worth.',
      line: [
        ['d4', 'White takes the center.'],
        ['d5', 'Take an equal share.'],
        ['c4', 'The Queen’s Gambit.'],
        ['c6', 'The Slav: support d5 and keep your bishop free.'],
        ['Nf3', 'White develops.'],
        ['Nf6', 'Develop.'],
        ['Nc3', 'White adds pressure on d5.'],
        ['dxc4', 'Take the pawn now. White has to spend time winning it back.'],
        ['a4', 'White stops ...b5, which would hold on to the pawn.'],
        ['Bf5', 'Develop your bishop actively before ...e6.'],
        ['e3', 'White prepares to take back on c4.'],
        ['e6', 'Now ...e6, with the bishop already outside the pawn chain.'],
        ['Bxc4', 'White wins the pawn back.'],
        ['Bb4', 'Pin the c3 knight and get ready to castle.'],
        ['O-O', 'White castles.'],
        ['O-O', 'You castle. A comfortable, solid position.']
      ]
    },
    {
      id: 'kid', name: 'King’s Indian Defense', side: 'b', group: 'd4', tag: 'Attack the king',
      blurb: 'Let White build a big center, then hit it with ...e5 and attack on the kingside. Exciting and full of plans.',
      ideas: ['Fianchetto: ...g6 and ...Bg7, then castle.', 'Strike the center with ...e5 (or ...c5).', 'When the center locks, play ...Nd7 or ...Ne8 and ...f5 to attack the king.'],
      watch: 'The kingside attack takes time. Don’t open the center when your pieces aren’t ready, and keep an eye on White’s queenside pawn storm (c5, b4).',
      line: [
        ['d4', 'White takes the center.'],
        ['Nf6', 'Develop and stop e4 for now.'],
        ['c4', 'White grabs more space.'],
        ['g6', 'Prepare the fianchetto: your bishop goes to g7.'],
        ['Nc3', 'White prepares e4.'],
        ['Bg7', 'The bishop on the long diagonal will press on d4.'],
        ['e4', 'White builds a big center.'],
        ['d6', 'Control e5 and prepare ...e5.'],
        ['Nf3', 'White develops.'],
        ['O-O', 'Castle before starting the fight.'],
        ['Be2', 'White develops.'],
        ['e5', 'The key counterpunch at White’s center.'],
        ['O-O', 'White castles.'],
        ['Nc6', 'Add pressure on d4.'],
        ['d5', 'White closes the center.'],
        ['Ne7', 'The knight heads toward the kingside. Plan: ...Nd7 or ...Ne8, then ...f5.']
      ]
    },
    {
      id: 'nimzo', name: 'Nimzo-Indian Defense', side: 'b', group: 'd4', tag: 'Smart pressure',
      blurb: 'Pin White’s knight so it can’t help play e4. A flexible, respected defense against 1.d4 2.c4.',
      ideas: ['...Bb4 pins the c3 knight and fights for e4.', 'You may trade ...Bxc3 to give White doubled pawns.', 'Hit the center with ...d5 and ...c5.'],
      watch: 'If you trade your bishop for the knight, keep the position closed. White’s two bishops love open lines.',
      line: [
        ['d4', 'White takes the center.'],
        ['Nf6', 'Develop and stop e4.'],
        ['c4', 'White takes space.'],
        ['e6', 'Open the f8 bishop’s path.'],
        ['Nc3', 'White prepares e4.'],
        ['Bb4', 'Pin the knight so it can’t support e4.'],
        ['e3', 'A solid answer from White.'],
        ['O-O', 'Castle.'],
        ['Bd3', 'White develops.'],
        ['d5', 'Claim the center.'],
        ['Nf3', 'White develops.'],
        ['c5', 'Hit d4 as well. Your pieces are active and your king is safe.']
      ]
    }
  ];


  // ---------- opening book (lichess-org/chess-openings, CC0) ----------
  const BOOK = /*BOOK*/;
  const epdOf = (fen) => fen.split(' ').slice(0, 4).join(' ');
  const h32 = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); };
  const bookEntry = (fen) => BOOK.pos[h32(epdOf(fen))] || null;
  function openingName(fens) {
    let name = null;
    for (const f of fens) { const e = bookEntry(f); if (e && e[0] >= 0) name = BOOK.names[e[0]][1]; }
    return name;
  }

  // ---------- engine ----------
  // ENGINE-BEGIN
  // The Stockfish job queue. No DOM or page state (it only needs setTimeout), so src/tools/headless-test.js can
  // slice this block out of play.js and drive it in Node with a fake worker.
  //   makers: [{ make: () => Worker, ms: boot timeout, kind: 'fast' | 'slow' }], tried in order until one says uciok
  //   analyse(fen, { depth, multipv, movetime, searchmoves, tag, pos }) -> Promise<{ best, lines } | null>
  //   pos: the UCI position command with the game's moves (Coach.positionCmd); fen stays the position searched
  // A worker that dies after booting (an Emscripten abort, out of memory on a phone) never sends its bestmove, so it
  // is caught twice over: a worker error, and a watchdog on every search (its time budget plus a grace period, then
  // "stop" and a short wait). Either way the search running and every search queued get null, the worker is thrown
  // away and the next search boots a new one; a WASM build that crashes twice is skipped for asm.js after that.
  function makeEngine(makers, opt) {
    opt = opt || {};
    const GRACE = opt.grace || 5000, SLOW_GRACE = opt.slowGrace || 15000, STOP_GRACE = opt.stopGrace || 3000;
    // how long a "stop" may take to bring the bestmove (the old asm.js build may only see it between iterations)
    const stopGrace = () => (kind === 'slow' ? SLOW_GRACE : STOP_GRACE);
    const NO_TIME = opt.noTime || 30000;   // budget of a search with no movetime
    const MAX_CRASHES = 4, FAST_STRIKES = 2;
    let worker = null, booting = null, cur = null, kind = '', dog = 0, crashes = 0, fastCrashes = 0;
    const queue = [];
    const listeners = [];
    const PAUSABLE = ['coach', 'review'];
    const afterBots = () => { let k = 0; while (k < queue.length && queue[k].opt.tag === 'bot') k++; return k; };
    const setStatus = (s) => listeners.forEach((f) => f(s, kind));
    const POS = /^position fen [^\n]+$/;
    function attempt(m) {
      return new Promise((res, rej) => {
        let w;
        try { w = m.make(); } catch (e) { rej(e); return; }
        const t = setTimeout(() => { try { w.terminate(); } catch (e) {} rej(new Error('timeout')); }, m.ms);
        w.onerror = (e) => { clearTimeout(t); try { w.terminate(); } catch (x) {} rej(e); };
        w.onmessage = (e) => { if (e.data === 'uciok') { clearTimeout(t); res(w); } };
        try { w.postMessage('uci'); } catch (e) { clearTimeout(t); rej(e); }
      });
    }
    function boot() {
      if (!booting) {
        setStatus('loading');
        let list = fastCrashes >= FAST_STRIKES ? makers.filter((m) => m.kind !== 'fast') : makers;
        if (!list.length) list = makers;
        let p = Promise.reject(new Error('no engine'));
        list.forEach((m) => { p = p.catch(() => attempt(m).then((w) => { kind = m.kind; return w; })); });
        booting = p.then((w) => {
          worker = w;
          // kept for the worker's whole life: a crash mid-game must not leave the queue waiting forever
          w.onerror = (e) => { if (e && e.preventDefault) e.preventDefault(); crash(w); };
          w.onmessageerror = () => crash(w);
          w.onmessage = (e) => { if (worker === w) onLine(String(e.data)); };
          w.postMessage('setoption name Hash value 32');
          setStatus('ready');
          return w;
        }).catch((e) => { setStatus('failed'); throw e; });
      }
      return booting;
    }
    // the worker died (or stopped answering): every search waiting on it gets null, and the next one reboots
    function crash(w) {
      if (!w || w !== worker) return;
      const j = cur;
      clearTimeout(dog); dog = 0;
      worker = null; cur = null; booting = null;
      try { w.terminate(); } catch (e) {}
      crashes++;
      if (kind === 'fast') fastCrashes++;
      if (crashes >= MAX_CRASHES) {
        // it keeps dying (four times without one search finishing): stop rebooting (the page says to reload)
        booting = Promise.reject(new Error('the engine keeps crashing'));
        booting.catch(() => {});
        setStatus('failed');
      } else setStatus('crashed');
      if (j) j.resolve(null);
      queue.splice(0).forEach((q) => q.resolve(null));
    }
    // watchdog for the search j: after ms, ask for "stop"; no bestmove even then means the worker is dead
    function arm(j, ms) {
      clearTimeout(dog);
      const w = worker;
      dog = setTimeout(() => {
        if (cur !== j || worker !== w) return;
        try { w.postMessage('stop'); } catch (e) { crash(w); return; }
        dog = setTimeout(() => { if (cur === j) crash(w); }, stopGrace());
      }, ms);
    }
    // send "stop" to the running search; its bestmove must now come quickly
    function stopCur() {
      const w = worker;
      try { w.postMessage('stop'); } catch (e) { crash(w); return; }
      clearTimeout(dog);
      const j = cur;
      dog = setTimeout(() => { if (cur === j) crash(w); }, stopGrace());
    }
    function onLine(line) {
      if (!cur) return;
      if (line.startsWith('info') && line.includes(' pv ') && line.includes(' score ') && !/ (lowerbound|upperbound)/.test(line)) {
        const k = +((/ multipv (\d+)/.exec(line) || [0, 1])[1]);
        const d = +((/ depth (\d+)/.exec(line) || [0, 0])[1]);
        const sc = / score (cp|mate) (-?\d+)/.exec(line);
        if (!sc) return;
        const l = { depth: d, pv: line.split(' pv ')[1].trim().split(' ') };
        l[sc[1]] = +sc[2];
        cur.lines[k - 1] = l;
      } else if (line.startsWith('bestmove')) {
        clearTimeout(dog); dog = 0;
        crashes = 0;   // only crashes in a row count toward giving up
        const j = cur; cur = null;
        if (j.requeue && !j.cancelled) { j.requeue = false; j.lines = []; queue.splice(afterBots(), 0, j); pump(); return; }
        const white = j.fen.split(' ')[1] === 'w';
        // scores come from the side to move: turn them into White's point of view
        const lines = j.lines.filter(Boolean).map((l) => {
          const o = { depth: l.depth, pv: l.pv };
          if (l.mate !== undefined) o.mate = white ? l.mate : -l.mate; else o.cp = white ? l.cp : -l.cp;
          return o;
        });
        j.resolve(j.cancelled ? null : { best: line.split(' ')[1], lines });
        pump();
      }
    }
    async function pump() {
      if (cur || !queue.length) return;
      try { await boot(); } catch (e) { queue.splice(0).forEach((j) => j.resolve(null)); return; }
      if (cur || !queue.length || !worker) return;
      cur = queue.shift();
      const o = cur.opt, w = worker;
      arm(cur, (o.movetime || NO_TIME) + (kind === 'slow' ? SLOW_GRACE : GRACE));
      try {
        w.postMessage('setoption name MultiPV value ' + (o.multipv || 1));
        w.postMessage(typeof o.pos === 'string' && POS.test(o.pos) ? o.pos : 'position fen ' + cur.fen);
        w.postMessage('go depth ' + (o.depth || 12) + (o.movetime ? ' movetime ' + o.movetime : '') + (o.searchmoves ? ' searchmoves ' + o.searchmoves : ''));
      } catch (e) { crash(w); }
    }
    return {
      analyse(fen, opt) {
        return new Promise((resolve) => {
          const job = { fen, opt: opt || {}, resolve, lines: [] };
          if (job.opt.tag === 'bot') {
            // the bot never waits behind the coach: its search goes first, and a coach or review search that is
            // running is stopped and run again straight after it (the hash table keeps most of its work)
            queue.splice(afterBots(), 0, job);
            if (cur && worker && !cur.cancelled && !cur.requeue && PAUSABLE.includes(cur.opt.tag || 'coach')) { cur.requeue = true; stopCur(); }
          } else queue.push(job);
          pump();
        });
      },
      cancel(tag) {
        for (let i = queue.length - 1; i >= 0; i--) if (queue[i].opt.tag === tag) queue.splice(i, 1)[0].resolve(null);
        if (cur && worker && cur.opt.tag === tag && !cur.cancelled) { cur.cancelled = true; stopCur(); }
      },
      boot() { return boot().catch(() => null); },
      onStatus(f) { listeners.push(f); },
      get kind() { return kind; }
    };
  }
  // ENGINE-END
  function blobWorker(src) { return new Worker(URL.createObjectURL(new Blob([src], { type: 'application/javascript' }))); }
  function makeWasm() {
    const js = $('sfJs'), bin = $('sfWasm');
    if (!js || !bin || typeof WebAssembly !== 'object') throw new Error('no wasm');
    return blobWorker('self.SFWASM=Uint8Array.from(atob("' + bin.textContent.trim() + '"),function(c){return c.charCodeAt(0)});\n' + js.textContent);
  }
  function makeAsm() { return blobWorker("importScripts('https://cdnjs.cloudflare.com/ajax/libs/stockfish.js/10.0.2/stockfish.js');"); }
  const Engine = makeEngine([{ make: makeWasm, ms: 9000, kind: 'fast' }, { make: makeAsm, ms: 25000, kind: 'slow' }]);

  // ---------- the coach (coach.js: move ratings and explanations, tested against Stockfish in Node) ----------
  const Coach = window.PUCoachFactory(Chess);
  const { wpW, wpFor, mateFor, evText, cpScore, terminalEval, parseB, numbered, whoFor, goodPoints, standing, joinPts } = Coach;

  // One shared analysis per position, used by the coach, the eval bar and Game Review:
  // { e, pv, lines: [{ u, e, pv, d }] } with scores from White's point of view, best line first, d = depth reached.
  // Every search goes to the full depth: the time cap is only a safety net for a very slow PC (v23 capped at 2.5 s,
  // so on a busy PC the depth, and with it the move labels, changed from move to move).
  // The coach's settings are mirrored by src/tools/sf-page.js for the classify bench: keep them in sync.
  const DEPTH = 14, CAP_MS = 8000;
  const cache = new Map();
  const toLine = (l) => ({ u: l.pv[0], e: l.mate !== undefined ? { mate: l.mate } : { cp: l.cp }, pv: l.pv.slice(0, 12), d: l.depth });
  const settled = new WeakSet();
  function remember(key, p) {
    cache.set(key, p);
    p.then(() => settled.add(p), () => {});
    if (cache.size > 400) cache.delete(cache.keys().next().value);
    return p;
  }
  // h (optional) = { fens, moves, i }: the game the position came from, fens[i] === fen. With it Stockfish is sent the
  // moves that led here (Coach.positionCmd) and a threefold repetition counts as the game's end, like overState;
  // the cache key is that position command, since the same FEN reached another way can be a repetition.
  const histOf = (fen, h) => (h && h.fens && h.moves && h.fens[h.i] === fen ? h : null);
  const posKey = (fen, h) => (h ? Coach.positionCmd(h.fens, h.moves, h.i) : 'position fen ' + fen);
  function analysis(fen, tag, h) {
    h = histOf(fen, h);
    const key = posKey(fen, h);
    if (cache.has(key)) return cache.get(key);
    const t = h ? Coach.terminalAt(h.fens, h.moves, h.i) : terminalEval(new Chess(fen));
    const p = t ? Promise.resolve({ e: t, pv: [], lines: [], terminal: true })
      : Engine.analyse(fen, { depth: DEPTH, multipv: 3, movetime: CAP_MS, tag: tag || 'coach', pos: key }).then((r) => {
        if (!r || !r.lines.length) { if (cache.get(key) === p) cache.delete(key); return null; }
        const lines = r.lines.map(toLine);
        return { e: lines[0].e, pv: lines[0].pv, lines };
      });
    return remember(key, p);
  }
  // The played move's own score, searched from the position before it with only that move allowed, at the same
  // depth as A: so "how much worse than the best move" compares two scores from one kind of search. Not needed
  // (null) when A's top lines already include the move. h: as for analysis(). -> { u, e, pv, d } or null
  function scoreMove(fen, u, A, tag, h) {
    if (!A || A.terminal || (A.lines && A.lines.some((l) => l.u === u))) return Promise.resolve(null);
    h = histOf(fen, h);
    const pos = posKey(fen, h), key = 'move ' + pos + ' ' + u;
    if (cache.has(key)) return cache.get(key);
    const p = Engine.analyse(fen, { depth: DEPTH, multipv: 1, movetime: CAP_MS, searchmoves: u, tag: tag || 'coach', pos }).then((r) => {
      if (!r || !r.lines.length) { if (cache.get(key) === p) cache.delete(key); return null; }
      return toLine(r.lines[0]);
    });
    return remember(key, p);
  }
  // Does move u need its own searchmoves score? Not when A's top lines include it, nor for book moves or moves that
  // end the game (classify reads those exactly), nor when coach.js says the score can't change the label.
  function needsPM(fen, u, A, B, inBook) {
    if (!A || A.terminal || inBook || (B && B.terminal)) return false;
    if (A.lines && A.lines.some((l) => l.u === u)) return false;
    if (typeof Coach.needsPlayedScore === 'function') { try { return !!Coach.needsPlayedScore({ fen, u, A, inBook }); } catch (e) {} }
    return true;
  }
  // Stop the coach's searches (a takeback or a new game): unfinished ones leave the cache at once, so a search asked
  // for right after starts afresh instead of getting the cancelled one's empty result.
  function cancelCoach() {
    Engine.cancel('coach');
    for (const [k, p] of [...cache]) if (!settled.has(p)) cache.delete(k);
  }
  // smaller copy for saving in localStorage
  const slim = (a) => ({ e: a.e, pv: a.pv.slice(0, 10), lines: a.lines.map((l) => ({ u: l.u, e: l.e, pv: l.pv.slice(0, 8), d: l.d })), terminal: a.terminal || undefined });

  // ---------- board ----------
  const Board = window.PU.Board;
  const moveSound = (m, g, opp) => window.PU.moveSound(m, g, opp);

  // ---------- bots ----------
  // tag: a few words for the player bar; voice: the bot's chat lines (BOT_LINES below)
  const BOTS = [
    { id: 'pip', name: 'Pip', r: 250, pc: 'wp', tile: '#d9c38c', tag: 'Pawn pusher', bio: 'Just learned how the pieces move. Loves pushing pawns and forgets about the rest.', hi: 'Hi! Is the horse the one that jumps in an L? Good luck!' },
    { id: 'mo', name: 'Mo', r: 400, pc: 'bp', tile: '#c98f6b', tag: 'Grabs everything', bio: 'Grabs anything that isn’t nailed down, even when it’s a trap.', hi: 'If I see a piece, I take the piece. Let’s go!' },
    { id: 'tess', name: 'Tess', r: 550, pc: 'wn', tile: '#8fb3c9', tag: 'Fork fan', bio: 'Knows the rules and loves a knight fork. Often forgets to check your threats.', hi: 'Hi! I’ve been practising my knight forks.' },
    { id: 'rafa', name: 'Rafa', r: 700, pc: 'bn', tile: '#b07cc6', tag: 'Attacks early', bio: 'Plays fast and attacks early, sometimes too early.', hi: 'Attack, attack, attack! Ready?' },
    { id: 'june', name: 'June', r: 850, pc: 'wb', tile: '#7fbf8e', tag: 'Always castles', bio: 'Castles every game now. Still hangs a piece when things get busy.', hi: 'Develop, castle, then think. That’s my plan!' },
    { id: 'omar', name: 'Omar', r: 1000, pc: 'bb', tile: '#d6a14e', tag: 'Club newcomer', bio: 'A solid club newcomer. Leave a piece undefended and he will take it.', hi: 'Good luck. Keep your pieces protected!' },
    { id: 'priya', name: 'Priya', r: 1200, pc: 'wr', tile: '#e07a7a', tag: 'Opening nerd', bio: 'Knows her openings and spots two-move tactics.', hi: 'Let’s have a good game. I know my openings!' },
    { id: 'dmitri', name: 'Dmitri', r: 1400, pc: 'br', tile: '#6f8fb8', tag: 'Patient squeezer', bio: 'Patient and positional. Slowly squeezes weak pawns.', hi: 'Chess is a long game. Take your time.' },
    { id: 'lena', name: 'Lena', r: 1600, pc: 'wq', tile: '#5fb3a8', tag: 'Tactician', bio: 'Sharp and tactical. Sees forks and pins quickly.', hi: 'Watch your back rank!' },
    { id: 'kwame', name: 'Kwame', r: 1800, pc: 'bq', tile: '#9a7bd0', tag: 'Solid club player', bio: 'A strong club player. Solid, but still human: punish his slips.', hi: 'Good luck. I don’t give away much.' },
    { id: 'sofia', name: 'Sofia', r: 2000, pc: 'wk', tile: '#cf8a5a', tag: 'Expert', bio: 'Expert level. Turns small advantages into wins.', hi: 'Show me what you’ve learned.' },
    { id: 'arjun', name: 'Arjun', r: 2200, pc: 'bk', tile: '#5f8f5f', tag: 'Candidate master', bio: 'Candidate-master strength. Accurate and calm.', hi: 'Let’s play a serious game.' },
    { id: 'vera', name: 'Vera', r: 2500, pc: 'wk', tile: '#b5495b', tag: 'Master', bio: 'Master level. Very hard to beat.', hi: 'I hope you brought your best moves.' },
    { id: 'max', name: 'Stockfish', r: 3000, pc: 'bk', tile: '#3b3f46', tag: 'Full engine', bio: 'The full-strength engine. Play it to see perfect technique, not to win!', hi: 'Your move. I’m looking at about a million positions a second.' }
  ];
  const BOT = Object.fromEntries(BOTS.map((b) => [b.id, b]));
  const GROUPS = [['Beginner', 0, 900], ['Intermediate', 900, 1500], ['Advanced', 1500, 2100], ['Master', 2100, 9999]];
  const botAv = (b, extra) => '<span class="bot-av' + (extra ? ' ' + extra : '') + '" style="--tile:' + b.tile + '">' + pcSpan(b.pc) + '</span>';
  const rText = (b) => (b.r >= 3000 ? '3000+' : String(b.r));
  // the bot nearest a rating (for PU.playFrom and the "try a bot ~150 lower" offer)
  const botNear = (r) => BOTS.reduce((a, b) => (Math.abs(b.r - r) < Math.abs(a.r - r) ? b : a), BOTS[0]);

  // does this bot play Maia's human-like moves right now? (its rating is in Maia's range, and the Customise switch is on)
  const maiaOn = (b) => cfg.maia !== false && Brain.params(b.r).maia;
  const MAIA_TIP = 'Plays the moves a real player of this rating would, from Maia, a neural network trained on human games. Change it under Customise.';
  // BOT-BRAIN-BEGIN
  // How the bots choose and time their moves. A pure function of its inputs (no DOM, no page state), so
  // src/tools/bot-sanity.js can slice this block out of play.js and run it in Node against real Stockfish.
  //   analyse(fen, { depth, multipv, movetime, searchmoves, tag }) -> Promise<{ best, lines: [{ depth, pv, cp|mate }] } | null>
  //   (scores from White's point of view, null = cancelled), exactly like Engine.analyse.
  //   pick's o.pos (optional): the UCI position command with the game's moves (Coach.positionCmd), passed on to every
  //   analyse call so the engine sees repetitions; an analyse without it (the Node tools) just searches the FEN.
  //   maiaPolicy(fens, ucis, rating) -> Promise<Float32Array|null>: Maia's raw logits for those moves (null = not available),
  //   fens being the game so far (oldest first, the position to move last). Optional: without it every bot uses Stockfish.
  function makeBotBrain(Chess, Coach, analyse, bookEntry, maiaPolicy) {
    const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
    const uciOf = (m) => m.from + m.to + (m.promotion || '');
    const other = (c) => (c === 'w' ? 'b' : 'w');
    const lerp = (tbl, r) => {
      if (r <= tbl[0][0]) return tbl[0][1];
      for (let i = 1; i < tbl.length; i++) if (r <= tbl[i][0]) { const [a, x] = tbl[i - 1], [b, y] = tbl[i]; return x + (y - x) * (r - a) / (b - a); }
      return tbl[tbl.length - 1][1];
    };
    // How each rating plays: search depth, how many candidate moves it weighs, how loosely it picks between
    // them (T, in centipawns), how deep it knows book. Bots up to 1000 play the "human" model below (err = how
    // often they make a typical beginner error on purpose, maxErr = the biggest one they'll make); from 1200 up
    // they keep the plain engine model (rand = a rare random "fun" move).
    function params(r) {
      return {
        depth: r < 600 ? 4 : r < 900 ? 5 : r < 1200 ? 6 : r < 1500 ? 8 : r < 1800 ? 10 : r < 2100 ? 12 : r < 2400 ? 14 : r < 2800 ? 16 : 22,
        mpv: r < 1500 ? 6 : r < 2100 ? 4 : r < 2800 ? 3 : 1,
        T: lerp([[250, 320], [400, 230], [550, 170], [700, 125], [850, 95], [1000, 72], [1200, 52], [1400, 38], [1600, 27], [1800, 19], [2000, 13], [2200, 8], [2500, 3], [2800, 0]], r),
        rand: lerp([[250, 0.32], [400, 0.2], [550, 0.12], [700, 0.07], [850, 0.04], [1000, 0.02], [1200, 0.008], [1400, 0]], r),
        human: r <= 1000,
        // 1100-1900: the move comes from Maia, a network trained on human games at about that rating (src/maia.js)
        maia: r >= 1100 && r <= 1900,
        err: lerp([[250, 0.2], [400, 0.12], [550, 0.08], [700, 0.05], [850, 0.03], [1000, 0.018]], r),
        maxErr: r <= 400 ? 1500 : r <= 700 ? 1000 : 700,
        book: Math.round(lerp([[250, 2], [800, 6], [1400, 10], [2000, 16], [2500, 24]], r)),
        ms: r >= 2800 ? 2500 : r >= 2000 ? 1200 : 700
      };
    }
    function pickWeighted(items, w) {
      const tot = items.reduce((s, x) => s + w(x), 0);
      let r = Math.random() * tot;
      for (const x of items) { r -= w(x); if (r <= 0) return x; }
      return items[items.length - 1];
    }
    // A bot nearly always promotes to a queen: queen x3, an under-promotion x0.15 (without this a bot under-promoted
    // in about a quarter of its promotions, because the shallow search sees queen and rook as nearly equal)
    const withPos = (opt, o) => (o && o.pos ? Object.assign(opt, { pos: o.pos }) : opt);
    const promoW = (u) => (u.length > 4 ? (u[4] === 'q' ? 3 : 0.15) : 1);
    const nonPawn = (g, c) => g.board().flat().reduce((s, p) => s + (p && p.color === c && p.type !== 'p' && p.type !== 'k' ? VAL[p.type] : 0), 0);
    // what a beginner's eye is drawn to: captures, checks, developing a piece, castling, the center pawns, an
    // attacked piece running away. Edge-pawn shuffles and early king walks look like nobody plays them.
    function context(g) {
      const fen = g.fen(), me = g.turn();
      const ply = (+fen.split(' ')[5] - 1) * 2 + (me === 'b' ? 1 : 0);
      const hangMine = Coach.hangers(fen, me, 2), hangTheirs = Coach.hangers(fen, other(me), 2);
      return { fen, me, ply, hangMine, hangTheirs, endgame: nonPawn(g, 'w') + nonPawn(g, 'b') <= 26, inCheck: g.in_check() };
    }
    function prior(m, x) {
      const home = x.me === 'w' ? '1' : '8';
      let p = 1;
      if (m.captured) p *= 2.2 + 0.25 * VAL[m.captured];
      if (m.promotion) p *= promoW(uciOf(m));
      if (/[+#]/.test(m.san)) p *= 1.7;
      if (m.flags.includes('k') || m.flags.includes('q')) p *= 2.2;
      if ((m.piece === 'n' || m.piece === 'b') && m.from[1] === home) p *= 1.9;
      if (x.hangMine.some((h) => h.sq === m.from)) p *= 1.9;          // moving the piece that is under attack
      if (m.piece === 'p' && !m.captured) {
        const f = m.from[0];
        if ((f === 'd' || f === 'e') && x.ply < 16) p *= 1.6;
        else if ('abgh'.includes(f) && !x.endgame) p *= 0.5;
      }
      if (m.piece === 'q' && x.ply < 8 && !m.captured) p *= 1.2;     // beginners love an early queen
      if (m.piece === 'k' && !x.endgame && !x.inCheck && !(m.flags.includes('k') || m.flags.includes('q'))) p *= 0.35;
      if ((m.piece === 'n' || m.piece === 'b') && m.to[1] === home && !m.captured) p *= 0.6;
      return p;
    }
    // Is this losing move a mistake a beginner really makes? -> its kind, or null for "engine-weird" errors
    function humanError(m, x) {
      const g = new Chess(x.fen);
      g.move(m);
      const fenAfter = g.fen();
      const after = Coach.hangers(fenAfter, x.me, 2);
      const gain = m.captured ? VAL[m.captured] : 0;
      const before = new Set(x.hangMine.map((h) => h.sq));
      const fresh = after.filter((h) => !before.has(h.sq) || h.sq === m.to);
      if (fresh.length && fresh[0].v - gain >= 2) return 'hang';                       // leaves a piece en prise
      if (m.captured && after.some((h) => h.sq === m.to)) return 'grab';                // grabs a defended piece/pawn
      if (x.hangMine.some((h) => h.sq !== m.from && after.some((a) => a.sq === h.sq && a.v >= 2))) return 'ignore';  // misses your threat
      if (x.hangTheirs.length && !m.captured) return 'overlook';                        // misses a free piece
      if (Coach.mateMoves(fenAfter, other(x.me)).length) return 'mate';                 // walks into mate in one
      return null;
    }
    // Maia's pick. Sample the policy over the legal moves at a modest temperature (0.8), after dropping moves far less likely
    // than the best (the tail beyond that is noise no human at the rating would play). Why sample rather than take the top
    // move: the top move is deterministic, so a bot would play the same game every time, and a real player picks something
    // other than the single most likely move about half the time (Maia itself only predicts a human's move about 52% of the
    // time). Measured on 473 positions from bot games (src/tools/maia-tune.js, judged by Stockfish depth 9): sampling at 0.8
    // costs about 10 cp a move more than always taking the top move (e.g. Maia 1500: 78 cp against 70 cp, blunders >= 200 cp
    // 8.7% against 8.0%) and gives about 1.5 bits of variety per move instead of none; T = 1 with no cut-off adds a further
    // 11 cp of tail errors for little extra variety.
    const MAIA_T = 0.8, MAIA_MINP = 0.04;
    // Bots sharing a network still need to differ, so the temperature falls as the rating rises. On the maia-tune.js set
    // (Stockfish depth 9) this gives mean losses of about 92 / 78 / 67 / 63 cp for the 1200 / 1400 / 1600 / 1800 bots.
    const maiaTFor = (r) => (r <= 1400 ? 0.9 : r <= 1600 ? 0.5 : 0.4);
    async function pickMaia(g, r, legal, fens, info, o) {
      const fen = g.fen();
      const hist = fens && fens.length && fens[fens.length - 1] === fen ? fens : [fen];
      const ucis = legal.map(uciOf);
      const lg = await maiaPolicy(hist, ucis, r);
      if (!lg || lg.length !== ucis.length) return null;
      const top = Math.max(...lg);
      if (!isFinite(top)) return null;
      const T = o && o.maiaT !== undefined ? o.maiaT : (r ? maiaTFor(r) : MAIA_T), minp = o && o.maiaMinP !== undefined ? o.maiaMinP : MAIA_MINP;
      let i;
      if (T <= 0) i = lg.indexOf(top);
      else {
        // a promotion to anything but a queen is rare in human games: keep it possible, but less likely
        const w = ucis.map((u, k) => Math.exp((lg[k] - top) / T) * (u.length > 4 && u[4] !== 'q' ? 0.25 : 1));
        const wmax = Math.max(...w);
        i = pickWeighted(ucis.map((u, k) => k).filter((k) => w[k] >= wmax * minp), (k) => w[k]);
      }
      const raw = Array.from(lg, (v) => Math.exp(v - top)), tot = raw.reduce((a, b) => a + b, 0);
      const ps = raw.map((v) => v / tot).sort((a, b) => b - a);
      info.maia = true; info.p = raw[i] / tot;
      info.close = ps.length > 1 && ps[0] < 0.45 && ps[0] - ps[1] < 0.08;     // several moves a human would consider: a longer think
      // an opening book move still plays quickly (and the opening is named for the chat), but the choice was Maia's
      if (bookEntry) { const e = bookEntry(fen); info.book = !!(e && e.length > 1 && e.slice(1).some((s) => s.split(':')[0] === ucis[i])); }
      // how the bot feels about the position (its own eval, for its chat and its think time): a quick shallow search that
      // never picks the move; if it fails the bot just has no opinion
      if (!(o && o.noFeel)) {
        try {
          // (capped: while Stockfish is still starting the bot does not wait for its opinion)
          let timer = 0;
          const res = await Promise.race([analyse(fen, withPos({ depth: 8, multipv: 2, movetime: 200, tag: 'bot' }, o)), new Promise((r) => { timer = setTimeout(() => r(null), 1500); })]);
          clearTimeout(timer);
          if (res && res.lines.length) {
            const sgn = g.turn() === 'w' ? 1 : -1, ev = res.lines.map((l) => sgn * Coach.cpScore(l));
            info.top = ev[0]; info.second = ev.length > 1 ? ev[1] : null;
          }
        } catch (e) {}
      }
      return { u: ucis[i], info };
    }
    // -> { u, info: { book, top, second, legal } } (top/second: the bot's own scores in cp, its point of view), or null (cancelled)
    // fens: the game so far (oldest first, the current position last), which Maia reads as history; o.maia === false switches Maia off
    async function pick(g, r, ply, fens, o) {
      const P = params(r);
      const at = (opt) => withPos(opt, o);
      const legal = g.moves({ verbose: true });
      const info = { legal: legal.length, book: false, top: null, second: null, kind: null };
      if (legal.length === 1) return { u: uciOf(legal[0]), info };
      if (P.maia && maiaPolicy && !(o && o.maia === false)) {
        let res = null;
        try { res = await pickMaia(g, r, legal, fens, info, o); } catch (e) { res = null; }
        if (res) return res;      // not available (still loading, or it failed): the Stockfish path below plays this move
      }
      if (ply < P.book && bookEntry) {
        const e = bookEntry(g.fen());
        if (e && e.length > 1) {
          const opts = e.slice(1).map((s) => { const [u, c] = s.split(':'); return { u, c: +c }; }).filter((o) => legal.some((m) => uciOf(m) === o.u));
          if (opts.length) { info.book = true; return { u: pickWeighted(opts, (o) => Math.pow(o.c, 1.5)).u, info }; }
        }
      }
      if (!P.human) {
        // 1200+: the engine model (unchanged from v23)
        if (Math.random() < P.rand) return { u: uciOf(pickWeighted(legal, (m) => (m.captured ? 2.5 + VAL[m.captured] * 0.5 : 1) * (m.san.includes('+') ? 1.8 : 1))), info };
        const res = await analyse(g.fen(), at({ depth: P.depth, multipv: P.mpv, movetime: P.ms, tag: 'bot' }));
        if (!res) return null;
        if (!res.lines.length) return { u: uciOf(legal[Math.floor(Math.random() * legal.length)]), info };
        const sgn = g.turn() === 'w' ? 1 : -1;
        const sc = res.lines.map((l) => ({ u: l.pv[0], v: sgn * Coach.cpScore(l) }));
        info.top = sc[0].v; info.second = sc.length > 1 ? sc[1].v : null;
        if (P.T <= 0) return { u: sc[0].u, info };
        const top = Math.max(...sc.map((s) => s.v));
        return { u: pickWeighted(sc, (s) => Math.exp(-Math.min(1500, top - s.v) / P.T) * promoW(s.u)).u, info };
      }
      // up to 1000: the "plausible beginner" model. Candidates are the engine's top moves plus the natural
      // moves a beginner looks at (captures, checks, development...), all scored by the same shallow search.
      const x = context(g);
      const fen = x.fen, sgn = x.me === 'w' ? 1 : -1;
      const res = await analyse(fen, at({ depth: P.depth, multipv: P.mpv, movetime: P.ms, tag: 'bot' }));
      if (!res) return null;
      if (!res.lines.length) return { u: uciOf(legal[Math.floor(Math.random() * legal.length)]), info };
      const score = new Map();
      res.lines.forEach((l) => { if (!score.has(l.pv[0])) score.set(l.pv[0], sgn * Coach.cpScore(l)); });
      const byU = new Map(legal.map((m) => [uciOf(m), m]));
      const pri = new Map(legal.map((m) => [uciOf(m), prior(m, x)]));
      const extra = legal.filter((m) => !score.has(uciOf(m)) && pri.get(uciOf(m)) >= 1.5).sort((a, b) => pri.get(uciOf(b)) - pri.get(uciOf(a))).slice(0, 8);
      if (extra.length) {
        const r2 = await analyse(fen, at({ depth: P.depth, multipv: extra.length, movetime: P.ms, searchmoves: extra.map(uciOf).join(' '), tag: 'bot' }));
        if (!r2) return null;
        r2.lines.forEach((l) => { if (!score.has(l.pv[0])) score.set(l.pv[0], sgn * Coach.cpScore(l)); });
      }
      const vals = [...score.values()].sort((a, b) => b - a);
      const top = vals[0];
      // the bot's feeling about the position: its own top two engine lines (not the pooled extra candidates)
      const ev = res.lines.map((l) => sgn * Coach.cpScore(l));
      info.top = top; info.second = ev.length > 1 ? ev[1] : null;
      const cands = [...score].filter(([u]) => byU.has(u)).map(([u, v]) => ({ u, v, m: byU.get(u), loss: Math.min(1500, top - v), p: pri.get(u) || 1 }));
      cands.forEach((c) => { c.kind = c.loss >= 150 ? humanError(c.m, x) : null; });
      // now and then: a real beginner's error (hang a piece, grab a poisoned pawn, ignore a threat, miss a free piece)
      if (Math.random() < P.err) {
        const errs = cands.filter((c) => c.kind && c.loss <= P.maxErr && (c.kind !== 'mate' || r <= 550));
        if (errs.length) {
          const c = pickWeighted(errs, (e) => e.p * (e.kind === 'hang' || e.kind === 'ignore' ? 1.4 : 1));
          info.kind = c.kind;
          return { u: c.u, info };
        }
      }
      // otherwise a loose engine pick, weighted by how natural the move looks; losing moves that no human would
      // choose (a random rook-pawn push that drops the game three moves later) are left out
      const pool = cands.filter((c) => c.loss < 150 || c.kind);
      const c = pickWeighted(pool.length ? pool : cands, (e) => e.p * Math.exp(-e.loss / P.T));
      info.kind = c.loss >= 150 ? c.kind : null;
      return { u: c.u, info };
    }
    // Human-like thinking time (log-normal: mostly quick, now and then a long think), in ms.
    // f: { legal, recapture, book, check, capture, close, swing, after } -> see docs/research/tech.md §2
    // "close" = the top two moves score within a few centipawns, "swing" = the position's feel changed a lot since the
    // bot's last move. The shallow searches of the low bots are noisy (their top two lines were "close" on about 60% of
    // moves, so the long think fired all the time): bots up to 1000 need a much tighter gap and a bigger swing.
    const isClose = (r, top, second) => top !== null && second !== null && top - second <= (r <= 1000 ? 6 : 30);
    const isSwing = (r, top, prev) => top !== null && prev !== null && Math.abs(top - prev) >= (r <= 1000 ? 250 : 100);
    function thinkMs(r, f) {
      const low = r <= 1000;
      const med = lerp([[250, 1200], [700, 1350], [1000, 1200], [1600, 1200], [1800, 900]], r);
      let c = 1;
      if (f.legal === 1) c = 0.25;
      else {
        if (f.recapture) c *= 0.4;
        if (f.book) c *= 0.5;
        if (f.check) c *= low ? 1.2 : 1.4;
        if (f.legal >= 35 && f.capture) c *= low ? 1.25 : 1.5;
        if (f.close) c *= low ? 1.3 : 1.7;
        if (f.swing) c *= low ? 1.4 : 1.8;
      }
      c = Math.min(c, low ? 1.6 : 2);   // the multipliers compound: keep even a tense think short enough to stay pleasant
      const n = Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
      const t = med * c * Math.exp(0.45 * n);
      return Math.round(Math.max(f.legal === 1 ? 300 : 400, Math.min(f.legal === 1 ? 700 : r <= 1000 ? 5000 : 7000, t)) + (f.after ? 300 + Math.random() * 300 : 0));
    }
    return { params, pick, pickMaia, thinkMs, isClose, isSwing, prior, humanError, context };
  }
  // BOT-BRAIN-END
  const Brain = makeBotBrain(Chess, Coach, (fen, o) => Engine.analyse(fen, o), bookEntry, (fens, ucis, r) => (window.PU.Maia ? window.PU.Maia.policy(fens, ucis, r) : null));

  // ---------- bot chat: what each bot says, by trigger (docs/research/tech.md §2) ----------
  // {p}/{P} = a piece name, {o} = an opening name
  const BOT_LINES = {
    pip: {
      hi: ['Hi! Are we gonna push the little guys first?', 'Hello! I learned the horse jumps sideways. Kind of.', 'Yay, a game! I hope the pointy hat piece likes me.'],
      rematch: ['Again? Yes yes yes, that was fun!', 'Ooh, another game! I get to push pawns again.', 'Okay! Maybe this time the horse does something.'],
      open: ['Ooh, {o}! That sounds fancy. Is that a real thing?', 'You played the {o}? I just moved a pawn. Oops.', 'Wow, {o}! You know the names of things!'],
      took: ['I got your {p}! It was just sitting there.', 'Look, I took a {p}! Is that allowed? It worked!', 'Your {p} came home with me now.'],
      lost: ['Aw, you took my {p}. That is fair, I think.', 'Bye bye, {p}. You were a good one.', 'Hey, you got my {p}! You are fast.'],
      oops: ['Oh no, was my {p} not supposed to stand there?', 'Hehe, you got my {p}. I forgot about it.', 'My {p} was just standing there. Oops.'],
      spot: ['Ooh, your {p} is all alone. Can I have it?', 'I see a free {p}! Is it a present?', 'Your {p} looks lonely. I will take it.'],
      check: ['Boop! Is that check? I think that is check!', 'I think your king got poked. Sorry!', 'Check! I love saying that word.'],
      castle: ['Wheee, the king and the castle swapped!', 'I did the funny switch move! It is called castling, right?', 'The king hid behind the tower. So cozy.'],
      promo: ['My pawn is a queen now! Look at her go!', 'It worked! The little guy made it all the way!', 'A new queen! I am so proud of my pawn.'],
      qtrade: ['Both queens are gone! It is so quiet now.', 'Bye, queens! The board looks bigger.', 'Whoa, no more queens. What do we do now?'],
      ublunder: ['Oops, I think that one slipped. It happens to me a lot.', 'Hmm, maybe that was not the plan? It is okay!', 'Ohh, that looked like an accident. No worries.'],
      ugreat: ['Whoa, that was a really smart move!', 'Ooh, how did you think of that? Amazing.', 'That was so cool. Can you teach me?'],
      confident: ['I think I am doing good! Maybe? Yay!', 'I have lots of pieces. That feels nice.', 'Is this what winning feels like? Ooh.'],
      nervous: ['Uh oh, I think I am in trouble.', 'Everything feels wobbly now. Hmm.', 'You are really good at this. I am a bit scared.'],
      fast: ['Whoa, you move so quick! Zoom!', 'Wait, I am still looking at the last one.', 'Slow down a little? My brain is spinning.'],
      takeback: ['Taking it back is fun! Like a magic trick.', 'Do-overs are the best. I do them all the time.', 'Sure, try again! I am not in a hurry.'],
      endgame: ['Wow, so few pieces left. Everyone went home.', 'The board is so empty! Is it the ending now?', 'Only a few guys left. Let us be careful.'],
      resign: ['Oh, you are done? Thanks for playing with me.', 'You gave up? That is okay. That was fun.', 'Aww, okay. Maybe play again later?'],
      win: ['I won? Really? I did not expect that!', 'Yay, I won! You were so nice, though.', 'Checkmate! Did I do that? Want to play again?', 'I did it! Maybe we can look at the game together.'],
      loss: ['You won! You are so good, wow!', 'Yay for you! I want to learn how you did that.', 'Congratulations! Can you show me later?', 'You beat me! That was a great game.'],
      draw: ['A draw? It means nobody won. That is kind of fun.', 'Tie! We both get a cookie, I think.', 'Nobody won, nobody lost. Good game!']
    },
    mo: {
      hi: ['Hey! I brought snacks. By snacks I mean your pieces.', 'Ready to play? I am hungry for some pawns.', 'Hi there! Let us see what is on the menu.', 'Hello! Please leave your pieces out where I can reach them.'],
      rematch: ['Round two? Yum, I am still hungry.', 'Another game? I just went to grab a snack. Let us go.', 'Sure, I will play again. Dessert time.'],
      open: ['The {o}? Tasty opening. Let us dig in.', 'Ooh, {o}. Smells like free pawns.', 'A fancy {o}. I will take it with extra cheese.'],
      took: ['Yum, one {p} for me. Thanks for the snack!', 'Nom nom. Your {p} is delicious.', 'I could not resist that {p}. Sorry, not sorry.'],
      lost: ['Hey, that was my {p}! I was saving it.', 'You took my {p}. Fine, I will go find another snack.', 'Okay, okay, you can have the {p}. I grabbed yours first.'],
      oops: ['Oops, that {p} was a trap. For me, apparently.', 'Dropped my {p}! Five second rule?', 'Oh no, my {p} got eaten.'],
      spot: ['Ooh, a free {p} sitting there. Do not mind if I do.', 'That {p} looks lonely. Let me take it.', 'A {p} left on the table? That is just rude. Yum.'],
      check: ['Check! Surprise, king.', 'Knock knock. Check!', 'I am going for the king now. Snack time!'],
      castle: ['Tucking the king in. He needs a nap.', 'Castle time. Gotta protect the leftovers.', 'King goes in the box. I will be back for more.'],
      promo: ['Look, a free queen! Is it my birthday?', 'Upgrade! My pawn is a queen now.', 'Extra large queen, just for me.'],
      qtrade: ['No more queens. That was the big meal.', 'The queens are gone. I am still hungry, though.', 'We swapped queens. Now what is for dessert?'],
      ublunder: ['Ooh, a free piece. But I feel bad about it. A little.', 'Uh oh, that looked rough. You can take it back if you want.', 'I think you dropped something. Happens to all of us.'],
      ugreat: ['Nice one! I did not see that coming.', 'Hey, that was tasty. I mean smart. Smart!', 'Wow, you took my snack away. Great move.'],
      confident: ['I am stuffed with pieces. This is going well.', 'I am eating pretty good right now.', 'Looks like a feast to me.'],
      nervous: ['Uh oh. My plate is looking empty.', 'I think I ate too fast. Now I am in trouble.', 'Hmm, my stomach hurts. This is bad.'],
      fast: ['Slow down! I am still chewing on the last move.', 'Whoa, you are fast. Do you even look at the board?', 'Careful, fast moves leave crumbs behind.'],
      takeback: ['Taking things back? I get it, I regret snacks too.', 'Take it back, sure. We all get a second helping.', 'No problem. Another bite at the apple.'],
      endgame: ['Not many pieces left. Where did all the snacks go?', 'The table is almost empty. Last bites.', 'Endgame! Time to look for crumbs.'],
      resign: ['You are leaving already? I saved you a seat.', 'Okay, game over. Good game, though.', 'Aw, I was not done eating. Thanks for the game!'],
      win: ['I won! Pass the pawns to celebrate.', 'Checkmate! Good game. Want another round?', 'That was delicious. Let us review it together.', 'I got you this time! Rematch? I will bring cookies.'],
      loss: ['You got me! Congratulations, champ.', 'I ate too much. You win, nice one!', 'Well played! I am going for a snack now.', 'You won fair and square. Great game!'],
      draw: ['A draw? Half a meal. Still okay.', 'Nobody wins, nobody loses. Split the dessert?', 'Tie game. I will take the leftovers.']
    },
    tess: {
      hi: ['Hi! I hope there is a fork somewhere on this board.', 'Hello! Knights are my favorite, if you could not tell.', 'Ready to play! Watch out for my horsey. I mean knight.', 'Hey, let us have a fun one. Fork party!'],
      rematch: ['Rematch! My knights are warmed up.', 'Again? Yes! Maybe I will find a fork this time.', 'Sure! I have been thinking about forks all day.'],
      open: ['The {o}! Good, my knight has a place to go.', 'Ooh, {o}. Lots of knight squares in there.', 'I know the {o}! Mostly. Knights first, though.'],
      took: ['Got your {p}! Now where did I put my knight?', 'I took a {p}. Did I leave something hanging? Hold on.', 'Your {p} is mine. Maybe a fork is next!'],
      lost: ['Oh, you took my {p}. I should have checked that.', 'Aww, my {p}! I did not see that.', 'Fine, take my {p}. My knight will fix it.'],
      oops: ['Oops! I forgot my {p} was out there.', 'Hmm, who left that {p} hanging? Oh, me.', 'My {p}! I forgot to look. Silly me.'],
      spot: ['Ooh, your {p} is loose. Thank you!', 'I think that {p} is free. Is it?', 'A free {p}! Almost as good as a fork.'],
      check: ['Check! Maybe even with a knight, who knows.', 'Check! Did you see that coming? I almost did.', 'Your king is in danger. Do not panic!'],
      castle: ['Castling! Now my knights have room.', 'King is safe. Time to look for forks.', 'Tucked the king in. Now the fun part.'],
      promo: ['A new queen! Not as cool as a knight, though.', 'Queen time! I wanted a knight, but this works.', 'Look, my pawn grew up. Queen it is.'],
      qtrade: ['Queens are off! More space for the knights.', 'No queens now. Knights are the stars.', 'Bye, queens. Now it is knight time.'],
      ublunder: ['Oh dear, are you sure about that? You can think again.', 'Hmm, that one looks risky. I almost did that once.', 'Uh oh, careful there. I would be sad about that too.'],
      ugreat: ['Ooh, that was clever. Almost a fork!', 'Nice move! I need to watch that.', 'Wow, great one. I did not even see it.'],
      confident: ['I think I am doing okay! Yay.', 'Things look good. I hope I did not miss something.', 'Feeling great. A fork is coming, I can feel it.'],
      nervous: ['Hmm, this does not look great for me.', 'Uh oh. Did I forget about something again?', 'I am in a bit of trouble, I think.'],
      fast: ['Whoa, slow down! I am still looking for forks.', 'You are so quick! I am still on my last thought.', 'Hold on, my knight is thinking.'],
      takeback: ['Takebacks are fine! I wish I had one earlier.', 'Go ahead, undo it. We all do.', 'Taking it back? Totally okay by me.'],
      endgame: ['Few pieces left. Knights are still great here.', 'Endgame! Keep an eye on those knights.', 'It is quiet now. Do forks still work?'],
      resign: ['Oh, you resigned? That was a good game.', 'Okay! Thanks for the game. Come back soon.', 'You are done? I had more forks to try.'],
      win: ['I won! I might have forgotten a threat, but still.', 'Checkmate! Good game. Wanna see where we both slipped?', 'Yay, I got it! Do you want a rematch?', 'I won! Let us go through it, there were some good forks.'],
      loss: ['You won! Great game, I did not see your threats.', 'Congratulations! I forgot to look again. Oops.', 'You beat me! Teach me about threats sometime.', 'Well played! I will get a fork next time.'],
      draw: ['A draw! Not a fork, but not bad.', 'Tie game. I will take it!', 'Nobody won. Good game anyway.']
    },
    rafa: {
      hi: ['Let us go! No time to waste.', 'Hey! Hope you are ready, I am attacking right away.', 'Game on! Pawns forward, everybody!', 'Let us play fast and have fun. Go go go!'],
      rematch: ['Run it back! I am pumped.', 'Rematch? Yes, let us go again!', 'Again! I have a new attack in mind.'],
      open: ['The {o}? Cool, I will attack anyway.', 'Oh, {o}. Let us get that fight going!', 'Nice, {o}. Straight to the action.'],
      took: ['Boom, I got your {p}!', 'Another {p} down! Keep it coming.', 'Your {p} is mine. Next!'],
      lost: ['Ouch, my {p}! I will get it back.', 'You took my {p}? Fine, I am still attacking.', 'Alright, the {p} is yours. Back to the fight!'],
      oops: ['Whoa, I left my {p} out there. Too fast!', 'My {p}! I should slow down. Maybe.', 'Oops, my {p} was a gift. Do not get used to it.'],
      spot: ['Free {p}, I will take it. Boom!', 'Your {p} is wide open. Thanks!', 'I see a {p} hanging. Time for a snack.'],
      check: ['Check! Run, king, run!', 'Check! Attack, attack, attack.', 'Knock knock, king. Check!'],
      castle: ['Quick castle, then I attack!', 'Castled. Now it gets exciting.', 'King is safe, so let us rumble.'],
      promo: ['Queen! The attack was worth it!', 'Pawn runs the whole way. New queen!', 'Look at that, I made a queen. Let us go.'],
      qtrade: ['Queens off already? Fine, rooks attack too.', 'No queens, but I am still attacking.', 'Queens gone. Time to charge in with rooks.'],
      ublunder: ['Oof, that was a big one. Easy there.', 'Whoa, are you sure? You were fast, too.', 'Rough one, friend. Shake it off and keep going.'],
      ugreat: ['Whoa, great move! I did not see it.', 'Nice! You played that like a pro.', 'That was a beauty. Respect.'],
      confident: ['Yes! This attack is working!', 'I feel it. I am on a roll!', 'Everything is going my way. Keep pushing!'],
      nervous: ['Hmm, maybe I attacked too early. Oops.', 'This is getting tough. I need a plan.', 'Uh oh, my attack ran out of steam.'],
      fast: ['You are fast too! I like it. Keep up the pace.', 'Whoa, a speedy one! Race you.', 'Same energy! But careful, speed can bite.'],
      takeback: ['Takeback? Sure! Do-overs are part of training.', 'Go for it. Learning is the point.', 'No problem, take it back and try again.'],
      endgame: ['Endgame time! Run those pawns.', 'Few pieces left. This is a sprint now.', 'Endgame! Race to the finish.'],
      resign: ['You resigned? Good effort, let us go again!', 'Okay, game over. That was a fun one.', 'You are out? Come back for a rematch soon.'],
      win: ['Yes! I won! Good game, though. Rematch?', 'Checkmate! You put up a great fight.', 'I got you this time! Want to see what happened?', 'Win for me! Run it back whenever you are ready.'],
      loss: ['You got me! Great game, congrats.', 'Whoa, you beat me! Nice one.', 'You win! My attack was too early, I think.', 'Well played! I want a rematch, for real.'],
      draw: ['A draw? Fine, let us go again.', 'Tie game! I wanted more action.', 'Draw. Next time I attack harder.']
    },
    june: {
      hi: ['Hello! Develop, castle, then think. Here we go.', 'Hi there. I have my routine, let us see how it goes.', 'Good luck! I have a plan this time.', 'Ready when you are. Knights out first.'],
      rematch: ['Sure, another game! Same routine, though.', 'A rematch? I will warm up my plan.', 'Okay, let us go again. Develop, castle, think.'],
      open: ['Oh, the {o}! I know how to handle that. Mostly.', 'The {o}. Nice, I like a routine.', 'A {o}? I have a plan for that. I think.'],
      took: ['Got your {p}! Was that on my list? Sure.', 'I took your {p}. Hope that was not a trap.', 'Your {p} is mine. Let me double check that.'],
      lost: ['You took my {p}. That is okay, still on plan.', 'Oh, my {p}. Let me recalculate.', 'Fair trade, I guess. A {p} for a {p}.'],
      oops: ['Oh no, I left my {p} hanging. It is busy in here!', 'My {p}! I should check before moving. Next time.', 'Oops, the {p} slipped my mind.'],
      spot: ['Your {p} is hanging. That is on my list now.', 'A free {p}? Let me check it first. Yep, taking it.', 'I see an undefended {p}. Thank you.'],
      check: ['Check! That was part of the plan.', 'Check. I think I did that right.', 'Check! Hope your king is not stressed.'],
      castle: ['Castling! Step two done.', 'King is safe. Now I can think.', 'Castle complete. My routine is working.'],
      promo: ['A queen! I did not even plan for that.', 'My pawn made it! New queen on board.', 'Promotion! Okay, now what do I do?'],
      qtrade: ['Queens are off. Okay, back to the routine.', 'No queens now. It is calmer, at least.', 'Queens traded. Let me take a breath.'],
      ublunder: ['Hmm, that might have been a slip. It happens to me too.', 'Oh, careful. I have done that before.', 'Are you sure? You can take a moment.'],
      ugreat: ['Nice move! I will write that one down.', 'Very good. I did not plan for that.', 'That was clever. Well done.'],
      confident: ['My plan is working. Calm and steady.', 'I think things are going well. No panic.', 'I like where this is going.'],
      nervous: ['Oh dear, this is getting busy.', 'Hmm, this was not in my routine.', 'I am a little flustered. Give me a second.'],
      fast: ['You move so fast! Let me keep up.', 'Slow down a little? I have a routine to follow.', 'Whoa, speedy. I need a moment to think.'],
      takeback: ['Takebacks are great for learning. Go ahead!', 'Use as many as you need. No judging here.', 'Sure, take it back. I do it in my head all the time.'],
      endgame: ['Fewer pieces now. Less to forget, at least.', 'Endgame time. Let us keep it neat.', 'Almost empty board. I like this part.'],
      resign: ['Okay, thanks for playing. It was a good game.', 'You resigned? That is fine. Learn and go again.', 'Well, thanks. Come back anytime.'],
      win: ['I won! Develop, castle, then think. It works!', 'Checkmate! Good game. Review it with me?', 'Yay, I did it! Want a rematch?', 'That went well! Let us look at the game together.'],
      loss: ['You won! Congratulations, great game.', 'Well played! I hung a piece again, did I not?', 'You beat me! I will practice more.', 'Great game! You earned it.'],
      draw: ['A draw! That is not so bad.', 'Tie game. Good game, either way.', 'Nobody won. Let us call it a good one.']
    },
    omar: {
      hi: ['Hey, good luck! Keep your pieces protected.', 'Hi! Nice to meet you. Let us have a solid game.', 'Hello! Remember, develop your pieces early.', 'Ready to play? Let us keep it clean.'],
      rematch: ['Sure, happy to play again.', 'Rematch? Absolutely. Good call.', 'Okay, let us go again. Learn something this time.'],
      open: ['The {o}, nice and solid.', 'Ah, {o}. A decent choice.', 'You are playing the {o}? Good fundamentals.'],
      took: ['I took your {p}. Remember to protect your pieces.', 'That {p} had no defender. Tip for next time.', 'Thanks for the {p}. Keep an eye on loose pieces.'],
      lost: ['Fair trade. I lost a {p}, you lost one too.', 'You took my {p}. Good eye.', 'Okay, the {p} is gone. Nicely done.'],
      oops: ['Oops, I left my {p} undefended. My bad.', 'You got my {p}. I should check first.', 'Well, that {p} was loose. Good catch.'],
      spot: ['Your {p} is undefended. I will take it.', 'That {p} had no protection. Free piece.', 'A loose {p}! Always check defenders.'],
      check: ['Check. Watch your king.', 'Check! Get out of that one.', 'Check, friend. Find a safe square.'],
      castle: ['Castling. Keep your king safe.', 'King safety first. Castled.', 'Castled. A good habit to have.'],
      promo: ['Promotion! Queen on the board.', 'Pawn made it. Queen time.', 'A new queen. Keep your pawns moving, kids.'],
      qtrade: ['Queens off. Less danger for both kings.', 'Queens traded. Now it is a longer game.', 'No queens. Keep an eye on the weak squares.'],
      ublunder: ['Hey, that was a risky one. Take your time next move.', 'Ouch. Do not worry, everyone does that.', 'Think about what your piece was protecting. It is okay.'],
      ugreat: ['That was a good move. Well done.', 'Nice! I was not expecting that.', 'Strong move. Keep thinking like that.'],
      confident: ['I think I have the upper hand.', 'Feeling good about this position.', 'This looks solid for me.'],
      nervous: ['This is getting tougher for me.', 'Hmm, I might be in trouble.', 'You are putting on the pressure. Good job.'],
      fast: ['You are moving quickly. Take a second to check threats.', 'Slow down a bit. Look before you move.', 'Fast moves cause blunders. Just a friendly tip.'],
      takeback: ['Takebacks are fine. That is how you learn.', 'No problem. Try again.', 'Go ahead. Understanding the mistake matters most.'],
      endgame: ['Endgame now. Activate your king.', 'Few pieces left. Push those passed pawns.', 'We are in the endgame. Keep it simple.'],
      resign: ['Alright, good game. Want to look at what went wrong?', 'You resigned. No shame, good effort.', 'Okay. Thanks for the game.'],
      win: ['Good game! Want to review the key moments?', 'Checkmate. You played well, though.', 'I got it this time. Rematch?', 'Good fight. Check your loose pieces next time.'],
      loss: ['Congrats, you earned that one.', 'You won! Great game, well played.', 'Nicely done. I will remember that.', 'You beat me. Good play out there.'],
      draw: ['A draw. A fair result.', 'Draw. Good game, both of us.', 'Tie. That works for me.']
    },
    priya: {
      hi: ['Hi! Let us see what opening you bring today.', 'Hello! I have prepared a few lines. Hope you did too.', 'Good luck! Pick a good opening and let us go.', 'Hey! I love a good opening battle.'],
      rematch: ['A rematch? Let me try a different opening.', 'Sure! I have a new line in mind.', 'Again? Great, I have more theory to try.'],
      open: ['The {o}! Classic. I know this one.', 'Ooh, {o}. Good choice, lots of theory there.', 'A {o}? I like it. Let us see how deep you go.'],
      took: ['I took your {p}. That was a tactic, two moves ahead.', 'Your {p} is gone. I saw it coming.', 'Got your {p}. Two moves ahead, as usual.'],
      lost: ['Okay, you got my {p}. Fair exchange.', 'A {p} trade. That follows the theory.', 'Nice, you took my {p}. Still in my plans.'],
      oops: ['Oh, my {p} was hanging! That was a slip.', 'I missed that. You took my {p}.', 'Hmm, bad one. I forgot about my {p}.'],
      spot: ['Your {p} is hanging, so I will take it.', 'Spotted a loose {p}. That is a gift.', 'I see an unprotected {p}. Hello!'],
      check: ['Check! Right on schedule.', 'Check. That is a known pattern.', 'Check! Hope you saw that.'],
      castle: ['Castled. Standard in this opening.', 'King is safe. That is theory.', 'Castling, as the books say.'],
      promo: ['Promotion! Queen it is.', 'A new queen. That is always the plan.', 'Pawn promotes. Beautiful.'],
      qtrade: ['Queens off. It is a different game now.', 'Queen trade. Time to rely on the endgame.', 'No queens. I like some of these positions.'],
      ublunder: ['Oh, that was a mistake. Take another look.', 'Hmm, that one hurts. Everyone slips sometimes.', 'Careful, that was a big one. You can recover.'],
      ugreat: ['Ooh, nice move! I did not see that.', 'That was clever. Good tactics.', 'Great move! That would be in a book.'],
      confident: ['I think I am better here.', 'The position favors me now.', 'I like my chances. The theory worked.'],
      nervous: ['Hmm, you are playing really well.', 'I am out of book and in trouble.', 'This is getting hard. Nice play.'],
      fast: ['You are moving fast! Do you have prep?', 'Wow, speedy. Do you know all this theory?', 'Slow down, you might miss a tactic.'],
      takeback: ['Takebacks are fine. Let us explore other lines.', 'Go ahead, I will wait. Learning is the point.', 'Sure! Try the other line.'],
      endgame: ['Endgame time. Theory matters here too.', 'Few pieces left. Know your endgames.', 'We reached the endgame. Let us be precise.'],
      resign: ['You resigned? Fair enough. Review the opening?', 'Okay, good game. Let us look at it later.', 'Thanks for the game. Come back and try a new line.'],
      win: ['Good game! Want to go through the opening together?', 'Checkmate! You played well, though.', 'I won this time. Rematch with another opening?', 'Nice game! Let us review where it turned.'],
      loss: ['You won! Congratulations, you beat the theory.', 'Great game! You earned that one.', 'Well played. I will study this one tonight.', 'You got me! Good job out there.'],
      draw: ['A draw! Interesting, nobody got ahead.', 'Tie game. That was theory all the way.', 'Draw. I will take it.']
    },
    dmitri: {
      hi: ['Good day. Let us take our time.', 'Hello. A game of chess is a patient thing.', 'Welcome. No need to rush.', 'Greetings. Let us see how the structure forms.'],
      rematch: ['Of course. Another game, another lesson.', 'A rematch. Good, patience is rewarded.', 'Yes, let us play again. Slowly.'],
      open: ['The {o}. Solid and sensible.', 'Ah, {o}. A fine structure to work with.', 'The {o} is a good choice. Let us see.'],
      took: ['I took your {p}. A small gain, but gains add up.', 'Your {p} is mine. Patience pays.', 'A {p}. Quietly collected.'],
      lost: ['A {p} for a {p}. Fine. The structure matters more.', 'You took my {p}. Acceptable.', 'Alright, the {p} goes. Let us continue.'],
      oops: ['I was careless with my {p}. It happens.', 'A {p} lost. I will not rush next time.', 'My {p}. I should have looked longer.'],
      spot: ['Your {p} is unprotected. Thank you.', 'A loose {p}. Patience rewards the careful.', 'That {p} had no defenders. I will take it.'],
      check: ['Check. Nothing personal.', 'Check. Take your time.', 'A quiet check. Consider your options.'],
      castle: ['Castling. Now the king rests.', 'King is safe. The slow plan continues.', 'Castled. Now I can build.'],
      promo: ['A pawn is now a queen. Slow and steady.', 'Promotion. All those quiet moves paid off.', 'A new queen. Patience at work.'],
      qtrade: ['Queens are gone. Now the pawns matter.', 'No queens. The structure decides now.', 'Queens off. A calmer position, good.'],
      ublunder: ['Hmm, that was a hasty move. Breathe and continue.', 'A mistake. They teach more than victories.', 'That hurts a bit. It is part of learning.'],
      ugreat: ['A fine move. Well seen.', 'Very good. I respect that.', 'A wise decision. You are improving.'],
      confident: ['The position suits me.', 'I think things are in my favor.', 'Slowly, I am getting an edge.'],
      nervous: ['You are pressing well. I must be careful.', 'Hmm, my position is uncomfortable.', 'I am under some pressure now.'],
      fast: ['You are moving quickly. Chess rewards patience.', 'No hurry. The board will wait.', 'Slow down. Consider the structure.'],
      takeback: ['Takebacks are fine. Understanding takes time.', 'Go on. There is no shame in reconsidering.', 'Take your time, and take it back.'],
      endgame: ['Endgame. The weak pawns will speak now.', 'Few pieces left. Every pawn counts.', 'Now the real game begins.'],
      resign: ['Resigning is fine. Learn from it.', 'Alright. Thank you for the game.', 'Sometimes stopping is wise. Good game.'],
      win: ['Good game. Shall we review the weak pawns?', 'Checkmate. You played with spirit.', 'A win, but a close one. Care for a rematch?', 'Thank you for the game. We can study it together.'],
      loss: ['You won. Well deserved, congratulations.', 'A good result for you. Well played.', 'I was outplayed. Congratulations.', 'You were patient. I admire that.'],
      draw: ['A draw. Balanced, like all things.', 'Neither side wins. A fair result.', 'A peaceful end. Good game.']
    },
    lena: {
      hi: ['Hi! Watch your forks, and your pins.', 'Hello. Ready for some tactics?', 'Let us play. I hope you are paying attention.', 'Hey! Keep your eyes open, I do.'],
      rematch: ['Again? You are brave. I like that.', 'Rematch! This time watch the pins.', 'Sure thing. More tactics for everyone.'],
      open: ['{o}? Cute. Plenty of tactics in there.', 'Ah, the {o}. Let us see who tricks who.', 'The {o}. I will find a shot in it.'],
      took: ['Snagged your {p}. Sharp, no?', 'Your {p} came loose. Thanks!', 'I will take that {p}. Nice and tidy.'],
      lost: ['You got my {p}. Nicely done, I will allow it.', 'Okay, the {p} goes. I have other tricks.', 'Fair trade on the {p}. I was due one.'],
      oops: ['Oh, I dropped my {p}. Sloppy of me.', 'My {p} was loose. Good catch.', 'Hm, I missed that. Enjoy the {p}.'],
      spot: ['Ooh, a loose {p}. Hello there.', 'Your {p} is hanging. I could not resist.', 'That {p} had no defender. Thanks!'],
      check: ['Check! Hope you saw that coming.', 'Check. Let us see what you do.', 'Check! Fork or pin? You decide.'],
      castle: ['Castled. Now the fun starts.', 'King is tucked away. Time to be sharp.', 'Castling, nice and quick.'],
      promo: ['Promotion! Queen, please.', 'A new queen. That is a nice trick.', 'Pawn upgrade. Look at that.'],
      qtrade: ['Queens off. Still plenty of tactics left.', 'No queens, but I can still find a fork.', 'Queen trade. I still have tricks.'],
      ublunder: ['Ooh, that one is a bit loose. Take another look.', 'Careful, that hangs something. Kind of a big deal.', 'Uh oh. That is a tactic I would not miss.'],
      ugreat: ['Ooh, nice shot. I did not see that.', 'Sharp move! You are good.', 'Okay, that was clever. Respect.'],
      confident: ['I smell a tactic coming.', 'Feeling sharp. This looks good.', 'I like my position. Nice and sharp.'],
      nervous: ['Hmm, you are threatening something. I see it.', 'Okay, I need to be careful here.', 'You set a trap? Hmm, impressive.'],
      fast: ['Quick moves, huh? Watch out for pins.', 'You are fast. Tactics love fast players.', 'Slow down, there might be a fork.'],
      takeback: ['Takebacks are cool. Try a better line.', 'Go ahead, undo it. No judgement.', 'Sure! See if you can spot the tactic this time.'],
      endgame: ['Endgame. Fewer pieces, same tricks.', 'Few pieces left. Keep an eye out for skewers.', 'Endgame time. Calculate carefully.'],
      resign: ['You resigned? Fair. Come back with a plan.', 'Okay, good game. Learn the tactic and return.', 'Thanks for the game. See you next time.'],
      win: ['Checkmate! Good game, want to see the tactic I used?', 'I got it! You played well, though.', 'Won! Rematch? I will go easy. Maybe.', 'Good game. Let us review the shots.'],
      loss: ['You got me! Beautiful tactic.', 'Well played! You beat my tricks.', 'Congrats. I will find a better shot next time.', 'You won. Great game, seriously.'],
      draw: ['A draw? I wanted a tactic, but fine.', 'Tie game. Not bad.', 'Draw. Good fight.']
    },
    kwame: {
      hi: ['Good luck, and good game. Let us do this.', 'Welcome to the board. Play your best.', 'Let us have a solid game. Team effort, even if we are opponents.', 'Glad to play. Show me what you have.'],
      rematch: ['Absolutely. Let us run it back.', 'Rematch accepted. Good attitude.', 'Of course. Practice makes better.'],
      open: ['The {o}. A solid choice.', 'Nice, {o}. Strong fundamentals.', 'I respect the {o}. Let us go.'],
      took: ['I took your {p}. Keep fighting.', 'That {p} is mine. Stay focused.', 'Your {p} is gone. Next play.'],
      lost: ['Good trade, that {p} was a fair swap.', 'You took my {p}. Well done.', 'Nice play. The {p} is yours.'],
      oops: ['I slipped. You got my {p}. Nice catch.', 'My {p} was left open. Good eye.', 'Missed that one. Enjoy the {p}.'],
      spot: ['Your {p} was loose. I have to take it.', 'Free {p}. Keep your pieces protected.', 'That {p} is hanging. Sorry, teammate.'],
      check: ['Check. Stay calm.', 'Check. Find your best move.', 'Check! Let us see your response.'],
      castle: ['Castling. King safety first.', 'Castled. Good habit.', 'King is safe. Now we build.'],
      promo: ['Promotion. New queen, let us go.', 'Pawn makes it. Queen time.', 'Upgraded to a queen. Hard work pays off.'],
      qtrade: ['Queens are off. Time to grind.', 'Queen trade. Now it is technique.', 'No queens. Fundamentals win now.'],
      ublunder: ['That one hurt, but keep your head up.', 'A tough mistake. Shake it off and play on.', 'Everyone has these. Next move matters.'],
      ugreat: ['Great move. That is how you play.', 'Excellent. That was clean.', 'Nice job. Keep it up, champ.'],
      confident: ['I like where I am. Staying focused.', 'Things look good. No celebrating yet.', 'I have the edge. Let us finish carefully.'],
      nervous: ['You are playing strong. I need to dig in.', 'This is tough. Good for you.', 'I am under pressure. Respect.'],
      fast: ['Quick moves. Remember, take your time.', 'Good pace, but slow down on key moves.', 'Easy there, champ. Check the board.'],
      takeback: ['Takebacks are fine. Learn and move on.', 'Go ahead. Good players review as they play.', 'No problem. Try the better line.'],
      endgame: ['Endgame. Keep your king active.', 'Few pieces left. Time for technique.', 'We are in the endgame. Stay sharp.'],
      resign: ['Good effort. No shame in resigning.', 'Fair enough. Good game, thank you.', 'You gave it a go. Come back stronger.'],
      win: ['Good game. Let us go over it together.', 'Checkmate. You made me work for it.', 'Win for me. Rematch whenever you are ready.', 'Well fought. You will get me next time.'],
      loss: ['Congratulations, well earned.', 'Great game. You beat me, fair and square.', 'You played better today. Well done.', 'Strong game. Proud of that effort.'],
      draw: ['A draw. Hard fought, good game.', 'Nobody wins. Respect to both sides.', 'Draw. Good teamwork. Well, opponents.']
    },
    sofia: {
      hi: ['Good luck. Let us see who gets the small edge.', 'Welcome. Play carefully and learn something.', 'Hello. A game is won by small advantages.', 'Ready when you are. Technique wins.'],
      rematch: ['Sure. Another game, another lesson.', 'Rematch, good. Review what you learned.', 'Yes, let us go again. Apply what you saw.'],
      open: ['The {o}. A reasonable choice.', 'Ah, the {o}. Let us see the plans.', 'The {o} is fine. Mind the middlegame.'],
      took: ['I took your {p}. A small edge adds up.', 'Your {p} is gone. Technique.', 'Collected the {p}. Keep it simple from here.'],
      lost: ['A {p} exchange. Equal, for now.', 'You took my {p}. Fine, the edge is elsewhere.', 'The {p} trade is acceptable.'],
      oops: ['I overlooked my {p}. Precise play, please, Sofia.', 'My {p} was hanging. Good catch.', 'That {p} was my mistake. You took it well.'],
      spot: ['Your {p} is undefended. I will take it.', 'A hanging {p}. Always check protection.', 'That {p} has no support. Thank you.'],
      check: ['Check. Respond precisely.', 'Check. Mind your options.', 'Check. Not hard, but necessary.'],
      castle: ['Castling. King safe, rooks connected.', 'Castled. Now the plan starts.', 'King is safe. Time to build.'],
      promo: ['Promotion. Technique converts.', 'A queen. Just as planned.', 'Pawn promotes. Small edges become big ones.'],
      qtrade: ['Queens off. Technique matters most now.', 'Queen trade. Good for the better endgame.', 'No queens. Structure decides.'],
      ublunder: ['That was a mistake, but a useful one to learn from.', 'Hm, that gave something away. Look again.', 'A slip. The key is to learn why.'],
      ugreat: ['Good move. That was precise.', 'Nicely done. Well calculated.', 'Excellent. You found the best move.'],
      confident: ['I have a small edge. Let us convert it.', 'Things are going to plan.', 'Slightly better. That is all I need.'],
      nervous: ['You have the edge. I must defend.', 'This is difficult for me. Well played.', 'I am slightly worse. Careful now.'],
      fast: ['You are moving fast. Check every move.', 'Slow down. Precision beats speed.', 'Fast moves, fast mistakes. Take a breath.'],
      takeback: ['Takebacks are fine. Study the mistake.', 'Use them freely. Reflect each time.', 'No problem. Learn from each one.'],
      endgame: ['Endgame. Technique decides this.', 'Few pieces left. Every tempo counts.', 'Endgame reached. Keep it accurate.'],
      resign: ['Resigning is fine. Review it afterwards.', 'Understood. Good game, let us review.', 'Thank you for the game. Study the critical moment.'],
      win: ['Good game. Let us review the key moment.', 'Checkmate. A small edge grew.', 'I won, but you played fairly. Rematch?', 'Nicely fought. A review will help.'],
      loss: ['You won. Well earned, congratulations.', 'Excellent game. You outplayed me.', 'Well done. I will review this one.', 'Strong technique from you. Congratulations.'],
      draw: ['A draw. Sometimes equal is equal.', 'Draw. A fair result.', 'No winner. Good, accurate game.']
    },
    arjun: {
      hi: ['Good luck.', 'Hello. Let us begin.', 'Ready. Play well.', 'Welcome. Your move.'],
      rematch: ['Yes. Let us play.', 'Rematch. Fine by me.', 'Agreed. Again.'],
      open: ['The {o}. Fine.', '{o}. Reasonable.', 'Ah, the {o}. Understood.'],
      took: ['I take the {p}.', 'The {p} is mine.', 'Thank you for the {p}.'],
      lost: ['Good trade. The {p} goes.', 'You took the {p}. Fair.', 'A {p} for a {p}. Even.'],
      oops: ['My mistake. The {p}.', 'I missed that. Well done.', 'The {p} was loose. My error.'],
      spot: ['Your {p} is loose.', 'I take the {p}. Thank you.', 'An undefended {p}. Noted.'],
      check: ['Check.', 'Check. Your move.', 'Check. Careful.'],
      castle: ['Castling.', 'King safe.', 'Castled. Proceed.'],
      promo: ['Promotion.', 'Queen. As expected.', 'A queen now.'],
      qtrade: ['Queens off.', 'Queen trade. Fine.', 'No queens. Endgame awaits.'],
      ublunder: ['That was a mistake. Keep going.', 'Unfortunate. It happens.', 'A slip. Stay calm.'],
      ugreat: ['Good move.', 'Well played.', 'Accurate. Respect.'],
      confident: ['I am better.', 'Things go well.', 'Pleasant position.'],
      nervous: ['I am worse.', 'Careful now.', 'Under pressure. Well played.'],
      fast: ['You are fast. Be careful.', 'Slow down. Check each move.', 'Speed breeds errors.'],
      takeback: ['Takebacks are fine.', 'Go ahead.', 'Acceptable. Learn.'],
      endgame: ['Endgame.', 'Few pieces. Precision.', 'Technique now.'],
      resign: ['Understood. Good game.', 'Thank you for the game.', 'Fair enough. Come again.'],
      win: ['Good game. Review it?', 'Checkmate. Thank you.', 'Well played. Rematch?', 'Win for me. Study it.'],
      loss: ['Congratulations.', 'Well played. You win.', 'You earned it.', 'Good game. Respect.'],
      draw: ['A draw. Fair.', 'Draw. Well played.', 'Equal. Good game.']
    },
    vera: {
      hi: ['Good evening. Do try to make it interesting.', 'Welcome. Shall we?', 'Ah, a challenger. Pleasant.', 'Please, after you. The board is ready.'],
      rematch: ['Again? How delightfully brave.', 'A rematch. I would be delighted.', 'Of course. Another game, another chance.'],
      open: ['The {o}. A tasteful choice.', 'Ah, {o}. I know it well.', 'The {o}. Charming, if predictable.'],
      took: ['Your {p} has been collected. Thank you.', 'I will take that {p}. How kind.', 'A {p}, graciously accepted.'],
      lost: ['You took my {p}. Gracefully done.', 'A fair price for the {p}.', 'The {p} goes. A small tribute.'],
      oops: ['Careless of me. The {p} is yours.', 'My {p}. I stand corrected.', 'Well spotted. I should not have left the {p}.'],
      spot: ['Your {p} seems to be unattended. How kind.', 'An unguarded {p}. I could not refuse.', 'The {p} looks lonely. I shall adopt it.'],
      check: ['Check, if you please.', 'A little check. Do respond.', 'Your king is in check. How tiresome for him.'],
      castle: ['Castling. One must have standards.', 'The king retires for the evening.', 'Castled. Now, the interesting part.'],
      promo: ['A new queen. The court grows.', 'Promotion. Long live the queen.', 'Another queen. Marvelous.'],
      qtrade: ['The queens have left. How dramatic.', 'No queens. Now the real game.', 'Queens traded. A pity, they were lovely.'],
      ublunder: ['That was unfortunate. Do try again.', 'A slip. We all have them. Even I.', 'Oh dear. Let us pretend it did not happen.'],
      ugreat: ['Well played. Truly.', 'Impressive. You have my attention.', 'Excellent. I did not expect that.'],
      confident: ['I find the position agreeable.', 'Things are going splendidly.', 'The board is in my favour.'],
      nervous: ['You have my attention now.', 'I may have underestimated you.', 'Hm. This will require thought.'],
      fast: ['So brisk. Do take your time.', 'Haste is unbecoming. Think a moment.', 'You move quickly. Quality over speed.'],
      takeback: ['Takebacks are no sin. Take as many as you need.', 'By all means. Think again.', 'Perfectly fine. We learn by trying.'],
      endgame: ['The endgame. My favourite stage.', 'Few pieces left. Elegant, is it not?', 'Now, the quiet part. Pay attention.'],
      resign: ['A gracious exit. Thank you for the game.', 'Resigning is no disgrace. Do return.', 'Very well. A pleasure nonetheless.'],
      win: ['A pleasant game. Shall we review it?', 'Checkmate. You played with spirit.', 'I won, but you made me think. Rematch?', 'Thank you for the game. Do come again.'],
      loss: ['You have bested me. Congratulations.', 'Well played. I salute you.', 'A fine win. I am impressed.', 'You earned that, truly. Bravo.'],
      draw: ['A draw. How civilised.', 'Neither wins. A fair result.', 'A draw. We part as equals.']
    },
    max: {
      hi: ['Greetings. Engine initialised. Let us calculate.', 'Hello, human. Depth set to: friendly.', 'Hi. I will do my best to be gentle. No promises.', 'Booting up. Ready to calculate.'],
      rematch: ['Rematch request received. Processing. Accepted.', 'Another game? My evaluation says yes.', 'Sure. Loading new game. Beep.'],
      open: ['The {o}. I have analysed it a few million times.', '{o}. Evaluation: roughly equal.', 'Ah, the {o}. In my database.'],
      took: ['Capturing your {p}. Evaluation updated.', 'Your {p} has been removed from the board.', 'Took the {p}. Material shift detected.'],
      lost: ['The {p} trade. Evaluation unchanged.', 'You took my {p}. Within expected parameters.', 'A {p} exchange. Noted.'],
      oops: ['Error. My {p} was hanging. Even engines slip. Ok, not really.', 'My {p} is lost. I am only joking. Good catch.', 'Anomaly detected: the {p}. Possibly intentional.'],
      spot: ['Your {p} is hanging. Free material detected.', 'Capturing the loose {p}. Standard procedure.', 'An undefended {p}. Calculating. Taking.'],
      check: ['Check. Calculated.', 'Check. Please compute a reply.', 'Check. Your king has options. Few.'],
      castle: ['Castling. King safety: improved.', 'King relocated. Evaluation stable.', 'Castled. Beep boop.'],
      promo: ['Promoting. Queen deployed.', 'Pawn upgraded. Evaluation increased.', 'Queen created. Processing complete.'],
      qtrade: ['Queens traded. Calculating the endgame.', 'No queens. Search depth increasing.', 'Queens off. Evaluation: still computing.'],
      ublunder: ['Evaluation just dropped sharply. It happens to humans.', 'That move was suboptimal. Chin up.', 'Hmm. My calculations disagree. Do not worry.'],
      ugreat: ['Excellent move. Matches my top choice.', 'Impressive. Engine-level.', 'That was strong. I checked twice.'],
      confident: ['Evaluation: I am winning.', 'Position assessed. I am ahead.', 'Numbers look good on my side.'],
      nervous: ['Evaluation: concerning. Well played.', 'Calculating alternatives. You have the edge.', 'I am being outplayed. Respect, human.'],
      fast: ['Moves per second: high. Take a moment.', 'You are faster than my first nodes. Slow down.', 'Fast moves detected. Accuracy at risk.'],
      takeback: ['Takebacks detected. Fully allowed.', 'Undo is a feature. Use it.', 'No judgement. Learning is the goal.'],
      endgame: ['Endgame detected. I have tablebases.', 'Few pieces. Calculation is easier now.', 'Endgame. Precision mode engaged.'],
      resign: ['Resignation received. Thank you for playing.', 'Game ended. You did well. Come back.', 'Understood. Stopping the clock.'],
      win: ['Game complete. Want to review the evaluations?', 'Checkmate. Good game, human.', 'I won this one. Rematch? I am ready.', 'Result: win. You learned something, I hope.'],
      loss: ['Unexpected. Congratulations, human.', 'You won. I will update my notes.', 'Calculating... yes, you won. Great game.', 'Well played. Even I make errors. Rarely.'],
      draw: ['Draw. Evaluation: zero point zero.', 'A draw. Balanced, like all things.', 'No winner. The numbers agree.']
    }
  };
  const lastLine = {};
  // a line for bot b and trigger k with the blanks filled in; never the same line twice in a row
  function botLine(b, k, vars) {
    let set = (BOT_LINES[b.id] || {})[k];
    if (!set && k === 'hi') set = [b.hi];
    if (!set || !set.length) return null;
    const key = b.id + k;
    const pool = set.length > 1 ? set.filter((s) => s !== lastLine[key]) : set;
    const s = pool[Math.floor(Math.random() * pool.length)];
    lastLine[key] = s;
    const p = (vars && vars.p) || 'piece';
    return s.replace(/\{p\}/g, p).replace(/\{P\}/g, cap(p)).replace(/\{o\}/g, (vars && vars.o) || 'this opening');
  }

  // ---------- section tabs ----------
  const VIEWS = ['learn', 'puzzles', 'play', 'openings'];
  const enter = {};
  function showView(v) {
    if (!VIEWS.includes(v)) v = 'puzzles';
    VIEWS.forEach((x) => { $('view-' + x).hidden = x !== v; });
    document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-pressed', String(t.dataset.view === v)));
    document.body.dataset.view = v;
    store.set('pawnup.view', v);
    try { if (location.hash !== '#' + v) history.replaceState(null, '', '#' + v); } catch (e) {}
    if (enter[v]) enter[v]();
    document.dispatchEvent(new CustomEvent('pu:view', { detail: v }));
  }
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));
  window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS.includes(v)) showView(v); });

  // ================= COACHES =================
  // Three original coach characters. They all read the same engine analysis and say the same facts;
  // what changes is the voice: the first line of every comment, and how they react to your opponent's slips.
  const face = (o) => '<svg viewBox="0 0 48 48" aria-hidden="true">' +
    '<circle cx="24" cy="24" r="24" fill="' + o.tile + '"/>' +
    '<path d="M7 48c1.5-9 8.5-13.5 17-13.5S39.5 39 41 48z" fill="' + o.shirt + '"/>' +
    '<path d="M20 31h8v5.5c-1.2 1.2-2.6 1.8-4 1.8s-2.8-.6-4-1.8z" fill="' + o.skin + '" opacity=".85"/>' +
    (o.back || '') +
    '<ellipse cx="24" cy="21.5" rx="10" ry="11.2" fill="' + o.skin + '"/>' +
    '<path d="' + o.hair + '" fill="' + o.hc + '"/>' +
    '<circle cx="20" cy="22.5" r="1.35" fill="#2b2522"/><circle cx="28" cy="22.5" r="1.35" fill="#2b2522"/>' +
    '<path d="M20.2 27.4c2.2 1.9 5.4 1.9 7.6 0" fill="none" stroke="#2b2522" stroke-width="1.5" stroke-linecap="round"/>' +
    (o.extra || '') + '</svg>';
  const COACHES = [
    {
      id: 'ada', name: 'Coach Ada', style: 'Kind and patient', bio: 'Explains every move in simple words and cheers on your good ideas.',
      av: face({ tile: '#5fb3a8', shirt: '#2f6f69', skin: '#f1c7a5', hc: '#5a3825', hair: 'M13.6 22c-.8-8 4-13.4 10.4-13.4 6.8 0 11.2 5.2 10.4 13.4-1.6-4-4.6-6.6-8.8-7.4-2.2 2.4-6.6 4.6-12 7.4z',
        back: '<path d="M12.5 21c0 8 1 15 3.5 17h16c2.5-2 3.5-9 3.5-17z" fill="#5a3825"/>' }),
      say: {
        brilliant: ['Wow, brilliant!', 'What a find!'], great: ['Great move!', 'That was the only good move. Well spotted!'],
        best: ['That’s the best move.', 'Exactly right.', 'Perfect.'], excellent: ['Very nice.', 'A strong move.'], good: ['Good move.', 'That works.'],
        book: ['A book move.', 'Nice, straight from the opening book.'], inaccuracy: ['Close, but there was something better.', 'Not bad, but let’s look closer.'],
        mistake: ['Hmm, that’s a mistake.', 'Careful, that one costs you.'], miss: ['Oh, you missed a chance!', 'There was something better here!'],
        blunder: ['Oh no, that’s a blunder.', 'Ouch. Let’s see what went wrong.']
      },
      opp: { blunder: 'Your opponent just blundered! Take your time and look for the punishment.', mistake: 'Your opponent made a mistake. Can you find a way to take advantage?', mate: 'There’s a checkmate on the board for you. Can you find it?' },
      start: 'Hi, I’m Ada. I’ll tell you about every move. Remember: checks, captures and threats first!',
      win: 'You won! I’m proud of you. Let’s look at the review together.', loss: 'That one didn’t go your way, but every game teaches something. Let’s review it.', draw: 'A draw. Let’s see where you could have pushed for more.'
    },
    {
      id: 'leo', name: 'Coach Leo', style: 'High energy', bio: 'Loud, funny and in love with attacking chess.',
      av: face({ tile: '#e07a5f', shirt: '#8a3b2a', skin: '#c68a5e', hc: '#1f1a17', hair: 'M14 19.5c0-7 4.5-11.5 10-11.5s10 4.5 10 11.5c-1.4-2.6-3.4-4.2-6-4.8l-1 2.6-1.6-3-1.8 3-1.4-3-1.4 2.8c-2.8.6-5 2-6.8 2.4z',
        extra: '<path d="M14.2 17.5c3-4 16.6-4 19.6 0" fill="none" stroke="#f2c14e" stroke-width="2.4" stroke-linecap="round"/>' }),
      say: {
        brilliant: ['BRILLIANT! Are you kidding me?!', 'That’s a highlight-reel move!'], great: ['Boom! Great move!', 'Only move, and you found it!'],
        best: ['Yes! That’s the one.', 'Spot on!', 'Textbook!'], excellent: ['Ooh, I like it.', 'Strong stuff!'], good: ['Solid.', 'Sure, that works.'],
        book: ['Book move. You know your stuff!', 'Straight out of the opening book.'], inaccuracy: ['Eh, there was something juicier.', 'Not the sharpest, but okay.'],
        mistake: ['Whoa, whoa, whoa. Mistake!', 'Yikes, that hands them chances.'], miss: ['You let them off the hook!', 'There was a knockout punch there!'],
        blunder: ['Nooo! That’s a blunder!', 'Oof. That one hurts to watch.']
      },
      opp: { blunder: 'They blundered! Go get them!', mistake: 'They slipped up! Attack, attack, attack!', mate: 'There’s a checkmate! Finish it!' },
      start: 'Leo here! Let’s play some aggressive chess. Go for the king!',
      win: 'WHAT A GAME! You crushed it!', loss: 'Tough one! Shake it off and let’s see what happened.', draw: 'A draw! Next time we go for the win.'
    },
    {
      id: 'mira', name: 'Coach Mira', style: 'Calm and precise', bio: 'A thoughtful strategist who tells you exactly what matters and why.',
      av: face({ tile: '#7d7fd1', shirt: '#3c3e85', skin: '#e9b892', hc: '#2c2340', hair: 'M13.5 23c-1-9 4.2-14.6 10.5-14.6 6.6 0 11.4 5.4 10.5 14.6l-1.5-.8c-.4-4-2.4-6.8-5.6-8-3.4 2.8-8 3.8-12.4 4.2z',
        back: '<circle cx="24" cy="9" r="4.4" fill="#2c2340"/>',
        extra: '<g fill="none" stroke="#2b2522" stroke-width="1.1"><circle cx="20" cy="22.5" r="3"/><circle cx="28" cy="22.5" r="3"/><path d="M23 22.5h2"/></g>' }),
      say: {
        brilliant: ['Brilliant. A real sacrifice, correctly calculated.', 'Brilliant. That is master-level vision.'], great: ['A great move. Alternatives were clearly worse.', 'Great. The critical move.'],
        best: ['Best move.', 'The engine agrees.', 'Correct.'], excellent: ['Excellent. Nearly the top choice.', 'Excellent.'], good: ['Good. Playable.', 'Good, though not the most precise.'],
        book: ['Book. A well-known opening move.', 'Theory.'], inaccuracy: ['An inaccuracy. Small, but worth understanding.', 'Slightly imprecise.'],
        mistake: ['A mistake. Let’s find the reason.', 'This is a real mistake.'], miss: ['A missed opportunity.', 'You missed the critical continuation.'],
        blunder: ['A blunder. This changes the evaluation a lot.', 'A blunder. Look at what it allows.']
      },
      opp: { blunder: 'Your opponent has blundered. Calculate carefully: there is a strong continuation.', mistake: 'Your opponent made a mistake. Look for a forcing move.', mate: 'A forced checkmate is available. Check every forcing move.' },
      start: 'I’m Mira. Play calmly, and before each move ask: what does my opponent want?',
      win: 'Well played. A clean result.', loss: 'A loss. The review will show the turning point.', draw: 'A draw. Let’s see whether either side missed a win.'
    }
  ];
  const COACH = Object.fromEntries(COACHES.map((c) => [c.id, c]));
  // the Puzzles path's tip bubble shows the same coaches (name and face only)
  window.PU.coaches = COACHES.map((c) => ({ id: c.id, name: c.name, av: c.av }));
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const coach = () => COACH[cfg.coachId] || COACHES[0];
  // the coach's opening words for a classification ("Oh no, that’s a blunder.")
  const voice = (cls, isYou) => {
    if (!isYou) return '';
    const s = coach().say[cls];
    return s ? pick(s) : '';
  };

  // ---------- the coach's spoken voice ----------
  // First choice: the artifact's natural "tts" voices (claude.use("tts"), only inside the claude.ai viewer; the page
  // is published with capabilities {tts:{}}). Fallback when that is absent: the browser's speechSynthesis, best
  // English voice first (Edge "Online (Natural)" voices, then Google, then the rest). Only short lines are spoken:
  // the coach's reaction plus at most one sentence of reason; the full text always stays on screen.
  const CVOICES = [['buttery', 'Buttery', 'warm and smooth'], ['airy', 'Airy', 'light and bright'], ['glassy', 'Glassy', 'crisp and clear'], ['rounded', 'Rounded', 'deep and calm']];
  // each coach sounds different: Ada warm and steady, Leo quick, Mira slower and lower
  const FEM = /aria|jenny|michelle|sonia|libby|zira|hazel|susan|samantha|karen|moira|tessa|\bfemale\b|emma|\bava\b|natasha|clara|serena|allison|joanna|salli|kimberly|ana\b/i;
  const MASC = /\bguy\b|davis|ryan|christopher|eric|roger|steffan|thomas|david|\bmark\b|george|daniel|\balex\b|\bfred\b|\bmale\b|brian|andrew|william|tony|james|liam|matthew|justin/i;
  const VOICE_STYLE = {
    ada: { claude: 'buttery', crate: 1.0, want: FEM, rate: 0.98, pitch: 1.03, skip: 0 },
    leo: { claude: 'airy', crate: 1.12, want: MASC, rate: 1.1, pitch: 1.0, skip: 0 },
    mira: { claude: 'rounded', crate: 0.92, want: FEM, rate: 0.94, pitch: 0.95, skip: 1 }
  };
  const Voice = (() => {
    const sys = window.speechSynthesis || null;
    let ct = null;               // the artifact tts namespace
    // 'pending' (asking the viewer, up to 10 s: say nothing meanwhile, so two voices never overlap),
    // 'ready', 'none' (not in the claude.ai viewer: browser voices), 'off' (the viewer turned reading aloud off for
    // this page: stay silent, no browser-voice fallback), 'unavailable' (not available just now: speaker hidden).
    // 'off' and 'unavailable' are re-checked on the viewer's next click or key press, they are never permanent.
    let state = window.claude && typeof window.claude.use === 'function' ? 'pending' : 'none';
    let busy = false, timer = 0;
    let paused = false;          // the viewer pressed Stop (or no click has reached the page yet): needs a tap to go on
    let latest = null;           // the last line asked for, to say it again from the speaker button's click
    let curU = null;             // the browser utterance being spoken; events from older ones are ignored
    let offAt = 0;
    const subs = [];
    const emit = () => subs.forEach((f) => { try { f(); } catch (e) {} });
    const quiet = quietNow;   // the Play tab is not on screen: say nothing
    const setOff = (why) => { state = why; offAt = Date.now(); busy = false; paused = false; emit(); };
    if (state === 'pending') {
      Promise.resolve().then(() => window.claude.use('tts')).then((t) => {
        if (!t) { state = 'none'; emit(); return; }
        ct = t; state = 'ready';
        try {
          t.onState((e) => {
            busy = e.state !== 'idle';
            if (busy) paused = false;
            else if (e.reason === 'viewer_stopped') paused = true;
            else if (e.reason === 'not_granted') { setOff('off'); return; }
            else if (e.reason === 'unavailable') { setOff('unavailable'); return; }
            emit();
          });
        } catch (e) {}
        emit();
      }, () => { state = 'none'; emit(); });
    }
    // the viewer's next click or key press: try reading aloud again
    const recheck = () => { if ((state === 'off' || state === 'unavailable') && ct && Date.now() - offAt > 1500) { state = 'ready'; emit(); } };
    document.addEventListener('pointerdown', recheck, true);
    document.addEventListener('keydown', recheck, true);
    if (sys && sys.addEventListener) sys.addEventListener('voiceschanged', () => emit());
    // browser voices, the most natural English ones first
    function sysVoices() {
      if (!sys) return [];
      const score = (x) => (/natural|neural|online/i.test(x.name) ? 100 : /google/i.test(x.name) ? 60 : /premium|enhanced|siri/i.test(x.name) ? 50 : 0) +
        (/en[-_](us|gb)/i.test(x.lang) ? 5 : 0) + (x.localService === false ? 2 : 0) - (/espeak|desktop/i.test(x.name) ? 10 : 0);
      return sys.getVoices().filter((x) => /^en([-_]|$)/i.test(x.lang)).sort((a, b) => score(b) - score(a));
    }
    const isNatural = (v) => /natural|neural|online|google|premium|enhanced/i.test(v.name);
    // the coach's voice: 'c:<claude voice>' or 's:<voiceURI>'
    function choice(c) {
      const st = VOICE_STYLE[c.id] || VOICE_STYLE.ada;
      const pickd = cfg.voice2 && cfg.voice2[c.id];
      if (state === 'ready' || state === 'pending') {
        if (pickd && pickd.startsWith('c:')) return pickd;
        if (!pickd) return 'c:' + st.claude;
      }
      const all = sysVoices();
      const uri = pickd && pickd.startsWith('s:') ? pickd.slice(2) : cfg.voices && cfg.voices[c.id];
      if (uri && all.some((v) => v.voiceURI === uri)) return 's:' + uri;
      // best fit for the coach among the most natural voices available
      const top = all.filter((v) => isNatural(v)).length ? all.filter((v) => isNatural(v)) : all;
      const fit = top.filter((x) => st.want && st.want.test(x.name));
      const list = fit.length ? fit : top;
      const v = list[Math.min(st.skip || 0, list.length - 1)];
      return v ? 's:' + v.voiceURI : null;
    }
    // stop whichever engine is talking (each call is safe when that engine is idle)
    const stopCt = () => { if (ct) { try { Promise.resolve(ct.stop()).catch(() => {}); } catch (e) {} } };
    const stopSys = () => { curU = null; if (sys) try { sys.cancel(); } catch (e) {} };
    function stop() {
      clearTimeout(timer);
      const was = busy;
      busy = false;
      stopCt(); stopSys();
      if (was) emit();
    }
    function speakNow(text, c, force) {
      if (!text || (!cfg.voiceOn && !force) || quiet()) return;
      c = c || coach();
      const st = VOICE_STYLE[c.id] || VOICE_STYLE.ada;
      const ch = choice(c);
      text = clipSpeech(text, 150);
      if (!text) return;
      latest = { text, c };
      if (state === 'pending' || state === 'off' || state === 'unavailable' || !ch) return;
      if (ch.startsWith('c:')) {
        if (state !== 'ready' || !ct) return;
        stopSys();
        // a new speak() replaces the line still playing. no_gesture / the viewer's Stop: wait for a tap on the
        // speaker button (its click calls speak again). not_granted / unavailable: the viewer's choice, so stay
        // silent, don't fall back to the browser voice. Other refusals (busy, rate limited, replaced) are skipped.
        try {
          ct.speak(text, { voice: ch.slice(2), rate: st.crate, language: 'en' }).catch((e) => {
            const code = e && e.code;
            if (code === 'not_granted') setOff('off');
            else if (code === 'unavailable') setOff('unavailable');
            else if (code === 'no_gesture' || (code === 'stopped' && e.reason === 'viewer_stopped')) { paused = true; emit(); }
          });
        } catch (e) {}
        return;
      }
      if (!sys) return;
      try {
        stopCt();
        stopSys();
        const u = new SpeechSynthesisUtterance(text);
        const v = sysVoices().find((x) => x.voiceURI === ch.slice(2));
        if (v) { u.voice = v; u.lang = v.lang; }
        u.rate = st.rate || 1; u.pitch = st.pitch || 1;
        // events of an utterance that was cancelled or replaced arrive late: they must not touch the new one's state
        u.onstart = () => { if (u === curU) { busy = true; emit(); } };
        u.onend = u.onerror = () => { if (u === curU) { curU = null; busy = false; emit(); } };
        curU = u;
        sys.speak(u);
      } catch (e) { curU = null; busy = false; }
    }
    return {
      get state() { return state; },
      get busy() { return busy; },
      get paused() { return paused; },
      get sys() { return !!sys; },
      sysVoices, isNatural, choice, stop,
      speak(text, c, force) { clearTimeout(timer); speakNow(text, c, force); },
      // for review stepping: only speak once the viewer stops on a move for a moment
      soon(text, c, ms) { clearTimeout(timer); if (text) timer = setTimeout(() => speakNow(text, c), ms || 450); },
      // the speaker button was tapped while paused: say the latest line again, straight from that click
      resume() { paused = false; clearTimeout(timer); if (latest) speakNow(latest.text, latest.c, true); emit(); },
      canSpeak() { return state === 'ready' || state === 'pending' || (state === 'none' && !!sys); },
      onChange(f) { subs.push(f); }
    };
  })();
  // the words of one spoken line: at most max characters, ending at a sentence end or else a word end, never mid-word
  function clipSpeech(t, max) {
    t = String(t || '').replace(/\s+/g, ' ').trim();
    if (t.length <= max) return t;
    const cut = t.slice(0, max + 1);
    let end = -1, m;
    const re = /[.!?](?=\s|$)/g;
    while ((m = re.exec(cut))) if (m.index + 1 <= max) end = m.index + 1;
    if (end >= 20) return cut.slice(0, end).trim();
    const sp = cut.lastIndexOf(' ');
    const out = (sp >= 20 ? cut.slice(0, sp) : cut.slice(0, max)).replace(/[\s,;:(\-–—]+$/, '');
    return /[.!?]$/.test(out) ? out : out + '.';
  }
  const speak = (text, c) => Voice.speak(speechText(text), c);
  document.addEventListener('pu:view', (e) => { if (e.detail !== 'play') Voice.stop(); });
  // spoken form of a line: no markup, chess moves in words ("Nxe5" -> "knight takes e5")
  const PW = { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight' };
  function speechText(s) {
    if (!s) return '';
    return String(s).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
      .replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/…/g, '...')
      .replace(/\bO-O-O\b/g, 'castles long').replace(/\bO-O\b/g, 'castles')
      .replace(/\b([KQRBN])?([a-h])?([1-8])?(x)?([a-h][1-8])(?:=([QRBN]))?([+#])?(?![a-z0-9])/g, (all, p, f, r, x, to, pr, ch) => {
        if (!p && !x && !pr && !ch && !f) return all;   // a plain square
        const w = [p ? PW[p] : x && f ? f : ''];
        w.push(x ? 'takes' : p ? 'to' : '');
        w.push(to);
        if (pr) w.push('promotes to ' + PW[pr]);
        if (ch) w.push(ch === '#' ? 'checkmate' : 'check');
        return w.filter(Boolean).join(' ');
      }).replace(/\s+/g, ' ').trim();
  }
  // the first sentence of a block of explanation, for speaking
  // (already in spoken form: speechText has run on it once, so the caller must not run it again)
  const firstSentence = (h) => { const t = speechText(h); const m = /^(.{12,150}?[.!?])(\s|$)/.exec(t); return m ? m[1] : clipSpeech(t, 150); };
  function renderVoice() {
    const can = Voice.canSpeak() || Voice.state === 'off';
    $('voiceRow').hidden = !can;
    $('voiceNote').hidden = can;
    $('voiceNote').textContent = Voice.state === 'unavailable' ? 'Reading aloud isn’t available right now. It will be offered again when it is.' : 'This browser can’t speak out loud. Try Microsoft Edge or Chrome.';
    if (!can) return;
    $('optVoice').checked = !!cfg.voiceOn;
    const cur = Voice.choice(coach());
    let html = '';
    if (Voice.state === 'ready' || Voice.state === 'pending') html += '<optgroup label="Natural voices">' + CVOICES.map(([id, name, d]) => '<option value="c:' + id + '"' + (cur === 'c:' + id ? ' selected' : '') + '>' + name + ' · ' + d + '</option>').join('') + '</optgroup>';
    const sv = Voice.sysVoices();
    if (sv.length) html += '<optgroup label="This browser’s voices">' + sv.map((v) => '<option value="s:' + esc(v.voiceURI) + '"' + (cur === 's:' + v.voiceURI ? ' selected' : '') + '>' + esc(v.name.replace(/^Microsoft /, '').replace(/ - English.*$/, '')) + (Voice.isNatural(v) ? ' ★' : '') + '</option>').join('') + '</optgroup>';
    $('voiceSel').innerHTML = html || '<option>Loading voices…</option>';
    $('voiceSel').disabled = !cfg.voiceOn || !html || Voice.state === 'off';
    $('voiceTest').disabled = !cfg.voiceOn || Voice.state === 'off';
    $('voiceTest').textContent = Voice.busy ? 'Stop' : 'Preview';
    const note = Voice.state === 'off' ? 'Reading aloud is turned off for this page. You can turn it back on in the page’s Permissions menu.'
      : Voice.state === 'pending' ? 'Checking for natural voices…' : (Voice.paused && cfg.voiceOn) ? 'Voice paused. Press Preview or the speaker button to start it again.' : '';
    $('voiceState').textContent = note;
    $('voiceState').hidden = !note;
  }
  // the little speaker / stop button in the coach's bubble
  const SPK = {
    on: SVG('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>'),
    off: SVG('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>'),
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor"/></svg>'
  };
  function renderVoiceBtns() {
    ['pCoachVoice', 'rvCoachVoice'].forEach((id) => {
      const b = $(id);
      const show = Voice.canSpeak();
      b.hidden = !show;
      if (!show) return;
      const k = Voice.busy ? 'stop' : cfg.voiceOn && Voice.paused ? 'paused' : cfg.voiceOn ? 'on' : 'off';
      b.innerHTML = k === 'paused' ? SPK.on : SPK[k];
      b.dataset.k = k;
      const label = k === 'stop' ? 'Stop speaking' : k === 'paused' ? 'Voice paused: tap to hear the coach again' : k === 'on' ? 'Coach voice on (click to mute)' : 'Coach voice off (click to turn on)';
      b.title = label; b.setAttribute('aria-label', label);
      b.classList.toggle('muted', k === 'off');
      b.classList.toggle('paused', k === 'paused');
      const hint = $(id.replace('Voice', 'Hint'));
      if (hint) hint.hidden = k !== 'paused';
    });
  }
  Voice.onChange(() => { renderVoiceBtns(); if (mode === 'setup') renderVoice(); });
  ['pCoachVoice', 'rvCoachVoice'].forEach((id) => $(id).addEventListener('click', () => {
    const k = $(id).dataset.k;
    if (k === 'stop') { Voice.stop(); return; }
    if (k === 'paused') { Voice.resume(); renderVoiceBtns(); return; }   // speaks again right here, inside the click
    cfg.voiceOn = !cfg.voiceOn; saveCfg();
    if (!cfg.voiceOn) Voice.stop();
    renderVoiceBtns();
  }));


  // ================= PLAY =================
  const cfg = Object.assign({ bot: 'mo', color: 'w', hints: true, takebacks: true, feedback: true, coach: false, evalbar: true, threats: true, wheels: 'full', coachId: 'ada', voiceOn: true, voices: {}, voice2: {}, maia: true }, store.get('pawnup.play.cfg', {}));
  if (!cfg.voices) cfg.voices = {};
  if (!cfg.voice2) cfg.voice2 = {};
  if (!['full', 'once', 'off'].includes(cfg.wheels)) cfg.wheels = 'full';
  if (!BOT[cfg.bot]) cfg.bot = 'mo';
  if (!COACH[cfg.coachId]) cfg.coachId = 'ada';
  const saveCfg = () => store.set('pawnup.play.cfg', cfg);
  // The assists. Each one can be switched on or off, before or during a game; a game played with all of them
  // off from start to finish counts as "unassisted".
  const ASSISTS = [['hints', 'Hints'], ['takebacks', 'Takebacks'], ['evalbar', 'Eval bar'], ['threats', 'Threat arrows'], ['feedback', 'Move labels'], ['coach', 'Best move'], ['wheels', 'Training wheels']];
  const assistOn = (k) => (k === 'wheels' ? cfg.wheels !== 'off' : !!cfg[k]);
  const unassisted = () => ASSISTS.every(([k]) => !assistOn(k));
  let mode = 'setup';     // setup | game | review
  let G = null;           // the game being played
  let R = null;           // the game being reviewed
  let turnToken = 0;
  let pendingStart = null;  // a drill or opening game waiting for "Start? Your current game will end."
  // finished analyses by FEN, so the training wheels can use the engine's verdict without waiting for it
  const done = new Map();
  const peek = (fen) => done.get(fen) || null;
  // the current game's position i (default: now) with its history, for analysis() and scoreMove()
  const hAt = (i) => (G ? { fens: G.fens, moves: G.moves, i: i === undefined ? G.moves.length : i } : null);
  const warm = (fen, h) => analysis(fen, undefined, h).then((a) => { if (a) { done.set(fen, a); if (done.size > 60) done.delete(done.keys().next().value); } return a; });
  const pBoard = new Board($('pBoard'), {
    movable: () => {
      if (mode === 'game' && G && !G.over && !G.busy && !G.warn && G.g.turn() === G.you) return G.you;
      if (mode === 'review' && R && R.retry && !R.retry.done) return R.retry.color;
      return null;
    },
    // while the bot thinks you can queue your next move, like on the big sites
    premovable: () => (mode === 'game' && G && !G.over && G.g.turn() !== G.you ? G.you : null),
    typable: () => mode === 'game' || (mode === 'review' && !!(R && R.retry)),
    onMove: (from, to, promo, dragged) => (mode === 'review' ? retryMove(from, to, promo, dragged) : userMove(from, to, promo, dragged))
  });
  pBoard.mountInput($('pBottom'));   // "Type a move", under the board

  // engine status chip
  Engine.onStatus((s, kind) => {
    const chip = $('engineChip');
    chip.className = 'engine-chip' + (s === 'ready' ? ' ok' : s === 'failed' ? ' bad' : '');
    chip.lastElementChild.textContent = s === 'loading' ? 'Starting Stockfish…' : s === 'crashed' ? 'Stockfish stopped. It restarts with the next search.' : s === 'ready' ? (kind === 'slow' ? 'Stockfish 10 ready (slow mode)' : 'Stockfish 19 ready') : 'The engine couldn’t start. Reload the page to try again.';
  });

  // the one-line summary beside "Customise", so the folded settings are still visible
  function renderCustomSum() {
    const on = ASSISTS.filter(([k]) => assistOn(k)).length;
    $('customSum').textContent = coach().name + ' · voice ' + (cfg.voiceOn ? 'on' : 'off') + ' · ' + (on ? on + ' of ' + ASSISTS.length + ' assists on' : 'no assists');
  }
  function renderAssistToggles() {
    renderCustomSum();
    $('optHints').checked = cfg.hints; $('optFeedback').checked = cfg.feedback; $('optCoach').checked = cfg.coach;
    $('optTakebacks').checked = cfg.takebacks; $('optEval').checked = cfg.evalbar; $('optThreats').checked = cfg.threats;
    $('optMaia').checked = cfg.maia !== false;
    document.querySelectorAll('#wheelsSeg button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.wheels === cfg.wheels)));
    $('setupUA').hidden = !unassisted();
  }
  function renderSetup() {
    const b = BOT[cfg.bot];
    $('botHero').innerHTML = botAv(b) + '<div><h2>' + esc(b.name) + '</h2><span class="r">Rating ' + rText(b) + ' · ' + esc(b.tag) + '</span>' + (maiaOn(b) ? ' <span class="maia-tag" title="' + esc(MAIA_TIP) + '">Human-like (Maia)</span>' : '') + '</div>';
    if (maiaOn(b) && window.PU.Maia) window.PU.Maia.warm(b.r);   // start loading the network now, so the first move is not slow
    $('botBio').textContent = b.bio;
    $('playBtn').textContent = 'Play vs ' + b.name;
    $('botGroups').innerHTML = GROUPS.map(([label, lo, hi]) => '<div><div class="label">' + label + '</div><div class="bot-grid">' +
      BOTS.filter((x) => x.r >= lo && x.r < hi).map((x) => '<button class="bot-tile" type="button" data-bot="' + x.id + '" aria-pressed="' + (x.id === cfg.bot) + '" aria-label="' + esc(x.name) + ', ' + rText(x) + (maiaOn(x) ? ', human-like moves (Maia)' : '') + '" title="' + esc(x.name) + ' (' + rText(x) + '): ' + esc(x.tag) + (maiaOn(x) ? '. Human-like (Maia)' : '') + '">' + botAv(x) + rText(x) + (maiaOn(x) ? '<i class="maia-dot" aria-hidden="true"></i>' : '') + '</button>').join('') +
      '</div></div>').join('');
    $('coachPick').innerHTML = COACHES.map((c) => '<button class="coach-tile" type="button" data-coach="' + c.id + '" aria-pressed="' + (c.id === cfg.coachId) + '"><span class="coach-av">' + c.av + '</span><span><b>' + esc(c.name) + '</b><small>' + esc(c.style) + '</small></span></button>').join('');
    $('coachBio').textContent = coach().bio;
    $('customDet').open = !!cfg.customOpen;
    renderVoice();
    document.querySelectorAll('#colorSeg button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.color === cfg.color)));
    renderAssistToggles();
    const games = store.get('pawnup.games', []);
    $('recentCard').hidden = !games.length;
    $('recentList').innerHTML = games.slice(0, 6).map((r) => {
      const b2 = BOT[r.bot] || BOTS[0];
      const res = r.winner === r.you ? 'win' : r.winner ? 'loss' : 'draw';
      return '<div class="recent-row">' + botAv(b2) + '<span class="meta"><b>' + esc(b2.name) + '</b> · ' + (r.drill ? esc(r.drill) : 'you played ' + SIDE[r.you]) + ' · ' + plural(Math.ceil(r.moves.length / 2), 'move') + (r.ua ? ' <span class="ua-badge sm">Unassisted</span>' : '') + '</span>' +
        '<span class="res ' + res + '">' + (res === 'win' ? 'Won' : res === 'loss' ? 'Lost' : 'Draw') + '</span><button class="btn sm" type="button" data-review="' + r.id + '">Review</button></div>';
    }).join('');
    // show the chosen bot across the board while choosing
    if (mode === 'setup') {
      const g = new Chess();
      pBoard.flip = cfg.color === 'b';
      pBoard.arrows = []; pBoard.badge = null; pBoard.hints = []; pBoard.premove = null;
      pBoard.set(g, null);
      renderBars({ bot: b, you: cfg.color === 'b' ? 'b' : 'w', g });
      hideChat();
      $('pEval').hidden = true;
    }
  }
  $('botGroups').addEventListener('click', (e) => { const t = e.target.closest('[data-bot]'); if (!t) return; cfg.bot = t.dataset.bot; saveCfg(); renderSetup(); });
  $('coachPick').addEventListener('click', (e) => { const t = e.target.closest('[data-coach]'); if (!t) return; cfg.coachId = t.dataset.coach; saveCfg(); renderSetup(); speak(coach().start); });
  // the Customise section remembers whether it was open
  $('customDet').addEventListener('toggle', () => { const o = $('customDet').open; if (o !== !!cfg.customOpen) { cfg.customOpen = o; saveCfg(); } });
  $('optVoice').addEventListener('change', (e) => { cfg.voiceOn = e.target.checked; saveCfg(); renderVoice(); renderVoiceBtns(); renderCustomSum(); if (cfg.voiceOn) speak(coach().start); else Voice.stop(); });
  $('voiceSel').addEventListener('change', (e) => { cfg.voice2[cfg.coachId] = e.target.value; saveCfg(); speak(pick(coach().say.best) + ' ' + pick(coach().say.great)); });
  $('voiceTest').addEventListener('click', () => { if (Voice.busy) Voice.stop(); else speak(coach().start); });
  $('colorSeg').addEventListener('click', (e) => { const t = e.target.closest('[data-color]'); if (!t) return; cfg.color = t.dataset.color; saveCfg(); renderSetup(); });
  [['optHints', 'hints'], ['optFeedback', 'feedback'], ['optCoach', 'coach'], ['optTakebacks', 'takebacks'], ['optEval', 'evalbar'], ['optThreats', 'threats']].forEach(([id, k]) => {
    $(id).addEventListener('change', () => { cfg[k] = $(id).checked; saveCfg(); renderAssistToggles(); });
  });
  $('optMaia').addEventListener('change', () => { cfg.maia = $('optMaia').checked; saveCfg(); renderSetup(); });
  $('wheelsSeg').addEventListener('click', (e) => { const t = e.target.closest('[data-wheels]'); if (!t) return; cfg.wheels = t.dataset.wheels; saveCfg(); renderAssistToggles(); });
  $('recentList').addEventListener('click', (e) => {
    const t = e.target.closest('[data-review]'); if (!t) return;
    const rec = store.get('pawnup.games', []).find((r) => r.id === t.dataset.review);
    if (rec) startReview(rec);
  });
  $('playBtn').addEventListener('click', () => startGame());

  // the assists during a game: one chip each
  function renderAssistChips() {
    $('pAssist').innerHTML = ASSISTS.map(([k, label]) => '<button type="button" class="chip" data-assist="' + k + '" aria-pressed="' + assistOn(k) + '"' +
      (k === 'wheels' ? ' title="Training wheels: ' + (cfg.wheels === 'full' ? 'always warn' : cfg.wheels === 'once' ? 'warn once a game' : 'off') + ' (click to change)"' : '') + '>' +
      label + (k === 'wheels' && cfg.wheels === 'once' ? ' ×1' : '') + '</button>').join('');
    $('gameUA').hidden = !(G && !G.assisted && unassisted());
  }
  $('pAssist').addEventListener('click', (e) => {
    const t = e.target.closest('[data-assist]');
    if (!t) return;
    const k = t.dataset.assist;
    if (k === 'wheels') cfg.wheels = cfg.wheels === 'full' ? 'once' : cfg.wheels === 'once' ? 'off' : 'full';
    else cfg[k] = !cfg[k];
    saveCfg();
    if (!G) return;
    if (!unassisted()) G.assisted = true;
    const mine = !G.over && !G.warn && G.g.turn() === G.you;
    if (k === 'evalbar' && cfg.evalbar) { const fen = G.g.fen(), id = G.id; warm(fen, hAt()).then((a) => { if (a && G && G.id === id && G.g.fen() === fen) setEvalBar(a.e); }); }
    if (k === 'threats' && mine) { if (cfg.threats) drawThreats(); else { pBoard.arrows = []; pBoard.render(); } }
    if (k === 'coach' && cfg.coach && mine) showBest(true);
    if (k === 'hints' && !cfg.hints) { pBoard.hints = []; pBoard.render(); }
    renderGame();
  });

  function showPanel(which) {
    mode = which;
    $('pSetup').hidden = which !== 'setup';
    $('pGame').hidden = which !== 'game';
    $('pReview').hidden = which !== 'review';
  }

  function capturedBy(g, fen0) {
    // pieces each side has taken, worked out from what is missing on the board (compared with the start position)
    let start = { w: { p: 8, n: 2, b: 2, r: 2, q: 1 }, b: { p: 8, n: 2, b: 2, r: 2, q: 1 } };
    if (fen0) {
      start = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
      parseB(fen0).forEach((p) => { if (p && p.t !== 'k') start[p.c][p.t]++; });
    }
    const have = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
    parseB(g.fen()).forEach((p) => { if (p && p.t !== 'k') have[p.c][p.t]++; });
    const out = { w: [], b: [] };
    const mat = { w: 0, b: 0 };
    for (const c of ['w', 'b']) for (const t of ['q', 'r', 'b', 'n', 'p']) {
      mat[c] += have[c][t] * VAL[t];
      for (let i = have[c][t]; i < start[c][t]; i++) out[other(c)].push(c + t);
    }
    return { out, diff: mat.w - mat.b };
  }
  function barHTML(o) {
    return o.av + '<span class="pinfo"><span class="pline"><span class="pname">' + esc(o.name) + '</span>' + (o.rating ? '<span class="pmeta">' + o.rating + '</span>' : '') +
      (o.tag ? '<span class="ptag">' + esc(o.tag) + '</span>' : '') +
      (o.thinking ? '<span class="thinking" role="status"><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span>thinking</span>' : '') + '</span>' +
      '<span class="caps">' + o.caps.map((c) => '<i>' + pcSpan(c) + '</i>').join('') + (o.adv > 0 ? '<em class="adv">+' + o.adv + '</em>' : '') + '</span></span>' +
      '<span class="side-dot ' + o.side + '" title="' + SIDE[o.side] + '"></span>';
  }
  const youAv = '<span class="avatar me"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8.2" r="4.6"/><path d="M2.5 24c.4-6 4.3-9.4 9.5-9.4s9.1 3.4 9.5 9.4z"/></svg></span>';
  let botBarId = 'pTop';
  function renderBars(o) {
    const { out, diff } = capturedBy(o.g, o.fen0);
    const botSide = other(o.you);
    const youTop = pBoard.flip ? o.you === 'w' : o.you === 'b';
    const youBar = barHTML({ name: 'You', av: youAv, caps: out[o.you], adv: o.you === 'w' ? diff : -diff, side: o.you });
    const botBar = barHTML({ name: o.bot.name, rating: rText(o.bot), tag: o.bot.tag, av: botAv(o.bot, o.thinking ? 'is-thinking' : '').replace('<span class="bot-av', '<span title="' + esc(o.bot.bio) + '" class="bot-av'),
      caps: out[botSide], adv: botSide === 'w' ? diff : -diff, side: botSide, thinking: !!o.thinking });
    $('pTop').firstElementChild.innerHTML = youTop ? youBar : botBar;
    $('pBottom').firstElementChild.innerHTML = youTop ? botBar : youBar;
    $('pTop').classList.toggle('bot-bar', !youTop); $('pBottom').classList.toggle('bot-bar', youTop);
    const id = youTop ? 'pBottom' : 'pTop';
    if (id !== botBarId) { hideChat(); botBarId = id; }
  }
  // the bot's speech bubble, on its own player bar; it fades after a few seconds
  let chatTimer = 0;
  function hideChat() { clearTimeout(chatTimer); ['pTop', 'pBottom'].forEach((id) => { $(id).lastElementChild.hidden = true; }); }
  function showChat(text) {
    if (!text) return;
    hideChat();
    const el = $(botBarId).lastElementChild;
    el.firstElementChild.textContent = text;
    el.classList.remove('out', 'pop');
    el.hidden = false;
    void el.offsetWidth;
    el.classList.add('pop');
    chatTimer = setTimeout(() => { el.classList.add('out'); chatTimer = setTimeout(() => { el.hidden = true; }, 450); }, Math.max(4500, 2600 + text.length * 55));
  }
  // the bot's card in the side panel: who you are playing, and the drill's goal when there is one
  function renderBotCard() {
    const b = BOT[(G || (R && R.rec) || { bot: cfg.bot }).bot] || BOTS[0];
    $('sayAv').outerHTML = botAv(b).replace('class="bot-av"', 'class="bot-av" id="sayAv"');
    $('botCardName').innerHTML = '<b>' + esc(b.name) + '</b><span class="pmeta">' + rText(b) + '</span><span class="ptag">' + esc(b.tag) + '</span>';
    $('sayText').textContent = b.bio;
    const d = G && G.drill;
    $('pDrill').hidden = !d;
    if (d) { $('pDrillTitle').textContent = d.title || 'Play it out'; $('pDrillGoal').textContent = d.goal || ''; }
  }

  function setEvalBar(ev) {
    const bar = $('pEval');
    if (!ev) return;
    const wp = wpW(ev);
    bar.classList.toggle('flip', pBoard.flip);
    bar.querySelector('.fill').style.height = (Math.max(0.03, Math.min(0.97, wp)) * 100) + '%';
    const t = $('pEvalTxt');
    t.textContent = evText(ev).replace('+', '').replace('−', '');
    const whiteAhead = wp >= 0.5;
    // the number sits at the end of the winning side's colour
    t.className = 'evaltxt ' + ((whiteAhead !== pBoard.flip) ? 'at-bottom' : 'at-top') + ' ' + (whiteAhead ? 'on-white' : 'on-black');
  }

  // ---------- a game ----------
  // opt (all optional): { fen: start position, bot: id, you: 'w'|'b', title, goal (a drill from PU.playFrom), rematch }
  function newGameRecord(you, startSans, opt) {
    opt = opt || {};
    const g = new Chess(opt.fen || undefined);
    const fens = [g.fen()], moves = [], sans = [];
    for (const s of startSans || []) { const m = g.move(s); if (!m) break; moves.push(uciOf(m)); sans.push(m.san); fens.push(g.fen()); }
    return {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), date: Date.now(), bot: opt.bot || cfg.bot, you, g, fens, moves, sans, over: null, live: {}, cls: {}, hints: 0, hintStep: 0,
      fen0: opt.fen || null, drill: opt.title || opt.goal ? { title: opt.title || '', goal: opt.goal || '' } : null, opt,
      assisted: !unassisted(), warned: 0, takebacks: 0, fast: 0, said: {}, chatPly: -9, spot: null, botEval: null, lastMove: null
    };
  }
  function startGame(startSans, opt) {
    opt = opt || {};
    Engine.boot();
    const col = opt.you || cfg.color;
    const you = col === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : col;
    const ended = abandonGame();   // a game still in progress ends here (kept for review only if both sides had played a little)
    hideWarn();
    $('pSwitch').hidden = true; pendingStart = null;
    pendingResume = false;
    reviewToken++; Engine.cancel('review');   // a review still being worked out stops here
    Voice.stop();
    Engine.cancel('bot'); cancelCoach();
    G = newGameRecord(you, startSans, opt);
    turnToken++;
    R = null;
    showPanel('game');
    if (ended) showNote('Your unfinished game vs ' + ended.name + ' was ended' + (ended.kept ? ' and counted as a resignation.' : '.'));
    pBoard.flip = you === 'b';
    pBoard.arrows = []; pBoard.badge = null; pBoard.hints = []; pBoard.premove = null; pBoard.clearAnno();
    $('overCard').hidden = true;
    $('pTools').hidden = false;
    $('resignConfirm').hidden = true;
    renderBotCard();
    renderGame();
    botSay([[opt.rematch ? 'rematch' : 'hi']]);
    const b = BOT[G.bot];
    const goal = G.drill && G.drill.goal ? '<b>Goal:</b> ' + esc(G.drill.goal) + '. ' : '';
    setCoach(null, G.drill ? G.drill.title || 'Play it out' : you === 'w' ? 'You play White' : 'You play Black', '<p class="why">' + goal + (you === G.g.turn() ? 'Your move.' : esc(b.name) + ' moves first.') + '</p>', null, coach().start);
    window.PU.sfx.start();
    saveCur();
    nextTurn();
  }
  // a short, non-modal note at the top of the game panel
  let noteTimer = 0;
  function showNote(text) {
    const el = $('pNote');
    el.textContent = text; el.hidden = false;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => { el.hidden = true; }, 7000);
  }
  // A game in progress is ended (a new game, a drill, or an opening is taking its place). It is kept as a lost-by-
  // resignation game (and counts for the bot's adaptive offer) only when both sides had made at least 2 moves;
  // shorter ones are just dropped. -> { name, kept } or null when there was nothing in progress
  function abandonGame() {
    const g = G;
    if (!g || g.over) return null;
    const side = (c) => g.moves.filter((u, i) => g.fens[i].split(' ')[1] === c).length;
    const kept = side(g.you) >= 2 && side(other(g.you)) >= 2;
    Engine.cancel('bot');
    turnToken++;
    g.thinking = false;
    if (kept) {
      g.over = { winner: other(g.you), reason: 'resignation' };
      saveRecord(g, g.over, 'loss');
    } else {
      g.over = { winner: null, reason: 'abandoned' };
      store.del('pawnup.play.cur');
    }
    return { name: BOT[g.bot].name, kept };
  }
  // start a game, asking first when one is in progress and has had some moves ("Start the drill? Your current game will end.")
  function requestStart(startSans, opt, what) {
    const busyGame = mode === 'game' && G && !G.over && G.moves.length > 0;
    if (!busyGame) { startGame(startSans, opt); return; }
    pendingStart = { startSans, opt };
    $('pSwitchTxt').textContent = 'Start ' + (what || 'the new game') + '? Your current game vs ' + BOT[G.bot].name + ' will end.';
    $('pSwitch').hidden = false;
    $('pSwitchGo').focus({ preventScroll: true });
  }
  $('pSwitchGo').addEventListener('click', () => { const p = pendingStart; $('pSwitch').hidden = true; pendingStart = null; if (p) startGame(p.startSans, p.opt); });
  $('pSwitchNo').addEventListener('click', () => { $('pSwitch').hidden = true; pendingStart = null; });
  function lastMoveOf(rec) {
    const u = rec.moves[rec.moves.length - 1];
    return u ? { from: u.slice(0, 2), to: u.slice(2, 4) } : null;
  }
  function renderGame() {
    if (!G) return;
    if (!G.warn) pBoard.set(G.g, lastMoveOf(G));   // a training-wheels warning shows the move you're about to play
    renderBars({ bot: BOT[G.bot], you: G.you, g: G.g, thinking: G.thinking, fen0: G.fen0 });
    $('pEval').hidden = !cfg.evalbar;
    const yourTurn = !G.over && !G.warn && G.g.turn() === G.you;
    $('bestBtn').innerHTML = UI.bulb + 'Hint';
    $('threatBtn').innerHTML = UI.eye + 'Threats';
    $('undoBtn').innerHTML = UI.undo + 'Takeback';
    $('flipBtn').innerHTML = UI.flip + 'Flip';
    $('resignBtn').innerHTML = UI.flag + 'Resign';
    $('bestBtn').disabled = !cfg.hints || !yourTurn;
    $('bestBtn').title = cfg.hints ? 'A nudge first; press again to see the move' : 'Turn on hints under Assists';
    $('threatBtn').disabled = !cfg.threats || !yourTurn;
    $('threatBtn').title = cfg.threats ? 'What your opponent threatens right now' : 'Turn on threat arrows under Assists';
    $('undoBtn').disabled = !cfg.takebacks || !!G.over || !!G.warn || !G.moves.some((u, i) => G.fens[i].split(' ')[1] === G.you);
    $('undoBtn').title = cfg.takebacks ? 'Undo your last move' : 'Turn on takebacks under Assists';
    $('resignBtn').disabled = !!G.over;
    renderMoveList($('pMoves'), G.sans, G.fens, G.live, null);
    $('pOpening').textContent = openingName(G.fens) || '';
    renderAssistChips();
  }
  function renderMoveList(el, sans, fens, clsMap, cur) {
    if (!sans.length) { el.innerHTML = '<span class="empty">No moves yet.</span>'; return; }
    const startNo = +fens[0].split(' ')[5];
    const blackFirst = fens[0].split(' ')[1] === 'b';
    const html = [];
    let no = startNo;
    if (blackFirst) html.push('<span class="n">' + no + '.</span><span></span>');
    for (let i = 0; i < sans.length; i++) {
      const isWhite = fens[i].split(' ')[1] === 'w';
      if (isWhite) html.push('<span class="n">' + no + '.</span>');
      const c = clsMap && clsMap[i];
      html.push('<button type="button" data-ply="' + (i + 1) + '"' + (cur === i + 1 ? ' class="cur"' : '') + '>' + (c ? ci(c.cls || c) : '') + esc(sans[i]) + '</button>');
      if (!isWhite) no++;
    }
    el.innerHTML = html.join('');
    const curEl = el.querySelector('.cur');
    if (curEl) { const top = curEl.offsetTop - el.offsetTop; if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - 30) el.scrollTop = top - 60; }
    if (cur === null) el.scrollTop = el.scrollHeight;
  }

  // ---------- bot chat (tech.md §2): events -> at most one line every two moves ----------
  const CHAT_PRI = { hi: 9, rematch: 9, win: 9, loss: 9, draw: 9, resign: 9, oops: 8, spot: 7, ublunder: 7, ugreat: 7, promo: 7, confident: 6, nervous: 6, took: 6, qtrade: 5, takeback: 5, fast: 5, endgame: 5, open: 4, lost: 4, castle: 3, check: 3 };
  const CHAT_ODDS = { took: 0.75, lost: 0.5, castle: 0.5, check: 0.4, open: 0.85, endgame: 0.8, qtrade: 0.85, spot: 0.9, fast: 0.8 };
  const CHAT_ONCE = ['open', 'endgame', 'qtrade', 'confident', 'nervous', 'fast', 'takeback'];
  function botSay(events) {
    if (!G || !events.length || quietNow()) return;   // not on the Play tab: the bot keeps quiet
    const ply = G.moves.length;
    const ok = events.filter(([k]) => {
      const pr = CHAT_PRI[k] || 1;
      if (CHAT_ONCE.includes(k) && G.said[k]) return false;
      if (pr >= 9) return true;
      if (ply - G.chatPly < (pr >= 7 ? 3 : 4)) return false;
      return Math.random() < (CHAT_ODDS[k] || 1);
    }).sort((a, b) => (CHAT_PRI[b[0]] || 1) - (CHAT_PRI[a[0]] || 1));
    if (!ok.length) return;
    const [k, vars] = ok[0];
    const text = botLine(BOT[G.bot], k, vars);
    if (!text) return;
    G.said[k] = true; G.chatPly = ply;
    showChat(text);
  }
  const queensOn = (fen) => (fen.split(' ')[0].match(/q/gi) || []).length;
  const endgameAt = (fen) => parseB(fen).reduce((s, p) => s + (p && p.t !== 'p' && p.t !== 'k' ? VAL[p.t] : 0), 0) <= 20;
  // facts about the game after any move: queens traded, endgame reached, an opening with a name, how the bot feels
  function boardEvents(ev, info) {
    const n = G.moves.length;
    if (n >= 2 && queensOn(G.fens[n]) === 0 && queensOn(G.fens[n - 2]) >= 2) ev.push(['qtrade']);
    if (n > 16 && endgameAt(G.fens[n])) ev.push(['endgame']);
    if (n >= 5 && n <= 20 && !G.said.open) { const op = openingName(G.fens); if (op) ev.push(['open', { o: op.split(':')[0] }]); }
    if (info && info.top !== null) {
      if (info.top >= 300 && !(G.botEval >= 200)) ev.push(['confident']);
      if (info.top <= -300 && !(G.botEval <= -200)) ev.push(['nervous']);
    }
  }
  function userEvents(m, fenBefore, premoved) {
    const ev = [];
    if (m.captured) {
      // a piece the bot had left hanging, or a fair trade
      if (Coach.hangers(fenBefore, other(G.you), 2).some((h) => h.sq === m.to)) ev.push(['oops', { p: NAME[m.captured] }]);
      else if (VAL[m.captured] >= 3) ev.push(['lost', { p: NAME[m.captured] }]);
    }
    // a piece you just left hanging: bots above 700 notice it (and say so if they take it)
    G.spot = null;
    if (BOT[G.bot].r > 700) {
      const before = new Set(Coach.hangers(fenBefore, G.you, 2).map((h) => h.sq));
      const fresh = Coach.hangers(G.g.fen(), G.you, 2).find((h) => !before.has(h.sq) || h.sq === m.to);
      if (fresh) G.spot = fresh.sq;
    }
    // a premove goes off the instant it's your turn: that says nothing about how fast you think
    if (!premoved) G.fast = Date.now() - (G.turnAt || 0) < 1500 && G.moves.length > 10 ? G.fast + 1 : 0;
    if (!premoved && G.fast >= 3) ev.push(['fast']);
    boardEvents(ev, null);
    botSay(ev);
  }
  function botEvents(m, info) {
    const ev = [];
    if (m.captured) {
      if (G.spot === m.to && BOT[G.bot].r > 700) ev.push(['spot', { p: NAME[m.captured] }]);
      else if (VAL[m.captured] >= 3) ev.push(['took', { p: NAME[m.captured] }]);
    }
    G.spot = null;
    if (m.promotion) ev.push(['promo']);
    if (m.flags.includes('k') || m.flags.includes('q')) ev.push(['castle']);
    if (m.san.includes('+')) ev.push(['check']);
    boardEvents(ev, info);
    botSay(ev);
  }

  // The coach's speech bubble. line = the coach's own words in their voice (optional), spoken aloud together with
  // `extra` (at most one sentence of the reason; only spoken, the full text is on screen). soon: wait until the
  // viewer stops on a move for a moment (review stepping)
  function coachCard(prefix, cls, title, body, icon, line, extra, soon) {
    const box = $(prefix);
    box.className = 'card feedback coach-card' + (cls ? ' cls' : '');
    box.style.setProperty('--cc', cls ? 'var(--c-' + cls + ')' : '');
    $(prefix + 'Av').innerHTML = coach().av;
    $(prefix + 'Av').title = coach().name;
    $(prefix + 'Ico').innerHTML = cls ? CLS[cls].ico : (icon || UI.move);
    $(prefix + 'Ico').hidden = !cls && !icon;
    $(prefix + 'Title').textContent = title;
    $(prefix + 'Say').textContent = line || '';
    $(prefix + 'Say').hidden = !line;
    // the coach's own words go through speechText here; `extra` is already in spoken form (firstSentence)
    const spoken = [line ? speechText(line) : '', extra].filter(Boolean).join(' ');
    if (spoken) { if (soon) Voice.soon(spoken, coach()); else Voice.speak(spoken, coach()); }
    else Voice.stop();   // a card with nothing to say replaces the old one: its pending or playing speech is stale
    $(prefix + 'Body').innerHTML = body || '';
    renderVoiceBtns();
  }
  const setCoach = (cls, title, body, icon, line, extra) => coachCard('pCoach', cls, title, body, icon, line, extra);
  const setRvCoach = (cls, title, body, icon, line, extra) => coachCard('rvCoach', cls, title, body, icon, line, extra, true);
  const paras = (parts) => parts.filter(Boolean).map((p) => '<p class="why">' + p + '</p>').join('');

  function saveCur() {
    if (!G || G.over) { store.del('pawnup.play.cur'); return; }
    store.set('pawnup.play.cur', { v: 2, id: G.id, date: G.date, bot: G.bot, you: G.you, moves: G.moves, live: G.live, hints: G.hints, fen0: G.fen0 || undefined, drill: G.drill || undefined, assisted: G.assisted, warned: G.warned, takebacks: G.takebacks });
  }
  function overState(g) {
    if (g.in_checkmate()) return { winner: other(g.turn()), reason: 'checkmate' };
    if (g.in_stalemate()) return { winner: null, reason: 'stalemate' };
    if (g.insufficient_material()) return { winner: null, reason: 'insufficient material' };
    if (g.in_threefold_repetition()) return { winner: null, reason: 'repetition' };
    if (g.in_draw()) return { winner: null, reason: 'the 50-move rule' };
    return null;
  }
  function nextTurn() {
    if (!G) return;
    const o = overState(G.g);
    if (o) { endGame(o); return; }
    if (cfg.evalbar) { const fen = G.g.fen(), id = G.id; warm(fen, hAt()).then((a) => { if (a && G && G.id === id && G.g.fen() === fen) setEvalBar(a.e); }); }
    if (G.g.turn() === G.you) yourTurn(); else botTurn();
  }
  function yourTurn() {
    G.hintStep = 0;
    G.turnAt = Date.now();
    G.pre = false;
    pBoard.hints = [];
    renderGame();
    if (pBoard.premove) {
      // a queued premove goes off as soon as it is your turn, if it is still legal; when it isn't, the turn
      // carries on as usual (warm-up, threat arrows, the best move)
      const fen = G.g.fen(), token = turnToken, g0 = G;
      setTimeout(() => {
        if (!G || G !== g0 || token !== turnToken || G.g.fen() !== fen) return;
        G.pre = true;
        let ok = false;
        try { ok = pBoard.playPremove(); } catch (e) { ok = false; }
        if (!ok) { G.pre = false; window.PU.sfx.illegal(); myTurnAssists(); }
      }, 40);
      return;
    }
    myTurnAssists();
  }
  function myTurnAssists() {
    if (!G || G.over || G.g.turn() !== G.you) return;
    if (cfg.coach) showBest(true);
    else { warm(G.g.fen(), hAt()); if (cfg.threats) drawThreats(); } // warm up, so hints, the rating of your move and the training wheels are quick
  }
  // threat arrows (an assist): what your opponent could take, or mate with, if you ignored it
  function drawThreats() {
    if (!G || G.over || G.g.turn() !== G.you) return;
    const ts = Coach.threatsAgainst(G.g.fen(), G.you).filter((t) => t.u);
    if (!ts.length) return;
    pBoard.arrows = ts.slice(0, 3).map((t) => ({ from: t.u.slice(0, 2), to: t.u.slice(2, 4), color: ARROW.bad, op: 0.55 }));
    pBoard.render();
  }
  async function botTurn() {
    const token = ++turnToken;
    const g0 = G;
    const bot = BOT[G.bot];
    G.thinking = true; renderGame();
    const t0 = Date.now();
    const fen = G.g.fen(), last = G.lastMove;
    const stale = () => token !== turnToken || !G || G !== g0 || G.over;
    // The turn always goes on: whatever fails below (the pick, the think-time features, the move itself) the bot
    // still plays something, so "thinking" can never get stuck.
    let res = null, failed = false;
    const pos = Coach.positionCmd(G.fens, G.moves, G.moves.length);   // the game's moves, so the engine sees repetitions
    try { res = await Brain.pick(G.g, bot.r, G.moves.length, G.fens, { maia: cfg.maia !== false, pos }); } catch (e) { failed = true; res = null; }
    if (stale()) return;
    if (!res) {
      // an exception in the pick, or the engine could not run: the engine's quick top move, else any legal move
      res = await fallbackPick(fen, pos);
      if (stale()) return;
      if (!failed && !G.engineMsg) {
        G.engineMsg = true;
        setCoach(null, 'The engine stopped', '<p class="why">The engine stopped, so ' + esc(bot.name) + ' played a quick move instead. It restarts on its own; if this keeps happening, reload the page.</p>');
      }
    }
    const u = res.u, info = res.info;
    // a human-like pause: quick for forced moves and recaptures, longer when the position is tense (tech.md §2)
    let think = 800;
    try {
      const m0 = new Chess(fen).move(mv(u));
      think = Brain.thinkMs(bot.r, {
        legal: info.legal, book: info.book, check: G.g.in_check(),
        recapture: !!(m0 && m0.captured && last && last.captured && last.to === m0.to),
        capture: G.g.moves({ verbose: true }).some((x) => x.captured),
        close: !!info.close || Brain.isClose(bot.r, info.top, info.second),
        swing: Brain.isSwing(bot.r, info.top, G.botEval),
        after: !!(last && last.captured)
      });
    } catch (e) { think = 800; }
    const wait = think - (Date.now() - t0);
    if (wait > 0) await sleep(wait);
    if (stale()) return;
    G.thinking = false;
    pBoard.arrows = []; // your move's label stays until you move again, like chess.com
    let m = null;
    try { m = G.g.move(mv(u)); } catch (e) { m = null; }
    if (!m) {
      // the chosen move wasn't legal after all: any legal move rather than a stalled game
      const legal = G.g.moves({ verbose: true });
      if (legal.length) m = G.g.move(legal[Math.floor(Math.random() * legal.length)]);
    }
    if (!m) { renderGame(); nextTurn(); return; }   // no legal move: nextTurn ends the game
    record(m);
    G.lastMove = m;
    if (!quietNow()) moveSound(m, G.g, true);
    try { botEvents(m, info); } catch (e) {}
    if (info.top !== null) G.botEval = info.top;
    saveCur();
    if (cfg.feedback) oppFeedback(G.moves.length - 1).catch(() => {});
    nextTurn();
  }
  // the bot's move when its normal pick failed: the engine's best move at a quick depth if it answers, else a random legal move
  // pos: the game's position command (Coach.positionCmd), optional
  async function fallbackPick(fen, pos) {
    const g = new Chess(fen), legal = g.moves({ verbose: true });
    const info = { legal: legal.length, book: false, top: null, second: null, kind: null };
    if (!legal.length) return { u: '', info };
    // (the 2.5 s cap is cleared once the race is decided: left running it would cancel the next turn's search)
    let timer = 0;
    try {
      const cap = new Promise((res) => { timer = setTimeout(() => { timer = 0; Engine.cancel('bot'); res(null); }, 2500); });
      const r = await Promise.race([Engine.analyse(fen, { depth: 6, multipv: 1, movetime: 600, tag: 'bot', pos }), cap]);
      const b = r && r.best;
      if (b && legal.some((m) => uciOf(m) === b)) return { u: b, info };
    } catch (e) {} finally { clearTimeout(timer); }
    return { u: uciOf(legal[Math.floor(Math.random() * legal.length)]), info };
  }
  function record(m) {
    G.moves.push(uciOf(m)); G.sans.push(m.san); G.fens.push(G.g.fen());
  }

  // ---------- training wheels: stop before a move that hangs a piece, ignores a threat or allows mate in one ----------
  // A quick static check (capture counting on every square, plus mate in one). When the engine has already
  // finished its search of the position and ranks the move near the top, it is a real sacrifice or a fine
  // trade, so no warning.
  function wheelsCheck(fen, m, fenAfter) {
    if (cfg.wheels === 'off' || (cfg.wheels === 'once' && G.warned >= 1)) return null;
    const me = G.you, opp = other(me);
    const after = new Chess(fenAfter);
    if (after.in_checkmate() || after.in_draw()) return null;
    const A = peek(fen);
    if (A && A.lines && A.lines.length) {
      const sg = me === 'w' ? 1 : -1;
      const l = A.lines.find((x) => x.u === uciOf(m));
      if (l && sg * (cpScore(A.lines[0].e) - cpScore(l.e)) < 120) return null;
    }
    const mates = Coach.mateMoves(fenAfter, opp);
    if (mates.length) return { kind: 'mate', u: uciOf(mates[0]), san: mates[0].san };
    const gain = m.captured ? VAL[m.captured] : 0;
    const before = Coach.hangers(fen, me, 2), aft = Coach.hangers(fenAfter, me, 2);
    const arrow = (sq) => Coach.threatsAgainst(fenAfter, me).find((t) => t.kind === 'piece' && t.sq === sq) || {};
    const fresh = aft.filter((h) => h.sq === m.to || !before.some((b) => b.sq === h.sq));
    if (fresh.length && fresh[0].v - gain >= 2) { const t = arrow(fresh[0].sq); return { kind: 'hang', sq: fresh[0].sq, t: fresh[0].t, u: t.u, by: t.by }; }
    const still = before.filter((b) => b.sq !== m.from && aft.some((a) => a.sq === b.sq && a.v >= 2));
    if (still.length && gain < VAL[still[0].t] && !/[+#]/.test(m.san)) { const t = arrow(still[0].sq); return { kind: 'ignore', sq: still[0].sq, t: still[0].t, u: t.u, by: t.by }; }
    return null;
  }
  function showWarn(w, from, to, promo, m) {
    G.warn = { from, to, promo };
    G.warned++;
    const tmp = new Chess(G.g.fen());
    tmp.move(promo ? { from, to, promotion: promo } : { from, to });
    pBoard.premove = null;
    pBoard.set(tmp, { from: m.from, to: m.to });
    pBoard.arrows = w.u ? [{ from: w.u.slice(0, 2), to: w.u.slice(2, 4), color: ARROW.bad, op: 0.85 }] : [];
    pBoard.render();
    const yours = 'your ' + NAME[w.t] + ' on ' + w.sq;
    const text = w.kind === 'mate' ? 'After ' + m.san + ', ' + BOT[G.bot].name + ' can checkmate you with ' + w.san + '.'
      : w.kind === 'hang' ? 'After ' + m.san + ', ' + yours + ' can be taken' + (w.by ? ' by the ' + NAME[w.by] : '') + ' for free.'
        : cap(yours) + ' is under attack, and ' + m.san + ' doesn’t save it.';
    $('pWarnTitle').textContent = w.kind === 'mate' ? 'Careful: that allows checkmate!' : 'Careful!';
    $('pWarnText').textContent = text;
    $('pWarnNote').textContent = cfg.wheels === 'once' ? 'Training wheels: once a game, so this is this game’s only warning.' : 'Training wheels are on. Change them under Assists.';
    $('pWarn').hidden = false;
    try { $('pWarnBack').focus({ preventScroll: true }); } catch (e) {}
    renderGame();
    speak(w.kind === 'mate' ? 'Careful! That allows checkmate.' : 'Careful! ' + text);
  }
  function hideWarn() { $('pWarn').hidden = true; if (G) G.warn = null; }
  $('pWarnBack').addEventListener('click', () => {
    if (!G || !G.warn) return;
    hideWarn();
    G.pre = false;
    pBoard.arrows = [];
    renderGame();
    setCoach(null, 'Good call', '<p class="why">Before every move, ask: what can my opponent take or attack after it?</p>', UI.undo);
    if (cfg.threats) drawThreats();
  });
  $('pWarnGo').addEventListener('click', () => {
    if (!G || !G.warn) return;
    const w = G.warn;
    hideWarn();
    pBoard.arrows = [];
    commitUserMove(w.from, w.to, w.promo);
  });

  async function userMove(from, to, promo) {
    if (!G || G.over || G.warn || G.g.turn() !== G.you) return;
    const fen = G.g.fen();
    const test = new Chess(fen);
    const m = test.move(promo ? { from, to, promotion: promo } : { from, to });
    if (!m) { pBoard.render(); return; }
    // the training wheels are a helper: if the check itself fails, treat it as "no warning" and play the move
    let w = null;
    try { w = wheelsCheck(fen, m, test.fen()); } catch (e) { w = null; }
    if (w) { try { showWarn(w, from, to, promo, m); return; } catch (e) { hideWarn(); } }
    commitUserMove(from, to, promo);
  }
  function commitUserMove(from, to, promo) {
    if (!G || G.over || G.g.turn() !== G.you) return;
    const fenBefore = G.g.fen();
    const m = G.g.move(promo ? { from, to, promotion: promo } : { from, to });
    if (!m) { pBoard.render(); return; }
    const premoved = !!G.pre; G.pre = false;
    record(m);
    G.lastMove = m;
    moveSound(m, G.g, false);
    pBoard.arrows = []; pBoard.badge = null; pBoard.hints = [];
    userEvents(m, fenBefore, premoved);
    const ply = G.moves.length - 1;
    renderGame();
    saveCur();
    if (cfg.feedback) liveFeedback(ply);
    else setCoach(null, 'Your move: ' + m.san, '');
    nextTurn();
  }
  const inBookAt = (fens, i) => fens.slice(1, i + 2).every((f) => bookEntry(f));

  // An early queen sortie: a queen move before move 6 that is not a capture, not an answer to a check, and not a queen
  // that was under attack (1.e4 d5 2.exd5 Qxd5 3.Nc3 Qa5 is the main line, not a sortie). -> the move, or null
  function earlyQueenMove(fen, u) {
    try {
      const no = +fen.split(' ')[5] || 1;
      if (no >= 6) return null;
      const g = new Chess(fen);
      if (g.in_check()) return null;
      const m = g.move(mv(u));
      if (!m || m.piece !== 'q' || m.captured) return null;
      // how far up the board she went, counted from her own side: a sortie is the 4th rank or beyond (Qh5), or the
      // 3rd rank in the first three moves (Qf3). A quiet 2nd/3rd-rank queen move later (Qc2, ...Qf6 in the Scotch) is not.
      const rank = m.color === 'w' ? +m.to[1] : 9 - +m.to[1];
      if (rank < 3 || (rank === 3 && no > 3)) return null;
      const t = fen.split(' '); t[1] = t[1] === 'w' ? 'b' : 'w'; t[3] = '-';
      const o = new Chess(t.join(' '));
      if (o.moves({ verbose: true }).some((x) => x.to === m.from)) return null;   // she was attacked and moved away
      return m;
    } catch (e) { return null; }
  }
  // What the coach says about a book move that is an early queen sortie: the label stays "Book", the praise goes.
  const EQ_LINE = 'It is book, but be careful: an early queen gets chased.';
  function earlyQueenParts(m, isYou) {
    const scholar = (m.color === 'w' ? ['h5', 'f3'] : ['h4', 'f6']).includes(m.to);
    const target = m.color === 'w' ? 'f7' : 'f2';
    if (!isYou) return ['Their queen came out early. It is known opening theory, but it is easy to chase: look for a developing move that attacks it.'];
    return ['<b>' + esc(m.san) + '</b> is known opening theory, so it keeps the Book label, but beginners should avoid it. Bringing the queen out this early lets your opponent chase her with knights and bishops, and every move she spends running away is a move they use to develop.'
      + (scholar ? ' It points at ' + target + ', the idea behind Scholar’s mate. That only works on a careless opponent: a calm reply that blocks or attacks her ends the trick, and then she is the one in trouble.' : '')];
  }

  // rate move i of the current game (needs the analyses before and after it); remembers the result
  async function rateMove(i) {
    if (G.cls[i]) return G.cls[i];
    const g0 = G, fen0 = G.fens[i], u0 = G.moves[i];
    const [A, B] = await Promise.all([analysis(G.fens[i], undefined, hAt(i)), analysis(G.fens[i + 1], undefined, hAt(i + 1))]);
    if (!A || !B) return null;
    // the played move scored in the same kind of search as the best move (when A's top lines don't include it)
    if (G !== g0 || G.fens[i] !== fen0 || G.moves[i] !== u0) return null;   // new game or take-back meanwhile
    const P = needsPM(fen0, u0, A, B, inBookAt(g0.fens, i)) ? await scoreMove(fen0, u0, A, undefined, hAt(i)) : null;
    if (G !== g0 || G.fens[i] !== fen0 || G.moves[i] !== u0) return null;   // new game or take-back meanwhile
    const prev = i > 0 ? G.cls[i - 1] || null : null;
    const c = Coach.classify({ fen: G.fens[i], u: G.moves[i], A, B, P, prev, inBook: inBookAt(G.fens, i) });
    const m = new Chess(G.fens[i]).move(mv(G.moves[i]));
    Object.assign(c, { san: m.san, to: m.to, captured: m.captured || null, A, B });
    G.cls[i] = c;
    return c;
  }
  async function liveFeedback(i) {
    const id = G.id, u0 = G.moves[i], gen = G.takebacks;
    const stale = () => !G || G.id !== id || G.moves.length <= i || G.moves[i] !== u0 || G.takebacks !== gen;
    setCoach(null, 'Checking ' + G.sans[i] + '…', '', UI.chart);
    // book moves need no engine: label them straight away
    if (inBookAt(G.fens, i) && G.moves.length - 1 === i) { pBoard.badge = { sq: G.moves[i].slice(2, 4), cls: 'book' }; pBoard.render(); }
    // rate the opponent's move first, so "Miss" knows whether there was a mistake to punish
    if (i > 0 && !G.cls[i - 1]) await rateMove(i - 1);
    if (stale()) return;
    const c = await rateMove(i);
    if (stale()) return;
    if (!c) { setCoach(null, 'Coach unavailable', '<p class="why">The engine stopped before it could rate this move. It restarts on its own, so your next move should be rated; if not, reload the page.</p>'); return; }
    G.live[i] = c.cls;
    const inBook = c.cls === 'book';
    const x = Coach.explain({ fen: G.fens[i], u: G.moves[i], A: c.A, B: c.B, cls: c.cls, isYou: true, prev: G.cls[i - 1] || null, bookName: inBook ? openingName(G.fens.slice(0, i + 2)) : null });
    const bad = !GOODISH.includes(c.cls);
    // a book move that is an early queen sortie: still labelled Book, but no praise
    const eq = inBook ? earlyQueenMove(G.fens[i], G.moves[i]) : null;
    if (eq) x.parts = earlyQueenParts(eq, true);
    let body = paras(x.parts);
    const btns = [];
    if (bad && cfg.takebacks && !G.over) btns.push('<button class="btn sm" type="button" data-act="takeback">' + UI.undo + 'Take it back</button>');
    if (btns.length) body += '<div class="fb-btns">' + btns.join('') + '</div>';
    // spoken: the coach's reaction, plus one sentence of the reason when the move matters
    setCoach(c.cls, x.title, body, null, eq ? EQ_LINE : voice(c.cls, true), !eq && ['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder'].includes(c.cls) && x.parts[0] ? firstSentence(x.parts[0]) : '');
    // the bot reacts to a big swing (20+ points of win chance) or a great find
    if (G.moves.length - 2 <= i && !G.over) {
      if (c.loss >= 0.2) botSay([['ublunder']]);
      else if (c.cls === 'brilliant' || c.cls === 'great') botSay([['ugreat']]);
    }
    if (G.moves.length - 2 <= i) {
      // label on your move (it stays after the bot replies); the danger it allows as a red arrow while the position is still on the board
      pBoard.badge = { sq: G.moves[i].slice(2, 4), cls: c.cls };
      if (G.moves.length - 1 === i && bad && x.threat && ['mistake', 'blunder', 'miss'].includes(c.cls)) pBoard.arrows = [{ from: x.threat.u.slice(0, 2), to: x.threat.u.slice(2, 4), color: ARROW.bad, op: 0.75 }];
      pBoard.render();
    }
    if (!quietNow()) { if (['blunder', 'mistake', 'miss'].includes(c.cls)) sound('bad'); else if (['brilliant', 'great'].includes(c.cls)) sound('good'); }
    renderMoveList($('pMoves'), G.sans, G.fens, G.live, null);
    saveCur();
  }
  // after the bot moves: if it slipped up, the coach tells you there is something to find
  async function oppFeedback(i) {
    const id = G.id, u0 = G.moves[i], gen = G.takebacks;
    const c = await rateMove(i);
    if (!c || !G || G.id !== id || G.over || G.moves.length - 1 !== i || G.moves[i] !== u0 || G.takebacks !== gen || G.g.turn() !== G.you) return;
    const myMate = mateFor(c.B.e, G.you);
    if (!['mistake', 'blunder', 'miss'].includes(c.cls) && !(myMate && myMate <= 3)) {
      // the bot's own early queen sortie: a nudge toward the usual answer (develop with a move that attacks her)
      const eq = earlyQueenMove(G.fens[i], G.moves[i]);
      if (eq) setCoach(c.cls === 'book' ? 'book' : null, BOT[G.bot].name + ' played ' + c.san, '<p class="why">' + earlyQueenParts(eq, false)[0] + '</p>', UI.eye, 'Their queen came out early — look for a developing move that attacks it.');
      return;
    }
    const k = myMate && myMate <= 3 ? 'mate' : c.cls === 'mistake' ? 'mistake' : 'blunder';
    const what = myMate ? 'There is a forced checkmate in ' + myMate + '.' : 'You can win material or get a big advantage here.';
    setCoach(c.cls, BOT[G.bot].name + ' played ' + c.san + (c.cls === 'blunder' ? '??' : '?'),
      '<p class="why">' + what + ' Look for checks, captures and threats.</p>' + (cfg.hints ? '<div class="fb-btns"><button class="btn sm" type="button" data-act="hint">' + UI.bulb + 'Give me a hint</button></div>' : ''),
      null, coach().opp[k]);
  }
  // One click shows everything: the idea, the move as an arrow, and why it works.
  async function showBest(auto) {
    if (!G || G.over || G.warn || G.g.turn() !== G.you) return;   // not while the training-wheels warning is on the board
    const fen = G.g.fen(), id = G.id, gen = G.takebacks;
    if (!auto) setCoach(null, 'Thinking…', '', UI.bulb);
    const A = await analysis(fen, undefined, hAt());
    // the position (or the game) may have moved on while the engine worked
    const current = G && G.id === id && !G.over && !G.warn && G.takebacks === gen && G.g.fen() === fen && G.g.turn() === G.you;
    if (!A && !auto && current) { setCoach(null, 'Engine unavailable', '<p class="why">The engine stopped before it found the best move. It restarts on its own: ask again in a moment.</p>', UI.bulb); return; }
    if (!A || !current || !A.pv.length) return;
    const best = A.pv[0];
    if (!auto && G.hintStep === 0) { G.hintStep = 1; G.hints++; }
    pBoard.hints = [best.slice(0, 2)];
    pBoard.arrows = [{ from: best.slice(0, 2), to: best.slice(2, 4), color: ARROW.best }];
    pBoard.render();
    const h = Coach.hintFor(fen, A);
    const who = whoFor(G.you, true);
    const gp = goodPoints(fen, best, A.pv, who, mateFor(A.e, G.you), G.cls[G.moves.length - 1] || null);
    let body = '<p class="why">' + esc(h.idea) + '</p>';
    body += '<p class="why">' + (gp.pts.length ? 'It ' + joinPts(gp.pts) + '. ' : '') + standing(A.e, G.you, who) + '</p>';
    const danger = Coach.threatsAgainst(fen, G.you).filter((t) => t.kind === 'piece' && t.sq !== best.slice(0, 2) && t.v >= 2);
    if (danger.length && !(gp.f && gp.f.saved.length)) body += '<p class="why">Also watch out: your ' + NAME[danger[0].t] + ' on ' + danger[0].sq + ' is under attack.</p>';
    body += '<div class="muted-line">Line: <b>' + esc(numbered(fen, A.pv, 5)) + '</b> · Eval ' + evText(A.e) + '</div>';
    setCoach('best', 'Best move: ' + (gp.f ? gp.f.san : best), body, null, '', auto ? '' : speechText(h.idea));   // the idea is in the body: speak it, don't show it twice
    renderGame();
  }
  // what your opponent is threatening right now, drawn on the board
  function showThreats() {
    if (!G || G.over || G.g.turn() !== G.you) return;
    const fen = G.g.fen();
    const ts = Coach.threatsAgainst(fen, G.you);
    pBoard.hints = []; pBoard.clearAnno();
    pBoard.arrows = ts.filter((t) => t.u).slice(0, 3).map((t) => ({ from: t.u.slice(0, 2), to: t.u.slice(2, 4), color: ARROW.bad, op: 0.8 }));
    ts.filter((t) => t.kind === 'piece').slice(0, 3).forEach((t) => { pBoard.annoSq[t.sq] = 'red'; });
    pBoard.render();
    let body;
    if (!ts.length) body = '<p class="why">Nothing is under attack right now: no hanging pieces and no checkmate threats. Look for your own best plan.</p>';
    else {
      body = ts.slice(0, 3).map((t) => t.kind === 'mate'
        ? '<p class="why">Your opponent threatens checkmate with <b>' + esc(t.san) + '</b>!</p>'
        : '<p class="why">Your ' + NAME[t.t] + ' on ' + t.sq + ' can be won' + (t.by ? ' by the ' + NAME[t.by] : '') + (t.v < VAL[t.t] ? ' (it is attacked more times than it is defended)' : '') + '.</p>').join('');
    }
    setCoach(null, ts.length ? 'Threats against you' : 'No threats', body, UI.eye);
  }
  function takeback() {
    if (!G || G.over || !cfg.takebacks) return;
    turnToken++;
    Engine.cancel('bot');
    cancelCoach();
    hideWarn();
    Voice.stop();
    G.thinking = false;
    G.pre = false;
    G.chatPly = -9;   // the move count just went down: let the bot chat again
    pBoard.premove = null;
    let undone = 0;
    while (G.moves.length && (undone === 0 || G.g.turn() !== G.you)) {
      const moverWasYou = G.fens[G.moves.length - 1].split(' ')[1] === G.you;
      G.g.undo(); G.moves.pop(); G.sans.pop(); G.fens.pop();
      delete G.live[G.moves.length]; delete G.cls[G.moves.length];
      if (moverWasYou) undone++;
    }
    G.lastMove = null; G.spot = null;
    if (undone) G.takebacks++;
    pBoard.arrows = []; pBoard.badge = null; pBoard.hints = [];
    setCoach(null, 'Move taken back', '<p class="why">Try again. Look for checks, captures and threats first.</p>', UI.undo);
    renderGame();
    if (G.takebacks >= 2) botSay([['takeback']]);
    saveCur();
    nextTurn();
  }
  // Adaptive difficulty, offered but never forced: after 2 wins in a row against a bot, the next one up;
  // after 3 losses in a row, one about 150 points lower. Drills from a set position don't count.
  function adapt(id, res) {
    const runs = store.get('pawnup.play.runs', {});
    const r = runs[id] || { w: 0, l: 0 };
    if (res === 'win') { r.w++; r.l = 0; } else if (res === 'loss') { r.l++; r.w = 0; } else { r.w = 0; r.l = 0; }   // a draw ends both runs
    runs[id] = r;
    store.set('pawnup.play.runs', runs);
    const i = BOTS.findIndex((x) => x.id === id);
    if (r.w >= 2 && i >= 0 && i < BOTS.length - 1) return { dir: 'up', bot: BOTS[i + 1], n: r.w };
    if (r.l >= 3 && i > 0) {
      const lower = BOTS.slice(0, i), want = BOTS[i].r - 150;
      return { dir: 'down', bot: lower.reduce((a, x) => (Math.abs(x.r - want) < Math.abs(a.r - want) ? x : a), lower[0]), n: r.l };
    }
    return null;
  }
  const NTH = ['', 'once', 'twice', 'three times', 'four times', 'five times'];
  const NUM = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
  function renderOver(sug, ua) {
    const b = BOT[G.bot];
    const box = $('overSuggest');
    box.hidden = !sug;
    if (sug) {
      const s = sug.bot;
      box.innerHTML = botAv(s) + '<span><b>' + (sug.dir === 'up' ? 'Ready for the next bot?' : 'Want an easier warm-up?') + '</b>' +
        (sug.dir === 'up' ? 'You’ve beaten ' + esc(b.name) + ' ' + (NTH[sug.n] || sug.n + ' times') + ' in a row. Try ' : (NUM[sug.n] || sug.n) + ' tough games in a row against ' + esc(b.name) + '. Try ') +
        esc(s.name) + ' (' + rText(s) + '), ' + esc(s.tag.toLowerCase()) + '.</span>';
    }
    $('newBotBtn').textContent = sug ? 'Play ' + sug.bot.name : 'New bot';
    $('newBotBtn').dataset.bot = sug ? sug.bot.id : '';
    $('newBotBtn').dataset.from = sug ? G.bot : '';
    $('overAcc').innerHTML = ua ? '<span class="ua-badge">Unassisted</span>' : '';
  }
  // Accuracy for the game-over card, from the live coach's ratings. Only when the coach rated (nearly) every move;
  // otherwise Game Review works it out, so the engine isn't kept busy here.
  const SHORT_GAME = 10;   // plies: a game shorter than this is too short for an accuracy figure or a verdict
  async function overAccuracy(ua) {
    const g0 = G, n = G.moves.length;
    const el = $('overAcc');
    const badge = ua ? '<span class="ua-badge">Unassisted</span>' : '';
    const note = (t) => { if (G === g0) el.innerHTML = badge + '<p class="over-note">' + t + '</p>'; };
    const missing = [];
    for (let i = 0; i < n; i++) if (!G.cls[i]) missing.push(i);
    if (n < SHORT_GAME) { note('Too short to judge. Play a few more moves next time.'); return; }
    if (n < 2 || missing.length > 4) { note('Open <b>Game Review</b> to see your accuracy and every move rated.'); return; }
    note('Working out your accuracy…');
    for (const i of missing) { await rateMove(i); if (G !== g0) return; }
    const cls = [];
    for (let i = 0; i < n; i++) { if (!G.cls[i]) { note('Open <b>Game Review</b> to see your accuracy and every move rated.'); return; } cls.push(G.cls[i]); }
    const wps = cls.map((c) => wpW(c.A.e)).concat([wpW(cls[n - 1].B.e)]);
    const accs = cls.map((c) => c.acc);
    const start = G.fens[0].split(' ')[1];
    const a = (s) => { const v = Coach.gameAccuracy(wps, accs, s, start); return v === null ? '–' : v.toFixed(1); };
    const name = (s) => (s === G.you ? 'You' : BOT[G.bot].name);
    el.innerHTML = badge + '<div class="acc">' + ['w', 'b'].map((s) => '<div><span class="who">' + esc(name(s)) + '</span><b class="badge-' + s + '">' + a(s) + '</b><span class="who">Accuracy</span></div>').join('') + '</div>';
  }
  // keep a finished (or abandoned) game for review, and count it toward the bot's win/loss run
  function saveRecord(g, o, res) {
    const ua = !g.assisted && unassisted();
    const rec = { id: g.id, date: g.date, bot: g.bot, you: g.you, moves: g.moves.slice(), winner: o.winner, reason: o.reason };
    if (g.fen0) rec.fen0 = g.fen0;
    if (g.drill) { rec.drill = g.drill.title || 'Drill'; if (g.drill.goal) rec.drillGoal = g.drill.goal; }
    if (ua) rec.ua = true;
    const games = store.get('pawnup.games', []).filter((r) => r.id !== rec.id);
    games.unshift(rec);
    store.set('pawnup.games', games.slice(0, 12));
    store.del('pawnup.play.cur');
    const sug = g.fen0 ? null : adapt(g.bot, res);
    return { ua, sug };
  }
  function endGame(o) {
    if (!G || G.over) return;
    G.over = o;
    turnToken++;
    Engine.cancel('bot');   // a resignation while the bot is thinking: stop its search
    G.thinking = false;
    hideWarn();
    pBoard.premove = null;
    const b = BOT[G.bot];
    const youWon = o.winner === G.you;
    const res = o.winner ? (youWon ? 'win' : 'loss') : 'draw';
    $('overTitle').textContent = o.winner ? (youWon ? 'You won!' : b.name + ' won') : 'Draw';
    $('overReason').textContent = 'by ' + o.reason + (G.drill ? ' · ' + (G.drill.title || 'drill') : '');
    $('overIco').className = 'over-res ' + res;
    $('overIco').innerHTML = res === 'win' ? UI.ok : res === 'loss' ? UI.bad : '<b>½</b>';
    $('overCard').hidden = false;
    $('resignConfirm').hidden = true;
    botSay([[o.reason === 'resignation' && !youWon ? 'resign' : res === 'win' ? 'loss' : res === 'loss' ? 'win' : 'draw']]);
    setCoach(null, $('overTitle').textContent, '<p class="why">Open <b>Game Review</b> to see every move rated, your accuracy and the key moments.</p>', UI.chart, coach()[res === 'win' ? 'win' : res === 'loss' ? 'loss' : 'draw']);
    if (!quietNow()) sound(youWon ? 'solved' : o.winner ? 'bad' : 'good');
    // keep the last few games for review
    const { ua, sug } = saveRecord(G, o, res);
    renderOver(sug, ua);
    renderGame();
    overAccuracy(ua);
  }
  $('bestBtn').addEventListener('click', () => showBest(false));
  $('threatBtn').addEventListener('click', showThreats);
  $('undoBtn').addEventListener('click', takeback);
  $('pCoachBody').addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    if (t.dataset.act === 'takeback') takeback();
    if (t.dataset.act === 'hint') showBest(false);
  });
  $('flipBtn').addEventListener('click', () => {
    pBoard.flip = !pBoard.flip;
    if (G && G.warn) pBoard.set(pBoard.g, pBoard.last);
    if (G) { renderGame(); if (cfg.evalbar) analysis(G.g.fen(), undefined, hAt()).then((a) => a && setEvalBar(a.e)); }
  });
  $('resignBtn').addEventListener('click', () => { if (G && !G.over) $('resignConfirm').hidden = false; });
  $('resignNo').addEventListener('click', () => { $('resignConfirm').hidden = true; });
  $('resignYes').addEventListener('click', () => { if (G && !G.over) endGame({ winner: other(G.you), reason: 'resignation' }); });
  $('reviewBtn').addEventListener('click', () => { const rec = store.get('pawnup.games', []).find((r) => G && r.id === G.id); if (rec) startReview(rec); });
  // a rematch keeps the same bot (and, for a drill, the same position and side)
  const rematchOpt = (g) => (g ? Object.assign({}, g.opt, { bot: g.bot, rematch: true }, g.fen0 ? { fen: g.fen0, you: g.you } : {}) : { rematch: true });
  $('rematchBtn').addEventListener('click', () => startGame(null, rematchOpt(G)));
  $('newBotBtn').addEventListener('click', () => {
    const id = $('newBotBtn').dataset.bot;
    if (id && BOT[id]) {
      // the offer was taken: start the run count again for the bot that made it
      const from = $('newBotBtn').dataset.from;
      if (from) { const runs = store.get('pawnup.play.runs', {}); runs[from] = { w: 0, l: 0 }; store.set('pawnup.play.runs', runs); }
      cfg.bot = id; saveCfg(); startGame(null, { bot: id }); return;
    }
    G = null; showPanel('setup'); renderSetup();
  });


  // ================= GAME REVIEW =================
  let reviewToken = 0;
  const KEY = ['brilliant', 'great', 'miss', 'mistake', 'blunder'];
  function reviewMeta(rec) {
    const g = new Chess(rec.fen0 || undefined);
    const fens = [g.fen()], sans = [];
    for (const u of rec.moves) { const m = g.move(mv(u)); if (!m) break; sans.push(m.san); fens.push(g.fen()); }
    return { fens, sans };
  }
  async function startReview(rec) {
    const token = ++reviewToken;
    turnToken++;
    Engine.cancel('bot');
    hideWarn(); hideChat();
    Voice.stop();
    abandonGame();   // reviewing is only offered between games, but never leave one dangling
    G = null;
    showPanel('review');
    Engine.boot();
    const { fens, sans } = reviewMeta(rec);
    // analyses saved by older versions (Stockfish 10, one line) are redone with the new engine
    // v3: full-depth searches plus the played moves' own scores (rec.pm); older saved analyses are redone
    const saved = rec.an && rec.anV === 3 && rec.an.length === fens.length && rec.pm ? rec.an : null;
    R = { rec, fens, sans, an: saved, pm: saved ? rec.pm : null, ply: 0, retry: null };
    // reviews saved before the analysis saw the game's moves: a game that ended by repetition (or the fifty-move rule)
    // was scored on Stockfish's raw eval. Only the last position can be the game's end: score it as the draw it was.
    if (R.an) {
      const last = fens.length - 1, t = Coach.terminalAt(fens, rec.moves, last);
      if (t && !R.an[last].terminal) { R.an = R.an.slice(); R.an[last] = { e: t, pv: [], lines: [], terminal: true }; }
    }
    if (R.an && !(R.pm && R.pm.length === rec.moves.length && pmNeeded(R.an, fens, rec.moves).every((need, i) => !need || (R.pm[i] && (R.pm[i].d || 0) >= 10)))) R.pm = null;
    pBoard.flip = rec.you === 'b';
    pBoard.arrows = []; pBoard.badge = null; pBoard.hints = []; pBoard.premove = null; pBoard.clearAnno();
    pBoard.set(new Chess(fens[0]), null);
    renderBars({ bot: BOT[rec.bot] || BOTS[0], you: rec.you, g: new Chess(fens[fens.length - 1]), fen0: rec.fen0 });
    ['rvCoach', 'rvNav', 'rvSummary', 'rvGraphCard', 'rvMovesCard'].forEach((id) => { $(id).hidden = true; });
    $('rvProgressCard').hidden = false;
    $('pEval').hidden = false;
    setEvalBar({ cp: 0 });
    if (!R.an || !R.pm) {
      const an = R.an ? R.an.slice() : [];
      for (let i = an.length; i < fens.length; i++) {
        $('rvProgressText').textContent = i === 0 ? 'Starting Stockfish 19…' : 'Analyzing move ' + i + ' of ' + (fens.length - 1) + '…';
        // (with the game's moves, so a repetition that ended the game is scored as the draw it was; one retry if the
        // engine crashed: it restarts on its own)
        const h = { fens, moves: rec.moves, i };
        let a = await analysis(fens[i], 'review', h);
        if (token !== reviewToken) return;
        if (!a) a = await analysis(fens[i], 'review', h);
        if (token !== reviewToken) return;
        if (!a) { $('rvProgressText').textContent = 'The engine couldn’t finish. Reload the page and try again.'; return; }
        an.push(slim(a));
        $('rvBar').style.width = Math.round(((i + 1) / fens.length) * 100) + '%';
      }
      // moves the engine's top lines didn't include get their own score at the same depth
      const pm = [], needs = pmNeeded(an, fens, rec.moves);
      for (let i = 0; i < rec.moves.length; i++) {
        const need = needs[i];
        if (need) $('rvProgressText').textContent = 'Checking move ' + (i + 1) + ' of ' + rec.moves.length + '…';
        const p = need ? await scoreMove(fens[i], rec.moves[i], an[i], 'review', { fens, moves: rec.moves, i }) : null;
        if (token !== reviewToken) return;
        if (need && !p) { $('rvProgressText').textContent = 'The engine couldn’t finish. Reload the page and try again.'; return; }
        pm.push(p ? { u: p.u, e: p.e, d: p.d } : null);
      }
      R.an = an; R.pm = pm;
      rec.an = an; rec.pm = pm; rec.anV = 3;
      const games = store.get('pawnup.games', []);
      const k = games.findIndex((r) => r.id === rec.id);
      if (k >= 0) { games[k].an = an; games[k].pm = pm; games[k].anV = 3; store.set('pawnup.games', games); }
    }
    computeReview();
    $('rvProgressCard').hidden = true;
    ['rvCoach', 'rvNav', 'rvSummary', 'rvGraphCard', 'rvMovesCard'].forEach((id) => { $(id).hidden = false; });
    renderSummary();
    goPly(0);
  }
  // which moves of a reviewed game need their own played-move search (same book rule as computeReview)
  function pmNeeded(an, fens, moves) {
    let inBook = true;
    return moves.map((u, i) => { inBook = inBook && !!bookEntry(fens[i + 1]); return needsPM(fens[i], u, an[i], an[i + 1], inBook); });
  }
  // opening / middlegame / endgame for each position
  function phaseOf(fen, ply, book) {
    const B = parseB(fen);
    const pieces = B.reduce((s, p) => s + (p && p.t !== 'p' && p.t !== 'k' ? VAL[p.t] : 0), 0);
    if (pieces <= 20) return 'end';
    if (book || ply < 16) return 'open';
    return 'mid';
  }
  function computeReview() {
    const { fens, an, rec } = R;
    R.cls = [];
    R.phase = [];
    let inBook = true, prev = null, ph = 'open';
    for (let i = 0; i < rec.moves.length; i++) {
      inBook = inBook && !!bookEntry(fens[i + 1]);
      const c = Coach.classify({ fen: fens[i], u: rec.moves[i], A: an[i], B: an[i + 1], P: R.pm ? R.pm[i] : null, prev, inBook });
      const m = new Chess(fens[i]).move(mv(rec.moves[i]));
      Object.assign(c, { san: m.san, to: m.to, captured: m.captured || null });
      R.cls.push(c);
      prev = c;
      // phases only move forward
      const p = phaseOf(fens[i], i, inBook);
      if (ph === 'open' && p !== 'open') ph = p;
      else if (ph === 'mid' && p === 'end') ph = 'end';
      R.phase.push(ph);
    }
    R.opening = openingName(fens);
    R.keys = R.cls.map((c, i) => (KEY.includes(c.cls) ? i + 1 : 0)).filter(Boolean);
  }
  function accOf(color, filter) {
    const wps = R.an.map((a) => wpW(a.e));
    const accs = R.cls.map((c, i) => (filter && !filter(i) ? null : c.acc));
    return Coach.gameAccuracy(wps, accs, color, R.fens[0].split(' ')[1]);
  }
  // a phase grade, shown with the classification icon it is closest to
  const gradeOf = (a) => (a === null ? null : a >= 90 ? 'best' : a >= 80 ? 'excellent' : a >= 70 ? 'good' : a >= 55 ? 'inaccuracy' : a >= 40 ? 'mistake' : 'blunder');
  function renderSummary() {
    const { rec } = R;
    const bot = BOT[rec.bot] || BOTS[0];
    const counts = { w: {}, b: {} };
    R.cls.forEach((c, i) => { const side = R.fens[i].split(' ')[1]; counts[side][c.cls] = (counts[side][c.cls] || 0) + 1; });
    const name = (s) => (s === rec.you ? 'You' : bot.name);
    const short = rec.moves.length < SHORT_GAME;
    const a = (s) => { const v = short ? null : accOf(s); return v === null ? '–' : v.toFixed(1); };
    const res = rec.winner ? (rec.winner === rec.you ? 'You won' : bot.name + ' won') + ' by ' + rec.reason : 'Draw by ' + rec.reason;
    const PH = [['open', 'Opening'], ['mid', 'Middlegame'], ['end', 'Endgame']];
    const phaseRow = PH.map(([k, label]) => {
      const cells = ['w', 'b'].map((s) => {
        const v = short ? null : accOf(s, (i) => R.phase[i] === k);
        const gr = gradeOf(v);
        return '<td class="num">' + (gr ? '<span title="' + v.toFixed(0) + '% accuracy">' + ci(gr) + '</span>' : '–') + '</td>';
      }).join('');
      return '<tr><td class="lab">' + label + '</td>' + cells + '</tr>';
    }).join('');
    $('rvSummary').innerHTML = '<div class="label">Game Review</div><div style="margin-top:4px">' + esc(res) + (R.opening ? ' · ' + esc(R.opening) : '') + '</div>' +
      '<div class="acc">' + ['w', 'b'].map((s) => '<div><span class="who">' + esc(name(s)) + '</span><b class="badge-' + s + '">' + a(s) + '</b><span class="who">Accuracy</span></div>').join('') + '</div>' +
      '<table class="counts"><tr><td></td><td class="num">' + esc(name('w')) + '</td><td class="num">' + esc(name('b')) + '</td></tr>' +
      CLS_ORDER.map((k) => { const w = counts.w[k] || 0, b = counts.b[k] || 0; return '<tr class="' + (w + b ? '' : 'zero') + '"><td class="lab">' + ci(k) + CLS[k].label + '</td><td class="num">' + w + '</td><td class="num">' + b + '</td></tr>'; }).join('') +
      '<tr class="sep"><td colspan="3"></td></tr>' + phaseRow + '</table>';
  }
  function renderGraph() {
    const n = R.fens.length - 1;
    const W = 600, H = 100;
    const x = (i) => (n ? (i / n) * W : 0);
    const y = (i) => (1 - wpW(R.an[i].e)) * H;
    let d = 'M0,' + H;
    for (let i = 0; i <= n; i++) d += ' L' + x(i).toFixed(1) + ',' + y(i).toFixed(1);
    d += ' L' + W + ',' + H + ' Z';
    let dots = '';
    R.cls.forEach((c, i) => {
      if (KEY.includes(c.cls)) dots += '<circle cx="' + x(i + 1).toFixed(1) + '" cy="' + y(i + 1).toFixed(1) + '" r="4.5" fill="var(--c-' + c.cls + ')" stroke="var(--panel)" stroke-width="1.5" vector-effect="non-scaling-stroke"/>';
    });
    const cx = x(R.ply).toFixed(1);
    $('rvGraph').innerHTML = '<rect width="' + W + '" height="' + H + '" fill="var(--ev-black)"/><path d="' + d + '" fill="var(--ev-white)"/>' +
      '<line x1="0" x2="' + W + '" y1="50" y2="50" stroke="var(--muted)" stroke-width="1" stroke-dasharray="4 4" vector-effect="non-scaling-stroke" opacity=".6"/>' +
      '<line x1="' + cx + '" x2="' + cx + '" y1="0" y2="' + H + '" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/>' + dots;
  }
  $('rvGraph').addEventListener('click', (e) => {
    if (!R || !R.an) return;
    const b = $('rvGraph').getBoundingClientRect();
    reviewToken++;
    goPly(Math.round(((e.clientX - b.left) / b.width) * (R.fens.length - 1)));
  });
  function goPly(p) {
    if (!R || !R.an) return;
    p = Math.max(0, Math.min(R.fens.length - 1, p));
    R.ply = p;
    R.retry = null;
    const g = new Chess(R.fens[p]);
    const u = R.rec.moves[p - 1];
    const c = p > 0 ? R.cls[p - 1] : null;
    pBoard.badge = c ? { sq: u.slice(2, 4), cls: c.cls } : null;
    pBoard.arrows = []; pBoard.hints = []; pBoard.clearAnno();
    if (c && !GOODISH.includes(c.cls)) {
      const best = R.an[p - 1].pv[0];
      if (best) pBoard.arrows = [{ from: best.slice(0, 2), to: best.slice(2, 4), color: ARROW.best }];
    }
    pBoard.set(g, u ? { from: u.slice(0, 2), to: u.slice(2, 4) } : null);
    setEvalBar(R.an[p].e);
    renderReviewCoach();
    renderMoveList($('rvMoves'), R.sans, R.fens, R.cls, p);
    $('rvOpening').textContent = R.opening || '';
    renderGraph();
    $('rvFirst').disabled = $('rvPrev').disabled = p === 0;
    $('rvNext').disabled = $('rvLast').disabled = p === R.fens.length - 1;
    $('rvKPrev').disabled = !R.keys.some((k) => k < p);
    $('rvKNext').disabled = !R.keys.some((k) => k > p);
  }
  function renderReviewCoach() {
    const p = R.ply;
    const you = R.rec.you;
    if (p === 0 && R.rec.moves.length < SHORT_GAME) {
      // a handful of moves says nothing about how you play: no verdict, no accuracy
      setRvCoach(null, 'Your game in review', '<p class="why">A game this short doesn’t show how you play, so there is no accuracy score. Step through with ▸ or the arrow keys to see how each move was rated.</p>', UI.chart, 'Too short to judge — play a few more moves next time.');
      return;
    }
    if (p === 0) {
      const mine = R.cls.filter((c, i) => R.fens[i].split(' ')[1] === you);
      const n = (k) => mine.filter((c) => c.cls === k).length;
      const good = n('best') + n('great') + n('brilliant') + n('excellent');
      const bad = n('blunder') + n('mistake') + n('miss');
      const acc = accOf(you);
      let msg = 'You played ' + good + ' strong move' + (good === 1 ? '' : 's') + ' (best, excellent or better)';
      msg += bad ? ' and made ' + bad + ' serious error' + (bad === 1 ? '' : 's') + ' (mistakes, misses and blunders).' : ' and no serious errors. Great job!';
      const line = acc === null ? '' : acc >= 90 ? 'An outstanding game!' : acc >= 80 ? 'A really good game.' : acc >= 65 ? 'A decent game, with some lessons in it.' : 'A tough game. Let’s learn from it.';
      // the biggest turning point: your move that lost the most
      let worst = -1;
      R.cls.forEach((c, i) => { if (R.fens[i].split(' ')[1] === you && ['blunder', 'mistake', 'miss'].includes(c.cls) && (worst < 0 || c.loss > R.cls[worst].loss)) worst = i; });
      setRvCoach(null, 'Your game in review', '<p class="why">' + msg + '</p><p class="why">Step through with ▸ or the arrow keys, or jump between key moments. When a move could be better, a green arrow shows the best move.</p>' +
        (worst >= 0 ? '<div class="fb-btns"><button class="btn sm" type="button" data-act="goto" data-ply="' + (worst + 1) + '">Show the turning point</button></div>' : ''), UI.chart, line);
      return;
    }
    const i = p - 1;
    const c = R.cls[i];
    const mover = R.fens[i].split(' ')[1];
    const isYou = mover === you;
    const x = Coach.explain({ fen: R.fens[i], u: R.rec.moves[i], A: R.an[i], B: R.an[i + 1], cls: c.cls, isYou, prev: R.cls[i - 1] || null, bookName: c.cls === 'book' ? openingName(R.fens.slice(0, p + 1)) : null });
    const eq = c.cls === 'book' ? earlyQueenMove(R.fens[i], R.rec.moves[i]) : null;
    if (eq) x.parts = earlyQueenParts(eq, isYou);
    let body = paras(x.parts);
    body += '<div class="muted-line">' + (isYou ? 'Your move' : esc((BOT[R.rec.bot] || BOTS[0]).name) + '’s move') + ' · Eval ' + x.evals + '</div>';
    const btns = [];
    if (!GOODISH.includes(c.cls) && R.an[i].pv.length) {
      if (isYou) btns.push('<button class="btn sm" type="button" data-act="retry">' + UI.undo + 'Retry</button>');
      btns.push('<button class="btn sm" type="button" data-act="line">' + UI.ok + 'Best line</button>');
      if (x.follow.length > 1) btns.push('<button class="btn sm" type="button" data-act="follow">' + UI.eye + 'Show follow-up</button>');
    }
    if (btns.length) body += '<div class="fb-btns">' + btns.join('') + '</div>';
    setRvCoach(c.cls, x.label + ' is ' + CLS[c.cls].phrase, body, null, eq && isYou ? EQ_LINE : voice(c.cls, isYou));
  }
  $('rvCoachBody').addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t || !R) return;
    const act = t.dataset.act;
    if (act === 'goto') { reviewToken++; goPly(+t.dataset.ply); }
    else if (act === 'retry') startRetry();
    else if (act === 'line') { const i = R.ply - 1; playLine(R.fens[i], R.an[i].pv.slice(0, 6), 'Best line', 'best'); }
    else if (act === 'follow') {
      const i = R.ply - 1;
      const x = Coach.explain({ fen: R.fens[i], u: R.rec.moves[i], A: R.an[i], B: R.an[i + 1], cls: R.cls[i].cls, isYou: R.fens[i].split(' ')[1] === R.rec.you });
      playLine(R.fens[i], x.follow.slice(0, 6), 'What happens after ' + R.sans[i], R.cls[i].cls);
    }
    else if (act === 'back') { reviewToken++; goPly(R.ply); }
    else if (act === 'answer') { const i = R.ply - 1; R.retry = null; const best = R.an[i].pv[0]; pBoard.arrows = [{ from: best.slice(0, 2), to: best.slice(2, 4), color: ARROW.best }]; pBoard.render(); }
  });
  function startRetry() {
    const i = R.ply - 1;
    const color = R.fens[i].split(' ')[1];
    R.retry = { i, color, tries: 0 };
    pBoard.badge = null; pBoard.arrows = [];
    pBoard.set(new Chess(R.fens[i]), i > 0 ? { from: R.rec.moves[i - 1].slice(0, 2), to: R.rec.moves[i - 1].slice(2, 4) } : null);
    setEvalBar(R.an[i].e);
    setRvCoach(null, 'Find a better move', '<p class="why">You played <b>' + esc(R.sans[i]) + '</b> here. Look for checks, captures and threats, then make your move on the board.</p><div class="fb-btns"><button class="btn sm" type="button" data-act="answer">Show me</button><button class="btn sm" type="button" data-act="back">Back to the game</button></div>', UI.bulb);
  }
  async function retryMove(from, to, promo) {
    const r = R && R.retry;
    if (!r || r.done) return;
    const fen = R.fens[r.i];
    const g = new Chess(fen);
    const m = g.move(promo ? { from, to, promotion: promo } : { from, to });
    if (!m) { pBoard.render(); return; }
    r.done = true;
    pBoard.set(g, { from: m.from, to: m.to });
    moveSound(m, g, false);
    const A = R.an[r.i];
    setRvCoach(null, 'Checking ' + m.san + '…', '', UI.chart);
    // the game up to here plus the tried move, so a repetition counts
    const hf = R.fens.slice(0, r.i + 1), hm = R.rec.moves.slice(0, r.i);
    const B = await analysis(g.fen(), 'review', { fens: hf.concat([g.fen()]), moves: hm.concat([uciOf(m)]), i: r.i + 1 });
    const P = B ? await scoreMove(fen, uciOf(m), A, 'review', { fens: hf, moves: hm, i: r.i }) : null;
    if (!R || R.retry !== r) return;
    if (!B) {
      r.done = false;
      setRvCoach(null, 'Engine unavailable', '<p class="why">The engine stopped before it could check ' + esc(m.san) + '. It restarts on its own: try the move again.</p><div class="fb-btns"><button class="btn sm" type="button" data-act="retry">Try again</button><button class="btn sm" type="button" data-act="back">Back to the game</button></div>');
      return;
    }
    const inBook = R.fens.slice(1, r.i + 1).every((f) => bookEntry(f)) && !!bookEntry(g.fen());
    const c = Coach.classify({ fen, u: uciOf(m), A, B, P, prev: R.cls[r.i - 1] || null, inBook });
    pBoard.badge = { sq: m.to, cls: c.cls }; pBoard.render();
    const ok = GOODISH.includes(c.cls);
    const x = Coach.explain({ fen, u: uciOf(m), A, B, cls: c.cls, isYou: true, prev: R.cls[r.i - 1] || null, bookName: inBook ? openingName(R.fens.slice(0, r.i + 1).concat([g.fen()])) : null });
    const eq = c.cls === 'book' ? earlyQueenMove(fen, uciOf(m)) : null;
    if (eq) x.parts = earlyQueenParts(eq, true);
    let body = paras(x.parts);
    body += '<div class="fb-btns">' + (ok ? '' : '<button class="btn sm" type="button" data-act="retry">Try again</button>') + '<button class="btn sm" type="button" data-act="back">Back to the game</button></div>';
    setRvCoach(c.cls, x.title, body, null, eq ? EQ_LINE : ok ? 'Well found!' : voice(c.cls, true));
    if (!quietNow()) sound(ok ? 'good' : 'bad');
  }
  // play a line of moves on the board, one at a time
  async function playLine(fen, pv, title, cls) {
    const token = ++reviewToken;
    const g = new Chess(fen);
    pBoard.badge = null; pBoard.arrows = [];
    pBoard.set(g, null);
    setRvCoach(cls || 'best', title, '<p class="why"><b>' + esc(numbered(fen, pv, 6)) + '</b></p><div class="fb-btns"><button class="btn sm" type="button" data-act="back">Back to the game</button></div>');
    for (const u of pv) {
      await sleep(800);
      if (token !== reviewToken || !R) return;
      const m = g.move(mv(u));
      if (!m) return;
      moveSound(m, g, false);
      pBoard.set(g, { from: m.from, to: m.to });
    }
  }
  const nextKey = (dir) => { const k = dir > 0 ? R.keys.find((x) => x > R.ply) : [...R.keys].reverse().find((x) => x < R.ply); if (k) { reviewToken++; goPly(k); } };
  $('rvMoves').addEventListener('click', (e) => { const t = e.target.closest('[data-ply]'); if (t) { reviewToken++; goPly(+t.dataset.ply); } });
  $('rvFirst').innerHTML = UI.first; $('rvPrev').innerHTML = UI.prev; $('rvNext').innerHTML = UI.next; $('rvLast').innerHTML = UI.last;
  $('rvKPrev').innerHTML = UI.prev + 'Key moment'; $('rvKNext').innerHTML = 'Key moment' + UI.next;
  $('rvFirst').addEventListener('click', () => { reviewToken++; goPly(0); });
  $('rvPrev').addEventListener('click', () => { reviewToken++; goPly(R.ply - 1); });
  $('rvNext').addEventListener('click', () => { reviewToken++; goPly(R.ply + 1); });
  $('rvLast').addEventListener('click', () => { reviewToken++; goPly(R.fens.length - 1); });
  $('rvKPrev').addEventListener('click', () => nextKey(-1));
  $('rvKNext').addEventListener('click', () => nextKey(1));
  $('rvNewBtn').addEventListener('click', () => { reviewToken++; Engine.cancel('review'); R = null; showPanel('setup'); renderSetup(); });
  $('rvRematchBtn').addEventListener('click', () => { reviewToken++; Engine.cancel('review'); const rec = R && R.rec;
    if (rec && !rec.fen0) { cfg.bot = rec.bot; saveCfg(); }
    startGame(null, rec ? Object.assign({ bot: rec.bot, rematch: true }, rec.fen0 ? { fen: rec.fen0, you: rec.you, title: rec.drill, goal: rec.drillGoal } : {}) : {});
  });

  let pendingResume = false;
  enter.play = () => {
    Engine.boot();
    if (mode === 'setup') renderSetup();
    else if (mode === 'game' && G) { renderGame(); if (pendingResume) { pendingResume = false; showChat('Welcome back! Let’s keep going.'); nextTurn(); } }
  };

  // resume an unfinished game after a reload
  (function resume() {
    const cur = store.get('pawnup.play.cur', null);
    if (!cur || !BOT[cur.bot]) return;
    let g;
    try { g = new Chess(cur.fen0 || undefined); } catch (e) { return; }
    const fens = [g.fen()], sans = [];
    for (const u of cur.moves) { const m = g.move(mv(u)); if (!m) return; sans.push(m.san); fens.push(g.fen()); }
    G = Object.assign(newGameRecord(cur.you, null, { fen: cur.fen0 || undefined, bot: cur.bot, title: cur.drill && cur.drill.title, goal: cur.drill && cur.drill.goal }),
      { id: cur.id, date: cur.date, g, fens, moves: cur.moves.slice(), sans, live: cur.v === 2 ? cur.live || {} : {}, hints: cur.hints || 0, assisted: cur.assisted !== false, warned: cur.warned || 0, takebacks: cur.takebacks || 0 });
    showPanel('game');
    pBoard.flip = G.you === 'b';
    $('overCard').hidden = true;
    renderBotCard();
    setCoach(null, 'Game resumed', '<p class="why">Your unfinished game is back where you left it.</p>');
    pendingResume = true;
  })();
  if (mode === 'setup') renderSetup();

  // ================= OPENINGS =================
  const O = { L: LESSONS[0], ply: 0, mode: 'learn', wrong: 0, token: 0, done: false };
  const oBoard = new Board($('oBoard'), {
    movable: () => (O.mode === 'practice' && !O.done && O.waiting ? O.L.side : null),
    typable: () => O.mode === 'practice',
    onMove: (from, to, promo, dragged) => practiceMove(from, to, promo, dragged)
  });
  oBoard.mountInput();
  const GROUP_LABEL = { w: 'Openings for White', e4: 'Black: answers to 1.e4', d4: 'Black: answers to 1.d4' };
  function renderLessonList() {
    $('oList').innerHTML = Object.keys(GROUP_LABEL).map((k) => '<div><div class="label">' + GROUP_LABEL[k] + '</div><div class="lesson-list">' +
      LESSONS.filter((l) => l.group === k).map((l) => '<button class="lesson-btn" type="button" data-lesson="' + l.id + '" aria-current="' + (l === O.L) + '"><span><b>' + esc(l.name) + '</b><small>' + esc(l.tag) + '</small></span><span class="side-dot ' + l.side + '" title="You play ' + SIDE[l.side] + '"></span></button>').join('') +
      '</div></div>').join('');
  }
  function lineSans(L) { return L.line.map((x) => x[0]); }
  function posAt(L, ply) {
    const g = new Chess();
    let last = null;
    for (const s of lineSans(L).slice(0, ply)) { const m = g.move(s); last = { from: m.from, to: m.to }; }
    return { g, last };
  }
  function renderLessonHead() {
    const L = O.L;
    $('oTitle').textContent = L.name;
    $('oSide').innerHTML = '<span class="side-dot ' + L.side + '"></span>You play ' + SIDE[L.side];
    $('oHead').innerHTML = '<div class="pills"><span class="pill">' + esc(GROUP_LABEL[L.group]) + '</span><span class="pill">' + esc(L.tag) + '</span></div><h2>' + esc(L.name) + '</h2><p>' + esc(L.blurb) + '</p>';
    $('oIdeas').innerHTML = '<div class="label">Key ideas</div><ul class="ideas">' + L.ideas.map((t) => '<li>' + esc(t) + '</li>').join('') + '</ul><div class="watch"><b>Watch out.</b> ' + esc(L.watch) + '</div>';
    $('oModeBtn').textContent = O.mode === 'practice' ? 'Back to learning' : 'Practice this line';
  }
  function setNote(kind, title, body, icon) {
    $('oNote').className = 'card feedback' + (kind ? ' ' + kind : '');
    $('oNoteIco').innerHTML = icon || UI.book;
    $('oNoteTitle').textContent = title;
    $('oNoteBody').innerHTML = body;
  }
  function moveLabel(ply) { const n = Math.floor(ply / 2) + 1; return ply % 2 === 0 ? n + '. ' : n + '… '; }
  function renderLine() {
    const L = O.L;
    $('oLine').innerHTML = L.line.map(([s], i) => '<button type="button" data-oply="' + (i + 1) + '" class="' + (O.ply === i + 1 ? 'cur' : O.mode === 'practice' && i >= O.ply ? 'future' : '') + '">' +
      (i % 2 === 0 ? '<span>' + (i / 2 + 1) + '.</span>' : '') + (O.mode === 'practice' && i >= O.ply ? '?' : esc(s)) + '</button>').join('');
  }
  function oGo(ply) {
    const L = O.L;
    O.ply = Math.max(0, Math.min(L.line.length, ply));
    const { g, last } = posAt(L, O.ply);
    oBoard.flip = L.side === 'b';
    oBoard.badge = null;
    oBoard.arrows = [];
    if (O.mode === 'learn' && O.ply < L.line.length) {
      const nxt = new Chess(g.fen()).move(L.line[O.ply][0]);
      if (nxt) oBoard.arrows = [{ from: nxt.from, to: nxt.to, color: ARROW.next, op: 0.55 }];
    }
    oBoard.set(g, last);
    $('oCount').textContent = O.ply === 0 ? 'Start' : 'Move ' + O.ply + ' of ' + L.line.length;
    if (O.mode === 'learn') {
      if (O.ply === 0) setNote('', 'How to use this lesson', '<p class="why">Press ▸ (or the right arrow key) to play through the line. The blue arrow shows the next move. Each move comes with the reason it’s played.</p>');
      else {
        const [s, why] = L.line[O.ply - 1];
        const mine = (O.ply - 1) % 2 === 0 ? L.side === 'w' : L.side === 'b';
        setNote(mine ? 'good' : '', moveLabel(O.ply - 1) + s + (mine ? ' (your move)' : ''), '<p class="why">' + esc(why) + '</p>' + (O.ply === L.line.length ? '<p class="why" style="margin-top:8px">That’s the whole line. Try <b>Practice this line</b> to play it from memory.</p>' : ''), mine ? UI.ok : UI.move);
      }
    }
    renderLine();
    ['oFirst', 'oPrev'].forEach((id) => { $(id).disabled = O.ply === 0 || O.mode === 'practice'; });
    ['oNext', 'oLast'].forEach((id) => { $(id).disabled = O.ply === L.line.length || O.mode === 'practice'; });
  }
  function openLesson(id, keepMode) {
    const L = LESSONS.find((l) => l.id === id) || LESSONS[0];
    O.L = L; O.token++;
    if (!keepMode) O.mode = 'learn';
    store.set('pawnup.lesson', L.id);
    renderLessonList();
    renderLessonHead();
    if (O.mode === 'practice') startPractice(); else oGo(0);
  }
  // practice: you play your side from memory, the other side answers automatically
  function startPractice() {
    O.mode = 'practice'; O.done = false; O.wrong = 0; O.waiting = false;
    renderLessonHead();
    oGo(0);
    setNote('', 'Play the ' + O.L.name + ' from memory', '<p class="why">You are ' + SIDE[O.L.side] + '. Make each move of the line on the board. Two wrong tries and the coach shows you the answer.</p>', UI.bulb);
    advancePractice();
  }
  async function advancePractice() {
    const L = O.L, token = O.token;
    while (O.ply < L.line.length) {
      const sideToMove = O.ply % 2 === 0 ? 'w' : 'b';
      if (sideToMove === L.side) { O.waiting = true; oBoard.render(); return; }
      await sleep(550);
      if (token !== O.token || O.mode !== 'practice') return;
      const { g } = posAt(L, O.ply);
      const m = new Chess(g.fen()).move(L.line[O.ply][0]);
      await oBoard.animate(m.from, m.to);
      if (token !== O.token) return;
      moveSound(m);
      oGo(O.ply + 1);
    }
    O.done = true; O.waiting = false;
    setNote('good', 'Line complete!', '<p class="why">You played the whole ' + esc(L.name) + ' line. Practice it again tomorrow to make it stick, or play on from here against a bot.</p><div class="fb-btns"><button class="btn sm" type="button" data-oact="again">Practice again</button><button class="btn sm" type="button" data-oact="play">Play on vs a bot</button></div>', UI.ok);
    sound('solved');
  }
  async function practiceMove(from, to, promo, dragged) {
    const L = O.L;
    if (!O.waiting) return;
    const { g } = posAt(L, O.ply);
    const exp = new Chess(g.fen()).move(L.line[O.ply][0]);
    const test = new Chess(g.fen());
    const m = test.move(promo ? { from, to, promotion: promo } : { from, to });
    if (!m) { oBoard.render(); return; }
    if (m.from === exp.from && m.to === exp.to) {
      O.waiting = false; O.wrong = 0;
      if (!dragged) await oBoard.animate(from, to);
      moveSound(m);
      oGo(O.ply + 1);
      setNote('good', 'Correct: ' + moveLabel(O.ply - 1) + m.san, '<p class="why">' + esc(L.line[O.ply - 1][1]) + '</p>', UI.ok);
      advancePractice();
      return;
    }
    O.wrong++;
    sound('bad');
    const known = bookEntry(test.fen());
    oBoard.render();
    let body = known ? '<p class="why"><b>' + esc(m.san) + '</b> is a real opening move too, but this lesson plays a different one.</p>' : '<p class="why"><b>' + esc(m.san) + '</b> isn’t the move in this line.</p>';
    if (O.wrong === 1) body += '<p class="why">Hint: move your ' + NAME[exp.piece] + '.</p>';
    else { body += '<p class="why">The move is <b>' + esc(exp.san) + '</b>, shown with the arrow.</p>'; oBoard.arrows = [{ from: exp.from, to: exp.to, color: ARROW.best }]; oBoard.render(); }
    setNote('bad', 'Not quite. Try again', body, UI.bad);
  }
  $('oNoteBody').addEventListener('click', (e) => {
    const t = e.target.closest('[data-oact]');
    if (!t) return;
    if (t.dataset.oact === 'again') startPractice();
    if (t.dataset.oact === 'play') playFromLesson();
  });
  function playFromLesson() {
    cfg.color = O.L.side; saveCfg();
    const sans = lineSans(O.L).slice(0, O.mode === 'practice' ? O.ply : (O.ply || O.L.line.length));
    showView('play');
    requestStart(sans, undefined, 'this opening game');
  }
  $('oList').addEventListener('click', (e) => {
    const t = e.target.closest('[data-lesson]');
    if (!t) return;
    openLesson(t.dataset.lesson);
    if (window.innerWidth < 880) $('view-openings').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth' });
  });
  $('oLine').addEventListener('click', (e) => { const t = e.target.closest('[data-oply]'); if (t && O.mode === 'learn') oGo(+t.dataset.oply); });
  $('oModeBtn').addEventListener('click', () => {
    if (O.mode === 'practice') { O.mode = 'learn'; O.token++; renderLessonHead(); oGo(0); } else { O.token++; startPractice(); }
  });
  $('oPlayBtn').addEventListener('click', playFromLesson);
  $('oFirst').innerHTML = UI.first; $('oPrev').innerHTML = UI.prev; $('oNext').innerHTML = UI.next; $('oLast').innerHTML = UI.last;
  $('oFirst').addEventListener('click', () => oGo(0));
  $('oPrev').addEventListener('click', () => oGo(O.ply - 1));
  $('oNext').addEventListener('click', () => { const p = O.ply; oGo(p + 1); if (O.ply > p) { const { g } = posAt(O.L, O.ply - 1); const m = new Chess(g.fen()).move(O.L.line[O.ply - 1][0]); if (m) moveSound(m); } });
  $('oLast').addEventListener('click', () => oGo(O.L.line.length));
  let opened = false;
  enter.openings = () => { if (!opened) { opened = true; openLesson(store.get('pawnup.lesson', LESSONS[0].id)); } };

  // ---------- keyboard ----------
  document.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input,textarea,select')) return;
    const v = document.body.dataset.view;
    if (v === 'play' && mode === 'review' && R && R.an) {
      if (e.key === 'ArrowRight') { e.preventDefault(); reviewToken++; goPly(R.ply + 1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); reviewToken++; goPly(R.ply - 1); }
      if (e.key === 'Home') { e.preventDefault(); reviewToken++; goPly(0); }
      if (e.key === 'End') { e.preventDefault(); reviewToken++; goPly(R.fens.length - 1); }
    }
    if (v === 'openings' && O.mode === 'learn') {
      if (e.key === 'ArrowRight') { e.preventDefault(); $('oNext').click(); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); oGo(O.ply - 1); }
    }
  });

  // PU.playFrom({ fen, botId | botRating, you: 'w'|'b', title, goal }): a bot game from a set position (Learn's drills).
  // Switches to the Play tab; the bot is the one named, else the one nearest botRating, else the one picked in Play.
  function playFrom(o) {
    o = o || {};
    let fen = null;
    if (o.fen) { const v = new Chess().validate_fen(o.fen); if (!v || !v.valid) throw new Error('playFrom: bad FEN'); fen = o.fen; }
    const bot = (o.botId && BOT[o.botId]) || (o.botRating ? botNear(+o.botRating) : BOT[cfg.bot]);
    const you = o.you === 'w' || o.you === 'b' ? o.you : fen ? fen.split(' ')[1] : cfg.color === 'b' ? 'b' : 'w';
    showView('play');
    requestStart(null, { fen, bot: bot.id, you, title: o.title || '', goal: o.goal || '' }, o.title ? 'the drill' : 'this game');
  }

  // shared with other modules (learn.js): the engine, the bot roster, view switching, bot games from a position
  Object.assign(window.PU, { Engine, BOTS, showView, playFrom });
  // for src/tools/play-smoke.js only
  window.PU.play = { _t: { get G() { return G; }, get R() { return R; }, get mode() { return mode; }, cfg, userMove, takeback, startGame, Brain, Voice, speechText, clipSpeech, adapt, earlyQueenMove, earlyQueenParts, requestStart, abandonGame, botTurn, fallbackPick } };

  // first view: the link's #section, else where you were last time. A brand-new profile (no saved view and no saved
  // puzzle, progress or lesson state) starts on Learn, where a beginner should begin.
  // (the puzzle module writes a default 'pawnup.v2' on its first load, so that one only counts once it holds real activity)
  const hasSaved = (k) => {
    try {
      const raw = localStorage.getItem(k);
      if (raw === null) return false;
      if (k !== 'pawnup.v2') return true;
      const s = JSON.parse(raw) || {};
      return !!(s.played || (s.solved && s.solved.length) || (s.missed && s.missed.length) || (s.history && s.history.length) || (s.rating && s.rating !== 400));
    } catch (e) { return false; }
  };
  const startView = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1)
    : store.get('pawnup.view', null) || (['pawnup.v2', 'pawnup.prog', 'pawnup.learn'].some(hasSaved) ? 'puzzles' : 'learn');
  showView(startView);
})();