// Tests for the puzzle path: the pure logic in src/path.js (stop bands, sets, the clear rule, unlocking, saved state) and
// the Puzzles tab driving it (src/puzzle.tail.js, run with progress.js against a stub DOM and real timers, ~25 s): path
// solves are unrated but earn XP, a stop resumes after a reload, old saves get the default path, backups carry it.
// usage: node src/tools/path-test.js
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
const { Chess } = require('../vendor/chess.min.js');
const pz = require('../puzzle.head.js');
const TR = require('../tiers.js');
const PA = require('../path.js');
const PUZZLES = pz.decode(JSON.parse(R('puzzles.json')));
const BY_ID = new Map(PUZZLES.map((p) => [p.id, p]));
let pass = 0;
const t = (name, fn) => { try { fn(); pass++; } catch (e) { console.error('FAIL', name, '\n ', e.stack || e.message); process.exitCode = 1; } };
const opts = (seed) => ({ pool: PUZZLES, seen: () => false, rng: pz.rng32(seed) });
const finishSet = (st, cleanList) => { let r = null; cleanList.forEach((c) => { r = PA.result(st, c, 10) || r; }); return r; };

// ---------- zones and stops ----------
console.log('stops per zone:', PA.ZONES.map((z) => z.name + ' ' + z.stops).join(', '), '· total', PA.TOTAL);
t('zones: one per tier in order, ~8-10 stops each, 70-90 stops in all, numbered 1..TOTAL', () => {
  assert.deepStrictEqual(PA.ZONES.map((z) => z.id), TR.TIERS.map((x) => x.id));
  PA.ZONES.forEach((z) => assert.ok(z.stops >= 8 && z.stops <= 10, z.id));
  assert.ok(PA.TOTAL >= 70 && PA.TOTAL <= 90);
  assert.strictEqual(PA.num(0, 0), 1);
  assert.strictEqual(PA.num(PA.ZONES.length - 1, PA.ZONES[PA.ZONES.length - 1].stops - 1), PA.TOTAL);
  assert.strictEqual(PA.SET, 8); assert.strictEqual(PA.NEED, 6);
});
t('bands: within each zone the stop sub-bands step up from the tier floor to its ceiling, stay inside the tier, and never share a puzzle', () => {
  PA.ZONES.forEach((z, zi) => {
    const sl = PA.slices(PUZZLES, zi), tier = TR.poolOf(PUZZLES, z.tier), [lo, hi] = TR.bandOf(z.tier);
    assert.strictEqual(sl.length, z.stops);
    assert.strictEqual(sl[0].lo, tier.lo, z.id + ' starts at the floor'); assert.strictEqual(sl[sl.length - 1].hi, tier.hi, z.id + ' ends at the ceiling');
    const ids = new Set();
    sl.forEach((s, i) => {
      assert.ok(s.list.length >= 40, z.id + ' stop ' + i + ' has ' + s.list.length);
      assert.ok(s.list.every((p) => p.rating >= lo && p.rating <= hi && p.rating >= s.lo && p.rating <= s.hi), z.id + ' stop ' + i + ' inside its band and tier');
      if (i) { assert.ok(s.lo >= sl[i - 1].hi, z.id + ' stop ' + i + ' starts where the last ended'); assert.ok(s.mid > sl[i - 1].mid, z.id + ' stop ' + i + ' is harder'); }
      s.list.forEach((p) => { assert.ok(!ids.has(p.id)); ids.add(p.id); });
    });
    assert.strictEqual(ids.size, tier.list.length, z.id + ' slices cover the tier');
  });
  console.log('  sub-bands:', PA.ZONES.map((z, zi) => z.name + ' ' + PA.slices(PUZZLES, zi).map((s) => s.lo + '-' + s.hi).join(' ')).join(' | '));
});

// ---------- start zone, what is open ----------
t('start zone: from the puzzle rating (tierOf); earlier zones open to replay, the start zone stop by stop, higher zones locked with a jump at their first stop', () => {
  for (const [r, z] of [[400, 0], [899, 0], [900, 1], [1350, 2], [1500, 3], [2050, 4], [2399, 5], [2500, 6], [2750, 7], [undefined, 0], [NaN, 0]]) assert.strictEqual(PA.startZone(r), z, 'rating ' + r);
  const st = PA.fresh(1350);
  assert.deepStrictEqual([st.base, st.at, st.open], [2, [2, 0], [0, 1, 2]]);
  assert.strictEqual(PA.status(st, 2, 0), 'current');
  assert.strictEqual(PA.status(st, 0, 7), 'open', 'below the start zone: any stop');
  assert.strictEqual(PA.status(st, 1, 9), 'open');
  assert.strictEqual(PA.status(st, 2, 1), 'locked', 'the start zone opens stop by stop');
  assert.strictEqual(PA.status(st, 3, 0), 'jump'); assert.strictEqual(PA.status(st, 3, 1), 'locked'); assert.strictEqual(PA.status(st, 7, 0), 'jump');
  assert.ok(!PA.select(st, 2, 3) && !PA.select(st, 4, 2), 'locked stops cannot be selected');
  assert.ok(PA.select(st, 0, 4) && st.at[0] === 0 && st.at[1] === 4, 'an earlier zone stop can be replayed');
});

