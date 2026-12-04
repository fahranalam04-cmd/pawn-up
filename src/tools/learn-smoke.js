// Headless smoke test of the Learn view: builds the page with a test script, runs it in headless Chrome/Edge,
// opens every lesson, starts every step, plays the known answers of the fixed steps, and reports errors.
// usage: node src/tools/learn-smoke.js [browserPath]   (writes only to the OS temp folder)
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'learn-smoke-'));
const page = path.join(tmp, 'page.html');
execFileSync(process.execPath, [path.join(root, 'build.js'), page]);
let html = fs.readFileSync(page, 'utf8');
// offline: use the vendored chess.js instead of the CDN copy
html = html.replace(/<script src="https:\/\/cdnjs[^"]*chess\.min\.js"><\/script>/, () => '<script>var module = undefined;</script><script>' + fs.readFileSync(path.join(root, 'vendor', 'chess.min.js'), 'utf8').replace('</script>', '<\\/script>') + '</script>');

const test = `
<script>
(async function () {
  const out = { errors: [], lessons: [] };
  window.addEventListener('error', (e) => out.errors.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => out.errors.push('rejection: ' + String(e.reason && e.reason.stack || e.reason)));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const PU = window.PU, T = PU.learn._t;
    PU.showView('learn');
    const tiles = document.querySelectorAll('#lrnSections .lrn-tile').length;
    out.home = { tiles, sections: document.querySelectorAll('#lrnSections .lrn-sec').length, summary: document.getElementById('lrnSummary').textContent };
    for (const l of PU.learn.lessons) {
      await PU.learn.open(l.id);
      await sleep(50);
      const rec = { id: l.id, steps: T.S.steps.length, types: T.S.steps.map((s) => s.type).join(','), notes: [] };
      for (let i = 0; i < T.S.steps.length; i++) {
        try {
          T.startStep(i);
          await sleep(30);
          const st = T.S.step;
          rec.notes.push(document.getElementById('lrnNoteTitle').textContent);
          // play known answers on the fixed steps
          if (st.type === 'mate-in' && st.n === 1 && st.answer) {
            await sleep(20);
            const u = st.answer[0]; T.TYPES['mate-in'].move(u.slice(0, 2), u.slice(2, 4));
            await sleep(30);
            if (!T.S.stepDone) out.errors.push(l.id + ' step ' + (i + 1) + ': answer did not finish the step');
          }
          if (st.type === 'quiz') { T.TYPES.quiz.answer(st.answer); if (!T.S.stepDone) out.errors.push(l.id + ' quiz not done'); }
          if (st.type === 'find-squares' && !st.followUp) {
            st.answer.forEach((sq) => T.TYPES['find-squares'].square(sq));
            T.TYPES['find-squares'].check();
            if (!T.S.stepDone) out.errors.push(l.id + ' step ' + (i + 1) + ': find-squares answer rejected');
          }
          if (st.type === 'route') {
            const path = []; // BFS path from the page logic is not exposed; walk with hints instead
            await T.hint(); await T.hint();
          }
          if (st.type === 'coords') { T.next(); await sleep(50); T.TYPES.coords.square(T.S.extra.target); if (T.S.extra.score !== 1) out.errors.push('coords click not scored'); }
        } catch (e) { out.errors.push(l.id + ' step ' + (i + 1) + ': ' + (e.stack || e)); }
      }
      T.S.pens = []; T.finish();
      rec.done = document.getElementById('lrnDone').hidden === false && /What to remember/.test(document.getElementById('lrnDone').textContent);
      out.lessons.push(rec);
    }
    out.state = PU.learn.state();
    // play moves through the page's own handlers, as a user would
    const until = async (f, ms) => { const t = performance.now(); while (!f() && performance.now() - t < (ms || 8000)) await sleep(50); return f(); };
    const playSan = (type, san) => { const m = new Chess(T.S.g.fen()).move(san); T.TYPES[type].move(m.from, m.to, m.promotion); };
    // 1) a whole opening line (Legal's trap, you are White)
    await PU.learn.open('trap-legal'); T.startStep(0);
    { const st = T.S.step;
      for (let k = 0; k < st.moves.length && !T.S.stepDone; k++) {
        await until(() => T.S.waiting || T.S.stepDone);
        if (T.S.stepDone) break;
        playSan('line', st.moves[T.S.ply][0]);
        await until(() => !T.S.waiting || T.S.stepDone);
      }
      await until(() => T.S.stepDone);
      out.line = { done: T.S.stepDone, mate: T.S.g.in_checkmate(), plies: T.S.g.history().length }; }
    // 2) the Scholar punishment: ...Nf6?? is shown as Qxf7#, then taken back
    await PU.learn.open('trap-scholar'); T.startStep(0);
    { const st = T.S.step;
      while (T.S.ply < 5) { await until(() => T.S.waiting); playSan('line', st.moves[T.S.ply][0]); await until(() => !T.S.waiting); await until(() => T.S.waiting); }
      playSan('line', 'Nf6');
      const sawMate = await until(() => T.S.g.in_checkmate(), 5000);
      await until(() => T.S.waiting, 8000);
      out.punish = { sawMate, restoredPlies: T.S.g.history().length, waiting: T.S.waiting, note: document.getElementById('lrnNoteTitle').textContent }; }
    // 3) a multi-move bank puzzle solved move by move
    await PU.learn.open('tac-mate2');
    { const i = T.S.steps.findIndex((s) => s.type === 'play-best'); T.startStep(i);
      const st = T.S.step;
      while (!T.S.stepDone) {
        if (!(await until(() => T.S.waiting || T.S.stepDone))) break;
        if (T.S.stepDone) break;
        const u = st.moves[T.S.idx]; T.TYPES['play-best'].move(u.slice(0, 2), u.slice(2, 4), u[4]);
        await until(() => !T.S.waiting || T.S.stepDone);
      }
      out.puzzle = { done: T.S.stepDone, mate: T.S.g.in_checkmate(), plies: T.S.g.history().length, of: st.moves.length }; }
    // PU.puzzles present (stub with string fields): lessons should use it, and fall back for what it lacks
    const fork = ['r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', 'h5f7'];
    // like the real query(): a puzzle matches if it has ANY of the listed themes; moves[0] is the opponent's set-up move
    const STUB = [
      { id: 'stub1', fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1', moves: 'g8f8 d1d8', rating: 500, themes: 'fork backRankMate' },
      { id: 'stub2', fen: '6k1/p4ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1', moves: 'a7a6 d1d8', rating: 500, themes: 'backRankMate mateIn1 short' }
    ];
    PU.puzzles = { query: (o) => STUB.filter((p) => (o.themes || []).some((t) => p.themes.split(' ').includes(t))).slice(0, o.limit || 99), practice: (t) => { out.practiced = t; } };
    await PU.learn.open('tac-fork');
    out.stub = { steps: T.S.steps.length, usedStub: T.S.steps.some((s) => s.puzzleId === 'stub1') };
    T.S.pens = []; T.finish();
    document.querySelector('[data-lact="practice"]').click();
    // back rank: only the puzzle with BOTH backRankMate and mateIn1 may be used
    await PU.learn.open('mate-backrank');
    out.stub.backRank = T.S.steps.some((s) => s.puzzleId === 'stub2') && !T.S.steps.some((s) => s.puzzleId === 'stub1');
    delete PU.puzzles;
    // keyboard: h asks for a hint (Learn tab only), and the board takes arrows + Space on square-picking steps
    document.body.dataset.view = 'learn';
    await PU.learn.open('safe-hanging');
    await new Promise((r) => setTimeout(r, 50));
    const hn = T.S.hintN;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'h', bubbles: true }));
    const bd = document.getElementById('lrnBoard');
    bd.focus();
    const kd = (key) => bd.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    kd('ArrowUp'); const cur = T.S.kcur; kd(' ');
    out.keys = { hint: T.S.hintN === hn + 1, cursor: cur, marked: !!(T.S.marks[cur]) || !T.S.g.get(cur) };
    // hints through to the answer arrow: text hints cost 1 each, the arrow costs 1 more; a hint with nothing to show is free
    await PU.learn.open('mate-backrank');
    T.startStep(0);
    const nt = (T.TYPES['mate-in'].hints ? T.TYPES['mate-in'].hints(T.S.step) : []).length;
    for (let i = 0; i <= nt; i++) await T.hint();
    const pen1 = T.S.stepPen, arrows = T.board.arrows.length;
    T.S.waiting = false; await T.hint(); // not your turn: nothing shown, no cost
    out.hints = { texts: nt, pen: pen1, arrows, free: T.S.stepPen === pen1 };
    // the engine opponent: in "Catch it!" White (the engine) moves first
    await PU.learn.open('end-square');
    T.startStep(3);
    const t0 = performance.now();
    while (!(T.S.waiting && T.S.g.history().length) && performance.now() - t0 < 30000) await new Promise((r) => setTimeout(r, 100));
    out.engine = { kind: PU.Engine.kind, moved: T.S.g.history().join(' '), waiting: T.S.waiting };
  } catch (e) { out.errors.push('fatal: ' + (e.stack || e)); }
  const pre = document.createElement('pre'); pre.id = 'smoke'; pre.textContent = JSON.stringify(out); document.body.appendChild(pre);
})();
</script>`;
html = html.replace(/<\/body>|$/, (m) => test + m);
fs.writeFileSync(page, html);

