// Build src/puzzles.json from the Lichess puzzle database (CC0), stratified for a beginner (docs/DESIGN.md, M2).
// usage: node src/tools/make-puzzles.js [lichess_db_puzzle.csv.zst] [out=src/puzzles.json] [--census]
//
// - Streams the file: it is pzstd/"seekable" zstd, i.e. many independent frames, each preceded by a 12-byte skippable
//   frame holding its compressed size. One frame (~9 MB in, ~32 MB out) is in memory at a time.
// - One pass keeps a random reservoir per cell (100-point rating bucket x phase x tactic type) and per quality tier, then
//   fills each bucket's quota by phase targets (opening 20 / middlegame 50 / endgame 25 / pawn endgame 5) and tactic-type
//   targets (the same shares the picker uses), moving any shortfall to cells that have spare puzzles.
// - Ids from the previous src/puzzles.json are taken first when they still pass the filters (saved progress refers to them).
// - Output: { v:3, t:[theme names], p:[[id, fen, uciMoves, rating, themeCodes, gameId]] } (see decode() in puzzle.head.js).
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const PZ = require('../puzzle.head.js');
const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const CENSUS = process.argv.includes('--census');
const src = args[0] || path.join(__dirname, '..', '..', '..', '..', '..', 'data', 'lichess_db_puzzle.csv.zst');
const out = args[1] || path.join(__dirname, '..', 'puzzles.json');
const SRC = fs.existsSync(src) ? src : 'C:\\Users\\Fahran\\projects\\pawn-up\\data\\lichess_db_puzzle.csv.zst';

// ---------- targets ----------
// puzzles per 100-point bucket: weighted to 400-1200 (the user is ~400 and needs room to grow)
const QUOTA = { 300: 400, 400: 1500, 500: 1500, 600: 1500, 700: 1450, 800: 1350, 900: 1300, 1000: 1250, 1100: 1150,
  1200: 900, 1300: 700, 1400: 550, 1500: 450, 1600: 400, 1700: 300, 1800: 250, 1900: 200 };
const BUCKETS = Object.keys(QUOTA).map(Number);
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
// why a row is out (null = it passes the content filters; quality tiers are decided separately)
function reject(r, t, plies, cat) {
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
// quality tiers: 1 = RD <= 90, plays >= 500, popularity >= 85; 2 = the same with popularity >= 70 (for thin cells);
// 3 = under 700 only, RD <= 110 and plays >= 300 (popularity >= 70). Lichess has very few well-played puzzles under 700
// (about 700 strict ones in 400-499, nearly all mates in an endgame), so without tier 3 the beginner window can't be balanced.
// v23's tool used the same relaxation for its lowest band.
const tierOf = (rd, pop, plays, r) => (rd <= 90 && plays >= 500 && pop >= 85 ? 1 : rd <= 90 && plays >= 500 && pop >= 70 ? 2
  : r < 700 && rd <= 110 && plays >= 300 && pop >= 70 ? 3 : 0);

// ---------- old ids ----------
const OLD = new Set();
try {
  const prev = JSON.parse(fs.readFileSync(out, 'utf8'));
  (Array.isArray(prev) ? prev : prev.p).forEach((p) => OLD.add(p[0]));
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
const stats = { rows: 0, range: 0, quality: 0, length: 0, hostile: 0, advanced: 0, t1: 0, t2: 0, t3: 0, oldSeen: 0, oldOk: 0 };
const rawPhase = {};  // supply by bucket x phase in tier 1+2, for the report

function onRow(line) {
  const c = line.split(',');
  if (c.length < 9 || c[0] === 'PuzzleId') return;
  stats.rows++;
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
  const cell = cellOf(b, ph, cat);
  if (isOld && tier === 1) { stats.oldOk++; cell.old.push(item); return; }
  if (isOld) { stats.oldOk++; }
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
const candList = (cell) => shuffle(cell.old.slice()).concat(shuffle(cell.t1.items.slice()), shuffle(cell.t2.items.slice()), shuffle(cell.t3.items.slice()));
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
const report = [];
let fromOld = 0;
for (const b of BUCKETS) {
  // per phase: the cells and how many distinct-game puzzles each can supply
  const byPhase = PHASES.map((ph) => CATK.map((c) => {
    const cell = cells.get(b + '|' + ph + '|' + c);
    const list = cell ? candList(cell) : [];
    return { c, list, cap: list.length, w: catShare(c, b) };
  }));
  // phase quotas first (spare capacity of a full phase goes to the others), then tactic types within each phase
  const phaseAlloc = fill(QUOTA[b], PHASES.map((ph, i) => ({ w: PZ.PHASE_T[ph], cap: byPhase[i].reduce((s, e) => s + e.cap, 0) })));
  const got = { total: 0, phase: {}, cat: {} };
  PHASES.forEach((ph, i) => {
    const entries = byPhase[i];
    // a cell with no target (e.g. zugzwang under 1200) only gets used when nothing else is left
    const alloc = fill(Math.round(phaseAlloc[i]), entries.map((e) => ({ w: e.w, cap: e.w > 0 ? e.cap : 0 })));
    const extra = Math.round(phaseAlloc[i]) - Math.round(alloc.reduce((s, x) => s + x, 0));
    if (extra > 0) { const a2 = fill(extra, entries.map((e, j) => ({ w: 1, cap: e.w > 0 ? 0 : e.cap }))); a2.forEach((x, j) => { alloc[j] += x; }); }
    // take puzzles: old ids first, then tier 1, then tier 2; one per game; spill any shortfall to the next cell
    let carry = 0;
    const order = entries.map((e, j) => j).sort((x, y) => alloc[y] - alloc[x]);
    for (const j of order.concat(order)) {
      const e = entries[j];
      let need = Math.round(alloc[j]) + carry; carry = 0;
      if (e.taken === undefined) e.taken = 0;
      while (need > 0 && e.list.length) {
        const it = e.list.shift();
        if (it[5] && usedGames.has(gameKey(it[5]))) continue;
        // the same position and solution can appear under two ids (different games): keep one
        const pk = posKeys(it);
        if (pk.some((k) => usedPos.has(k))) { dupes++; continue; }
        pk.forEach((k) => usedPos.add(k));
        if (it[5]) usedGames.add(gameKey(it[5]));
        chosen.push(it); need--; e.taken++;
        const cl = cells.get(b + '|' + ph + '|' + e.c);
        if (OLD.has(it[0])) fromOld++;
        tierCount[cl.old.includes(it) ? 'old' : cl.t1.items.includes(it) ? 1 : cl.t2.items.includes(it) ? 2 : 3]++;
        got.total++; got.phase[ph] = (got.phase[ph] || 0) + 1; got.cat[e.c] = (got.cat[e.c] || 0) + 1;
      }
      carry = need;
      alloc[j] = 0;
    }
  });
  report.push([b, got]);
}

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
