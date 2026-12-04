(function () {
  // Tactic types, most specific first. A puzzle's type is the first one its Lichess themes match.
  const CATS = [
    ['mate1', 'Mate in 1', ['mateIn1'], 'Check every check. In a mate in one, one of your checks leaves the king with no escape square, no block and no capture.'],
    ['mate2', 'Mate in 2', ['mateIn2'], 'Use forcing moves. A check limits your opponent’s replies, so you can work out exactly what happens next.'],
    ['mate3', 'Mate in 3+', ['mateIn3', 'mateIn4', 'mateIn5'], 'Long mates are a chain of forcing moves. After each check, ask which squares the king still has, then take them away.'],
    ['doubleCheck', 'Double check', ['doubleCheck'], 'In a double check, two pieces give check at once. Blocking or capturing can’t stop both, so the king has to move.'],
    ['discovered', 'Discovered attack', ['discoveredAttack', 'discoveredCheck'], 'Moving one piece uncovers an attack from the piece behind it, so two things are attacked at once.'],
    ['fork', 'Fork', ['fork'], 'One piece attacks two targets at once, and your opponent can only save one. Knights and queens are the best forkers.'],
    ['pin', 'Pin', ['pin'], 'A pinned piece can’t move without exposing something more valuable behind it. Pile up on the pinned piece to win it.'],
    ['skewer', 'Skewer', ['skewer'], 'Attack a valuable piece along a line. When it steps away, you win the piece behind it.'],
    ['xray', 'X-ray attack', ['xRayAttack'], 'A piece can attack or defend through another piece on the same line. Count every attacker on a square, even hidden ones.'],
    ['trapped', 'Trapped piece', ['trappedPiece'], 'A piece with no safe squares is a target. Attack it and it has nowhere to run.'],
    ['removeDefender', 'Remove the defender', ['capturingDefender'], 'If a piece has only one guard, capture or chase away the guard first. Then the piece falls.'],
    ['deflection', 'Deflection', ['deflection'], 'Force a defender away from its job, like guarding a square or another piece, then exploit what it left behind.'],
    ['attraction', 'Attraction', ['attraction'], 'Lure an enemy piece, often the king, onto a bad square, usually with a sacrifice, so your next tactic works.'],
    ['interference', 'Clearance & interference', ['interference', 'clearance'], 'Open or block a line: move your own piece out of the way, or drop one between an enemy piece and what it defends.'],
    ['intermezzo', 'In-between move', ['intermezzo'], 'Before making the obvious recapture, look for an in-between move, like a check or a bigger threat, first.'],
    ['quiet', 'Quiet move', ['quietMove'], 'Not every winning move is a check or a capture. A calm move can set up a threat your opponent can’t meet.'],
    ['promotion', 'Pawn promotion', ['promotion', 'advancedPawn'], 'A pawn near the end is worth almost a queen. Clear its path, or use the threat of promotion to win material.'],
    ['defence', 'Defence', ['defensiveMove', 'equality'], 'Sometimes the best move saves you. Find your opponent’s threat first, then the only move that stops it.'],
    ['zugzwang', 'Zugzwang', ['zugzwang'], 'Every move your opponent has makes things worse for them. Sometimes the strongest move is the one that waits.'],
    ['hanging', 'Hanging piece', ['hangingPiece'], 'A piece that is undefended, or not defended enough, is free. Before every move, check what’s unprotected.'],
    ['sacrifice', 'Sacrifice', ['sacrifice'], 'Giving up material is fine when you get more back: checkmate, or bigger material a few moves later.'],
    ['endgame', 'Endgame', ['endgame'], 'With few pieces left, the king becomes a fighter and passed pawns are gold. Count moves carefully.'],
    ['other', 'Best move', [], 'Look at checks, captures and threats for both sides, then pick the most forcing move.']
  ];
  const CAT = Object.fromEntries(CATS.map(([k, label, themes, tip]) => [k, { label, themes, tip }]));
  const catOf = (themes) => (CATS.find(([, , keys]) => keys.some((t) => themes.includes(t))) || CATS[CATS.length - 1])[0];
  const PATTERNS = {
    backRankMate: 'Back-rank mate: the king is stuck on its home row behind its own pawns.',
    smotheredMate: 'Smothered mate: a knight mates a king boxed in by its own pieces.',
    anastasiaMate: 'Anastasia’s mate: a knight and a rook or queen trap the king on the edge.',
    arabianMate: 'Arabian mate: a rook and knight trap the king in the corner.',
    hookMate: 'Hook mate: rook, knight and pawn work together.',
    bodenMate: 'Boden’s mate: two bishops on crossing diagonals.',
    doubleBishopMate: 'Double-bishop mate: two bishops on neighbouring diagonals.',
    dovetailMate: 'Dovetail mate: the queen mates next to a king blocked by its own pieces.',
    epauletteMate: 'Epaulette mate: the king’s own pieces sit on both sides of it.',
    cornerMate: 'Corner mate: the king is stuck in the corner and a knight finishes it.',
    operaMate: 'Opera mate: a rook gives mate, protected by a bishop.',
    pillsburysMate: 'Pillsbury’s mate: a rook mates while a bishop cuts off the king.',
    morphysMate: 'Morphy’s mate: a bishop mates while a rook cuts off the king.',
    triangleMate: 'Triangle mate: queen and rook form a triangle around the king.',
    vukovicMate: 'Vuković mate: rook and knight, with the knight covering the escape squares.',
    killBoxMate: 'Kill-box mate: rook and queen trap the king in a 3×3 box.',
    swallowstailMate: 'Swallow’s-tail mate: a V-shaped pattern of escape squares, all covered.'
  };
  const NAMES = {
    mateIn1: 'Mate in 1', mateIn2: 'Mate in 2', mateIn3: 'Mate in 3', mateIn4: 'Mate in 4', mateIn5: 'Mate in 5+', fork: 'Fork', pin: 'Pin', skewer: 'Skewer',
    discoveredAttack: 'Discovered attack', discoveredCheck: 'Discovered check', doubleCheck: 'Double check', xRayAttack: 'X-ray', trappedPiece: 'Trapped piece',
    capturingDefender: 'Remove the defender', deflection: 'Deflection', attraction: 'Attraction', interference: 'Interference', clearance: 'Clearance',
    intermezzo: 'In-between move', quietMove: 'Quiet move', promotion: 'Promotion', advancedPawn: 'Advanced pawn', defensiveMove: 'Defensive move',
    equality: 'Save the game', zugzwang: 'Zugzwang', hangingPiece: 'Hanging piece', sacrifice: 'Sacrifice', kingsideAttack: 'Kingside attack',
    queensideAttack: 'Queenside attack', exposedKing: 'Exposed king', attackingF2F7: 'Attacking f2/f7', endgame: 'Endgame', rookEndgame: 'Rook endgame',
    pawnEndgame: 'Pawn endgame', bishopEndgame: 'Bishop endgame', knightEndgame: 'Knight endgame', queenEndgame: 'Queen endgame',
    queenRookEndgame: 'Queen & rook endgame', castling: 'Castling', enPassant: 'En passant'
  };
  for (const k in PATTERNS) NAMES[k] = PATTERNS[k].split(':')[0];

  // Real puzzles from the Lichess puzzle database (CC0), each played and rated by hundreds to thousands of people.
  // Entry: [id, position before the opponent's move, moves in UCI (the first is the opponent's), rating, themes, game]
  const PUZZLES = /*PUZZLES*/.map(([id, fen, moves, rating, themes, game], i) => {
    const t = themes ? themes.split(' ') : [];
    return { id, fen, moves: moves.split(' '), rating, themes: t, game, n: i + 1, cat: catOf(t) };
  });
  const BY_ID = Object.fromEntries(PUZZLES.map((p) => [p.id, p]));

  const FILES = 'abcdefgh';
  const ICON = {
    ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    bad: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    move: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    bulb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>'
  };
  const $ = (id) => document.getElementById(id);
  const uci = (m) => m.from + m.to + (m.promotion || '');
  const parseUci = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' });
  function goalOf(p) {
    const m = p.themes.find((t) => /^mateIn\d$/.test(t));
    if (m) { const n = +m.slice(6); return 'Find checkmate in ' + n + (n === 1 ? ' move.' : n === 5 ? '+ moves.' : ' moves.'); }
    if (p.cat === 'defence') return 'Find the move that saves your position.';
    const mine = p.moves.length / 2;
    return mine === 1 ? 'Find the best move.' : 'Find the best move. ' + mine + ' moves to find.';
  }

  // ---------- saved progress (this browser only) ----------
  const KEY = 'pawnup.v2';
  const fresh = () => ({ rating: 400, streak: 0, best: 0, solved: [], missed: [], history: [], filter: 'all', muted: false, played: 0, pieces: 'staunty', trail: [], pos: -1 });
  let S = fresh();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) S = Object.assign(fresh(), JSON.parse(raw));
    else {
      // carry rating and settings over from the first version's practice puzzles
      const old = JSON.parse(localStorage.getItem('pawnup.v1') || 'null');
      if (old) for (const k of ['rating', 'best', 'played', 'muted', 'pieces']) if (old[k] !== undefined) S[k] = old[k];
    }
  } catch (e) {}
  if (S.filter !== 'all' && !CAT[S.filter]) S.filter = 'all';
  const PIECE_SETS = {"staunty":{"name":"Staunty","by":"sadsnake1","lic":"CC BY-NC-SA 4.0"},"gioco":{"name":"Gioco","by":"sadsnake1","lic":"CC BY-NC-SA 4.0"},"maestro":{"name":"Maestro","by":"sadsnake1","lic":"CC BY-NC-SA 4.0"},"california":{"name":"California","by":"Jerry S.","lic":"CC BY-NC-SA 4.0"},"cardinal":{"name":"Cardinal","by":"sadsnake1","lic":"CC BY-NC-SA 4.0"},"chessnut":{"name":"Chessnut","by":"Alexis Luengas","lic":"Apache 2.0"},"cburnett":{"name":"Classic","by":"Colin M.L. Burnett","lic":"GPLv2+"}};
  if (!PIECE_SETS[S.pieces]) S.pieces = 'staunty';
  document.documentElement.dataset.pieces = S.pieces;
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };

  // ---------- sound ----------
  let ctx = null;
  function tone(freq, dur, type, vol, when) {
    if (S.muted) return;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      const t = ctx.currentTime + (when || 0);
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type || 'triangle'; o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(vol || 0.12, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch (e) {}
  }
  const sfx = window.PawnUp_sfx = {
    move: () => tone(220, 0.08, 'triangle', 0.16),
    capture: () => { tone(160, 0.1, 'square', 0.07); tone(120, 0.12, 'triangle', 0.12, 0.02); },
    good: () => { tone(660, 0.12, 'sine', 0.1); tone(880, 0.18, 'sine', 0.1, 0.1); },
    solved: () => { tone(523, 0.14, 'sine', 0.1); tone(659, 0.14, 'sine', 0.1, 0.1); tone(784, 0.26, 'sine', 0.11, 0.2); },
    bad: () => { tone(200, 0.16, 'sawtooth', 0.05); tone(150, 0.22, 'sawtooth', 0.05, 0.12); }
  };

  // ---------- puzzle state ----------
  let P = null, game = null, step = 0, player = 'w';
  let sel = null, targets = [], lastMove = null, marks = {}, hintSq = [];
  let phase = 'play';      // play | busy | done | shown
  let failed = false, hinted = false, practice = false, hintLevel = 0;
  let deltaTimer = null, loadToken = 0;
  // Right-click marks, like chess.com: click a square to highlight it, drag to draw an arrow.
  // Shift = green, Alt = blue, Ctrl = orange. A left click clears them.
  let annoSq = {}, annoArrows = {}, rdrag = null;
  const ANNO = {
    red: { sq: 'rgb(235, 97, 80)', ar: 'rgb(255, 170, 0)' },
    green: { sq: 'rgb(172, 206, 89)', ar: 'rgb(159, 207, 63)' },
    blue: { sq: 'rgb(82, 176, 220)', ar: 'rgb(72, 193, 249)' },
    orange: { sq: 'rgb(255, 170, 0)', ar: 'rgb(235, 97, 80)' }
  };
  const annoColor = (e) => e.shiftKey ? 'green' : e.altKey ? 'blue' : (e.ctrlKey || e.metaKey) ? 'orange' : 'red';
  function clearAnno() { annoSq = {}; annoArrows = {}; }
  function sqXY(sq) {
    const f = FILES.indexOf(sq[0]), r = +sq[1] - 1;
    const col = player === 'w' ? f : 7 - f, row = player === 'w' ? 7 - r : r;
    return [col + 0.5, row + 0.5];
  }
  function arrowShape(from, to, color, preview) {
    const [x1, y1] = sqXY(from), [x2, y2] = sqXY(to);
    const dx = x2 - x1, dy = y2 - y1;
    const knight = (Math.abs(dx) === 1 && Math.abs(dy) === 2) || (Math.abs(dx) === 2 && Math.abs(dy) === 1);
    // knight arrows bend: travel the long leg first, then the short one
    const pts = knight ? (Math.abs(dy) > Math.abs(dx) ? [[x1, y1], [x1, y2], [x2, y2]] : [[x1, y1], [x2, y1], [x2, y2]]) : [[x1, y1], [x2, y2]];
    const [px, py] = pts[pts.length - 2];
    const len = Math.hypot(x2 - px, y2 - py), ux = (x2 - px) / len, uy = (y2 - py) / len;
    const head = 0.42, half = 0.22, w = 0.17;
    const bx = x2 - ux * head, by = y2 - uy * head;
    const sx = pts[1][0] - pts[0][0], sy = pts[1][1] - pts[0][1], sl = Math.hypot(sx, sy);
    pts[0] = [x1 + (sx / sl) * 0.28, y1 + (sy / sl) * 0.28];
    pts[pts.length - 1] = [bx + ux * 0.01, by + uy * 0.01];
    const line = '<polyline points="' + pts.map((p) => p.join(',')).join(' ') + '" fill="none" stroke="' + color + '" stroke-width="' + w + '" stroke-linejoin="miter"/>';
    const tri = '<polygon fill="' + color + '" points="' + [[x2, y2], [bx - uy * half, by + ux * half], [bx + uy * half, by - ux * half]].map((p) => p.join(',')).join(' ') + '"/>';
    return '<g opacity="' + (preview ? 0.6 : 0.82) + '">' + line + tri + '</g>';
  }
  function drawArrows() {
    let svg = $('board').querySelector('.arrows');
    if (!svg) { $('board').insertAdjacentHTML('beforeend', '<svg class="arrows" viewBox="0 0 8 8" aria-hidden="true"></svg>'); svg = $('board').querySelector('.arrows'); }
    let html = Object.entries(annoArrows).map(([k, c]) => { const [a, b] = k.split('-'); return arrowShape(a, b, ANNO[c].ar, false); }).join('');
    if (rdrag && rdrag.to && rdrag.to !== rdrag.from) html += arrowShape(rdrag.from, rdrag.to, ANNO[rdrag.color].ar, true);
    svg.innerHTML = html;
  }

  function pickNext(avoid) {
    avoid = [].concat(avoid || []);
    const f = S.filter;
    const pool = f === 'all' ? PUZZLES : PUZZLES.filter((p) => p.cat === f);
    let cands = pool.filter((p) => !S.solved.includes(p.id) && !S.missed.includes(p.id) && !avoid.includes(p.id));
    if (!cands.length) cands = pool.filter((p) => S.missed.includes(p.id) && !avoid.includes(p.id));
    if (!cands.length) return null;
    // the puzzles closest to your rating (at least 20 of them, or all within 80 points)...
    cands.sort((a, b) => Math.abs(a.rating - S.rating) - Math.abs(b.rating - S.rating));
    const within = cands.filter((p) => Math.abs(p.rating - S.rating) <= 80);
    let near = within.length >= 20 ? within : cands.slice(0, 20);
    // ...preferring a different kind of tactic from the last few you saw
    if (f === 'all') {
      const recent = S.trail.slice(-5).map((id) => BY_ID[id] && BY_ID[id].cat);
      const fresh2 = near.filter((p) => !recent.includes(p.cat));
      if (fresh2.length) near = fresh2;
    }
    return near[Math.floor(Math.random() * near.length)];
  }

  function load(p, asPractice) {
    const token = ++loadToken;
    P = p; game = new Chess(p.fen); step = 1;
    player = game.turn() === 'w' ? 'b' : 'w';   // the first move is your opponent's; you play the other side
    sel = null; targets = []; lastMove = null; marks = {}; hintSq = []; clearAnno();
    phase = 'busy'; failed = false; hinted = false; hintLevel = 0; practice = !!asPractice;
    const side = player === 'w' ? 'White' : 'Black';
    $('turnChip').className = 'turn-chip ' + player;
    $('meDot').className = 'side-dot ' + player;
    $('oppDot').className = 'side-dot ' + (player === 'w' ? 'b' : 'w');
    $('turnChip').innerHTML = '<span class="pc ' + player + 'k"></span>';
    $('turnText').textContent = side + ' to move';
    $('goalText').textContent = S.filter === 'all' ? goalOf(p) : CAT[p.cat].label + ' · ' + goalOf(p);
    $('pzNum').textContent = 'Puzzle ' + p.n + ' · Rated ' + p.rating;
    const revisit = practice && !asPractice.retry;
    const note = practice ? (revisit ? 'Solve it again for practice. This try won’t change your rating.' : 'This try won’t change your rating.') : '';
    setFeedback('neutral', 'Watch your opponent’s move…', '');
    $('prevBtn').disabled = S.pos <= 0;
    syncButtons();
    render();
    // play the opponent's move that sets up the puzzle, like on chess.com
    setTimeout(() => {
      if (token !== loadToken) return;
      const mv = game.move(parseUci(p.moves[0])); game.undo();
      animate(mv.from, mv.to, () => {
        if (token !== loadToken) return;
        game.move(mv.san);
        lastMove = { from: mv.from, to: mv.to };
        (mv.captured ? sfx.capture : sfx.move)();
        phase = 'play';
        render();
        setFeedback('neutral', practice ? (revisit ? 'You’ve played this one' : 'Practice run') : 'Your move',
          (practice ? note + ' ' : '') + 'Your opponent played ' + mv.san + '.');
        syncButtons();
      });
    }, 550);
  }

  function finishAll() {
    P = null; phase = 'done';
    setFeedback('good', 'You finished every puzzle here!',
      '<p>Great work. Pick another filter, or reset your progress below to play them again. Your rating is kept.</p>');
    $('turnText').textContent = 'All done';
    $('goalText').textContent = 'Every puzzle in this set is solved.';
    syncButtons();
  }

  // ---------- rendering ----------
  function squares() {
    const out = [];
    for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
      const f = player === 'w' ? col : 7 - col;
      const r = player === 'w' ? 7 - row : row;
      out.push({ sq: FILES[f] + (r + 1), f, r, row, col });
    }
    return out;
  }
  function kingInCheckSq() {
    if (!game.in_check()) return null;
    const t = game.turn();
    for (const s of squares()) { const pc = game.get(s.sq); if (pc && pc.type === 'k' && pc.color === t) return s.sq; }
    return null;
  }
  function render() {
    const board = $('board');
    const chk = kingInCheckSq();
    const html = [];
    for (const s of squares()) {
      const light = (s.f + s.r) % 2 === 1;
      const cls = ['sq', light ? 'l' : 'd'];
      if (lastMove && (lastMove.from === s.sq || lastMove.to === s.sq)) cls.push('last');
      if (sel === s.sq) cls.push('sel');
      if (hintSq.includes(s.sq)) cls.push('hint');
      if (chk === s.sq) cls.push('check');
      const pc = game.get(s.sq);
      let inner = '';
      if (annoSq[s.sq]) inner += '<span class="mk" style="background:' + ANNO[annoSq[s.sq]].sq + '"></span>';
      if (s.col === 0) inner += '<span class="coord rk">' + (s.r + 1) + '</span>';
      if (s.row === 7) inner += '<span class="coord fl">' + FILES[s.f] + '</span>';
      if (targets.includes(s.sq)) inner += pc ? '<span class="ring"></span>' : '<span class="dot"></span>';
      if (pc) {
        inner += '<span class="pc ' + pc.color + pc.type + '" data-sq="' + s.sq + '">';
        if (marks[s.sq]) inner += '<span class="badge ' + marks[s.sq] + '">' + ICON[marks[s.sq]] + '</span>';
        inner += '</span>';
      }
      const label = s.sq + (pc ? ' ' + (pc.color === 'w' ? 'white ' : 'black ') + ({ k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' })[pc.type] : '');
      html.push('<div class="' + cls.join(' ') + '" data-sq="' + s.sq + '" role="gridcell" aria-label="' + label + '">' + inner + '</div>');
    }
    board.innerHTML = html.join('');
    drawArrows();
  }
  function sqEl(sq) { return $('board').querySelector('.sq[data-sq="' + sq + '"]'); }

  function animate(from, to, done) {
    const a = sqEl(from), b = sqEl(to);
    const pc = a && a.querySelector('.pc');
    if (!pc || !b || window.matchMedia('(prefers-reduced-motion: reduce)').matches) { done(); return; }
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    pc.style.zIndex = 20;
    pc.style.transform = 'translate(' + (rb.left - ra.left) + 'px,' + (rb.top - ra.top) + 'px)';
    setTimeout(done, 180);
  }

  // ---------- feedback panel ----------
  function setFeedback(kind, title, body) {
    const fb = $('feedback');
    fb.className = 'card feedback' + (kind === 'good' ? ' good' : kind === 'bad' ? ' bad' : '');
    $('fbIco').innerHTML = kind === 'good' ? ICON.ok : kind === 'bad' ? ICON.bad : kind === 'hint' ? ICON.bulb : kind === 'eye' ? ICON.eye : ICON.move;
    $('fbTitle').textContent = title;
    $('fbBody').innerHTML = body || '';
  }
  function explainBody() {
    // solution in normal notation, replayed from the start
    const g = new Chess(P.fen);
    const sans = P.moves.map((u) => { const m = g.move(parseUci(u)); return m ? m.san : u; });
    const mine = sans.slice(1).map((s, i) => (i % 2 === 0 ? '<b>' + s + '</b>' : s)).join('  ');
    const tags = [CAT[P.cat].label].concat(P.themes.filter((t) => NAMES[t] && NAMES[t] !== CAT[P.cat].label && !CAT[P.cat].themes.includes(t)).map((t) => NAMES[t]));
    const uniq = [...new Set(tags)].slice(0, 4);
    const pattern = P.themes.find((t) => PATTERNS[t]);
    const gameLink = P.game ? ' · <a href="https://lichess.org/' + P.game + '" target="_blank" rel="noopener">See the real game</a>' : '';
    return '<div class="tags">' + uniq.map((t) => '<span class="theme-tag">' + t + '</span>').join('') + '</div>'
      + '<p>' + CAT[P.cat].tip + '</p>'
      + (pattern ? '<p class="pattern">' + PATTERNS[pattern] + '</p>' : '')
      + '<div class="line">Opponent: ' + sans[0] + ' · Solution: ' + mine + gameLink + '</div>';
  }
  function syncButtons() {
    const playing = phase === 'play' || phase === 'busy';
    $('hintBtn').disabled = !P || !playing;
    $('solBtn').disabled = !P || !playing;
    $('retryBtn').disabled = !P || playing;
    $('skipBtn').hidden = !playing;
    $('nextBtn').hidden = playing;
    $('retryBtn').style.gridColumn = playing ? '' : '1 / -1';
    renderStats();
  }

  // ---------- rating ----------
  function expected(pr) { return 1 / (1 + Math.pow(10, (pr - S.rating) / 400)); }
  function showDelta(d) {
    const el = $('delta');
    el.textContent = d > 0 ? '+' + d : d < 0 ? '−' + Math.abs(d) : '±0';
    el.className = 'delta show ' + (d > 0 ? 'up' : d < 0 ? 'down' : 'flat');
    clearTimeout(deltaTimer);
    deltaTimer = setTimeout(() => { el.className = 'delta'; }, 4000);
  }
  function applyResult(kind) {
    // kind: ok | bad | help. Called once per puzzle.
    if (practice) return 0;
    const k = S.played < 15 ? 40 : 28;
    let d = 0;
    if (kind === 'ok') { d = Math.max(2, Math.round(k * (1 - expected(P.rating)))); S.streak++; S.best = Math.max(S.best, S.streak); }
    if (kind === 'bad') { d = -Math.max(2, Math.round(k * expected(P.rating))); S.streak = 0; }
    S.rating = Math.max(100, S.rating + d);
    S.played++;
    S.history.push(kind); S.history = S.history.slice(-24);
    if (kind === 'bad') { if (!S.missed.includes(P.id)) S.missed.push(P.id); }
    save(); showDelta(d); renderStats();
    return d;
  }
  function markSolved() {
    if (practice) return;
    if (!S.solved.includes(P.id)) S.solved.push(P.id);
    if (!failed) S.missed = S.missed.filter((x) => x !== P.id);
    save();
  }
  function renderStats() {
    $('ratingNum').textContent = S.rating;
    $('meRating').textContent = '(' + S.rating + ')';
    $('streakNum').textContent = S.streak;
    $('bestNum').textContent = S.best;
    $('solvedNum').textContent = S.solved.length + '/' + PUZZLES.length;
    $('history').innerHTML = S.history.map((h) => '<i class="' + h + '" title="' + (h === 'ok' ? 'Solved' : h === 'bad' ? 'Missed' : 'Solved with a hint') + '"></i>').join('');
    $('countText').textContent = PUZZLES.length.toLocaleString() + ' puzzles from real games · rated 400–1500';
    $('soundLabel').textContent = S.muted ? 'Sound off' : 'Sound on';
    $('soundBtn').setAttribute('aria-pressed', String(!S.muted));
    $('soundWave').style.display = S.muted ? 'none' : '';
    document.querySelectorAll('#sets .set-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pieces === S.pieces)));
    const ps = PIECE_SETS[S.pieces];
    $('pieceCredit').textContent = 'Pieces: ' + ps.name + ' by ' + ps.by + ', ' + ps.lic;
    $('themeSel').value = S.filter;
  }

  // ---------- moves ----------
  function expectedMove() {
    const u = P.moves[step];
    if (!u) return null;
    const m = game.move(parseUci(u)); if (m) game.undo();
    return m;
  }
  function select(sq) {
    sel = sq;
    targets = game.moves({ square: sq, verbose: true }).map((m) => m.to);
    render();
  }
  function clearSel() { sel = null; targets = []; render(); }

  function tryMove(from, to, skipAnim) {
    if (phase !== 'play') return;
    const test = game.move({ from, to, promotion: 'q' });
    if (!test) { clearSel(); return; }
    game.undo();
    const exp = expectedMove();
    phase = 'busy'; sel = null; targets = []; hintSq = [];
    const go = () => {
      const prevLast = lastMove;
      const mv = game.move({ from, to, promotion: 'q' });
      lastMove = { from, to };
      (mv.captured ? sfx.capture : sfx.move)();
      judge(mv, exp, prevLast);
    };
    if (skipAnim) go(); else { render(); animate(from, to, go); }
  }

  function judge(mv, exp, prevLast) {
    // Lichess solutions are "only moves": play the listed move, or any move that checkmates.
    const mate = game.in_checkmate();
    const lastStep = step >= P.moves.length - 1;
    const correct = mate || uci(mv) === P.moves[step];
    if (correct) {
      marks = {}; marks[mv.to] = 'ok';
      render();
      if (mate || lastStep) return solved();
      sfx.good();
      setFeedback('good', 'Best move! Keep going.', '');
      const token = loadToken;
      setTimeout(() => { if (token === loadToken) reply(); }, 520);
    } else {
      marks = {}; marks[mv.to] = 'bad';
      render(); sfx.bad();
      let d = null;
      if (!failed && !hinted) { failed = true; d = applyResult('bad'); }
      else failed = true;
      const msg = d !== null && !practice ? 'Rating ' + (d < 0 ? '−' + Math.abs(d) : '±0') + '. Look again: checks, captures, threats.' : 'Look again: checks, captures, threats.';
      setFeedback('bad', 'Not quite. Try again.', '<p>' + msg + '</p>');
      const token = loadToken;
      setTimeout(() => {
        if (token !== loadToken) return;
        game.undo(); lastMove = prevLast; marks = {}; phase = 'play'; render(); syncButtons();
      }, 900);
    }
  }

  function reply() {
    const r = P.moves[step + 1];
    const mv = r ? game.move(parseUci(r)) : null;
    if (!mv) return solved();
    game.undo();
    marks = {}; render();
    const token = loadToken;
    animate(mv.from, mv.to, () => {
      if (token !== loadToken) return;
      game.move(mv.san);
      lastMove = { from: mv.from, to: mv.to };
      (mv.captured ? sfx.capture : sfx.move)();
      step += 2;
      hintLevel = 0;
      phase = 'play';
      render();
      setFeedback('neutral', 'Opponent played ' + mv.san + '. Your move.', '');
      syncButtons();
    });
  }

  function solved() {
    phase = 'done';
    markSolved();
    let title = 'Solved!';
    if (!failed && !hinted) { const d = applyResult('ok'); title = practice ? 'Solved!' : 'Solved! Rating +' + d; }
    else if (!failed && hinted) { applyResult('help'); title = practice ? 'Solved!' : 'Solved with a hint'; }
    else if (failed) title = 'Solved on a later try';
    sfx.solved();
    setFeedback('good', title, explainBody());
    syncButtons();
  }

  function showSolution() {
    if (!P || (phase !== 'play')) return;
    if (!failed && !hinted) applyResult('bad');
    else if (!failed && hinted && !practice) { S.missed.includes(P.id) || S.missed.push(P.id); save(); }
    failed = true;
    phase = 'shown';
    game = new Chess(P.fen);
    const setup = game.move(parseUci(P.moves[0]));
    step = 1; lastMove = { from: setup.from, to: setup.to }; marks = {}; hintSq = []; sel = null; targets = [];
    render(); syncButtons();
    setFeedback('eye', 'Watch the solution', '');
    let i = 1;
    const token = loadToken;
    const playNext = () => {
      if (token !== loadToken) return;
      if (i >= P.moves.length) { setFeedback('eye', 'Here’s how it works', explainBody()); syncButtons(); return; }
      const mv = game.move(parseUci(P.moves[i])); game.undo();
      animate(mv.from, mv.to, () => {
        if (token !== loadToken) return;
        game.move(mv.san); lastMove = { from: mv.from, to: mv.to };
        (mv.captured ? sfx.capture : sfx.move)();
        render(); i++; setTimeout(playNext, 750);
      });
    };
    setTimeout(playNext, 500);
  }

  function hint() {
    if (phase !== 'play') return;
    const exp = expectedMove();
    if (!exp) return;
    if (!hinted && !failed) hinted = true;
    hintLevel = Math.min(2, hintLevel + 1);
    hintSq = hintLevel === 1 ? [exp.from] : [exp.from, exp.to];
    render();
    const names = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
    setFeedback('hint', hintLevel === 1 ? 'Move your ' + names[exp.piece] + '.' : 'Move it to ' + exp.to + '.',
      '<p>' + (hintLevel === 1 ? 'Tap Hint again to see where it goes.' : 'Now make the move on the board.') + (practice || failed ? '' : ' Your rating won’t change for this one.') + '</p>');
  }

  // ---------- pointer input (tap-tap and drag) ----------
  const boardEl = $('board');
  let drag = null;
  function sqFromPoint(x, y) {
    const r = boardEl.getBoundingClientRect();
    const col = Math.floor((x - r.left) / (r.width / 8));
    const row = Math.floor((y - r.top) / (r.height / 8));
    if (col < 0 || col > 7 || row < 0 || row > 7) return null;
    const f = player === 'w' ? col : 7 - col;
    const rk = player === 'w' ? 7 - row : row;
    return FILES[f] + (rk + 1);
  }
  boardEl.addEventListener('contextmenu', (e) => e.preventDefault());
  boardEl.addEventListener('pointerdown', (e) => {
    if (e.button === 2) {
      const sq = sqFromPoint(e.clientX, e.clientY);
      if (!sq) return;
      e.preventDefault();
      rdrag = { from: sq, to: sq, color: annoColor(e) };
      try { boardEl.setPointerCapture(e.pointerId); } catch (err) {}
      if (sel) { sel = null; targets = []; render(); }
      return;
    }
    if (e.button === 0 && (Object.keys(annoSq).length || Object.keys(annoArrows).length)) { clearAnno(); render(); }
  });
  boardEl.addEventListener('pointermove', (e) => {
    if (!rdrag) return;
    const sq = sqFromPoint(e.clientX, e.clientY);
    if (sq && sq !== rdrag.to) { rdrag.to = sq; drawArrows(); }
  });
  boardEl.addEventListener('pointerup', (e) => {
    if (!rdrag || e.button !== 2) return;
    const d = rdrag; rdrag = null;
    const to = sqFromPoint(e.clientX, e.clientY) || d.to;
    if (to === d.from) {
      if (annoSq[to] === d.color) delete annoSq[to]; else annoSq[to] = d.color;
    } else {
      const k = d.from + '-' + to;
      if (annoArrows[k] === d.color) delete annoArrows[k]; else annoArrows[k] = d.color;
    }
    render();
  });
  boardEl.addEventListener('pointerdown', (e) => {
    if (!P || phase !== 'play' || game.turn() !== player) return;
    if (e.button !== undefined && e.button !== 0) return;
    const sq = sqFromPoint(e.clientX, e.clientY);
    if (!sq) return;
    e.preventDefault();
    if (sel && targets.includes(sq)) { tryMove(sel, sq); return; }
    const pc = game.get(sq);
    if (pc && pc.color === player) {
      const wasSel = sel === sq;
      select(sq);
      const el = sqEl(sq).querySelector('.pc');
      const ghost = el.cloneNode(true);
      ghost.classList.add('ghost');
      const box = el.getBoundingClientRect();
      ghost.style.width = box.width + 'px'; ghost.style.height = box.height + 'px';
      ghost.style.left = e.clientX + 'px'; ghost.style.top = e.clientY + 'px';
      ghost.hidden = true;
      document.body.appendChild(ghost);
      drag = { from: sq, ghost, x: e.clientX, y: e.clientY, moved: false, wasSel };
      try { boardEl.setPointerCapture(e.pointerId); } catch (err) {}
    } else {
      clearSel();
    }
  });
  boardEl.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5) {
      drag.moved = true; drag.ghost.hidden = false;
      const el = sqEl(drag.from) && sqEl(drag.from).querySelector('.pc');
      if (el) el.classList.add('lifted');
    }
    if (drag.moved) {
      drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = e.clientY + 'px';
      const over = sqFromPoint(e.clientX, e.clientY);
      if (over !== drag.over) {
        const prev = drag.over && sqEl(drag.over); if (prev) prev.classList.remove('over');
        drag.over = over;
        const cur = over && targets.includes(over) && sqEl(over); if (cur) cur.classList.add('over');
      }
    }
  });
  const endDrag = (e, cancel) => {
    if (!drag) return;
    const d = drag; drag = null;
    d.ghost.remove();
    if (cancel) { render(); return; }
    const to = sqFromPoint(e.clientX, e.clientY);
    if (d.moved) {
      if (to && to !== d.from && targets.includes(to)) tryMove(d.from, to, true);
      else render();
    } else if (d.wasSel) {
      clearSel();
    }
  };
  boardEl.addEventListener('pointerup', (e) => endDrag(e, false));
  boardEl.addEventListener('pointercancel', (e) => endDrag(e, true));

  // ---------- buttons ----------
  const rated = (id) => S.solved.includes(id) || S.missed.includes(id);
  function open(id) {
    const p = PUZZLES.find((x) => x.id === id);
    if (p) load(p, rated(id) ? { retry: false } : false);
  }
  function next() {
    if (S.pos < S.trail.length - 1) { S.pos++; save(); open(S.trail[S.pos]); return; }
    const n = pickNext(S.trail.concat(P ? [P.id] : [])) || pickNext(P && P.id);
    if (!n) { finishAll(); $('prevBtn').disabled = S.pos < 0 || !S.trail.length; return; }
    S.trail.push(n.id);
    if (S.trail.length > 100) S.trail = S.trail.slice(-100);
    S.pos = S.trail.length - 1;
    save(); load(n);
  }
  function back() {
    if (phase === 'busy') return;
    // from the "all done" screen, step back onto the last puzzle in the trail
    if (!P && S.trail.length) { S.pos = S.trail.length - 1; open(S.trail[S.pos]); return; }
    if (S.pos <= 0) return;
    S.pos--; save(); open(S.trail[S.pos]);
  }
  $('prevBtn').addEventListener('click', back);
  $('fwdBtn').addEventListener('click', () => { if (phase !== 'busy') next(); });
  $('nextBtn').addEventListener('click', next);
  $('skipBtn').addEventListener('click', () => { if (phase === 'play') next(); });
  $('hintBtn').addEventListener('click', hint);
  $('solBtn').addEventListener('click', showSolution);
  $('retryBtn').addEventListener('click', () => { if (P) load(P, { retry: true }); });
  $('soundBtn').addEventListener('click', () => { S.muted = !S.muted; save(); renderStats(); if (!S.muted) sfx.move(); });
  $('sets').addEventListener('click', (e) => {
    const b = e.target.closest('.set-btn'); if (!b) return;
    S.pieces = b.dataset.pieces; document.documentElement.dataset.pieces = S.pieces;
    save(); renderStats();
  });
  // theme picker: "Mixed" plus every tactic type, with how many puzzles each has
  $('themeSel').innerHTML = '<option value="all">Mixed (recommended)</option>' + CATS.map(([k, label]) => {
    const n = PUZZLES.filter((p) => p.cat === k).length;
    return n ? '<option value="' + k + '">' + label + ' (' + n + ')</option>' : '';
  }).join('');
  $('themeSel').addEventListener('change', () => {
    S.filter = $('themeSel').value; save(); renderStats();
    // jump straight to a puzzle of the chosen type, adding it to your history
    if (phase === 'busy') return;
    S.pos = S.trail.length - 1;
    const fits = P && (S.filter === 'all' || P.cat === S.filter);
    if (!fits || phase === 'done' || phase === 'shown') next();
  });
  function resetUI() {
    $('resetWrap').innerHTML = '<button class="linkish" id="resetBtn" type="button">Reset progress</button>';
    $('resetBtn').addEventListener('click', () => {
      $('resetWrap').innerHTML = '<span class="confirm">Start over at 400? <button class="btn" id="resetYes" type="button">Reset</button><button class="btn" id="resetNo" type="button">Cancel</button></span>';
      $('resetYes').addEventListener('click', () => { const m = S.muted, pcs = S.pieces; S = fresh(); S.muted = m; S.pieces = pcs; save(); resetUI(); showDelta(0); next(); });
      $('resetNo').addEventListener('click', resetUI);
    });
  }
  resetUI();
  document.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input,textarea')) return;
    if (document.body.dataset.view && document.body.dataset.view !== 'puzzles') return;
    if ((e.key === 'Enter' || e.key === 'ArrowRight') && !$('nextBtn').hidden) { e.preventDefault(); next(); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
    if (e.key === 'h' || e.key === 'H') hint();
  });

  if (typeof Chess === 'undefined') {
    setFeedback('bad', 'The chess engine didn’t load', '<p>Check your internet connection and reload the page.</p>');
    return;
  }
  renderStats();
  S.pos = S.trail.length - 1;
  if (S.pos >= 0 && !rated(S.trail[S.pos])) open(S.trail[S.pos]); else next();
})();