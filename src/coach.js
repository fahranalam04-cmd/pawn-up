// The coach: rates moves (Brilliant ... Blunder) and explains them in plain words.
// Pure functions over chess.js and engine results, so the same code runs in the page and in Node tests.
// Engine analysis of a position, as used everywhere here:
//   { e: eval, lines: [{ u, e, pv }], pv }   e = { cp } or { mate } from White's point of view, best line first
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory;
  else root.PUCoachFactory = factory;
})(typeof self !== 'undefined' ? self : this, function (Chess) {
  'use strict';
  const FILES = 'abcdefgh';
  const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  const SIDE = { w: 'White', b: 'Black' };
  const other = (c) => (c === 'w' ? 'b' : 'w');
  const mv = (u) => (u.length > 4 ? { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] } : { from: u.slice(0, 2), to: u.slice(2, 4) });
  const uciOf = (m) => m.from + m.to + (m.promotion || '');
  const sqIdx = (sq) => FILES.indexOf(sq[0]) + (+sq[1] - 1) * 8;
  const sqName = (i) => FILES[i % 8] + ((i >> 3) + 1);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const turnOf = (fen) => fen.split(' ')[1];

  // ---------- evaluations ----------
  const K = 0.00368208;
  // chance of winning for White, 0..1 (Lichess's published formula)
  function wpW(ev) {
    if (!ev) return 0.5;
    if (ev.mate !== undefined) return ev.mate > 0 ? 1 : ev.mate < 0 ? 0 : (ev.winner === 'w' ? 1 : ev.winner === 'b' ? 0 : 0.5);
    return 1 / (1 + Math.exp(-K * ev.cp));
  }
  const wpFor = (ev, c) => (c === 'w' ? wpW(ev) : 1 - wpW(ev));
  const mateFor = (ev, c) => (ev && ev.mate !== undefined && ev.mate !== 0 && (ev.mate > 0) === (c === 'w') ? Math.abs(ev.mate) : 0);
  function evText(ev) {
    if (!ev) return '';
    if (ev.mate !== undefined) {
      if (ev.mate === 0) return ev.winner === 'w' ? '1-0' : ev.winner === 'b' ? '0-1' : '½-½';
      return (ev.mate > 0 ? '+' : '−') + 'M' + Math.abs(ev.mate);
    }
    const v = ev.cp / 100;
    return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1);
  }
  const cpScore = (ev) => (ev.mate !== undefined ? (ev.mate > 0 ? 10000 - ev.mate * 10 : -10000 - ev.mate * 10) : ev.cp);
  // The game's own end in g: checkmate, or a draw (stalemate, insufficient material, threefold repetition, the
  // fifty-move rule). Threefold needs g's history: a fresh new Chess(fen) never sees it (use terminalAt).
  function terminalEval(g) {
    if (g.in_checkmate()) return { mate: 0, winner: other(g.turn()) };
    if (g.in_draw()) return { cp: 0 };   // chess.js in_draw = stalemate, material, threefold or halfmove clock >= 100
    return null;
  }
  // ---------- a position with its history ----------
  // Position i of a game (fens[0] the start, moves[k] the UCI move from fens[k] to fens[k + 1]) is only known with
  // the moves since the last capture or pawn move (its halfmove clock): no earlier position can come back, so that
  // is all a repetition needs. -> k, the first ply of that stretch
  function histStart(fens, i) {
    const hm = +((fens[i] || '').split(' ')[4]) || 0;
    return Math.max(0, i - hm);
  }
  // The UCI "position" command for position i, with the moves that lead to it, so Stockfish sees repetitions:
  //   'position fen <fens[k]> moves <moves[k]> ... <moves[i-1]>'   (just 'position fen <fens[i]>' with no moves)
  // Also used as the cache key for the position: the same FEN reached another way can be a repetition.
  function positionCmd(fens, moves, i) {
    const k = histStart(fens, i);
    return 'position fen ' + fens[k] + (i > k ? ' moves ' + moves.slice(k, i).join(' ') : '');
  }
  // terminalEval for position i with its real history (threefold repetition included); null when the game goes on
  function terminalAt(fens, moves, i) {
    const k = histStart(fens, i);
    let g;
    try {
      g = new Chess(fens[k]);
      for (let j = k; j < i; j++) if (!g.move(mv(moves[j]))) { g = null; break; }
    } catch (e) { g = null; }
    if (!g || g.fen() !== fens[i]) g = new Chess(fens[i]);   // a record that doesn't replay: the position alone
    return terminalEval(g);
  }

  // ---------- board geometry ----------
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
  const DIRS = { r: [[1, 0], [-1, 0], [0, 1], [0, -1]], b: [[1, 1], [1, -1], [-1, 1], [-1, -1]] };
  DIRS.q = DIRS.r.concat(DIRS.b);
  const onB = (f, r) => f >= 0 && f < 8 && r >= 0 && r < 8;
  // squares the piece on s attacks (sliders stop at the first piece in the way)
  function attacksFrom(B, s) {
    const p = B[s];
    if (!p) return [];
    const f = s % 8, r = s >> 3, out = [];
    if (p.t === 'p') { const dr = p.c === 'w' ? 1 : -1; [-1, 1].forEach((df) => { if (onB(f + df, r + dr)) out.push((r + dr) * 8 + f + df); }); }
    else if (p.t === 'n') KN.forEach(([a, b]) => { if (onB(f + a, r + b)) out.push((r + b) * 8 + f + a); });
    else if (p.t === 'k') { for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if ((a || b) && onB(f + a, r + b)) out.push((r + b) * 8 + f + a); }
    else DIRS[p.t].forEach(([a, b]) => { let ff = f + a, rr = r + b; while (onB(ff, rr)) { out.push(rr * 8 + ff); if (B[rr * 8 + ff]) break; ff += a; rr += b; } });
    return out;
  }
  function attackersOf(B, s, color) {
    const out = [];
    for (let i = 0; i < 64; i++) if (B[i] && B[i].c === color && attacksFrom(B, i).includes(s)) out.push({ s: i, t: B[i].t });
    return out;
  }
  function kingSq(B, c) { for (let i = 0; i < 64; i++) if (B[i] && B[i].t === 'k' && B[i].c === c) return i; return -1; }
  function materialOf(B, c) { return B.reduce((s, p) => s + (p && p.c === c ? VAL[p.t] : 0), 0); }
  // the same position with the other side to move; null if that would be illegal (side to move is in check)
  function flipTurn(fen) {
    if (new Chess(fen).in_check()) return null;
    const p = fen.split(' ');
    p[1] = other(p[1]); p[3] = '-';
    return p.join(' ');
  }
  const asTurn = (fen, c) => (turnOf(fen) === c ? fen : flipTurn(fen));

  // ---------- static exchange ----------
  // what the side to move gains on `sq` by capturing there with its cheapest legal piece, then trading on
  // (either side may stop when continuing would lose). 0 if capturing is not worth it.
  function seeOn(g, sq, depth) {
    if ((depth || 0) > 10) return 0;
    const caps = g.moves({ verbose: true }).filter((m) => m.to === sq && m.captured);
    if (!caps.length) return 0;
    caps.sort((a, b) => VAL[a.piece] - VAL[b.piece] || (b.promotion ? 1 : 0) - (a.promotion ? 1 : 0));
    const m = caps[0];
    const gain = VAL[m.captured] + (m.promotion ? VAL[m.promotion] - 1 : 0);
    g.move(m);
    const back = seeOn(g, sq, (depth || 0) + 1);
    g.undo();
    return Math.max(0, gain - back);
  }
  // Material the side to move can win by captures alone (a small capture-only search, both sides may stop
  // trading whenever it suits them). Unlike seeOn it sees every square at once, so pins, x-rays, overloaded
  // defenders, counter-captures ("desperados") and pieces left hanging elsewhere are all counted.
  // Material only: a capture that walks into mate still counts as winning the piece (that is what a sacrifice is).
  // Runs on a plain board array (chess.js move lists are far too slow here: ~1 ms each because of SAN), with legal
  // captures only (no capture that leaves your own king in check; en passant is ignored), plus pawn promotions.
  // returns { v, m, roots }: v >= 0 in pawns, m = { from, to, piece, captured, promotion } = the first capture of
  // the best sequence (null: better not to capture), roots = [{ m, v }] for every first capture; or null when the
  // search ran out of nodes or time: "unknown", never a guess. Time-boxed so the page never stalls on it.
  const clock = typeof performance !== 'undefined' && performance.now ? () => performance.now() : () => Date.now();
  const Q_MS = 60, Q_NODES = 20000;
  const qStats = { calls: 0, aborted: 0, ms: 0, maxMs: 0 };
  // is square s attacked by colour `by` on board B?
  function attackedBy(B, s, by) {
    const f = s % 8, r = s >> 3;
    for (const [a, b] of KN) { if (onB(f + a, r + b)) { const p = B[(r + b) * 8 + f + a]; if (p && p.c === by && p.t === 'n') return true; } }
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      if ((a || b) && onB(f + a, r + b)) { const p = B[(r + b) * 8 + f + a]; if (p && p.c === by && p.t === 'k') return true; }
    }
    const pr = by === 'w' ? r - 1 : r + 1;   // a white pawn attacks from the rank below
    for (const a of [-1, 1]) { if (onB(f + a, pr)) { const p = B[pr * 8 + f + a]; if (p && p.c === by && p.t === 'p') return true; } }
    for (const [t, dirs] of [['r', DIRS.r], ['b', DIRS.b]]) {
      for (const [a, b] of dirs) {
        let ff = f + a, rr = r + b;
        while (onB(ff, rr)) {
          const p = B[rr * 8 + ff];
          if (p) { if (p.c === by && (p.t === t || p.t === 'q')) return true; break; }
          ff += a; rr += b;
        }
      }
    }
    return false;
  }
  function qGain(gOrFen, budget, ms) {
    const fen = typeof gOrFen === 'string' ? gOrFen : gOrFen.fen();
    const B = parseB(fen), side0 = turnOf(fen);
    const lim = { n: budget || Q_NODES, end: clock() + (ms || Q_MS) };
    const t0 = clock();
    qStats.calls++;
    const kings = { w: kingSq(B, 'w'), b: kingSq(B, 'b') };
    const gainOf = (m) => (m.captured ? VAL[m.captured] : 0) + (m.promotion ? VAL[m.promotion] - 1 : 0);
    // legal captures and promotions for `c`, most valuable victim first, cheapest attacker first
    function caps(c) {
      const out = [];
      const last = c === 'w' ? 7 : 0;
      for (let s = 0; s < 64; s++) {
        const p = B[s];
        if (!p || p.c !== c) continue;
        for (const t of attacksFrom(B, s)) {
          const q = B[t];
          if (q && q.c !== c && q.t !== 'k') out.push({ from: s, to: t, piece: p.t, captured: q.t, promotion: p.t === 'p' && (t >> 3) === last ? 'q' : undefined });
        }
        if (p.t === 'p') {   // promotion by a push
          const t = s + (c === 'w' ? 8 : -8);
          if (t >= 0 && t < 64 && (t >> 3) === last && !B[t]) out.push({ from: s, to: t, piece: 'p', captured: null, promotion: 'q' });
        }
      }
      return out.filter((m) => {
        const undo = make(m);
        const ok = !attackedBy(B, kings[c], other(c));
        undo();
        return ok;
      }).sort((x, y) => (gainOf(y) - gainOf(x)) || (VAL[x.piece] - VAL[y.piece]));
    }
    function make(m) {
      const pf = B[m.from], pt = B[m.to], c = pf.c, k0 = kings[c];
      B[m.to] = m.promotion ? { t: m.promotion, c } : pf; B[m.from] = null;
      if (pf.t === 'k') kings[c] = m.to;
      return () => { B[m.from] = pf; B[m.to] = pt; kings[c] = k0; };
    }
    const OUT = {};
    try { return run(); }
    catch (e) { if (e !== OUT) throw e; qStats.aborted++; return null; }
    finally { const dt = clock() - t0; qStats.ms += dt; qStats.maxMs = Math.max(qStats.maxMs, dt); }
    function q(c, d, a, b) {
      if (--lim.n <= 0 || ((lim.n & 63) === 0 && clock() > lim.end)) throw OUT;
      if (0 >= b || d >= 10) return 0;
      let best = 0;
      for (const m of caps(c)) {
        const gn = gainOf(m);
        if (gn <= best) continue;   // can't beat what we already have, even if it's free
        const undo = make(m);
        let v;
        try { v = gn - q(other(c), d + 1, gn - b, gn - Math.max(a, best)); } finally { undo(); }
        if (v > best) { best = v; if (best >= b) return best; }
      }
      return best;
    }
    function run() {
      let best = 0, bm = null;
      const roots = [];
      for (const x of caps(side0)) {
        const gn = gainOf(x);
        const undo = make(x);
        let v;
        try { v = gn - q(other(side0), 1, -Infinity, Infinity); } finally { undo(); }
        const m = { from: sqName(x.from), to: sqName(x.to), piece: x.piece, captured: x.captured, promotion: x.promotion };
        roots.push({ m, v });
        if (v > best) { best = v; bm = m; }
      }
      return { v: best, m: bm, roots };
    }
  }
  // pieces of `color` the opponent could win right now if it were their move: [{ sq, t, v }], biggest first
  function hangers(fen, color, minV) {
    const f = asTurn(fen, other(color));
    if (!f) return [];
    const g = new Chess(f), B = parseB(f), out = [];
    for (let i = 0; i < 64; i++) {
      const p = B[i];
      if (!p || p.c !== color || p.t === 'k') continue;
      const v = seeOn(g, sqName(i));
      if (v >= (minV || 1)) out.push({ sq: sqName(i), t: p.t, v });
    }
    return out.sort((a, b) => b.v - a.v || VAL[b.t] - VAL[a.t]);
  }
  // moves that would checkmate at once if `color` were to move
  function mateMoves(fen, color) {
    const f = asTurn(fen, color);
    if (!f) return [];
    const g = new Chess(f);
    return g.moves({ verbose: true }).filter((m) => { g.move(m); const r = g.in_checkmate(); g.undo(); return r; });
  }

  // ---------- what a move does (tactics) ----------
  // Facts about move u in position fen, checked on the board (no engine needed).
  function motifs(fen, u) {
    const g = new Chess(fen);
    const B0 = parseB(fen);
    const m = g.move(mv(u));
    if (!m) return null;
    const fen1 = g.fen(), B1 = parseB(fen1);
    const X = m.color, Y = other(X), to = sqIdx(m.to), from = sqIdx(m.from);
    const piece = m.promotion || m.piece;
    const r = {
      m, san: m.san, fen1, X, Y, piece, from: m.from, to: m.to,
      captured: m.captured || null, castle: m.flags.includes('k') || m.flags.includes('q'),
      check: g.in_check(), mate: g.in_checkmate(), promo: m.promotion || null
    };
    // checks: who gives them
    const ky = kingSq(B1, Y);
    const checkers = r.check ? attackersOf(B1, ky, X) : [];
    r.doubleCheck = checkers.length >= 2;
    r.discoveredCheck = r.check && checkers.some((a) => a.s !== to);
    // a capture of something that was simply loose
    if (m.captured && !m.flags.includes('e')) r.won = seeOn(new Chess(fen), m.to);
    // could X win this piece next move? (only meaningful when Y is not in check)
    const fenX = r.check ? null : flipTurn(fen1);
    const gX = fenX ? new Chess(fenX) : null;
    const loose = (s) => {
      const p = B1[s];
      if (gX) return seeOn(gX, sqName(s)) > 0;
      return attackersOf(B1, s, Y).length === 0 || VAL[p.t] > VAL[piece];
    };
    // targets of the moved piece: the king, anything worth more than the attacker, or anything loose
    const targets = [];
    attacksFrom(B1, to).forEach((s) => {
      const p = B1[s];
      if (!p || p.c !== Y) return;
      if (p.t === 'k') targets.push({ t: 'k', sq: sqName(s) });
      else if (p.t !== 'p' && (VAL[p.t] > VAL[piece] || loose(s))) targets.push({ t: p.t, sq: sqName(s) });
    });
    r.targets = targets;
    r.fork = targets.length >= 2 && !(targets.length === 2 && targets.some((t) => t.t === 'k') && !r.check) ? targets : null;
    // pins and skewers along the moved piece's lines
    r.pin = null; r.skewer = null;
    if ('rbq'.includes(piece)) {
      DIRS[piece].forEach(([a, b]) => {
        let ff = (to % 8) + a, rr = (to >> 3) + b, first = null;
        while (onB(ff, rr)) {
          const s = rr * 8 + ff, p = B1[s];
          if (p) {
            if (p.c !== Y) break;
            if (!first) { first = { s, p }; }
            else {
              const p1 = first.p, p2 = p;
              if (p2.t === 'k' && p1.t !== 'k' && p1.t !== 'p') r.pin = r.pin || { t: p1.t, sq: sqName(first.s), behind: 'k', bsq: sqName(s) };
              else if (p1.t !== 'k' && p1.t !== 'p' && p2.t !== 'p' && VAL[p2.t] > VAL[p1.t] && VAL[p2.t] > VAL[piece]) r.pin = r.pin || { t: p1.t, sq: sqName(first.s), behind: p2.t, bsq: sqName(s) };
              else if ((p1.t === 'k' || VAL[p1.t] > VAL[p2.t]) && p2.t !== 'p' && (VAL[p2.t] >= VAL[piece] || attackersOf(B1, s, Y).length === 0)) r.skewer = r.skewer || { t: p1.t, sq: sqName(first.s), behind: p2.t, bsq: sqName(s) };
              break;
            }
          }
          ff += a; rr += b;
        }
      });
    }
    // discovered attack: another of X's pieces now hits a target because the moved piece got out of the way
    r.discovered = null;
    for (let s = 0; s < 64; s++) {
      const p = B1[s];
      if (!p || p.c !== X || s === to || !'rbq'.includes(p.t)) continue;
      const before = new Set(attacksFrom(B0, s));
      for (const t of attacksFrom(B1, s)) {
        const q = B1[t];
        if (before.has(t) || !q || q.c !== Y || q.t === 'p') continue;
        if (q.t === 'k' || VAL[q.t] > VAL[p.t] || loose(t)) { r.discovered = { by: p.t, bySq: sqName(s), t: q.t, sq: sqName(t) }; break; }
      }
      if (r.discovered) break;
    }
    if (r.discoveredCheck && !r.discovered) { const c = checkers.find((a) => a.s !== to); r.discovered = { by: c.t, bySq: sqName(c.s), t: 'k', sq: sqName(ky) }; }
    // safety of the moved piece, and what happened to X's other pieces
    r.hangsAfter = hangers(fen1, X);                  // Y to move: what Y can win now
    r.moverHangs = r.hangsAfter.find((h) => h.sq === m.to) || null;
    // a fork or skewer by a piece that can simply be taken is not a real one
    if (r.moverHangs && r.moverHangs.v >= 1) { r.fork = null; r.skewer = null; }
    const before = r.check ? [] : hangers(fen, X);    // what was loose before the move
    r.hangsBefore = before;
    r.saved = before.filter((h) => !r.hangsAfter.some((a) => a.sq === h.sq) && h.sq !== m.from).concat(
      before.filter((h) => h.sq === m.from && !r.moverHangs));
    // threats X now makes (pieces of Y that X could win if Y does nothing)
    // only threats this move creates: what was already loose before it doesn't count
    const loose0 = r.check || new Chess(fen).in_check() ? [] : hangers(fen, Y);
    r.threats = r.check || !gX ? [] : hangers(fen1, Y).filter((t) => !loose0.some((o) => o.sq === t.sq && o.v >= t.v));
    r.mateThreat = r.check ? [] : mateMoves(fen1, X);
    // a checkmate Y was threatening before this move that is no longer possible
    const ymates = mateMoves(fen, Y);
    r.stopsMate = ymates.length && !g.in_checkmate() && !mateMoves(fen1, Y).length ? ymates[0] : null;
    r.inCheckBefore = new Chess(fen).in_check();
    // quiet positional facts
    const moveNo = +fen.split(' ')[5];
    const home = X === 'w' ? '1' : '8';
    r.develops = (m.piece === 'n' || m.piece === 'b') && m.from[1] === home && moveNo <= 15;
    r.center = m.piece === 'p' && ['d4', 'e4', 'd5', 'e5'].includes(m.to) && moveNo <= 12;
    r.earlyQueen = m.piece === 'q' && m.from === (X === 'w' ? 'd1' : 'd8') && moveNo <= 6 && !m.captured;
    r.kingWalk = m.piece === 'k' && !r.castle && moveNo <= 25 && materialOf(B1, Y) > 15;
    if (m.piece === 'r' && !r.castle) {
      let own = 0, theirs = 0;
      for (let k = 0; k < 8; k++) { const p = B1[k * 8 + FILES.indexOf(m.to[0])]; if (p && p.t === 'p') { if (p.c === X) own++; else theirs++; } }
      r.openFile = own === 0 && m.from[0] !== m.to[0] ? (theirs === 0 ? 'open' : 'half-open') : null;
    }
    r.outpost = m.piece === 'n' && 'cdef'.includes(m.to[0]) && (X === 'w' ? '456' : '543').includes(m.to[1]) && !r.moverHangs && attackersOf(B1, to, X).some((a) => a.t === 'p');
    return r;
  }

  // Play a line and see who comes out ahead. Follows at least minPly plies, then carries on while captures continue.
  // lost: pieces the side to move already gave up just before this position (e.g. the piece it is recapturing)
  function lineOutcome(fen, pv, minPly, lost) {
    const g = new Chess(fen);
    const me = g.turn(), got = { w: [], b: [] }, sans = [];
    if (lost) got[other(me)].push(...lost);
    let promo = 0, mate = null, i = 0, last = -1;
    const lim = minPly || 6;
    for (; i < (pv || []).length && i < 14; i++) {
      if (i >= lim) { const nm = new Chess(g.fen()).move(mv(pv[i])); if (!nm || (!nm.captured && !nm.promotion)) break; }
      const m = g.move(mv(pv[i]));
      if (!m) break;
      sans.push(m.san);
      if (m.captured) { got[m.color].push(m.captured); last = i; }
      if (m.promotion) last = i;
      if (m.promotion) promo += (m.color === me ? 1 : -1) * (VAL[m.promotion] - 1);
      if (g.in_checkmate()) { mate = m.color; i++; break; }
    }
    const mine = got[me].slice(), theirs = got[other(me)].slice();
    for (let k = mine.length - 1; k >= 0; k--) { const j = theirs.indexOf(mine[k]); if (j >= 0) { theirs.splice(j, 1); mine.splice(k, 1); } }
    const net = mine.reduce((s, t) => s + VAL[t], 0) - theirs.reduce((s, t) => s + VAL[t], 0) + promo;
    return { net, mine, theirs, sans, mate, promo, plies: i, last };
  }

  // ---------- words ----------
  const NUM = ['', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];
  function listPieces(ts) {
    const n = {};
    ts.forEach((t) => { n[t] = (n[t] || 0) + 1; });
    const parts = Object.keys(n).sort((a, b) => VAL[b] - VAL[a]).map((t) => (n[t] === 1 ? (t === 'p' ? 'a pawn' : 'a ' + NAME[t]) : NUM[n[t]] + ' ' + NAME[t] + 's'));
    return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0] || '';
  }
  function matText(o) {
    if (o.mine.length === 1 && o.mine[0] === 'r' && o.theirs.length === 1 && (o.theirs[0] === 'n' || o.theirs[0] === 'b')) return 'the exchange (a rook for a ' + NAME[o.theirs[0]] + ')';
    let t = o.mine.length ? listPieces(o.mine) : '';
    if (o.promo > 0) t += (t ? ' and ' : '') + 'a new queen';
    if (o.theirs.length && t) t += ' for ' + listPieces(o.theirs);
    if (!t) t = o.net >= 2 ? 'material' : 'a pawn';
    return t;
  }
  function joinNames(ts) {
    const names = ts.map((t) => NAME[t]);
    return names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];
  }
  function numbered(fen, pv, n) {
    const g = new Chess(fen);
    let no = +fen.split(' ')[5];
    const out = [];
    for (const u of pv.slice(0, n)) {
      const turn = g.turn();
      const m = g.move(mv(u));
      if (!m) break;
      if (turn === 'w') out.push(no + '. ' + m.san);
      else { out.push(out.length ? m.san : no + '… ' + m.san); no++; }
    }
    return out.join(' ');
  }
  const sanOf = (fen, u) => { const m = new Chess(fen).move(mv(u)); return m ? m.san : u; };
  const B_ = (s) => '<b>' + esc(s) + '</b>';
  const whoFor = (color, isYou) => (isYou
    ? { your: 'your', Your: 'Your', you: 'you', You: 'You', opp: 'your opponent', Opp: 'Your opponent', oppS: 'your opponent’s' }
    : { your: SIDE[color] + '’s', Your: SIDE[color] + '’s', you: SIDE[color], You: SIDE[color], opp: SIDE[other(color)], Opp: SIDE[other(color)], oppS: SIDE[other(color)] + '’s' });
  const pieceAt = (who, t, sq) => who.your + ' ' + NAME[t] + ' on ' + sq;

  // What a move achieves, as short verb phrases ("forks the king and rook", "saves your knight"), most important first.
  // line: engine line starting with this move (optional), used to say what material it wins.
  // prev: the opponent's last move ({ to, captured }), to recognise recaptures
  function goodPoints(fen, u, line, who, mateIn, prev) {
    const f = motifs(fen, u);
    if (!f) return { pts: [], f: null };
    const pts = [];
    if (f.mate) return { pts: ['is checkmate'], f };
    if (mateIn) pts.push('starts a forced checkmate in ' + mateIn);
    const recap = !!(f.captured && prev && prev.captured && prev.to === f.to);
    // only the forcing start of the line counts: long engine lines are guesses, not a promise
    const out = line && line[0] === u ? lineOutcome(fen, line, 4, recap ? [prev.captured] : null) : null;
    if (f.stopsMate) pts.push('stops the checkmate threat (' + f.stopsMate.san + ')');
    // tactics
    if (f.fork) pts.push('forks the ' + joinNames(f.fork.map((t) => t.t)) + (f.check ? ' with check' : ''));
    else if (f.pin) pts.push('pins the ' + NAME[f.pin.t] + ' to the ' + NAME[f.pin.behind]);
    else if (f.skewer) pts.push('skewers the ' + NAME[f.skewer.t] + ' and the ' + NAME[f.skewer.behind] + ' behind it');
    else if (f.doubleCheck) pts.push('gives double check');
    else if (f.discovered && f.discovered.t !== 'k') pts.push('uncovers an attack on the ' + NAME[f.discovered.t] + ' with ' + who.your + ' ' + NAME[f.discovered.by]);
    else if (f.discoveredCheck) pts.push('gives a discovered check');
    // a quiet move only gets credit for winning material when the gain is big and quick
    const quiet = !f.captured && !f.check && !f.fork && !f.skewer && !f.discovered && !f.promo;
    if (!mateIn && out && out.net >= (quiet ? 2 : 1) && !out.mate) pts.push('wins ' + matText(out));
    else if (recap) pts.push('recaptures the ' + NAME[f.captured]);
    else if (f.captured && f.won >= VAL[f.captured] && VAL[f.captured] >= 1 && !(out && out.net < VAL[f.captured] - 0.5)) pts.push('takes a free ' + NAME[f.captured]);
    else if (f.captured && !mateIn && !(out && out.net >= 1)) pts.push(VAL[f.captured] === VAL[f.piece] ? 'trades ' + (VAL[f.captured] >= 3 ? 'pieces' : 'pawns') : 'takes the ' + NAME[f.captured]);
    if (f.saved.length && !f.fork && !f.stopsMate) {
      const s = f.saved[0];
      if (s.t !== 'p') pts.push((s.sq === f.from ? 'moves ' : 'saves ') + who.your + ' ' + NAME[s.t] + (s.sq === f.from ? ' out of danger' : ' on ' + s.sq));
      else if (!pts.length) pts.push('defends ' + who.your + ' pawn on ' + s.sq);
    }
    if (f.mateThreat.length && pts.length < 2) pts.push('threatens checkmate with ' + f.mateThreat[0].san);
    if (!f.fork && !f.pin && f.threats.length && pts.length < 2 && !pts.some((p) => p.startsWith('wins'))) {
      const t = f.threats[0];
      const bare = attackersOf(parseB(f.fen1), sqIdx(t.sq), f.Y).length === 0;
      if (t.t !== 'p' || pts.length === 0) pts.push('attacks the ' + (bare ? 'undefended ' : '') + NAME[t.t] + ' on ' + t.sq);
    }
    if (f.castle) pts.push('gets ' + who.your + ' king safe and connects ' + who.your + ' rooks');
    if (f.promo) pts.push('promotes to a ' + NAME[f.promo]);
    if (f.develops && pts.length < 2) pts.push('develops ' + who.your + ' ' + NAME[f.m.piece]);
    if (f.center && pts.length < 2) pts.push('takes space in the center');
    if (f.outpost && pts.length < 2) pts.push('puts ' + who.your + ' knight on a strong square that a pawn protects');
    if (f.openFile && pts.length < 2) pts.push('puts ' + who.your + ' rook on the ' + f.openFile + ' file');
    if (f.check && pts.length < 2) pts.push(pts.length ? 'comes with check' : 'gives check');
    return { pts: [...new Set(pts)].slice(0, 2), f, out };
  }
  const joinPts = (pts) => (pts.length > 1 ? pts[0] + ' and ' + pts[1] : pts[0]);

  // a plain-words verdict on a position
  function standing(ev, color, who) {
    if (!ev) return '';
    const wp = wpFor(ev, color);
    if (mateFor(ev, color)) return who.You + ' have a forced checkmate.'.replace('have', who.You === 'You' ? 'have' : 'has');
    if (mateFor(ev, other(color))) return who.Opp + ' has a forced checkmate.';
    const S = (a, b) => (who.You === 'You' ? a : b);
    if (wp >= 0.9) return S('You are winning.', who.You + ' is winning.');
    if (wp >= 0.7) return S('You are clearly better.', who.You + ' is clearly better.');
    if (wp >= 0.57) return S('You are a little better.', who.You + ' is a little better.');
    if (wp > 0.43) return 'The position is balanced.';
    if (wp > 0.3) return who.Opp + ' is a little better.';
    if (wp > 0.1) return who.Opp + ' is clearly better.';
    return who.Opp + ' is winning.';
  }

  // ---------- classifying a move ----------
  // The played move's score, comparable with the best move's:
  //  1. from A's own lines when the engine's top lines include it;
  //  2. else from P: the same position searched to the same depth with only this move allowed ("searchmoves");
  //  3. else (old saved reviews) from the search of the position after it: a different search, so it is only
  //     trusted for the rough bands, never for Best/Great/Brilliant.
  //  P = { u, e, d }: d = depth that search reached. It only counts as comparable ("same") when it went at least
  //  as deep as A, give or take a ply (and at least MIN_DEPTH); a shallower P still beats B for the rough bands.
  function playedEval(A, B, u, P) {
    const line = A && A.lines && A.lines.find((l) => l.u === u);
    if (line) return { e: line.e, same: true, rank: A.lines.indexOf(line) };
    if (P && P.e && (!P.u || P.u === u)) {
      const dA = depthOf(A);
      const deep = P.d === undefined ? dA === undefined : P.d >= Math.max(MIN_DEPTH, (dA || 0) - 1);
      return { e: P.e, same: deep, rank: -1, fromP: true };
    }
    return { e: B ? B.e : null, same: false, rank: -1 };
  }
  // shallowest depth among a search's lines (undefined when the analysis didn't record depths)
  function depthOf(a) { return a && a.lines && a.lines.length && a.lines.every((l) => l.d) ? Math.min(...a.lines.map((l) => l.d)) : undefined; }
  const MIN_DEPTH = 10;   // below this (a slow or busy PC cut the search short) no Great or Brilliant
  // Does the page need the extra "searchmoves" search for this move? Not when A's lines already have it, the
  // move is forced, ends the game, or is a book move (classify doesn't use P then).
  // c = { fen, u, A, inBook } -> boolean
  function needsPlayedScore(c) {
    const { fen, u, A, inBook } = c;
    if (inBook || !A || A.terminal || !A.lines || !A.lines.length) return false;
    if (A.lines.some((l) => l.u === u)) return false;
    const g = new Chess(fen);
    if (g.moves().length <= 1) return false;
    if (!g.move(mv(u))) return false;
    return !g.game_over();
  }
  const WP_CRUSH = 1 / (1 + Math.exp(-K * 400));   // win chance at +4 (81%): "completely winning" already
  // Is u a real piece sacrifice? After it, the opponent can win (by captures alone) at least 2 points more than
  // this move took, and more than they could already win before it; and what they take first is a piece.
  // Counted with a small capture search (qGain), not a one-square exchange count, so these are NOT sacrifices:
  // a "hanging" piece whose capture loses material straight back (pin, x-ray, counter-capture, overloaded
  // defender), a piece that was already lost before the move, an even trade, and promotions.
  // returns { sq, t, v } (the piece given up and the net material given) or null
  // (cached: classify and explain both ask, and the capture search is the slow part)
  const sacCache = new Map();
  function sacrifice(fen, u) {
    const key = fen + '|' + u;
    if (sacCache.has(key)) return sacCache.get(key);
    const r = sacrificeNow(fen, u);
    sacCache.set(key, r);
    if (sacCache.size > 300) sacCache.delete(sacCache.keys().next().value);
    return r;
  }
  function sacrificeNow(fen, u) {
    const g = new Chess(fen);
    const m = g.move(mv(u));
    if (!m || m.piece === 'k' || m.promotion) return null;
    const capV = m.captured ? VAL[m.captured] : 0;
    const after = qGain(g);   // (g is thrown away: an aborted search may leave it mid-line)
    if (!after || !after.m) return null;   // unknown (search too big) or nothing to take: no sacrifice
    const t = after.m.captured, sq = after.m.to;
    if (!t || t === 'p') return null;
    // what taking there gains beyond the best capture somewhere else (e.g. a rook that was hanging anyway and
    // falls in the same sequence) and beyond what this move took
    const elsewhere = Math.max(0, ...after.roots.filter((r) => r.m.to !== sq).map((r) => r.v));
    const v = after.v - Math.max(capV, elsewhere);
    if (v < 2) return null;
    // a piece that was already lost before this move is not a sacrifice made by this move:
    // the moved piece, if it was already hanging where it stood (for as much), or a piece left where it already hung.
    // After a check, what was already loose can't be measured by passing the move: only the moved piece counts.
    if (new Chess(fen).in_check()) return sq === m.to ? { sq, t, v } : null;
    const before = hangers(fen, m.color, 2);
    if (sq === m.to) { const h = before.find((x) => x.sq === m.from); if (h && h.v >= v) return null; }
    else if (before.some((x) => x.sq === sq)) return null;
    return { sq, t, v };
  }
  // c = { fen, u, A, B, P, prev, inBook }  ->  { cls, loss, wpBefore, wpAfter, acc }
  //   A: analysis of the position before the move, B: after it, P: the played move scored in A's position
  //   (searchmoves, same depth; only needed when A's lines don't include the move)
  function classify(c) {
    const { fen, u, A, B, prev, inBook } = c;
    const mover = turnOf(fen);
    const g = new Chess(fen);
    const legal = g.moves().length;
    const best = A && A.lines && A.lines[0] ? A.lines[0].u : null;
    let wpBest = wpFor(A ? A.e : null, mover);
    const pe = playedEval(A, B, u, c.P);
    let wpPlayed = wpFor(pe.e, mover);
    // a terminal position after the move (mate or stalemate) is exact
    if (B && B.terminal) { wpPlayed = wpFor(B.e, mover); pe.e = B.e; pe.same = true; }
    // checkmating is always the best move, whichever mate the engine listed first (its mate scores count a
    // mate already on the board as 0, which reads as "no mate" below)
    const gm = new Chess(fen), pm = gm.move(mv(u));
    const deliversMate = !!pm && gm.in_checkmate();
    if (deliversMate) { pe.e = { mate: 0, winner: mover }; wpPlayed = 1; pe.same = true; }
    // searched on its own, the played move can score above the engine's first choice: then it counts as the
    // best, but only that: the two searches disagree, so no Great or Brilliant on top
    const pBeatsA = !!(pe.fromP && pe.same && wpPlayed > wpBest + 0.001);
    if (pe.same && wpPlayed > wpBest) wpBest = wpPlayed;
    // (win chances flatten out at the extremes, so mates are compared as mates: giving up a forced mate, or
    // walking into one the best move avoided, is never "as good as the best move"; nor is a slower mate, or
    // walking into a quicker mate when a longer defence existed)
    const myMateA = mateFor(A && A.e, mover), myMateP = mateFor(pe.e, mover);
    const theirMateA = mateFor(A && A.e, other(mover)), theirMateP = mateFor(pe.e, other(mover));
    const mateKept = !myMateA || myMateP;
    const mateAvoided = !theirMateP || theirMateA;
    const slowerMate = myMateA && myMateP && myMateP > myMateA;
    const fasterLoss = theirMateA && theirMateP && theirMateP < theirMateA;
    const isBest = u === best || legal === 1 || deliversMate || (pe.same && wpBest - wpPlayed <= 0.001 && mateKept && mateAvoided && !slowerMate && !fasterLoss);
    let loss = isBest ? 0 : Math.max(0, wpBest - wpPlayed);
    // being mated either way: losing faster costs at least an inaccuracy (a mistake when it throws away
    // two moves or more of defence), even though the win chances are both 0
    if (!isBest && fasterLoss && pe.same) loss = Math.max(loss, theirMateA - theirMateP >= 2 ? 0.11 : 0.06);
    // the best alternative to the played move, from the same search
    const alts = A && A.lines ? A.lines.filter((l) => l.u !== u) : [];
    const wpAlt = alts.length ? Math.max(...alts.map((l) => wpFor(l.e, mover))) : null;
    const dA = depthOf(A);
    const deepEnough = dA === undefined || dA >= MIN_DEPTH;
    let cls;
    if (inBook) cls = 'book';
    else if (isBest) cls = 'best';
    else if (loss <= 0.02) cls = 'excellent';
    else if (loss <= 0.05) cls = 'good';
    else if (loss <= 0.10) cls = 'inaccuracy';
    else if (loss <= 0.20) cls = 'mistake';
    else cls = 'blunder';
    if (!inBook && legal > 1) {
      // a totally won game stays won: small slips there don't deserve alarms
      if (['inaccuracy', 'mistake', 'blunder'].includes(cls) && wpBest > 0.97 && wpPlayed > 0.9 && !mateFor(pe.e, other(mover))) cls = loss <= 0.05 ? 'excellent' : 'good';
      // walking into a quick forced mate is always a blunder, even in a lost position
      const allowed = mateFor(pe.e, other(mover));
      if (allowed && allowed <= 3 && !mateFor(A && A.e, other(mover)) && !isBest) cls = 'blunder';
      // Miss: a mate you didn't play, or not punishing your opponent's mistake
      const missedMate = mateFor(A && A.e, mover);
      if (missedMate && missedMate <= 3 && !mateFor(pe.e, mover) && wpPlayed < 0.97 && !isBest && !allowed) cls = 'miss';
      else if (['mistake', 'blunder'].includes(cls) && !allowed && prev && ['mistake', 'blunder', 'miss'].includes(prev.cls) && prev.loss >= 0.1 && wpBest >= 0.55 && wpPlayed >= 0.2) cls = 'miss';
      const m = g.move(mv(u));
      // a move that ends the game (mate, stalemate, a draw by material or repetition) is never Great or Brilliant
      const ends = g.game_over() || !!(B && B.terminal);
      if ((cls === 'best' || cls === 'excellent') && pe.same && deepEnough && !ends && !pBeatsA) {
        // Brilliant (as chess.com defines it): a sound piece sacrifice that is the best move or nearly, when you
        // aren't losing after it and weren't completely winning anyway (the best other move stays under +4).
        // A sacrifice that forces mate still counts, as long as the quieter moves didn't win just as surely.
        // In a level position (under 55%) only the strict best move qualifies: "nearly best" there is just a draw.
        const winningAnyway = wpAlt !== null && wpAlt >= WP_CRUSH;
        const nearBest = cls === 'best' || (loss <= 0.01 && wpPlayed >= 0.55);
        const sac = wpPlayed >= 0.5 && !winningAnyway && nearBest ? sacrifice(fen, u) : null;
        const recapture = prev && prev.captured && prev.to === m.to;
        const second = wpAlt;
        if (sac) cls = 'brilliant';
        else if (cls === 'best' && second !== null && !recapture && wpPlayed >= 0.4 && wpPlayed - second >= 0.2) {
          // natural moves stay "Best": captures that win or trade material, saving an attacked piece, answering check,
          // or one more step in a mate that other moves would still win easily
          const f = motifs(fen, u);
          const obvious = (f.captured && (VAL[f.captured] >= VAL[m.piece] || f.won >= VAL[f.captured])) ||
            f.inCheckBefore || f.hangsBefore.some((h) => h.sq === m.from && h.v >= 2) || (mateFor(A.e, mover) && second >= 0.8);
          if (!obvious) cls = 'great';
        }
      }
    }
    const lossPct = loss * 100;
    const acc = legal === 1 ? null : Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * lossPct) - 3.1669 + 1));
    // src: where the played move's score came from ('A' its lines, 'P' the played-move search, 'P-shallow' that
    // search but too shallow to compare, 'B' the position after; 'P>A' = P scored above A's best)
    const src = pe.fromP ? (pe.same ? (pBeatsA ? 'P>A' : 'P') : 'P-shallow') : pe.same ? 'A' : 'B';
    return { cls, loss, wpBefore: wpBest, wpAfter: wpPlayed, acc: acc === null ? null : Math.min(100, acc), isBest, legal, src };
  }

  // Game accuracy the way Lichess computes it: a volatility-weighted mean and a harmonic mean, averaged.
  function gameAccuracy(wps, accs, color, startColor) {
    // wps: win chance for White before each ply and after the last; accs: accuracy of each ply (null = forced)
    const n = accs.length;
    if (!n) return null;
    const win = Math.max(2, Math.min(8, Math.floor(n / 10)));
    const pts = wps.map((x) => x * 100);
    const windows = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, Math.min(i, pts.length - win));
      const w = pts.slice(a, a + win);
      const mean = w.reduce((s, x) => s + x, 0) / w.length;
      const sd = Math.sqrt(w.reduce((s, x) => s + (x - mean) * (x - mean), 0) / w.length);
      windows.push(Math.max(0.5, Math.min(12, sd)));
    }
    let ws = 0, wsum = 0;
    const mine = [];
    for (let i = 0; i < n; i++) {
      const c = (i % 2 === 0) === (startColor === 'w') ? 'w' : 'b';
      if (c !== color || accs[i] === null) continue;
      ws += accs[i] * windows[i]; wsum += windows[i];
      mine.push(accs[i]);
    }
    if (!mine.length) return null;
    const wm = ws / wsum;
    const hm = mine.length / mine.reduce((s, x) => s + 1 / Math.max(x, 1), 0);
    return (wm + hm) / 2;
  }
  // ---------- explaining a move ----------
  // c = { fen, u, A, B, cls, isYou, bookName, prev }   prev = the opponent's last move { san, to, captured, cls, loss }
  // returns { title, label, san, parts: [html], best: {u, san, line}, follow: [uci], threat: {u, san}, evals }
  function explain(c) {
    const { fen, u, A, B, cls } = c;
    const g = new Chess(fen);
    const mover = g.turn(), Y = other(mover);
    const legal = g.moves().length;
    const no = +fen.split(' ')[5];
    const m = g.move(mv(u));
    const fenAfter = g.fen();
    const who = whoFor(mover, c.isYou);
    const label = (mover === 'w' ? no + '. ' : no + '… ') + m.san;
    const parts = [];
    const best = A && A.lines && A.lines[0] ? A.lines[0].u : null;
    const bestSan = best ? sanOf(fen, best) : '';
    const bestLine = best && A.pv && A.pv[0] === best ? A.pv : best ? [best] : [];
    const mf = motifs(fen, u);
    const replyPv = B && B.pv && B.pv.length ? B.pv : [];
    const reply = replyPv[0] || null;
    const res = { label, san: m.san, parts, best: best ? { u: best, san: bestSan, line: numbered(fen, bestLine, 6) } : null, follow: [u].concat(replyPv.slice(0, 7)), threat: null };
    const S = (a, b) => (c.isYou ? a : b);
    const lc = (s) => (s.startsWith('White ') || s.startsWith('Black ') ? s : s.replace(/^./, (x) => x.toLowerCase()));

    // why the best move is good, in one sentence
    const bestWhy = (lead) => {
      if (!best || best === u) return '';
      const mIn = mateFor(A.e, mover);
      if (mIn) return lead + ' ' + B_(bestSan) + ', which starts a forced checkmate in ' + mIn + ': ' + B_(numbered(fen, bestLine, mIn * 2 - 1)) + '.';
      const gp = goodPoints(fen, best, bestLine, who, 0, c.prev);
      // name the threat the best move dealt with, if our move ignored it
      const threatBefore = mf && mf.hangsBefore.length ? mf.hangsBefore[0] : null;
      const ignored = threatBefore && mf.hangsAfter.some((h) => h.sq === threatBefore.sq) && threatBefore.v >= 2;
      let s = lead + ' ' + B_(bestSan);
      if (gp.pts.length) s += ', which ' + joinPts(gp.pts);
      else if (bestLine.length >= 3) s += ', for example ' + B_(numbered(fen, bestLine, 4));
      s += '.';
      if (ignored && !gp.pts.some((p) => p.includes('saves') || p.includes('out of danger'))) s += ' ' + who.Your + ' ' + NAME[threatBefore.t] + ' on ' + threatBefore.sq + ' was under attack.';
      return s;
    };

    if (legal === 1) { parts.push('The only legal move.'); return finish(); }
    if (mf.mate) { parts.push('Checkmate!'); return finish(); }

    if (cls === 'book') {
      parts.push('A main-line opening move' + (c.bookName ? ' in the ' + B_(c.bookName) : '') + '. Strong players have played it in thousands of games.');
      const gp = goodPoints(fen, u, null, who, 0, c.prev);
      if (gp.pts.length) parts.push('It ' + joinPts(gp.pts) + '.');
      return finish();
    }

    const GOOD = ['brilliant', 'great', 'best', 'excellent', 'good'];
    if (GOOD.includes(cls)) {
      const mAfter = B ? mateFor(B.e, mover) : 0;
      const line = [u].concat(replyPv);
      const gp = goodPoints(fen, u, line, who, mAfter, c.prev);
      const does = gp.pts.length ? 'It ' + joinPts(gp.pts) + '.' : '';
      if (cls === 'brilliant') {
        const sac = sacrifice(fen, u);
        let s = 'A brilliant sacrifice! ' + who.Your + ' ' + NAME[sac ? sac.t : m.piece] + ' on ' + (sac ? sac.sq : m.to) + ' can be taken';
        const takes = reply && new Chess(fenAfter).move(mv(reply));
        if (takes && takes.captured && sac && takes.to === sac.sq) s += ', but after ' + B_(numbered(fenAfter, replyPv, 4)) + ' it pays off.';
        else s += ', but taking it would be a mistake for ' + who.opp + '.';
        parts.push(s);
        if (does) parts.push(does);
      } else if (cls === 'great') {
        const alts = A.lines.filter((l) => l.u !== u);
        const second = alts.length ? Math.max(...alts.map((l) => wpFor(l.e, mover))) : null;
        let s = 'The only good move here.';
        if (second !== null && second < 0.3) s += ' Every other move would lose.';
        else if (second !== null && wpFor(A.e, mover) >= 0.7 && second < 0.6) s += ' Other moves would throw away ' + who.your + ' advantage.';
        else s += ' Other moves would make things clearly worse.';
        parts.push(s);
        if (does) parts.push(does);
      } else if (cls === 'best') {
        parts.push(does || 'The strongest move here.');
        const st = standing(B ? B.e : A.e, mover, who);
        if (st) parts.push(st);
      } else {
        parts.push(does || (cls === 'excellent' ? 'Almost as strong as the engine’s top choice.' : 'A reasonable move.'));
        if (cls === 'good' && best && best !== u) parts.push(bestWhy('Even better was'));
        else if (cls === 'excellent' && best && best !== u) parts.push('The engine’s top choice was ' + B_(bestSan) + '.');
      }
      return finish();
    }

    // ----- inaccuracy, mistake, blunder, miss: what goes wrong, then what was better -----
    const mIn = B ? mateFor(B.e, Y) : 0;
    let why = null;
    if (reply) res.threat = { u: reply, san: sanOf(fenAfter, reply) };
    if (mIn) {
      why = mIn === 1 ? 'This allows checkmate in one: ' + B_(sanOf(fenAfter, reply)) + '.' : 'This allows a forced checkmate in ' + mIn + ': ' + B_(numbered(fenAfter, replyPv, mIn * 2 - 1)) + '.';
    } else if (reply) {
      // material from the opponent's side; a piece we just took counts against them
      const out = lineOutcome(fenAfter, replyPv, 6, m.captured ? [m.captured] : null);
      const rf = motifs(fenAfter, reply);
      const rSan = B_(rf.san);
      const lostSq = rf.captured ? rf.to : null;
      const capOurs = lostSq ? mf.hangsAfter.find((h) => h.sq === lostSq) : null;
      const capV = m.captured ? VAL[m.captured] : 0;
      // what else the reply hits besides what it takes
      const also = rf.threats.find((t) => t.sq !== lostSq && VAL[t.t] >= 3);
      const alsoTxt = also && !rf.fork ? ', which also attacks ' + who.your + ' ' + NAME[also.t] + ' on ' + also.sq : '';
      const tgt = rf.targets.filter((t) => t.t !== 'k').sort((a, b) => VAL[b.t] - VAL[a.t])[0];
      if (out.net >= 1) {
        if (capOurs && capOurs.sq === m.to && capOurs.v - capV >= 1) {
          const bare = attackersOf(parseB(fenAfter), sqIdx(m.to), mover).length === 0;
          why = 'This puts ' + who.your + ' ' + NAME[capOurs.t] + ' on ' + m.to + ' where it ' + (bare ? 'isn’t protected' : 'isn’t protected enough') + ': ' + who.opp + ' can take it with ' + rSan + alsoTxt + '.';
        } else if (capOurs && capOurs.v >= VAL[capOurs.t]) {
          const wasLoose = mf.hangsBefore.some((h) => h.sq === capOurs.sq);
          why = (wasLoose ? who.Your + ' ' + NAME[capOurs.t] + ' on ' + capOurs.sq + ' was under attack, and this move doesn’t save it' : 'This leaves ' + pieceAt(who, capOurs.t, capOurs.sq) + ' unprotected') + ': ' + who.opp + ' takes it with ' + rSan + alsoTxt + '.';
        } else if (capOurs) {
          const wasLoose = mf.hangsBefore.some((h) => h.sq === capOurs.sq);
          why = who.Your + ' ' + NAME[capOurs.t] + ' on ' + capOurs.sq + (wasLoose ? ' was attacked more times than it was defended, and this move doesn’t fix that' : ' is now attacked more times than it is defended') + ': ' + who.opp + ' starts trading with ' + rSan + '.';
        } else if (rf.fork) {
          why = 'This allows ' + rSan + ', a ' + NAME[rf.piece] + ' fork that attacks ' + who.your + ' ' + joinNames(rf.fork.map((t) => t.t)) + ' at once.';
        } else if (rf.pin) {
          why = 'This allows ' + rSan + ', which pins ' + who.your + ' ' + NAME[rf.pin.t] + ' to ' + who.your + ' ' + NAME[rf.pin.behind] + '.';
        } else if (rf.skewer) {
          why = 'This allows ' + rSan + ', a skewer: ' + who.your + ' ' + NAME[rf.skewer.t] + ' has to move and the ' + NAME[rf.skewer.behind] + ' behind it falls.';
        } else if (rf.discovered) {
          why = 'This allows ' + rSan + ', a discovered attack on ' + who.your + ' ' + NAME[rf.discovered.t] + '.';
        } else if (rf.mateThreat.length) {
          why = 'This allows ' + rSan + ', threatening checkmate with ' + B_(rf.mateThreat[0].san) + '.';
        } else if (tgt || rf.threats.length) {
          const t = tgt || rf.threats[0];
          why = who.Opp + ' answers with ' + rSan + ', attacking ' + who.your + ' ' + NAME[t.t] + ' on ' + t.sq + '.';
        } else {
          why = who.Opp + ' answers with ' + rSan + '.';
        }
        // the engine's verdict is the real measure: if the counted material undersells it, say so plainly
        const drop = (cpScore(A.e) - cpScore(B.e)) * (mover === 'w' ? 1 : -1) / 100;
        // quote the line only as far as the point where the material has changed hands for good: the first
        // moment the opponent is ahead after which we never capture back (later grabs by them are just extras)
        const lost = m.captured ? [m.captured] : null;
        let upTo = Math.max(1, Math.min(out.last + 1, 8)), shown = out;
        const ours = [];   // plies (index into replyPv) where we capture something
        { const t = new Chess(fenAfter); for (let k = 0; k < upTo; k++) { const x = t.move(mv(replyPv[k])); if (!x) break; if (x.captured && x.color === mover) ours.push(k); } }
        for (let k = 1; k < upTo; k++) {
          if (ours.some((j) => j >= k)) continue;
          const o = lineOutcome(fenAfter, replyPv.slice(0, k), k, lost);
          if (o.net >= 1) { upTo = k; shown = o; break; }
        }
        // long trades: five moves are enough to show the idea
        if (shown === out && upTo > 5) { const o = lineOutcome(fenAfter, replyPv.slice(0, 5), 5, lost); if (o.net >= 1) { upTo = 5; shown = o; } }
        const line = B_(numbered(fenAfter, replyPv, upTo));
        if (drop < 30 && Math.abs(drop - out.net) > 2.5) why += ' ' + 'After ' + line + ', ' + lc(standing(B.e, mover, who));
        else why += ' ' + S('You lose ', who.You + ' loses ') + matText(shown) + (upTo > 1 ? ' after ' + line : '') + '.';
      } else if (mf.kingWalk) {
        why = 'Moving the king this early gives up castling and leaves it exposed in the center.';
      } else if (mf.earlyQueen) {
        why = 'Bringing the queen out this early lets ' + who.opp + ' gain time by attacking it' + (tgt && tgt.t === 'q' ? ', as with ' + rSan : '') + '.';
      } else if (rf.mateThreat.length) {
        why = who.Opp + ' replies ' + rSan + ', threatening checkmate with ' + B_(rf.mateThreat[0].san) + '.';
      } else if (rf.fork || rf.pin || rf.skewer) {
        why = who.Opp + ' replies ' + rSan + (rf.fork ? ', a fork' : rf.pin ? ', a pin' : ', a skewer') + ', and gets the upper hand.';
      } else {
        const wpA = wpFor(B.e, mover), wpB = wpFor(A.e, mover);
        let lead;
        if (wpB >= 0.57 && wpA <= 0.57) lead = S('This lets your advantage slip away.', 'This lets ' + who.your + ' advantage slip away.');
        else if (wpB >= 0.57) lead = S('This gives away part of your advantage.', 'This gives away part of ' + who.your + ' advantage.');
        else if (wpA < 0.43 && wpB >= 0.43) lead = 'This hands ' + who.opp + ' the upper hand.';
        else lead = 'This makes ' + who.your + ' position worse.';
        const hit = tgt ? ', attacking ' + who.your + ' ' + NAME[tgt.t] + ' on ' + tgt.sq : '';
        why = lead + ' After ' + rSan + hit + ', ' + lc(standing(B.e, mover, who));
      }
    }
    if (cls === 'miss') {
      const missedMate = mateFor(A.e, mover);
      if (missedMate) parts.push('There was a checkmate in ' + missedMate + ' here!');
      else if (c.prev && c.prev.san) parts.push(who.oppS.replace(/^./, (x) => x.toUpperCase()) + ' last move, ' + B_(c.prev.san) + ', was a mistake, and this move lets ' + (c.isYou ? 'them' : who.opp) + ' off the hook.');
      else parts.push('There was a chance to punish ' + who.oppS + ' last move.');
    }
    if (why) parts.push(why);
    if (best && best !== u) parts.push(bestWhy(cls === 'miss' ? 'The move was' : 'Best was'));
    return finish();

    function finish() {
      res.title = m.san + ' is ' + PHRASE[cls];
      res.evals = A && B ? evText(A.e) + ' → ' + evText(B.e) : '';
      return res;
    }
  }
  const PHRASE = { brilliant: 'brilliant', great: 'a great move', best: 'the best move', excellent: 'excellent', good: 'good', book: 'a book move', inaccuracy: 'an inaccuracy', mistake: 'a mistake', miss: 'a miss', blunder: 'a blunder' };

  // ---------- threats and hints (for live play) ----------
  // What the opponent threatens if `color` passed: material they'd win, or a mate.
  function threatsAgainst(fen, color) {
    const out = [];
    const mates = mateMoves(fen, other(color));
    if (mates.length) out.push({ kind: 'mate', u: uciOf(mates[0]), san: mates[0].san });
    const f = asTurn(fen, other(color));
    if (!f) return out;
    const g = new Chess(f);
    hangers(fen, color, 1).forEach((h) => {
      // the cheapest capture that wins it, to draw as an arrow
      const caps = g.moves({ verbose: true }).filter((m) => m.to === h.sq).sort((x, y) => VAL[x.piece] - VAL[y.piece]);
      out.push({ kind: 'piece', t: h.t, sq: h.sq, v: h.v, u: caps.length ? uciOf(caps[0]) : null, by: caps.length ? caps[0].piece : null });
    });
    return out;
  }
  // A nudge toward the best move without giving it away.
  function hintFor(fen, A) {
    const best = A && A.lines && A.lines[0] ? A.lines[0].u : null;
    if (!best) return null;
    const mover = turnOf(fen);
    const who = whoFor(mover, true);
    const f = motifs(fen, best);
    const mIn = mateFor(A.e, mover);
    const piece = NAME[f.m.piece];
    let idea;
    if (f.mate) idea = 'You can checkmate in one move! Look at every check.';
    else if (mIn) idea = 'There’s a forced checkmate in ' + mIn + '. Start with a forcing move: look at every check.';
    else if (f.fork) idea = 'Look for a fork: one piece can attack two things at once.';
    else if (f.pin || f.skewer) idea = 'Look along the lines: there’s a ' + (f.pin ? 'pin' : 'skewer') + '.';
    else if (f.discovered) idea = 'Move one piece out of the way of another: a discovered attack is possible.';
    else if (f.captured && f.won >= VAL[f.captured] && VAL[f.captured] >= 1) idea = 'Something is undefended. Look for a free capture.';
    else if (f.saved.length) idea = who.Your + ' ' + NAME[f.saved[0].t] + ' on ' + f.saved[0].sq + ' is in danger. Deal with that first.';
    else if (f.mateThreat.length) idea = 'Look for a move that threatens checkmate.';
    else if (f.castle) idea = 'It’s a good moment to get your king safe.';
    else if (f.develops) idea = 'Bring another piece into the game.';
    else if (f.threats.length) idea = 'You can attack something that isn’t well defended.';
    else idea = 'Think about improving your ' + piece + '.';
    return { idea, piece: f.m.piece, from: f.from, to: f.to, san: f.san };
  }

  return {
    VAL, NAME, SIDE, other, mv, uciOf, esc, wpW, wpFor, mateFor, evText, cpScore, terminalEval, parseB, attacksFrom, attackersOf,
    seeOn, hangers, mateMoves, motifs, lineOutcome, goodPoints, standing, numbered, sanOf, whoFor, matText, listPieces,
    classify, sacrifice, gameAccuracy, explain, threatsAgainst, hintFor, PHRASE, joinPts, flipTurn,
    needsPlayedScore, qGain, qStats, positionCmd, terminalAt
  };
});
