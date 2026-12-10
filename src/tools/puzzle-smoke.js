// Headless smoke test of the Puzzles tab: runs progress.js and the built puzzle script against a stub DOM with chess.js,
// migrates an old v2 save, then plays puzzles in every mode (Rated, Practice, Review, Daily, Rush, Zen auto-advance).
// Then (keyboard input): checks the typed-move parser in a stub window, and runs the real Puzzles tab in headless Chrome to type moves,
// use the arrow-key cursor, and check that typing triggers no page shortcut (helpers: kb-helpers.js).
// usage: node src/tools/puzzle-smoke.js [browserPath]   (about 20 s of real timers, then one headless Chrome run)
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
  querySelectorAll() { return []; }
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
const tiersScript = R('tiers.js').replace('/*TIERS*/null', () => R('tiers.json').trim());
const puzzleScript = (R('puzzle.head.js') + tiersScript + R('path.js') + R('path.map.js') + R('puzzle.tail.js')).replace('/*PUZZLES*/', () => R('puzzles.json').trim());
const TIERS = JSON.parse(R('tiers.json'));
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

// ---------- saves that name puzzle ids the pool no longer has (ids dropped between releases) ----------
// Boots the page script in a fresh stub environment per saved state; nothing may throw, the board must show a valid pool puzzle,
// and Next / Back must keep working.
const GONE = ['0HONH', '8769R', 'Pvvrc', 'PU8NB', 'STxLw', 'F6ewT', 'Ezelh'];
async function missingIdsCheck() {
  const poolIds = new Set(ALL.map((p) => p.id));
  GONE.forEach((id) => assert.ok(!poolIds.has(id), id + ' is meant to be absent from the pool'));
  const real = ALL.filter((p) => p.rating >= 500 && p.rating < 800);
  const dayKey = pz.dayKey(new Date());
  const base = () => ({
    rating: 600, solved: [GONE[0], real[0].id], missed: [GONE[1], real[1].id], seen: GONE.concat([real[0].id, real[1].id]), fin: [GONE[2]],
    history: ['ok', 'bad'], played: 5, pieces: 'cburnett', seenV: 1, classicV: 1, v3: 1,
    trail: [real[2].id, GONE[3], GONE[4]], pos: 2, revRecent: [GONE[5], GONE[0]], revDay: { d: dayKey, n: 0 },
    review: { [GONE[0]]: [0, 0], [GONE[1]]: [2, 0], [GONE[2]]: [0, 1] },
    lkeys: { [GONE[3]]: 2, [GONE[4]]: 1 }, dkeys: { [GONE[3]]: dayKey }, daily: { [dayKey]: 'ok' },
    diff: { kind: 'tier', off: 0, tier: 'starter', rated: true, miss: 1, stats: { starter: [2, 3] } }
  });
  const cases = [
    ['rated, current puzzle missing', (s) => { s.pmode = 'rated'; }],
    ['rated, whole trail missing', (s) => { s.pmode = 'rated'; s.trail = GONE.slice(); s.pos = 3; }],
    ['pos beyond a trail that shrinks', (s) => { s.pmode = 'rated'; s.trail = [GONE[0], real[3].id, GONE[1]]; s.pos = 0; }],
    ['review, only missing ids in the queue', (s) => { s.pmode = 'review'; }],
    ['review, missing ids plus one real one due', (s) => { s.pmode = 'review'; s.review[real[4].id] = [0, 0]; }],
    ['practice', (s) => { s.pmode = 'practice'; s.pthemes = ['fork']; }],
    ['daily with missing keys', (s) => { s.pmode = 'daily'; }],
    ['offset difficulty', (s) => { s.pmode = 'rated'; s.diff = { kind: 'offset', off: 300, tier: 'gone', stats: {} }; }],
  ];
  for (const [name, mut] of cases) {
    const st = {}, els2 = {}, boards2 = [];
    const doc = { ...document, getElementById: (id) => els2[id] || (els2[id] = new El(id)), documentElement: { dataset: {} }, body: { dataset: { view: 'puzzles' }, appendChild() {} }, addEventListener() {} };
    const ls = { getItem: (k) => (k in st ? st[k] : null), setItem: (k, v) => { st[k] = String(v); }, removeItem: (k) => { delete st[k]; } };
    const pu = { sfx: PU.sfx, sound: PU.sound, moveSound: () => {}, Board: class { constructor(el, o) { this.opts = o; boards2.push(this); } set(g) { this.g = g; } clearAnno() {} }, showView: () => {} };
    const w = { ...win, PU: pu, document: doc, localStorage: ls, addEventListener() {} };
    w.window = w; w.self = w;
    const c2 = vm.createContext(w);
    const saved = base(); mut(saved);
    st['pawnup.v2'] = JSON.stringify(saved);
    st['pawnup.prog'] = JSON.stringify({ xp: 50, solved: GONE.slice(), attempts: GONE.map((id) => ({ id })) });
    try {
      vm.runInContext(R('progress.js'), c2, { filename: 'progress.js' });
      vm.runInContext(puzzleScript, c2, { filename: 'puzzle.js' });
    } catch (e) { assert.fail(name + ': load threw ' + (e.stack || e)); }
    const D2 = () => pu.puzzles._debug();
    // the tab opens on the puzzle path's map; the saved mode is one tap away
    assert.strictEqual(D2().screen, 'home', name + ': opens on the map');
    els2.homeModes.fire('click', { dataset: { mode: D2().mode }, closest() { return this; } });
    const valid = (label) => {
      const d = D2();
      assert.ok(d.P && poolIds.has(d.P.id) && !GONE.includes(d.P.id), name + ' ' + label + ': shows a pool puzzle, got ' + (d.P && d.P.id));
      assert.ok(boards2[0] && boards2[0].g, name + ' ' + label + ': board has a position');
    };
    valid('on load');
    for (let i = 0; i < 40 && D2().phase !== 'play'; i++) await sleep(50);
    if (D2().mode !== 'review' || D2().phase !== 'done') assert.strictEqual(D2().phase, 'play', name + ': never became playable');
    for (let i = 0; i < 3; i++) {
      els2.nextBtn.fire('click'); valid('after Next #' + (i + 1));
      for (let k = 0; k < 40 && D2().phase !== 'play'; k++) await sleep(50);
    }
    els2.prevBtn.fire('click'); valid('after Back');
    els2.prevBtn.fire('click'); valid('after Back x2');
    const S2 = D2().S;
    assert.ok(S2.trail.every((id) => poolIds.has(id)), name + ': trail holds only pool ids');
    // switching to Review afterwards still copes with a queue of only missing ids
    els2.pzModes.fire('click', { dataset: { mode: 'review' }, closest() { return this; } });
    for (let k = 0; k < 10; k++) await sleep(30);
    const d = D2(); assert.ok(!d.P || !GONE.includes(d.P.id), name + ': review never serves a missing id');
  }
  ok('saves naming dropped puzzle ids (trail, current, review queue, seen/solved/missed/fin, lkeys, dkeys, daily, tier stats, revRecent, pawnup.prog): ' + cases.length + ' cases load, show a valid puzzle, Next/Back/Review work');
}
(async () => {
  await missingIdsCheck();
  // migration
  let S = D().S;
  assert.strictEqual(S.rating, 612); assert.ok(S.solved.includes('zzOLD1') && S.missed.includes('zzOLD2'));
  assert.strictEqual(D().mode, 'practice'); assert.strictEqual(JSON.stringify(S.pthemes), '["fork"]');
  assert.ok(S.review[inSet[2].id] && !S.review.zzOLD2);
  assert.ok(PU.progress.state().xp >= 20); assert.strictEqual(PU.progress.state().hist[0][1], 612);
  assert.ok(!S.trail.includes('zzOLD3'));
  // a save from before the Difficulty control gets the default: Normal (the old Rated behaviour), its tier preset to the rating's
  const same = (a, b, m) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), m);   // objects from the vm realm
  same(S.diff, { kind: 'offset', off: 0, tier: 'starter', rated: false, miss: 0, stats: {} });
  same(PU.puzzles.difficulty(), { kind: 'offset', off: 0, tier: 'starter', rated: false });
  ok('v2 save migrated: rating kept, fork filter -> Practice, misses -> Review, XP imported, unknown ids ignored, difficulty defaults to Normal');
  // the Puzzles tab opens on the path map (nothing loaded behind it); the saved mode is one tap away
  assert.strictEqual(D().screen, 'home'); assert.strictEqual(D().P, null);
  assert.strictEqual(JSON.stringify(S.path), JSON.stringify(require('../path.js').fresh(612)), 'old save gets the default path');
  pick('homeModes', { mode: 'practice' });
  assert.strictEqual(D().screen, 'board');
  ok('opens on the path map; Practice is one tap away');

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
  // a theme with no puzzles in this set is dropped and other themes are used (since the harder tiers arrived every
  // Lichess mate pattern has puzzles, so use a pattern name the set doesn't have)
  const none = Object.keys(pz.PATTERNS).find((t) => !ALL.some((p) => p.themes.includes(t))) || 'noSuchMate';
  PU.puzzles.practice([none]);
  await waitPlay();
  assert.ok(!D().S.pthemes.includes(none));
  ok('thin practice themes cycle; empty themes are dropped (' + tiny + ')');

  // difficulty: a tier (unrated by default), its miss drift, offsets (rated), and Back never rates a ladder puzzle
  pick('pzModes', { mode: 'rated' });
  await waitPlay();
  assert.strictEqual(els.diffCard.hidden, false, 'Difficulty shows in Rated');
  click('diffToggle');
  assert.strictEqual(els.diffBody.hidden, false); assert.strictEqual(els.diffToggle.attrs['aria-expanded'], 'true');
  const gm = TIERS.find((t) => t.id === 'grandmaster');
  const missL = D().S.missRun, rL = D().S.rating, histL = PU.progress.state().hist.length, playedL = D().S.played, xpL = PU.progress.state().xp;
  pick('diffBody', { tier: 'grandmaster' });
  await waitPlay();
  assert.ok(D().P.rating >= gm.min && D().P.rating <= gm.max, 'ladder puzzle in its tier: ' + D().P.rating);
  assert.strictEqual(D().cur.unr, true); assert.ok(/^Unrated/.test(els.pzNum.textContent), els.pzNum.textContent);
  assert.strictEqual(els.pzTier.textContent, 'Grandmaster'); assert.ok(/Grandmaster \(2400–2699\)/.test(els.diffInfo.innerHTML));
  assert.strictEqual(els.diffRatedWrap.hidden, false);
  await solve();
  assert.strictEqual(D().S.rating, rL, 'an unrated ladder solve leaves the rating alone');
  assert.strictEqual(D().S.played, playedL); assert.strictEqual(PU.progress.state().hist.length, histL, 'no rating-history point');
  assert.ok(PU.progress.state().xp > xpL, 'XP still counts');
  assert.strictEqual(JSON.stringify(D().S.diff.stats.grandmaster), '[1,1]');
  for (let k = 1; k <= 3; k++) {
    click('nextBtn'); await wrongMove();
    assert.strictEqual(D().S.rating, rL, 'an unrated ladder miss leaves the rating alone');
    await sleep(900); click('solBtn');
    assert.strictEqual(D().S.diff.miss, k);
    assert.ok(D().P.rating >= gm.min && D().P.rating <= gm.max);
    await sleep(100);
  }
  click('nextBtn'); await waitPlay();
  const low = D().P;
  assert.ok(low.rating >= gm.min && low.rating <= gm.min + 100, 'three misses drift to the bottom of the tier: ' + low.rating);
  assert.strictEqual(D().S.missRun, missL, 'the rated miss run is untouched by the ladder');
  // switch to Harder: rated, centred on rating + 300; Back onto the unplayed ladder puzzle keeps it unrated
  D().S.missRun = 0;   // earlier steps left 3 rated misses in a row, which would serve one easier puzzle first
  pick('diffBody', { off: '300' });
  await waitPlay();
  assert.strictEqual(D().cur.unr, false); assert.ok(/^Rated/.test(els.pzNum.textContent));
  const tH = Math.max(400, rL + 300);
  assert.ok(D().P.rating >= tH - 150 && D().P.rating <= tH + 100, 'Harder puzzle near ' + tH + ': ' + D().P.rating);
  click('prevBtn'); await waitPlay();
  assert.strictEqual(D().P.id, low.id); assert.strictEqual(D().cur.unr, true, 'Back onto a ladder puzzle stays unrated'); assert.strictEqual(D().cur.replay, false);
  await solve();
  assert.strictEqual(D().S.rating, rL);
  // the rated switch: ladder puzzles then count like any rated puzzle
  pick('diffBody', { tier: 'club' });
  els.diffRated.fire('change', { checked: true });
  click('nextBtn'); await waitPlay();
  assert.strictEqual(D().cur.unr, false); assert.ok(D().P.rating >= 1200 && D().P.rating <= 1499);
  await solve();
  assert.ok(D().S.rating > rL, 'a rated ladder solve moves the rating');
  pick('diffBody', { off: '0' });
  await waitPlay();
  assert.strictEqual(JSON.stringify(PU.puzzles.difficulty()), JSON.stringify({ kind: 'offset', off: 0, tier: 'club', rated: true }));
  assert.ok(/^Normal/.test(els.diffNow.textContent), els.diffNow.textContent);
  ok('difficulty: Grandmaster tier unrated (rating, history untouched; per-tier stats), 3 misses drift low, Harder is rated near R+300, Back keeps ladder puzzles unrated, rated switch');

  // persistence
  PU.progress.flush();
  const saved = JSON.parse(store['pawnup.v2']), prog = JSON.parse(store['pawnup.prog']);
  assert.ok(saved.solved.includes('zzOLD1') && saved.v3 === 1 && saved.rating === D().S.rating);
  assert.ok(saved.diff && saved.diff.kind === 'offset' && saved.diff.stats.grandmaster[1] >= 4, 'difficulty saved in pawnup.v2');
  assert.ok(prog.xp > 0 && prog.hist.length >= 3 && prog.themes);
  const st = PU.progress.state();
  console.log('progress:', JSON.stringify({ level: st.level, xp: st.xp, today: st.today, streak: st.streak, themes: Object.keys(st.themes).length, hist: st.hist.length }));
  ok('state saved to pawnup.v2 and pawnup.prog');
  console.log(steps + ' smoke steps passed');
  parseChecks();
  browserPhase();
  process.exit(process.exitCode || 0);
})().catch((e) => { console.error('SMOKE FAIL:', e.stack || e); process.exit(1); });

