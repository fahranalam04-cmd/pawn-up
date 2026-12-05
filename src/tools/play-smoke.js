// Headless smoke test of Play vs bots (M4): builds the page with a test script, runs it in headless Chrome/Edge and
// reports errors. Covers PU.playFrom, the training-wheels warning (take back / play anyway), a short game against
// Mo with chat and thinking indicator, takeback, resign, the game-over card, the start of Game Review, and the voice
// text helper. Headless virtual time runs ahead of the engine worker, so depth-14 work (live labels, the full review)
// usually does not finish inside the run: those are reported, not checked.
// The last step (14) covers keyboard input: the "Type a move" field (SAN, UCI, castling, illegal and ambiguous text, bot replies,
// promotion) and the arrow-key cursor with the promotion picker; its helpers are in kb-helpers.js.
// usage: node src/tools/play-smoke.js [browserPath]   (writes only to the OS temp folder)
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'play-smoke-'));
const page = path.join(tmp, 'page.html');
execFileSync(process.execPath, [path.join(root, 'build.js'), page]);
let html = fs.readFileSync(page, 'utf8');
html = html.replace(/<script src="https:\/\/cdnjs[^"]*chess\.min\.js"><\/script>/, () => '<script>var module = undefined;</script><script>' + fs.readFileSync(path.join(root, 'vendor', 'chess.min.js'), 'utf8').replace('</script>', '<\\/script>') + '</script>');

