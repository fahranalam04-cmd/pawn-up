// Sanity test for the Maia bots (1100-1900): plays the bot from play.js (the BOT-BRAIN block, sliced out of play.js so it is
// the exact code the page runs, with the real Maia in src/maia.js and the shipped weights) against a Stockfish at a fixed skill
// level, headless, and reports per bot: move time, how often it plays a mistake or blunder (by a depth-10 Stockfish
// verdict), and that nothing stalled and every move was legal.  Optionally the same for the Stockfish-based path ("engine")
// for comparison.   One Stockfish process serves the bot's quick look, the opponent and the judge, one move at a time.
//
// usage: node src/tools/maia-sanity.js [ratings=1200,1400,1600,1800] [games=4] [maxPlies=90] [mode=maia|engine|both] [oppSkill=5]
//   env MAIA_T / MAIA_MINP override the sampling temperature and the min-p cut-off (T=0: always the top move).
const path = require('path'), fs = require('fs'), { spawn } = require('child_process');
const { Chess } = require('../vendor/chess.min.js');
const Coach = require('../coach.js')(Chess);
const { makeMaiaCore } = require('../maia.js');

const src = fs.readFileSync(path.join(__dirname, '..', 'play.js'), 'utf8');
const block = src.slice(src.indexOf('// BOT-BRAIN-BEGIN'), src.indexOf('// BOT-BRAIN-END'));
const makeBotBrain = new Function(block + '\nreturn makeBotBrain;')();

const arg = (i, d) => process.argv[i] || d;
const RATINGS = arg(2, '1200,1400,1600,1800').split(',').map(Number);
const GAMES = +arg(3, 4), MAXPLY = +arg(4, 90), MODE = arg(5, 'maia'), OPP = +arg(6, 5);
const TUNE = {};
if (process.env.MAIA_T !== undefined) TUNE.maiaT = +process.env.MAIA_T;
if (process.env.MAIA_MINP !== undefined) TUNE.maiaMinP = +process.env.MAIA_MINP;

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
  // the page's Engine.analyse contract: { best, lines: [{ depth, pv, cp|mate }] }, White's point of view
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
      this.send('setoption name Skill Level value ' + (o.skill === undefined ? 20 : o.skill));
      this.send('setoption name MultiPV value ' + (o.multipv || 1));
      this.send('position fen ' + fen);
      this.send('go depth ' + (o.depth || 12) + (o.movetime ? ' movetime ' + o.movetime : '') + (o.searchmoves ? ' searchmoves ' + o.searchmoves : ''));
    });
  }
  quit() { this.send('quit'); }
}

const uciOf = (m) => m.from + m.to + (m.promotion || '');
const mv = (u) => (u.length > 4 ? { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] } : { from: u.slice(0, 2), to: u.slice(2, 4) });
const sf = new SF();
const core = makeMaiaCore();
const models = {};
const W = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'maia-weights.json'), 'utf8'));
let maiaMs = [];
const maiaPolicy = async (fens, ucis, r) => {
  const id = [1100, 1500, 1900].reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a));
  const m = models[id] || (models[id] = core.unpack(new Uint8Array(Buffer.from(W[id], 'base64'))));
  const t = process.hrtime.bigint();
  const lg = core.policy(m, fens, ucis);
  maiaMs.push(Number(process.hrtime.bigint() - t) / 1e6);
  return lg;
};
const analyse = (fen, o) => sf.analyse(fen, o);
const brain = makeBotBrain(Chess, Coach, analyse, null, maiaPolicy);
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('stall: ' + what)), ms))]);

