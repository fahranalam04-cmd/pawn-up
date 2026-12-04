// Pure puzzle logic, no DOM: tactic types and teaching blurbs, dataset decoding, the variety picker
// (deficit-weighted sampling with cooldowns), Leitner review, the daily pick and query().
// Node can require() this file (src/tools/puzzle-test.js and make-puzzles.js do); in the page it sets PU.pz.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.PU = root.PU || {}; root.PU.pz = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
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
  // Lichess themes that name a tactic or mate pattern (used for theme mastery; phase and length tags are not tactics)
  const TACTIC = new Set([].concat(...CATS.filter(([k]) => k !== 'endgame').map((c) => c[2]), Object.keys(PATTERNS),
    ['kingsideAttack', 'queensideAttack', 'exposedKing', 'attackingF2F7']));
  const tacticsOf = (themes) => themes.filter((t) => TACTIC.has(t));
  // a theme name from outside (Learn, saved filters) may be a Lichess theme or one of our type keys; both work
  const chipOf = (t) => (CAT[t] ? t : PATTERNS[t] ? t : ((CATS.find((c) => c[2].includes(t)) || [t])[0]));
  const labelOf = (t) => (CAT[t] ? CAT[t].label : NAMES[t] || t);
  const tipOf = (t) => (CAT[t] ? CAT[t].tip : PATTERNS[t] ? PATTERNS[t] : CAT[chipOf(t)] ? CAT[chipOf(t)].tip : '');
  function matches(p, t) {
    if (p.themes.includes(t)) return true;
    const c = CAT[t];
    if (!c) return false;
    return c.themes.length ? c.themes.some((x) => p.themes.includes(x)) : p.cat === t;
  }
  const matchesAny = (p, list) => list.some((t) => matches(p, t));

  // ---------- dataset ----------
  // v3 (make-puzzles.js): { v:3, t:[theme names], p:[[id, fen, uciMoves, rating, themeCodes, gameId]] }; each character of
  // themeCodes indexes ALPHA, and ALPHA[i] is theme t[i]. Older builds shipped [id, fen, moves, rating, 'themes', 'game/colour#ply'].
  const ALPHA = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!#$%&()*+,-./:;<=>?@[]^_`{|}~';
  const lenOf = (themes, moves) => (['oneMove', 'short', 'long', 'veryLong'].find((t) => themes.includes(t)) ||
    ['', 'oneMove', 'short', 'long'][moves.length >> 1] || 'veryLong');
  const phaseOf = (themes) => (themes.includes('opening') ? 'opening' : themes.includes('endgame') ? (themes.includes('pawnEndgame') ? 'pawn' : 'endgame') : 'middlegame');
  function make(id, fen, moves, rating, themes, game, i) {
    const mv = moves.split(' ');
    return {
      id, fen, moves: mv, rating, themes, game, n: i + 1, cat: catOf(themes), phase: phaseOf(themes), len: lenOf(themes, mv),
      side: fen.split(' ')[1] === 'w' ? 'b' : 'w'   // the first move is your opponent's; you play the other side
    };
  }
  function decode(data) {
    if (Array.isArray(data)) return data.map(([id, fen, moves, rating, themes, game], i) => make(id, fen, moves, rating, themes ? themes.split(' ') : [], game, i));
    const T = data.t;
    return data.p.map(([id, fen, moves, rating, codes, game], i) => make(id, fen, moves, rating, [...codes].map((c) => T[ALPHA.indexOf(c)]), game, i));
  }
  // https://lichess.org/<game>/<colour>#<ply>: the colour and ply follow from the FEN, so v3 stores only the 8-letter game id
  function gameUrl(p) {
    if (!p.game) return '';
    if (p.game.includes('/')) return 'https://lichess.org/' + p.game;
    const f = p.fen.split(' ');
    return 'https://lichess.org/' + p.game + '/' + (f[1] === 'w' ? 'white' : 'black') + '#' + (2 * (+f[5] - 1) + (f[1] === 'b' ? 1 : 0) + 1);
  }
  // the piece type on a square of a FEN (lower case), e.g. pieceAt(fen, 'e4') -> 'n'
  function pieceAt(fen, sq) {
    const row = fen.split(' ')[0].split('/')[8 - +sq[1]];
    let f = 0;
    const want = sq.charCodeAt(0) - 97;
    for (const ch of row) {
      if (ch >= '1' && ch <= '8') { f += +ch; continue; }
      if (f === want) return ch.toLowerCase();
      f++;
    }
    return '';
  }
  // which piece makes your first move (the opponent's setup move never moves one of yours)
  const pieceOf = (p) => (p.piece !== undefined ? p.piece : (p.piece = p.moves[1] ? pieceAt(p.fen, p.moves[1].slice(0, 2)) : ''));

  // ---------- the variety picker (research/puzzles.md section 2) ----------
  // Soft targets per 100 served puzzles. Phase: opening 20, middlegame 50, endgame 30 of which pawn endgames at most 5.
  const PHASE_T = { opening: 0.2, middlegame: 0.5, endgame: 0.25, pawn: 0.05 };
  const LEN_T = { oneMove: 0.25, short: 0.55, long: 0.2, veryLong: 0 };
  // motif shares: mates 25, hanging 20, fork 15, pin 10, skewer 5, discovered 5, remove-defender/trapped/deflection 10, advanced 5, wildcards 5
  const CAT_T = {
    mate1: 0.11, mate2: 0.1, mate3: 0.04, doubleCheck: 0.01, discovered: 0.04, fork: 0.15, pin: 0.1, skewer: 0.05, xray: 0.01, trapped: 0.035,
    removeDefender: 0.03, deflection: 0.035, attraction: 0.015, interference: 0.01, intermezzo: 0.01, quiet: 0.015, promotion: 0.025, defence: 0.01,
    zugzwang: 0, hanging: 0.17, sacrifice: 0.01, endgame: 0.015, other: 0.03
  };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  // named tactics a beginner sees too few of at the bottom of the scale (see the variety stretch in pick)
  const STRETCH = new Set(['fork', 'pin', 'skewer', 'hanging', 'discovered', 'doubleCheck', 'trapped', 'removeDefender', 'deflection', 'attraction', 'xray']);
  // deficit factor: under-served categories rise, over-served ones sink (target share / recent share, clamped to 0.3-3)
  // Categories in `caps` are ceilings, not targets: they can sink but are never boosted (pawn endgames).
  function deficit(recent, key, targets, caps) {
    const n = recent.length, cnt = {};
    for (const p of recent) cnt[p[key]] = (cnt[p[key]] || 0) + 1;
    return (v) => {
      const t = targets[v] || 0;
      if (!t) return 0.3;
      const actual = ((cnt[v] || 0) + 2 * t) / (n + 2);
      return clamp(t / actual, 0.3, caps && caps.includes(v) ? 1 : 3);
    };
  }
  const runOf = (recent, f) => {
    if (recent.length < 3) return null;
    const last = recent.slice(-3).map(f);
    return last.every((x) => x === last[0]) ? last[0] : null;
  };
  // A seeded generator, so Node tests are repeatable; the page passes Math.random.
  function rng32(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function windowsFor(R, missRun) {
    const W = [[R - 150, R + 100], [R - 250, R + 150], [R - 400, R + 250], [-1e9, 1e9]];
    // three misses in a row: serve something easy (about R-300) to rebuild confidence
    return missRun >= 3 ? [[R - 450, R - 200], [R - 600, R - 100]].concat(W) : W;
  }
  /**
   * pick(opts) -> puzzle or null. Pure apart from opts.rng.
   * opts: pool (puzzles), rating, seen(id)->bool, avoid (Set of ids), recent (last served puzzles, oldest first),
   *       weak (Set of type keys or Lichess themes to boost x1.5), missRun, rng, windows ([[lo,hi],...]),
   *       mix: { phase, cat, len } (true = deficit-weight that dimension), cooldown (false = no hard cooldowns), minPool (20)
   */
  function pick(o) {
    const R = o.rating, rng = o.rng || Math.random, avoid = o.avoid || new Set(), seen = o.seen || (() => false);
    const recent = (o.recent || []).filter(Boolean).slice(-30);
    const minPool = o.minPool || 20;
    const wins = o.windows || windowsFor(R, o.missRun || 0);
    const mix = o.mix || { phase: true, cat: true, len: true };
    const weak = o.weak || new Set();
    let cands = null;
    // first unseen puzzles; if there are none anywhere, seen ones are allowed back
    for (const allowSeen of [false, true]) {
      let best = [];
      for (const [lo, hi] of wins) {
        const c = o.pool.filter((p) => p.rating >= lo && p.rating <= hi && !avoid.has(p.id) && (allowSeen || !seen(p.id)));
        if (c.length >= minPool) { best = c; break; }
        if (c.length > best.length) best = c;
      }
      if (best.length) { cands = best; break; }
    }
    if (!cands) return null;
    // Variety stretch: Lichess has almost nothing but mates under ~550. When under a third of the window is named tactics
    // (forks, pins, hanging pieces...), those from up to 150 points above the window may join, weighted down fast
    // (x0.3 at +100) and capped at a quarter of the draw, so the success rate stays high.
    const hi = wins[0][1], stretch = {};
    if (o.stretch !== false && !(o.missRun >= 3) && !o.windows && cands.filter((p) => STRETCH.has(p.cat)).length < cands.length / 3) {
      const ids = new Set(cands.map((p) => p.id));
      cands = cands.slice();
      for (const p of o.pool) {
        if (p.rating > hi && p.rating <= hi + 150 && STRETCH.has(p.cat) && p.phase !== 'pawn' && !ids.has(p.id) && !avoid.has(p.id) && !seen(p.id)) {
          const x = (p.rating - hi) / 90;
          stretch[p.id] = Math.exp(-x * x);
          cands.push(p);
        }
      }
    }
    // hard cooldowns, dropped in order (piece run, side run, motif) while the pool is under minPool; the phase run goes last
    if (o.cooldown !== false && recent.length) {
      const lastCats = recent.slice(-3).map((p) => p.cat);
      const phaseRun = runOf(recent, (p) => p.phase), sideRun = runOf(recent, (p) => p.side), pieceRun = runOf(recent, pieceOf);
      const rules = [
        (p) => phaseRun === null || p.phase !== phaseRun,
        (p) => !lastCats.includes(p.cat),
        (p) => sideRun === null || p.side !== sideRun,
        (p) => pieceRun === null || pieceOf(p) !== pieceRun
      ];
      for (let k = rules.length; k > 0; k--) {
        const active = rules.slice(0, k);
        const c = cands.filter((p) => active.every((f) => f(p)));
        if (c.length >= Math.min(minPool, cands.length) || k === 1) { if (c.length) cands = c; break; }
      }
    }
    const len = R >= 800 ? Object.assign({}, LEN_T, { veryLong: 0.05, short: 0.5 }) : LEN_T;
    const fP = mix.phase ? deficit(recent, 'phase', PHASE_T, ['pawn']) : () => 1;
    const fC = mix.cat ? deficit(recent, 'cat', CAT_T) : () => 1;
    const fL = mix.len ? deficit(recent, 'len', len) : () => 1;
    const centre = R - 25;
    let total = 0, extra = 0;
    const w = cands.map((p) => {
      const d = (p.rating - centre) / 90;
      let x = fP(p.phase) * fC(p.cat) * fL(p.len) * (stretch[p.id] || (0.55 + 0.45 * Math.exp(-d * d / 2)));
      // pawn endgames are a ceiling (5%); the phase-run cooldown would otherwise push them up whenever middlegames run
      if (p.phase === 'pawn' && mix.phase) x *= 0.55;
      if (weak.size && (weak.has(p.cat) || p.themes.some((t) => weak.has(t)))) x *= 1.5;
      if (stretch[p.id]) extra += x; else total += x;
      return x;
    });
    if (extra > total / 3) {   // stretch puzzles: at most a quarter of the weight
      const f = total / 3 / extra;
      cands.forEach((p, i) => { if (stretch[p.id]) w[i] *= f; });
      extra = total / 3;
    }
    total += extra;
    let r = rng() * total;
    for (let i = 0; i < cands.length; i++) { r -= w[i]; if (r <= 0) return cands[i]; }
    return cands[cands.length - 1];
  }
  // Themed practice: interleave the chosen themes (the least-served of them recently goes next), unrated, wider window.
  function pickPractice(o) {
    const themes = o.themes || [];
    const recent = (o.recent || []).filter(Boolean).slice(-12);
    const rng = o.rng || Math.random;
    const R = o.rating;
    const order = themes.map((t) => [t, recent.filter((p) => matches(p, t)).length + rng() * 0.5]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
    const windows = [[R - 250, R + 200], [R - 400, R + 300]];
    const avoid = o.avoid || new Set(), seen = o.seen || (() => false);
    // a thin theme: rather than anything up to 2000, take the 40 closest to your rating
    const nearest = (pool) => {
      const c = pool.filter((p) => !avoid.has(p.id)), u = c.filter((p) => !seen(p.id));
      return (u.length ? u : c).sort((a, b) => Math.abs(a.rating - R) - Math.abs(b.rating - R)).slice(0, 40);
    };
    for (const t of order.length ? order : [null]) {
      const pool = t ? o.pool.filter((p) => matches(p, t)) : o.pool;
      const opts = Object.assign({}, o, { pool, windows, recent, mix: { phase: true, cat: false, len: true }, minPool: 8, weak: null });
      const inWin = pool.filter((p) => p.rating >= R - 400 && p.rating <= R + 300 && !avoid.has(p.id)).length;
      const p = inWin >= 8 ? pick(opts) : pick(Object.assign(opts, { pool: nearest(pool), windows: [[-1e9, 1e9]], minPool: 1 }));
      if (p) return p;
    }
    return null;
  }
  // Rush: start well below your rating and climb 30 points a puzzle.
  const rushTarget = (R, k) => Math.min(2000, Math.max(300, R - 350) + 30 * k);
  function pickRush(o) {
    const t = rushTarget(o.rating, o.k || 0);
    return pick(Object.assign({}, o, { windows: [[t - 60, t + 60], [t - 150, t + 150], [-1e9, 1e9]], mix: { phase: true, cat: true, len: false }, minPool: 10 }));
  }

  // ---------- rating (Elo-style, gentle for a beginner) ----------
  // The first PROVISIONAL rated puzzles move the rating less: a miss costs at most 8, a solve gains at most 12.
  // After that a miss costs at most 12 and a solve gains at most 16. Same expected-score formula throughout.
  const PROVISIONAL = 20;
  const RATING_CAPS = { prov: { gain: 12, loss: 8, kGain: 24, kLoss: 16 }, full: { gain: 16, loss: 12, kGain: 24, kLoss: 24 } };
  // kind 'ok' (solved first try) or 'bad' (miss or Solution); `played` = rated puzzles finished so far. Returns the signed change.
  function ratingDelta(rating, puzzleRating, played, kind) {
    const c = played < PROVISIONAL ? RATING_CAPS.prov : RATING_CAPS.full;
    const e = 1 / (1 + Math.pow(10, (puzzleRating - rating) / 400));   // expected score
    if (kind === 'ok') return clamp(Math.round(c.kGain * (1 - e)), 2, c.gain);
    if (kind === 'bad') return -clamp(Math.round(c.kLoss * e), 1, c.loss);
    return 0;
  }
  // a piece count from a FEN (kings and pawns included)
  const pieceCount = (fen) => (fen.split(' ')[0].match(/[a-zA-Z]/g) || []).length;

  // ---------- daily puzzle: the same for everyone on a given date ----------
  function fnv1a(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }
  let dailyPool = null;
  function daily(pool, dateKey) {
    if (!dailyPool || dailyPool.src !== pool) {
      const list = pool.filter((p) => p.rating >= 600 && p.rating <= 1300 && p.phase !== 'pawn' && !['other', 'endgame', 'zugzwang', 'defence'].includes(p.cat))
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      dailyPool = { src: pool, list };
    }
    const L = dailyPool.list;
    // FNV-1a alone barely changes between neighbouring dates, so mix it (murmur3 finaliser) before taking the index
    let h = fnv1a('pawnup-daily:' + dateKey);
    h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
    return L.length ? L[(h >>> 0) % L.length] : null;
  }

  // ---------- dates (local calendar days) ----------
  const pad = (n) => (n < 10 ? '0' : '') + n;
  const dayKey = (d) => { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const dayNum = (key) => { const [y, m, d] = key.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
  const keyOfNum = (n) => { const d = new Date(n * 864e5); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()); };

  // ---------- Leitner review of misses ----------
  // queue: { id: [box, dueDay] }. A miss goes to box 0 (due now). Solving it cleanly moves it up a box:
  // box 1 = in 1 day, 2 = 3 days, 3 = 7 days, 4 = 21 days, then it retires. Any miss on review sends it back to box 0.
  const BOX_DAYS = [0, 1, 3, 7, 21];
  const REVIEW_CAP = 15;
  function reviewMiss(q, id, today) { q[id] = [0, today]; return q; }
  function reviewResult(q, id, clean, today) {
    const e = q[id];
    if (!e) return q;
    if (!clean) { q[id] = [0, today]; return q; }
    const box = e[0] + 1;
    if (box >= BOX_DAYS.length) delete q[id];
    else q[id] = [box, today + BOX_DAYS[box]];
    return q;
  }
  // ids due today or earlier, oldest first; `known` filters out ids the current puzzle set no longer has
  function dueList(q, today, known) {
    return Object.keys(q).filter((id) => q[id][1] <= today && (!known || known(id))).sort((a, b) => q[a][1] - q[b][1] || q[a][0] - q[b][0]);
  }
  // next review: the first due one that wasn't among the last 4 reviewed, if there is one
  function reviewPick(q, today, recentIds, known) {
    const due = dueList(q, today, known);
    const recent = new Set((recentIds || []).slice(-4));
    return due.find((id) => !recent.has(id)) || due[0] || null;
  }
  // old saves had a plain list of missed puzzles: spread them over the coming days, 15 a day, newest first
  function reviewImport(q, ids, today) {
    ids.slice().reverse().forEach((id, i) => { if (!q[id]) q[id] = [0, today + Math.floor(i / REVIEW_CAP)]; });
    return q;
  }

  // ---------- query (for Learn and others) ----------
  function query(pool, o, seen) {
    o = o || {};
    const themes = (o.themes || []).filter(Boolean);
    let list = pool.filter((p) => (!themes.length || matchesAny(p, themes)) &&
      (o.minRating == null || p.rating >= o.minRating) && (o.maxRating == null || p.rating <= o.maxRating) &&
      (!o.phase || p.phase === o.phase || (o.phase === 'endgame' && p.phase === 'pawn')) && (!o.excludeSeen || !seen || !seen(p.id)));
    if (o.limit && list.length > o.limit) {
      const rng = o.rng || Math.random;
      list = list.slice();
      for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
      list = list.slice(0, o.limit).sort((a, b) => a.rating - b.rating);
    }
    return list.map((p) => ({ id: p.id, fen: p.fen, moves: p.moves.slice(), rating: p.rating, themes: p.themes.slice(), phase: p.phase, cat: p.cat }));
  }

  return {
    CATS, CAT, catOf, PATTERNS, NAMES, TACTIC, tacticsOf, chipOf, labelOf, tipOf, matches, matchesAny,
    ALPHA, decode, gameUrl, pieceAt, pieceOf, phaseOf, lenOf,
    PROVISIONAL, ratingDelta, pieceCount, PHASE_T, LEN_T, CAT_T, pick, pickPractice, pickRush, rushTarget, windowsFor, rng32,
    fnv1a, daily, dayKey, dayNum, keyOfNum,
    BOX_DAYS, REVIEW_CAP, reviewMiss, reviewResult, dueList, reviewPick, reviewImport, query
  };
});
