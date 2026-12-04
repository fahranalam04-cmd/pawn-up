// Headless smoke test of the Puzzles tab: runs progress.js and the built puzzle script against a stub DOM with chess.js,
// migrates an old v2 save, then plays puzzles in every mode (Rated, Practice, Review, Daily, Rush, Zen auto-advance).
// usage: node src/tools/puzzle-smoke.js        (takes ~20 s of real timers; no browser needed)
const assert = require('assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = path.join(__dirname, '..');
const R = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
const { Chess } = require('../vendor/chess.min.js');
const pz = require('../puzzle.head.js');
const ALL = pz.decode(JSON.parse(R('puzzles.json')));

// ---------- a very small DOM ----------
class El {
  constructor(id) {
    this.id = id; this.textContent = ''; this.innerHTML = ''; this.hidden = false; this.disabled = false; this.className = '';
    this.style = {}; this.dataset = {}; this.attrs = {}; this.listeners = {}; this.value = '';
    const cls = new Set();
    this.classList = { add: (c) => cls.add(c), remove: (c) => cls.delete(c), toggle: (c, on) => (on === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : on ? cls.add(c) : cls.delete(c)), contains: (c) => cls.has(c) };
    this.children = id === 'rushStrikes' ? [new El(), new El(), new El()] : [];
  }
  addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  appendChild() {}
  closest() { return null; }
  fire(t, target) { (this.listeners[t] || []).forEach((fn) => fn({ target: target || this, preventDefault() {} })); }
}
const els = {};
const docListeners = {};
const document = {
  getElementById: (id) => els[id] || (els[id] = new El(id)),
  querySelectorAll: () => [],
  querySelector: () => new El(),
  createElement: () => new El(),
  documentElement: { dataset: {} },
  body: { dataset: { view: 'puzzles' }, appendChild() {} },
  visibilityState: 'visible',
  addEventListener: (t, fn) => { (docListeners[t] = docListeners[t] || []).push(fn); },
  dispatch: (t, detail) => (docListeners[t] || []).forEach((fn) => fn({ detail, target: {}, key: detail })),
};
const store = {};
const localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };
const boards = [];
const toasts = [];
let shown = null;
const PU = {
  sfx: new Proxy({}, { get: () => () => {} }),
  sound: { muted: false, style: 'wood', hasCustom: () => false },
  moveSound: () => {},
  Board: class { constructor(el, opts) { this.opts = opts; boards.push(this); } set(g) { this.g = g; } clearAnno() {} },
  showView: (v) => { shown = v; },
};
const win = {
  PU, PU_PIECE_SETS: { cburnett: { name: 'Classic', by: 'x', lic: 'y' } },
  document, localStorage, Chess, setTimeout, clearTimeout, setInterval, clearInterval, console, Date, Math, JSON,
  requestAnimationFrame: (fn) => setTimeout(fn, 0), addEventListener() {},
};
win.window = win; win.self = win;
const ctx = vm.createContext(win);