// ---------- the clear rule and retries ----------
t('clear rule: 6 of 8 first try clears and walks the pawn on; 5 of 8 does not, and the retry draws a fresh set', () => {
  const st = PA.fresh(400);
  const a = PA.start(st, opts(1));
  assert.strictEqual(a.ids.length, 8); assert.strictEqual(new Set(a.ids).size, 8);
  const sl = PA.slice(PUZZLES, 0, 0);
  assert.ok(a.ids.every((id) => sl.ids.has(id)), 'the set comes from the stop\'s sub-band');
  let r = finishSet(st, [1, 1, 1, 1, 1, 0, 0, 0].map(Boolean));
  assert.deepStrictEqual([r.ok, r.n], [false, 5]);
  assert.deepStrictEqual(st.at, [0, 0], 'a failed stop keeps the pawn'); assert.strictEqual(st.cur, null); assert.strictEqual(st.anim, false);
  assert.ok(!PA.isDone(st, 0, 0)); assert.strictEqual(PA.status(st, 0, 1), 'locked');
  const b = PA.start(st, opts(2));
  assert.ok(b.ids.every((id) => !a.ids.includes(id)), 'retry: a fresh set, nothing repeated');
  r = finishSet(st, [1, 0, 1, 1, 0, 1, 1, 1].map(Boolean));
  assert.deepStrictEqual([r.ok, r.n, r.xp], [true, 6, 80]);
  assert.deepStrictEqual(st.at, [0, 1]); assert.deepStrictEqual(r.from, [0, 0]); assert.deepStrictEqual(r.to, [0, 1]); assert.strictEqual(st.anim, true);
  assert.strictEqual(st.done['0.0'], 6); assert.strictEqual(PA.status(st, 0, 0), 'done'); assert.strictEqual(PA.status(st, 0, 1), 'current');
});
t('clear rule: a hint or a wrong move (markMiss) makes that puzzle a miss even when it is then solved; a skip is a miss', () => {
  const st = PA.fresh(400);
  PA.start(st, opts(3));
  PA.markMiss(st); PA.result(st, true, 5);   // hinted, then solved: a miss
  assert.deepStrictEqual(st.cur.res, [0]);
  PA.result(st, true, 5);                     // clean
  PA.markMiss(st);
  const saved = JSON.parse(JSON.stringify(st));   // a reload after the wrong move
  const st2 = PA.norm(saved, 400, (id) => BY_ID.has(id));
  PA.result(st2, true, 5);
  assert.deepStrictEqual(st2.cur.res, [0, 1, 0], 'the miss survives a reload');
  PA.result(st2, false, 2);                   // skip / solution
  assert.deepStrictEqual(st2.cur.res, [0, 1, 0, 0]);
  const r = finishSet(st2, [true, true, true, true]);
  assert.deepStrictEqual([r.ok, r.n], [false, 5], '5 of 8 with one hint and one wrong move: not cleared');
});
t('unlocking: clearing a zone\'s last stop opens the next zone; the pawn skips stops already cleared', () => {
  const st = PA.fresh(400);
  for (let s = 0; s < 9; s++) st.done['0.' + s] = 8;
  st.done['1.0'] = 7;   // cleared earlier (e.g. by a jump)
  st.at = [0, 9];
  PA.start(st, opts(4));
  const r = finishSet(st, Array(8).fill(true));
  assert.ok(r.ok && st.open.includes(1));
  assert.deepStrictEqual(st.at, [1, 1], 'walks past the cleared Stop 11 to Stop 12');
});
t('jump ahead: a 500 player can try Grandmaster; clearing its first stop opens that zone only; failing leaves it locked', () => {
  const st = PA.fresh(500);
  assert.strictEqual(PA.status(st, 6, 0), 'jump');
  assert.ok(PA.select(st, 6, 0));
  let c = PA.start(st, opts(5));
  assert.ok(c.jump && c.ids.every((id) => { const p = BY_ID.get(id); return p.rating >= 2400 && p.rating <= 2699; }), 'a Grandmaster set');
  let r = finishSet(st, [1, 1, 1, 1, 1, 0, 0, 0].map(Boolean));
  assert.ok(!r.ok && !st.open.includes(6) && st.at[0] === 6 && st.at[1] === 0, 'failed jump: still locked, retry from the same stop');
  c = PA.start(st, opts(6));
  r = finishSet(st, [1, 1, 1, 1, 1, 1, 0, 0].map(Boolean));
  assert.ok(r.ok && st.open.includes(6));
  assert.deepStrictEqual(st.open, [0, 6], 'zones in between stay locked');
  assert.deepStrictEqual(st.at, [6, 1]);
  assert.strictEqual(PA.status(st, 6, 2), 'locked'); assert.strictEqual(PA.status(st, 5, 0), 'jump'); assert.strictEqual(PA.status(st, 0, 3), 'locked');
});
t('choose a level: a 400 player picks Master; it and every zone below open at once, no test, and survive a reload', () => {
  const st = PA.fresh(400);
  st.done['0.0'] = 7;
  assert.ok(!PA.setLevel(st, 8) && !PA.setLevel(st, -1) && !PA.setLevel(st, 1.5), 'bad zones are refused');
  assert.ok(PA.setLevel(st, 5));
  assert.deepStrictEqual([st.base, st.at, st.open], [5, [5, 0], [0, 1, 2, 3, 4, 5]]);
  assert.strictEqual(PA.status(st, 5, 0), 'current'); assert.strictEqual(PA.status(st, 5, 1), 'locked', 'the chosen zone goes stop by stop');
  assert.strictEqual(PA.status(st, 3, 6), 'open', 'zones below: any stop'); assert.strictEqual(PA.status(st, 6, 0), 'jump', 'zones above stay closed');
  assert.strictEqual(st.done['0.0'], 7, 'cleared stops are kept');
  const c = PA.start(st, opts(11));
  assert.ok(!c.jump && c.ids.every((id) => { const p = BY_ID.get(id); return p.rating >= 2100 && p.rating <= 2399; }), 'a Master set');
  const st2 = PA.norm(JSON.parse(JSON.stringify(st)), 400, (id) => BY_ID.has(id));
  assert.deepStrictEqual([st2.base, st2.at, st2.open], [5, [5, 0], [0, 1, 2, 3, 4, 5]], 'the choice survives a reload');
  assert.ok(st2.cur && st2.cur.ids.join() === c.ids.join(), 'the set in progress survives too');
  // back down to Club: the pawn goes to Club's first uncleared stop, the base stays at Master
  st2.done['2.0'] = 6; st2.done['2.1'] = 8;
  assert.ok(PA.setLevel(st2, 2));
  assert.deepStrictEqual([st2.base, st2.at], [5, [2, 2]]);
  // choosing the zone you are already in keeps your stop
  st2.at = [2, 1]; assert.ok(PA.setLevel(st2, 2)); assert.deepStrictEqual(st2.at, [2, 1]);
});

