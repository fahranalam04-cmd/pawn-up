// Sanity test for the low-rated bots (M4 item 5): plays the bot from play.js (the BOT-BRAIN block, sliced out of
// play.js so it is the exact code the page runs) against a fixed opponent, with real Stockfish 19 lite, and
// measures how its errors look. Baseline: the v23 picker (MultiPV softmax + uniform "fun" random moves).
// usage: node src/tools/bot-sanity.js [rating=400] [games=8] [maxPlies=80] [new]   ("new" skips the v23 comparison run)
// One Stockfish process at a time (the PC is short on RAM).
const path = require('path'), fs = require('fs'), { spawn } = require('child_process');
const { Chess } = require('../vendor/chess.min.js');
const Coach = require('../coach.js')(Chess);

const src = fs.readFileSync(path.join(__dirname, '..', 'play.js'), 'utf8');
const block = src.slice(src.indexOf('// BOT-BRAIN-BEGIN'), src.indexOf('// BOT-BRAIN-END'));
const makeBotBrain = new Function(block + '\nreturn makeBotBrain;')();

class SF {
  constructor() {
    this.p = spawn(process.execPath, [path.join(__dirname, '..', 'vendor', 'stockfish-19-lite-single.js')]);
    this.buf = ''; this.wait = null;
    this.p.stdout.on('data', (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) { const l = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1); if (this.wait) this.wait(l); }
    });
    this.send('uci'); this.send('setoption name Hash value 32');
  }
  send(s) { this.p.stdin.write(s + '\n'); }
  // same contract as the page's Engine.analyse: { best, lines: [{ depth, pv, cp|mate }] }, White's point of view
  analyse(fen, o) {
    o = o || {};
    return new Promise((res) => {
      const cur = [];
      this.wait = (line) => {
        if (line.startsWith('info') && line.includes(' pv ') && line.includes(' score ') && !/ (lowerbound|upperbound)/.test(line)) {
          const k = +((/ multipv (\d+)/.exec(line) || [0, 1])[1]);
          const d = +((/ depth (\d+)/.exec(line) || [0, 0])[1]);
          const sc = / score (cp|mate) (-?\d+)/.exec(line);
          if (!sc) return;
          const l = { depth: d, pv: line.split(' pv ')[1].trim().split(' ') };
          l[sc[1]] = +sc[2];
          cur[k - 1] = l;
        } else if (line.startsWith('bestmove')) {
          this.wait = null;
          const white = fen.split(' ')[1] === 'w';
          res({ best: line.split(' ')[1], lines: cur.filter(Boolean).map((l) => { const x = { depth: l.depth, pv: l.pv }; if (l.mate !== undefined) x.mate = white ? l.mate : -l.mate; else x.cp = white ? l.cp : -l.cp; return x; }) });
        }
      };
      this.send('setoption name MultiPV value ' + (o.multipv || 1));
      this.send('position fen ' + fen);
      this.send('go depth ' + (o.depth || 12) + (o.movetime ? ' movetime ' + o.movetime : '') + (o.searchmoves ? ' searchmoves ' + o.searchmoves : ''));
    });
  }
  quit() { this.send('quit'); }
}

const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const uciOf = (m) => m.from + m.to + (m.promotion || '');
const sf = new SF();
const analyse = (fen, o) => sf.analyse(fen, o);
const brain = makeBotBrain(Chess, Coach, analyse, null);

