// Build src/puzzles.json from the Lichess puzzle database (CC0), stratified for a beginner (docs/DESIGN.md, M2) and, above
// 1500, for the difficulty ladder (docs/research/tiers.md).
// usage: node src/tools/make-puzzles.js [lichess_db_puzzle.csv.zst] [out=src/puzzles.json] [--census] [--exclude <manifest.jsonl>]
//   default input: data/lichess_db_puzzle.csv.zst in the repo (gitignored)
//   --exclude: a JSONL manifest of {id, ok, ...} lines (the Stockfish verifier's output); ids with "ok":false are skipped
//
// - Streams the file: it is pzstd/"seekable" zstd, i.e. many independent frames, each preceded by a 12-byte skippable
//   frame holding its compressed size. One frame (~9 MB in, ~32 MB out) is in memory at a time.
// - Below 1500: one random reservoir per cell (100-point rating bucket x phase x tactic type) and per quality tier, then
//   each bucket's quota is filled by phase targets (opening 20 / middlegame 50 / endgame 25 / pawn endgame 5) and
//   tactic-type targets (the same shares the picker uses), moving any shortfall to cells that have spare puzzles.
// - 1500 and up (the harder tiers): one uniform reservoir per bucket, so phases and tactic types come in their natural
//   proportions (the hard tiers get their difficulty from quiet, defensive and long lines; beginner shares would cut those).
// - Every id in the previous src/puzzles.json that still passes the filters is kept (saved progress refers to them), and
//   buckets below 1500 are frozen: nothing is added there unless an id is excluded, so the beginner set never drifts.
// - Output: { v:3, t:[theme names], p:[[id, fen, uciMoves, rating, themeCodes, gameId]] } (see decode() in puzzle.head.js).
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const PZ = require('../puzzle.head.js');
const argv = process.argv.slice(2), args = [];
let EXCLUDE_FILE = null;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--exclude') EXCLUDE_FILE = argv[++i];
  else if (!argv[i].startsWith('--')) args.push(argv[i]);
}
const CENSUS = argv.includes('--census');
const SRC = args[0] || path.join(__dirname, '..', '..', 'data', 'lichess_db_puzzle.csv.zst');
const out = args[1] || path.join(__dirname, '..', 'puzzles.json');

// ---------- targets ----------
// puzzles per 100-point bucket: weighted to 400-1200 (the user is ~400 and needs room to grow); 1500 and up fill the
// difficulty ladder (docs/research/tiers.md section 1: Advanced ~2,150, Expert ~2,250, Master ~2,200, Grandmaster
// ~2,000, Super-GM ~400). The 2800 and 2900 buckets are small because Lichess has few well-played puzzles up there.
const QUOTA = { 300: 400, 400: 1500, 500: 1500, 600: 1500, 700: 1450, 800: 1350, 900: 1300, 1000: 1250, 1100: 1150,
  1200: 900, 1300: 700, 1400: 550, 1500: 750, 1600: 700, 1700: 700, 1800: 750, 1900: 750, 2000: 750,
  2100: 750, 2200: 750, 2300: 700, 2400: 700, 2500: 700, 2600: 600, 2700: 300, 2800: 85, 2900: 15 };
const BUCKETS = Object.keys(QUOTA).map(Number);
// below this the selection is frozen to the previous file and reject() behaves exactly as it always has
const HIGH_FROM = 1500;
const PHASES = ['opening', 'middlegame', 'endgame', 'pawn'];
const CATK = PZ.CATS.map((c) => c[0]);
function catShare(c, b) {
  if (c === 'mate3' && b < 800) return 0;
  if (c === 'zugzwang') return b >= 1200 ? 0.005 : 0;
  return PZ.CAT_T[c];
}
// themes kept in the file: tactics, mate patterns, phase, length and endgame types
const KEEP = [...PZ.TACTIC, 'opening', 'middlegame', 'endgame', 'oneMove', 'short', 'long', 'veryLong',
  'rookEndgame', 'pawnEndgame', 'bishopEndgame', 'knightEndgame', 'queenEndgame', 'queenRookEndgame', 'castling', 'enPassant', 'underPromotion'];