// ---------- keyboard input: what the "Type a move" field understands (core.js, run on its own in a stub window) ----------
function parseChecks() {
  const w = { localStorage, addEventListener() {}, matchMedia: () => ({ matches: false }), Chess };
  w.window = w;
  vm.runInContext(R('core.js'), vm.createContext(w), { filename: 'core.js' });
  const parse = w.PU.parseMove;
  const ask = (fen, text) => parse(new Chess(fen), text);
  const mv = (fen, text) => { const r = ask(fen, text); assert.ok(r.move, text + ' -> ' + JSON.stringify(r)); return r.move.from + r.move.to + (r.move.promotion || '') + (r.pick ? '?' : ''); };
  const err = (fen, text) => { const r = ask(fen, text); assert.ok(r.err, text + ' should be refused: ' + JSON.stringify(r)); return r.err; };
  const START = new Chess().fen();
  for (const [t, u] of [['e4', 'e2e4'], ['E4', 'e2e4'], ['nf3', 'g1f3'], ['Nf3', 'g1f3'], ['NF3', 'g1f3'], ['b4', 'b2b4'], ['Pe4', 'e2e4'], ['e2e4', 'e2e4'], ['e2-e4', 'e2e4'], ['G1F3', 'g1f3'], ['e4!', 'e2e4']]) assert.strictEqual(mv(START, t), u, t);
  // "b4" is a pawn move, never the bishop; "bc4" is the bishop only when no b-pawn can take there
  const BISHOP = '4k3/8/8/8/8/8/1P6/1B2K3 w - - 0 1';
  assert.strictEqual(mv(BISHOP, 'b4'), 'b2b4'); assert.strictEqual(mv(BISHOP, 'Bc2'), 'b1c2'); assert.strictEqual(mv(BISHOP, 'bc2'), 'b1c2');
  assert.strictEqual(mv('4k3/8/8/8/8/2p5/1P6/1B2K3 w - - 0 1', 'bc3'), 'b2c3');
  // castling in every spelling
  const CASTLE = 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1';
  for (const t of ['O-O', '0-0', 'o-o', 'OO', 'O-O+']) assert.strictEqual(mv(CASTLE, t), 'e1g1', t);
  for (const t of ['O-O-O', '0-0-0', 'o-o-o', 'ooo']) assert.strictEqual(mv(CASTLE, t), 'e1c1', t);
  assert.ok(/can’t castle/.test(err(START, 'O-O')));
  // promotion: with the piece, without it (the board opens its picker)
  const PROMO = '1k6/4P3/8/8/8/8/8/4K3 w - - 0 1';
  assert.strictEqual(mv(PROMO, 'e7e8q'), 'e7e8q'); assert.strictEqual(mv(PROMO, 'e8=N'), 'e7e8n'); assert.strictEqual(mv(PROMO, 'e8r'), 'e7e8r');
  assert.strictEqual(mv(PROMO, 'e8'), 'e7e8?'); assert.strictEqual(mv(PROMO, 'e7e8'), 'e7e8?');
  // refused: illegal, unreadable, ambiguous
  assert.ok(/isn’t a legal move/.test(err(START, 'Nf6'))); assert.ok(/isn’t a legal move/.test(err(START, 'e2e5')));
  assert.ok(/couldn’t read/.test(err(START, 'xyz'))); assert.ok(/couldn’t read/.test(err(START, 'B4')));
  assert.strictEqual(ask(START, '   ').empty, true);
  const KN = '4k3/8/8/8/8/3N1N2/8/4K3 w - - 0 1';
  assert.strictEqual(err(KN, 'Ne5'), 'Ne5 could be either knight. Try Nde5 or Nfe5.');
  assert.strictEqual(mv(KN, 'nde5'), 'd3e5'); assert.strictEqual(mv(KN, 'Nfxe5'), 'f3e5');
  assert.ok(/could be/.test(err('4k3/8/8/3p4/2P1P3/8/8/4K3 w - - 0 1', 'd5')));
  assert.strictEqual(mv('4k3/8/8/3p4/2P1P3/8/8/4K3 w - - 0 1', 'exd5'), 'e4d5');
  console.log('ok typed-move parser: SAN (case-forgiving), UCI, castling, promotion, illegal, unreadable, ambiguous');
}

