// Census of the Lichess puzzle DB by 100-point rating bucket, to size difficulty tiers (docs/research/tiers.md).
// usage: node src/tools/tier-census.js [lichess_db_puzzle.csv.zst] [out=docs/research/tier-census.json]
// Streams the pzstd file one frame at a time (same approach as make-puzzles.js). Counts only, so memory stays small.
// strict  = RD<=90, plays>=500, pop>=85      relaxed = RD<=90, plays>=300, pop>=70
// Theme shares use the strict subset; the special-flag shares are also given for the relaxed subset.
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const src = args[0] || path.join(__dirname, '..', '..', 'data', 'lichess_db_puzzle.csv.zst');
const out = args[1] || path.join(__dirname, '..', '..', 'docs', 'research', 'tier-census.json');

const FLAGS = {
  quietMove: (t) => t.has('quietMove'), defensiveMove: (t) => t.has('defensiveMove'), zugzwang: (t) => t.has('zugzwang'),
  sacrifice: (t) => t.has('sacrifice'), intermezzo: (t) => t.has('intermezzo'),
  longOrVeryLong: (t) => t.has('long') || t.has('veryLong'), veryLong: (t) => t.has('veryLong'),
  mateIn3plus: (t) => t.has('mateIn3') || t.has('mateIn4') || t.has('mateIn5'),
  mateIn4plus: (t) => t.has('mateIn4') || t.has('mateIn5'),
  endgame: (t) => t.has('endgame'), equality: (t) => t.has('equality'), underPromotion: (t) => t.has('underPromotion'),
  master: (t) => t.has('master') || t.has('masterVsMaster') || t.has('superGM'),
};
const mk = () => ({ total: 0, moves: {}, flags: {}, themes: {} });
const B = new Map();           // bucket -> { total, strict: mk(), relaxed: mk() }
let rows = 0, minR = 1e9, maxR = -1;

function add(s, t, nm) {
  s.total++;
  const k = nm >= 5 ? '5+' : String(nm);
  s.moves[k] = (s.moves[k] || 0) + 1;
  const m = Math.min(nm, 30); s.exact = s.exact || {}; s.exact[m] = (s.exact[m] || 0) + 1;
  for (const f in FLAGS) if (FLAGS[f](t)) s.flags[f] = (s.flags[f] || 0) + 1;
  for (const x of t) s.themes[x] = (s.themes[x] || 0) + 1;
}
function onRow(line) {
  const c = line.split(',');
  if (c.length < 9 || c[0] === 'PuzzleId') return;
  rows++;
  const r = +c[3], rd = +c[4], pop = +c[5], plays = +c[6];
  if (!(r >= 0)) return;
  const b = Math.floor(r / 100) * 100;
  if (r < minR) minR = r; if (r > maxR) maxR = r;
  let x = B.get(b); if (!x) B.set(b, x = { total: 0, strict: mk(), relaxed: mk() });
  x.total++;
  if (rd > 90) return;
  const rel = plays >= 300 && pop >= 70, str = plays >= 500 && pop >= 85;
  if (!rel) return;
  const t = new Set(c[7].split(' ')), nm = Math.ceil((c[2].split(' ').length - 1) / 2);
  add(x.relaxed, t, nm);
  if (str) add(x.strict, t, nm);
}
function stream(file) {
  const fd = fs.openSync(file, 'r'), size = fs.fstatSync(fd).size, head = Buffer.alloc(12);
  let pos = 0, rest = '', frames = 0;
  while (pos < size) {
    fs.readSync(fd, head, 0, 8, pos);
    const magic = head.readUInt32LE(0), len = head.readUInt32LE(4);
    if ((magic & 0xfffffff0) === 0x184d2a50) {
      if (len === 4) {
        fs.readSync(fd, head, 8, 4, pos + 8);
        const n = head.readUInt32LE(8), nm = Buffer.alloc(4); fs.readSync(fd, nm, 0, 4, pos + 12);
        if (nm.readUInt32LE(0) === 0xfd2fb528) {
          const buf = Buffer.allocUnsafe(n); fs.readSync(fd, buf, 0, n, pos + 12);
          const lines = (rest + zlib.zstdDecompressSync(buf).toString('latin1')).split('\n');
          rest = lines.pop();
          for (const l of lines) onRow(l);
          if (++frames % 5 === 0) process.stdout.write('.');
          pos += 12 + n; continue;
        }
      }
      pos += 8 + len; continue;
    }
    throw new Error('unexpected data at byte ' + pos);
  }
  if (rest) onRow(rest);
  fs.closeSync(fd);
  console.log('\nframes', frames);
}

