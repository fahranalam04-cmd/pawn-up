// Tests for the difficulty tiers: src/tiers.json, the tier and offset pickers in src/tiers.js, the band-aware filter in
// make-puzzles.js (unchanged below 1500), and that backups carry the setting. No database needed.
// usage: node src/tools/tiers-test.js
// (The Puzzles tab side, i.e. unrated ladder solves, Back, and old saves loading with the default, is in puzzle-smoke.js.)
const assert = require('assert');
const fs = require('fs'), path = require('path'), crypto = require('crypto'), vm = require('vm');
const pz = require('../puzzle.head.js');
const TR = require('../tiers.js');
const MP = require('./make-puzzles.js');
const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'puzzles.json'), 'utf8'));
const PUZZLES = pz.decode(DATA);
let pass = 0;
const t = (name, fn) => { try { fn(); pass++; } catch (e) { console.error('FAIL', name, '\n ', e.message); process.exitCode = 1; } };
const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

// ---------- tiers.json ----------
const TIERS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'tiers.json'), 'utf8'));
t('tiers.json: the shape the Go API reads, contiguous bands from 0, unique ids, short blurbs', () => {
  assert.ok(Array.isArray(TIERS) && TIERS.length === 8);
  assert.strictEqual(new Set(TIERS.map((x) => x.id)).size, TIERS.length);
  TIERS.forEach((x, i) => {
    assert.ok(typeof x.id === 'string' && /^[a-z]+$/.test(x.id), 'id ' + x.id);
    assert.ok(typeof x.name === 'string' && x.name.length > 2);
    assert.ok(Number.isInteger(x.min) && Number.isInteger(x.max) && x.max > x.min, x.id + ' band');
    assert.ok(typeof x.blurb === 'string' && x.blurb.length > 40 && x.blurb.length < 220, x.id + ' blurb length');
    assert.ok((x.blurb.match(/[.!?](\s|$)/g) || []).length <= 2, x.id + ' blurb is 1-2 sentences');
    if (i) assert.strictEqual(x.min, TIERS[i - 1].max + 1, x.id + ' starts where the previous tier ends');
  });
  assert.strictEqual(TIERS[0].min, 0);
  assert.deepStrictEqual(TIERS.map((x) => x.min), [0, 900, 1200, 1500, 1800, 2100, 2400, 2700]);
  assert.deepStrictEqual(TR.TIERS, TIERS);
});

// ---------- the pool per tier ----------
const counts = TIERS.map((x) => TR.poolOf(PUZZLES, x).list.length);
console.log('puzzles per tier:', TIERS.map((x, i) => x.name + ' ' + counts[i]).join(', '), '· total', PUZZLES.length);
t('pool: every tier has enough puzzles (>= 2000, the top tier >= 350) and the tiers cover the whole pool', () => {
  TIERS.forEach((x, i) => assert.ok(counts[i] >= (i === TIERS.length - 1 ? 350 : 2000), x.name + ' has ' + counts[i]));
  assert.strictEqual(counts.reduce((s, n) => s + n, 0), PUZZLES.length);
  // every puzzle sits in exactly one tier by the raw min/max in tiers.json (what the Go API uses)
  for (const p of PUZZLES) assert.strictEqual(TIERS.filter((x) => p.rating >= x.min && p.rating <= x.max).length, 1, p.id + ' ' + p.rating);
  assert.strictEqual(TR.rangeText(TIERS[0]), 'up to 899'); assert.strictEqual(TR.rangeText(TIERS[7]), '2700+');
  assert.strictEqual(TR.tierOf(399).id, 'starter'); assert.strictEqual(TR.tierOf(2999).id, 'supergm'); assert.strictEqual(TR.tierOf(1500).id, 'advanced');
});
t('pool: the hard tiers are hard in the way tiers.md describes (long, quiet, defensive), not just higher numbers', () => {
  const share = (id, f) => { const L = TR.poolOf(PUZZLES, TR.byId(id)).list; return L.filter(f).length / L.length; };
  const solverMoves = (id) => mean(TR.poolOf(PUZZLES, TR.byId(id)).list.map((p) => Math.ceil((p.moves.length - 1) / 2)));
  const has = (k) => (p) => p.themes.includes(k);
  assert.ok(solverMoves('master') >= 2.8 && solverMoves('grandmaster') >= 3.2 && solverMoves('supergm') >= 3.4, 'solver moves');
  assert.ok(share('master', has('quietMove')) >= 0.08 && share('master', has('defensiveMove')) >= 0.11, 'Master quiet/defensive');
  assert.ok(share('grandmaster', has('quietMove')) >= 0.14 && share('grandmaster', has('defensiveMove')) >= 0.16, 'GM quiet/defensive');
  assert.ok(share('supergm', has('quietMove')) >= 0.2 && share('supergm', has('defensiveMove')) >= 0.2, 'Super-GM quiet/defensive');
  assert.ok(share('grandmaster', has('veryLong')) >= 0.3 && share('supergm', has('endgame')) >= 0.55, 'GM veryLong, Super-GM endgames');
  assert.ok(share('expert', has('zugzwang')) > 0 && share('supergm', has('zugzwang')) >= 0.03, 'zugzwang allowed up top');
});

