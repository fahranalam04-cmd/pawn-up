// Headless smoke test of Play vs bots (M4): builds the page with a test script, runs it in headless Chrome/Edge and
// reports errors. Covers PU.playFrom, the training-wheels warning (take back / play anyway), a short game against
// Mo with chat and thinking indicator, takeback, resign, the game-over card, the start of Game Review, and the voice
// text helper. Headless virtual time runs ahead of the engine worker, so depth-14 work (live labels, the full review)
// usually does not finish inside the run: those are reported, not checked.
// usage: node src/tools/play-smoke.js [browserPath]   (writes only to the OS temp folder)
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'play-smoke-'));
const page = path.join(tmp, 'page.html');
execFileSync(process.execPath, [path.join(root, 'build.js'), page]);
let html = fs.readFileSync(page, 'utf8');
html = html.replace(/<script src="https:\/\/cdnjs[^"]*chess\.min\.js"><\/script>/, () => '<script>var module = undefined;</script><script>' + fs.readFileSync(path.join(root, 'vendor', 'chess.min.js'), 'utf8').replace('</script>', '<\\/script>') + '</script>');

const test = `
<script>
(async function () {
  const out = { errors: [], steps: {} };
  window.addEventListener('error', (e) => out.errors.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => out.errors.push('rejection: ' + String(e.reason && e.reason.stack || e.reason)));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms) => { const t0 = performance.now(); while (!f()) { if (performance.now() - t0 > (ms || 30000)) return false; await sleep(50); } return true; };
  const $ = (id) => document.getElementById(id);
  const chats = new Set();
  const watch = setInterval(() => { document.querySelectorAll('.bot-chat:not([hidden]) span').forEach((s) => chats.add(s.textContent)); if (document.querySelector('.thinking')) out.sawThinking = true; }, 20);
  try {
    const PU = window.PU, T = PU.play._t;
    T.cfg.voiceOn = false;
    // 1. playFrom: a drill against the bot nearest 800, from a set position
    PU.playFrom({ fen: 'r1b2rk1/pp3ppp/2n5/8/8/2N5/PPP2PPP/R2QK2R w KQ - 0 1', botRating: 800, you: 'w', title: 'Convert a won position', goal: 'Win with the extra queen' });
    out.steps.playFrom = { view: document.body.dataset.view, mode: T.mode, bot: T.G.bot, drill: !$('pDrill').hidden, title: $('pDrillTitle').textContent, coach: $('pCoachTitle').textContent, caps: $('pTop').textContent + ' / ' + $('pBottom').textContent };
    // 2. training wheels: Bf1-a6 hangs the bishop
    T.cfg.wheels = 'full';
    PU.playFrom({ fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', botId: 'mo', you: 'w', title: 'Wheels test' });
    await sleep(300);
    await T.userMove('f1', 'a6');
    const w1 = { warn: !!T.G.warn, shown: !$('pWarn').hidden, text: $('pWarnText').textContent };
    $('pWarnBack').click();
    w1.afterBack = { moves: T.G.moves.length, warn: !!T.G.warn, hidden: $('pWarn').hidden };
    await T.userMove('f1', 'a6');
    w1.again = !!T.G.warn;
    $('pWarnGo').click();
    w1.afterGo = { moves: T.G.moves.join(' '), hidden: $('pWarn').hidden };
    await T.userMove('g1', 'f3');
    out.steps.wheels = w1;
    // 3. a short game against Mo
    T.cfg.wheels = 'off';
    T.startGame(null, { bot: 'mo', you: 'w' });
    const plies = [];
    for (let k = 0; k < 7; k++) {
      if (!(await until(() => T.G.over || (T.G.g.turn() === T.G.you && !T.G.thinking), 60000))) { plies.push('timeout'); break; }
      if (T.G.over) break;
      const ms = T.G.g.moves({ verbose: true });
      const m = ms.find((x) => x.captured) || ms[(k * 7) % ms.length];
      const t0 = performance.now();
      await T.userMove(m.from, m.to, m.promotion);
      await until(() => T.G.over || T.G.g.turn() === T.G.you, 60000);
      plies.push(m.san + ' ' + (T.G.sans[T.G.sans.length - 1] || '') + ' (' + Math.round(performance.now() - t0) + 'ms)');
    }
    out.steps.game = { plies, moves: T.G.moves.length, live: Object.keys(T.G.live).length, chips: $('pAssist').children.length };
    // 4. takeback
    const before = T.G.moves.length;
    T.takeback();
    out.steps.takeback = { before, after: T.G.moves.length };
    await until(() => T.G.g.turn() === T.G.you && !T.G.thinking, 30000);
    // 5. resign -> game-over card -> review
    $('resignBtn').click(); $('resignYes').click();
    await sleep(500);
    out.steps.over = { shown: !$('overCard').hidden, title: $('overTitle').textContent, reason: $('overReason').textContent, acc: $('overAcc').textContent, next: $('newBotBtn').textContent, suggest: $('overSuggest').hidden ? '' : $('overSuggest').textContent };
    await until(() => !/Working/.test($('overAcc').textContent), 30000);
    out.steps.over.acc2 = $('overAcc').textContent;
    $('reviewBtn').click();
    const ok = await until(() => T.R && T.R.cls, 150000);
    out.steps.review = { done: ok, summary: ok ? $('rvSummary').textContent.slice(0, 120) : $('rvProgressText').textContent, pm: T.R && T.R.pm ? T.R.pm.filter(Boolean).map((p) => p.d).join(',') : null };
    out.steps.engine = { kind: PU.Engine.kind, direct: JSON.stringify(await PU.Engine.analyse('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', { depth: 8, multipv: 1, tag: 'x' })).slice(0, 150) };
    // 6. adaptive offer: two wins in a row against Mo
    localStorage.setItem('pawnup.play.runs', JSON.stringify({ mo: { w: 1, l: 0 } }));
    out.steps.voice = { text: T.speechText('Best was <b>Nxe5</b>, then O-O and exd5+. Qxf7# e8=Q'), state: T.Voice.state };
    const ts = []; for (let i = 0; i < 400; i++) ts.push(T.Brain.thinkMs(400, { legal: 30 }));
    ts.sort((a, b) => a - b);
    out.steps.think = { p10: ts[40], median: ts[200], p90: ts[360], max: ts[399], forced: T.Brain.thinkMs(400, { legal: 1 }) };
  } catch (e) { out.errors.push('fatal: ' + (e.stack || e)); }
  clearInterval(watch);
  out.chats = [...chats];
  const pre = document.createElement('pre'); pre.id = 'smoke'; pre.textContent = JSON.stringify(out); document.body.appendChild(pre);
})();
</script>`;
html = html.replace(/<\/body>|$/, (m) => test + m);
fs.writeFileSync(page, html);

const browser = process.argv[2] || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const dom = execFileSync(browser, ['--headless=new', '--disable-gpu', '--virtual-time-budget=600000', '--no-first-run', '--user-data-dir=' + path.join(tmp, 'profile'), '--dump-dom', 'file:///' + page.replace(/\\/g, '/')], { maxBuffer: 64 * 1024 * 1024, timeout: 400000 }).toString();
const m = /<pre id="smoke">([\s\S]*?)<\/pre>/.exec(dom);
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
if (!m) { console.log('no smoke output (page did not finish)'); process.exit(1); }
const r = JSON.parse(m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
console.log(JSON.stringify(r, null, 1));
process.exit(r.errors.length ? 1 : 0);
