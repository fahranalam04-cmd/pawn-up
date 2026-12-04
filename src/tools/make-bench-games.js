// Make beginner-like games for classify-bench.js (written to classify-games.json, so the bench is repeatable).
// Each side mostly plays one of Stockfish's top 3 moves (depth 8) and sometimes a random legal move, which gives
// the hanging pieces, missed tactics and cheap sacrifices of games against the low-rated bots.
// usage: node src/tools/make-bench-games.js [games=8] [plies=70]
const path = require('path'), fs = require('fs');
const { Chess } = require('../vendor/chess.min.js');
const Coach = require('../coach.js')(Chess);
const { PageEngine } = require('./sf-page.js');

const NG = +(process.argv[2] || 8), PL = +(process.argv[3] || 70);
let seed = 4242;
const rand = () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
(async () => {
  const eng = new PageEngine(Coach, null, { depth: 8, movetime: 0 });
  const out = [];
  for (let k = 0; k < NG; k++) {
    const g = new Chess();
    const moves = [];
    // the stronger side errs less: like a beginner against a weak bot
    const err = { w: k % 2 ? 0.12 : 0.22, b: k % 2 ? 0.22 : 0.12 };
    while (moves.length < PL && !g.game_over()) {
      const A = await eng.analyse(g.fen());
      const r = rand();
      let u;
      if (r < err[g.turn()]) { const ms = g.moves({ verbose: true }); u = Coach.uciOf(ms[Math.floor(rand() * ms.length)]); }
      else if (r < 0.75 || A.lines.length < 2) u = A.lines[0].u;
      else u = A.lines[1 + Math.floor(rand() * (A.lines.length - 1))].u;
      g.move(Coach.mv(u));
      moves.push(u);
    }
    out.push({ name: 'beginner game ' + (k + 1), moves });
    process.stderr.write('game ' + (k + 1) + ': ' + moves.length + ' plies\n');
  }
  eng.quit();
  fs.writeFileSync(path.join(__dirname, 'classify-games.json'), JSON.stringify(out, null, 0).replace(/\},\{/g, '},\n{'));
})();