// ---------- make-puzzles.js: the filter below 1500 is the old one, byte for byte ----------
// verbatim copy of reject() before the difficulty tiers (git: src/tools/make-puzzles.js on main)
const HOSTILE = new Set(['zugzwang', 'equality', 'enPassant', 'underPromotion', 'castling', 'bishopEndgame', 'knightEndgame', 'queenRookEndgame', 'mateIn4', 'mateIn5', 'veryLong']);
const ADVANCED = new Set(['quiet', 'interference', 'intermezzo', 'xray', 'defence', 'sacrifice', 'zugzwang']);
const META = new Set(['opening', 'middlegame', 'endgame', 'oneMove', 'short', 'long', 'veryLong', 'advantage', 'crushing', 'mate', 'master', 'masterVsMaster', 'superGM']);
function legacyReject(r, t, plies, cat) {
  if (plies > (r < 700 ? 6 : 8)) return 'length';
  if (t.includes('underPromotion') || t.includes('mateIn5')) return 'hostile';
  if (r < 800 && (t.includes('mateIn3') || t.includes('veryLong'))) return 'hostile';
  if (r < 1000 && t.some((x) => HOSTILE.has(x))) return 'hostile';
  const real = t.filter((x) => !META.has(x));
  if (real.length && real.every((x) => HOSTILE.has(x))) return 'hostile';
  if (r < 700 && ADVANCED.has(cat) && !(t.includes('oneMove') || t.includes('short'))) return 'advanced';
  return null;
}
const legacyTier = (rd, pop, plays, r) => (rd <= 90 && plays >= 500 && pop >= 85 ? 1 : rd <= 90 && plays >= 500 && pop >= 70 ? 2
  : r < 700 && rd <= 110 && plays >= 300 && pop >= 70 ? 3 : 0);
