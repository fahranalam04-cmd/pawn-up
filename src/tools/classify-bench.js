// Objective regression bench for the move classifier (coach.js classify), fed exactly like the page feeds it.
// usage: node src/tools/classify-bench.js [--n 150] [--coach path/to/coach.js] [--inputs page|v23]
//          [--movetime ms] [--depth d] [--out labels.json] [--vs labels.json] [--cache file] [--verbose]
//   --inputs v23 : what v23 did: analyses capped at 2.5 s, classify gets A and B only
//   --inputs page: what play.js does now (sf-page.js PAGE settings; A, B, and P = the played move scored with
//                  searchmoves in A's position when A's lines don't include it)
//   --movetime   : override the time cap, e.g. 250 to imitate a busy PC that cuts searches short (live play)
//   --out / --vs : save every label / compare with a saved run (how many labels flip)
// Engine: Stockfish 19 lite in Node, Hash 32, MultiPV 3, depth 14 (sf-page.js). One engine process at a time.
// Checks:
//   a. Lichess puzzle solutions: the solver's moves should be best/great/brilliant/excellent
//   b. the puzzle's setup move (the opponent's error) should usually be mistake/blunder/miss
//   c. hand-made positions with known right answers (classify-cases.js)
//   d. confusion counts per group, plus every move of beginner-like games (classify-games.json):
//      label counts and each Brilliant / Great listed for checking by eye
const path = require('path'), fs = require('fs');
const { Chess } = require('../vendor/chess.min.js');
const { PageEngine, PAGE, V23 } = require('./sf-page.js');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const flag = (k) => process.argv.includes('--' + k);
const N = +arg('n', 150);
const coachPath = path.resolve(arg('coach', path.join(__dirname, '..', 'coach.js')));
const Coach = require(coachPath)(Chess);
const INPUTS = arg('inputs', 'page');
const SET = Object.assign({}, INPUTS === 'v23' ? V23 : PAGE);
if (arg('movetime')) SET.movetime = +arg('movetime');
if (arg('depth')) SET.depth = +arg('depth');
const CACHE = arg('cache', path.join(require('os').tmpdir(), 'pawnup-classify-bench-cache.json'));
const VERBOSE = flag('verbose');
const mv = Coach.mv;

const LABELS = ['book', 'brilliant', 'great', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'miss', 'blunder'];
const SRC = {};   // where classify took the played move's score from (A / P / P-shallow / P>A / B)
const GOOD = ['brilliant', 'great', 'best', 'excellent'];
const BAD = ['inaccuracy', 'mistake', 'miss', 'blunder'];

// ---------- inputs, as the page builds them (keep in sync with play.js rateMove / computeReview / retryMove) ----------
async function inputsFor(eng, fen, u) {
  const g = new Chess(fen); g.move(mv(u));
  const A = await eng.analyse(fen), B = await eng.analyse(g.fen());
  if (INPUTS === 'v23') return { A, B };
  // the played move's own score from the position before it, same depth, when A's lines don't have it
  const inA = A.lines && A.lines.some((l) => l.u === u);
  const P = inA || A.terminal || B.terminal ? null : await eng.scoreMove(fen, u);
  return { A, B, P };
}
// classify a sequence of moves from fen0 like computeReview does (prev chained), return per-move results
async function runLine(eng, fen0, moves) {
  const g = new Chess(fen0);
  let prev = null;
  const out = [];
  for (const u of moves) {
    const fen = g.fen();
    const inp = await inputsFor(eng, fen, u);
    const c = Coach.classify(Object.assign({ fen, u, prev, inBook: false }, inp));
    if (c.src) SRC[c.src] = (SRC[c.src] || 0) + 1;
    // the page skips the played-move search when the helper says it's pointless: check that agrees with classify
    if (Coach.needsPlayedScore && inp.P && !Coach.needsPlayedScore({ fen, u, A: inp.A, inBook: false })) SRC.skipNeeded = (SRC.skipNeeded || 0) + 1;
    let text = '';
    try { const x = Coach.explain(Object.assign({ fen, u, cls: c.cls, isYou: true, prev }, inp)); text = x.parts.join(' ').replace(/<\/?b>/g, ''); }
    catch (e) { text = 'EXPLAIN ERROR ' + e.message; }
    const m = g.move(mv(u));
    if (!m) throw new Error('illegal ' + u + ' in ' + fen);
    out.push({ fen, u, san: m.san, cls: c.cls, loss: c.loss, wpBefore: c.wpBefore, wpAfter: c.wpAfter, A: inp.A, text });
    prev = Object.assign({}, c, { san: m.san, to: m.to, captured: m.captured || null });
  }
  return out;
}