// ---------- the whole path: no puzzle repeats ----------
t('the whole path from Starter to the summit, failing every third stop once, never repeats a puzzle', () => {
  const st = PA.fresh(400), all = [], rng = pz.rng32(77), seenSet = new Set();
  let stops = 0, sets = 0;
  for (let guard = 0; guard < 400; guard++) {
    const [z, s] = st.at;
    const c = PA.start(st, { pool: PUZZLES, seen: (id) => seenSet.has(id), rng });
    sets++;
    assert.strictEqual(c.ids.length, 8);
    c.ids.forEach((id) => { all.push(id); seenSet.add(id); });
    const tier = PA.ZONES[z].tier, [lo, hi] = TR.bandOf(tier);
    assert.ok(c.ids.every((id) => { const p = BY_ID.get(id); return p.rating >= lo && p.rating <= hi; }), 'set inside its tier');
    const fail = PA.num(z, s) % 3 === 0 && !((z + '.' + s + 'f') in st.done);
    if (fail) st.done[z + '.' + s + 'f'] = 0;   // marker: fail this stop once
    const r = finishSet(st, fail ? [1, 1, 1, 0, 0, 0, 1, 1].map(Boolean) : [1, 1, 1, 1, 1, 1, 1, 0].map(Boolean));
    if (r.ok) stops++;
    if (r.ok && z === PA.ZONES.length - 1 && s === PA.ZONES[z].stops - 1) break;
  }
  Object.keys(st.done).filter((k) => k.endsWith('f')).forEach((k) => delete st.done[k]);
  assert.strictEqual(stops, PA.TOTAL, 'every stop cleared');
  assert.strictEqual(new Set(all).size, all.length, 'no repeats across ' + all.length + ' puzzles');
  assert.deepStrictEqual(st.open, [0, 1, 2, 3, 4, 5, 6, 7]);
  console.log('  full walk:', PA.TOTAL, 'stops,', sets, 'sets,', all.length, 'puzzles, all different');
});
t('budget: a Super-GM stop retried 50 times uses 400 different puzzles (its own band first, then the nearest in the tier) before any comes back', () => {
  const z = PA.ZONES.length - 1, st = PA.fresh(2800), seen = [];
  const tier = TR.poolOf(PUZZLES, PA.ZONES[z].tier).list;
  const sl = PA.slice(PUZZLES, z, 0);
  const sets = Math.floor(tier.length / 8);
  for (let k = 0; k < sets; k++) {
    const c = PA.start(st, opts(100 + k));
    assert.strictEqual(c.ids.length, 8);
    if (k < Math.floor(sl.list.length / 8)) assert.ok(c.ids.every((id) => sl.ids.has(id)), 'attempt ' + (k + 1) + ' still inside the stop\'s band');
    seen.push(...c.ids);
    finishSet(st, Array(8).fill(false));
  }
  assert.strictEqual(new Set(seen).size, seen.length, sets + ' sets without a repeat');
  const c = PA.start(st, opts(999));
  assert.strictEqual(c.ids.length, 8, 'a used-up tier still gives a full set');
  assert.ok(c.ids.every((id) => sl.ids.has(id)), 'the reuse comes from the stop\'s own band');
  console.log('  Super-GM budget:', tier.length, 'puzzles;', Math.floor(sl.list.length / 8), 'fresh sets per stop from its own band, then', sets, 'in the tier before reuse');
});

