// Real-time browser test of the Maia bots (the play-smoke runs in headless virtual time, which runs ahead of Workers, so it
// can't time them).  Builds the page, opens it in headless Chrome/Edge driven over the DevTools protocol, and checks:
//   - the worker answers for each shipped network (time per move, first-load time) and plays the opening move it should
//   - a game against a Maia bot (Priya) uses Maia for its moves, legally, with no console warning
//   - "Human-like moves" off -> the same bot uses Stockfish and Maia is not called
//   - the setup picker: a "Human-like (Maia)" tag on exactly the bots rated 1100-1900, and the Customise toggle hides it
//   - Maia unavailable (weights removed): the bot still plays (Stockfish), with exactly one console warning
// usage: node src/tools/maia-browser.js [browserPath]     (SHOT=file.png saves a screenshot of the setup panel)
// One browser at a time.  Writes only to the OS temp folder.
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync, spawn } = require('child_process');
const root = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'maia-browser-'));
const browser = process.argv[2] || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));

function build(name, patch) {
  const page = path.join(tmp, name + '.html');
  execFileSync(process.execPath, [path.join(root, 'build.js'), page]);
  let html = fs.readFileSync(page, 'utf8');
  html = html.replace(/<script src="https:\/\/cdnjs[^"]*chess\.min\.js"><\/script>/, () => '<script>var module = undefined;</script><script>' + fs.readFileSync(path.join(root, 'vendor', 'chess.min.js'), 'utf8').replace('</script>', '<\\/script>') + '</script>');
  if (patch) html = patch(html);
  fs.writeFileSync(page, html);
  return page;
}