const THEMES = [...new Set([...HOSTILE, ...META, ...MP.KEEP, 'quietMove', 'defensiveMove', 'intermezzo', 'mateIn3', 'mateIn4', 'mateIn5', 'sacrifice'])];
t('make-puzzles: reject() and the quality tiers below 1500 match the old ones on 200,000 random rows', () => {
  const rng = pz.rng32(1500);
  for (let i = 0; i < 200000; i++) {
    const r = 300 + Math.floor(rng() * 1200), plies = 1 + Math.floor(rng() * 18);
    const th = THEMES.filter(() => rng() < 0.12);
    const cat = pz.catOf(th);
    assert.strictEqual(MP.reject(r, th, plies, cat), legacyReject(r, th, plies, cat), JSON.stringify([r, th, plies]));
    const rd = 60 + Math.floor(rng() * 80), pop = 50 + Math.floor(rng() * 51), plays = 200 + Math.floor(rng() * 600);
    assert.strictEqual(MP.tierOf(rd, pop, plays, r), legacyTier(rd, pop, plays, r));
  }
});
t('make-puzzles: above 1500 the filter only relaxes, with the per-tier length caps (9/11/13/15/17 plies)', () => {
  const rng = pz.rng32(2100);
  for (let i = 0; i < 100000; i++) {
    const r = 1500 + Math.floor(rng() * 1500), plies = 1 + Math.floor(rng() * 18);
    const th = THEMES.filter(() => rng() < 0.12);
    const cat = pz.catOf(th);
    if (legacyReject(r, th, plies, cat) === null) assert.strictEqual(MP.reject(r, th, plies, cat), null, 'old puzzle now rejected ' + JSON.stringify([r, th, plies]));
  }
  for (const [r, cap] of [[1500, 9], [1800, 11], [2100, 13], [2400, 15], [2700, 17], [2999, 17]]) {
    assert.strictEqual(MP.reject(r, ['fork', 'middlegame'], cap, 'fork'), null, r + ' at ' + cap);
    assert.strictEqual(MP.reject(r, ['fork', 'middlegame'], cap + 1, 'fork'), 'length', r + ' over ' + cap);
  }
  assert.strictEqual(MP.reject(1600, ['zugzwang', 'endgame'], 5, 'zugzwang'), null, 'zugzwang allowed from Advanced');
  assert.strictEqual(MP.reject(1600, ['underPromotion', 'endgame'], 5, 'other'), 'hostile');
  assert.strictEqual(MP.reject(2500, ['underPromotion', 'endgame'], 5, 'other'), null, 'under-promotion from Grandmaster');
  assert.strictEqual(MP.tierOf(80, 75, 350, 2750), 2, 'relaxed quality at 2700+');
  assert.strictEqual(MP.tierOf(80, 75, 350, 2650), 0);
});
// sha256 of the rows under 1500 in src/puzzles.json before the difficulty tiers (13,475 rows). Regenerating with
// --exclude replaces excluded beginner puzzles and changes this on purpose: then update the hash and say so in the commit.
const LOW_SHA = 'c9605864b328a8bcaa8efbc099f5530a65cab6b4bbb735e0f0b218f9ebe641f7';
t('puzzles.json: the beginner rows under 1500 are exactly the previous set (ids, order and content)', () => {
  const low = DATA.p.filter((p) => p[3] < 1500);
  assert.strictEqual(low.length, 13475);
  assert.strictEqual(crypto.createHash('sha256').update(JSON.stringify(low)).digest('hex'), LOW_SHA);
});

// ---------- offsets: rated, centred on your rating + offset ----------
function run(fn, n, seed) {
  const rng = pz.rng32(seed), served = [], seen = new Set();
  for (let i = 0; i < n; i++) {
    const p = fn({ pool: PUZZLES, seen: (id) => seen.has(id), avoid: new Set(served.slice(-60).map((x) => x.id)), recent: served.slice(-30), rng });
    if (!p) break;
    served.push(p); seen.add(p.id);
  }
  return served;
}
t('offsets: Normal is exactly the plain rated pick (same seed, same puzzles)', () => {
  for (const R of [400, 700, 1100]) {
    const a = run((o) => pz.pick(Object.assign(o, { rating: R })), 150, R).map((p) => p.id);
    const b = run((o) => TR.pickOffset(Object.assign(o, { rating: R, off: 0 })), 150, R).map((p) => p.id);
    assert.deepStrictEqual(b, a, 'R=' + R);
  }
});
t('offsets: Easier / Harder / Hardest move the centre by about -300 / +300 / +600, clamped to 400-2850', () => {
  for (const R of [800, 1200, 1700]) {
    const ms = TR.OFFSETS.map((o) => mean(run((x) => TR.pickOffset(Object.assign(x, { rating: R, off: o.off })), 200, R + o.off).map((p) => p.rating)));
    console.log('offsets R=' + R + ':', TR.OFFSETS.map((o, i) => o.name + ' ' + ms[i].toFixed(0)).join(', '));
    for (let i = 1; i < ms.length; i++) assert.ok(ms[i] > ms[i - 1] + 150, 'R=' + R + ' ' + ms.join(' '));
    TR.OFFSETS.forEach((o, i) => { if (o.off) assert.ok(Math.abs(ms[i] - TR.offsetTarget(R, o.off)) < 110, 'R=' + R + ' ' + o.name + ' mean ' + ms[i]); });
  }
  assert.strictEqual(TR.offsetTarget(400, -300), 400); assert.strictEqual(TR.offsetTarget(2500, 600), 2850);
  const top = run((x) => TR.pickOffset(Object.assign(x, { rating: 2500, off: 600 })), 100, 9).map((p) => p.rating);
  assert.ok(top.every((r) => r >= 2700), 'a 2500 player on Hardest gets the 2700+ tier, min ' + Math.min(...top));
});
t('offsets: three misses in a row serve one puzzle about 300 below the chosen level', () => {
  const rng = pz.rng32(77);
  for (let i = 0; i < 40; i++) {
    const p = TR.pickOffset({ pool: PUZZLES, rating: 1000, off: 600, missRun: 3, rng });
    assert.ok(p.rating >= 1600 - 450 && p.rating <= 1600 - 200, 'got ' + p.rating);
  }
});