// ---------- puzzles ----------
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function samplePuzzles(n) {
  const P = require('../puzzles.json');
  const rand = rng(20261204);
  const bands = [[0, 700], [700, 1000], [1000, 1300], [1300, 1600], [1600, 1900], [1900, 9999]];
  const per = Math.ceil(n / bands.length);
  const out = [];
  for (const [lo, hi] of bands) {
    const pool = P.filter((p) => p[3] >= lo && p[3] < hi);
    const sac = pool.filter((p) => p[4].split(' ').includes('sacrifice'));
    const rest = pool.filter((p) => !p[4].split(' ').includes('sacrifice'));
    const pick = (arr, k) => { const a = arr.slice(), r = []; while (r.length < k && a.length) r.push(a.splice(Math.floor(rand() * a.length), 1)[0]); return r; };
    const ks = Math.round(per * 0.4);
    out.push(...pick(sac, ks), ...pick(rest, per - ks));
  }
  return out.slice(0, n);
}
const CASES = require('./classify-cases.js');
const GAMES = fs.existsSync(path.join(__dirname, 'classify-games.json')) ? require('./classify-games.json') : [];

function table(title, rows) {
  const cols = LABELS.filter((l) => Object.values(rows).some((r) => r[l]));
  console.log('\n' + title);
  console.log('group'.padEnd(24) + cols.map((c) => c.slice(0, 6).padStart(7)).join('') + '   total');
  for (const [k, r] of Object.entries(rows)) {
    const tot = cols.reduce((s, c) => s + (r[c] || 0), 0);
    console.log(k.padEnd(24) + cols.map((c) => String(r[c] || 0).padStart(7)).join('') + String(tot).padStart(8));
  }
}