// ---------- an old v2 save ----------
const inSet = ALL.filter((p) => p.rating >= 500 && p.rating < 800);
const forkOne = inSet.find((p) => p.cat === 'fork');
store['pawnup.v2'] = JSON.stringify({
  rating: 612, streak: 3, best: 9, solved: [inSet[0].id, inSet[1].id, 'zzOLD1'], missed: [inSet[2].id, inSet[3].id, 'zzOLD2'],
  seen: [inSet[0].id, inSet[1].id, inSet[2].id, inSet[3].id, 'zzOLD1', 'zzOLD2'], history: ['ok', 'bad', 'ok'], filter: 'fork',
  played: 40, pieces: 'cburnett', trail: ['zzOLD3', forkOne.id], pos: 1, seenV: 1, classicV: 1
});
const puzzleScript = (R('puzzle.head.js') + R('puzzle.tail.js')).replace('/*PUZZLES*/', () => R('puzzles.json').trim());
vm.runInContext(R('progress.js'), ctx, { filename: 'progress.js' });
vm.runInContext(puzzleScript, ctx, { filename: 'puzzle.js' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const D = () => PU.puzzles._debug();
const board = boards[0];
async function waitPlay() { for (let i = 0; i < 60 && D().phase !== 'play'; i++) await sleep(50); assert.strictEqual(D().phase, 'play', 'puzzle never became playable'); }
async function solve() {
  await waitPlay();
  const id = D().P.id;
  while (D().phase === 'play' && D().P.id === id) {
    const u = D().P.moves[D().step];
    board.opts.onMove(u.slice(0, 2), u.slice(2, 4), u[4]);
    for (let i = 0; i < 40 && D().phase === 'busy'; i++) await sleep(50);
  }
  return id;
}
async function wrongMove() {
  await waitPlay();
  const g = new Chess(board.g.fen());
  const right = D().P.moves[D().step];
  const m = g.moves({ verbose: true }).find((x) => x.from + x.to !== right.slice(0, 4) && !(() => { const h = new Chess(g.fen()); h.move(x); return h.in_checkmate(); })());
  board.opts.onMove(m.from, m.to, m.promotion);
  await sleep(150);
}
const click = (id) => els[id].fire('click');
const pick = (id, data) => els[id].fire('click', { dataset: data, closest() { return this; } });
let steps = 0;
const ok = (msg) => { steps++; console.log('ok', msg); };

(async () => {
  // migration
  let S = D().S;
  assert.strictEqual(S.rating, 612); assert.ok(S.solved.includes('zzOLD1') && S.missed.includes('zzOLD2'));
  assert.strictEqual(D().mode, 'practice'); assert.strictEqual(JSON.stringify(S.pthemes), '["fork"]');
  assert.ok(S.review[inSet[2].id] && !S.review.zzOLD2);
  assert.ok(PU.progress.state().xp >= 20); assert.strictEqual(PU.progress.state().hist[0][1], 612);
  assert.ok(!S.trail.includes('zzOLD3'));
  ok('v2 save migrated: rating kept, fork filter -> Practice, misses -> Review, XP imported, unknown ids ignored');

  // practice
  await waitPlay();
  assert.ok(pz.matches(D().P, 'fork'), 'practice puzzle is a fork');
  const xp0 = PU.progress.state().xp;
  await solve();
  assert.strictEqual(D().phase, 'done'); assert.ok(PU.progress.state().xp > xp0); assert.strictEqual(D().S.rating, 612);
  ok('practice: fork puzzle solved, XP up, rating unchanged');

  // rated: clean solve, then a wrong move + solution
  pick('pzModes', { mode: 'rated' });
  await waitPlay();
  assert.ok(!/checkmate/i.test(els.goalText.textContent), 'rated goal hides the theme');
  await solve();
  assert.ok(D().S.rating > 612, 'rating went up');
  const r1 = D().S.rating;
  click('nextBtn');
  await wrongMove();
  assert.ok(D().S.rating < r1, 'wrong move costs rating');
  const missedId = D().P.id;
  await sleep(900);
  click('solBtn');
  assert.ok(D().S.review[missedId], 'missed puzzle queued for review');
  ok('rated: solve raises rating, wrong move lowers it, solution queues a review');
  await sleep(2500);

  // review
  pick('pzModes', { mode: 'review' });
  await waitPlay();
  assert.strictEqual(D().cur.mode, 'review');
  const rid = await solve();
  assert.strictEqual(D().S.review[rid][0], 1, 'review promoted to box 1');
  assert.strictEqual(D().S.revDay.n, 1);
  ok('review: clean solve moves the puzzle to box 1 (due tomorrow)');

  // daily
  pick('pzModes', { mode: 'daily' });
  await waitPlay();
  assert.strictEqual(D().P.id, pz.daily(ALL, pz.dayKey(new Date())).id);
  await solve();
  assert.strictEqual(D().S.daily[pz.dayKey(new Date())], 'ok');
  click('nextBtn');
  await waitPlay();
  const y = new Date(); y.setDate(y.getDate() - 1);
  assert.strictEqual(D().P.id, pz.daily(ALL, pz.dayKey(y)).id);
  ok('daily: today\'s puzzle is hash(date); Next goes to yesterday\'s');

  // rush
  pick('pzModes', { mode: 'rush' });
  assert.strictEqual(D().rush.on, false);
  click('rushStart');
  assert.strictEqual(D().rush.on, true);
  await solve(); await sleep(450);
  await solve(); await sleep(450);
  assert.strictEqual(D().rush.score, 2);
  await wrongMove();
  assert.strictEqual(D().rush.strikes, 1);
  await sleep(900);
  await waitPlay();
  document.dispatch('pu:view', 'play');   // leaving the tab ends the rush
  assert.strictEqual(D().rush.on, false); assert.strictEqual(D().S.rushBest, 2);
  ok('rush: 2 solved, a strike on a wrong move, best score saved, ends when leaving the tab');

  // zen auto-advance
  pick('pzModes', { mode: 'rated' });
  PU.progress.mode = 'zen';
  const before = await solve();
  await sleep(700);
  assert.notStrictEqual(D().P.id, before, 'zen moved on by itself');
  PU.progress.mode = 'full';
  ok('zen: next puzzle loads by itself after a solve');

  // back / forward / retry / hint keep working
  await waitPlay();
  click('hintBtn');
  assert.ok(/Move your/.test(els.fbTitle.textContent), 'hint shows the full move');
  await solve();
  click('prevBtn');
  await waitPlay();
  assert.strictEqual(D().cur.replay, true, 'going back opens a played puzzle as a replay');
  click('fwdBtn'); await waitPlay();
  click('skipBtn'); await waitPlay();
  await solve();
  click('retryBtn'); await waitPlay();
  assert.strictEqual(D().cur.retry, true);
  ok('hint, back, forward, skip and retry work');

  // public API
  const q = PU.puzzles.query({ themes: ['backRankMate'], maxRating: 1000, limit: 5 });
  assert.strictEqual(q.length, 5); assert.ok(q.every((p) => p.themes.includes('backRankMate') && Array.isArray(p.moves)));
  PU.puzzles.practice(['capturingDefender']);
  assert.strictEqual(shown, 'puzzles'); assert.strictEqual(D().mode, 'practice'); assert.strictEqual(JSON.stringify(D().S.pthemes), '["removeDefender"]');
  await waitPlay();
  assert.ok(pz.matches(D().P, 'capturingDefender'));
  assert.strictEqual(PU.puzzles.rating(), D().S.rating);
  ok('PU.puzzles.query / practice / rating');

  // persistence
  PU.progress.flush();
  const saved = JSON.parse(store['pawnup.v2']), prog = JSON.parse(store['pawnup.prog']);
  assert.ok(saved.solved.includes('zzOLD1') && saved.v3 === 1 && saved.rating === D().S.rating);
  assert.ok(prog.xp > 0 && prog.hist.length >= 3 && prog.themes);
  const st = PU.progress.state();
  console.log('progress:', JSON.stringify({ level: st.level, xp: st.xp, today: st.today, streak: st.streak, themes: Object.keys(st.themes).length, hist: st.hist.length }));
  ok('state saved to pawnup.v2 and pawnup.prog');
  console.log(steps + ' smoke steps passed');
  process.exit(0);
})().catch((e) => { console.error('SMOKE FAIL:', e.stack || e); process.exit(1); });