// ---------- the ladder: one tier only ----------
t('ladder: never leaves its tier, also when the tier is used up or after misses; misses drift to its bottom 100', () => {
  for (const tier of TIERS) {
    const [lo, hi] = TR.bandOf(tier);
    const s = run((o) => TR.pickTier(Object.assign(o, { tier })), 120, tier.min);
    assert.ok(s.length === 120 && s.every((p) => p.rating >= lo && p.rating <= hi), tier.id + ' left its band');
    const rng = pz.rng32(tier.max);
    const all = TR.poolOf(PUZZLES, tier);
    for (let i = 0; i < 30; i++) {
      const p = TR.pickTier({ pool: PUZZLES, tier, missRun: 3, rng });
      assert.ok(p.rating >= all.lo && p.rating <= all.lo + 100, tier.id + ' after 3 misses: ' + p.rating);
      const q = TR.pickTier({ pool: PUZZLES, tier, seen: () => true, rng });
      assert.ok(q && q.rating >= lo && q.rating <= hi, tier.id + ' when every puzzle is seen');
    }
  }
});
t('ladder: a Grandmaster or Super-GM draw keeps long and quiet lines (the beginner variety targets are off up there)', () => {
  for (const id of ['grandmaster', 'supergm']) {
    const tier = TR.byId(id), s = run((o) => TR.pickTier(Object.assign(o, { tier })), id === 'supergm' ? 200 : 300, 5);
    const pool = TR.poolOf(PUZZLES, tier).list;
    const vl = (L) => L.filter((p) => p.len === 'veryLong').length / L.length;
    assert.ok(vl(s) >= vl(pool) * 0.7, id + ' veryLong ' + vl(s).toFixed(2) + ' vs pool ' + vl(pool).toFixed(2));
  }
});

