// Pick a large, varied, well-tested puzzle set from the Lichess puzzle database (CC0).
// usage: node src/tools/make-puzzles.js <lichess_db_puzzle.csv.zst> [out=src/puzzles.json]
// Keeps every puzzle already in src/puzzles.json (so saved progress still points at real puzzles),
// then fills rating bands with popular, often-played, stable-rated puzzles, round-robin across tactic types.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), readline = require('readline');
const src = process.argv[2];
const out = process.argv[3] || path.join(__dirname, '..', 'puzzles.json');

// same tactic types as puzzle.js (most specific first)
const CATS = [
  ['mate1', ['mateIn1']], ['mate2', ['mateIn2']], ['mate3', ['mateIn3', 'mateIn4', 'mateIn5']],
  ['doubleCheck', ['doubleCheck']], ['discovered', ['discoveredAttack', 'discoveredCheck']], ['fork', ['fork']],
  ['pin', ['pin']], ['skewer', ['skewer']], ['xray', ['xRayAttack']], ['trapped', ['trappedPiece']],
  ['removeDefender', ['capturingDefender']], ['deflection', ['deflection']], ['attraction', ['attraction']],
  ['interference', ['interference', 'clearance']], ['intermezzo', ['intermezzo']], ['quiet', ['quietMove']],
  ['promotion', ['promotion', 'advancedPawn']], ['defence', ['defensiveMove', 'equality']], ['zugzwang', ['zugzwang']],
  ['hanging', ['hangingPiece']], ['sacrifice', ['sacrifice']], ['endgame', ['endgame']], ['other', []]
];
const catOf = (t) => (CATS.find(([, keys]) => keys.some((k) => t.includes(k))) || CATS[CATS.length - 1])[0];
// themes worth keeping (the page shows these as tags)
const KEEP = new Set(['mateIn1', 'mateIn2', 'mateIn3', 'mateIn4', 'mateIn5', 'fork', 'pin', 'skewer', 'discoveredAttack', 'discoveredCheck',
  'doubleCheck', 'xRayAttack', 'trappedPiece', 'capturingDefender', 'deflection', 'attraction', 'interference', 'clearance', 'intermezzo',
  'quietMove', 'promotion', 'advancedPawn', 'defensiveMove', 'equality', 'zugzwang', 'hangingPiece', 'sacrifice', 'kingsideAttack',
  'queensideAttack', 'exposedKing', 'attackingF2F7', 'endgame', 'rookEndgame', 'pawnEndgame', 'bishopEndgame', 'knightEndgame',
  'queenEndgame', 'queenRookEndgame', 'castling', 'enPassant', 'backRankMate', 'smotheredMate', 'anastasiaMate', 'arabianMate', 'hookMate',
  'bodenMate', 'doubleBishopMate', 'dovetailMate', 'epauletteMate', 'cornerMate', 'operaMate', 'pillsburysMate', 'morphysMate',
  'triangleMate', 'vukovicMate', 'killBoxMate', 'swallowstailMate']);

const BANDS = [[400, 700, 4200], [700, 1000, 5200], [1000, 1300, 5000], [1300, 1600, 3600], [1600, 2000, 2200], [2000, 2400, 800]];
const bandOf = (r) => BANDS.findIndex(([lo, hi]) => r >= lo && r < hi);

const existing = JSON.parse(fs.readFileSync(out, 'utf8'));
const have = new Set(existing.map((p) => p[0]));
// reservoir per band and tactic type
const res = BANDS.map(() => Object.fromEntries(CATS.map(([k]) => [k, { n: 0, items: [] }])));
let rows = 0, kept = 0;

// The file is "seekable zstd": many small frames with skippable frames between them, which Node's streaming
// decoder stops at. Walk the frames by hand and decompress each real frame on its own.
function* frames(buf) {
  let p = 0;
  while (p + 8 <= buf.length) {
    const magic = buf.readUInt32LE(p);
    if ((magic & 0xfffffff0) === 0x184d2a50) { p += 8 + buf.readUInt32LE(p + 4); continue; }
    if (magic !== 0xfd2fb528) throw new Error('bad frame at ' + p);
    const start = p;
    const fhd = buf[p + 4];
    const fcsFlag = fhd >> 6, single = (fhd >> 5) & 1, checksum = (fhd >> 2) & 1, dictFlag = fhd & 3;
    p += 5 + (single ? 0 : 1) + [0, 1, 2, 4][dictFlag] + [single ? 1 : 0, 2, 4, 8][fcsFlag];
    for (;;) {
      const h = buf[p] | (buf[p + 1] << 8) | (buf[p + 2] << 16);
      const last = h & 1, type = (h >> 1) & 3, size = h >> 3;
      p += 3 + (type === 1 ? 1 : size);
      if (last) break;
    }
    if (checksum) p += 4;
    yield buf.subarray(start, p);
  }
}
const lines = (function* () {
  const buf = fs.readFileSync(src);
  let rest = '';
  for (const f of frames(buf)) {
    const text = rest + zlib.zstdDecompressSync(f).toString('utf8');
    const parts = text.split('\n');
    rest = parts.pop();
    yield* parts;
  }
  if (rest) yield rest;
})();
const rl = { handlers: {}, on(ev, fn) { this.handlers[ev] = fn; return this; } };
setImmediate(() => { for (const l of lines) rl.handlers.line(l); rl.handlers.close(); });
rl.on('line', (line) => {
  if (!rows++) return; // header
  const c = line.split(',');
  if (c.length < 9) return;
  const [id, fen, moves, rating, rd, pop, plays, themes, url] = c;
  const r = +rating;
  const b = bandOf(r);
  if (b < 0 || have.has(id)) return;
  // easy puzzles are rarer and their ratings settle more slowly, so the lowest band is a little less strict
  if (b === 0 ? (+rd > 110 || +pop < 82 || +plays < 300) : (+rd > 85 || +pop < 88 || +plays < 800)) return;
  const mv = moves.split(' ');
  if (mv.length > 8) return;
  const t = themes.split(' ');
  const cat = catOf(t);
  const bucket = res[b][cat];
  const cap = BANDS[b][2];
  const g = url.replace('https://lichess.org/', '');
  const item = [id, fen, moves, r, t.filter((x) => KEEP.has(x)).join(' '), g];
  bucket.n++;
  kept++;
  if (bucket.items.length < cap) bucket.items.push(item);
  else { const j = Math.floor(Math.random() * bucket.n); if (j < cap) bucket.items[j] = item; }
});
rl.on('close', () => {
  const chosen = existing.slice();
  const count = BANDS.map(() => 0);
  existing.forEach((p) => { const b = bandOf(p[3]); if (b >= 0) count[b]++; });
  BANDS.forEach(([lo, hi, quota], b) => {
    const pools = CATS.map(([k]) => res[b][k].items.sort(() => Math.random() - 0.5)).filter((x) => x.length);
    let need = quota - count[b];
    // round-robin across tactic types so no single type dominates a band
    while (need > 0 && pools.some((p) => p.length)) {
      for (const p of pools) { if (need <= 0) break; if (p.length) { chosen.push(p.pop()); need--; } }
    }
    console.log('band', lo + '-' + hi, 'quota', quota, 'filled', quota - Math.max(0, need));
  });
  chosen.sort((a, b) => a[3] - b[3]);
  fs.writeFileSync(out, JSON.stringify(chosen));
  console.log('rows', rows, 'eligible', kept, 'total', chosen.length, (fs.statSync(out).size / 1e6).toFixed(2) + 'MB');
});
