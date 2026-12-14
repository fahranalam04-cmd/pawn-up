// Unit tests for src/progress.js (pure helpers + the stateful API with a fake clock and storage).
// usage: node src/tools/progress-test.js
const assert = require('assert');
const P = require('../progress.js');
let pass = 0;
const t = (name, fn) => { try { fn(); pass++; } catch (e) { console.error('FAIL', name, '\n ', e.message); process.exitCode = 1; } };

// ---------- XP ----------
t('xp: equal rating, clean solve = 13', () => assert.strictEqual(P.xpFor({ rating: 500, userRating: 500, solved: true, clean: true }), 13));
t('xp: hint keeps full solve XP, only the +3 bonus is skipped', () => assert.strictEqual(P.xpFor({ rating: 500, userRating: 500, solved: true, clean: false, hinted: true }), 10));
t('xp: harder puzzle pays more, capped at +8', () => {
  assert.strictEqual(P.xpFor({ rating: 600, userRating: 500, solved: true, clean: false }), 14);
  assert.strictEqual(P.xpFor({ rating: 1500, userRating: 500, solved: true, clean: true }), 21);
});
t('xp: easy puzzle floors at 6 (+3 clean)', () => {
  assert.strictEqual(P.xpFor({ rating: 300, userRating: 900, solved: true, clean: false }), 6);
  assert.strictEqual(P.xpFor({ rating: 300, userRating: 900, solved: true, clean: true }), 9);
});
t('xp: failed puzzle still earns 2, never negative', () => {
  assert.strictEqual(P.xpFor({ rating: 300, userRating: 2000, solved: false }), 2);
  for (let r = 100; r < 3000; r += 37) for (const s of [true, false]) assert.ok(P.xpFor({ rating: r, userRating: 1200, solved: s, clean: s }) > 0);
});

// ---------- levels ----------
t('level: 100 + 25L per level', () => {
  assert.deepStrictEqual(P.levelOf(0), { level: 1, xpInLevel: 0, xpForNext: 125 });
  assert.deepStrictEqual(P.levelOf(124), { level: 1, xpInLevel: 124, xpForNext: 125 });
  assert.deepStrictEqual(P.levelOf(125), { level: 2, xpInLevel: 0, xpForNext: 150 });
  assert.strictEqual(P.levelOf(650).level, 5);
  assert.strictEqual(P.levelOf(649).level, 4);
  for (let L = 1; L < 40; L++) { assert.strictEqual(P.levelOf(P.xpToReach(L)).level, L); assert.strictEqual(P.levelOf(P.xpToReach(L) - 1).level, Math.max(1, L - 1)); }
});

// ---------- streak ----------
const D = 20000; // any day number
t('streak: first day = 1, same day twice is counted once', () => {
  let { s } = P.applyStreak(null, D);
  assert.strictEqual(s.n, 1);
  const r = P.applyStreak(s, D);
  assert.strictEqual(r.s.n, 1); assert.strictEqual(r.ev.counted, false);
});
t('streak: consecutive days grow, best follows', () => {
  let s = null;
  for (let d = 0; d < 5; d++) s = P.applyStreak(s, D + d).s;
  assert.strictEqual(s.n, 5); assert.strictEqual(s.best, 5);
});
t('streak: earns a freeze every 7 days, max 2', () => {
  let s = null;
  for (let d = 0; d < 7; d++) s = P.applyStreak(s, D + d).s;
  assert.strictEqual(s.freezes, 1);
  for (let d = 7; d < 28; d++) s = P.applyStreak(s, D + d).s;
  assert.strictEqual(s.n, 28); assert.strictEqual(s.freezes, 2);
});
t('streak: a missed day uses a freeze and the streak survives', () => {
  let s = null;
  for (let d = 0; d < 7; d++) s = P.applyStreak(s, D + d).s;   // n 7, 1 freeze
  const r = P.applyStreak(s, D + 8);                            // missed D+7
  assert.strictEqual(r.ev.freezeUsed, 1); assert.strictEqual(r.s.n, 8); assert.strictEqual(r.s.freezes, 0);
  assert.strictEqual(P.liveStreak(s, D + 8), 7);               // shown as alive before today's goal
});
t('streak: a gap beyond the freezes quietly restarts at 1, best kept', () => {
  let s = null;
  for (let d = 0; d < 7; d++) s = P.applyStreak(s, D + d).s;   // 1 freeze
  assert.strictEqual(P.liveStreak(s, D + 9), 0);               // 2 missed days, 1 freeze: broken
  const r = P.applyStreak(s, D + 9);
  assert.strictEqual(r.s.n, 1); assert.strictEqual(r.s.best, 7); assert.strictEqual(r.ev.reset, true); assert.strictEqual(r.s.freezes, 1);
});
t('streak: no freezes, one missed day resets', () => {
  let s = P.applyStreak(P.applyStreak(null, D).s, D + 1).s;
  assert.strictEqual(P.liveStreak(s, D + 2), 2);
  assert.strictEqual(P.liveStreak(s, D + 3), 0);
  assert.strictEqual(P.applyStreak(s, D + 3).s.n, 1);
});

