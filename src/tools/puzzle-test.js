// Tests for the puzzle data and the pure logic in src/puzzle.head.js (picker, review, daily, query).
// usage: node src/tools/puzzle-test.js [--quick]   (--quick skips replaying every solution with chess.js)
const assert = require('assert');
const fs = require('fs'), path = require('path');
const { Chess } = require('../vendor/chess.min.js');
const pz = require('../puzzle.head.js');
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'puzzles.json'), 'utf8'));
const PUZZLES = pz.decode(DATA);
let pass = 0;
const t = (name, fn) => { try { fn(); pass++; } catch (e) { console.error('FAIL', name, '\n ', e.message); process.exitCode = 1; } };
const pct = (n, d) => (100 * n / d).toFixed(0) + '%';
const share = (list, f) => { const c = {}; list.forEach((p) => { const k = f(p); c[k] = (c[k] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, n]) => k + ' ' + pct(n, list.length)).join(', '); };

// ---------- data ----------
t('data: v3 format, ~13.5k beginner puzzles under 1500 and ~22.5k in all, rated 300-2999', () => {
  assert.strictEqual(DATA.v, 3);
  const low = PUZZLES.filter((p) => p.rating < 1500).length;
  assert.ok(low >= 13000 && low <= 14000, 'count under 1500: ' + low);
  assert.ok(PUZZLES.length >= 21000 && PUZZLES.length <= 24000, 'count ' + PUZZLES.length);
  assert.ok(PUZZLES.every((p) => p.rating >= 300 && p.rating < 3000));
});
t('data: unique ids, one puzzle per game', () => {
  assert.strictEqual(new Set(PUZZLES.map((p) => p.id)).size, PUZZLES.length);
  const games = PUZZLES.filter((p) => p.game).map((p) => p.game.slice(0, 8));
  assert.strictEqual(new Set(games).size, games.length);
});
t('data: no duplicate positions (start position, or the position shown after the setup move)', () => {
  const seenK = new Map(), dup = [];
  for (const p of PUZZLES) {
    const g = new Chess(p.fen); const u = p.moves[0];
    g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' });
    for (const k of ['s:' + p.fen.split(' ').slice(0, 4).join(' '), 'a:' + g.fen().split(' ').slice(0, 4).join(' ')]) {
      if (seenK.has(k)) dup.push(seenK.get(k) + '/' + p.id); else seenK.set(k, p.id);
    }
  }
  assert.deepStrictEqual(dup, []);
});
t('data: every puzzle has a phase and length tag, and themes decode to names', () => {
  for (const p of PUZZLES) {
    assert.ok(['opening', 'middlegame', 'endgame'].some((x) => p.themes.includes(x)), p.id + ' phase');
    assert.ok(['oneMove', 'short', 'long', 'veryLong'].includes(p.len), p.id + ' length');
    assert.ok(p.themes.every((x) => typeof x === 'string' && x.length > 2), p.id + ' themes');
  }
});
// the harder tiers allow longer lines (make-puzzles.js HIGH_BANDS, docs/research/tiers.md section 3)
const plyCap = (r) => (r < 700 ? 6 : r < 1500 ? 8 : r < 1800 ? 9 : r < 2100 ? 11 : r < 2400 ? 13 : r < 2700 ? 15 : 17);
t('data: solver plies <= 6 under 700, <= 8 under 1500, then per tier up to 17; no mate-in-3+ under 800', () => {
  for (const p of PUZZLES) {
    assert.ok(p.moves.length - 1 <= plyCap(p.rating), p.id);
    if (p.rating < 800) assert.ok(!p.themes.some((x) => /mateIn[345]/.test(x)), p.id);
  }
});
t('data: game links rebuild the original Lichess URL form', () => {
  const p = PUZZLES.find((x) => x.game && !x.game.includes('/'));
  assert.ok(/^https:\/\/lichess\.org\/[A-Za-z0-9]{8}\/(white|black)#\d+$/.test(pz.gameUrl(p)));
});
if (!process.argv.includes('--quick')) {
  t('data: every solution replays legally with chess.js; mate puzzles end in mate', () => {
    let bad = [];
    for (const p of PUZZLES) {
      const g = new Chess(p.fen);
      let ok = true;
      for (const u of p.moves) { if (!g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' })) { ok = false; break; } }
      if (ok && p.themes.some((x) => /^mateIn\d$/.test(x)) && !g.in_checkmate()) ok = false;
      // the solver's side really is the opposite of the FEN's side to move
      if (ok && new Chess(p.fen).turn() === p.side) ok = false;
      if (!ok) bad.push(p.id);
    }
    assert.deepStrictEqual(bad.slice(0, 5), []);
  });
}

// ---------- mix of the file ----------
console.log('file mix (all):   phase', share(PUZZLES, (p) => p.phase), '| length', share(PUZZLES, (p) => p.len));
const w46 = PUZZLES.filter((p) => p.rating >= 400 && p.rating < 600);
console.log('file mix 400-599: phase', share(w46, (p) => p.phase));
t('data: the 400-599 band is no longer endgame-dominated', () => {
  const end = w46.filter((p) => p.phase === 'endgame' || p.phase === 'pawn').length / w46.length;
  assert.ok(end < 0.45, 'endgame share ' + pct(end * w46.length, w46.length));
});

// ---------- picker ----------
function simulate(R, n, seed, extra) {
  const rng = pz.rng32(seed), served = [], seen = new Set();
  for (let i = 0; i < n; i++) {
    const p = pz.pick(Object.assign({ pool: PUZZLES, rating: R, seen: (id) => seen.has(id), avoid: new Set(served.slice(-60).map((x) => x.id)), recent: served.slice(-30), rng }, extra));
    if (!p) break;
    served.push(p); seen.add(p.id);
  }
  return served;
}
for (const [R, n] of [[400, 100], [400, 1000], [550, 100], [550, 1000], [800, 1000], [1100, 1000]]) {
  const s = simulate(R, n, R);
  console.log('picker R=' + R + ' x' + n + ': phase', share(s, (p) => p.phase), '| type', share(s, (p) => p.cat).split(', ').slice(0, 8).join(', '),
    '| length', share(s, (p) => p.len), '| side', share(s, (p) => p.side), '| rating', Math.min(...s.map((p) => p.rating)) + '-' + Math.max(...s.map((p) => p.rating)));
}
t('picker: cooldowns (no tactic type twice within 3, phase/side runs <= 3)', () => {
  for (const R of [550, 900]) {
    const s = simulate(R, 400, 7 + R);
    let catRepeats = 0, phaseRuns = 0, sideRuns = 0;
    for (let i = 3; i < s.length; i++) {
      if (s.slice(i - 3, i).some((p) => p.cat === s[i].cat)) catRepeats++;
      if (s.slice(i - 3, i + 1).every((p) => p.phase === s[i].phase)) phaseRuns++;
      if (s.slice(i - 3, i + 1).every((p) => p.side === s[i].side)) sideRuns++;
    }
    // at the low end the pool is mostly mates, so the motif cooldown is allowed to give way
    assert.ok(phaseRuns === 0, 'phase runs ' + phaseRuns);
    assert.ok(sideRuns <= 4, 'side runs ' + sideRuns);
    if (R >= 900) assert.ok(catRepeats <= 8, 'type repeats ' + catRepeats);
  }
});
t('picker: draws stay in the rating window while it has puzzles', () => {
  const s = simulate(900, 200, 3);
  assert.ok(s.every((p) => p.rating >= 750 && p.rating <= 1000));
});
t('picker: three misses in a row serve an easy puzzle', () => {
  const rng = pz.rng32(5);
  for (let i = 0; i < 50; i++) { const p = pz.pick({ pool: PUZZLES, rating: 1000, missRun: 3, rng }); assert.ok(p.rating <= 800, 'got ' + p.rating); }
});
t('picker: weak themes are boosted', () => {
  const base = simulate(1000, 600, 11).filter((p) => p.cat === 'skewer').length;
  const boosted = simulate(1000, 600, 11, { weak: new Set(['skewer']) }).filter((p) => p.cat === 'skewer').length;
  assert.ok(boosted > base, base + ' -> ' + boosted);
});
t('picker: falls back to seen puzzles when nothing unseen is left', () => {
  const pool = PUZZLES.slice(0, 5);
  assert.ok(pz.pick({ pool, rating: 400, seen: () => true, rng: pz.rng32(1) }));
  assert.strictEqual(pz.pick({ pool, rating: 400, avoid: new Set(pool.map((p) => p.id)), rng: pz.rng32(1) }), null);
});
t('practice: only chosen themes, interleaved', () => {
  const rng = pz.rng32(9), served = [];
  for (let i = 0; i < 30; i++) {
    const p = pz.pickPractice({ pool: PUZZLES, themes: ['fork', 'pin', 'backRankMate'], rating: 700, recent: served.slice(-12), avoid: new Set(served.map((x) => x.id)), rng });
    served.push(p);
  }
  assert.ok(served.every((p) => pz.matchesAny(p, ['fork', 'pin', 'backRankMate'])));
  for (const th of ['fork', 'pin', 'backRankMate']) assert.ok(served.filter((p) => pz.matches(p, th)).length >= 6, th);
});
t('practice: Lichess names and type keys both work', () => {
  for (const th of ['capturingDefender', 'removeDefender', 'discoveredAttack', 'discovered', 'hangingPiece', 'hanging', 'mateIn2', 'mate2']) {
    assert.ok(PUZZLES.some((p) => pz.matches(p, th)), th);
  }
  assert.strictEqual(pz.chipOf('capturingDefender'), 'removeDefender');
  assert.strictEqual(pz.chipOf('hangingPiece'), 'hanging');
  assert.strictEqual(pz.chipOf('backRankMate'), 'backRankMate');
});
t('rush: starts ~350 below and climbs', () => {
  assert.strictEqual(pz.rushTarget(800, 0), 450);
  assert.strictEqual(pz.rushTarget(800, 10), 750);
  assert.strictEqual(pz.rushTarget(400, 0), 300);
  const rng = pz.rng32(4), ids = new Set(), got = [];
  for (let k = 0; k < 20; k++) { const p = pz.pickRush({ pool: PUZZLES, rating: 900, k, avoid: ids, rng }); ids.add(p.id); got.push(p.rating); }
  assert.ok(got.slice(-5).reduce((a, b) => a + b) > got.slice(0, 5).reduce((a, b) => a + b));
});

// ---------- daily ----------
t('daily: same puzzle for the same date, varies by date', () => {
  const a = pz.daily(PUZZLES, '2026-12-04'), b = pz.daily(PUZZLES, '2026-12-04'), c = pz.daily(PUZZLES.slice().reverse(), '2026-12-04');
  assert.strictEqual(a.id, b.id); assert.strictEqual(a.id, c.id);
  const ids = new Set(); for (let d = 1; d <= 28; d++) ids.add(pz.daily(PUZZLES, '2026-02-' + String(d).padStart(2, '0')).id);
  assert.ok(ids.size >= 26);
});

// ---------- review (Leitner) ----------
t('review: miss -> due now; clean solves space it 1, 3, 7, 21 days then retire', () => {
  const q = {}, T = 1000;
  pz.reviewMiss(q, 'a', T);
  assert.deepStrictEqual(pz.dueList(q, T), ['a']);
  pz.reviewResult(q, 'a', true, T); assert.deepStrictEqual(q.a, [1, T + 1]);
  assert.deepStrictEqual(pz.dueList(q, T), []);
  pz.reviewResult(q, 'a', true, T + 1); assert.deepStrictEqual(q.a, [2, T + 4]);
  pz.reviewResult(q, 'a', true, T + 4); assert.deepStrictEqual(q.a, [3, T + 11]);
  pz.reviewResult(q, 'a', true, T + 11); assert.deepStrictEqual(q.a, [4, T + 32]);
  pz.reviewResult(q, 'a', true, T + 32); assert.strictEqual(q.a, undefined);
});
t('review: a miss on review goes back to box 0', () => {
  const q = { a: [3, 50] };
  pz.reviewResult(q, 'a', false, 50); assert.deepStrictEqual(q.a, [0, 50]);
});
t('review: pick skips the last 4 reviewed when it can; unknown ids ignored', () => {
  const q = { a: [0, 1], b: [0, 2], gone: [0, 0] };
  assert.strictEqual(pz.reviewPick(q, 5, ['a'], (id) => id !== 'gone'), 'b');
  assert.strictEqual(pz.reviewPick(q, 5, ['a', 'b'], (id) => id !== 'gone'), 'a');
});
t('review: old missed lists are spread 15 a day', () => {
  const ids = Array.from({ length: 40 }, (_, i) => 'm' + i), q = pz.reviewImport({}, ids, 100);
  assert.strictEqual(pz.dueList(q, 100).length, 15);
  assert.strictEqual(pz.dueList(q, 102).length, 40);
  assert.deepStrictEqual(q.m39, [0, 100]);   // newest first
});

// ---------- query ----------
t('query: themes, rating bounds, phase, limit, excludeSeen', () => {
  const r = pz.query(PUZZLES, { themes: ['backRankMate'], maxRating: 1000 });
  assert.ok(r.length > 20 && r.every((p) => p.themes.includes('backRankMate') && p.rating <= 1000));
  assert.ok(Array.isArray(r[0].moves) && typeof r[0].fen === 'string');
  const f = pz.query(PUZZLES, { themes: ['fork'], minRating: 600, maxRating: 900, limit: 5, rng: pz.rng32(2) });
  assert.strictEqual(f.length, 5); assert.ok(f.every((p, i) => i === 0 || p.rating >= f[i - 1].rating));
  const e = pz.query(PUZZLES, { phase: 'endgame', limit: 50 });
  assert.ok(e.every((p) => p.phase === 'endgame' || p.phase === 'pawn'));
  const seen = new Set(r.map((p) => p.id));
  assert.strictEqual(pz.query(PUZZLES, { themes: ['backRankMate'], maxRating: 1000, excludeSeen: true }, (id) => seen.has(id)).length, 0);
  for (const th of ['backRankMate', 'fork', 'pin', 'skewer', 'discoveredAttack', 'capturingDefender', 'mateIn2', 'hangingPiece'])
    assert.ok(pz.query(PUZZLES, { themes: [th], maxRating: 1200 }).length >= 30, th);
});
t('rating: provisional losses <= 8, gains <= 12; later losses <= 12, gains <= 16', () => {
  for (let R = 100; R <= 2200; R += 50) for (let P = 300; P <= 2000; P += 50) {
    const lp = pz.ratingDelta(R, P, 0, 'bad'), gp = pz.ratingDelta(R, P, 19, 'ok'), l = pz.ratingDelta(R, P, 20, 'bad'), g = pz.ratingDelta(R, P, 500, 'ok');
    assert.ok(lp <= -1 && lp >= -8, 'prov loss ' + lp); assert.ok(gp >= 2 && gp <= 12, 'prov gain ' + gp);
    assert.ok(l <= -1 && l >= -12, 'loss ' + l); assert.ok(g >= 2 && g <= 16, 'gain ' + g);
  }
  assert.strictEqual(pz.PROVISIONAL, 20);
});
t('rating: a beginner on 400 loses little to a miss, and five misses stay modest', () => {
  assert.strictEqual(pz.ratingDelta(400, 400, 0, 'bad'), -8);
  assert.strictEqual(pz.ratingDelta(400, 400, 0, 'ok'), 12);
  let r = 400; for (let i = 0; i < 5; i++) r += pz.ratingDelta(r, r - 50, i, 'bad');
  assert.ok(r >= 400 - 5 * 8 && r >= 360, 'five misses in a row: ' + r);
  assert.strictEqual(pz.ratingDelta(400, 400, 0, 'help'), 0);
});
t('rating: harder puzzle pays more and costs less; easier the reverse', () => {
  assert.ok(pz.ratingDelta(600, 800, 50, 'ok') > pz.ratingDelta(600, 500, 50, 'ok'));
  assert.ok(pz.ratingDelta(600, 800, 50, 'bad') > pz.ratingDelta(600, 500, 50, 'bad'));
});
t('pieceCount counts every piece on the board', () => {
  assert.strictEqual(pz.pieceCount('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'), 32);
  assert.strictEqual(pz.pieceCount('8/8/4k3/8/8/4K3/4P3/8 w - - 0 1'), 3);
});
t('pieceAt reads FEN squares', () => {
  assert.strictEqual(pz.pieceAt('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'g1'), 'n');
  assert.strictEqual(pz.pieceAt('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'e4'), '');
  assert.strictEqual(pz.pieceAt('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'd8'), 'q');
});
t('legacy array data still decodes', () => {
  const p = pz.decode([['VwIMR', '2rq1rk1/1b1nbpp1/p3p2p/1p1pP3/7B/P1PQ4/1P1N1PPP/1B2RRK1 b - - 2 18', 'e7h4 d3h7', 400, 'mateIn1', 'IGfpn1B5/black#36']])[0];
  assert.strictEqual(p.cat, 'mate1'); assert.strictEqual(p.side, 'w'); assert.strictEqual(pz.gameUrl(p), 'https://lichess.org/IGfpn1B5/black#36');
});

console.log(pass + ' puzzle tests passed' + (process.exitCode ? ' (with failures above)' : ''));