// the page-side test (runs inside Runtime.evaluate, awaited)
const TEST = `(async () => {
  const out = { errors: [] };
  window.addEventListener('error', (e) => out.errors.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => out.errors.push('rejection: ' + String(e.reason && e.reason.stack || e.reason)));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms) => { const t0 = performance.now(); while (!f()) { if (performance.now() - t0 > (ms || 20000)) return false; await sleep(40); } return true; };
  const warns = []; const ow = console.warn; console.warn = (...a) => { warns.push(a.join(' ')); ow.apply(console, a); };
  const $ = (id) => document.getElementById(id);
  const PU = window.PU, M = PU.Maia, T = PU.play._t;
  T.cfg.voiceOn = false; T.cfg.feedback = false; T.cfg.evalbar = false; T.cfg.wheels = 'off';
  let calls = 0; const op = M.policy; M.policy = function () { calls++; return op.apply(M, arguments); };
  out.hasMaia = !!M;
  // 1. the networks, straight from the worker
  const startFen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const legal = ['a2a3','a2a4','b2b3','b2b4','c2c3','c2c4','d2d3','d2d4','e2e3','e2e4','f2f3','f2f4','g2g3','g2g4','h2h3','h2h4','b1a3','b1c3','g1f3','g1h3'];
  out.models = {};
  for (const r of [1100, 1500, 1900]) {
    const t0 = performance.now();
    const first = await op.call(M, [startFen], legal, r);
    const tFirst = performance.now() - t0, times = [];
    if (!first) { out.models[r] = { failed: true }; continue; }
    for (let i = 0; i < 15; i++) { const t = performance.now(); await op.call(M, [startFen], legal, r); times.push(performance.now() - t); }
    times.sort((a, b) => a - b);
    out.models[r] = { top: legal[Array.from(first).indexOf(Math.max(...first))], firstCallMs: Math.round(tFirst), medianMs: +times[7].toFixed(1), p90Ms: +times[13].toFixed(1), maxMs: +times[14].toFixed(1) };
  }
  out.warnsAfterModels = warns.length;
  // 2. the picker
  PU.showView('play');
  document.querySelector('[data-bot="priya"]').click();
  out.picker = { dots: document.querySelectorAll('.maia-dot').length, dotBots: [...document.querySelectorAll('.bot-tile')].filter((t) => t.querySelector('.maia-dot')).map((t) => t.dataset.bot).join(','), tag: (document.querySelector('#botHero .maia-tag') || {}).textContent || null, toggle: $('optMaia').checked };
  const shot = { tagBox: document.querySelector('#botHero .maia-tag') && document.querySelector('#botHero .maia-tag').getBoundingClientRect().toJSON() };
  out.picker.shot = shot;
  $('optMaia').click();
  out.picker.afterOff = { dots: document.querySelectorAll('.maia-dot').length, tag: !!document.querySelector('#botHero .maia-tag'), cfg: T.cfg.maia };
  $('optMaia').click();
  out.picker.afterOn = { dots: document.querySelectorAll('.maia-dot').length, tag: !!document.querySelector('#botHero .maia-tag'), cfg: T.cfg.maia };
  document.querySelector('[data-bot="mo"]').click();
  out.picker.moNoTag = !document.querySelector('#botHero .maia-tag');
  // 3. a game against Priya (1200) with Maia on
  const play = async (botId, tag) => {
    T.abandonGame && T.abandonGame();
    document.querySelector('[data-bot="' + botId + '"]').click();
    T.startGame(null, { bot: botId, you: 'w' });
    const c0 = calls, w0 = warns.length, res = { moves: [], illegal: 0 };
    const t0 = performance.now();
    const seq = [['e2','e4'], ['g1','f3'], ['f1','c4'], ['d2','d3']];
    for (const [a, b] of seq) {
      const n = T.G.moves.length;
      await T.userMove(a, b);
      const ok = await until(() => T.G.moves.length >= n + 2 && !T.G.thinking, 30000);
      if (!ok) { res.stalled = true; break; }
      res.moves.push(T.G.moves[T.G.moves.length - 1]);
    }
    res.totalMs = Math.round(performance.now() - t0);
    res.maiaCalls = calls - c0; res.newWarns = warns.length - w0; res.sans = T.G.sans.join(' ');
    try { const g = new Chess(); for (const u of T.G.moves) { if (!g.move({ from: u.slice(0,2), to: u.slice(2,4), promotion: u[4] })) res.illegal++; } } catch (e) { res.illegal = -1; }
    return res;
  };
  out.game = await play('priya');
  T.abandonGame && T.abandonGame();
  // 4. the same bot with Human-like moves off
  T.cfg.maia = false;
  out.gameOff = await play('priya');
  T.cfg.maia = true;
  out.warnsTotal = warns.slice();
  out.done = true;
  return JSON.stringify(out);
})()`;

// the failing variant: no weights at all
const TEST_FAIL = `(async () => {
  const out = { errors: [] };
  window.addEventListener('error', (e) => out.errors.push(String(e.message)));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, ms) => { const t0 = performance.now(); while (!f()) { if (performance.now() - t0 > (ms || 20000)) return false; await sleep(40); } return true; };
  const warns = []; const ow = console.warn; console.warn = (...a) => { warns.push(a.join(' ')); ow.apply(console, a); };
  const T = window.PU.play._t; T.cfg.voiceOn = false; T.cfg.wheels = 'off';
  window.PU.showView('play');
  document.querySelector('[data-bot="dmitri"]').click();
  T.startGame(null, { bot: 'dmitri', you: 'w' });
  const seq = [['e2','e4'], ['g1','f3'], ['f1','c4']], moves = [];
  for (const [a, b] of seq) { const n = T.G.moves.length; await T.userMove(a, b); const ok = await until(() => T.G.moves.length >= n + 2 && !T.G.thinking, 30000); if (!ok) { out.stalled = true; break; } moves.push(T.G.moves[T.G.moves.length - 1]); }
  out.moves = moves; out.warns = warns; out.state = window.PU.Maia.state; out.done = true;
  return JSON.stringify(out);
})()`;