// ---------- ladder context survives Back / reload, also for rated ladder puzzles ----------
t('ladder context: rated and unrated ladder puzzles are both remembered; old saves stay unrated; misses go to the ladder count', () => {
  assert.strictEqual(TR.ladderKey({ ladder: 'club', unr: true }), 1);
  assert.strictEqual(TR.ladderKey({ ladder: 'club', unr: false }), 2, 'rated ladder puzzle');
  assert.strictEqual(TR.ladderKey({ ladder: null, unr: false }), 0);
  assert.strictEqual(TR.ladderKey({}), 0);
  const r = 1300; // a Club puzzle
  assert.deepStrictEqual(TR.ladderCtx(2, r), { ladder: 'club', unr: false }, 'rated stays rated');
  assert.deepStrictEqual(TR.ladderCtx(1, r), { ladder: 'club', unr: true }, 'a save from before this change (1) stays unrated');
  assert.deepStrictEqual(TR.ladderCtx(undefined, r), { ladder: null, unr: false });
  // a reload: the key survives JSON, and the context rebuilt from it matches the one the puzzle was served with
  for (const served of [{ ladder: 'club', unr: false }, { ladder: 'club', unr: true }]) {
    const S = { lkeys: {} };
    S.lkeys.abc = TR.ladderKey(served);
    const back = TR.ladderCtx(JSON.parse(JSON.stringify(S)).lkeys.abc, r);
    assert.deepStrictEqual(back, served);
  }
  // a miss on a revisited rated ladder puzzle counts on S.diff.miss, not S.missRun
  const S = { missRun: 1, diff: { miss: 0 } };
  TR.trackMiss(S, TR.ladderCtx(2, r).ladder, false, true);
  assert.deepStrictEqual([S.missRun, S.diff.miss], [1, 1]);
  TR.trackMiss(S, TR.ladderCtx(2, r).ladder, true, false);
  assert.deepStrictEqual([S.missRun, S.diff.miss], [1, 0]);
  TR.trackMiss(S, null, false, true); // a non-ladder rated puzzle still uses missRun
  assert.deepStrictEqual([S.missRun, S.diff.miss], [2, 0]);
  TR.trackMiss(S, null, true, false);
  assert.strictEqual(S.missRun, 0);
});
t('ladder context: puzzle.tail.js records the key for rated ladder puzzles and reads it back through the helpers', () => {
  const tail = fs.readFileSync(path.join(__dirname, '..', 'puzzle.tail.js'), 'utf8');
  assert.ok(/TR\.ladderKey\(ctx\)/.test(tail) && /TR\.ladderCtx\(S\.lkeys\[id\]/.test(tail) && /TR\.trackMiss\(S, cur\.ladder/.test(tail));
  assert.ok(!/ctx\.unr\) S\.lkeys/.test(tail), 'no longer records only unrated puzzles');
});

// ---------- backups carry the setting; an old backup still restores ----------
t('backup: a snapshot carries the difficulty in pawnup.v2; an old backup without it restores unchanged', () => {
  const store = {}, session = {};
  const mk = (o) => ({ getItem: (k) => (k in o ? o[k] : null), setItem: (k, v) => { o[k] = String(v); }, removeItem: (k) => { delete o[k]; },
    key: (i) => Object.keys(o)[i], get length() { return Object.keys(o).length; } });
  const el = () => new Proxy({ style: {}, dataset: {}, parentNode: { insertBefore() {} } }, { get: (o, k) => (k in o ? o[k] : () => el()), set: (o, k, v) => { o[k] = v; return true; } });
  const old = JSON.stringify({ rating: 640, solved: ['abc'], v3: 1 });
  const load = () => {
    const w = { localStorage: mk(store), sessionStorage: mk(session), document: { getElementById: () => el(), createElement: () => el(), querySelector: () => el() },
      setTimeout: () => {}, location: { reload() {} }, btoa: (s) => Buffer.from(s, 'binary').toString('base64'), atob: (s) => Buffer.from(s, 'base64').toString('binary'),
      escape, unescape, encodeURIComponent, decodeURIComponent, JSON, Date, Object, String, Number };
    w.window = w; w.self = w; w.top = w;
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'backup.js'), 'utf8'), vm.createContext(w));
    return w;
  };
  store['pawnup.v2'] = JSON.stringify({ rating: 900, diff: { kind: 'tier', off: 0, tier: 'master', rated: false, miss: 1, stats: { master: [3, 5] } } });
  const snap = load().PU.backup.snapshot();
  const back = load().PU.backup.parse(JSON.stringify(snap));
  assert.ok(back.ok && JSON.parse(back.data['pawnup.v2']).diff.tier === 'master', 'difficulty in the backup');
  // restore an old backup (no difficulty field): it is parked, then written on the next load, untouched
  session['pawnup-restore'] = JSON.stringify({ app: 'pawn-up', v: 1, saved: '2026-11-01T00:00:00Z', data: { 'pawnup.v2': old } });
  load();
  assert.strictEqual(store['pawnup.v2'], old);
  assert.ok(!('pawnup-restore' in session));
});

console.log(pass + ' tier tests passed');