// ---------- saved state ----------
t('norm: no saved path gets the default for the rating; broken fields are repaired one by one; ids the pool no longer has are dropped', () => {
  const known = (id) => BY_ID.has(id);
  assert.deepStrictEqual(PA.norm(undefined, 1350, known), PA.fresh(1350));
  assert.deepStrictEqual(PA.norm('junk', 950, known), PA.fresh(950));
  const real = PUZZLES.slice(0, 8).map((p) => p.id);
  const st = PA.norm({ base: 99, at: [9, 9], open: [3, 'x', -1], done: { '0.1': 7, '9.9': 3, bad: 1 }, used: ['GONE1', real[0], 5], cur: { z: 0, s: 2, ids: real, res: [1, 0, 'y'], miss: 2, xp: 30 }, last: { z: 0, s: 1, ok: 1, n: 7, xp: 90 } }, 400, known);
  assert.strictEqual(st.base, 0); assert.deepStrictEqual(st.at, [0, 0]); assert.deepStrictEqual(st.open, [0, 3]);
  assert.deepStrictEqual(st.done, { '0.1': 7 });
  assert.ok(!st.used.includes('GONE1') && real.every((id) => st.used.includes(id)));
  assert.deepStrictEqual(st.cur.res, [1, 0, 0]); assert.strictEqual(st.cur.miss, 2);
  assert.ok(st.last.ok && st.last.n === 7 && !st.anim);
  const gone = PA.norm({ base: 0, at: [0, 0], open: [0], cur: { z: 0, s: 0, ids: real.slice(0, 7).concat('GONE2'), res: [] } }, 400, known);
  assert.strictEqual(gone.cur, null, 'a set naming a dropped puzzle is discarded (the next Solve draws a new one)');
});

t('norm: a saved stop you may not play (hand-edited save) is not playable and opens nothing', () => {
  const known = (id) => BY_ID.has(id);
  const real = PUZZLES.slice(0, 8).map((p) => p.id);
  const st = PA.norm({ base: 0, at: [7, 5], open: [0], cur: { z: 7, s: 5, ids: real, res: [] } }, 400, known);
  assert.deepStrictEqual(st.at, [0, 0], 'pawn goes back to the base zone');
  assert.strictEqual(st.cur, null, 'set for a locked, non-jump stop is dropped');
  assert.deepStrictEqual(st.open, [0]);
  const jump = PA.norm({ base: 0, at: [6, 0], open: [0], cur: { z: 6, s: 0, ids: real, res: [1], jump: true } }, 400, known);
  assert.deepStrictEqual(jump.at, [6, 0], 'a jump stop stays playable');
  assert.ok(jump.cur && jump.cur.jump, 'a jump set in progress survives');
});

// ---------- backups ----------
t('backup: the path travels in pawnup.v2; an old backup without it restores unchanged', () => {
  const store = {}, session = {};
  const mk = (o) => ({ getItem: (k) => (k in o ? o[k] : null), setItem: (k, v) => { o[k] = String(v); }, removeItem: (k) => { delete o[k]; },
    key: (i) => Object.keys(o)[i], get length() { return Object.keys(o).length; } });
  const el = () => new Proxy({ style: {}, dataset: {}, parentNode: { insertBefore() {} } }, { get: (o, k) => (k in o ? o[k] : () => el()), set: (o, k, v) => { o[k] = v; return true; } });
  const load = () => {
    const w = { localStorage: mk(store), sessionStorage: mk(session), document: { getElementById: () => el(), createElement: () => el(), querySelector: () => el() },
      setTimeout: () => {}, location: { reload() {} }, btoa: (s) => Buffer.from(s, 'binary').toString('base64'), atob: (s) => Buffer.from(s, 'base64').toString('binary'),
      escape, unescape, encodeURIComponent, decodeURIComponent, JSON, Date, Object, String, Number };
    w.window = w; w.self = w; w.top = w;
    vm.runInContext(R('backup.js'), vm.createContext(w));
    return w;
  };
  const st = PA.fresh(1350); st.done['2.0'] = 7; st.at = [2, 1];
  store['pawnup.v2'] = JSON.stringify({ rating: 1350, path: st });
  const B = load().PU.backup;
  const code = B.toCode(B.snapshot());
  const back = load().PU.backup.parse(code);
  assert.ok(back.ok);
  assert.deepStrictEqual(JSON.parse(back.data['pawnup.v2']).path, st, 'the path survives a backup code round trip');
  const old = JSON.stringify({ rating: 1100, solved: ['abc'], v3: 1 });
  session['pawnup-restore'] = JSON.stringify({ app: 'pawn-up', v: 1, saved: '2026-11-01T00:00:00Z', data: { 'pawnup.v2': old } });
  load();
  assert.strictEqual(store['pawnup.v2'], old, 'an old backup is written as it is (the page adds the path when it loads)');
});