// the v23 picker, for comparison (copied from play.js at b4d383f)
async function oldPick(g, r) {
  const P = brain.params(r);
  const legal = g.moves({ verbose: true });
  if (legal.length === 1) return uciOf(legal[0]);
  const pickW = (items, w) => { const tot = items.reduce((s, x) => s + w(x), 0); let q = Math.random() * tot; for (const x of items) { q -= w(x); if (q <= 0) return x; } return items[items.length - 1]; };
  if (Math.random() < P.rand) return uciOf(pickW(legal, (m) => (m.captured ? 2.5 + VAL[m.captured] * 0.5 : 1) * (m.san.includes('+') ? 1.8 : 1)));
  const res = await analyse(g.fen(), { depth: P.depth, multipv: P.mpv, movetime: P.ms });
  const sgn = g.turn() === 'w' ? 1 : -1;
  const sc = res.lines.map((l) => ({ u: l.pv[0], v: sgn * Coach.cpScore(l) }));
  const top = Math.max(...sc.map((s) => s.v));
  return pickW(sc, (s) => Math.exp(-Math.min(1500, top - s.v) / P.T)).u;
}

// how a move looks: is it something a beginner's eye goes to? did it lose material?
function describe(fen, u) {
  const g = new Chess(fen), me = g.turn();
  const m = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
  const ply = (+fen.split(' ')[5] - 1) * 2 + (me === 'b' ? 1 : 0);
  const home = me === 'w' ? '1' : '8';
  const hangBefore = Coach.hangers(fen, me, 2);
  const natural = !!m.captured || /[+#]/.test(m.san) || m.flags.includes('k') || m.flags.includes('q') ||
    ((m.piece === 'n' || m.piece === 'b') && m.from[1] === home) || hangBefore.some((h) => h.sq === m.from) ||
    (m.piece === 'p' && 'cdef'.includes(m.from[0]) && ply < 20);
  const edgePawn = m.piece === 'p' && !m.captured && 'abgh'.includes(m.from[0]) && ply < 30;
  const aft = Coach.hangers(g.fen(), me, 3);
  const gain = m.captured ? VAL[m.captured] : 0;
  const fresh = aft.filter((h) => h.sq === m.to || !hangBefore.some((b) => b.sq === h.sq));
  const hang3 = fresh.length > 0 && fresh[0].v - gain >= 3;
  const x = brain.context(new Chess(fen));
  const kind = brain.humanError(m, x);
  return { m, natural, edgePawn, hang3, kind };
}
const cp = (l) => Math.max(-1500, Math.min(1500, Coach.cpScore(l)));
async function lossOf(fen, u) {
  const sgn = fen.split(' ')[1] === 'w' ? 1 : -1;
  const best = await analyse(fen, { depth: 10, multipv: 1 });
  if (!best.lines.length) return 0;
  if (best.lines[0].pv[0] === u) return 0;
  const pl = await analyse(fen, { depth: 10, multipv: 1, searchmoves: u });
  return Math.max(0, sgn * (cp(best.lines[0]) - cp(pl.lines[0])));
}

async function run(variant, r, games, maxPlies) {
  const S = { moves: 0, err200: 0, err300: 0, hang3: 0, natural: 0, edgePawn: 0, errNatural: 0, errMaterial: 0, errOther: [], lossSum: 0, results: { w: 0, l: 0, d: 0 }, plies: 0, thinks: [], close: 0, swing: 0 };
  for (let gi = 0; gi < games; gi++) {
    const g = new Chess();
    const botColor = gi % 2 === 0 ? 'w' : 'b';
    let ply = 0, botEval = null;
    while (!g.game_over() && ply < maxPlies) {
      const fen = g.fen();
      let u;
      if (g.turn() === botColor) {
        if (variant === 'new') {
          const res = await brain.pick(g, r, ply), info = res.info;
          u = res.u;
          // the think time the page would use for this move (same inputs as botTurn in play.js)
          const last = g.history({ verbose: true }).slice(-1)[0];
          const m0 = new Chess(fen).move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
          const fx = { legal: info.legal, book: info.book, check: g.in_check(), recapture: !!(m0 && m0.captured && last && last.captured && last.to === m0.to),
            capture: g.moves({ verbose: true }).some((x) => x.captured), close: brain.isClose(r, info.top, info.second),
            swing: brain.isSwing(r, info.top, botEval), after: !!(last && last.captured) };
          S.thinks.push(brain.thinkMs(r, fx)); if (fx.close) S.close++; if (fx.swing) S.swing++;
          if (info.top !== null) botEval = info.top;
        } else u = await oldPick(g, r);
        const d = describe(fen, u);
        const loss = await lossOf(fen, u);
        S.moves++; S.lossSum += Math.min(loss, 1000);
        if (d.natural) S.natural++;
        if (d.edgePawn) S.edgePawn++;
        if (d.hang3) S.hang3++;
        if (loss >= 200) {
          S.err200++;
          if (d.natural) S.errNatural++;
          if (d.kind) S.errMaterial++; else S.errOther.push(d.m.san + '@' + Math.round(loss));
        }
        if (loss >= 300) S.err300++;
      } else {
        u = (await brain.pick(g, 1000, ply)).u;   // the opponent: the 1000 bot
      }
      g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      ply++;
    }
    S.plies += ply;
    const res = g.in_checkmate() ? (g.turn() === botColor ? 'l' : 'w') : 'd';
    S.results[res]++;
    process.stderr.write(variant + ' game ' + (gi + 1) + ': ' + ply + ' plies, ' + res + '\n');
  }
  return S;
}
const pct = (a, b) => (b ? (100 * a / b).toFixed(1) + '%' : '-');
(async () => {
  const r = +(process.argv[2] || 400), games = +(process.argv[3] || 8), maxPlies = +(process.argv[4] || 80);
  const t0 = Date.now();
  const out = {};
  const onlyNew = process.argv[5] === 'new';   // skip the v23 comparison run (faster, for think-time checks)
  out.old = { moves: 1, err200: 0, err300: 0, hang3: 0, natural: 0, edgePawn: 0, errNatural: 0, errMaterial: 0, errOther: [], lossSum: 0, results: { w: 0, l: 0, d: 0 }, thinks: [] };
  for (const v of onlyNew ? ['new'] : ['old', 'new']) out[v] = await run(v, r, games, maxPlies);
  sf.quit();
  console.log('bot rating ' + r + ', ' + games + ' games per picker vs the 1000 bot, max ' + maxPlies + ' plies, ' + Math.round((Date.now() - t0) / 1000) + ' s');
  console.log('metric                               old (v23)   new');
  const row = (label, f) => console.log((label + ' '.repeat(37)).slice(0, 37) + (f(out.old) + '           ').slice(0, 12) + f(out.new));
  row('bot moves', (s) => String(s.moves));
  row('avg loss per move (cp, cap 1000)', (s) => (s.lossSum / s.moves).toFixed(0));
  row('errors >= 200 cp', (s) => pct(s.err200, s.moves));
  row('errors >= 300 cp', (s) => pct(s.err300, s.moves));
  row('moves that hang 3+ points', (s) => pct(s.hang3, s.moves));
  row('natural moves (all)', (s) => pct(s.natural, s.moves));
  row('edge-pawn pushes (ply < 30)', (s) => pct(s.edgePawn, s.moves));
  row('errors that are natural moves', (s) => pct(s.errNatural, s.err200));
  row('errors of a beginner kind *', (s) => pct(s.errMaterial, s.err200));
  row('bot results W/L/D', (s) => s.results.w + '/' + s.results.l + '/' + s.results.d);
  const th = out.new.thinks.slice().sort((a, b) => a - b), q = (p) => th[Math.min(th.length - 1, Math.floor(p * th.length))];
  console.log('new picker think time (ms): median ' + q(0.5) + ', p10 ' + q(0.1) + ', p90 ' + q(0.9) + ', max ' + th[th.length - 1] + '; close fired ' + pct(out.new.close, out.new.moves) + ', swing ' + pct(out.new.swing, out.new.moves));
  console.log('* hangs a piece, grabs a defended piece, ignores a threat, misses a free piece or walks into mate in one');
  console.log('other errors (old): ' + out.old.errOther.slice(0, 20).join(' '));
  console.log('other errors (new): ' + out.new.errOther.slice(0, 20).join(' '));
})();