// a stand-in for the artifact "tts" capability, installed before the page's scripts run: records every call
// (the real one only exists inside the claude.ai viewer)
const ttsStub = `<script>
window.__tts = { calls: [], stops: 0, fail: null, handler: null,
  speak(text, o) { this.calls.push(text); if (this.fail) return Promise.reject(this.fail); return Promise.resolve({ playedMs: 1 }); },
  stop() { this.stops++; return Promise.resolve(); },
  onState(h) { this.handler = h; return () => {}; } };
window.claude = { use: async (n) => (n === 'tts' ? window.__tts : null) };
</script>`;
html = ttsStub + html;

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
  // the result is written to the page as it goes, so a run that hits the time budget still shows how far it got
  const pre = document.createElement('pre'); pre.id = 'smoke'; document.body.appendChild(pre);
  const flush = () => { pre.textContent = JSON.stringify(out); };
  const flusher = setInterval(flush, 250);
  const watch = setInterval(() => { document.querySelectorAll('.bot-chat:not([hidden]) span').forEach((s) => chats.add(s.textContent)); if (document.querySelector('.thinking')) out.sawThinking = true; }, 20);
  try {
    const PU = window.PU, T = PU.play._t;
    // a brand-new profile starts on Learn
    out.steps.firstView = { view: document.body.dataset.view, keys: Object.keys(localStorage).join(',') };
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
    const S = out.steps;
    // 7. spoken text is capped at a sentence end (or a word end), never mid-word
    const longText = 'Oh no, that is a blunder. ' + 'Your knight on f3 can be taken for free by the pawn on e4 and that loses a piece for nothing at all. '.repeat(3);
    const clipped = T.clipSpeech(longText, 150), clipped2 = T.clipSpeech('wonderful '.repeat(40), 150);
    S.clip = { len: clipped.length, endsAtSentence: /[.!?]$/.test(clipped), text: clipped, wordsOnly: clipped2.length <= 150 && /^(wonderful )*wonderful[.]?$/.test(clipped2) };
    // 8. adaptive offer: a draw ends the run, the count in the text is the real one
    localStorage.setItem('pawnup.play.runs', JSON.stringify({ mo: { w: 1, l: 2 } }));
    const dr = T.adapt('mo', 'draw');
    const aw1 = T.adapt('mo', 'win'), w2 = T.adapt('mo', 'win');
    S.adapt = { afterDraw: dr, afterOneWin: aw1, afterTwoWins: w2 && { dir: w2.dir, bot: w2.bot.id, n: w2.n } };
    // 9. an early queen sortie is recognised; a queen that was under attack, and a capture, are not
    S.queen = {
      sortie: !!T.earlyQueenMove('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'd1h5'),
      attackedQueenMoves: !!T.earlyQueenMove('rnb1kbnr/ppp1pppp/8/3q4/8/2N5/PPPP1PPP/R1BQKBNR b KQkq - 1 3', 'd5a5'),
      capture: !!T.earlyQueenMove('rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', 'e4d5'),
      late: !!T.earlyQueenMove('r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 6', 'h5h4')
    };
    // 10. the bot's pick throwing must not strand the game: it plays a fallback move and the turn goes on
    const realPick = T.Brain.pick;
    T.Brain.pick = async () => { throw new Error('boom'); };
    T.startGame(null, { bot: 'mo', you: 'b' });   // the bot moves first
    const moved = await until(() => T.G.moves.length >= 1 && !T.G.thinking, 60000);
    T.Brain.pick = realPick;
    S.pickThrows = { moved, thinking: T.G.thinking, moves: T.G.moves.length };
    // 11. a drill asked for in the middle of a game asks first; Cancel keeps the game, Start ends it and says so
    await until(() => T.G.g.turn() === T.G.you && !T.G.thinking, 60000);
    T.cfg.wheels = 'off';
    const mm = T.G.g.moves({ verbose: true })[0];
    await T.userMove(mm.from, mm.to, mm.promotion);
    const gid = T.G.id, drillFen = 'r1b2rk1/pp3ppp/2n5/8/8/2N5/PPP2PPP/R2QK2R w KQ - 0 1';
    PU.playFrom({ fen: drillFen, botId: 'mo', you: 'w', title: 'Drill X', goal: 'Win the game' });
    S.confirm = { shown: !$('pSwitch').hidden, text: $('pSwitchTxt').textContent, sameGame: T.G.id === gid };
    $('pSwitchNo').click();
    S.confirm.afterCancel = { hidden: $('pSwitch').hidden, sameGame: T.G.id === gid };
    PU.playFrom({ fen: drillFen, botId: 'mo', you: 'w', title: 'Drill X', goal: 'Win the game' });
    $('pSwitchGo').click();
    S.confirm.afterStart = { newGame: T.G.id !== gid, drill: T.G.drill && T.G.drill.title, note: $('pNote').hidden ? '' : $('pNote').textContent };
    // the drill's goal is kept in the saved game (for a Rematch from its review)
    $('resignBtn').click(); $('resignYes').click();
    const savedGames = JSON.parse(localStorage.getItem('pawnup.games'));
    S.saved = { drill: savedGames[0].drill, goal: savedGames[0].drillGoal };
    // 12. the coach voice (with the stand-in tts): quiet off the Play tab, capped, paused/resume from a click, stops
    const tts = window.__tts;
    T.cfg.voiceOn = true;
    await sleep(100);
    const vo = { state: T.Voice.state };
    PU.showView('learn');
    tts.calls.length = 0;
    T.Voice.speak('Hello there, coach speaking.');
    vo.offTab = tts.calls.length;
    PU.showView('play');
    T.Voice.speak('Short and sweet. '.repeat(30));
    vo.longLen = tts.calls[tts.calls.length - 1].length;
    tts.fail = { code: 'no_gesture' };
    T.Voice.speak('Say this line again.');
    await sleep(50);
    vo.pausedAfterRefusal = T.Voice.paused; vo.btn = $('pCoachVoice').dataset.k; vo.hintShown = !$('pCoachHint').hidden;
    tts.fail = null;
    const n0 = tts.calls.length;
    $('pCoachVoice').click();
    vo.resumeCalls = tts.calls.length - n0; vo.resumedText = tts.calls[tts.calls.length - 1]; vo.pausedAfterTap = T.Voice.paused;
    tts.handler({ state: 'idle', reason: 'viewer_stopped' });
    vo.viewerStopped = T.Voice.paused;
    tts.handler({ state: 'speaking' });
    vo.clearedOnSpeech = !T.Voice.paused;
    tts.handler({ state: 'idle', reason: 'unavailable' });
    vo.unavailable = T.Voice.state;
    await sleep(1700);
    document.dispatchEvent(new Event('pointerdown'));
    vo.recheck = T.Voice.state;
    tts.handler({ state: 'idle', reason: 'not_granted' });
    vo.notGranted = T.Voice.state;
    await sleep(1700);
    document.dispatchEvent(new Event('keydown'));
    vo.recheck2 = T.Voice.state;
    const s0 = tts.stops; T.Voice.stop(); vo.stopReachesTts = tts.stops - s0;
    const s1 = tts.stops; document.dispatchEvent(new CustomEvent('pu:view', { detail: 'learn' })); vo.leavingStops = tts.stops - s1;
    const s2 = tts.stops; T.startGame(null, { bot: 'mo', you: 'w' }); vo.newGameStops = tts.stops - s2;
    S.voice2 = vo;
    // 13. a game that is too short gets no verdict and no accuracy; "1 move"; an early-queen book move is not praised;
    //     the drill's goal is kept in the saved game
    $('resignBtn').click(); $('resignYes').click();
    await sleep(200);
    const saved = JSON.parse(localStorage.getItem('pawnup.games'));
    saved.unshift({ id: 'fake1', date: Date.now(), bot: 'mo', you: 'w', moves: ['e2e4', 'e7e5', 'd1h5', 'b8c6'], winner: 'b', reason: 'resignation' });
    saved.unshift({ id: 'fake2', date: Date.now(), bot: 'mo', you: 'w', moves: ['e2e4'], winner: 'b', reason: 'resignation' });
    localStorage.setItem('pawnup.games', JSON.stringify(saved));
    $('newBotBtn').click();
    S.setup = { play: $('playBtn').textContent, playBottom: Math.round($('playBtn').getBoundingClientRect().bottom), vh: innerHeight,recent: $('recentList').textContent.replace(/\\s+/g, ' ').slice(0, 200), customOpen: $('customDet').open, sum: $('customSum').textContent };
    document.querySelector('[data-review="fake1"]').click();
    const rv = await until(() => T.R && T.R.cls, 150000);
    S.shortReview = { done: rv, say: $('rvCoachSay').textContent, summary: $('rvSummary').textContent.replace(/\\s+/g, ' ').slice(0, 90) };
    if (rv) { for (let i = 0; i < 3; i++) $('rvNext').click(); S.shortReview.qTitle = $('rvCoachTitle').textContent; S.shortReview.qBody = $('rvCoachBody').textContent.slice(0, 160); }
    // 14. keyboard input: the "Type a move" field and the arrow-key cursor, through the same path a mouse move takes
    try {
      const KB = window.KB, pb = $('pBoard'), K = (S.keyboard = {});
      const chk = (name, ok, detail) => { K[name] = ok; if (!ok) out.errors.push('keyboard: ' + name + (detail === undefined ? '' : ' (' + JSON.stringify(detail) + ')')); };
      PU.showView('play'); T.cfg.wheels = 'off'; T.cfg.voiceOn = false;
      const mine = () => until(() => T.G.over || (T.G.g.turn() === T.G.you && !T.G.thinking), 60000);
      const hist = () => T.G.g.history();
      const game = async (fen, you) => { T.startGame(null, { bot: 'mo', you: you || 'w', fen: fen || undefined }); await sleep(100); await mine(); };
      // typed SAN, UCI and castling (with zeros), one illegal input, a bot reply after each
      await game('r3k2r/pppppppp/8/8/8/8/PPPPPPPP/R3K2R w KQkq - 0 1');
      const f = KB.field(pb);
      chk('fieldEnabledOnMyTurn', !f.disabled && !f.closest('.cb-type').classList.contains('na'));
      KB.type(pb, 'Qd5'); chk('illegalMessage', /isn’t a legal move/.test(KB.error(pb)) && hist().length === 0, KB.error(pb));
      KB.type(pb, 'xyz'); chk('unreadableMessage', /couldn’t read/.test(KB.error(pb)), KB.error(pb));
      f.focus(); KB.type(pb, '0-0');
      chk('castlingWithZeros', hist()[0] === 'O-O', hist());
      chk('fieldOffWhileBotMoves', f.disabled);
      chk('errorClearedAfterMove', KB.error(pb) === '' && f.value === '');
      await mine();
      chk('botRepliedToTypedMove', T.G.moves.length >= 2, T.G.moves);
      chk('fieldBackOnMyTurn', !f.disabled && document.activeElement === f);
      await sleep(500);
      chk('opponentMoveAnnounced', /^Opponent played \\S+\\.$/.test(KB.live(pb)), KB.live(pb));
      KB.type(pb, 'a2a3'); chk('typedUci', hist().includes('a3'), hist()); await mine();
      KB.type(pb, 'H3'); chk('typedSanCaseForgiving', hist().includes('h3'), hist()); await mine();
      // ambiguous input, then the disambiguated move
      await game('4k3/8/8/8/8/3N1N2/8/4K3 w - - 0 1');
      KB.type(pb, 'Ne5'); chk('ambiguousMessage', /Ne5 could be either knight\\. Try Nde5 or Nfe5\\./.test(KB.error(pb)) && hist().length === 0, KB.error(pb));
      KB.type(pb, 'nde5'); chk('typedDisambiguated', hist()[0] === 'Nde5', hist()); await mine();
      chk('botRepliedAfterNde5', T.G.moves.length >= 2);
      // arrow keys: pick up, see the legal-move dots, drop
      await game();
      KB.goto(pb, 'e2'); KB.key(pb, 'Enter');
      chk('dotsOnPickUp', JSON.stringify(KB.dests(pb)) === '["e3","e4"]', KB.dests(pb));
      KB.key(pb, 'Escape'); chk('escapeCancels', KB.dests(pb).length === 0 && !pb.querySelector('.sq.sel'));
      const r = KB.drag(pb, 'e2', 'e4');
      chk('arrowPickAndDrop', T.G.moves[0] === 'e2e4' && r.dots && r.dots.length === 2, [T.G.moves, r]);
      await mine();
      chk('botRepliedToDrop', T.G.moves.length >= 2);
      // a flipped board: Up is towards the top of the screen, which is rank 1 for Black
      await game(null, 'b');
      KB.goto(pb, 'e7'); KB.key(pb, 'ArrowUp'); const up = KB.cursor(pb); KB.key(pb, 'ArrowRight'); const rt = KB.cursor(pb);
      chk('flippedArrows', up === 'e6' && rt === 'd6', [up, rt]);
      // promotion: typed without a piece opens the picker; arrows + Enter choose
      const PROMO = '4k3/P7/8/8/8/8/8/4K3 w - - 0 1';
      await game(PROMO);
      KB.type(pb, 'a8'); await sleep(50);
      const pk = pb.querySelector('.promo');
      chk('typedPromotionOpensPicker', !!pk && hist().length === 0 && document.activeElement.dataset.promo === 'q', pk && document.activeElement.className);
      KB.key(document.activeElement, 'ArrowRight'); chk('pickerArrowFocus', document.activeElement.dataset.promo === 'n', document.activeElement.dataset.promo);
      pb._cb.render(); pb._cb.render();   // the picker is rebuilt on a redraw; the focused piece must stay focused
      chk('pickerFocusSurvivesRedraw', document.activeElement.dataset.promo === 'n', document.activeElement.dataset.promo);
      KB.key(document.activeElement, 'Enter'); chk('pickerEnterPromotes', /^a8=N/.test(hist()[0] || ''), hist());
      chk('pickerGone', !pb.querySelector('.promo'));
      await game(PROMO); KB.type(pb, 'a7a8r'); chk('typedUciPromotion', /^a8=R/.test(hist()[0] || ''), hist());
      await game(PROMO); KB.type(pb, 'a8=Q'); chk('typedSanPromotion', /^a8=Q/.test(hist()[0] || ''), hist());
      // promotion with the board keys: pick up, drop, then a letter
      await game(PROMO); KB.drag(pb, 'a7', 'a8'); chk('boardPromotionPicker', !!pb.querySelector('.promo') && hist().length === 0);
      KB.key(pb, 'b'); chk('boardPromotionLetter', /^a8=B/.test(hist()[0] || ''), hist());
      await game(PROMO); KB.drag(pb, 'a7', 'a8'); KB.key(document.activeElement, 'Escape');
      chk('pickerEscape', !pb.querySelector('.promo') && hist().length === 0 && !!pb.querySelector('[data-sq="a7"]'));
    } catch (e) { out.errors.push('keyboard fatal: ' + (e.stack || e)); }
  } catch (e) { out.errors.push('fatal: ' + (e.stack || e)); }
  clearInterval(watch); clearInterval(flusher);
  out.chats = [...chats];
  out.done = true;
  flush();
})();
</script>`;
html = html.replace(/<\/body>|$/, (m) => '<script>' + require('./kb-helpers.js').replace(/<\/script>/g, '<\\/script>') + '</script>' + test + m);
fs.writeFileSync(page, html);

const browser = process.argv[2] || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const dom = execFileSync(browser, ['--headless=new', '--disable-gpu', '--virtual-time-budget=600000', '--no-first-run', ...(process.env.SMOKE_WINDOW ? ['--window-size=' + process.env.SMOKE_WINDOW] : []), '--user-data-dir=' + path.join(tmp, 'profile'), '--dump-dom', 'file:///' + page.replace(/\\/g, '/')], { maxBuffer: 64 * 1024 * 1024, timeout: 400000 }).toString();
const m = /<pre id="smoke">([\s\S]*?)<\/pre>/.exec(dom);
if (process.env.SMOKE_KEEP) console.log('kept: ' + page); else try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) {}
if (!m) { console.log('no smoke output (page did not finish)'); process.exit(1); }
const r = JSON.parse(m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
console.log(JSON.stringify(r, null, 1));
if (!r.done) console.log('INCOMPLETE: the run hit the time budget before the last step');
process.exit(r.errors.length || !r.done ? 1 : 0);
