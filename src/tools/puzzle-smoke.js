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
  requestAnimationFrame: (fn) => setTimeout(fn, 0),
  addEventListener: (t, fn) => { (winListeners[t] = winListeners[t] || []).push(fn); },
};
const winListeners = {};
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
  assert.ok(r1 - D().S.rating <= 12, 'a single miss costs at most 12 points, cost ' + (r1 - D().S.rating));
  assert.ok(/Rating −\d+/.test(els.fbBody.innerHTML), 'the miss message states the rating change');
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
  // regression (#8): stepping back onto today's daily keeps it a daily; (#12) retrying it keeps the Daily header
  click('skipBtn'); await waitPlay();
  click('prevBtn'); await waitPlay();
  click('prevBtn'); await waitPlay();
  assert.strictEqual(D().cur.daily, pz.dayKey(new Date()), 'back onto a daily keeps its date');
  assert.ok(/^Daily/.test(els.pzNum.textContent), 'header says Daily, got ' + els.pzNum.textContent);
  await solve();
  click('retryBtn'); await waitPlay();
  assert.ok(/^Daily/.test(els.pzNum.textContent), 'retry header says Daily, got ' + els.pzNum.textContent);
  ok('daily: today\'s puzzle is hash(date); Next goes to yesterday\'s; Back and Retry keep it a daily');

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
  assert.ok(/Strike 1\/3 — the move was /.test(els.fbTitle.textContent), 'strike text: ' + els.fbTitle.textContent);
  assert.ok(els.pzStrike.classList.contains('show') && /Strike 1\/3/.test(els.pzStrike.textContent), 'strike banner on the board');
  await sleep(1100);
  await waitPlay();
  document.dispatch('pu:view', 'play');   // leaving the tab ends the rush
  assert.strictEqual(D().rush.on, false); assert.strictEqual(D().S.rushBest, 2);
  ok('rush: 2 solved, a strike on a wrong move, best score saved, ends when leaving the tab');

  // a brand-new profile in Rated mode sees the one-line tip, once dismissed it stays away
  const played0 = D().S.played;
  D().S.played = 0; D().S.tipOff = 0;
  pick('pzModes', { mode: 'rated' });
  await waitPlay(); await sleep(400);
  assert.ok(/New here\? Try the Learn tab first/.test(els.fbBody.innerHTML), 'tip for a fresh profile: ' + els.fbBody.innerHTML);
  els.fbBody.fire('click', { closest: () => ({}) });
  assert.strictEqual(D().S.tipOff, 1);
  click('nextBtn'); click('skipBtn'); await waitPlay(); await sleep(400);
  assert.ok(!/New here/.test(els.fbBody.innerHTML), 'tip stays dismissed');
  D().S.played = played0;
  ok('fresh profile: dismissible Learn/Practice tip in Rated');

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

  // regression #1: a third strike via Solution, then Next straight away, ends the rush (no fourth puzzle)
  pick('pzModes', { mode: 'rush' });
  click('rushStart');
  for (let k = 1; k <= 3; k++) {
    await waitPlay();
    const id = D().P.id;
    click('solBtn');
    assert.strictEqual(D().rush.strikes, k);
    assert.strictEqual(els.nextBtn.hidden, false, 'Next is visible while the solution plays');
    click('nextBtn');
    if (k < 3) { assert.strictEqual(D().rush.on, true); assert.notStrictEqual(D().P.id, id); }
  }
  assert.strictEqual(D().rush.on, false, 'third strike + Next ended the rush');
  assert.strictEqual(D().rush.strikes, 3);
  ok('regression #1: third strike by Solution then Next ends the rush');

  // regression #2: Skip in Review never serves the same puzzle again straight away
  pick('pzModes', { mode: 'rated' });
  for (let i = 0; i < 2; i++) { await wrongMove(); await sleep(900); click('skipBtn'); }   // make sure 2+ are due
  pick('pzModes', { mode: 'review' });
  await waitPlay();
  const skipped = D().P.id;
  click('skipBtn');
  await sleep(100);
  assert.ok(!D().P || D().P.id !== skipped, 'skip moved on to a different review puzzle');
  for (let i = 0; i < 4 && D().P; i++) { const id = D().P.id; await waitPlay().catch(() => {}); if (D().phase !== 'play') break; click('skipBtn'); await sleep(100); if (D().P) assert.notStrictEqual(D().P.id, id); }
  ok('regression #2: Skip in Review moves to a different puzzle');

  // regression #3: a rated miss is saved at the wrong move (review + played), and pagehide records it
  pick('pzModes', { mode: 'rated' });
  await waitPlay();
  const xpA = PU.progress.state().xp, missId = D().P.id;
  await wrongMove();
  const sv = JSON.parse(store['pawnup.v2']);
  assert.ok(sv.review[missId] && sv.fin.includes(missId), 'miss saved before the puzzle ends');
  (winListeners.pagehide || []).forEach((fn) => fn({}));
  assert.ok(JSON.parse(store['pawnup.prog']).xp === xpA + 2, 'pagehide recorded the missed puzzle (+2 XP) and flushed');
  ok('regression #3: rated miss saved at the wrong move; pagehide records and flushes it');

  // regression #4: hint, Skip, Back opens the hinted puzzle as a replay (no rating credit)
  await sleep(900);
  click('skipBtn'); await waitPlay();
  const hintedId = D().P.id, rBefore = D().S.rating;
  click('hintBtn');
  click('skipBtn'); await waitPlay();
  click('prevBtn'); await waitPlay();
  assert.strictEqual(D().P.id, hintedId);
  assert.strictEqual(D().cur.replay, true, 'hinted puzzle comes back as a replay');
  await solve();
  assert.strictEqual(D().S.rating, rBefore, 'no rating for a puzzle you took a hint on');
  ok('regression #4: hint, Skip, Back is a replay with no rating change');

  // #10: Hint and Solution are disabled while the board is animating
  click('nextBtn');
  assert.strictEqual(D().phase, 'busy'); assert.strictEqual(els.hintBtn.disabled, true); assert.strictEqual(els.solBtn.disabled, true);
  await waitPlay();
  assert.strictEqual(els.hintBtn.disabled, false);
  ok('hint/solution disabled while busy');

  // #6: a tiny theme keeps serving puzzles instead of "finished every puzzle"
  const tiny = Object.keys(pz.PATTERNS).map((t) => [t, ALL.filter((p) => p.themes.includes(t)).length]).filter((x) => x[1] >= 2).sort((a, b) => a[1] - b[1])[0][0];
  PU.puzzles.practice([tiny]);
  for (let i = 0; i < 6; i++) { await waitPlay(); assert.ok(pz.matches(D().P, tiny)); click('skipBtn'); }
  await waitPlay();
  PU.puzzles.practice(['vukovicMate']);   // no puzzles in this set: dropped, falls back to other themes
  await waitPlay();
  assert.ok(!D().S.pthemes.includes('vukovicMate'));
  ok('thin practice themes cycle; empty themes are dropped (' + tiny + ')');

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