async function game(r, botWhite, useMaia) {
  const g = new Chess(), fens = [g.fen()], me = botWhite ? 'w' : 'b', sgn = botWhite ? 1 : -1;
  const st = { moves: 0, losses: [], times: [], illegal: 0, stalls: 0, top1: 0, maiaUsed: 0, result: '*', sans: [] };
  while (!g.game_over() && fens.length - 1 < MAXPLY) {
    const fen = g.fen();
    if (g.turn() === me) {
      const t = Date.now();
      let res = null;
      try { res = await withTimeout(brain.pick(g, r, fens.length - 1, fens, Object.assign({ maia: useMaia }, TUNE)), 20000, 'pick'); } catch (e) { st.stalls++; console.log('  ' + e.message); }
      st.times.push(Date.now() - t);
      if (!res) break;
      if (res.info.maia) st.maiaUsed++;
      const legal = g.moves({ verbose: true }).map(uciOf);
      if (!legal.includes(res.u)) { st.illegal++; console.log('  ILLEGAL', res.u, fen); break; }
      // judge: depth-10 Stockfish, before and after
      const before = await analyse(fen, { depth: 10 });
      const m = g.move(mv(res.u));
      if (!m) { st.illegal++; break; }
      const after = g.game_over() ? null : await analyse(g.fen(), { depth: 10 });
      const v0 = sgn * Coach.cpScore(before.lines[0]);
      const v1 = after ? sgn * Coach.cpScore(after.lines[0]) : g.in_checkmate() ? 1000 : 0;
      st.losses.push(Math.max(0, Math.min(1000, v0 - v1)));
      if (before.best === res.u) st.top1++;
      st.moves++; st.sans.push(m.san);
    } else {
      const o = await analyse(fen, { depth: 8, movetime: 60, skill: OPP });
      const m = g.move(mv(o.best));
      if (!m) break;
    }
    fens.push(g.fen());
  }
  st.result = g.in_checkmate() ? (g.turn() === me ? 'loss' : 'win') : g.game_over() ? 'draw' : 'unfinished';
  st.pgn = st.sans.slice(0, 12).join(' ');
  return st;
}

const pct = (n, d) => (d ? (100 * n / d).toFixed(1) + '%' : '-');
const avg = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };

(async () => {
  const modes = MODE === 'both' ? [true, false] : [MODE !== 'engine'];
  console.log('opponent: Stockfish skill ' + OPP + ', ' + GAMES + ' games per bot, up to ' + MAXPLY + ' plies' + (Object.keys(TUNE).length ? ', tuning ' + JSON.stringify(TUNE) : ''));
  let bad = 0;
  for (const useMaia of modes) {
    console.log('\n=== ' + (useMaia ? 'Maia path' : 'Stockfish path (Maia off)') + ' ===');
    for (const r of RATINGS) {
      const all = { moves: 0, losses: [], times: [], illegal: 0, stalls: 0, top1: 0, maiaUsed: 0, res: { win: 0, loss: 0, draw: 0, unfinished: 0 } };
      maiaMs = [];
      const openings = new Set();
      for (let i = 0; i < GAMES; i++) {
        const st = await game(r, i % 2 === 0, useMaia);
        for (const k of ['moves', 'illegal', 'stalls', 'top1', 'maiaUsed']) all[k] += st[k];
        all.losses.push(...st.losses); all.times.push(...st.times); all.res[st.result]++;
        openings.add(st.pgn.split(' ').slice(0, 6).join(' '));
      }
      bad += all.illegal + all.stalls;
      const L = all.losses;
      console.log('bot ' + r + (useMaia ? ' (model ' + [1100, 1500, 1900].reduce((a, b) => (Math.abs(b - r) < Math.abs(a - r) ? b : a)) + ')' : '') + ': ' + all.moves + ' moves, ' + (all.res.win ? all.res.win + 'W ' : '') + (all.res.draw ? all.res.draw + 'D ' : '') + (all.res.loss ? all.res.loss + 'L ' : '') + (all.res.unfinished ? all.res.unfinished + ' unfinished' : '') +
        '\n   move time: mean ' + avg(all.times).toFixed(0) + ' ms, median ' + q(all.times, 0.5) + ', p95 ' + q(all.times, 0.95) + ', max ' + Math.max(...all.times) + (useMaia ? '   (Maia forward pass alone: mean ' + avg(maiaMs).toFixed(1) + ' ms, max ' + Math.max(...maiaMs).toFixed(1) + '; Maia played ' + all.maiaUsed + '/' + all.moves + ')' : '') +
        '\n   quality: mean cp loss ' + avg(L).toFixed(0) + ', top-engine-move ' + pct(all.top1, all.moves) + ', inaccuracy (>=50cp) ' + pct(L.filter((x) => x >= 50).length, L.length) + ', mistake (>=100) ' + pct(L.filter((x) => x >= 100).length, L.length) + ', blunder (>=200) ' + pct(L.filter((x) => x >= 200).length, L.length) +
        '\n   illegal moves ' + all.illegal + ', stalls ' + all.stalls + ', distinct openings (first 6 plies) ' + openings.size + '/' + GAMES);
    }
  }
  sf.quit();
  console.log('\n' + (bad ? 'PROBLEMS: ' + bad + ' illegal moves or stalls' : 'no illegal moves, no stalls'));
  process.exit(bad ? 1 : 0);
})();