// ---------- mastery ----------
t('mastery: prior 0.5, label New with little evidence', () => {
  const m = P.updateMastery(null, 1, 1, 1);
  assert.ok(Math.abs(P.masteryOf({ a: 0, b: 0 }) - 0.5) < 1e-9);
  assert.strictEqual(P.labelOf(m), 'New');
});
t('mastery: many clean solves become Strong', () => {
  let m = null;
  for (let i = 0; i < 14; i++) m = P.updateMastery(m, 1, 1, i);
  assert.strictEqual(P.labelOf(m), 'Strong');
  assert.ok(P.masteryOf(m) > 0.8);
});
t('mastery: misses become Needs practice; mixed is Learning', () => {
  let m = null;
  for (let i = 0; i < 10; i++) m = P.updateMastery(m, i % 4 === 0 ? 1 : 0, 1, i);
  assert.strictEqual(P.labelOf(m), 'Needs practice');
  let k = null;
  for (let i = 0; i < 10; i++) k = P.updateMastery(k, i % 3 === 0 ? 0 : 1, 1, i);
  assert.strictEqual(P.labelOf(k), 'Learning');
});
t('mastery: evidence decays 2% per attempt (old results fade)', () => {
  let m = null;
  for (let i = 0; i < 30; i++) m = P.updateMastery(m, 0, 1, i);
  const low = P.masteryOf(m);
  for (let i = 0; i < 60; i++) m = P.updateMastery(m, 1, 1, i);
  assert.ok(P.masteryOf(m) > 0.8 && low < 0.1);
  assert.ok(m.a + m.b < 50.01);
});
t('mastery: score is 1 clean, 0.5 with help, 0 failed', () => {
  assert.strictEqual(P.scoreOf({ solved: true, clean: true }), 1);
  assert.strictEqual(P.scoreOf({ solved: true, clean: false }), 0.5);
  assert.strictEqual(P.scoreOf({ solved: false }), 0);
});