(async () => {
  const t0 = Date.now();
  const eng = new PageEngine(Coach, CACHE, SET);
  const conf = {}, labels = {};
  const add = (grp, cls) => { conf[grp] = conf[grp] || {}; conf[grp][cls] = (conf[grp][cls] || 0) + 1; };
  const fails = { solver: [], setup: [], cases: [] };
  let solverN = 0, solverBad = 0, solverSoft = 0, setupN = 0, setupOk = 0, sacFirst = 0, sacFirstBrill = 0, nonSacBrill = 0, nonSacFirst = 0;
  const brills = [], gameNotes = [];

  const puzzles = samplePuzzles(N);
  for (const [pi, p] of puzzles.entries()) {
    const [id, fen, moves, rating, themes] = p;
    const res = await runLine(eng, fen, moves.split(' '));
    const sacTag = themes.split(' ').includes('sacrifice');
    res.forEach((r, i) => {
      const grp = i === 0 ? 'puzzle setup (error)' : i % 2 === 1 ? (sacTag ? 'puzzle solver (sac tag)' : 'puzzle solver (other)') : 'puzzle opp reply';
      add(grp, r.cls);
      labels['p:' + id + ':' + i] = r.cls;
      const tag = id + ' r' + rating + ' #' + i + ' ' + r.san + ' [' + themes + ']';
      if (r.cls === 'brilliant') brills.push(tag + '  ' + r.fen + ' ' + r.u);
      if (i === 0) { setupN++; if (['mistake', 'blunder', 'miss'].includes(r.cls)) setupOk++; else fails.setup.push(tag + ' -> ' + r.cls + ' loss ' + r.loss.toFixed(3) + ' wp ' + r.wpBefore.toFixed(2) + '>' + r.wpAfter.toFixed(2)); }
      else if (i % 2 === 1) {
        solverN++;
        const det = ' loss ' + r.loss.toFixed(3) + ' wp ' + r.wpBefore.toFixed(2) + '>' + r.wpAfter.toFixed(2) + '  A: ' + r.A.lines.map((l) => l.u + ' ' + Coach.evText(l.e)).join(', ') + '  | ' + r.fen;
        if (BAD.includes(r.cls)) { solverBad++; fails.solver.push(tag + ' -> ' + r.cls + det); }
        else if (!GOOD.includes(r.cls)) { solverSoft++; fails.solver.push('(soft) ' + tag + ' -> ' + r.cls + det); }
        if (i === 1) { if (sacTag) { sacFirst++; if (r.cls === 'brilliant') sacFirstBrill++; } else { nonSacFirst++; if (r.cls === 'brilliant') nonSacBrill++; } }
      }
    });
    if ((pi + 1) % 25 === 0) { eng.save(); process.stderr.write('  puzzles ' + (pi + 1) + '/' + puzzles.length + ' ' + ((Date.now() - t0) / 1000).toFixed(0) + 's\n'); }
  }

  // beginner-like games: every move, as Game Review would rate it
  for (const gm of GAMES) {
    const res = await runLine(eng, new Chess().fen(), gm.moves);
    res.forEach((r, i) => {
      add('beginner games', r.cls);
      labels['g:' + gm.name + ':' + i] = r.cls;
      if (r.cls === 'brilliant' || r.cls === 'great') gameNotes.push(r.cls.padEnd(10) + gm.name + ' ply ' + (i + 1) + ' ' + r.san.padEnd(7) + ' A: ' + r.A.lines.map((l) => l.u + ' ' + Coach.evText(l.e)).join(', ') + ' | ' + r.fen + ' | ' + r.text.slice(0, 140));
    });
    eng.save();
  }

  // hand-made cases
  let casesOk = 0;
  const caseRows = [];
  for (const k of CASES) {
    const res = await runLine(eng, k.fen0, k.moves);
    const r = res[res.length - 1];
    labels['c:' + k.name] = r.cls;
    const ok = k.expect.in ? k.expect.in.includes(r.cls) : !k.expect.not.includes(r.cls);
    if (ok) casesOk++; else fails.cases.push(k.name + ': ' + r.san + ' -> ' + r.cls + '  A: ' + r.A.lines.map((l) => l.u + ' ' + Coach.evText(l.e)).join(', ') + '  ' + r.text.slice(0, 160));
    add(k.kind === 'pos' ? 'cases: real sac/great' : 'cases: traps', r.cls);
    caseRows.push((ok ? 'ok   ' : 'FAIL ') + k.name.padEnd(52) + r.san.padEnd(8) + r.cls.padEnd(11) + (k.expect.in ? 'want ' + k.expect.in.join('/') : 'not ' + k.expect.not.join('/')));
  }
  eng.quit();

  const ds = eng.depths.slice().sort((a, b) => a - b);
  console.log('classify-bench  coach=' + path.basename(path.dirname(coachPath)) + '/' + path.basename(coachPath) + '  inputs=' + INPUTS + '  engine depth ' + SET.depth + ' multipv ' + SET.multipv + ' movetime ' + SET.movetime);
  console.log('puzzles ' + puzzles.length + ', games ' + GAMES.length + ', new engine searches ' + eng.calls + (eng.calls ? ' (' + (eng.ms / eng.calls).toFixed(0) + ' ms avg)' : '') + (ds.length ? ', depth reached min ' + ds[0] + ' median ' + ds[ds.length >> 1] : '') + ', total ' + ((Date.now() - t0) / 1000).toFixed(0) + 's');
  if (Object.keys(SRC).length) console.log('played-move score from: ' + Object.entries(SRC).map(([k, v]) => k + ' ' + v).join(', '));
  if (Coach.qStats) { const q = Coach.qStats; console.log('capture search: ' + q.calls + ' calls, ' + q.aborted + ' ran out of time/nodes, ' + (q.ms / Math.max(1, q.calls)).toFixed(2) + ' ms avg, ' + q.maxMs.toFixed(1) + ' ms max'); }
  table('Label counts (rows = what the move objectively is)', conf);
  console.log('\na. solver moves rated inaccuracy/mistake/miss/blunder: ' + solverBad + '/' + solverN + ' (' + (100 * solverBad / solverN).toFixed(1) + '%), rated "good": ' + solverSoft);
  console.log('b. setup moves rated mistake/blunder/miss: ' + setupOk + '/' + setupN + ' (' + (100 * setupOk / setupN).toFixed(1) + '%)');
  console.log('   first solver move brilliant: sacrifice-tagged ' + sacFirstBrill + '/' + sacFirst + ', untagged ' + nonSacBrill + '/' + nonSacFirst);
  console.log('c. hand-made cases passed: ' + casesOk + '/' + CASES.length);
  caseRows.forEach((r) => console.log('   ' + r));
  if (arg('vs') && fs.existsSync(arg('vs'))) {
    const old = JSON.parse(fs.readFileSync(arg('vs'), 'utf8'));
    let n = 0, flip = 0, big = 0;
    const kinds = {};
    for (const [k, v] of Object.entries(labels)) {
      if (!(k in old)) continue;
      n++;
      if (old[k] !== v) {
        flip++;
        const t = old[k] + '>' + v; kinds[t] = (kinds[t] || 0) + 1;
        const sp = ['brilliant', 'great'], bad = ['mistake', 'miss', 'blunder'];
        if (sp.includes(old[k]) !== sp.includes(v) || bad.includes(old[k]) !== bad.includes(v)) big++;
      }
    }
    console.log('\nd. vs ' + path.basename(arg('vs')) + ': ' + flip + '/' + n + ' labels differ (' + (100 * flip / Math.max(1, n)).toFixed(1) + '%), ' + big + ' of them in or out of brilliant/great or mistake/miss/blunder');
    console.log('   ' + Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => k + ' ' + v).join(', '));
  }
  if (arg('out')) fs.writeFileSync(arg('out'), JSON.stringify(labels));
  const show = (k, n) => { if (fails[k].length) { console.log('\n' + k + ' failures (' + fails[k].length + '):'); fails[k].slice(0, VERBOSE ? 999 : n).forEach((f) => console.log('  ' + f)); } };
  show('solver', 25); show('setup', 15); show('cases', 99);
  if (gameNotes.length) { console.log('\nbeginner games: brilliant / great (check by eye):'); gameNotes.slice(0, VERBOSE ? 999 : 30).forEach((x) => console.log('  ' + x)); }
  if (VERBOSE) { console.log('\npuzzle brilliants:'); brills.forEach((b) => console.log('  ' + b)); }
})();
