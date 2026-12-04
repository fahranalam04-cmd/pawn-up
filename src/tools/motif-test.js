// How often the coach's tactic detector spots the tactic Lichess tagged a puzzle with (first solving move only).
// usage: node src/tools/motif-test.js [sample=3000]
const { Chess } = require('../vendor/chess.min.js');
const Coach = require('../coach.js')(Chess);
// puzzles.json is the compact v3 format now; decode it back to [id, fen, moves, rating, themes] rows
const P = require('../puzzle.head.js').decode(require('../puzzles.json')).map((p) => [p.id, p.fen, p.moves.join(' '), p.rating, p.themes.join(' ')]);
const N = +(process.argv[2] || 3000);
const want = { fork: (f) => f.fork, pin: (f) => f.pin, skewer: (f) => f.skewer, discoveredAttack: (f) => f.discovered, doubleCheck: (f) => f.doubleCheck, mateIn1: (f) => f.mate, hangingPiece: (f) => f.captured && f.won >= 1 };
const stat = {}; const fp = {}; const ex = {};
let n = 0; const t0 = Date.now();
for (let i = 0; i < P.length && n < N; i += Math.floor(P.length / N)) {
  const [id, fen, moves, , themes] = P[i];
  const mv = moves.split(' ');
  const g = new Chess(fen); g.move(Coach.mv(mv[0]));
  const f = Coach.motifs(g.fen(), mv[1]);
  if (!f) continue; n++;
  const th = themes.split(' ');
  for (const [k, fn] of Object.entries(want)) {
    const tagged = th.includes(k), got = !!fn(f);
    stat[k] = stat[k] || { tagged: 0, hit: 0, flagged: 0 };
    if (tagged) { stat[k].tagged++; if (got) stat[k].hit++; else (ex[k] = ex[k] || []).push(id); }
    if (got) { stat[k].flagged++; if (!tagged) fp[k] = (fp[k] || 0) + 1; }
  }
}
console.log('puzzles', n, 'ms/puzzle', ((Date.now() - t0) / n).toFixed(1));
for (const [k, s] of Object.entries(stat)) console.log(k.padEnd(18), 'tagged', String(s.tagged).padStart(4), ' found', ((100 * s.hit / Math.max(1, s.tagged)).toFixed(0) + '%').padStart(4), ' flagged on untagged', fp[k] || 0, ' misses e.g.', (ex[k] || []).slice(0, 4).join(' '));