// ---------- the stateful API ----------
function mem() { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, m }; }
function clock(iso) { let d = new Date(iso); return { now: () => new Date(d), add(days) { d = new Date(d.getTime() + days * 864e5); } }; }
t('api: record gives XP, counts the goal, fires goal+streak once', () => {
  const st = mem(), c = clock('2026-12-04T10:00:00');
  const pr = P.create({ storage: st, now: c.now, debounce: 0 });
  let goalEv = 0, streakEv = 0;
  for (let i = 0; i < 6; i++) {
    const ev = pr.record({ kind: 'puzzle', id: 'p' + i, rating: 500, userRating: 500, themes: ['fork'], solved: true, clean: true, rated: true, newRating: 500 + i });
    goalEv += ev.filter((e) => e.type === 'goal').length; streakEv += ev.filter((e) => e.type === 'streak').length;
  }
  const s = pr.state();
  assert.strictEqual(s.xp, 78); assert.strictEqual(s.today.solved, 6); assert.strictEqual(s.goal, 5);
  assert.strictEqual(goalEv, 1); assert.strictEqual(streakEv, 1); assert.strictEqual(s.streak, 1);
  assert.strictEqual(s.hist.length, 6); assert.ok(s.themes.fork.n === 6);
  assert.ok(JSON.parse(st.m['pawnup.prog']).xp === 78);
});
t('api: replay gives 0 XP and does not count', () => {
  const pr = P.create({ storage: mem(), now: clock('2026-12-04T10:00:00').now, debounce: 0 });
  const ev = pr.record({ kind: 'puzzle', id: 'x', rating: 500, userRating: 500, themes: ['pin'], solved: true, clean: true, replay: true });
  assert.strictEqual(ev.length, 0); assert.strictEqual(pr.state().xp, 0); assert.strictEqual(pr.state().today.solved, 0);
});
t('api: level-up event', () => {
  const pr = P.create({ storage: mem(), now: clock('2026-12-04T10:00:00').now, debounce: 0 });
  let lv = [];
  for (let i = 0; i < 12; i++) lv = lv.concat(pr.record({ kind: 'puzzle', id: 'p' + i, rating: 500, userRating: 500, solved: true, clean: true }).filter((e) => e.type === 'level'));
  assert.deepStrictEqual(lv.map((e) => e.level), [2]);    // 12 x 13 = 156 XP
});
t('api: streak across days with a freeze, through state()', () => {
  const c = clock('2026-12-01T09:00:00');
  const pr = P.create({ storage: mem(), now: c.now, debounce: 0 });
  pr.setGoal(3);
  const day = () => { for (let i = 0; i < 3; i++) pr.record({ kind: 'puzzle', id: 'q' + Math.random(), rating: 500, userRating: 500, solved: true, clean: false }); };
  for (let d = 0; d < 7; d++) { day(); c.add(1); }
  assert.strictEqual(pr.state().streak, 7); assert.strictEqual(pr.state().freezes, 1);
  c.add(1);                       // skipped a day
  assert.strictEqual(pr.state().streak, 7);
  day();
  assert.strictEqual(pr.state().streak, 8); assert.strictEqual(pr.state().freezes, 0);
  c.add(3);
  assert.strictEqual(pr.state().streak, 0); assert.strictEqual(pr.state().best, 8);
});
t('api: lowering the goal below today\'s count still counts the day, once', () => {
  const pr = P.create({ storage: mem(), now: clock('2026-12-04T10:00:00').now, debounce: 0 });
  for (let i = 0; i < 4; i++) pr.record({ kind: 'puzzle', id: 'g' + i, rating: 500, userRating: 500, solved: true, clean: true });
  assert.strictEqual(pr.state().streak, 0);
  pr.setGoal(3);
  assert.strictEqual(pr.state().streak, 1);
  pr.setGoal(5); pr.setGoal(3);
  const ev = pr.record({ kind: 'puzzle', id: 'g9', rating: 500, userRating: 500, solved: true, clean: true });
  assert.strictEqual(ev.filter((e) => e.type === 'goal').length, 0);
  assert.strictEqual(pr.state().streak, 1);
});
t('api: lessons give XP and count toward the goal', () => {
  const pr = P.create({ storage: mem(), now: clock('2026-12-04T10:00:00').now, debounce: 0 });
  const ev = pr.recordLesson({ id: 'l1', stars: 3, firstTime: true });
  assert.strictEqual(ev[0].amount, 35); assert.strictEqual(pr.state().today.solved, 1);
  assert.strictEqual(pr.recordLesson({ id: 'l1', stars: 0, firstTime: false }).length, 0);
});
t('api: mode persists, bad saved data is repaired, onChange fires', () => {
  const st = mem();
  st.setItem('pawnup.prog', JSON.stringify({ mode: 'off', xp: -50, goal: 7, hist: 'x' }));
  const pr = P.create({ storage: st, now: clock('2026-12-04T10:00:00').now, debounce: 0 });
  assert.strictEqual(pr.mode, 'zen'); assert.strictEqual(pr.state().xp, 0); assert.strictEqual(pr.state().goal, 5);
  let calls = 0; const off = pr.onChange(() => calls++);
  pr.mode = 'minimal'; pr.mode = 'bogus';
  off(); pr.mode = 'full';
  assert.strictEqual(calls, 1);
  assert.strictEqual(JSON.parse(st.m['pawnup.prog']).mode, 'full');
});
t('api: corrupt saved fields fall back to defaults instead of crashing', () => {
  for (const bad of [{ streak: null }, { day: null }, { themes: null }, { hist: [null, [1]] }, { themes: { fork: null, pin: { a: 'x' } } }, { streak: { n: 'q', last: 'y' } }, { day: { d: 5 } }, [1, 2], { xp: 'NaN' }]) {
    const st = mem(); st.setItem('pawnup.prog', JSON.stringify(bad));
    const pr = P.create({ storage: st, now: clock('2026-12-04T10:00:00').now, debounce: 0 });
    for (let i = 0; i < 5; i++) pr.record({ kind: 'puzzle', id: 'c' + i, rating: 500, userRating: 500, themes: ['fork', 'pin'], solved: true, clean: true, rated: true, newRating: 500 });
    const s = pr.state();
    assert.strictEqual(s.streak, 1, JSON.stringify(bad)); assert.ok(s.xp > 0 && s.themes.fork && s.hist.length === 5);
  }
});
t('streak: a clock going backwards changes nothing', () => {
  const s = P.applyStreak(P.applyStreak(null, D).s, D + 1).s;
  const r = P.applyStreak(s, D - 3);
  assert.strictEqual(r.s.n, 2); assert.strictEqual(r.ev.counted, false); assert.strictEqual(r.s.last, D + 1);
});
t('api: rating history is capped at 300', () => {
  const pr = P.create({ storage: mem(), now: clock('2026-12-04T10:00:00').now, debounce: 0 });
  for (let i = 0; i < 320; i++) pr.record({ kind: 'puzzle', id: 'h' + i, rating: 500, userRating: 500, solved: false, rated: true, newRating: i });
  const h = pr.state().hist;
  assert.strictEqual(h.length, 300); assert.strictEqual(h[0][1], 20);
});
t('api: importLegacy only on a fresh save', () => {
  const st = mem();
  const pr = P.create({ storage: st, now: clock('2026-12-04T10:00:00').now, debounce: 0 });
  assert.strictEqual(pr.importLegacy({ xp: 500, attempts: [{ themes: ['fork'], s: 1 }], rating: 612 }), true);
  assert.strictEqual(pr.state().xp, 500); assert.strictEqual(pr.state().hist[0][1], 612);
  assert.strictEqual(pr.importLegacy({ xp: 9999 }), false);
  const again = P.create({ storage: st, now: clock('2026-12-04T10:00:00').now, debounce: 0 });
  assert.strictEqual(again.importLegacy({ xp: 9999 }), false);
});
t('api: debounced save writes later, flush writes now', () => {
  const st = mem();
  const pr = P.create({ storage: st, now: clock('2026-12-04T10:00:00').now, debounce: 60000 });
  pr.record({ kind: 'puzzle', id: 'd', rating: 500, userRating: 500, solved: true, clean: true });
  assert.strictEqual(st.m['pawnup.prog'], undefined);
  pr.flush();
  assert.strictEqual(JSON.parse(st.m['pawnup.prog']).xp, 13);
});

