// Headless regression tests for the coach and the engine queue: no Stockfish, no browser, a few seconds of Node.
//   1. a second mate-in-one is still "Best" (coach.js classify), both colours
//   2. the game's end with its real history: threefold repetition, the fifty-move rule (coach.js terminalAt), and
//      the UCI position command that carries the game's moves (coach.js positionCmd, the bots' searches)
//   3. the Stockfish job queue (play.js ENGINE block, run with a fake worker): a worker that errors or stops
//      answering resolves every waiting search with null and the next search boots a new worker
// usage: node src/tools/coach-headless-test.js [--coach path/to/coach.js] [--play path/to/play.js]
// Exits 1 if any check fails.
const fs = require('fs'), path = require('path');
const { Chess } = require('../vendor/chess.min.js');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const Coach = require(path.resolve(arg('coach', path.join(__dirname, '..', 'coach.js'))))(Chess);
const playSrc = fs.readFileSync(path.resolve(arg('play', path.join(__dirname, '..', 'play.js'))), 'utf8');

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log('ok    ' + name); } else { fail++; console.log('FAIL  ' + name + (detail !== undefined ? '  (' + detail + ')' : '')); }
}
function guard(name, f) { try { return f(); } catch (e) { check(name, false, 'threw: ' + e.message); return undefined; } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 1. mate in one, two ways ----------
const line = (u, e) => ({ u, e, pv: [u], d: 20 });
const mated = (winner) => ({ e: { mate: 0, winner }, pv: [], lines: [], terminal: true });
function mateCase(name, fen, best, other, sign, winner) {
  const A = { e: { mate: sign }, pv: [best], lines: [line(best, { mate: sign }), line(other, { mate: sign }), line('h2h3', { cp: sign * 300 })] };
  const Aout = { e: { mate: sign }, pv: [best], lines: [line(best, { mate: sign }), line('h2h3', { cp: sign * 300 })] };
  guard(name, () => {
    const a = Coach.classify({ fen, u: other, A, B: mated(winner), prev: null, inBook: false });
    check(name + ': other mate in A\'s lines is best', a.cls === 'best' && a.isBest && a.loss === 0, a.cls);
    const b = Coach.classify({ fen, u: other, A: Aout, B: mated(winner), prev: null, inBook: false });
    check(name + ': other mate not in A\'s lines is best', b.cls === 'best', b.cls);
    // an old saved review with no terminal B: the board still shows the mate
    const c = Coach.classify({ fen, u: other, A: Aout, B: { e: { cp: sign * 900 }, pv: [], lines: [] }, prev: null, inBook: false });
    check(name + ': other mate with a non-terminal B is best', c.cls === 'best', c.cls);
    const d = Coach.classify({ fen, u: best, A, B: mated(winner), prev: null, inBook: false });
    check(name + ': engine\'s own mate is best', d.cls === 'best', d.cls);
  });
}
mateCase('white Re8#', '6k1/5ppp/8/8/8/8/5PPP/3RR1K1 w - - 0 1', 'd1d8', 'e1e8', 1, 'w');
mateCase('black ...Re1#', '3rr1k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1', 'd8d1', 'e8e1', -1, 'b');
guard('mate rules', () => {
  // not mating when mate in one was there is still a Miss
  const fen = '6k1/5ppp/8/8/8/8/5PPP/3RR1K1 w - - 0 1';
  const A = { e: { mate: 1 }, pv: ['d1d8'], lines: [line('d1d8', { mate: 1 }), line('e1e8', { mate: 1 }), line('d1d7', { cp: 500 })] };
  const miss = Coach.classify({ fen, u: 'h2h3', A, B: { e: { cp: 500 }, pv: ['g8f8'], lines: [line('g8f8', { cp: 500 })] }, prev: null, inBook: false });
  check('missing the mate in one is still a Miss', miss.cls === 'miss', miss.cls);
  // a stalemate is not a mate: Qc7 stalemates where Qc8 mates
  const sf = 'k7/8/1K6/8/8/8/8/2Q5 w - - 0 1';
  const sA = { e: { mate: 1 }, pv: ['c1c8'], lines: [line('c1c8', { mate: 1 }), line('c1c7', { cp: 0 })] };
  const st = Coach.classify({ fen: sf, u: 'c1c7', A: sA, B: { e: { cp: 0 }, pv: [], lines: [], terminal: true }, prev: null, inBook: false });
  check('a stalemating move is not Best (it misses the mate)', st.cls === 'miss' && !st.isBest, st.cls);
  // a mating queen sacrifice that ends the game: Best, never Brilliant or Great (the game is over)
  const q = Coach.classify({ fen: '6k1/5ppp/8/8/8/8/5PPP/3QR1K1 w - - 0 1', u: 'd1d8', A: { e: { mate: 1 }, pv: ['e1e8'], lines: [line('e1e8', { mate: 1 }), line('d1d8', { mate: 1 })] }, B: mated('w'), prev: null, inBook: false });
  check('a mating move is never Brilliant or Great', q.cls === 'best', q.cls);
});

// ---------- 2. the game's end with its history ----------
function play(fen0, sans) {
  const g = new Chess(fen0 || undefined), fens = [g.fen()], moves = [];
  for (const s of sans) { const m = g.move(s); if (!m) throw new Error('bad move ' + s); moves.push(m.from + m.to + (m.promotion || '')); fens.push(g.fen()); }
  return { fens, moves, g };
}
guard('threefold via history', () => {
  const r = play(null, 'Nf3 Nf6 Ng1 Ng8 Nf3 Nf6 Ng1 Ng8'.split(' '));
  check('the replayed game itself is a threefold repetition (chess.js, as overState sees it)', r.g.in_threefold_repetition());
  check('the FEN alone does not show it', Coach.terminalEval(new Chess(r.fens[8])) === null);
  const t = Coach.terminalAt(r.fens, r.moves, 8);
  check('terminalAt sees the threefold repetition', !!t && t.cp === 0, JSON.stringify(t));
  check('terminalAt: twice is not yet a draw', Coach.terminalAt(r.fens, r.moves, 4) === null && Coach.terminalAt(r.fens, r.moves, 7) === null);
  // the move that repeats is graded against the draw: a winning side that repeats loses its advantage
  const fen = r.fens[7], u = r.moves[7];
  const A = { e: { cp: -500 }, pv: ['b8c6'], lines: [line('b8c6', { cp: -500 }), line('e7e5', { cp: -480 })] };
  const B = { e: Coach.terminalAt(r.fens, r.moves, 8), pv: [], lines: [], terminal: true };
  const c = Coach.classify({ fen, u, A, B, prev: null, inBook: false });
  check('a move that ends the game by repetition is graded as the draw (wpAfter 0.5, a blunder at -5)', c.wpAfter === 0.5 && c.cls === 'blunder', c.cls + ' ' + c.wpAfter);
});
guard('fifty-move rule', () => {
  const r = play('8/8/8/4k3/8/8/4K3/R7 w - - 99 80', ['Ra2']);
  const t = Coach.terminalAt(r.fens, r.moves, 1);
  check('terminalAt: halfmove clock 100 is a draw', !!t && t.cp === 0, JSON.stringify(t));
  check('terminalEval: halfmove clock 100 is a draw', JSON.stringify(Coach.terminalEval(new Chess(r.fens[1]))) === '{"cp":0}');
  check('terminalAt: halfmove clock 99 is not', Coach.terminalAt(r.fens, r.moves, 0) === null);
  const m = play('7k/8/6K1/8/8/8/8/R7 w - - 99 80', ['Ra8#']);
  const tm = Coach.terminalAt(m.fens, m.moves, 1);
  check('a mate on the 100th half-move is a mate, not a draw', !!tm && tm.mate === 0 && tm.winner === 'w', JSON.stringify(tm));
});
guard('position command', () => {
  const r = play(null, 'e4 e5 Nf3 Nc6'.split(' '));
  check('positionCmd at the start', Coach.positionCmd(r.fens, r.moves, 0) === 'position fen ' + r.fens[0]);
  check('positionCmd right after a pawn move (no earlier position can repeat)', Coach.positionCmd(r.fens, r.moves, 2) === 'position fen ' + r.fens[2]);
  const want = 'position fen ' + r.fens[2] + ' moves g1f3 b8c6';
  const got = Coach.positionCmd(r.fens, r.moves, 4);
  check('positionCmd: moves since the last pawn move or capture', got === want, got);
  const k = play(null, 'Nf3 Nf6 Ng1 Ng8'.split(' '));
  const all = Coach.positionCmd(k.fens, k.moves, 4);
  check('positionCmd: from the start when nothing irreversible happened', all === 'position fen ' + k.fens[0] + ' moves g1f3 g8f6 f3g1 f6g8', all);
  // a drill FEN whose halfmove clock is above the plies played starts at that FEN
  const d = play('8/8/8/4k3/8/8/4K3/R7 w - - 40 80', ['Ra2', 'Kd5']);
  check('positionCmd: start FEN with a halfmove clock', Coach.positionCmd(d.fens, d.moves, 2) === 'position fen ' + d.fens[0] + ' moves a1a2 e5d5');
});

// ---------- 3. the bots pass the game's moves on (play.js BOT-BRAIN block) ----------
async function brainTests() {
  const b0 = playSrc.indexOf('// BOT-BRAIN-BEGIN'), b1 = playSrc.indexOf('// BOT-BRAIN-END');
  if (b0 < 0 || b1 < 0) { check('BOT-BRAIN block found in play.js', false); return; }
  const makeBotBrain = new Function(playSrc.slice(b0, b1) + '\nreturn makeBotBrain;')();
  const seen = [];
  const analyse = (fen, o) => {
    seen.push(o);
    const g = new Chess(fen), ms = g.moves({ verbose: true });
    return Promise.resolve({ best: ms[0].from + ms[0].to, lines: ms.slice(0, o.multipv || 1).map((m, i) => ({ depth: 8, pv: [m.from + m.to + (m.promotion || '')], cp: 20 - i })) });
  };
  const brain = makeBotBrain(Chess, Coach, analyse, null);
  const r = play(null, 'Nf3 Nf6 Ng1 Ng8'.split(' '));
  const pos = Coach.positionCmd(r.fens, r.moves, 4);
  for (const rating of [2000, 500]) {
    seen.length = 0;
    const res = await brain.pick(r.g, rating, 4, r.fens, { pos, maia: false });
    check('bot ' + rating + ': every search gets the game\'s position command', !!res && seen.length > 0 && seen.every((o) => o.pos === pos), seen.map((o) => o.pos).join(' | '));
  }
}

// ---------- 4. the engine queue (play.js ENGINE block) with a fake worker ----------
const FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
class FakeWorker {
  // plan: what each "go" does in turn: 'ok' answers, 'hang' never answers again (a dead worker), 'error' fires onerror
  constructor(plan, list) { this.plan = plan; this.sent = []; this.dead = false; this.hung = false; list.push(this); }
  reply(s) { setTimeout(() => { if (!this.dead && !this.hung && this.onmessage) this.onmessage({ data: s }); }, 2); }
  postMessage(cmd) {
    this.sent.push(cmd);
    if (this.hung || this.dead) return;
    if (cmd === 'uci') this.reply('uciok');
    else if (cmd.startsWith('go')) {
      const what = this.plan.shift() || 'ok';
      if (what === 'ok') { this.reply('info depth 9 multipv 1 score cp 31 pv e2e4 e7e5'); this.reply('bestmove e2e4'); }
      else if (what === 'hang') this.hung = true;
      else if (what === 'error') setTimeout(() => { if (this.onerror) this.onerror({ message: 'RuntimeError: abort' }); }, 2);
    }
  }
  terminate() { this.dead = true; }
}
async function engineTests() {
  const e0 = playSrc.indexOf('// ENGINE-BEGIN'), e1 = playSrc.indexOf('// ENGINE-END');
  if (e0 < 0 || e1 < 0) { check('ENGINE block found in play.js', false); return; }
  const makeEngine = new Function(playSrc.slice(e0, e1) + '\nreturn makeEngine;')();
  const fast = { grace: 40, slowGrace: 40, stopGrace: 40, noTime: 100 };
  const rig = (plans, kinds) => {
    const made = [];
    const makers = (kinds || ['fast']).map((kind) => ({ kind, ms: 500, make: () => new FakeWorker(plans.shift() || [], made) }));
    const statuses = [];
    const E = makeEngine(makers, fast);
    E.onStatus((s) => statuses.push(s));
    return { E, made, statuses };
  };

  { // the position command reaches the worker exactly; a bad one falls back to the FEN
    const { E, made } = rig([['ok', 'ok', 'ok']]);
    const pos = 'position fen ' + FEN + ' moves g1f3 g8f6 f3g1 f6g8';
    const r = await E.analyse(FEN, { movetime: 10, pos, tag: 'coach' });
    check('engine: the game\'s position command is sent as is', made[0].sent.includes(pos), made[0].sent.join(' | '));
    check('engine: a normal search still resolves', !!r && r.best === 'e2e4' && r.lines.length === 1 && r.lines[0].cp === 31);
    await E.analyse(FEN, { movetime: 10, tag: 'coach' });
    check('engine: no pos sends the FEN', made[0].sent.includes('position fen ' + FEN));
    await E.analyse(FEN, { movetime: 10, pos: 'position fen x\nquit', tag: 'coach' });
    check('engine: a malformed pos is not sent', !made[0].sent.some((s) => s.includes('quit')));
  }
  { // a worker error mid-search: the search and the queue get null, the next search reboots
    const { E, made, statuses } = rig([['error'], ['ok']]);
    // (a long budget, so only the error handler can be what frees them, not the watchdog)
    const a = E.analyse(FEN, { movetime: 60000, tag: 'coach' }), b = E.analyse(FEN, { movetime: 60000, tag: 'review' });
    const t0 = Date.now();
    const [ra, rb] = await Promise.all([a, b]);
    check('engine: worker error resolves the running search with null', ra === null);
    check('engine: worker error resolves the queued search with null', rb === null);
    check('engine: worker error is handled at once (no timeout wait, no stop sent)', Date.now() - t0 < 2000 && !made[0].sent.includes('stop'), (Date.now() - t0) + ' ms');
    check('engine: the dead worker is terminated', made[0].dead && statuses.includes('crashed'), statuses.join(','));
    const rc = await E.analyse(FEN, { movetime: 10, tag: 'coach' });
    check('engine: the next search boots a new worker and answers', made.length === 2 && !!rc && rc.best === 'e2e4');
  }
  { // a worker that stops answering: the watchdog (budget + grace, then stop + grace) gives up
    const { E, made } = rig([['hang'], ['ok']]);
    const t0 = Date.now();
    const bot = E.analyse(FEN, { movetime: 20, tag: 'bot' });
    const q = E.analyse(FEN, { movetime: 20, tag: 'coach' });
    const [r, rq] = await Promise.all([bot, q]);
    const dt = Date.now() - t0;
    check('engine: a hung search resolves with null', r === null && rq === null);
    check('engine: the watchdog fires after budget + grace + stop grace', dt >= 90 && dt < 3000, dt + ' ms');
    check('engine: the watchdog asked for stop first', made[0].sent.includes('stop') && made[0].dead);
    const r2 = await E.analyse(FEN, { movetime: 10, tag: 'bot' });
    check('engine: after the watchdog the next search reboots', made.length === 2 && !!r2);
  }
  { // cancelling, or a bot pre-empting, a search on a dead worker does not wait the whole budget
    const { E, made } = rig([['hang'], ['ok']]);
    const coach = E.analyse(FEN, { movetime: 60000, tag: 'coach' });
    while (!(made[0] && made[0].sent.some((c) => c.startsWith('go')))) await sleep(2);
    const t0 = Date.now();
    const bot = E.analyse(FEN, { movetime: 60000, tag: 'bot' });
    const [rc, rb] = await Promise.all([coach, bot]);
    check('engine: a bot pre-empting a dead search is freed after the stop grace', rc === null && rb === null && Date.now() - t0 < 3000, (Date.now() - t0) + ' ms');
  }
  { // WASM that keeps crashing is skipped for asm.js
    const made = [];
    const plans = { fast: [['error'], ['error'], ['ok']], slow: [['ok', 'ok']] };
    const makers = ['fast', 'slow'].map((kind) => ({ kind, ms: 500, make: () => { const w = new FakeWorker(plans[kind].shift() || [], made); w.kind = kind; return w; } }));
    const E = makeEngine(makers, fast);
    await E.analyse(FEN, { movetime: 10 });
    await E.analyse(FEN, { movetime: 10 });
    const r = await E.analyse(FEN, { movetime: 10 });
    check('engine: after two WASM crashes it boots asm.js', !!r && E.kind === 'slow' && made[made.length - 1].kind === 'slow', made.map((w) => w.kind).join(','));
  }
  { // crashes with a finished search in between don't add up
    const { E, made } = rig([['error'], ['error'], ['error'], ['ok', 'error'], ['error'], ['ok']]);
    for (let i = 0; i < 6; i++) await E.analyse(FEN, { movetime: 10 });
    const r = await E.analyse(FEN, { movetime: 10 });
    check('engine: a finished search resets the crash count', !!r && made.length === 6, made.length);
  }
  { // it keeps dying: give up (status failed) and answer null at once instead of rebooting forever
    const { E, made, statuses } = rig([['error'], ['error'], ['error'], ['error'], ['ok']]);
    for (let i = 0; i < 4; i++) await E.analyse(FEN, { movetime: 10 });
    const r = await E.analyse(FEN, { movetime: 10 });
    check('engine: after 4 crashes it stops rebooting', r === null && made.length === 4 && statuses[statuses.length - 1] === 'failed', made.length + ' ' + statuses.join(','));
  }
}

(async () => {
  try { await brainTests(); } catch (e) { check('bot tests', false, 'threw: ' + e.message); }
  try { await engineTests(); } catch (e) { check('engine tests', false, 'threw: ' + e.message); }
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})();
