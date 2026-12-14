// Maia (human-like chess move prediction) in plain JavaScript.  Maia is a small lc0 network (6 residual blocks x 64
// filters, squeeze-excite, convolutional policy head) trained by the CSSLab (https://github.com/CSSLab/maia-chess,
// GPL-3.0) to predict the move a human of a given rating plays.  Only the policy head is run ("nodes = 1", which is
// how Maia is meant to be used), so one move is one forward pass of about 38 million multiply-adds.
//
// This file has two parts:
//   makeMaiaCore()   the pure maths: lc0 input encoder (INPUT_CLASSICAL_112_PLANE), forward pass, move index map.
//                    No DOM, no globals.  src/tools/maia-verify.js loads it in Node and checks it against lc0.
//   the page glue    a Worker (built from a blob, like Stockfish) that holds the weights and answers policy requests,
//                    and window.PU.Maia, which the bot brain in play.js calls.
//
// Weights are packed at build time by src/tools/make-maia.js (BN folded in, 11 bits with one scale per output channel) into
// src/maia-weights.json and inlined by src/build.js as <script type="text/plain" id="maiaW">.  Nothing is fetched.

function makeMaiaCore() {
  'use strict';
  const F = 64;            // filters
  const NB = 6;            // residual blocks
  const SEH = 8;           // squeeze-excite hidden units
  const POLC = 80;         // policy conv output channels (80 planes x 64 squares -> 1858 moves)
  const NIN = 112;         // input planes

  // ---------- move -> policy index ----------
  // The policy conv outputs 80 planes x 64 squares; plane p at square s is one move.  Same enumeration as
  // lczero-training/tf/lc0_az_policy_map.py: 56 queen-line planes (8 directions x 7 steps), 8 knight planes,
  // 9 under-promotion planes.  Moves are written from the side to move's point of view (rank-flipped for Black).
  const DIRS = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]];                // N NE E SE S SW W NW
  const KDIRS = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
  const PDIRS = [[-1, 1], [0, 1], [1, 1]];                                                              // NW N NE
  const PROMO = ['r', 'b', 'q'];
  const sqName = (f, r) => 'abcdefgh'[f] + (r + 1);
  const MOVE_IDX = new Map();
  (function build() {
    for (let d = 0; d < 8; d++) for (let st = 1; st <= 7; st++) for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const f2 = f + DIRS[d][0] * st, r2 = r + DIRS[d][1] * st;
      if (f2 < 0 || f2 > 7 || r2 < 0 || r2 > 7) continue;
      MOVE_IDX.set(sqName(f, r) + sqName(f2, r2), (d * 7 + st - 1) * 64 + r * 8 + f);
    }
    for (let d = 0; d < 8; d++) for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const f2 = f + KDIRS[d][0], r2 = r + KDIRS[d][1];
      if (f2 < 0 || f2 > 7 || r2 < 0 || r2 > 7) continue;
      MOVE_IDX.set(sqName(f, r) + sqName(f2, r2), (56 + d) * 64 + r * 8 + f);
    }
    for (let d = 0; d < 3; d++) for (let p = 0; p < 3; p++) for (let f = 0; f < 8; f++) {
      const f2 = f + PDIRS[d][0];
      if (f2 < 0 || f2 > 7) continue;
      MOVE_IDX.set(sqName(f, 6) + sqName(f2, 7) + PROMO[p], (64 + d * 3 + p) * 64 + 6 * 8 + f);
    }
  })();
  // uci: 'e2e4' / 'e7e8q' in real coordinates; black: whether Black is to move (the board is flipped for the network).
  // Castling is told apart by the caller (see policy()).  A pawn reaching the last rank is spelled with its piece (q, r, b); a knight
  // promotion is the plain pawn move (settled against lc0 in maia-verify.js).  Returns -1 if unknown.
  function moveIndex(uci, black, castle) {
    const flip = (c) => (black ? String(9 - +c) : c);
    // castling is the king "taking" its own rook: e1h1 / e1a1 (not e1g1 / e1c1, which is a queen or rook sliding there)
    const s = castle ? 'e1' + (uci[2] === 'g' ? 'h1' : 'a1') : uci[0] + flip(uci[1]) + uci[2] + flip(uci[3]);
    const pr = uci[4];
    if (pr) { const i = MOVE_IDX.get(s + PROMO_ALIAS[pr]); return i === undefined ? -1 : i; }
    const i = MOVE_IDX.get(s);
    return i === undefined ? -1 : i;
  }
  // how a UCI promotion letter is spelled in the table above
  const PROMO_ALIAS = { r: 'r', b: 'b', q: 'q', n: '' };

  // ---------- FEN ----------
  const TYPES = 'pnbrqk';
  const START_PLACEMENT = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
  function parseFen(fen) {
    const f = fen.split(' ');
    const pt = new Int8Array(64).fill(-1), pc = new Int8Array(64);
    const rows = f[0].split('/');
    for (let i = 0; i < 8; i++) {
      const rank = 7 - i; let file = 0;
      for (const ch of rows[i]) {
        if (ch >= '1' && ch <= '8') { file += +ch; continue; }
        const t = TYPES.indexOf(ch.toLowerCase());
        pt[rank * 8 + file] = t; pc[rank * 8 + file] = ch === ch.toUpperCase() ? 0 : 1; file++;
      }
    }
    return { pt, pc, turn: f[1] === 'b' ? 1 : 0, castle: f[2] || '-', ep: f[3] || '-', half: +f[4] || 0, key: f[0] + ' ' + f[1] + ' ' + f[2] };
  }
  const isStart = (p) => p.key === START_PLACEMENT + ' w KQkq';

  // ---------- input encoding (lc0 INPUT_CLASSICAL_112_PLANE) ----------
  // fens: the game so far, oldest first, the position to evaluate last.  Eight positions are used, each seen from the
  // side to move (ours = planes 0-5, theirs = 6-11, repetition = 12), then castling (104-107), side (108),
  // fifty-move count (109, raw), zeros (110), ones (111).  Missing history: a game that began at the start position
  // has empty planes; a game from any other FEN repeats its first position (lc0's default "fen_only" fill).
  function encode(fens) {
    const n = fens.length;
    const P = fens.map(parseFen);
    const cur = P[n - 1], me = cur.turn;
    const out = new Float32Array(NIN * 64);
    for (let i = 0; i < 8; i++) {
      const idx = n - 1 - i;
      let p = P[idx < 0 ? 0 : idx], pt = p.pt, pc = p.pc;
      if (idx < 0) {
        if (isStart(P[0])) break;
        // a position from a FEN: the copies show the move that led to it undone, when the FEN has an en passant square
        if (p.ep !== '-') {
          const f = p.ep.charCodeAt(0) - 97, r = +p.ep[1] - 1;
          const to = (r === 2 ? 3 : 4) * 8 + f, from = (r === 2 ? 1 : 6) * 8 + f;
          if (pt[to] === 0 && pt[from] === -1) { pt = Int8Array.from(pt); pc = Int8Array.from(pc); pt[from] = 0; pc[from] = pc[to]; pt[to] = -1; }
        }
      }
      const base = i * 13 * 64;
      for (let s = 0; s < 64; s++) {
        const t = pt[s]; if (t < 0) continue;
        const r = s >> 3, f = s & 7, rr = me === 0 ? r : 7 - r;
        out[base + ((pc[s] === me ? 0 : 6) + t) * 64 + rr * 8 + f] = 1;
      }
      // repetition: this position occurred before (same placement, side and castling, since the last irreversible move)
      let rep = false;
      for (let k = idx - 2; k >= 0 && k >= idx - P[idx < 0 ? 0 : idx].half; k -= 2) if (P[k].key === p.key) { rep = true; break; }
      if (rep) out.fill(1, base + 12 * 64, base + 13 * 64);
    }
    const c = cur.castle, us = me === 0 ? ['Q', 'K'] : ['q', 'k'], them = me === 0 ? ['q', 'k'] : ['Q', 'K'];
    if (c.includes(us[0])) out.fill(1, 104 * 64, 105 * 64);
    if (c.includes(us[1])) out.fill(1, 105 * 64, 106 * 64);
    if (c.includes(them[0])) out.fill(1, 106 * 64, 107 * 64);
    if (c.includes(them[1])) out.fill(1, 107 * 64, 108 * 64);
    if (me === 1) out.fill(1, 108 * 64, 109 * 64);
    out.fill(cur.half, 109 * 64, 110 * 64);
    out.fill(1, 111 * 64, 112 * 64);
    return out;
  }

  // ---------- weights ----------
  // Packed format (written by src/tools/make-maia.js), little endian:
  //   'MAIA', u8 version (2), u8 filters, u8 blocks, u8 se hidden, u8 policy channels, u8 bits per weight
  //   then in order: input conv, [conv1, conv2, se] x blocks, policy conv 1, policy conv 2
  //   conv: f32 scale[out], f32 bias[out], weights[out][in*9] as (q + 2^(bits-1)) in `bits` bits, LSB first, padded to a
  //         whole byte (w = q * scale, BN already folded in).  The input conv is followed by f32 w[out][9]: the
  //         raw fifty-move plane (109), whose values reach 100 and so can't afford rounding.
  //   se:   f32 w1[hidden][F], f32 b1[hidden], f32 w2[2F][hidden], f32 b2[2F]
  // Why 11 bits and not int8: Maia's policy is sharp, and int8 moved single move probabilities by up to 4 points
  // (11 bits: under 0.7) against lc0 in src/tools/maia-verify.js.
  function unpack(bytes) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes[0] !== 77 || bytes[1] !== 65 || bytes[2] !== 73 || bytes[3] !== 65 || bytes[4] !== 2) throw new Error('bad Maia weights');
    if (bytes[5] !== F || bytes[6] !== NB || bytes[7] !== SEH || bytes[8] !== POLC) throw new Error('unexpected Maia shape');
    const bits = bytes[9], half = 1 << (bits - 1), mask = (1 << bits) - 1;
    let p = 10;
    const f32 = (n) => { const a = new Float32Array(n); for (let i = 0; i < n; i++, p += 4) a[i] = dv.getFloat32(p, true); return a; };
    const conv = (out, inn) => {
      const scale = f32(out), bias = f32(out), n = out * inn * 9, K = inn * 9, w = new Float32Array(n);
      let acc = 0, have = 0;
      for (let i = 0; i < n; i++) {
        while (have < bits) { acc |= bytes[p++] << have; have += 8; }
        w[i] = ((acc & mask) - half) * scale[(i / K) | 0];
        acc >>>= bits; have -= bits;
      }
      if (have >= 8) throw new Error('Maia weights: misaligned');   // the encoder pads to a byte boundary
      return { w, b: bias, out, inn };
    };
    const m = { input: conv(F, NIN), res: [] };
    const r50 = f32(F * 9);
    for (let o = 0; o < F; o++) for (let t = 0; t < 9; t++) m.input.w[o * NIN * 9 + 109 * 9 + t] = r50[o * 9 + t];
    for (let i = 0; i < NB; i++) {
      const c1 = conv(F, F), c2 = conv(F, F);
      const se = { w1: f32(SEH * F), b1: f32(SEH), w2: f32(2 * F * SEH), b2: f32(2 * F) };
      m.res.push({ c1, c2, se });
    }
    m.pol1 = conv(F, F);
    m.pol2 = conv(POLC, F);
    if (p !== bytes.length) throw new Error('Maia weights: trailing bytes ' + (bytes.length - p));
    return prepare(m);
  }
  // the input layer is run sparsely: keep a copy laid out [input plane][tap][output filter]
  function prepare(m) {
    const K = NIN * 9, wt = new Float32Array(NIN * 9 * F), w = m.input.w;
    for (let o = 0; o < F; o++) for (let k = 0; k < K; k++) wt[k * F + o] = w[o * K + k];
    m.inT = wt;
    return m;
  }

  // ---------- forward pass ----------
  const col = new Float32Array(F * 9 * 64);
  const acc = new Float64Array(4 * 64);
  // 3x3 convolution, same padding, 64 input channels -> out channels (a multiple of 4) + bias [+ ReLU] [+ residual].
  function conv3(L, x, y, relu, skip) {
    const inn = L.inn, out = L.out, W = L.w, K = inn * 9;
    // im2col: row (c*9 + tap) holds channel c shifted by the tap, zero outside the board
    for (let c = 0; c < inn; c++) {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const o = (c * 9 + (dy + 1) * 3 + dx + 1) * 64, s = c * 64;
        for (let yy = 0; yy < 8; yy++) {
          const sy = yy + dy;
          if (sy < 0 || sy > 7) { for (let xx = 0; xx < 8; xx++) col[o + yy * 8 + xx] = 0; continue; }
          for (let xx = 0; xx < 8; xx++) { const sx = xx + dx; col[o + yy * 8 + xx] = sx < 0 || sx > 7 ? 0 : x[s + sy * 8 + sx]; }
        }
      }
    }
    for (let co = 0; co < out; co += 4) {
      for (let j = 0; j < 64; j++) { acc[j] = L.b[co]; acc[64 + j] = L.b[co + 1]; acc[128 + j] = L.b[co + 2]; acc[192 + j] = L.b[co + 3]; }
      const w0 = co * K, w1 = w0 + K, w2 = w1 + K, w3 = w2 + K;
      for (let k = 0; k < K; k++) {
        const a = W[w0 + k], b = W[w1 + k], c = W[w2 + k], d = W[w3 + k], o = k * 64;
        for (let j = 0; j < 64; j++) {
          const v = col[o + j];
          acc[j] += a * v; acc[64 + j] += b * v; acc[128 + j] += c * v; acc[192 + j] += d * v;
        }
      }
      for (let r = 0; r < 4; r++) {
        const o = (co + r) * 64;
        for (let j = 0; j < 64; j++) {
          let v = acc[r * 64 + j];
          if (skip) v += skip[o + j];
          y[o + j] = relu && v < 0 ? 0 : v;
        }
      }
    }
  }
  // the input layer: only the non-zero input values contribute (a position has well under 1000 of 7168)
  function convIn(m, planes, y) {
    const L = m.input, T = m.inT;
    const accIn = new Float64Array(64 * F);                 // [position][filter]
    for (let c = 0; c < NIN; c++) {
      for (let s = 0; s < 64; s++) {
        const v = planes[c * 64 + s];
        if (v === 0) continue;
        const r = s >> 3, f = s & 7;
        // this input square feeds output square (r - dy, f - dx) through tap (dy, dx)
        for (let dy = -1; dy <= 1; dy++) {
          const oy = r - dy; if (oy < 0 || oy > 7) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const ox = f - dx; if (ox < 0 || ox > 7) continue;
            const t = (c * 9 + (dy + 1) * 3 + dx + 1) * F, a = (oy * 8 + ox) * F;
            for (let o = 0; o < F; o++) accIn[a + o] += v * T[t + o];
          }
        }
      }
    }
    for (let o = 0; o < F; o++) for (let s = 0; s < 64; s++) { const v = accIn[s * F + o] + L.b[o]; y[o * 64 + s] = v < 0 ? 0 : v; }
  }
  function se(S, y, skip, out) {
    const pooled = new Float32Array(F), hid = new Float32Array(SEH), ex = new Float32Array(2 * F);
    for (let c = 0; c < F; c++) { let s = 0; for (let j = 0; j < 64; j++) s += y[c * 64 + j]; pooled[c] = s / 64; }
    for (let h = 0; h < SEH; h++) { let s = S.b1[h]; for (let c = 0; c < F; c++) s += S.w1[h * F + c] * pooled[c]; hid[h] = s > 0 ? s : 0; }
    for (let o = 0; o < 2 * F; o++) { let s = S.b2[o]; for (let h = 0; h < SEH; h++) s += S.w2[o * SEH + h] * hid[h]; ex[o] = s; }
    for (let c = 0; c < F; c++) {
      const g = 1 / (1 + Math.exp(-ex[c])), b = ex[F + c];
      for (let j = 0; j < 64; j++) { const v = g * y[c * 64 + j] + b + skip[c * 64 + j]; out[c * 64 + j] = v < 0 ? 0 : v; }
    }
  }
  // Raw policy-conv outputs for the given move indices (or all 80*64 when idx is null).
  function forward(m, planes, idx) {
    let x = new Float32Array(F * 64), t = new Float32Array(F * 64), u = new Float32Array(F * 64);
    convIn(m, planes, x);
    for (let i = 0; i < NB; i++) {
      const R = m.res[i];
      conv3(R.c1, x, t, true, null);
      conv3(R.c2, t, u, false, null);
      se(R.se, u, x, t);              // t = relu(se(u) + x)
      const tmp = x; x = t; t = tmp;
    }
    conv3(m.pol1, x, t, true, null);
    // policy conv (64 -> 80): only the outputs asked for
    const P = m.pol2, K = F * 9, W = P.w;
    const get = (c, y, xx) => (y < 0 || y > 7 || xx < 0 || xx > 7 ? 0 : t[c * 64 + y * 8 + xx]);
    const one = (e) => {
      const pl = e >> 6, s = e & 63, yy = s >> 3, xx = s & 7;
      let sum = P.b[pl];
      for (let c = 0; c < F; c++) {
        const wb = pl * K + c * 9;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += W[wb + (dy + 1) * 3 + dx + 1] * get(c, yy + dy, xx + dx);
      }
      return sum;
    };
    if (idx) return Float32Array.from(idx, (e) => (e < 0 ? -Infinity : one(e)));
    const all = new Float32Array(POLC * 64); for (let e = 0; e < all.length; e++) all[e] = one(e);
    return all;
  }
  // fens (oldest first, position to move last) + legal moves as UCI (e1g1 = castling) -> raw logits, one per move
  function policy(m, fens, ucis) {
    const cur = parseFen(fens[fens.length - 1]), black = cur.turn === 1;
    const castling = (u) => { const f = (u.charCodeAt(0) - 97) + 8 * (+u[1] - 1); return cur.pt[f] === 5 && u[0] === 'e' && Math.abs(u.charCodeAt(2) - 101) === 2 && u[1] === u[3]; };
    return forward(m, encode(fens), ucis.map((u) => moveIndex(u, black, castling(u))));
  }
  function softmax(logits, temp) {
    let top = -Infinity; for (const v of logits) if (v > top) top = v;
    const p = Array.from(logits, (v) => Math.exp((v - top) / (temp || 1)));
    const s = p.reduce((a, b) => a + b, 0);
    return p.map((v) => v / s);
  }
  return { encode, unpack, prepare, forward, policy, softmax, moveIndex, parseFen, MOVE_IDX };
}