t('api: a tab that changed nothing writes nothing when it is hidden or closed', () => {
  const st = mem();
  const pr = P.create({ storage: st, now: clock('2026-12-04T10:00:00').now, debounce: 0 });
  pr.state();
  pr.flush();
  assert.strictEqual(st.m['pawnup.prog'], undefined, 'no write without a change');
});

// ---------- two tabs on one store (the browser fires 'storage' in every other tab of the origin when a value changes) ----------
class Node2 {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.listeners = {}; this.textContent = ''; this.className = ''; this.hidden = false; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  appendChild(c) { this.children.push(c); c.parentNode = this; return c; }
  remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this); }
  addEventListener(t2, fn) { (this.listeners[t2] = this.listeners[t2] || []).push(fn); }
  fire(t2, e) { (this.listeners[t2] || []).forEach((fn) => fn(e || { target: this })); }
  all() { return [this].concat(...this.children.map((c) => c.all())); }
  text() { return this.all().map((n) => n.textContent).join(' '); }
}
function sharedStore(init) {
  const m = Object.assign({}, init), tabs = [];
  function tab() {
    const me = { listeners: {}, reloads: 0 };
    me.storage = {
      getItem: (k) => (k in m ? m[k] : null),
      setItem: (k, v) => {
        const old = k in m ? m[k] : null; m[k] = String(v);
        if (old !== m[k]) tabs.forEach((o) => { if (o !== me) (o.listeners.storage || []).forEach((fn) => fn({ key: k, oldValue: old, newValue: m[k], storageArea: o.storage })); });
      },
      removeItem: (k) => { delete m[k]; }, m
    };
    me.win = { addEventListener: (t2, fn) => { (me.listeners[t2] = me.listeners[t2] || []).push(fn); }, location: { reload: () => { me.reloads++; } } };
    me.doc = Object.assign(new Node2('#document'), { visibilityState: 'visible', createElement: (tag) => new Node2(tag), body: new Node2('body') });
    me.fire = (t2) => (me.listeners[t2] || []).forEach((fn) => fn({}));
    me.hide = () => { me.doc.visibilityState = 'hidden'; me.doc.fire('visibilitychange'); };
    tabs.push(me);
    return me;
  }
  return { m, tab };
}
const prog0 = () => JSON.stringify({ v: 1, mode: 'full', xp: 300, goal: 5, day: { d: '', solved: 0, xp: 0 }, streak: { n: 0, best: 0, freezes: 0, last: null }, themes: {}, hist: [] });
const solve = (pr, i) => pr.record({ kind: 'puzzle', id: 'tt' + i, rating: 500, userRating: 500, themes: ['fork'], solved: true, clean: true });
t('two tabs: an older tab that only looked does not wipe the XP earned in the other when it is hidden or closed', () => {
  const S2 = sharedStore({ 'pawnup.prog': prog0() });
  const tb = S2.tab(), ta = S2.tab();
  const B = P.create({ storage: tb.storage, doc: tb.doc, win: tb.win, now: clock('2026-12-04T10:00:00').now });
  const A = P.create({ storage: ta.storage, doc: ta.doc, win: ta.win, now: clock('2026-12-04T10:00:00').now, debounce: 0 });
  for (let i = 0; i < 3; i++) solve(A, i);
  assert.strictEqual(JSON.parse(S2.m['pawnup.prog']).xp, 339);
  tb.hide(); tb.fire('pagehide'); B.flush();
  assert.strictEqual(JSON.parse(S2.m['pawnup.prog']).xp, 339, 'tab B wrote its stale copy over tab A');
});
t('two tabs: once another tab saves, this tab never writes again (debounced save, hide, close, flush) and offers a reload', () => {
  const S2 = sharedStore({ 'pawnup.prog': prog0() });
  const tb = S2.tab(), ta = S2.tab();
  const B = P.create({ storage: tb.storage, doc: tb.doc, win: tb.win, now: clock('2026-12-04T10:00:00').now, debounce: 60000 });
  const A = P.create({ storage: ta.storage, doc: ta.doc, win: ta.win, now: clock('2026-12-04T10:00:00').now, debounce: 0 });
  solve(B, 9);                       // B has an unsaved change waiting for its debounce
  for (let i = 0; i < 3; i++) solve(A, i);
  const want = S2.m['pawnup.prog'];
  assert.strictEqual(JSON.parse(want).xp, 339);
  assert.strictEqual(B.stale, true, 'B knows its copy is out of date'); assert.strictEqual(A.stale, false);
  solve(B, 10); B.setGoal(3); B.mode = 'zen';
  tb.hide(); tb.fire('pagehide'); B.flush();
  assert.strictEqual(S2.m['pawnup.prog'], want, 'B wrote after A saved');
  const bar = tb.doc.body.all().find((n) => n.className === 'pu-stale');
  assert.ok(bar, 'B shows a banner'); assert.ok(/another tab/i.test(bar.text()) && /reload/i.test(bar.text()), bar.text());
  assert.strictEqual(bar.attrs.role, 'alert');
  const btn = bar.all().find((n) => n.tag === 'button');
  btn.fire('click'); assert.strictEqual(tb.reloads, 1, 'Reload reloads the page');
  assert.ok(!ta.doc.body.all().some((n) => n.className === 'pu-stale'), 'the tab that saved shows no banner');
  solve(A, 3); assert.strictEqual(JSON.parse(S2.m['pawnup.prog']).xp, 352, 'the up-to-date tab keeps saving');
});
t('two tabs: only progress keys (or a cleared store) make a tab stale; a view switch in another tab does not', () => {
  const S2 = sharedStore({ 'pawnup.prog': prog0() });
  const tb = S2.tab(), ta = S2.tab();
  const B = P.create({ storage: tb.storage, doc: tb.doc, win: tb.win, now: clock('2026-12-04T10:00:00').now, debounce: 0 });
  ta.storage.setItem('pawnup.view', 'play'); ta.storage.setItem('pawnup.sound', '1'); ta.storage.setItem('pawnup.play.cfg', '{}');
  tb.listeners.storage.forEach((fn) => fn({ key: 'pawnup-restore', newValue: 'x', storageArea: {} }));
  assert.strictEqual(B.stale, false);
  solve(B, 1); assert.strictEqual(JSON.parse(S2.m['pawnup.prog']).xp, 313);
  ta.storage.setItem('pawnup.v2', '{"rating":500}');
  assert.strictEqual(B.stale, true, 'a puzzle save in another tab');
  const S3 = sharedStore({}), tc = S3.tab();
  const C = P.create({ storage: tc.storage, doc: tc.doc, win: tc.win, now: clock('2026-12-04T10:00:00').now, debounce: 0 });
  tc.listeners.storage.forEach((fn) => fn({ key: null, newValue: null, storageArea: tc.storage }));
  assert.strictEqual(C.stale, true, 'localStorage.clear() in another tab');
});
t('api: freeze() stops every write without a banner (used by a restore that reloads)', () => {
  const S2 = sharedStore({ 'pawnup.prog': prog0() }), tb = S2.tab();
  const B = P.create({ storage: tb.storage, doc: tb.doc, win: tb.win, now: clock('2026-12-04T10:00:00').now, debounce: 60000 });
  solve(B, 1); B.freeze(true);
  tb.fire('pagehide'); B.flush();
  assert.strictEqual(S2.m['pawnup.prog'], prog0());
  assert.ok(!tb.doc.body.all().some((n) => n.className === 'pu-stale'));
  B.freeze(false); B.flush();
  assert.strictEqual(JSON.parse(S2.m['pawnup.prog']).xp, 313, 'unfrozen, the pending change is saved');
});

