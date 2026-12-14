// Run the coach over real games with real Stockfish 19 and print what it says about every move.
// usage: node src/tools/coach-test.js [depth=14] [gameIndex]
const path = require('path'), { spawn } = require('child_process');
const { Chess } = require('../vendor/chess.min.js');
const Coach = require('../coach.js')(Chess);

class Engine {
  constructor() {
    this.p = spawn(process.execPath, [path.join(__dirname, '..', 'vendor', 'stockfish-19-lite-single.js')]);
    this.buf = ''; this.wait = null;
    this.p.stdout.on('data', (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) { const l = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1); if (this.wait) this.wait(l); }
    });
    this.send('uci'); this.send('setoption name Hash value 64'); this.send('setoption name MultiPV value 3');
  }
  send(s) { this.p.stdin.write(s + '\n'); }
  // position i of a game, sent with the moves that led to it (as the page does), so repetitions count
  analyse(fens, moves, i, depth) {
    const fen = fens[i];
    const g = new Chess(fen);
    const t = Coach.terminalAt(fens, moves, i);
    if (t) return Promise.resolve({ e: t, lines: [], pv: [], terminal: true });
    const white = g.turn() === 'w';
    return new Promise((res) => {
      const lines = [];
      this.wait = (l) => {
        if (l.startsWith('info') && l.includes(' pv ') && l.includes(' multipv ')) {
          const k = +l.match(/ multipv (\d+)/)[1];
          const sc = l.match(/ score (cp|mate) (-?\d+)/);
          if (!sc || / (upper|lower)bound/.test(l)) return;
          const v = +sc[2] * (white ? 1 : -1);
          const pv = l.split(' pv ')[1].split(' ');
          lines[k - 1] = { u: pv[0], e: sc[1] === 'cp' ? { cp: v } : { mate: v }, pv };
        } else if (l.startsWith('bestmove')) {
          this.wait = null;
          const ls = lines.filter(Boolean);
          res({ e: ls[0].e, lines: ls, pv: ls[0].pv });
        }
      };
      this.send(Coach.positionCmd(fens, moves, i));
      this.send('go depth ' + depth);
    });
  }
  quit() { this.send('quit'); }
}

const GAMES = [
  ['Scholar’s mate', 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#'],
  ['Legal’s mate', 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#'],
  ['Blackburne trap', 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#'],
  ['Beginner game', 'e4 e5 Qh5 Nc6 Bc4 g6 Qf3 Nf6 Nc3 Nd4 Qd3 d6 Nf3 Bg4 Nxd4 exd4 Qxd4 Bg7 Qd3 O-O h3 Be6 Bxe6 fxe6 O-O Nh5 Qc4 Qh4 Qxe6+ Kh8 Qg4 Qxg4 hxg4 Bxc3 dxc3 Nf6 f3 Nxg4 fxg4 Rxf1+ Kxf1'],
  ['Fried liver', 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+ Ke6 Nc3 Nb4 a3 Nxc2+ Kd1 Nxa1 Nxd5 Qh4 Nxc7+ Kd7 Qf7+ Qe7 Nxa8 Qxf7 Bxf7'],
  ['Ruy Lopez (clean)', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Na5 Bc2 c5 d4 Qc7']
];

(async () => {
  const depth = +(process.argv[2] || 14);
  const only = process.argv[3];
  const eng = new Engine();
  for (const [gi, [name, moves]] of GAMES.entries()) {
    if (only !== undefined && +only !== gi) continue;
    console.log('\n=== ' + name + ' ===');
    const g = new Chess();
    const sans = moves.split(' ');
    const fens = [g.fen()], us = [];
    for (const s of sans) { const m = g.move(s); if (!m) throw new Error(name + ': bad move ' + s); us.push(m.from + m.to + (m.promotion || '')); fens.push(g.fen()); }
    const an = [];
    for (let i = 0; i < fens.length; i++) an.push(await eng.analyse(fens, us, i, depth));
    let prev = null;
    const wps = an.map((a) => Coach.wpW(a.e)), accs = [];
    for (let i = 0; i < us.length; i++) {
      const c = Coach.classify({ fen: fens[i], u: us[i], A: an[i], B: an[i + 1], prev });
      const x = Coach.explain({ fen: fens[i], u: us[i], A: an[i], B: an[i + 1], cls: c.cls, isYou: i % 2 === 0, prev });
      accs.push(c.acc);
      const strip = (h) => h.replace(/<\/?b>/g, '');
      console.log((x.label + '          ').slice(0, 12) + (c.cls + '           ').slice(0, 11) + ' ' + (x.evals + '              ').slice(0, 14) + ' ' + strip(x.parts.join(' ')));
      const m = new Chess(fens[i]).move(Coach.mv(us[i]));
      prev = { cls: c.cls, loss: c.loss, san: m.san, to: m.to, captured: m.captured };
    }
    const aw = Coach.gameAccuracy(wps, accs, 'w', 'w'), ab = Coach.gameAccuracy(wps, accs, 'b', 'w');
    console.log('accuracy  White ' + (aw === null ? '-' : aw.toFixed(1)) + '  Black ' + (ab === null ? '-' : ab.toFixed(1)));
  }
  eng.quit();
})();
