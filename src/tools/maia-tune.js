// How much error does each way of choosing a Maia move cost?  Plays Maia (1500, T 0.8) against Stockfish skill 5 to collect
// positions, has Stockfish (depth 9, every legal move) score each move, then computes the exact expected loss of each
// model x temperature x cut-off, with no sampling noise.  Used to pick MAIA_T / MAIA_MINP in play.js.
// usage: node src/tools/maia-tune.js [cache.json]   (the scored positions are cached there: delete it to start over)
const path = require('path'), fs = require('fs'), { spawn } = require('child_process');
const W = path.join(__dirname, '..', '..') + '/';
const { Chess } = require(W + 'src/vendor/chess.min.js');
const Coach = require(W + 'src/coach.js')(Chess);
const { makeMaiaCore } = require(W + 'src/maia.js');
const core = makeMaiaCore();
const wj = JSON.parse(fs.readFileSync(W + 'src/maia-weights.json', 'utf8'));
const models = {};
const model = (id) => models[id] || (models[id] = core.unpack(new Uint8Array(Buffer.from(wj[id], 'base64'))));
const uciOf = (m) => m.from + m.to + (m.promotion || '');
const mv = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

class SF {
  constructor() {
    this.p = spawn(process.execPath, [W + 'src/vendor/stockfish-19-lite-single.js']);
    this.buf = ''; this.wait = null;
    this.p.stdout.on('data', (d) => { this.buf += d; let i; while ((i = this.buf.indexOf('\n')) >= 0) { const l = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1); if (this.wait) this.wait(l); } });
    this.send('uci'); this.send('setoption name Hash value 32');
  }
  send(s) { this.p.stdin.write(s + '\n'); }
  go(fen, o) {
    return new Promise((res) => {
      const lines = {};
      this.wait = (line) => {
        if (line.startsWith('info') && line.includes(' pv ') && / score (cp|mate)/.test(line) && !/ (lowerbound|upperbound)/.test(line)) {
          const k = +((/ multipv (\d+)/.exec(line) || [0, 1])[1]);
          const sc = / score (cp|mate) (-?\d+)/.exec(line); const d = +((/ depth (\d+)/.exec(line) || [0, 0])[1]);
          const l = { depth: d, pv: line.split(' pv ')[1].trim().split(' ') }; l[sc[1]] = +sc[2]; lines[k] = l;
        } else if (line.startsWith('bestmove')) { this.wait = null; res({ best: line.split(' ')[1], lines: Object.values(lines) }); }
      };
      this.send('setoption name Skill Level value ' + (o.skill === undefined ? 20 : o.skill));
      this.send('setoption name MultiPV value ' + (o.multipv || 1));
      this.send('position fen ' + fen);
      this.send('go depth ' + o.depth + (o.movetime ? ' movetime ' + o.movetime : ''));
    });
  }
}
const sf = new SF();
const CACHE = process.argv[2] || path.join(require('os').tmpdir(), 'maia-tune-cache.json');

(async () => {
  let data;
  if (fs.existsSync(CACHE)) data = JSON.parse(fs.readFileSync(CACHE, 'utf8'));
  else {
    // phase 1: positions from Maia-1500 (T 0.8) vs Stockfish skill 5, both colours
    const pos = [];
    for (let gi = 0; gi < 14; gi++) {
      const g = new Chess(), fens = [g.fen()], me = gi % 2 ? 'b' : 'w';
      while (!g.game_over() && fens.length < 100) {
        const fen = g.fen();
        if (g.turn() === me) {
          const legal = g.moves({ verbose: true }).map(uciOf);
          if (legal.length > 1 && fens.length >= 6) pos.push({ fens: fens.slice(-60), legal });
          const lg = core.policy(model(1500), fens, legal);
          const p = core.softmax(lg, 0.8); let r = Math.random(), k = 0; for (; k < p.length - 1; k++) { r -= p[k]; if (r <= 0) break; }
          g.move(mv(legal[k]));
        } else { const o = await sf.go(fen, { depth: 6, movetime: 40, skill: 5 }); g.move(mv(o.best)); }
        fens.push(g.fen());
      }
    }
    console.log('positions', pos.length);
    // phase 2: Stockfish depth 9 on every legal move
    for (let i = 0; i < pos.length; i++) {
      const p = pos[i], fen = p.fens[p.fens.length - 1], sgn = fen.split(' ')[1] === 'w' ? 1 : -1;
      const o = await sf.go(fen, { depth: 9, multipv: 60 });
      const white = sgn === 1, sc = {};
      for (const l of o.lines) { const x = { depth: l.depth }; if (l.mate !== undefined) x.mate = white ? l.mate : -l.mate; else x.cp = white ? l.cp : -l.cp; sc[l.pv[0]] = sgn * Coach.cpScore(x); }
      const best = Math.max(...Object.values(sc));
      p.loss = p.legal.map((u) => (u in sc ? Math.min(1000, best - sc[u]) : 1000));
    }
    data = pos; fs.writeFileSync(CACHE, JSON.stringify(data));
  }
  sf.send('quit');
  console.log('n =', data.length);
  const rows = [];
  for (const id of [1100, 1500, 1900]) {
    const logits = data.map((p) => core.policy(model(id), p.fens, p.legal));
    for (const [T, minp] of [[0, 0], [0.4, 0.04], [0.6, 0.04], [0.8, 0.04], [1.0, 0.04], [1.0, 0]]) {
      let eL = 0, b100 = 0, b200 = 0, top = 0, maxp = 0, ent = 0;
      data.forEach((p, n) => {
        const lg = logits[n]; const mx = Math.max(...lg);
        let w = T === 0 ? lg.map((v) => (v === mx ? 1 : 0)) : lg.map((v, i) => Math.exp((v - mx) / T) * (p.legal[i].length > 4 && p.legal[i][4] !== 'q' ? 0.25 : 1));
        const wm = Math.max(...w); w = w.map((v) => (v >= wm * minp ? v : 0)); const s = w.reduce((a, b) => a + b); w = w.map((v) => v / s);
        w.forEach((q, i) => { eL += q * p.loss[i]; if (p.loss[i] >= 100) b100 += q; if (p.loss[i] >= 200) b200 += q; if (p.loss[i] === 0) top += q; if (q > 0) ent -= q * Math.log2(q); });
      });
      const N = data.length;
      rows.push(id + '  T=' + T + ' minp=' + minp + ':  mean loss ' + (eL / N).toFixed(0) + ' cp, >=100cp ' + (100 * b100 / N).toFixed(1) + '%, >=200cp ' + (100 * b200 / N).toFixed(1) + '%, plays the engine move ' + (100 * top / N).toFixed(0) + '%, entropy ' + (ent / N).toFixed(2) + ' bits');
    }
  }
  console.log(rows.join('\n'));
})();