// ---------- backup restore (src/backup.js) against a store with a size limit ----------
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = path.join(__dirname, '..');
function quotaStore(o, limit, log) {
  const size = () => Object.keys(o).reduce((n, k) => n + k.length + o[k].length, 0);
  return {
    getItem: (k) => (k in o ? o[k] : null),
    setItem: (k, v) => {
      v = String(v);
      const had = k in o, old = o[k];
      o[k] = v;
      if (size() > limit) { if (had) o[k] = old; else delete o[k]; const e = new Error('The quota has been exceeded.'); e.name = 'QuotaExceededError'; e.code = 22; throw e; }
      if (log) log.push(k);
    },
    removeItem: (k) => { delete o[k]; },
    key: (i) => Object.keys(o)[i], get length() { return Object.keys(o).length; }
  };
}
class BkEl extends Node2 {
  constructor(id) { super('el'); this.id = id; this.value = ''; this.innerHTML = ''; this.style = {}; this.dataset = {}; const c = new Set(); this.cls = c;
    this.classList = { add: (x) => c.add(x), remove: (x) => c.delete(x), contains: (x) => c.has(x), toggle: (x, on) => ((on === undefined ? !c.has(x) : on) ? c.add(x) : c.delete(x)) };
    this.parentNode = { insertBefore() {} }; }
  focus() {} select() {} after() {}
}
// runs backup.js (and optionally progress.js after it, as in the built page) in a stub window
function page(store, session, opts) {
  opts = opts || {};
  const els = {}, timers = [], winL = {}, docL = {};
  const document = { getElementById: (id) => els[id] || (els[id] = new BkEl(id)), createElement: (tag) => new BkEl(tag), querySelector: () => new BkEl(),
    body: new BkEl('body'), visibilityState: 'visible', addEventListener: (t2, fn) => { (docL[t2] = docL[t2] || []).push(fn); } };
  const w = { localStorage: store, sessionStorage: session, document, location: { reloads: 0, reload() { this.reloads++; } },
    setTimeout: (fn) => { timers.push(fn); return timers.length; }, clearTimeout: (i) => { timers[i - 1] = null; },
    addEventListener: (t2, fn) => { (winL[t2] = winL[t2] || []).push(fn); },
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'), atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    escape, unescape, encodeURIComponent, decodeURIComponent, JSON, Date, Object, String, Number, Math, Error, navigator: {} };
  w.window = w; w.self = w; w.top = w;
  const ctx = vm.createContext(w);
  vm.runInContext(fs.readFileSync(path.join(SRC, 'backup.js'), 'utf8'), ctx, { filename: 'backup.js' });
  if (opts.progress) vm.runInContext(fs.readFileSync(path.join(SRC, 'progress.js'), 'utf8'), ctx, { filename: 'progress.js' });
  return { w, els, $: document.getElementById, runTimers: () => { while (timers.some(Boolean)) { const i = timers.findIndex(Boolean), fn = timers[i]; timers[i] = null; fn(); } },
    pagehide: () => { document.visibilityState = 'hidden'; (docL.visibilitychange || []).forEach((fn) => fn()); (winL.pagehide || []).forEach((fn) => fn({})); } };
}
const sessionStub = (o) => ({ getItem: (k) => (k in o ? o[k] : null), setItem: (k, v) => { o[k] = String(v); }, removeItem: (k) => { delete o[k]; } });
const noSession = { getItem: () => null, setItem: () => { throw new Error('SecurityError'); }, removeItem() {} };
const cur = () => ({ 'pawnup.v2': JSON.stringify({ rating: 900, solved: ['a', 'b'] }), 'pawnup.prog': prog0(), 'pawnup.snd.move': 'data:audio/mp3;base64,AAAA', 'pawnup.view': '"play"' });
const bigBackup = () => ({ 'pawnup.snd.move': 'data:audio/mp3;base64,' + 'Q'.repeat(6000), 'pawnup.prog': prog0().replace('"xp":300', '"xp":9000'), 'pawnup.v2': JSON.stringify({ rating: 1500, solved: ['x'] }) });
const park = (data) => JSON.stringify({ app: 'pawn-up', v: 1, saved: '2026-12-01T00:00:00Z', data });
t('restore: a backup too big for the space left is rolled back whole, says why, and can be tried again', () => {
  const o = cur(), before = cur(), session = {}, log = [];
  session['pawnup-restore'] = park(bigBackup());
  const pg = page(quotaStore(o, 3000, log), sessionStub(session));
  pg.runTimers();
  assert.deepStrictEqual(Object.assign({}, o), before, 'the store was left half restored');
  assert.deepStrictEqual(log.slice(0, 2).sort(), ['pawnup.prog', 'pawnup.v2'], 'progress keys are written before sounds: ' + log.join());
  const st = pg.$('bkStatus');
  assert.ok(/storage space/i.test(st.textContent) && st.classList.contains('bad'), 'status: ' + st.textContent);
  assert.strictEqual(pg.$('backupPanel').hidden, false, 'the panel opens to show it');
  assert.strictEqual(session['pawnup-restore'], undefined, 'no automatic retry on the next load');
  assert.strictEqual(pg.$('bkConfirm').hidden, false, 'the same backup is offered again');
});
t('restore: a backup that fits replaces every pawnup.* key and the parked copy goes only after the write', () => {
  const o = cur(), session = {}, data = bigBackup();
  session['pawnup-restore'] = park(data);
  const pg = page(quotaStore(o, 1e6), sessionStub(session));
  pg.runTimers();
  assert.deepStrictEqual(Object.assign({}, o), data);
  assert.strictEqual(session['pawnup-restore'], undefined);
  assert.ok(/restored/i.test(pg.$('bkStatus').textContent));
  // a parked copy that is not a backup is dropped, so it can't come back on every load
  session['pawnup-restore'] = 'junk';
  page(quotaStore(o, 1e6), sessionStub(session));
  assert.strictEqual(session['pawnup-restore'], undefined);
  assert.deepStrictEqual(Object.assign({}, o), data);
});
t('restore: the rollback frees the new values first, so a big old sound fits back in', () => {
  // the new small-named sound (1500) is written, then the new capture (1600) runs out of room; putting the old 2000-char
  // capture back only fits once the new move sound is gone
  const o = { 'pawnup.snd.capture': 'C'.repeat(2000), 'pawnup.snd.move': 'm', 'pawnup.v2': '{"rating":900}' }, before = Object.assign({}, o), session = {};
  session['pawnup-restore'] = park({ 'pawnup.snd.capture': 'C'.repeat(1600), 'pawnup.snd.move': 'M'.repeat(1500), 'pawnup.v2': '{"rating":1500}' });
  const pg = page(quotaStore(o, 3000), sessionStub(session));
  assert.deepStrictEqual(Object.assign({}, o), before);
  assert.ok(/left as it was/.test(pg.$('bkStatus').textContent), pg.$('bkStatus').textContent);
});
t('single tab: a change is still saved when the page is hidden, and when it is closed', () => {
  const S2 = sharedStore({ 'pawnup.prog': prog0() }), tb = S2.tab();
  const B = P.create({ storage: tb.storage, doc: tb.doc, win: tb.win, now: clock('2026-12-04T10:00:00').now, debounce: 60000 });
  solve(B, 1);
  assert.strictEqual(S2.m['pawnup.prog'], prog0(), 'debounced: not yet');
  tb.hide();
  assert.strictEqual(JSON.parse(S2.m['pawnup.prog']).xp, 313, 'saved on hide');
  solve(B, 2); tb.fire('pagehide');
  assert.strictEqual(JSON.parse(S2.m['pawnup.prog']).xp, 326, 'saved on close');
});
t('restore without sessionStorage: nothing saves over the restored values before the reload (pagehide, debounced XP)', () => {
  const o = cur(), data = bigBackup();
  const pg = page(quotaStore(o, 1e6), noSession, { progress: true });
  const PU = pg.w.PU;
  PU.progress.record({ kind: 'puzzle', id: 'z', rating: 500, userRating: 500, solved: true, clean: true });   // waits for its debounce
  pg.$('bkPaste').value = PU.backup.toCode({ app: 'pawn-up', v: 1, saved: '', data });
  pg.$('bkUse').fire('click'); pg.$('bkDo').fire('click');
  assert.strictEqual(pg.w.location.reloads, 1);
  pg.pagehide(); pg.runTimers(); PU.progress.flush();
  assert.deepStrictEqual(Object.assign({}, o), data, 'an old save landed on the restored values');
});
t('restore without sessionStorage, out of space: rolled back, says why, no reload, saving still works', () => {
  const o = cur(), before = cur();
  const pg = page(quotaStore(o, 3000), noSession, { progress: true });
  const PU = pg.w.PU;
  pg.$('bkPaste').value = PU.backup.toCode({ app: 'pawn-up', v: 1, saved: '', data: bigBackup() });
  pg.$('bkUse').fire('click'); pg.$('bkDo').fire('click');
  assert.strictEqual(pg.w.location.reloads, 0);
  assert.deepStrictEqual(Object.assign({}, o), before);
  assert.ok(/storage space/i.test(pg.$('bkStatus').textContent), pg.$('bkStatus').textContent);
  PU.progress.record({ kind: 'puzzle', id: 'z', rating: 500, userRating: 500, solved: true, clean: true });
  PU.progress.flush();
  assert.strictEqual(JSON.parse(o['pawnup.prog']).xp, 313, 'progress saves again after the failed restore');
});

console.log(pass + ' progress tests passed' + (process.exitCode ? ' (with failures above)' : ''));