if (KEEP.length > PZ.ALPHA.length) throw new Error('too many themes for the code alphabet');
const CODE = Object.fromEntries(KEEP.map((t, i) => [t, PZ.ALPHA[i]]));

// beginner-hostile themes (research/puzzles.md section 4)
const HOSTILE = new Set(['zugzwang', 'equality', 'enPassant', 'underPromotion', 'castling', 'bishopEndgame', 'knightEndgame', 'queenRookEndgame', 'mateIn4', 'mateIn5', 'veryLong']);
const ADVANCED = new Set(['quiet', 'interference', 'intermezzo', 'xray', 'defence', 'sacrifice', 'zugzwang']);
const META = new Set(['opening', 'middlegame', 'endgame', 'oneMove', 'short', 'long', 'veryLong', 'advantage', 'crushing', 'mate', 'master', 'masterVsMaster', 'superGM']);
// The beginner filter, unchanged (src/tools/tiers-test.js checks it against a verbatim copy). Used below HIGH_FROM.
function rejectLow(r, t, plies, cat) {
  // solver plies = moves after the opponent's setup move (your moves and the replies): at most 6 under 700, 8 above
  if (plies > (r < 700 ? 6 : 8)) return 'length';
  if (t.includes('underPromotion') || t.includes('mateIn5')) return 'hostile';
  if (r < 800 && (t.includes('mateIn3') || t.includes('veryLong'))) return 'hostile';
  if (r < 1000 && t.some((x) => HOSTILE.has(x))) return 'hostile';
  // above that, drop only puzzles whose themes are all beginner-hostile ones
  const real = t.filter((x) => !META.has(x));
  if (real.length && real.every((x) => HOSTILE.has(x))) return 'hostile';
  if (r < 700 && ADVANCED.has(cat) && !(t.includes('oneMove') || t.includes('short'))) return 'advanced';
  return null;
}
// The harder tiers (docs/research/tiers.md section 3). Difficulty up here comes from quiet, defensive and zugzwang key
// moves and long lines, not from longer mates, so each band raises the length cap and lets more "hostile" themes in.
// plies = max solver plies (2M-1 for M solver moves); allow = themes no longer counted as hostile;
// hostile = replaces the hostile set outright; relaxed = top band also takes plays >= 300 (quality tier 2).
const HIGH_BANDS = [
  { from: 1500, plies: 9, allow: ['veryLong', 'mateIn4', 'zugzwang'] },
  { from: 1800, plies: 11, allow: ['veryLong', 'mateIn4', 'mateIn5', 'zugzwang', 'bishopEndgame', 'knightEndgame', 'queenRookEndgame'] },
  { from: 2100, plies: 13, allow: ['veryLong', 'mateIn4', 'mateIn5', 'zugzwang', 'bishopEndgame', 'knightEndgame', 'queenRookEndgame'] },
  { from: 2400, plies: 15, hostile: ['enPassant', 'castling'] },
  { from: 2700, plies: 17, hostile: [], relaxed: true }
];
for (const h of HIGH_BANDS) h.set = h.hostile ? new Set(h.hostile) : new Set([...HOSTILE].filter((x) => !h.allow.includes(x)));
const bandOf = (r) => HIGH_BANDS.reduce((a, h) => (r >= h.from ? h : a), null);
function rejectHigh(r, t, plies) {
  const h = bandOf(r);
  if (plies > h.plies) return 'length';
  // under-promotions stay out until the Grandmaster band (about 0.1% of puzzles, tiers.md); equality never passes quality
  if (h.set.has('underPromotion') && t.includes('underPromotion')) return 'hostile';
  if (h.set.has('mateIn5') && t.includes('mateIn5')) return 'hostile';
  const real = t.filter((x) => !META.has(x));
  if (real.length && real.every((x) => h.set.has(x))) return 'hostile';
  return null;
}
// why a row is out (null = it passes the content filters; quality tiers are decided separately)
const reject = (r, t, plies, cat) => (r < HIGH_FROM ? rejectLow(r, t, plies, cat) : rejectHigh(r, t, plies));
// quality tiers: 1 = RD <= 90, plays >= 500, popularity >= 85; 2 = the same with popularity >= 70 (for thin cells);
// 3 = under 700 only, RD <= 110 and plays >= 300 (popularity >= 70). Lichess has very few well-played puzzles under 700
// (about 700 strict ones in 400-499, nearly all mates in an endgame), so without tier 3 the beginner window can't be balanced.
// v23's tool used the same relaxation for its lowest band. 2700+ (Super-GM) takes the relaxed set as tier 2
// (RD <= 90, plays >= 300, popularity >= 70): only ~3,700 strict puzzles exist up there (tiers.md section 1).
const tierOf = (rd, pop, plays, r) => (rd <= 90 && plays >= 500 && pop >= 85 ? 1 : rd <= 90 && plays >= 500 && pop >= 70 ? 2
  : r < 700 && rd <= 110 && plays >= 300 && pop >= 70 ? 3 : r >= 2700 && rd <= 90 && plays >= 300 && pop >= 70 ? 2 : 0);

