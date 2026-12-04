// Play bots, Game Review and Openings. Uses Stockfish 10 (WebAssembly, packed into the page) in a Web Worker.
(function () {
  'use strict';
  if (typeof Chess === 'undefined') return;
  const $ = (id) => document.getElementById(id);
  const FILES = 'abcdefgh';
  const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  const SIDE = { w: 'White', b: 'Black' };
  const other = (c) => (c === 'w' ? 'b' : 'w');
  const sfx = window.PawnUp_sfx || {};
  const sound = (k) => { try { if (sfx[k]) sfx[k](); } catch (e) {} };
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
  const Engine = (() => {
    let worker = null, booting = null, cur = null, kind = '';
    const queue = [];
    const listeners = [];
    const setStatus = (s) => listeners.forEach((f) => f(s, kind));
    function blobWorker(src) { return new Worker(URL.createObjectURL(new Blob([src], { type: 'application/javascript' }))); }
    function makeWasm() {
      const js = $('sfJs'), bin = $('sfWasm');
      if (!js || !bin || typeof WebAssembly !== 'object') throw new Error('no wasm');
      return blobWorker('self.SFWASM=Uint8Array.from(atob("' + bin.textContent.trim() + '"),function(c){return c.charCodeAt(0)});\n' + js.textContent);
    }
    function makeAsm() { return blobWorker("importScripts('https://cdnjs.cloudflare.com/ajax/libs/stockfish.js/10.0.2/stockfish.js');"); }
    function attempt(make, ms) {
      return new Promise((res, rej) => {
        let w;
        try { w = make(); } catch (e) { rej(e); return; }
        const t = setTimeout(() => { w.terminate(); rej(new Error('timeout')); }, ms);
        w.onerror = (e) => { clearTimeout(t); w.terminate(); rej(e); };
        w.onmessage = (e) => { if (e.data === 'uciok') { clearTimeout(t); res(w); } };
        w.postMessage('uci');
      });
    }
    function boot() {
      if (!booting) {
        setStatus('loading');
        booting = attempt(makeWasm, 9000).then((w) => { kind = 'fast'; return w; })
          .catch(() => attempt(makeAsm, 25000).then((w) => { kind = 'slow'; return w; }))
          .then((w) => {
            worker = w; w.onerror = null; w.onmessage = (e) => onLine(String(e.data));
            w.postMessage('setoption name Hash value 32');
            setStatus('ready');
            return w;
          })
          .catch((e) => { setStatus('failed'); throw e; });
      }
      return booting;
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
        const j = cur; cur = null;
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
      if (cur || !queue.length) return;
      cur = queue.shift();
      const o = cur.opt;
      worker.postMessage('setoption name MultiPV value ' + (o.multipv || 1));
      worker.postMessage('position fen ' + cur.fen);
      worker.postMessage('go depth ' + (o.depth || 12) + (o.movetime ? ' movetime ' + o.movetime : ''));
    }
    return {
      analyse(fen, opt) { return new Promise((resolve) => { queue.push({ fen, opt: opt || {}, resolve, lines: [] }); pump(); }); },
      cancel(tag) {
        for (let i = queue.length - 1; i >= 0; i--) if (queue[i].opt.tag === tag) queue.splice(i, 1)[0].resolve(null);
        if (cur && cur.opt.tag === tag && !cur.cancelled) { cur.cancelled = true; worker.postMessage('stop'); }
      },
      boot() { return boot().catch(() => null); },
      onStatus(f) { listeners.push(f); },
      get kind() { return kind; }
    };
  })();

  // ---------- evaluations ----------
  const K = 0.00368208;
  const evOf = (l) => (l.mate !== undefined ? { mate: l.mate } : { cp: l.cp });
  // chance of winning for White, 0..1 (Lichess's published formula)
  function wpW(ev) {
    if (!ev) return 0.5;
    if (ev.mate !== undefined) return ev.mate > 0 ? 1 : ev.mate < 0 ? 0 : (ev.winner === 'w' ? 1 : 0);
    return 1 / (1 + Math.exp(-K * ev.cp));
  }
  const wpFor = (ev, c) => (c === 'w' ? wpW(ev) : 1 - wpW(ev));
  const mateFor = (ev, c) => (ev && ev.mate !== undefined && ev.mate !== 0 && (ev.mate > 0) === (c === 'w') ? Math.abs(ev.mate) : 0);
  function evText(ev) {
    if (!ev) return '';
    if (ev.mate !== undefined) {
      if (ev.mate === 0) return ev.winner === 'w' ? '1-0' : '0-1';
      return (ev.mate > 0 ? '+' : '−') + 'M' + Math.abs(ev.mate);
    }
    const v = ev.cp / 100;
    return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
  }
  const cpScore = (ev) => (ev.mate !== undefined ? (ev.mate > 0 ? 10000 - ev.mate * 10 : -10000 - ev.mate * 10) : ev.cp);
  function terminalEval(g) {
    if (g.in_checkmate()) return { mate: 0, winner: other(g.turn()) };
    if (g.in_stalemate() || g.insufficient_material()) return { cp: 0 };
    return null;
  }

  // One shared analysis per position: used by the coach, the eval bar and Game Review.
  const DEPTH = 13;
  const cache = new Map();
  function analysis(fen, tag) {
    if (cache.has(fen)) return cache.get(fen);
    const t = terminalEval(new Chess(fen));
    const p = t ? Promise.resolve({ e: t, pv: [], alt: null })
      : Engine.analyse(fen, { depth: DEPTH, multipv: 2, movetime: 2500, tag: tag || 'coach' }).then((r) => {
        if (!r || !r.lines.length) { cache.delete(fen); return null; }
        const [a, b] = r.lines;
        return { e: evOf(a), pv: a.pv.slice(0, 12), alt: b ? { e: evOf(b), u: b.pv[0] } : null };
      });
    cache.set(fen, p);
    if (cache.size > 400) cache.delete(cache.keys().next().value);
    return p;
  }

  // ---------- board geometry and attacks ----------
  function parseB(fen) {
    const B = new Array(64).fill(null);
    const rows = fen.split(' ')[0].split('/');
    for (let r = 0; r < 8; r++) {
      let f = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') f += +ch;
        else { B[(7 - r) * 8 + f] = { t: ch.toLowerCase(), c: ch === ch.toUpperCase() ? 'w' : 'b' }; f++; }
      }
    }
    return B;
  }
  const KN = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
  const RAYS = [[1, 0, 'rq'], [-1, 0, 'rq'], [0, 1, 'rq'], [0, -1, 'rq'], [1, 1, 'bq'], [1, -1, 'bq'], [-1, 1, 'bq'], [-1, -1, 'bq']];
  // pieces of `color` that attack square s
  function attackers(B, s, color) {
    const out = [], f = s % 8, r = s >> 3;
    const at = (ff, rr) => (ff >= 0 && ff < 8 && rr >= 0 && rr < 8 ? rr * 8 + ff : -1);
    const pr = color === 'w' ? r - 1 : r + 1;
    for (const df of [-1, 1]) { const i = at(f + df, pr); if (i >= 0 && B[i] && B[i].c === color && B[i].t === 'p') out.push({ s: i, t: 'p' }); }
    for (const [a, b] of KN) { const i = at(f + a, r + b); if (i >= 0 && B[i] && B[i].c === color && B[i].t === 'n') out.push({ s: i, t: 'n' }); }
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { if (!a && !b) continue; const i = at(f + a, r + b); if (i >= 0 && B[i] && B[i].c === color && B[i].t === 'k') out.push({ s: i, t: 'k' }); }
    for (const [a, b, types] of RAYS) {
      let ff = f + a, rr = r + b;
      while (ff >= 0 && ff < 8 && rr >= 0 && rr < 8) {
        const p = B[rr * 8 + ff];
        if (p) { if (p.c === color && types.includes(p.t)) out.push({ s: rr * 8 + ff, t: p.t }); break; }
        ff += a; rr += b;
      }
    }
    return out;
  }
  // how much the opponent wins by taking the piece on s (0 if it is safe)
  function exposure(B, s) {
    const p = B[s];
    if (!p || p.t === 'k') return 0;
    let att = attackers(B, s, other(p.c));
    const def = attackers(B, s, p.c);
    if (def.length) att = att.filter((a) => a.t !== 'k');
    if (!att.length) return 0;
    if (!def.length) return VAL[p.t];
    return Math.max(0, VAL[p.t] - Math.min(...att.map((a) => VAL[a.t])));
  }
  function threatened(fen, color) {
    const B = parseB(fen), out = [];
    for (let s = 0; s < 64; s++) { const p = B[s]; if (p && p.c === color && p.t !== 'p' && exposure(B, s) >= 2) out.push({ t: p.t, sq: sqName(s) }); }
    return out.sort((a, b) => VAL[b.t] - VAL[a.t]);
  }

  // ---------- explaining moves ----------
  const NUM = ['', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
  function listPieces(ts) {
    const n = {};
    ts.forEach((t) => { n[t] = (n[t] || 0) + 1; });
    const parts = Object.keys(n).sort((a, b) => VAL[b] - VAL[a]).map((t) => (n[t] === 1 ? 'a ' + NAME[t] : NUM[n[t]] + ' ' + NAME[t] + 's'));
    return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0] || '';
  }
  function joinTargets(ts) {
    const names = [...new Set(ts)].sort((a, b) => (b === 'k') - (a === 'k') || VAL[b] - VAL[a]).map((t) => NAME[t]);
    return 'the ' + (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]);
  }
  // play a line and count what each side captures
  function swing(fen, pv, max) {
    const g = new Chess(fen);
    const me = g.turn(), got = { w: [], b: [] }, sans = [];
    let promo = 0, mate = null, firstCap = null;
    const line = pv || [];
    const lim = max || 8;
    let started = false;
    for (let i = 0; i < line.length; i++) {
      // count only the first run of captures: it starts within a few moves and ends at the first quiet move
      if (i >= lim || (!started && i >= 3)) break;
      const m = g.move(mv(line[i]));
      if (!m) break;
      sans.push(m.san);
      // follow one exchange: after the first capture, only recaptures on that same square count
      if (started && (m.to !== started || (!m.captured && !m.promotion))) break;
      if ((m.captured || m.promotion) && !started) started = m.to;
      if (m.captured) { got[m.color].push(m.captured); if (!firstCap && m.color === me) firstCap = { san: m.san, t: m.captured, sq: m.to }; }
      if (m.promotion) promo += (m.color === me ? 1 : -1) * (VAL[m.promotion] - 1);
      if (g.in_checkmate()) { mate = m.color; break; }
    }
    const mine = got[me].slice(), theirs = got[other(me)].slice();
    for (let i = mine.length - 1; i >= 0; i--) { const j = theirs.indexOf(mine[i]); if (j >= 0) { theirs.splice(j, 1); mine.splice(i, 1); } }
    const net = mine.reduce((s, t) => s + VAL[t], 0) - theirs.reduce((s, t) => s + VAL[t], 0) + promo;
    return { net, mine, theirs, sans, mate, promo, firstCap, me };
  }
  function matText(s) {
    if (s.mine.length === 1 && s.mine[0] === 'r' && s.theirs.length === 1 && (s.theirs[0] === 'n' || s.theirs[0] === 'b')) return 'the exchange (a rook for a ' + NAME[s.theirs[0]] + ')';
    let t = s.mine.length ? listPieces(s.mine) : '';
    if (s.promo > 0) t += (t ? ' and ' : '') + 'a new queen';
    if (s.theirs.length && t) t += ' for ' + listPieces(s.theirs);
    return t || 'material';
  }
  function facts(fen, u) {
    const g = new Chess(fen);
    const B0 = parseB(fen);
    const m = g.move(mv(u));
    if (!m) return null;
    const fen1 = g.fen(), B1 = parseB(fen1);
    const me = m.color, foe = other(me), to = sqIdx(m.to), from = sqIdx(m.from);
    const f = {
      san: m.san, color: me, piece: m.piece, from: m.from, to: m.to, captured: m.captured || null,
      check: m.san.includes('+'), mate: m.san.includes('#'), promo: m.promotion || null, castle: m.san.startsWith('O-O'), fen1
    };
    f.freeCapture = !!m.captured && !m.flags.includes('e') && attackers(B0, to, foe).length === 0;
    f.wasExposed = m.piece !== 'k' && m.piece !== 'p' && exposure(B0, from) >= 2;
    f.nowSafe = exposure(B1, to) < 1;
    const homeRank = me === 'w' ? '1' : '8';
    const moveNo = +fen.split(' ')[5];
    f.develops = (m.piece === 'n' || m.piece === 'b') && m.from[1] === homeRank && moveNo <= 14;
    f.center = m.piece === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(m.to) && moveNo <= 12;
    const targets = [];
    const mover = VAL[m.promotion || m.piece];
    for (let s = 0; s < 64; s++) {
      const p = B1[s];
      if (!p || p.c !== foe || !attackers(B1, s, me).some((a) => a.s === to)) continue;
      if (p.t === 'k' || VAL[p.t] > mover || (VAL[p.t] >= 3 && attackers(B1, s, foe).length === 0)) targets.push({ t: p.t, sq: sqName(s) });
    }
    f.fork = targets.length >= 2 ? targets.map((x) => x.t) : null;
    f.attacks = targets.length === 1 && targets[0].t !== 'k' && f.nowSafe ? targets[0] : null;
    f.outpost = m.piece === 'n' && 'cdef'.includes(m.to[0]) && (me === 'w' ? '456' : '543').includes(m.to[1]) && f.nowSafe && attackers(B1, to, me).some((a) => a.t === 'p');
    if (m.piece === 'r' && !f.castle) {
      let own = 0;
      for (let r = 0; r < 8; r++) { const p = B1[r * 8 + FILES.indexOf(m.to[0])]; if (p && p.t === 'p' && p.c === me) own++; }
      f.openFile = own === 0 && m.from[0] !== m.to[0];
    }
    f.protects = null;
    for (let s = 0; s < 64; s++) {
      const p = B0[s];
      if (!p || p.c !== me || s === from || p.t === 'k' || p.t === 'p') continue;
      if (exposure(B0, s) >= 2 && B1[s] && B1[s].c === me && exposure(B1, s) < 1) { f.protects = { t: p.t, sq: sqName(s) }; break; }
    }
    return f;
  }
  // what a good move does, as short phrases ("develops your knight", "wins a rook")
  function goodPoints(fen, u, line, mIn, who) {
    const f = facts(fen, u);
    if (!f) return [];
    const out = [];
    if (f.mate) return ['is checkmate'];
    if (mIn) out.push('starts a forced checkmate in ' + mIn);
    const sw = swing(fen, line && line[0] === u ? line : [u]);
    if (!mIn && sw.net >= 1) out.push('wins ' + matText(sw));
    if (f.fork) out.push('attacks ' + joinTargets(f.fork) + ' at the same time (a fork)');
    else if (f.freeCapture && !(sw.net >= 1)) out.push('takes the free ' + NAME[f.captured]);
    if (f.wasExposed && f.nowSafe) out.push('moves ' + who.your + ' ' + NAME[f.piece] + ' out of danger');
    if (f.protects) out.push('protects ' + who.your + ' ' + NAME[f.protects.t] + ' on ' + f.protects.sq);
    if (f.castle) out.push('gets ' + who.your + ' king safe and brings a rook toward the center');
    if (f.promo) out.push('makes a new ' + NAME[f.promo]);
    if (f.attacks && !f.fork) out.push('attacks the ' + NAME[f.attacks.t] + ' on ' + f.attacks.sq);
    if (f.develops) out.push('develops ' + who.your + ' ' + NAME[f.piece]);
    if (f.center) out.push('claims the center');
    if (f.outpost) out.push('puts ' + who.your + ' knight on a strong central square, protected by a pawn');
    if (f.openFile) out.push('puts ' + who.your + ' rook on an open file');
    if (f.check && out.length < 2) out.push(out.length ? 'comes with check' : 'gives check, so ' + who.opp + ' has to deal with that first');
    return out.slice(0, 2);
  }
  // a plain-words verdict on the position after the best play
  function standing(ev, color, isYou) {
    if (!ev) return '';
    const wp = wpFor(ev, color);
    const s = isYou === false ? SIDE[color] + ' ' : '';
    if (mateFor(ev, color)) return s ? s + 'has a forced checkmate.' : 'You have a forced checkmate.';
    if (wp >= 0.9) return s ? s + 'is winning.' : 'You are winning.';
    if (wp >= 0.65) return s ? 'It keeps ' + SIDE[color] + '’s advantage.' : 'It keeps your advantage.';
    if (wp >= 0.35) return 'The game stays balanced.';
    if (wp >= 0.1) return s ? 'It is ' + SIDE[color] + '’s best defense.' : 'It is your best defense in a difficult position.';
    return s ? 'It is ' + SIDE[color] + '’s most stubborn try.' : 'It is the most stubborn try in a lost position.';
  }
  const joinPts = (pts) => (pts.length > 1 ? pts[0] + ' and ' + pts[1] : pts[0]);
  function numbered(fen, pv, n) {
    const g = new Chess(fen);
    let no = +fen.split(' ')[5];
    const out = [];
    for (const u of pv.slice(0, n)) {
      const turn = g.turn();
      const m = g.move(mv(u));
      if (!m) break;
      if (turn === 'w') out.push(no + '. ' + m.san);
      else { out.push(out.length ? m.san : no + '… ' + m.san); no++; }
    }
    return out.join(' ');
  }
  const whoFor = (color, isYou) => (isYou
    ? { your: 'your', Your: 'Your', opp: 'your opponent', Opp: 'Your opponent' }
    : { your: SIDE[color] + '’s', Your: SIDE[color] + '’s', opp: SIDE[other(color)], Opp: SIDE[other(color)] });

  // The coach's words for one move. A = analysis before the move, B = after it.
  function explain(fen, u, A, B, cls, isYou, bookName) {
    const g = new Chess(fen);
    const mover = g.turn();
    const no = +fen.split(' ')[5];
    const m = g.move(mv(u));
    const fenAfter = g.fen();
    const who = whoFor(mover, isYou);
    const label = (mover === 'w' ? no + '. ' : no + '… ') + m.san;
    const title = m.san + ' is ' + CLS[cls].phrase;
    const parts = [];
    const best = A && A.pv && A.pv[0];
    const bestSan = best ? numbered(fen, [best], 1).replace(/^\d+(\.|…) /, '') : '';
    const bestWhy = () => {
      if (!best) return '';
      const pts = goodPoints(fen, best, A.pv, mateFor(A.e, mover), who);
      return 'The best move was <b>' + esc(bestSan) + '</b>' + (pts.length ? ', which ' + joinPts(pts) : '') + '.';
    };
    if (cls === 'book') {
      parts.push('A standard opening move' + (bookName ? ' in the <b>' + esc(bookName) + '</b>' : '') + '. It has been played in thousands of games.');
    } else if (GOODISH.includes(cls)) {
      const mAfter = B ? mateFor(B.e, mover) : 0;
      const pts = goodPoints(fen, u, B && B.pv ? [u].concat(B.pv) : [u], mAfter ? mAfter + 1 : 0, who);
      if (cls === 'brilliant') parts.push('A brilliant sacrifice! ' + who.Your + ' ' + NAME[m.piece] + ' can be taken, but the engine says it pays off.' + (pts.length ? ' It ' + joinPts(pts) + '.' : ''));
      else if (cls === 'great') parts.push('The only good move here. Most other moves would let the advantage slip.' + (pts.length ? ' It ' + joinPts(pts) + '.' : ''));
      else if (cls === 'best') parts.push(pts.length ? 'It ' + joinPts(pts) + '.' : 'The strongest move here. ' + standing(B ? B.e : null, mover, isYou));
      else {
        parts.push(cls === 'excellent' ? 'Nearly as strong as the engine’s choice.' : 'A solid move, but there was something better.');
        if (best && best !== u) parts.push(bestWhy());
      }
    } else {
      // why it is bad
      let why = null;
      const mIn = B ? mateFor(B.e, other(mover)) : 0;
      if (mIn) {
        why = 'It allows checkmate in ' + mIn + ': <b>' + esc(numbered(fenAfter, B.pv, mIn * 2 - 1)) + '</b>.';
      } else if (B && B.pv && B.pv.length) {
        const sw = swing(fenAfter, B.pv);
        if (sw.net >= 1) {
          why = who.Opp + ' can play <b>' + esc(sw.sans[0]) + '</b> and win ' + matText(sw) + '.';
          const B1 = parseB(fenAfter);
          if (sw.firstCap && sw.firstCap.sq === m.to && exposure(B1, sqIdx(m.to)) >= 2) why = who.Your + ' ' + NAME[m.promotion || m.piece] + ' on ' + m.to + ' isn’t protected. ' + why;
          else if (sw.firstCap && VAL[sw.firstCap.t] >= 3 && exposure(B1, sqIdx(sw.firstCap.sq)) >= 2) why = who.Your + ' ' + NAME[sw.firstCap.t] + ' on ' + sw.firstCap.sq + ' is left hanging. ' + why;
        }
      }
      const missedMate = A ? mateFor(A.e, mover) : 0;
      if (cls === 'miss') {
        parts.push(missedMate ? 'There was a checkmate in ' + missedMate + ' here!' : who.Opp + ' had just made a mistake, and this move lets it slide.');
      }
      if (why) parts.push(why); else if (cls !== 'miss') parts.push('It gives ' + who.opp + ' the better position.');
      if (best && best !== u) parts.push(bestWhy());
    }
    let line = '';
    if (best && best !== u && !GOODISH.includes(cls) && A.pv.length > 1) line = 'Best line: <b>' + esc(numbered(fen, A.pv, 5)) + '</b>';
    return { title, label, san: m.san, parts, line, evals: A && B ? evText(A.e) + ' → ' + evText(B.e) : '' };
  }

  // ---------- classifying a move (Brilliant ... Blunder) ----------
  function isSacrifice(fen, u) {
    const g = new Chess(fen), B0 = parseB(fen);
    const m = g.move(mv(u));
    if (!m || m.piece === 'p' || m.piece === 'k') return false;
    const B1 = parseB(g.fen()), me = m.color;
    const capV = m.captured ? VAL[m.captured] : 0;
    if (exposure(B1, sqIdx(m.to)) - capV >= 2) return true;
    // or it leaves another piece en prise on purpose
    for (let s = 0; s < 64; s++) {
      const p = B1[s];
      if (!p || p.c !== me || p.t === 'p' || p.t === 'k' || s === sqIdx(m.to)) continue;
      if (exposure(B1, s) - capV >= 2 && exposure(B0, s) < 2) return true;
    }
    return false;
  }
  function classify(fen, u, A, B, prev, inBook) {
    const mover = fen.split(' ')[1];
    const wpB = wpFor(A.e, mover), wpA = wpFor(B.e, mover);
    const best = A.pv[0];
    const isBest = u === best || (A.alt && A.alt.u === u && Math.abs(wpFor(A.alt.e, mover) - wpB) < 0.01);
    let loss = isBest ? 0 : Math.max(0, wpB - wpA);
    let cls;
    if (inBook) { cls = 'book'; loss = 0; }
    else if (isBest) cls = 'best';
    else if (loss <= 0.02) cls = 'excellent';
    else if (loss <= 0.05) cls = 'good';
    else if (loss <= 0.10) cls = 'inaccuracy';
    else if (loss <= 0.20) cls = 'mistake';
    else cls = 'blunder';
    if (!inBook) {
      // a totally won (or lost) game stays that way: don't shout about small slips
      if (['inaccuracy', 'mistake', 'blunder'].includes(cls) && wpB > 0.97 && wpA > 0.9) cls = 'good';
      const missedMate = mateFor(A.e, mover);
      if (missedMate && missedMate <= 3 && !mateFor(B.e, mover) && !isBest) cls = 'miss';
      else if (['mistake', 'blunder'].includes(cls) && prev && ['mistake', 'blunder', 'miss'].includes(prev.cls) && prev.loss >= 0.1 && wpA >= 0.3) cls = 'miss';
      if (cls === 'best' || cls === 'excellent') {
        const g = new Chess(fen);
        const legal = g.moves().length;
        const m = g.move(mv(u));
        const recapture = prev && prev.to === (m && m.to) && prev.captured;
        if (legal > 1 && wpA >= 0.45 && wpB < 0.97 && isSacrifice(fen, u)) cls = 'brilliant';
        else if (cls === 'best' && legal > 1 && A.alt && !recapture && wpA >= 0.3 && wpB - wpFor(A.alt.e, mover) >= 0.2) cls = 'great';
      }
    }
    const acc = cls === 'book' ? 100 : Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * loss * 100) - 3.1669));
    return { cls, loss, wpB, wpA, acc };
  }
  function harmonicAcc(list) {
    if (!list.length) return null;
    const mean = list.reduce((s, x) => s + x, 0) / list.length;
    const harm = list.length / list.reduce((s, x) => s + 1 / Math.max(x, 1), 0);
    return (mean + harm) / 2;
  }

  // ---------- reusable board ----------
  const ANNO = {
    red: { sq: 'rgb(235, 97, 80)', ar: 'rgb(255, 170, 0)' },
    green: { sq: 'rgb(172, 206, 89)', ar: 'rgb(159, 207, 63)' },
    blue: { sq: 'rgb(82, 176, 220)', ar: 'rgb(72, 193, 249)' },
    orange: { sq: 'rgb(255, 170, 0)', ar: 'rgb(235, 97, 80)' }
  };
  const annoColor = (e) => (e.shiftKey ? 'green' : e.altKey ? 'blue' : (e.ctrlKey || e.metaKey) ? 'orange' : 'red');
  function arrowSVG(p1, p2, color, opacity) {
    const [x1, y1] = p1, [x2, y2] = p2;
    const dx = x2 - x1, dy = y2 - y1;
    const knight = (Math.abs(dx) === 1 && Math.abs(dy) === 2) || (Math.abs(dx) === 2 && Math.abs(dy) === 1);
    const pts = knight ? (Math.abs(dy) > Math.abs(dx) ? [[x1, y1], [x1, y2], [x2, y2]] : [[x1, y1], [x2, y1], [x2, y2]]) : [[x1, y1], [x2, y2]];
    const [px, py] = pts[pts.length - 2];
    const len = Math.hypot(x2 - px, y2 - py), ux = (x2 - px) / len, uy = (y2 - py) / len;
    const head = 0.42, half = 0.22, w = 0.17;
    const bx = x2 - ux * head, by = y2 - uy * head;
    const sx = pts[1][0] - pts[0][0], sy = pts[1][1] - pts[0][1], sl = Math.hypot(sx, sy);
    pts[0] = [x1 + (sx / sl) * 0.28, y1 + (sy / sl) * 0.28];
    pts[pts.length - 1] = [bx + ux * 0.01, by + uy * 0.01];
    return '<g opacity="' + opacity + '"><polyline points="' + pts.map((p) => p.join(',')).join(' ') + '" fill="none" stroke="' + color + '" stroke-width="' + w + '" stroke-linejoin="miter"/>' +
      '<polygon fill="' + color + '" points="' + [[x2, y2], [bx - uy * half, by + ux * half], [bx + uy * half, by - ux * half]].map((p) => p.join(',')).join(' ') + '"/></g>';
  }
  function kingSq(g, color) {
    const B = parseB(g.fen());
    for (let s = 0; s < 64; s++) if (B[s] && B[s].t === 'k' && B[s].c === color) return sqName(s);
    return null;
  }
  class Board {
    constructor(el, o) {
      this.el = el; this.o = o; this.flip = false; this.g = null; this.last = null;
      this.sel = null; this.targets = []; this.arrows = []; this.badge = null; this.promo = null;
      this.annoSq = {}; this.annoAr = {}; this.rdrag = null; this.drag = null;
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      el.addEventListener('pointerdown', (e) => this.down(e));
      el.addEventListener('pointermove', (e) => this.moved(e));
      el.addEventListener('pointerup', (e) => this.up(e));
      el.addEventListener('pointercancel', (e) => this.endDrag(e, true));
    }
    xy(sq) { const f = FILES.indexOf(sq[0]), r = +sq[1] - 1; return [(this.flip ? 7 - f : f) + 0.5, (this.flip ? r : 7 - r) + 0.5]; }
    sqAt(x, y) {
      const b = this.el.getBoundingClientRect();
      const col = Math.floor((x - b.left) / (b.width / 8)), row = Math.floor((y - b.top) / (b.height / 8));
      if (col < 0 || col > 7 || row < 0 || row > 7) return null;
      return FILES[this.flip ? 7 - col : col] + ((this.flip ? row : 7 - row) + 1);
    }
    sqEl(sq) { return this.el.querySelector('.sq[data-sq="' + sq + '"]'); }
    set(g, last) { this.g = g; this.last = last || null; this.sel = null; this.targets = []; this.promo = null; this.render(); }
    render() {
      const g = this.g;
      if (!g) return;
      const chk = g.in_check() ? kingSq(g, g.turn()) : null;
      const tint = this.badge && this.last ? 'var(--c-' + this.badge.cls + ')' : null;
      const html = [];
      for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
        const f = this.flip ? 7 - col : col, r = this.flip ? row : 7 - row;
        const sq = FILES[f] + (r + 1);
        const cls = ['sq', (f + r) % 2 === 1 ? 'l' : 'd'];
        const isLast = this.last && (this.last.from === sq || this.last.to === sq);
        if (isLast && !tint) cls.push('last');
        if (this.sel === sq) cls.push('sel');
        if (chk === sq) cls.push('check');
        const pc = g.get(sq);
        let inner = '';
        if (isLast && tint) inner += '<span class="tint" style="--cc:' + tint + '"></span>';
        if (this.annoSq[sq]) inner += '<span class="mk" style="background:' + ANNO[this.annoSq[sq]].sq + '"></span>';
        if (col === 0) inner += '<span class="coord rk">' + (r + 1) + '</span>';
        if (row === 7) inner += '<span class="coord fl">' + FILES[f] + '</span>';
        if (this.targets.includes(sq)) inner += pc ? '<span class="ring"></span>' : '<span class="dot"></span>';
        if (pc) inner += '<span class="pc ' + pc.color + pc.type + '"></span>';
        if (this.badge && this.badge.sq === sq) inner += '<span class="badge cls" style="--cc:var(--c-' + this.badge.cls + ')">' + CLS[this.badge.cls].ico + '</span>';
        const label = sq + (pc ? ' ' + SIDE[pc.color].toLowerCase() + ' ' + NAME[pc.type] : '');
        html.push('<div class="' + cls.join(' ') + '" data-sq="' + sq + '" role="gridcell" aria-label="' + label + '">' + inner + '</div>');
      }
      if (this.promo) {
        const color = g.turn();
        const col = this.flip ? 7 - FILES.indexOf(this.promo.to[0]) : FILES.indexOf(this.promo.to[0]);
        const atTop = (this.promo.to[1] === '8') !== this.flip;
        html.push('<div class="promo' + (atTop ? '' : ' up') + '" style="left:' + col * 12.5 + '%;' + (atTop ? 'top:0' : 'bottom:0') + '">' +
          ['q', 'n', 'r', 'b'].map((p) => '<button type="button" data-promo="' + p + '" aria-label="Promote to ' + NAME[p] + '">' + pcSpan(color + p) + '</button>').join('') + '</div>');
      }
      this.el.innerHTML = html.join('');
      this.drawArrows();
    }
    drawArrows() {
      let svg = this.el.querySelector('.arrows');
      if (!svg) { this.el.insertAdjacentHTML('beforeend', '<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true"></svg>'); svg = this.el.querySelector('.arrows'); }
      let html = this.arrows.map((a) => arrowSVG(this.xy(a.from), this.xy(a.to), a.color, a.op || 0.85)).join('');
      html += Object.entries(this.annoAr).map(([k, c]) => { const [a, b] = k.split('-'); return arrowSVG(this.xy(a), this.xy(b), ANNO[c].ar, 0.82); }).join('');
      if (this.rdrag && this.rdrag.to !== this.rdrag.from) html += arrowSVG(this.xy(this.rdrag.from), this.xy(this.rdrag.to), ANNO[this.rdrag.color].ar, 0.6);
      svg.innerHTML = html;
    }
    clearAnno() { this.annoSq = {}; this.annoAr = {}; }
    down(e) {
      const pb = e.target.closest && e.target.closest('[data-promo]');
      if (this.promo) {
        e.preventDefault();
        const p = this.promo; this.promo = null;
        if (pb) this.o.onMove(p.from, p.to, pb.dataset.promo, true); else this.render();
        return;
      }
      if (e.button === 2) {
        const sq = this.sqAt(e.clientX, e.clientY);
        if (!sq) return;
        e.preventDefault();
        this.rdrag = { from: sq, to: sq, color: annoColor(e) };
        try { this.el.setPointerCapture(e.pointerId); } catch (err) {}
        if (this.sel) { this.sel = null; this.targets = []; this.render(); }
        return;
      }
      if (e.button === 0 && (Object.keys(this.annoSq).length || Object.keys(this.annoAr).length)) { this.clearAnno(); this.render(); }
      const me = this.g && this.o.movable();
      if (!me || (e.button !== undefined && e.button !== 0)) return;
      const sq = this.sqAt(e.clientX, e.clientY);
      if (!sq) return;
      e.preventDefault();
      if (this.sel && this.targets.includes(sq)) { this.tryMove(this.sel, sq, false); return; }
      const pc = this.g.get(sq);
      if (pc && pc.color === me) {
        const wasSel = this.sel === sq;
        this.sel = sq;
        this.targets = this.g.moves({ square: sq, verbose: true }).map((m) => m.to);
        this.render();
        const el = this.sqEl(sq).querySelector('.pc');
        const ghost = el.cloneNode(true);
        ghost.classList.add('ghost');
        const box = el.getBoundingClientRect();
        ghost.style.width = box.width + 'px'; ghost.style.height = box.height + 'px';
        ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px';
        ghost.hidden = true;
        document.body.appendChild(ghost);
        this.drag = { from: sq, ghost, x: e.clientX, y: e.clientY, moved: false, wasSel };
        try { this.el.setPointerCapture(e.pointerId); } catch (err) {}
      } else if (this.sel) { this.sel = null; this.targets = []; this.render(); }
    }
    moved(e) {
      if (this.rdrag) {
        const sq = this.sqAt(e.clientX, e.clientY);
        if (sq && sq !== this.rdrag.to) { this.rdrag.to = sq; this.drawArrows(); }
        return;
      }
      const d = this.drag;
      if (!d) return;
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 5) {
        d.moved = true; d.ghost.hidden = false;
        const el = this.sqEl(d.from) && this.sqEl(d.from).querySelector('.pc');
        if (el) el.classList.add('lifted');
      }
      if (d.moved) {
        d.ghost.style.left = e.clientX + 'px'; d.ghost.style.top = e.clientY + 'px';
        const over = this.sqAt(e.clientX, e.clientY);
        if (over !== d.over) {
          const prev = d.over && this.sqEl(d.over); if (prev) prev.classList.remove('over');
          d.over = over;
          const now = over && this.targets.includes(over) && this.sqEl(over); if (now) now.classList.add('over');
        }
      }
    }
    up(e) {
      if (this.rdrag) {
        if (e.button !== 2) return;
        const d = this.rdrag; this.rdrag = null;
        const to = this.sqAt(e.clientX, e.clientY) || d.to;
        if (to === d.from) { if (this.annoSq[to] === d.color) delete this.annoSq[to]; else this.annoSq[to] = d.color; }
        else { const k = d.from + '-' + to; if (this.annoAr[k] === d.color) delete this.annoAr[k]; else this.annoAr[k] = d.color; }
        this.render();
        return;
      }
      this.endDrag(e, false);
    }
    endDrag(e, cancel) {
      const d = this.drag;
      if (!d) return;
      this.drag = null;
      d.ghost.remove();
      if (cancel) { this.render(); return; }
      const to = this.sqAt(e.clientX, e.clientY);
      if (d.moved) { if (to && to !== d.from && this.targets.includes(to)) this.tryMove(d.from, to, true); else this.render(); }
      else if (d.wasSel) { this.sel = null; this.targets = []; this.render(); }
    }
    tryMove(from, to, dragged) {
      const ms = this.g.moves({ square: from, verbose: true }).filter((m) => m.to === to);
      this.sel = null; this.targets = [];
      if (!ms.length) { this.render(); return; }
      if (ms.some((m) => m.promotion)) { this.promo = { from, to }; this.render(); return; }
      this.o.onMove(from, to, undefined, dragged);
    }
    animate(from, to) {
      return new Promise((res) => {
        const a = this.sqEl(from), b = this.sqEl(to);
        const pc = a && a.querySelector('.pc');
        if (!pc || !b || reduced()) { res(); return; }
        const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
        pc.style.zIndex = 20;
        pc.style.transform = 'translate(' + (rb.left - ra.left) + 'px,' + (rb.top - ra.top) + 'px)';
        setTimeout(res, 190);
      });
    }
  }
  const moveSound = (m) => sound(m.captured ? 'capture' : 'move');

  // ---------- bots ----------
  const BOTS = [
    { id: 'pip', name: 'Pip', r: 250, pc: 'wp', tile: '#d9c38c', bio: 'Just learned how the pieces move. Loves pushing pawns and forgets about the rest.', hi: 'Hi! Is the horse the one that jumps in an L? Good luck!' },
    { id: 'mo', name: 'Mo', r: 400, pc: 'bp', tile: '#c98f6b', bio: 'Grabs anything that isn’t nailed down, even when it’s a trap.', hi: 'If I see a piece, I take the piece. Let’s go!' },
    { id: 'tess', name: 'Tess', r: 550, pc: 'wn', tile: '#8fb3c9', bio: 'Knows the rules and loves a knight fork. Often forgets to check your threats.', hi: 'Hi! I’ve been practising my knight forks.' },
    { id: 'rafa', name: 'Rafa', r: 700, pc: 'bn', tile: '#b07cc6', bio: 'Plays fast and attacks early, sometimes too early.', hi: 'Attack, attack, attack! Ready?' },
    { id: 'june', name: 'June', r: 850, pc: 'wb', tile: '#7fbf8e', bio: 'Castles every game now. Still hangs a piece when things get busy.', hi: 'Develop, castle, then think. That’s my plan!' },
    { id: 'omar', name: 'Omar', r: 1000, pc: 'bb', tile: '#d6a14e', bio: 'A solid club newcomer. Leave a piece undefended and he will take it.', hi: 'Good luck. Keep your pieces protected!' },
    { id: 'priya', name: 'Priya', r: 1200, pc: 'wr', tile: '#e07a7a', bio: 'Knows her openings and spots two-move tactics.', hi: 'Let’s have a good game. I know my openings!' },
    { id: 'dmitri', name: 'Dmitri', r: 1400, pc: 'br', tile: '#6f8fb8', bio: 'Patient and positional. Slowly squeezes weak pawns.', hi: 'Chess is a long game. Take your time.' },
    { id: 'lena', name: 'Lena', r: 1600, pc: 'wq', tile: '#5fb3a8', bio: 'Sharp and tactical. Sees forks and pins quickly.', hi: 'Watch your back rank!' },
    { id: 'kwame', name: 'Kwame', r: 1800, pc: 'bq', tile: '#9a7bd0', bio: 'A strong club player who rarely blunders.', hi: 'Good luck. I don’t give away much.' },
    { id: 'sofia', name: 'Sofia', r: 2000, pc: 'wk', tile: '#cf8a5a', bio: 'Expert level. Turns small advantages into wins.', hi: 'Show me what you’ve learned.' },
    { id: 'arjun', name: 'Arjun', r: 2200, pc: 'bk', tile: '#5f8f5f', bio: 'Candidate-master strength. Accurate and calm.', hi: 'Let’s play a serious game.' },
    { id: 'vera', name: 'Vera', r: 2500, pc: 'wk', tile: '#b5495b', bio: 'Master level. Very hard to beat.', hi: 'I hope you brought your best moves.' },
    { id: 'max', name: 'Stockfish', r: 3000, pc: 'bk', tile: '#3b3f46', bio: 'The full-strength engine. Play it to see perfect technique, not to win!', hi: 'Your move. I’m looking at about a million positions a second.' }
  ];
  const BOT = Object.fromEntries(BOTS.map((b) => [b.id, b]));
  const GROUPS = [['Beginner', 0, 900], ['Intermediate', 900, 1500], ['Advanced', 1500, 2100], ['Master', 2100, 9999]];
  const botAv = (b, extra) => '<span class="bot-av' + (extra ? ' ' + extra : '') + '" style="--tile:' + b.tile + '">' + pcSpan(b.pc) + '</span>';
  const rText = (b) => (b.r >= 3000 ? '3000+' : String(b.r));
  const lerp = (tbl, r) => {
    if (r <= tbl[0][0]) return tbl[0][1];
    for (let i = 1; i < tbl.length; i++) if (r <= tbl[i][0]) { const [a, x] = tbl[i - 1], [b, y] = tbl[i]; return x + (y - x) * (r - a) / (b - a); }
    return tbl[tbl.length - 1][1];
  };
  // How each rating plays: search depth, how many candidate moves it weighs, how loosely it picks
  // between them (T, in centipawns), how often it plays a careless "human" move, and how deep it knows book.
  function params(r) {
    return {
      depth: r < 600 ? 4 : r < 900 ? 5 : r < 1200 ? 6 : r < 1500 ? 8 : r < 1800 ? 10 : r < 2100 ? 12 : r < 2400 ? 14 : r < 2800 ? 16 : 22,
      mpv: r < 1500 ? 6 : r < 2100 ? 4 : r < 2800 ? 3 : 1,
      T: lerp([[250, 320], [400, 230], [550, 170], [700, 125], [850, 95], [1000, 72], [1200, 52], [1400, 38], [1600, 27], [1800, 19], [2000, 13], [2200, 8], [2500, 3], [2800, 0]], r),
      rand: lerp([[250, 0.32], [400, 0.2], [550, 0.12], [700, 0.07], [850, 0.04], [1000, 0.02], [1200, 0.008], [1400, 0]], r),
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
  async function botPick(g, bot, ply) {
    const P = params(bot.r);
    const legal = g.moves({ verbose: true });
    if (legal.length === 1) return uciOf(legal[0]);
    if (ply < P.book) {
      const e = bookEntry(g.fen());
      if (e && e.length > 1) {
        const opts = e.slice(1).map((s) => { const [u, c] = s.split(':'); return { u, c: +c }; }).filter((o) => legal.some((m) => uciOf(m) === o.u));
        if (opts.length) return pickWeighted(opts, (o) => Math.pow(o.c, 1.5)).u;
      }
    }
    // beginners sometimes just play something that looks fun
    if (Math.random() < P.rand) return uciOf(pickWeighted(legal, (m) => (m.captured ? 2.5 + VAL[m.captured] * 0.5 : 1) * (m.san.includes('+') ? 1.8 : 1)));
    const res = await Engine.analyse(g.fen(), { depth: P.depth, multipv: P.mpv, movetime: P.ms, tag: 'bot' });
    if (!res || !res.lines.length) return res === null ? null : uciOf(legal[Math.floor(Math.random() * legal.length)]);
    const sgn = g.turn() === 'w' ? 1 : -1;
    const sc = res.lines.map((l) => ({ u: l.pv[0], v: sgn * cpScore(l) }));
    if (P.T <= 0) return sc[0].u;
    const top = Math.max(...sc.map((s) => s.v));
    return pickWeighted(sc, (s) => Math.exp(-Math.min(1500, top - s.v) / P.T)).u;
  }
  const CHAT = {
    took: ['Thanks for the {p}!', 'I’ll take that {p}.', 'Ooh, a free {p}?', 'Yum. {P} for me.'],
    lost: ['Hey! I wanted that {p}.', 'Oops, I didn’t see that.', 'Nice one.', 'Ouch, my {p}!'],
    check: ['Check!', 'Watch your king!', 'Check. Where will your king go?'],
    win: ['Good game! Want a rematch?', 'That was fun. Try again?', 'Good game! Check the review to see where it turned.'],
    loss: ['Good game! You got me.', 'Well played. I’ll get you next time!', 'Wow, nicely done!'],
    draw: ['A draw! Well fought.', 'Nobody wins this time. Good game!']
  };
  const chat = (k, p) => { const arr = CHAT[k]; return arr[Math.floor(Math.random() * arr.length)].replace('{p}', p || '').replace('{P}', cap(p || '')); };

  // ---------- section tabs ----------
  const VIEWS = ['puzzles', 'play', 'openings'];
  const enter = {};
  function showView(v) {
    if (!VIEWS.includes(v)) v = 'puzzles';
    VIEWS.forEach((x) => { $('view-' + x).hidden = x !== v; });
    document.querySelectorAll('.tab').forEach((t) => t.setAttribute('aria-pressed', String(t.dataset.view === v)));
    document.body.dataset.view = v;
    store.set('pawnup.view', v);
    try { if (location.hash !== '#' + v) history.replaceState(null, '', '#' + v); } catch (e) {}
    if (enter[v]) enter[v]();
  }
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));
  window.addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS.includes(v)) showView(v); });

  // ================= PLAY =================
  const cfg = Object.assign({ bot: 'mo', color: 'w', hints: true, takebacks: true, feedback: true, coach: false, evalbar: false }, store.get('pawnup.play.cfg', {}));
  if (!BOT[cfg.bot]) cfg.bot = 'mo';
  const saveCfg = () => store.set('pawnup.play.cfg', cfg);
  let mode = 'setup';     // setup | game | review
  let G = null;           // the game being played
  let R = null;           // the game being reviewed
  let turnToken = 0;
  const pBoard = new Board($('pBoard'), {
    movable: () => {
      if (mode === 'game' && G && !G.over && !G.busy && G.g.turn() === G.you) return G.you;
      if (mode === 'review' && R && R.retry && !R.retry.done) return R.retry.color;
      return null;
    },
    onMove: (from, to, promo, dragged) => (mode === 'review' ? retryMove(from, to, promo, dragged) : userMove(from, to, promo, dragged))
  });

  // engine status chip
  Engine.onStatus((s, kind) => {
    const chip = $('engineChip');
    chip.className = 'engine-chip' + (s === 'ready' ? ' ok' : s === 'failed' ? ' bad' : '');
    chip.lastElementChild.textContent = s === 'loading' ? 'Starting Stockfish…' : s === 'ready' ? 'Stockfish 10 ready' + (kind === 'slow' ? ' (slow mode)' : '') : 'The engine couldn’t start. Reload the page to try again.';
  });

  function renderSetup() {
    const b = BOT[cfg.bot];
    $('botHero').innerHTML = botAv(b) + '<div><h2>' + esc(b.name) + '</h2><span class="r">Rating ' + rText(b) + '</span></div>';
    $('botBio').textContent = b.bio;
    $('botGroups').innerHTML = GROUPS.map(([label, lo, hi]) => '<div><div class="label">' + label + '</div><div class="bot-grid">' +
      BOTS.filter((x) => x.r >= lo && x.r < hi).map((x) => '<button class="bot-tile" type="button" data-bot="' + x.id + '" aria-pressed="' + (x.id === cfg.bot) + '" title="' + esc(x.name) + ' (' + rText(x) + ')">' + botAv(x) + rText(x) + '</button>').join('') +
      '</div></div>').join('');
    document.querySelectorAll('#colorSeg button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.color === cfg.color)));
    $('optHints').checked = cfg.hints; $('optFeedback').checked = cfg.feedback; $('optCoach').checked = cfg.coach;
    $('optTakebacks').checked = cfg.takebacks; $('optEval').checked = cfg.evalbar;
    const games = store.get('pawnup.games', []);
    $('recentCard').hidden = !games.length;
    $('recentList').innerHTML = games.slice(0, 6).map((r) => {
      const b2 = BOT[r.bot] || BOTS[0];
      const res = r.winner === r.you ? 'win' : r.winner ? 'loss' : 'draw';
      return '<div class="recent-row">' + botAv(b2) + '<span class="meta"><b>' + esc(b2.name) + '</b> · you played ' + SIDE[r.you] + ' · ' + Math.ceil(r.moves.length / 2) + ' moves</span>' +
        '<span class="res ' + res + '">' + (res === 'win' ? 'Won' : res === 'loss' ? 'Lost' : 'Draw') + '</span><button class="btn sm" type="button" data-review="' + r.id + '">Review</button></div>';
    }).join('');
    // show the chosen bot across the board while choosing
    if (mode === 'setup') {
      const g = new Chess();
      pBoard.flip = cfg.color === 'b';
      pBoard.arrows = []; pBoard.badge = null;
      pBoard.set(g, null);
      renderBars({ bot: b, you: cfg.color === 'b' ? 'b' : 'w', g });
      $('pEval').hidden = true;
    }
  }
  $('botGroups').addEventListener('click', (e) => { const t = e.target.closest('[data-bot]'); if (!t) return; cfg.bot = t.dataset.bot; saveCfg(); renderSetup(); });
  $('colorSeg').addEventListener('click', (e) => { const t = e.target.closest('[data-color]'); if (!t) return; cfg.color = t.dataset.color; saveCfg(); renderSetup(); });
  [['optHints', 'hints'], ['optFeedback', 'feedback'], ['optCoach', 'coach'], ['optTakebacks', 'takebacks'], ['optEval', 'evalbar']].forEach(([id, k]) => {
    $(id).addEventListener('change', () => { cfg[k] = $(id).checked; saveCfg(); });
  });
  $('recentList').addEventListener('click', (e) => {
    const t = e.target.closest('[data-review]'); if (!t) return;
    const rec = store.get('pawnup.games', []).find((r) => r.id === t.dataset.review);
    if (rec) startReview(rec);
  });
  $('playBtn').addEventListener('click', () => startGame());

  function showPanel(which) {
    mode = which;
    $('pSetup').hidden = which !== 'setup';
    $('pGame').hidden = which !== 'game';
    $('pReview').hidden = which !== 'review';
  }

  function capturedBy(g) {
    // pieces each side has taken, worked out from what is missing on the board
    const start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
    const have = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
    parseB(g.fen()).forEach((p) => { if (p && p.t !== 'k') have[p.c][p.t]++; });
    const out = { w: [], b: [] };
    let mat = { w: 0, b: 0 };
    for (const c of ['w', 'b']) for (const t of ['q', 'r', 'b', 'n', 'p']) {
      mat[c] += have[c][t] * VAL[t];
      for (let i = have[c][t]; i < start[t]; i++) out[other(c)].push(c + t);
    }
    return { out, diff: mat.w - mat.b };
  }
  function barHTML(name, rating, av, caps, adv, side, thinking) {
    return av + '<span class="pinfo"><span class="pline"><span class="pname">' + esc(name) + '</span>' + (rating ? '<span class="pmeta">(' + rating + ')</span>' : '') +
      (thinking ? '<span class="dots" aria-label="Thinking"><i></i><i></i><i></i></span>' : '') + '</span>' +
      '<span class="caps">' + caps.map((c) => '<i>' + pcSpan(c) + '</i>').join('') + (adv > 0 ? '<em class="adv">+' + adv + '</em>' : '') + '</span></span>' +
      '<span class="side-dot ' + side + '" title="' + SIDE[side] + '"></span>';
  }
  const youAv = '<span class="avatar me"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8.2" r="4.6"/><path d="M2.5 24c.4-6 4.3-9.4 9.5-9.4s9.1 3.4 9.5 9.4z"/></svg></span>';
  function renderBars(o) {
    const { out, diff } = capturedBy(o.g);
    const botSide = other(o.you);
    const youTop = pBoard.flip ? o.you === 'w' : o.you === 'b';
    const youBar = barHTML('You', null, youAv, out[o.you], o.you === 'w' ? diff : -diff, o.you, false);
    const botBar = barHTML(o.bot.name, rText(o.bot), botAv(o.bot), out[botSide], botSide === 'w' ? diff : -diff, botSide, !!o.thinking);
    $('pTop').innerHTML = youTop ? youBar : botBar;
    $('pBottom').innerHTML = youTop ? botBar : youBar;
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
  function newGameRecord(you, startSans) {
    const g = new Chess();
    const fens = [g.fen()], moves = [], sans = [];
    for (const s of startSans || []) { const m = g.move(s); if (!m) break; moves.push(uciOf(m)); sans.push(m.san); fens.push(g.fen()); }
    return { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), date: Date.now(), bot: cfg.bot, you, g, fens, moves, sans, over: null, live: {}, hints: 0 };
  }
  function startGame(startSans) {
    Engine.boot();
    const you = cfg.color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : cfg.color;
    G = newGameRecord(you, startSans);
    turnToken++;
    R = null;
    showPanel('game');
    pBoard.flip = you === 'b';
    pBoard.arrows = []; pBoard.badge = null; pBoard.clearAnno();
    $('overCard').hidden = true;
    $('pTools').hidden = false;
    say(BOT[G.bot].hi);
    setCoach(null, you === 'w' ? 'You play White' : 'You play Black', you === g0turn() ? '<p class="why">Your move. Look for checks, captures and threats first.</p>' : '<p class="why">' + esc(BOT[G.bot].name) + ' moves first.</p>');
    renderGame();
    saveCur();
    nextTurn();
  }
  const g0turn = () => (G ? G.g.turn() : 'w');
  function lastMoveOf(rec) {
    const u = rec.moves[rec.moves.length - 1];
    return u ? { from: u.slice(0, 2), to: u.slice(2, 4) } : null;
  }
  function renderGame() {
    if (!G) return;
    pBoard.set(G.g, lastMoveOf(G));
    renderBars({ bot: BOT[G.bot], you: G.you, g: G.g, thinking: G.thinking });
    $('pEval').hidden = !cfg.evalbar;
    // tools
    $('bestBtn').innerHTML = UI.bulb + 'Best move';
    $('undoBtn').innerHTML = UI.undo + 'Takeback';
    $('flipBtn').innerHTML = UI.flip + 'Flip';
    $('resignBtn').innerHTML = UI.flag + 'Resign';
    const yourTurn = !G.over && G.g.turn() === G.you;
    $('bestBtn').disabled = !cfg.hints || !yourTurn;
    $('bestBtn').title = cfg.hints ? 'Show the best move and why' : 'Turn on the best-move button before the game';
    $('undoBtn').disabled = !cfg.takebacks || !!G.over || !G.moves.some((u, i) => G.fens[i].split(' ')[1] === G.you);
    $('resignBtn').disabled = !!G.over;
    renderMoveList($('pMoves'), G.sans, G.fens, G.live, null, null);
    $('pOpening').textContent = openingName(G.fens) || '';
  }
  function renderMoveList(el, sans, fens, clsMap, cur, onPick) {
    if (!sans.length) { el.innerHTML = '<span class="empty">No moves yet.</span>'; return; }
    const startNo = +fens[0].split(' ')[5];
    const blackFirst = fens[0].split(' ')[1] === 'b';
    const html = [];
    let i = 0;
    let no = startNo;
    if (blackFirst) { html.push('<span class="n">' + no + '.</span><span></span>'); }
    while (i < sans.length) {
      const isWhite = fens[i].split(' ')[1] === 'w';
      if (isWhite) html.push('<span class="n">' + no + '.</span>');
      const c = clsMap && clsMap[i];
      html.push('<button type="button" data-ply="' + (i + 1) + '"' + (cur === i + 1 ? ' class="cur"' : '') + '>' + (c ? ci(c.cls || c) : '') + esc(sans[i]) + '</button>');
      if (!isWhite) no++;
      i++;
    }
    el.innerHTML = html.join('');
    const curEl = el.querySelector('.cur') || (cur === null ? el.lastElementChild : null);
    if (curEl) { const top = curEl.offsetTop - el.offsetTop; if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - 30) el.scrollTop = top - 60; }
    if (cur === null) el.scrollTop = el.scrollHeight;
    void onPick;
  }
  function say(text) {
    if (!G && !R) return;
    const b = BOT[(G || R.rec).bot];
    $('sayAv').outerHTML = botAv(b).replace('class="bot-av"', 'class="bot-av" id="sayAv"');
    $('sayText').innerHTML = '<b>' + esc(b.name) + '</b>' + esc(text);
  }
  function setCoach(cls, title, body, icon) {
    const box = $('pCoach');
    box.className = 'card feedback' + (cls ? ' cls' : '');
    box.style.setProperty('--cc', cls ? 'var(--c-' + cls + ')' : '');
    $('pCoachIco').innerHTML = cls ? CLS[cls].ico : (icon || UI.move);
    $('pCoachTitle').textContent = title;
    $('pCoachBody').innerHTML = body || '';
  }
  function saveCur() {
    if (!G || G.over) { store.del('pawnup.play.cur'); return; }
    store.set('pawnup.play.cur', { id: G.id, date: G.date, bot: G.bot, you: G.you, moves: G.moves, live: G.live, hints: G.hints });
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
    if (cfg.evalbar) { const fen = G.g.fen(), id = G.id; analysis(fen).then((a) => { if (a && G && G.id === id && G.g.fen() === fen) setEvalBar(a.e); }); }
    if (G.g.turn() === G.you) yourTurn(); else botTurn();
  }
  function yourTurn() {
    renderGame();
    if (cfg.coach) showBest(true);
    else if (cfg.feedback) analysis(G.g.fen()); // warm up, so the rating of your move is quick
  }
  async function botTurn() {
    const token = ++turnToken;
    const bot = BOT[G.bot];
    G.thinking = true; renderGame();
    const t0 = Date.now();
    const u = await botPick(G.g, bot, G.moves.length);
    const think = bot.r >= 2800 ? 300 + Math.random() * 500 : 450 + Math.random() * 900;
    const wait = think - (Date.now() - t0);
    if (wait > 0) await sleep(wait);
    if (token !== turnToken || !G || G.over) return;
    G.thinking = false;
    if (!u) { renderGame(); setCoach(null, 'The engine stopped', '<p class="why">The bot couldn’t find a move. Reload the page to restart the engine.</p>'); return; }
    pBoard.badge = null; pBoard.arrows = [];
    await pBoard.animate(u.slice(0, 2), u.slice(2, 4));
    if (token !== turnToken) return;
    const m = G.g.move(mv(u));
    if (!m) return;
    record(m);
    moveSound(m);
    if (m.captured && VAL[m.captured] >= 3 && Math.random() < 0.8) say(chat('took', NAME[m.captured]));
    else if (m.san.includes('+') && !m.san.includes('#') && Math.random() < 0.3) say(chat('check'));
    renderGame();
    saveCur();
    nextTurn();
  }
  function record(m) {
    G.moves.push(uciOf(m)); G.sans.push(m.san); G.fens.push(G.g.fen());
  }
  async function userMove(from, to, promo, dragged) {
    if (!G || G.over || G.g.turn() !== G.you) return;
    if (!dragged) { G.busy = true; await pBoard.animate(from, to); G.busy = false; }
    const m = G.g.move(promo ? { from, to, promotion: promo } : { from, to });
    if (!m) { pBoard.render(); return; }
    record(m);
    moveSound(m);
    pBoard.arrows = []; pBoard.badge = null;
    if (m.captured && VAL[m.captured] >= 3 && Math.random() < 0.6) say(chat('lost', NAME[m.captured]));
    const ply = G.moves.length - 1;
    renderGame();
    saveCur();
    if (cfg.feedback) liveFeedback(ply);
    else setCoach(null, 'Your move: ' + m.san, '');
    nextTurn();
  }
  async function liveFeedback(i) {
    const id = G.id;
    setCoach(null, 'Checking ' + G.sans[i] + '…', '', UI.chart);
    const [A, B] = await Promise.all([analysis(G.fens[i]), analysis(G.fens[i + 1])]);
    if (!G || G.id !== id || G.moves.length <= i) return;
    if (!A || !B) { setCoach(null, 'Coach unavailable', '<p class="why">The engine isn’t running, so moves can’t be rated. Reload the page to try again.</p>'); return; }
    const inBook = G.fens.slice(1, i + 2).every((f) => bookEntry(f));
    const c = classify(G.fens[i], G.moves[i], A, B, null, inBook);
    G.live[i] = c.cls;
    const x = explain(G.fens[i], G.moves[i], A, B, c.cls, true, inBook ? openingName(G.fens.slice(0, i + 2)) : null);
    let body = x.parts.map((p) => '<p class="why">' + p + '</p>').join('');
    if (x.line) body += '<div class="muted-line">' + x.line + '</div>';
    if (!GOODISH.includes(c.cls) && cfg.takebacks && !G.over) body += '<div class="fb-btns"><button class="btn sm" type="button" data-act="takeback">' + UI.undo + 'Take it back</button></div>';
    setCoach(c.cls, x.title, body);
    if (G.moves.length - 1 === i || (G.moves.length - 2 === i && G.g.turn() !== G.you)) {
      // badge on your move while it is still the last one on the board
      if (G.moves.length - 1 === i) { pBoard.badge = { sq: G.moves[i].slice(2, 4), cls: c.cls }; pBoard.render(); }
    }
    if (['blunder', 'mistake', 'miss'].includes(c.cls)) sound('bad'); else if (['brilliant', 'great'].includes(c.cls)) sound('good');
    renderMoveList($('pMoves'), G.sans, G.fens, G.live, null, null);
    saveCur();
  }
  async function showBest(auto) {
    if (!G || G.over || G.g.turn() !== G.you) return;
    const fen = G.g.fen(), id = G.id;
    if (!auto) setCoach(null, 'Thinking…', '', UI.bulb);
    const A = await analysis(fen);
    if (!A || !G || G.id !== id || G.g.fen() !== fen || !A.pv.length) return;
    const best = A.pv[0];
    pBoard.arrows = [{ from: best.slice(0, 2), to: best.slice(2, 4), color: ARROW.best }];
    pBoard.render();
    const who = whoFor(G.you, true);
    const pts = goodPoints(fen, best, A.pv, mateFor(A.e, G.you), who);
    const f = facts(fen, best);
    let body = '<p class="why">' + (pts.length ? 'It ' + joinPts(pts) + '. ' : '') + standing(A.e, G.you) + '</p>';
    const danger = threatened(fen, G.you).filter((t) => !(f && f.from === t.sq));
    if (danger.length) body += '<p class="why">Watch out: your ' + NAME[danger[0].t] + ' on ' + danger[0].sq + ' is under attack.</p>';
    body += '<div class="muted-line">Line: <b>' + esc(numbered(fen, A.pv, 5)) + '</b> · Eval ' + evText(A.e) + '</div>';
    setCoach('best', 'Best move: ' + (f ? f.san : best), body);
    if (!auto) G.hints++;
  }
  function takeback() {
    if (!G || G.over || !cfg.takebacks) return;
    turnToken++;
    Engine.cancel('bot');
    G.thinking = false;
    let undone = 0;
    while (G.moves.length && (undone === 0 || G.g.turn() !== G.you)) {
      const moverWasYou = G.fens[G.moves.length - 1].split(' ')[1] === G.you;
      G.g.undo(); G.moves.pop(); G.sans.pop(); G.fens.pop();
      delete G.live[G.moves.length];
      if (moverWasYou) undone++;
    }
    pBoard.arrows = []; pBoard.badge = null;
    setCoach(null, 'Move taken back', '<p class="why">Try again. Look for checks, captures and threats first.</p>', UI.undo);
    renderGame();
    saveCur();
    nextTurn();
  }
  function endGame(o) {
    if (!G || G.over) return;
    G.over = o;
    turnToken++;
    G.thinking = false;
    const youWon = o.winner === G.you;
    $('overTitle').textContent = o.winner ? (youWon ? 'You won!' : BOT[G.bot].name + ' won') : 'Draw';
    $('overReason').textContent = 'by ' + o.reason;
    $('overCard').hidden = false;
    $('resignConfirm').hidden = true;
    say(chat(o.winner ? (youWon ? 'loss' : 'win') : 'draw'));
    sound(youWon ? 'solved' : o.winner ? 'bad' : 'good');
    // keep the last few games for review
    const rec = { id: G.id, date: G.date, bot: G.bot, you: G.you, moves: G.moves.slice(), winner: o.winner, reason: o.reason };
    const games = store.get('pawnup.games', []).filter((r) => r.id !== rec.id);
    games.unshift(rec);
    store.set('pawnup.games', games.slice(0, 12));
    store.del('pawnup.play.cur');
    renderGame();
  }
  $('bestBtn').addEventListener('click', () => showBest(false));
  $('undoBtn').addEventListener('click', takeback);
  $('pCoachBody').addEventListener('click', (e) => { if (e.target.closest('[data-act="takeback"]')) takeback(); });
  $('flipBtn').addEventListener('click', () => {
    pBoard.flip = !pBoard.flip;
    if (G) { renderGame(); if (cfg.evalbar) analysis(G.g.fen()).then((a) => a && setEvalBar(a.e)); }
  });
  $('resignBtn').addEventListener('click', () => { if (G && !G.over) $('resignConfirm').hidden = false; });
  $('resignNo').addEventListener('click', () => { $('resignConfirm').hidden = true; });
  $('resignYes').addEventListener('click', () => { if (G && !G.over) endGame({ winner: other(G.you), reason: 'resignation' }); });
  $('reviewBtn').addEventListener('click', () => { const rec = store.get('pawnup.games', []).find((r) => G && r.id === G.id); if (rec) startReview(rec); });
  $('rematchBtn').addEventListener('click', () => startGame());
  $('newBotBtn').addEventListener('click', () => { G = null; showPanel('setup'); renderSetup(); });

  // ================= GAME REVIEW =================
  let reviewToken = 0;
  function reviewMeta(rec) {
    const g = new Chess();
    const fens = [g.fen()], sans = [];
    for (const u of rec.moves) { const m = g.move(mv(u)); if (!m) break; sans.push(m.san); fens.push(g.fen()); }
    return { fens, sans };
  }
  async function startReview(rec) {
    const token = ++reviewToken;
    turnToken++;
    Engine.cancel('bot');
    G = null;
    showPanel('review');
    Engine.boot();
    const { fens, sans } = reviewMeta(rec);
    R = { rec, fens, sans, an: rec.an || null, ply: 0, retry: null };
    pBoard.flip = rec.you === 'b';
    pBoard.arrows = []; pBoard.badge = null; pBoard.clearAnno();
    pBoard.set(new Chess(fens[0]), null);
    renderBars({ bot: BOT[rec.bot] || BOTS[0], you: rec.you, g: new Chess(fens[fens.length - 1]) });
    ['rvCoach', 'rvNav', 'rvSummary', 'rvGraphCard', 'rvMovesCard'].forEach((id) => { $(id).hidden = true; });
    $('rvProgressCard').hidden = false;
    $('pEval').hidden = false;
    setEvalBar({ cp: 0 });
    if (!R.an) {
      const an = [];
      for (let i = 0; i < fens.length; i++) {
        $('rvProgressText').textContent = i === 0 ? 'Starting the engine…' : 'Analyzing move ' + i + ' of ' + (fens.length - 1) + '…';
        const a = await analysis(fens[i], 'review');
        if (token !== reviewToken) return;
        if (!a) { $('rvProgressText').textContent = 'The engine couldn’t finish. Reload the page and try again.'; return; }
        an.push({ e: a.e, pv: a.pv.slice(0, 10), alt: a.alt });
        $('rvBar').style.width = Math.round(((i + 1) / fens.length) * 100) + '%';
      }
      R.an = an;
      rec.an = an;
      const games = store.get('pawnup.games', []);
      const k = games.findIndex((r) => r.id === rec.id);
      if (k >= 0) { games[k].an = an; store.set('pawnup.games', games); }
    }
    computeReview();
    $('rvProgressCard').hidden = true;
    ['rvCoach', 'rvNav', 'rvSummary', 'rvGraphCard', 'rvMovesCard'].forEach((id) => { $(id).hidden = false; });
    renderSummary();
    goPly(0);
  }
  function computeReview() {
    const { fens, an, rec } = R;
    R.cls = [];
    let inBook = true, prev = null;
    for (let i = 0; i < rec.moves.length; i++) {
      inBook = inBook && !!bookEntry(fens[i + 1]);
      const c = classify(fens[i], rec.moves[i], an[i], an[i + 1], prev, inBook);
      const g = new Chess(fens[i]); const m = g.move(mv(rec.moves[i]));
      c.to = m.to; c.captured = m.captured || null;
      R.cls.push(c);
      prev = c;
    }
    R.opening = openingName(fens);
  }
  function renderSummary() {
    const { rec } = R;
    const bot = BOT[rec.bot] || BOTS[0];
    const acc = { w: [], b: [] }, counts = { w: {}, b: {} };
    R.cls.forEach((c, i) => {
      const side = R.fens[i].split(' ')[1];
      acc[side].push(c.acc);
      counts[side][c.cls] = (counts[side][c.cls] || 0) + 1;
    });
    const name = (s) => (s === rec.you ? 'You' : bot.name);
    const a = (s) => { const v = harmonicAcc(acc[s]); return v === null ? '–' : v.toFixed(1); };
    const res = rec.winner ? (rec.winner === rec.you ? 'You won' : bot.name + ' won') + ' by ' + rec.reason : 'Draw by ' + rec.reason;
    $('rvSummary').innerHTML = '<div class="label">Game Review</div><div style="margin-top:4px">' + esc(res) + (R.opening ? ' · ' + esc(R.opening) : '') + '</div>' +
      '<div class="acc">' + ['w', 'b'].map((s) => '<div><span class="who">' + esc(name(s)) + '</span><b class="badge-' + s + '">' + a(s) + '</b><span class="who">Accuracy</span></div>').join('') + '</div>' +
      '<table class="counts"><tr><td></td><td class="num">' + esc(name('w')) + '</td><td class="num">' + esc(name('b')) + '</td></tr>' +
      CLS_ORDER.map((k) => { const w = counts.w[k] || 0, b = counts.b[k] || 0; return '<tr class="' + (w + b ? '' : 'zero') + '"><td class="lab">' + ci(k) + CLS[k].label + '</td><td class="num">' + w + '</td><td class="num">' + b + '</td></tr>'; }).join('') + '</table>';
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
      if (['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(c.cls)) dots += '<circle cx="' + x(i + 1).toFixed(1) + '" cy="' + y(i + 1).toFixed(1) + '" r="4.5" fill="var(--c-' + c.cls + ')" stroke="var(--panel)" stroke-width="1.5" vector-effect="non-scaling-stroke"/>';
    });
    const cx = x(R.ply).toFixed(1);
    $('rvGraph').innerHTML = '<rect width="' + W + '" height="' + H + '" fill="var(--ev-black)"/><path d="' + d + '" fill="var(--ev-white)"/>' +
      '<line x1="0" x2="' + W + '" y1="50" y2="50" stroke="var(--muted)" stroke-width="1" stroke-dasharray="4 4" vector-effect="non-scaling-stroke" opacity=".6"/>' +
      '<line x1="' + cx + '" x2="' + cx + '" y1="0" y2="' + H + '" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/>' + dots;
  }
  $('rvGraph').addEventListener('click', (e) => {
    if (!R || !R.an) return;
    const b = $('rvGraph').getBoundingClientRect();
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
    pBoard.arrows = [];
    if (c && !GOODISH.includes(c.cls)) {
      const best = R.an[p - 1].pv[0];
      if (best) pBoard.arrows = [{ from: best.slice(0, 2), to: best.slice(2, 4), color: ARROW.best }];
    }
    pBoard.set(g, u ? { from: u.slice(0, 2), to: u.slice(2, 4) } : null);
    setEvalBar(R.an[p].e);
    renderReviewCoach();
    renderMoveList($('rvMoves'), R.sans, R.fens, R.cls, p, null);
    $('rvOpening').textContent = R.opening || '';
    renderGraph();
    $('rvFirst').disabled = $('rvPrev').disabled = p === 0;
    $('rvNext').disabled = $('rvLast').disabled = p === R.fens.length - 1;
  }
  function setRvCoach(cls, title, body, icon) {
    const box = $('rvCoach');
    box.className = 'card feedback' + (cls ? ' cls' : '');
    box.style.setProperty('--cc', cls ? 'var(--c-' + cls + ')' : '');
    $('rvCoachIco').innerHTML = cls ? CLS[cls].ico : (icon || UI.chart);
    $('rvCoachTitle').textContent = title;
    $('rvCoachBody').innerHTML = body;
  }
  function renderReviewCoach() {
    const p = R.ply;
    if (p === 0) {
      const mine = R.cls.filter((c, i) => R.fens[i].split(' ')[1] === R.rec.you);
      const n = (k) => mine.filter((c) => c.cls === k).length;
      const good = n('best') + n('great') + n('brilliant') + n('excellent');
      const bad = n('blunder') + n('mistake') + n('miss');
      let msg = 'You played ' + good + ' strong move' + (good === 1 ? '' : 's') + ' (best, excellent or better)';
      msg += bad ? ' and ' + bad + ' serious error' + (bad === 1 ? '' : 's') + ' (mistakes, misses and blunders).' : ' and no serious errors. Great job!';
      setRvCoach(null, 'Your game in review', '<p class="why">' + msg + '</p><p class="why">Step through with ▸ or the arrow keys. When a move could be better, a green arrow shows the best move and the coach explains why.</p>' +
        (bad ? '<div class="fb-btns"><button class="btn sm" type="button" data-act="firstbad">Jump to your first big mistake</button></div>' : ''));
      return;
    }
    const i = p - 1;
    const c = R.cls[i];
    const mover = R.fens[i].split(' ')[1];
    const isYou = mover === R.rec.you;
    const x = explain(R.fens[i], R.rec.moves[i], R.an[i], R.an[i + 1], c.cls, isYou, c.cls === 'book' ? openingName(R.fens.slice(0, p + 1)) : null);
    let body = x.parts.map((t) => '<p class="why">' + t + '</p>').join('');
    if (x.line) body += '<div class="muted-line">' + x.line + '</div>';
    body += '<div class="muted-line">' + (isYou ? 'Your move' : esc((BOT[R.rec.bot] || BOTS[0]).name) + '’s move') + ' · Eval ' + x.evals + '</div>';
    const btns = [];
    if (!GOODISH.includes(c.cls) && R.an[i].pv.length) {
      if (isYou) btns.push('<button class="btn sm" type="button" data-act="retry">Retry this move</button>');
      btns.push('<button class="btn sm" type="button" data-act="line">Show the best line</button>');
    }
    if (btns.length) body += '<div class="fb-btns">' + btns.join('') + '</div>';
    setRvCoach(c.cls, x.label + ' is ' + CLS[c.cls].phrase, body);
  }
  $('rvCoachBody').addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t || !R) return;
    if (t.dataset.act === 'firstbad') {
      const i = R.cls.findIndex((c, k) => R.fens[k].split(' ')[1] === R.rec.you && ['blunder', 'mistake', 'miss'].includes(c.cls));
      if (i >= 0) goPly(i + 1);
    } else if (t.dataset.act === 'retry') startRetry();
    else if (t.dataset.act === 'line') playLine();
    else if (t.dataset.act === 'back') goPly(R.ply);
    else if (t.dataset.act === 'answer') { const i = R.ply - 1; R.retry = null; const best = R.an[i].pv[0]; pBoard.arrows = [{ from: best.slice(0, 2), to: best.slice(2, 4), color: ARROW.best }]; pBoard.render(); }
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
  async function retryMove(from, to, promo, dragged) {
    const r = R && R.retry;
    if (!r || r.done) return;
    if (!dragged) await pBoard.animate(from, to);
    const fen = R.fens[r.i];
    const g = new Chess(fen);
    const m = g.move(promo ? { from, to, promotion: promo } : { from, to });
    if (!m) { pBoard.render(); return; }
    r.done = true;
    pBoard.set(g, { from: m.from, to: m.to });
    moveSound(m);
    const A = R.an[r.i];
    const B = await analysis(g.fen(), 'review');
    if (!R || R.retry !== r) return;
    if (!B) { r.done = false; return; }
    const inBook = R.fens.slice(1, r.i + 1).every((f) => bookEntry(f)) && !!bookEntry(g.fen());
    const c = classify(fen, uciOf(m), A, B, null, inBook);
    pBoard.badge = { sq: m.to, cls: c.cls }; pBoard.render();
    const ok = GOODISH.includes(c.cls);
    const x = explain(fen, uciOf(m), A, B, c.cls, true, inBook ? openingName(R.fens.slice(0, r.i + 1).concat([g.fen()])) : null);
    let body = (ok ? '<p class="why">Well found!</p>' : '') + x.parts.map((t) => '<p class="why">' + t + '</p>').join('');
    body += '<div class="fb-btns">' + (ok ? '' : '<button class="btn sm" type="button" data-act="retry">Try again</button>') + '<button class="btn sm" type="button" data-act="back">Back to the game</button></div>';
    setRvCoach(c.cls, x.title, body);
    sound(ok ? 'good' : 'bad');
  }
  async function playLine() {
    const i = R.ply - 1;
    const pv = R.an[i].pv.slice(0, 6);
    const token = ++reviewToken;
    const g = new Chess(R.fens[i]);
    pBoard.badge = null; pBoard.arrows = [];
    pBoard.set(g, null);
    setRvCoach('best', 'Best line', '<p class="why"><b>' + esc(numbered(R.fens[i], pv, 6)) + '</b></p><div class="fb-btns"><button class="btn sm" type="button" data-act="back">Back to the game</button></div>');
    for (const u of pv) {
      await sleep(750);
      if (token !== reviewToken || !R) return;
      await pBoard.animate(u.slice(0, 2), u.slice(2, 4));
      if (token !== reviewToken) return;
      const m = g.move(mv(u));
      if (!m) return;
      moveSound(m);
      pBoard.set(g, { from: m.from, to: m.to });
    }
  }
  $('rvMoves').addEventListener('click', (e) => { const t = e.target.closest('[data-ply]'); if (t) { reviewToken++; goPly(+t.dataset.ply); } });
  $('rvFirst').innerHTML = UI.first; $('rvPrev').innerHTML = UI.prev; $('rvNext').innerHTML = UI.next; $('rvLast').innerHTML = UI.last;
  $('rvFirst').addEventListener('click', () => { reviewToken++; goPly(0); });
  $('rvPrev').addEventListener('click', () => { reviewToken++; goPly(R.ply - 1); });
  $('rvNext').addEventListener('click', () => { reviewToken++; goPly(R.ply + 1); });
  $('rvLast').addEventListener('click', () => { reviewToken++; goPly(R.fens.length - 1); });
  $('rvNewBtn').addEventListener('click', () => { reviewToken++; Engine.cancel('review'); R = null; showPanel('setup'); renderSetup(); });
  $('rvRematchBtn').addEventListener('click', () => { reviewToken++; Engine.cancel('review'); if (R) { cfg.bot = R.rec.bot; saveCfg(); } startGame(); });

  let pendingResume = false;
  enter.play = () => {
    Engine.boot();
    if (mode === 'setup') renderSetup();
    else if (mode === 'game' && G) { renderGame(); if (pendingResume) { pendingResume = false; nextTurn(); } }
  };

  // resume an unfinished game after a reload
  (function resume() {
    const cur = store.get('pawnup.play.cur', null);
    if (!cur || !BOT[cur.bot]) return;
    const g = new Chess();
    const fens = [g.fen()], sans = [];
    for (const u of cur.moves) { const m = g.move(mv(u)); if (!m) return; sans.push(m.san); fens.push(g.fen()); }
    G = { id: cur.id, date: cur.date, bot: cur.bot, you: cur.you, g, fens, moves: cur.moves.slice(), sans, over: null, live: cur.live || {}, hints: cur.hints || 0 };
    showPanel('game');
    pBoard.flip = G.you === 'b';
    $('overCard').hidden = true;
    say('Welcome back! Let’s keep going.');
    setCoach(null, 'Game resumed', '<p class="why">Your unfinished game is back where you left it.</p>');
    pendingResume = true;
  })();
  if (mode === 'setup') renderSetup();

  // ================= OPENINGS =================
  const O = { L: LESSONS[0], ply: 0, mode: 'learn', wrong: 0, token: 0, done: false };
  const oBoard = new Board($('oBoard'), {
    movable: () => (O.mode === 'practice' && !O.done && O.waiting ? O.L.side : null),
    onMove: (from, to, promo, dragged) => practiceMove(from, to, promo, dragged)
  });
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
    startGame(sans);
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

  // first view: the link's #section, else where you were last time
  const startView = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : store.get('pawnup.view', 'puzzles');
  showView(startView);
})();