// ---------- the Puzzles tab: a stub DOM running progress.js and the built puzzle script ----------
class El {
  constructor(id) {
    this.id = id; this.textContent = ''; this.innerHTML = ''; this.hidden = false; this.disabled = false; this.className = '';
    this.style = {}; this.dataset = {}; this.attrs = {}; this.listeners = {}; this.value = '';
    const cls = new Set();
    this.classList = { add: (c) => cls.add(c), remove: (c) => cls.delete(c), toggle: (c, on) => (on === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : on ? cls.add(c) : cls.delete(c)), contains: (c) => cls.has(c) };
    this.children = id === 'rushStrikes' ? [new El(), new El(), new El()] : [];
  }
  addEventListener(t2, fn) { (this.listeners[t2] = this.listeners[t2] || []).push(fn); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  removeAttribute(k) { delete this.attrs[k]; }
  appendChild() {}
  focus() {}
  closest() { return null; }
  querySelectorAll() { return []; }
  fire(t2, target) { (this.listeners[t2] || []).forEach((fn) => fn({ target: target || this, preventDefault() {} })); }
}
const tiersScript = R('tiers.js').replace('/*TIERS*/null', () => R('tiers.json').trim());
const puzzleScript = (R('puzzle.head.js') + tiersScript + R('path.js') + R('path.map.js') + R('puzzle.tail.js')).replace('/*PUZZLES*/', () => R('puzzles.json').trim());
// `tabs` (optional): an array shared by pages open on the same store; a write that changes a value fires 'storage' in the
// others, as browsers do
function boot(store, tabs) {
  const els = {}, boards = [], winL = {};
  const document = {
    getElementById: (id) => els[id] || (els[id] = new El(id)), querySelectorAll: () => [], querySelector: () => new El(), createElement: () => new El(),
    documentElement: { dataset: {} }, body: { dataset: { view: 'puzzles' }, appendChild() {} }, visibilityState: 'visible', addEventListener() {}
  };
  const localStorage = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => {
      const old = k in store ? store[k] : null; store[k] = String(v);
      if (tabs && old !== store[k]) tabs.forEach((o) => { if (o.winL !== winL) (o.winL.storage || []).forEach((fn) => fn({ key: k, oldValue: old, newValue: store[k], storageArea: o.localStorage })); });
    },
    removeItem: (k) => { delete store[k]; }
  };
  const PU = {
    sfx: new Proxy({}, { get: () => () => {} }), sound: { muted: false, style: 'wood', hasCustom: () => false }, moveSound: () => {},
    Board: class { constructor(el, o) { this.opts = o; boards.push(this); } set(g) { this.g = g; } clearAnno() {} }, showView() {}
  };
  const win = { PU, PU_PIECE_SETS: { cburnett: { name: 'Classic', by: 'x', lic: 'y' } }, document, localStorage, Chess, setTimeout, clearTimeout, setInterval, clearInterval, console, Date, Math, JSON,
    requestAnimationFrame: (fn) => setTimeout(fn, 0), addEventListener: (t2, fn) => { (winL[t2] = winL[t2] || []).push(fn); } };
  win.window = win; win.self = win;
  const ctx = vm.createContext(win);
  vm.runInContext(R('progress.js'), ctx, { filename: 'progress.js' });
  vm.runInContext(puzzleScript, ctx, { filename: 'puzzle.js' });
  const D = () => PU.puzzles._debug();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitPlay = async () => { for (let i = 0; i < 80 && D().phase !== 'play'; i++) await sleep(40); assert.strictEqual(D().phase, 'play', 'puzzle never became playable'); };
  const solve = async () => {
    await waitPlay();
    const id = D().P.id;
    while (D().phase === 'play' && D().P.id === id) {
      const u = D().P.moves[D().step];
      boards[0].opts.onMove(u.slice(0, 2), u.slice(2, 4), u[4]);
      for (let i = 0; i < 60 && D().phase === 'busy'; i++) await sleep(40);
    }
  };
  const wrong = async () => {
    await waitPlay();
    const g = new Chess(boards[0].g.fen()), right = D().P.moves[D().step];
    const m = g.moves({ verbose: true }).find((x) => x.from + x.to !== right.slice(0, 4) && !(() => { const h = new Chess(g.fen()); h.move(x); return h.in_checkmate(); })());
    boards[0].opts.onMove(m.from, m.to, m.promotion);
    await sleep(900);
  };
  const me = { PU, D, els, sleep, waitPlay, solve, wrong, winL, localStorage, click: (id) => els[id].fire('click'),
    hide: () => { document.visibilityState = 'hidden'; (winL.pagehide || []).forEach((fn) => fn({})); } };
  if (tabs) tabs.push(me);
  return me;
}