const browser = process.argv[2] || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const dom = execFileSync(browser, ['--headless=new', '--disable-gpu', '--virtual-time-budget=60000', '--no-first-run', '--user-data-dir=' + path.join(tmp, 'profile'), '--dump-dom', 'file:///' + page.replace(/\\/g, '/')], { maxBuffer: 64 * 1024 * 1024, timeout: 180000 }).toString();
const m = /<pre id="smoke">([\s\S]*?)<\/pre>/.exec(dom);
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
if (!m) { console.log('no smoke output (page did not finish)'); process.exit(1); }
const r = JSON.parse(m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
console.log('home:', JSON.stringify(r.home));
r.lessons.forEach((l) => console.log((l.done ? 'ok  ' : 'BAD ') + l.id.padEnd(16) + ' ' + l.steps + ' steps: ' + l.types));
console.log('errors:', r.errors.length ? '\n  ' + r.errors.join('\n  ') : 'none');
console.log('line (Legal\'s trap):', JSON.stringify(r.line));
console.log('punish (Scholar ...Nf6??):', JSON.stringify(r.punish));
console.log('puzzle (mate in 2):', JSON.stringify(r.puzzle));
console.log('saved state lessons:', Object.keys(r.state.lessons).length, '| engine drill:', JSON.stringify(r.engine), '| puzzles stub:', JSON.stringify(r.stub), 'practice ->', JSON.stringify(r.practiced), '| keys:', JSON.stringify(r.keys), '| hints:', JSON.stringify(r.hints));
const played = r.line && r.line.done && r.line.mate && r.punish && r.punish.sawMate && r.punish.waiting && r.punish.restoredPlies === 5 && r.puzzle && r.puzzle.done && r.engine && r.engine.moved && r.stub && r.stub.usedStub && r.stub.backRank && r.keys && r.keys.hint && r.keys.cursor && r.keys.marked && r.hints && r.hints.pen === r.hints.texts + 1 && r.hints.arrows > 0 && r.hints.free;
console.log(played ? 'PLAYED FLOWS OK' : 'PLAYED FLOWS FAILED');
process.exitCode = r.errors.length || r.lessons.some((l) => !l.done || !l.steps) || !played ? 1 : 0;