async function cdp(page, expr, shotFile) {
  const port = 9333 + Math.floor(Math.random() * 200);
  const chrome = spawn(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--window-size=1100,900', '--remote-debugging-port=' + port, '--remote-allow-origins=*', '--user-data-dir=' + path.join(tmp, 'profile' + port), 'file:///' + page.replace(/\\/g, '/')], { stdio: 'ignore' });
  try {
    let tab = null;
    for (let i = 0; i < 100 && !tab; i++) {
      await new Promise((r) => setTimeout(r, 200));
      try { const list = await (await fetch('http://127.0.0.1:' + port + '/json')).json(); tab = list.find((t) => t.type === 'page' && t.url.startsWith('file:')); } catch (e) {}
    }
    if (!tab) throw new Error('browser did not start');
    const ws = new WebSocket(tab.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0; const pending = new Map();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
    const send = (method, params) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
    await new Promise((r) => setTimeout(r, 2500));   // let the page finish loading
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout: 240000 });
    if (r.result && r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
    if (shotFile) {
      await send('Runtime.evaluate', { expression: "window.PU.showView('play'); document.querySelector('[data-bot=\"kwame\"]').click(); window.scrollTo(0, 0); 1" });
      await new Promise((r2) => setTimeout(r2, 500));
      const s = await send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(shotFile, Buffer.from(s.result.data, 'base64'));
    }
    ws.close();
    return JSON.parse(r.result.result.value);
  } finally { chrome.kill(); await new Promise((r) => setTimeout(r, 1000)); }
}

(async () => {
  let bad = 0;
  const check = (ok, what) => { if (!ok) { bad++; console.log('FAIL: ' + what); } else console.log('ok:   ' + what); };
  console.log('--- Maia on');
  const r = await cdp(build('page'), TEST);
  if (process.env.SHOT) await cdp(build('shot'), '"{}"', process.env.SHOT);
  console.log(JSON.stringify(r, null, 1));
  check(r.done && !r.errors.length, 'no page errors');
  for (const m of ['1100', '1500', '1900']) check(r.models[m] && r.models[m].top === 'e2e4' && r.models[m].medianMs < 80, 'maia-' + m + ' answers e2e4 in ' + (r.models[m] && r.models[m].medianMs) + ' ms (median, round trip from the page)');
  check(r.warnsAfterModels === 0, 'no console warning while the networks load and run');
  check(r.picker.dotBots === 'priya,dmitri,lena,kwame' && r.picker.tag === 'Human-like (Maia)' && r.picker.afterOff.dots === 0 && !r.picker.afterOff.tag && r.picker.afterOn.dots === 4 && r.picker.moNoTag, 'picker tags the four Maia bots; the toggle hides and restores them; Mo has none');
  check(!r.game.stalled && r.game.illegal === 0 && r.game.maiaCalls >= 3 && r.game.newWarns === 0, 'game vs Priya: ' + r.game.sans + ' (' + r.game.maiaCalls + ' Maia calls, ' + r.game.totalMs + ' ms for 4 exchanges)');
  check(!r.gameOff.stalled && r.gameOff.illegal === 0 && r.gameOff.maiaCalls === 0, 'Human-like moves off: Priya plays without Maia: ' + r.gameOff.sans);
  console.log('--- Maia unavailable');
  const f = await cdp(build('fail', (h) => h.replace(/(<script type="text\/plain" id="maiaW">)[\s\S]*?(<\/script>)/, '$1{}$2')), TEST_FAIL);
  console.log(JSON.stringify(f));
  check(f.done && !f.stalled && f.moves.length === 3 && !f.errors.length, 'bot keeps playing with Stockfish when Maia has no weights: ' + f.moves.join(' '));
  check(f.warns.length === 1, 'exactly one console warning: ' + (f.warns[0] || '').slice(0, 90));
  await new Promise((r) => setTimeout(r, 2500));   // Chrome's helper processes keep the profile folder locked for a moment
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 }); } catch (e) {}
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 8, retryDelay: 400 }); } catch (x) {} process.exit(1); });