// ---------- page glue ----------
// The worker: holds the unpacked networks and answers policy requests. Its source is built from the two functions
// (so the page needs no extra file): makeMaiaCore is the same code Node tests.
function maiaWorkerMain(makeCore) {
  const core = makeCore(), models = {};
  self.onmessage = (e) => {
    const d = e.data;
    try {
      if (d.t === 'load') {
        const bin = atob(d.b64), bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        models[d.model] = core.unpack(bytes);
        self.postMessage({ t: 'loaded', model: d.model });
      } else if (d.t === 'policy') {
        const t0 = performance.now(), lg = core.policy(models[d.model], d.fens, d.moves);
        self.postMessage({ t: 'policy', id: d.id, lg, ms: performance.now() - t0 }, [lg.buffer]);
      }
    } catch (err) { self.postMessage({ t: 'error', id: d.id, model: d.model, msg: String((err && err.message) || err) }); }
  };
}

// window.PU.Maia, used by the bot brain in play.js:
//   modelFor(rating) -> 1100 | 1500 | 1900 (the nearest network we ship)
//   warm(rating)     start the worker and load that network now, so the first bot move does not wait for it
//   policy(fens, ucis, rating) -> Promise<Float32Array | null>   raw logits for the moves, or null when Maia can't answer
//                    right now (not loaded yet, failed): the caller then plays that move with Stockfish.
//                    One console warning the first time that happens.
(function () {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const PU = (window.PU = window.PU || {});
  const IDS = [1100, 1500, 1900];
  const READY_MS = 2500, ANSWER_MS = 3000;
  let worker = null, dead = false, warned = false, seq = 0, bad = 0, weights = null;
  const waiting = new Map(), loading = new Map();
  const modelFor = (r) => IDS.reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a));
  const warn = (why) => { if (!warned) { warned = true; try { console.warn('[Pawn Up] Maia (human-like bot moves) is not available (' + why + '); the bots are using Stockfish for their moves.'); } catch (e) {} } };
  function die(why) {
    dead = true; warn(why);
    waiting.forEach((w) => { clearTimeout(w.t); w.res(null); }); waiting.clear();
    loading.forEach((l) => l.rej(new Error(why)));
    try { worker && worker.terminate(); } catch (e) {}
    worker = null;
  }
  function start() {
    if (worker || dead) return;
    try {
      const src = '(' + maiaWorkerMain.toString() + ')(' + makeMaiaCore.toString() + ')';
      worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'application/javascript' })));
    } catch (e) { die('no worker: ' + (e && e.message)); return; }
    worker.onerror = (e) => die('worker error: ' + (e && e.message));
    worker.onmessage = (e) => {
      const d = e.data;
      if (d.t === 'loaded') { const l = loading.get(d.model); if (l) l.res(); }
      else if (d.t === 'policy') { const w = waiting.get(d.id); if (w) { clearTimeout(w.t); waiting.delete(d.id); bad = 0; w.res(d.lg); } }
      else if (d.t === 'error') {
        const w = waiting.get(d.id), l = loading.get(d.model);
        if (w) { clearTimeout(w.t); waiting.delete(d.id); w.res(null); }
        else if (l) l.rej(new Error(d.msg));
        warn(d.msg);
        if (++bad >= 3) die(d.msg);
      }
    };
  }
  function load(model) {
    let l = loading.get(model);
    if (l) return l.p;
    l = {};
    l.p = new Promise((res, rej) => { l.res = res; l.rej = rej; });
    l.p.catch(() => {});
    loading.set(model, l);
    try {
      start();
      if (!worker) throw new Error('no worker');
      if (!weights) weights = JSON.parse(document.getElementById('maiaW').textContent);
      if (!weights[model]) throw new Error('no weights for ' + model);
      worker.postMessage({ t: 'load', model, b64: weights[model] });
    } catch (e) { loading.delete(model); die(String((e && e.message) || e)); }
    return l.p;
  }
  async function policy(fens, ucis, rating) {
    if (dead) return null;
    const model = modelFor(rating);
    const ready = await Promise.race([load(model).then(() => true, () => false), new Promise((r) => setTimeout(() => r(false), READY_MS))]);
    if (!ready || !worker) { warn(dead ? 'failed to load' : 'still loading'); return null; }
    return new Promise((res) => {
      const id = ++seq;
      const t = setTimeout(() => { waiting.delete(id); warn('no answer'); if (++bad >= 3) die('no answer'); res(null); }, ANSWER_MS);
      waiting.set(id, { res, t });
      worker.postMessage({ t: 'policy', id, model, fens: fens.slice(-200), moves: ucis });
    });
  }
  PU.Maia = { ids: IDS, modelFor, warm: (r) => { if (!dead) load(modelFor(r)).catch(() => {}); }, policy, get state() { return dead ? 'failed' : worker ? 'on' : 'idle'; } };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = { makeMaiaCore };