const t0 = Date.now();
stream(src);
console.log('rows', rows, 'rating', minR + '-' + maxR, ((Date.now() - t0) / 1000).toFixed(1) + 's');

// top 25 themes by strict count overall, excluding pure metadata-free noise (kept as-is; the reader can ignore length tags)
const all = {};
for (const x of B.values()) for (const k in x.strict.themes) all[k] = (all[k] || 0) + x.strict.themes[k];
const TOP = Object.entries(all).sort((a, b) => b[1] - a[1]).slice(0, 25).map((e) => e[0]);
const median = (ex, n) => { let s = 0; for (const k of Object.keys(ex).map(Number).sort((a, b) => a - b)) { s += ex[k]; if (s >= n / 2) return k; } return 0; };
const pct = (n, d) => d ? +(100 * (n || 0) / d).toFixed(1) : 0;
const sum = (ex) => { let s = 0, n = 0; for (const k in ex) { s += k * ex[k]; n += ex[k]; } return n ? +(s / n).toFixed(2) : 0; };
function summarize(s) {
  const o = { total: s.total, moves: {}, medianSolverMoves: median(s.exact || {}, s.total), meanSolverMoves: sum(s.exact || {}), flagsPct: {}, flagsCount: s.flags };
  for (const k of ['1', '2', '3', '4', '5+']) o.moves[k] = pct(s.moves[k], s.total);
  for (const f in FLAGS) o.flagsPct[f] = pct(s.flags[f], s.total);
  return o;
}
const result = { generated: new Date().toISOString(), source: path.basename(src), rows, minRating: minR, maxRating: maxR,
  definitions: { strict: 'RD<=90, plays>=500, pop>=85', relaxed: 'RD<=90, plays>=300, pop>=70 (superset of strict)', solverMoves: 'ceil((moves-1)/2)' },
  topThemes: TOP, buckets: {} };
for (const b of [...B.keys()].sort((a, b) => a - b)) {
  const x = B.get(b);
  const o = { total: x.total, strict: summarize(x.strict), relaxed: summarize(x.relaxed), strictThemePct: {} };
  for (const k of TOP) o.strictThemePct[k] = pct(x.strict.themes[k], x.strict.total);
  result.buckets[b] = o;
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(result, null, 1));

const P = (v, w) => String(v).padStart(w);
console.log('\nbucket   total  strict relaxed | medSM | solver moves % (strict) 1/2/3/4/5+ | quiet def zug sac inter long mate3+ end equal master (% strict)');
for (const b of Object.keys(result.buckets)) {
  const o = result.buckets[b], s = o.strict, f = s.flagsPct;
  console.log(P(b, 5) + P(o.total, 8) + P(s.total, 8) + P(o.relaxed.total, 8) + ' |' + P(s.medianSolverMoves, 4) + ' | ' +
    ['1', '2', '3', '4', '5+'].map((k) => P(s.moves[k], 5)).join('') + ' |' +
    [f.quietMove, f.defensiveMove, f.zugzwang, f.sacrifice, f.intermezzo, f.longOrVeryLong, f.mateIn3plus, f.endgame, f.equality, f.master].map((v) => P(v, 5)).join(''));
}
console.log('wrote', out);