if (require.main !== module) {
  // src/tools/tiers-test.js checks the filters without reading the database
  module.exports = { QUOTA, HIGH_FROM, HIGH_BANDS, rejectLow, rejectHigh, reject, tierOf, KEEP };
  return;
}

// ---------- excluded ids (Stockfish verifier manifest) ----------
const EXCL = new Set();
if (EXCLUDE_FILE) {
  for (const line of fs.readFileSync(EXCLUDE_FILE, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    let o = null;
    try { o = JSON.parse(line); } catch (e) { console.warn('skipping a bad manifest line:', line.slice(0, 80)); continue; }
    if (o && o.ok === false && typeof o.id === 'string') EXCL.add(o.id);
  }
  console.log('excluding', EXCL.size, 'ids marked "ok":false in', EXCLUDE_FILE);
}
if (!fs.existsSync(SRC)) { console.error('no puzzle database at ' + SRC + ' (download lichess_db_puzzle.csv.zst into data/)'); process.exit(1); }

// ---------- old ids ----------
const OLD = new Set();
const excludedIn = {};   // bucket -> previous puzzles dropped by --exclude (frozen buckets refill exactly that many)
try {
  const prev = JSON.parse(fs.readFileSync(out, 'utf8'));
  (Array.isArray(prev) ? prev : prev.p).forEach((p) => {
    if (EXCL.has(p[0])) { const b = Math.floor(p[3] / 100) * 100; excludedIn[b] = (excludedIn[b] || 0) + 1; return; }
    OLD.add(p[0]);
  });
} catch (e) { console.warn('no previous puzzles.json, starting fresh'); }

// ---------- reservoirs ----------
let seed = 20261204;
const rnd = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const cellTarget = (b, ph, c) => QUOTA[b] * PZ.PHASE_T[ph] * catShare(c, b) / CATK.reduce((s, k) => s + catShare(k, b), 0);
const cells = new Map();   // key -> { b, ph, c, old: [], t1: {n, items}, t2: {n, items}, supply: [0,0] }
const cellOf = (b, ph, c) => {
  const k = b + '|' + ph + '|' + c;
  let x = cells.get(k);
  if (!x) {
    // generous, so thin buckets can move a phase's spare quota onto the cells that do have puzzles
    const cap = Math.max(60, Math.ceil(cellTarget(b, ph, c) * 5));
    cells.set(k, x = { b, ph, c, cap, old: [], t1: { n: 0, items: [] }, t2: { n: 0, items: [] }, t3: { n: 0, items: [] } });
  }
  return x;
};
const keep = (res, item, cap) => {
  res.n++;
  if (res.items.length < cap) res.items.push(item);
  else { const j = Math.floor(rnd() * res.n); if (j < cap) res.items[j] = item; }
};
// 1500 and up: one uniform reservoir per bucket and quality tier (a uniform sample keeps the natural mix of phases and
// tactic types; the allocation below takes its shares from it)
const hiRes = {};
const HI_CAP = (b) => 4 * QUOTA[b];
const stats = { rows: 0, range: 0, excluded: 0, quality: 0, length: 0, hostile: 0, advanced: 0, t1: 0, t2: 0, t3: 0, oldSeen: 0, oldOk: 0 };
const rawPhase = {};  // supply by bucket x phase in tier 1+2, for the report

function onRow(line) {
  const c = line.split(',');
  if (c.length < 9 || c[0] === 'PuzzleId') return;
  stats.rows++;
  if (EXCL.has(c[0])) { stats.excluded++; return; }
  const r = +c[3];
  const b = Math.floor(r / 100) * 100;
  const isOld = OLD.has(c[0]);
  if (isOld) stats.oldSeen++;
  if (!(b in QUOTA)) { stats.range++; return; }
  const tier = tierOf(+c[4], +c[5], +c[6], r);
  if (!tier) { stats.quality++; return; }
  const t = c[7].split(' ');
  const mv = c[2].split(' ');
  const cat = PZ.catOf(t);
  const why = reject(r, t, mv.length - 1, cat);
  if (why) { stats[why]++; return; }
  const ph = PZ.phaseOf(t);
  stats['t' + tier]++;
  rawPhase[b + '|' + ph] = (rawPhase[b + '|' + ph] || 0) + 1;
  const m = /lichess\.org\/([A-Za-z0-9]{8})(\/(white|black)#(\d+))?/.exec(c[8]);
  const fen = c[1], f = fen.split(' ');
  let game = m ? m[1] : '';
  // check that the colour and ply really follow from the FEN; keep the long form when they don't
  if (m && m[2]) {
    const want = (f[1] === 'w' ? 'white' : 'black') + '#' + (2 * (+f[5] - 1) + (f[1] === 'b' ? 1 : 0) + 1);
    if (m[3] + '#' + m[4] !== want) game = m[1] + '/' + m[3] + '#' + m[4];
  }
  const codes = t.filter((x) => CODE[x]).map((x) => CODE[x]).join('');
  const item = [c[0], fen, c[2], r, codes, game];
  // previous ids (any quality tier) are kept as they are: see "pinned" in the allocation
  if (isOld) { stats.oldOk++; cellOf(b, ph, cat).old.push(item); return; }
  if (b >= HIGH_FROM) {
    const res = hiRes[b] || (hiRes[b] = { t1: { n: 0, items: [] }, t2: { n: 0, items: [] }, t3: { n: 0, items: [] } });
    keep(res['t' + tier], { it: item, ph, cat }, HI_CAP(b));
    return;
  }
  const cell = cellOf(b, ph, cat);
  keep(cell['t' + tier], item, cell.cap);
}

// ---------- streaming the .zst ----------
function stream(file) {
  const fd = fs.openSync(file, 'r');
  const size = fs.fstatSync(fd).size;
  const head = Buffer.alloc(12);
  let pos = 0, rest = '', frames = 0;
  while (pos < size) {
    fs.readSync(fd, head, 0, 8, pos);
    const magic = head.readUInt32LE(0), len = head.readUInt32LE(4);
    if ((magic & 0xfffffff0) === 0x184d2a50) {
      // pzstd header: a 4-byte skippable payload with the size of the zstd frame that follows
      if (len === 4) {
        fs.readSync(fd, head, 8, 4, pos + 8);
        const n = head.readUInt32LE(8);
        const nextMagic = Buffer.alloc(4); fs.readSync(fd, nextMagic, 0, 4, pos + 12);
        if (nextMagic.readUInt32LE(0) === 0xfd2fb528) {
          const buf = Buffer.allocUnsafe(n);
          fs.readSync(fd, buf, 0, n, pos + 12);
          const text = rest + zlib.zstdDecompressSync(buf).toString('latin1');
          const lines = text.split('\n');
          rest = lines.pop();
          for (const l of lines) onRow(l);
          frames++;
          if (frames % 5 === 0) process.stdout.write('.');
          pos += 12 + n;
          continue;
        }
      }
      pos += 8 + len;   // any other skippable frame (seek table)
      continue;
    }
    throw new Error('unexpected data at byte ' + pos + ' (magic ' + magic.toString(16) + ')');
  }
  if (rest) onRow(rest);
  fs.closeSync(fd);
  console.log('\nframes', frames);
}

const t0 = Date.now();
stream(SRC);
console.log('read', stats.rows, 'rows in', ((Date.now() - t0) / 1000).toFixed(1) + 's', JSON.stringify(stats));

if (CENSUS) {
  // supply by bucket x phase (tiers 1+2 after filters)
  console.log('bucket ' + PHASES.map((p) => p.padStart(11)).join(''));
  for (const b of BUCKETS) console.log(String(b).padEnd(7) + PHASES.map((p) => String(rawPhase[b + '|' + p] || 0).padStart(11)).join(''));
}

// ---------- allocation ----------
const usedGames = new Set(), usedPos = new Set(), chosen = [];
let dupes = 0;
// Two puzzles are the same if they start from the same position (board, side, castling, en passant; not the move
// counters) or if the position you are shown after the opponent's move is the same.
const { Chess } = require('../vendor/chess.min.js');
function posKeys(it) {
  const g = new Chess(it[1]), u = it[2].split(' ')[0];
  g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' });
  return ['s:' + it[1].split(' ').slice(0, 4).join(' '), 'a:' + g.fen().split(' ').slice(0, 4).join(' ')];
}
const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const tierCount = { old: 0, 1: 0, 2: 0, 3: 0 };
const gameKey = (g) => g.slice(0, 8);
// water-fill `total` over entries {w, cap}; returns allocations
function fill(total, entries) {
  const alloc = entries.map(() => 0);
  let left = total;
  for (let guard = 0; left > 0.5 && guard < 50; guard++) {
    const open = entries.map((e, i) => i).filter((i) => entries[i].cap - alloc[i] > 0.5);
    if (!open.length) break;
    let W = open.reduce((s, i) => s + entries[i].w, 0);
    const useW = W > 0;
    if (!useW) W = open.length;
    let moved = 0;
    for (const i of open) {
      const want = left * (useW ? entries[i].w : 1) / W;
      const add = Math.min(want, entries[i].cap - alloc[i]);
      alloc[i] += add; moved += add;
    }
    left -= moved;
    if (moved < 0.01) break;
  }
  return alloc;
}
// 1500 and up: move each bucket's uniform reservoir into its cells; the counts give the bucket's natural shares
const hiShare = {};   // bucket -> { ph: {phase: n}, pc: {'phase|cat': n} }
for (const b of BUCKETS) {
  if (b < HIGH_FROM || !hiRes[b]) continue;
  const relaxed = bandOf(b).relaxed, sh = hiShare[b] = { ph: {}, pc: {} };
  for (const k of ['t1', 't2', 't3']) {
    for (const x of hiRes[b][k].items) {
      cellOf(b, x.ph, x.cat)[k].items.push(x.it);
      if (k === 't1' || relaxed) { sh.ph[x.ph] = (sh.ph[x.ph] || 0) + 1; sh.pc[x.ph + '|' + x.cat] = (sh.pc[x.ph + '|' + x.cat] || 0) + 1; }
    }
  }
}
const phaseW = (b, ph) => (b < HIGH_FROM || !hiShare[b] ? PZ.PHASE_T[ph] : hiShare[b].ph[ph] || 0);
const catW = (b, ph, c) => (b < HIGH_FROM || !hiShare[b] ? catShare(c, b) : hiShare[b].pc[ph + '|' + c] || 0);

const report = [];
let fromOld = 0;
const got = Object.fromEntries(BUCKETS.map((b) => [b, { total: 0, pinned: 0, phase: {}, cat: {} }]));
// take one puzzle if its game and position are new
function take(it, b, ph, c, src) {
  if (it[5] && usedGames.has(gameKey(it[5]))) return false;
  // the same position and solution can appear under two ids (different games): keep one
  const pk = posKeys(it);
  if (pk.some((k) => usedPos.has(k))) { dupes++; return false; }
  pk.forEach((k) => usedPos.add(k));
  if (it[5]) usedGames.add(gameKey(it[5]));
  chosen.push(it);
  if (OLD.has(it[0])) fromOld++;
  tierCount[src]++;
  const g = got[b];
  g.total++; g.phase[ph] = (g.phase[ph] || 0) + 1; g.cat[c] = (g.cat[c] || 0) + 1;
  return true;
}
// Pinned: every previous id that still passes the filters, in every bucket, before anything new (so a new puzzle can
// never push an old one out by sharing its game or position).
const lostOld = [];
for (const b of BUCKETS) for (const ph of PHASES) for (const c of CATK) {
  const cell = cells.get(b + '|' + ph + '|' + c);
  if (!cell) continue;
  cell.taken = 0;
  for (const it of cell.old) { if (take(it, b, ph, c, 'old')) { cell.taken++; got[b].pinned++; } else lostOld.push(it[0]); }
}
for (const b of BUCKETS) {
  // Frozen (below HIGH_FROM, with a previous file): only replace puzzles that --exclude removed. Otherwise fill the quota.
  const frozen = OLD.size > 0 && b < HIGH_FROM;
  const total = frozen ? got[b].total + (excludedIn[b] || 0) : Math.max(QUOTA[b], got[b].total);
  let left = total - got[b].total;
  if (left > 0) {
    // per phase: the cells, what they already hold (pinned) and the new candidates (tier 1, then 2, then 3)
    const byPhase = PHASES.map((ph) => CATK.map((c) => {
      const cell = cells.get(b + '|' + ph + '|' + c);
      const list = cell ? [].concat(...[1, 2, 3].map((k) => shuffle(cell['t' + k].items.slice()).map((it) => [it, k]))) : [];
      const taken = cell ? cell.taken : 0;
      return { c, list, taken, cap: list.length + taken, w: catW(b, ph, c) };
    }));
    // phase quotas first (spare capacity of a full phase goes to the others), then tactic types within each phase
    const phaseAlloc = fill(total, PHASES.map((ph, i) => ({ w: phaseW(b, ph), cap: byPhase[i].reduce((s, e) => s + e.cap, 0) })));
    const takeFrom = (e, ph, n) => {
      while (n > 0 && left > 0 && e.list.length) {
        const [it, k] = e.list.shift();
        if (take(it, b, ph, e.c, k)) { n--; left--; e.taken++; }
      }
      return n;
    };
    PHASES.forEach((ph, i) => {
      const entries = byPhase[i];
      // a cell with no target (e.g. zugzwang under 1200) only gets used when nothing else is left
      const alloc = fill(Math.round(phaseAlloc[i]), entries.map((e) => ({ w: e.w, cap: e.w > 0 ? e.cap : 0 })));
      const extra = Math.round(phaseAlloc[i]) - Math.round(alloc.reduce((s, x) => s + x, 0));
      if (extra > 0) { const a2 = fill(extra, entries.map((e) => ({ w: 1, cap: e.w > 0 ? 0 : e.cap }))); a2.forEach((x, j) => { alloc[j] += x; }); }
      // a cell's target counts what it already holds; one per game; spill any shortfall to the next cell
      let carry = 0;
      const order = entries.map((e, j) => j).sort((x, y) => alloc[y] - alloc[x]);
      for (const j of order.concat(order)) {
        const e = entries[j];
        carry = takeFrom(e, ph, Math.max(0, Math.round(alloc[j]) - e.taken) + carry);
        alloc[j] = 0;
      }
    });
    // pinned cells over their share can leave the bucket short: top up from whatever is left
    for (const [i, ph] of PHASES.entries()) for (const e of byPhase[i]) takeFrom(e, ph, left);
  }
  report.push([b, got[b]]);
}
if (lostOld.length) console.warn('previous ids dropped as duplicates:', lostOld.length, lostOld.slice(0, 10).join(' '));

chosen.sort((a, b) => a[3] - b[3] || (a[0] < b[0] ? -1 : 1));
const json = JSON.stringify({ v: 3, t: KEEP, p: chosen });
fs.writeFileSync(out, json);

// ---------- summary ----------
const pct = (n, d) => (d ? (100 * n / d).toFixed(0) : '0').padStart(3) + '%';
const top = (o, d, k) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, k).map(([c, n]) => c + ' ' + (100 * n / d).toFixed(0)).join(', ');
console.log('\nbucket   n   open  mid  end pawn | top tactic types (%)');
const all = { total: 0, phase: {}, cat: {} };
for (const [b, g] of report) {
  console.log(String(b).padEnd(6) + String(g.total).padStart(5) + ' ' + PHASES.map((p) => pct(g.phase[p] || 0, g.total)).join(' ') + ' | ' + top(g.cat, g.total, 6));
  all.total += g.total;
  for (const p in g.phase) all.phase[p] = (all.phase[p] || 0) + g.phase[p];
  for (const c in g.cat) all.cat[c] = (all.cat[c] || 0) + g.cat[c];
}
console.log('all   ' + String(all.total).padStart(5) + ' ' + PHASES.map((p) => pct(all.phase[p] || 0, all.total)).join(' '));
console.log('tactic types (all):', top(all.cat, all.total, 30));
const win = report.filter(([b]) => b >= 400 && b < 600);
const wt = win.reduce((s, [, g]) => s + g.total, 0);
console.log('400-599:', wt, 'puzzles;', PHASES.map((p) => p + ' ' + pct(win.reduce((s, [, g]) => s + (g.phase[p] || 0), 0), wt).trim()).join(', '));
console.log('old ids kept', fromOld, 'of', OLD.size, '· by tier', JSON.stringify(tierCount), '· games unique', usedGames.size, '· duplicate positions skipped', dupes);
console.log('wrote', chosen.length, 'puzzles,', (json.length / 1e6).toFixed(2) + 'MB ->', out);

// per difficulty tier (src/tiers.json): what the tier holds, against docs/research/tiers.md section 2
const TIERS = require('../tiers.json');
console.log('\ntier          band        n   bytes/pz  solver moves  veryLong quiet defensive zugzwang mate3+ endgame');
TIERS.forEach((T, i) => {
  const lo = i === 0 ? -1e9 : T.min, hi = i === TIERS.length - 1 ? 1e9 : T.max;
  const L = chosen.filter((p) => p[3] >= lo && p[3] <= hi);
  const has = (code) => L.filter((p) => p[4].includes(CODE[code])).length;
  const bytes = L.reduce((s, p) => s + JSON.stringify(p).length + 1, 0);
  const sm = L.reduce((s, p) => s + Math.ceil((p[2].split(' ').length - 1) / 2), 0);
  console.log(T.name.padEnd(13) + (T.min + '-' + T.max).padEnd(10) + String(L.length).padStart(6) + String(L.length ? (bytes / L.length).toFixed(0) : 0).padStart(9) +
    String(L.length ? (sm / L.length).toFixed(2) : 0).padStart(13) + '  ' + ['veryLong', 'quietMove', 'defensiveMove', 'zugzwang'].map((k) => pct(has(k), L.length)).join('  ') +
    '  ' + pct(L.filter((p) => ['mateIn3', 'mateIn4', 'mateIn5'].some((k) => p[4].includes(CODE[k]))).length, L.length) + '  ' + pct(has('endgame'), L.length));
});
