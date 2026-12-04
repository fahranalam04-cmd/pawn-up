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

console.log(pass + ' progress tests passed' + (process.exitCode ? ' (with failures above)' : ''));