// ---------- keyboard input in the real page: a headless Chrome run of the Puzzles tab ----------
function browserPhase() {
  const os = require('os'), { execFileSync } = require('child_process');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'puzzle-kb-'));
  const page = path.join(tmp, 'page.html');
  execFileSync(process.execPath, [path.join(SRC, 'build.js'), page]);
  let html = fs.readFileSync(page, 'utf8');
  html = html.replace(/<script src="https:\/\/cdnjs[^"]*chess\.min\.js"><\/script>/, () => '<script>var module = undefined;</script><script>' + R('vendor/chess.min.js').replace('</script>', '<\\/script>') + '</script>');
  const test = `
<script>
(async function () {
  const out = { errors: [], kb: {} };
  window.addEventListener('error', (e) => out.errors.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => out.errors.push('rejection: ' + String(e.reason && e.reason.stack || e.reason)));
  const KB = window.KB, sleep = KB.sleep, $ = (id) => document.getElementById(id);
  const until = async (f, ms) => { const t = performance.now(); while (!f() && performance.now() - t < (ms || 8000)) await sleep(50); return f(); };
  const chk = (name, ok, detail) => { out.kb[name] = !!ok; if (!ok) out.errors.push('keyboard: ' + name + (detail === undefined ? '' : ' (' + JSON.stringify(detail) + ')')); };
  try {
    const PU = window.PU, D = () => PU.puzzles._debug();
    PU.showView('puzzles');
    // the tab opens on the puzzle path's map: go to Rated first
    if (D().screen === 'home') document.querySelector('#homeModes [data-mode="rated"]').click();
    const bd = $('board');
    const waitPlay = () => until(() => D().phase === 'play' && D().P, 10000);
    // what the next solution move looks like in SAN (replay the puzzle from its start)
    const sanOf = (u) => { const g = new Chess(D().P.fen); for (let i = 0; i < D().step; i++) g.move({ from: D().P.moves[i].slice(0, 2), to: D().P.moves[i].slice(2, 4), promotion: D().P.moves[i][4] }); return g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san; };
    await waitPlay();
    const f = KB.field(bd);
    await until(() => !f.disabled, 3000);
    // the puzzle's set-up move by the opponent is read out in SAN
    chk('opponentMoveAnnounced', await until(() => /^Opponent played \\S+\\.$/.test(KB.live(bd)), 3000), KB.live(bd));
    chk('fieldOnMyTurn', !f.disabled && !f.closest('.cb-type').classList.contains('na'));
    chk('fieldHasLabelAndPlaceholder', f.getAttribute('aria-label') === 'Type a move' && /Nf3/.test(f.placeholder) && !!bd.querySelector('.cb-live[aria-live]'));
    // typing never runs a page shortcut: h (hint), the arrows (back / next) and Enter, all dispatched from the field
    const pos0 = D().S.pos;
    ['h', 'H', 'ArrowLeft', 'ArrowRight', 'Enter'].forEach((k) => KB.key(f, k));
    chk('typingRunsNoShortcut', !document.querySelector('#board .sq.hint') && D().S.pos === pos0 && D().phase === 'play');
    // illegal and unreadable text give an inline message and play nothing
    KB.type(bd, 'Qxh9'); chk('unreadableMessage', /couldn’t read/.test(KB.error(bd)), KB.error(bd));
    KB.type(bd, 'a1a8'); chk('illegalMessage', /isn’t a legal move/.test(KB.error(bd)) && D().phase === 'play', KB.error(bd));
    // a legal but wrong move behaves like the mouse: it is marked and slides back
    const right = D().P.moves[D().step];
    const g0 = new Chess(D().P.fen); for (let i = 0; i < D().step; i++) g0.move({ from: D().P.moves[i].slice(0, 2), to: D().P.moves[i].slice(2, 4), promotion: D().P.moves[i][4] });
    const wrong = g0.moves({ verbose: true }).find((m) => m.from + m.to !== right.slice(0, 4) && !(() => { const h = new Chess(g0.fen()); h.move(m); return h.in_checkmate(); })());
    KB.type(bd, wrong.san); chk('wrongMoveMarked', D().phase === 'busy' && !!bd.querySelector('.badge'), D().phase);
    await until(() => D().phase === 'play', 5000); chk('wrongMoveSlidesBack', D().phase === 'play' && !D().S.solved.includes(D().P.id));
    // solve by typing: SAN for the first move, UCI for the rest
    const id = D().P.id; let n = 0;
    while (D().phase === 'play' && D().P.id === id && n < 12) {
      const u = D().P.moves[D().step];
      KB.type(bd, n === 0 ? sanOf(u) : u); n++;
      await until(() => D().phase !== 'busy' || D().P.id !== id, 5000);
    }
    chk('solvedByTyping', D().phase === 'done', [D().phase, n]);
    await sleep(300);
    chk('fieldOffWhenDone', f.disabled);
    // the next puzzle, solved with the arrow keys; the cursor follows the screen even when the board is flipped
    $('nextBtn').click(); await waitPlay();
    const id2 = D().P.id; n = 0;
    while (D().phase === 'play' && D().P.id === id2 && n < 12) {
      const u = D().P.moves[D().step], from = u.slice(0, 2), to = u.slice(2, 4);
      if (n === 0) {
        KB.goto(bd, from);
        const a = KB.pos(bd, KB.cursor(bd)); KB.key(bd, a[0] < 7 ? 'ArrowRight' : 'ArrowLeft'); const b = KB.pos(bd, KB.cursor(bd));
        chk('arrowMovesCursorOnScreen', b[0] === a[0] + (a[0] < 7 ? 1 : -1) && b[1] === a[1], [a, b]);
        await sleep(80);
        chk('cursorAnnounced', /^[a-h][1-8],/.test(KB.live(bd)), KB.live(bd));
      }
      const r = KB.drag(bd, from, to);
      if (typeof r === 'string') { chk('dragWorked', false, r); break; }
      if (n === 0) chk('dotsShownOnPickUp', r.dots.includes(to), r.dots);
      if (u[4]) { await sleep(30); chk('promotionPicker', !!bd.querySelector('.promo')); KB.key(bd, u[4]); }
      n++;
      await until(() => D().phase !== 'busy' || D().P.id !== id2, 5000);
    }
    chk('solvedByArrowKeys', D().phase === 'done', [D().phase, n]);
    // the board focused by the mouse keeps the page's arrow shortcuts: Left goes back
    $('nextBtn').click(); await waitPlay();
    bd.blur();   // a board the mouse focuses (not one already focused from the keyboard)
    bd.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: -5, clientY: -5 }));
    bd.focus();
    const p1 = D().S.pos; KB.key(bd, 'ArrowLeft'); await sleep(100);
    chk('mouseFocusKeepsShortcuts', D().S.pos === p1 - 1 && KB.cursor(bd) === null, [p1, D().S.pos]);
    // h on the page (not in the field) still asks for a hint
    await waitPlay(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }));
    chk('hKeyStillHints', !!document.querySelector('#board .sq.hint'));
  } catch (e) { out.errors.push('fatal: ' + (e.stack || e)); }
  const pre = document.createElement('pre'); pre.id = 'smoke'; pre.textContent = JSON.stringify(out); document.body.appendChild(pre);
})();
</script>`;
  html = html.replace(/<\/body>|$/, (m) => '<script>' + require('./kb-helpers.js').replace(/<\/script>/g, '<\\/script>') + '</script>' + test + m);
  fs.writeFileSync(page, html);
  const browser = process.argv[2] || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
  const dom = execFileSync(browser, ['--headless=new', '--disable-gpu', '--virtual-time-budget=60000', '--no-first-run', '--window-size=1280,900', '--user-data-dir=' + path.join(tmp, 'profile'), '--dump-dom', 'file:///' + page.replace(/\\/g, '/')], { maxBuffer: 64 * 1024 * 1024, timeout: 180000 }).toString();
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
  const m = /<pre id="smoke">([\s\S]*?)<\/pre>/.exec(dom);
  if (!m) { console.log('KEYBOARD: no output from the browser run (page did not finish)'); process.exitCode = 1; return; }
  const r = JSON.parse(m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
  console.log('keyboard in Chrome:', JSON.stringify(r.kb));
  if (r.errors.length) { console.log('KEYBOARD FAILED:\n  ' + r.errors.join('\n  ')); process.exitCode = 1; } else console.log('KEYBOARD OK (' + Object.keys(r.kb).length + ' checks)');
}