(async () => {
  // an old save from before the path (and before the difficulty control): it loads unchanged, with the default path for its rating
  const store = {};
  const oldSave = { rating: 1350, streak: 2, best: 5, solved: [PUZZLES[0].id], missed: [], seen: [PUZZLES[0].id], history: ['ok'], played: 30, pieces: 'cburnett', trail: [PUZZLES[0].id], pos: 0, seenV: 1, classicV: 1, v3: 1, pmode: 'rated' };
  store['pawnup.v2'] = JSON.stringify(oldSave);
  store['pawnup.prog'] = JSON.stringify({ v: 1, mode: 'full', xp: 300, goal: 5, day: { d: '', solved: 0, xp: 0 }, streak: { n: 0, best: 0, freezes: 0, last: null }, themes: {}, hist: [[1, 1350]] });
  let A = boot(store);
  const same = (a, b, m) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), m);
  try {
    let S = A.D().S;
    assert.strictEqual(A.D().screen, 'home', 'the Puzzles tab opens on the map');
    assert.strictEqual(A.D().P, null, 'no puzzle is loaded (or marked seen) behind the map');
    for (const k of Object.keys(oldSave)) if (k !== 'pos' && k !== 'trail') same(S[k], oldSave[k], 'old field ' + k + ' unchanged');
    same(S.path, PA.fresh(1350), 'old save gets the default path for 1350 (Club)');
    same(A.PU.puzzles.path(), PA.fresh(1350));
    pass++; console.log('ok old save loads unchanged with the computed default path (Club, zones 1-3 open)');

    // other modes are one tap from the map, and the Map button comes back
    A.els.homeModes.fire('click', { dataset: { mode: 'rated' }, closest() { return this; } });
    assert.strictEqual(A.D().screen, 'board'); await A.waitPlay();
    assert.ok(BY_ID.has(A.D().P.id));
    assert.strictEqual(A.D().cur.mode, 'rated');
    A.els.pzModes.fire('click', { dataset: { home: '1' }, closest() { return this; } });
    assert.strictEqual(A.D().screen, 'home');
    pass++; console.log('ok Rated from the map, Map button back');

    // a path stop: unrated, XP recorded, hint and wrong move count as misses, Back to map, the pawn moves on
    const r0 = A.D().S.rating, played0 = A.D().S.played, xp0 = A.PU.progress.state().xp, hist0 = A.PU.progress.state().hist.length;
    A.click('pathGo');
    await A.waitPlay();
    assert.strictEqual(A.D().cur.mode, 'path'); assert.strictEqual(A.D().screen, 'board');
    const set = A.D().S.path.cur;
    same([set.z, set.s, set.ids.length], [2, 0, 8]);
    assert.strictEqual(A.D().P.id, set.ids[0]);
    assert.ok(/^Club · Stop 21 · 1\/8$/.test(A.els.pzNum.textContent), A.els.pzNum.textContent);
    assert.ok(!S.trail.includes(set.ids[0]), 'path puzzles stay out of the Back/Next history');
    // 1: hint, then solve -> miss
    A.click('hintBtn'); await A.solve();
    same(A.D().S.path.cur.res, [0]);
    // 2: wrong move, then the solution -> miss
    A.click('nextBtn'); await A.wrong();
    A.click('solBtn'); await A.sleep(100);
    same(A.D().S.path.cur.res, [0, 0]);
    // 3: a clean solve, then leave for the map mid-puzzle 4 and come back: the same puzzle, still clean
    A.click('nextBtn'); await A.solve();
    A.click('nextBtn'); await A.waitPlay();
    const p4 = A.D().P.id;
    A.click('pathBack'); assert.strictEqual(A.D().screen, 'home');
    A.click('pathGo'); assert.strictEqual(A.D().P.id, p4, 'Solve Puzzles carries on with the puzzle you left');
    await A.solve();
    same(A.D().S.path.cur.res, [0, 0, 1, 1]);
    // a reload in the middle of the stop: the set and its results come back, the next puzzle is number 5
    A.PU.progress.flush();
    A.click('nextBtn'); await A.waitPlay();
    const p5 = A.D().P.id;
    await A.wrong();   // a wrong move, then the page is reloaded before the puzzle ends
    A = boot(store);   // (pagehide did not run: the miss must already be saved)
    assert.strictEqual(A.D().screen, 'home');
    same(A.D().S.path.cur.res, [0, 0, 1, 1]); assert.strictEqual(A.D().S.path.cur.miss, 4);
    A.click('pathGo'); await A.waitPlay();
    assert.strictEqual(A.D().P.id, p5, 'resumes at puzzle 5');
    await A.solve();
    same(A.D().S.path.cur.res, [0, 0, 1, 1, 0], 'the wrong move before the reload still counts');
    // 6-8 clean: 5 of 8, not cleared
    for (let k = 6; k <= 8; k++) { A.click('nextBtn'); await A.solve(); }
    let end = A.D().pathEnd;
    assert.ok(end && !end.ok && end.n === 5, 'stop not cleared with 5 of 8');
    assert.ok(/not cleared/.test(A.els.fbBody.innerHTML) && /data-pathx="map"/.test(A.els.fbBody.innerHTML), 'result card with Back to map');
    assert.strictEqual(A.els.nextBtn.textContent, 'Back to map');
    assert.strictEqual(A.D().S.rating, r0, 'path puzzles never change the rating');
    assert.strictEqual(A.D().S.played, played0); assert.strictEqual(A.PU.progress.state().hist.length, hist0, 'no rating-history point');
    assert.ok(A.PU.progress.state().xp >= xp0 + end.xp && end.xp > 8 * 2, 'XP recorded: +' + end.xp);
    A.click('nextBtn');
    assert.strictEqual(A.D().screen, 'home'); same(A.D().S.path.at, [2, 0], 'the pawn stays for a retry');
    pass++; console.log('ok stop: unrated (rating ' + r0 + ' kept, no history point), +' + end.xp + ' XP, hint and wrong move are misses, resumes after a reload, 5/8 not cleared');

    // retry with a fresh set, clear it (Skip on the last one is a miss), the pawn walks to Stop 22
    A.click('pathGo'); await A.waitPlay();
    const set2 = A.D().S.path.cur;
    assert.ok(set2.ids.every((id) => !set.ids.includes(id)), 'retry: a fresh set');
    for (let k = 1; k <= 7; k++) { if (k > 1) A.click('nextBtn'); await A.solve(); }
    A.click('nextBtn'); await A.waitPlay();
    A.click('skipBtn');
    end = A.D().pathEnd;
    assert.ok(end && end.ok && end.n === 7, 'cleared 7/8 (the skip is a miss)');
    assert.ok(/Stop 21 cleared!/.test(A.els.fbBody.innerHTML) && /Stop 22/.test(A.els.fbBody.innerHTML));
    A.els.fbBody.fire('click', { closest: (sel) => (sel === '[data-pathx]' ? {} : null) });
    assert.strictEqual(A.D().screen, 'home');
    const P2 = A.PU.puzzles.path();
    same(P2.at, [2, 1]); assert.strictEqual(P2.done['2.0'], 7); assert.strictEqual(P2.anim, true, 'the map walks the pawn once it is drawn');
    assert.strictEqual(A.D().S.rating, r0);
    pass++; console.log('ok retry: fresh set, 7/8 clears Stop 21, pawn to Stop 22');

    // jump ahead: Grandmaster from Club; Rated keeps its Difficulty panel working afterwards
    A.PU.puzzles.home();
    const S2 = A.D().S;
    S2.path.at = [6, 0]; // what tapping Jump ahead does (PATH.select), without the map's buttons in this stub
    A.click('pathGo'); await A.waitPlay();
    assert.ok(A.D().S.path.cur.jump && A.D().P.rating >= 2400 && A.D().P.rating <= 2699);
    for (let k = 1; k <= 8; k++) { if (k > 1) A.click('nextBtn'); await A.solve(); }
    assert.ok(A.D().pathEnd.ok && A.D().S.path.open.includes(6) && !A.D().S.path.open.includes(5));
    assert.strictEqual(A.D().S.rating, r0);
    A.click('nextBtn');
    A.els.homeModes.fire('click', { dataset: { mode: 'rated' }, closest() { return this; } });
    await A.waitPlay();
    assert.strictEqual(A.els.diffCard.hidden, false, 'Difficulty shows in Rated');
    A.click('diffToggle');
    A.els.diffBody.fire('click', { dataset: { tier: 'master' }, closest() { return this; } });
    await A.waitPlay();
    assert.ok(A.D().P.rating >= 2100 && A.D().P.rating <= 2399 && A.D().cur.unr, 'tier ladder still works');
    pass++; console.log('ok jump ahead to Grandmaster opens that zone only; Rated + Difficulty still work');

    // the Level row on the map: Expert opens at once for the path, and Rated follows it, also after a reload
    A.els.pzModes.fire('click', { dataset: { home: '1' }, closest() { return this; } });
    assert.strictEqual(A.D().screen, 'home');
    A.els.phLevels.fire('click', { closest: (sel) => (sel === 'button[data-z]' ? { dataset: { z: '4' } } : null) });
    same(A.D().S.path.at, [4, 0]); assert.ok(A.D().S.path.open.includes(4) && A.D().S.path.open.includes(6), 'Expert is open, Grandmaster (from the jump) stays open');
    assert.strictEqual(A.D().S.diff.tier, 'expert'); assert.strictEqual(A.els.hmRated.textContent, 'Expert');
    A.PU.progress.flush();
    A = boot(store);
    same(A.D().S.path.at, [4, 0], 'the level survives a reload');
    A.click('pathGo'); await A.waitPlay();
    assert.ok(!A.D().S.path.cur.jump && A.D().P.rating >= 1800 && A.D().P.rating <= 2099, 'an Expert set, no test');
    A.click('pathBack');
    A.els.homeModes.fire('click', { dataset: { mode: 'rated' }, closest() { return this; } });
    await A.waitPlay();
    assert.ok(A.D().cur.mode === 'rated' && A.D().P.rating >= 1800 && A.D().P.rating <= 2099, 'Rated serves Expert');
    // changing the level while a Rated puzzle is open: Rated starts a puzzle at the new level instead of resuming the old one
    A.els.pzModes.fire('click', { dataset: { home: '1' }, closest() { return this; } });
    A.els.phLevels.fire('click', { closest: (sel) => (sel === 'button[data-z]' ? { dataset: { z: '1' } } : null) });
    A.els.homeModes.fire('click', { dataset: { mode: 'rated' }, closest() { return this; } });
    await A.waitPlay();
    assert.ok(A.D().P.rating >= 900 && A.D().P.rating <= 1199, 'Rated moved down to Improver');
    assert.strictEqual(A.D().S.rating, r0, 'level puzzles stay unrated');
    pass++; console.log('ok Level row: Expert opens at once for the path and Rated, survives a reload; switching levels restarts Rated');

  } catch (e) { console.error('FAIL page:', e.stack || e); process.exitCode = 1; }

  // two tabs on one store: tab A solves three Rated puzzles; tab B, opened earlier, then clicks Next and is closed.
  // B must not put back its old rating, solved list or XP (the reviewer's reproduction: rating 436 -> 400, 3 solved -> 0).
  try {
    const store2 = {}, tabs = [];
    const B = boot(store2, tabs), A2 = boot(store2, tabs);
    const pick = (T) => { T.els.homeModes.fire('click', { dataset: { mode: 'rated' }, closest() { return this; } }); };
    pick(A2);
    for (let k = 1; k <= 3; k++) { if (k > 1) A2.click('nextBtn'); await A2.solve(); }
    A2.PU.progress.flush();
    const want = { v2: store2['pawnup.v2'], prog: store2['pawnup.prog'] };
    const saved = JSON.parse(want.v2);
    assert.ok(saved.rating > 400 && saved.solved.length === 3, 'A saved its solves: rating ' + saved.rating + ', ' + saved.solved.length + ' solved');
    assert.ok(JSON.parse(want.prog).xp > 0);
    pick(B); await B.waitPlay();
    B.click('nextBtn'); await B.waitPlay();
    await B.solve();
    B.click('nextBtn'); await B.waitPlay();
    B.hide(); B.PU.progress.flush();
    const now2 = JSON.parse(store2['pawnup.v2']);
    assert.strictEqual(now2.rating, saved.rating, 'B reset the stored rating to ' + now2.rating);
    assert.strictEqual(now2.solved.length, 3, 'B reset the solved list to ' + now2.solved.length);
    assert.strictEqual(store2['pawnup.v2'], want.v2, 'B wrote pawnup.v2'); assert.strictEqual(store2['pawnup.prog'], want.prog, 'B wrote pawnup.prog');
    assert.strictEqual(B.PU.progress.stale, true, 'B was told another tab saved'); assert.strictEqual(A2.PU.progress.stale, false);
    A2.click('nextBtn'); await A2.solve();
    assert.strictEqual(JSON.parse(store2['pawnup.v2']).solved.length, 4, 'the up-to-date tab keeps saving');
    pass++; console.log('ok two tabs: after tab A saves (rating ' + saved.rating + ', 3 solved), tab B\'s Next, solve and close write nothing');
  } catch (e) { console.error('FAIL two tabs:', e.stack || e); process.exitCode = 1; }
  console.log(pass + ' path tests passed');
  process.exit(process.exitCode || 0);
})();
