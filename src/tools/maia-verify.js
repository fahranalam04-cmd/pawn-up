// Proves the JavaScript Maia (src/maia.js + src/maia-weights.json) gives the same policy as the reference, lc0.
//
//   node src/tools/maia-verify.js            compare against the committed reference outputs (src/tools/maia-ref.json)
//   node src/tools/maia-verify.js --float    also run the unquantised weights from data/maia/ (needs the downloads)
//   node src/tools/maia-verify.js --fuzz     legality: random games, every legal move of every position must map to its own
//                                            policy slot (castling, en passant, promotions included); a forward pass every 40th
//   node src/tools/maia-verify.js --gen      regenerate maia-ref.json with the official lc0 release binary
//                                            (data/lc0/lc0.exe, https://github.com/LeelaChessZero/lc0/releases v0.32.1,
//                                             CPU build) and the weights in data/maia/.  Run one lc0 at a time.
//
// The reference is `go nodes 1` with --verbose-move-stats and PolicyTemperature 1, i.e. the plain softmax over the
// legal moves of the network's policy output, the same thing the page samples from.
// Pass criteria (exit code 1 otherwise): in every case the top move matches lc0's, or lc0 rates the two moves within
// 0.3 points of each other (a near-tie that rounding the weights to 11 bits can flip); every legal move's probability
// is within 1.0 percentage point of lc0's (printed with 2 decimals); and every case has a current lc0 reference
// (none missing, none stale).
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const { Chess } = require('../vendor/chess.min.js');
const { makeMaiaCore } = require('../maia.js');
const core = makeMaiaCore();
const ROOT = path.join(__dirname, '..', '..');
const REF = path.join(__dirname, 'maia-ref.json');

const OPERA = '1.e4 e5 2.Nf3 d6 3.d4 Bg4 4.dxe5 Bxf3 5.Qxf3 dxe5 6.Bc4 Nf6 7.Qb3 Qe7 8.Nc3 c6 9.Bg5 b5 10.Nxb5 cxb5 11.Bxb5+ Nbd7 12.O-O-O Rd8 13.Rxd7 Rxd7 14.Rd1 Qe6 15.Bxd7+ Nxd7 16.Qb8+ Nxb8 17.Rd8#';
const sans = (s) => s.replace(/\d+\./g, ' ').trim().split(/\s+/);
const ITALIAN = '1.e4 e5 2.Nf3 Nc6 3.Bc4 Bc5 4.c3 Nf6 5.d3 d6 6.O-O O-O 7.Re1 a6 8.Bb3 Ba7 9.Nbd2 Ne7';
const SICILIAN = '1.e4 c5 2.Nf3 d6 3.d4 cxd4 4.Nxd4 Nf6 5.Nc3 a6 6.Be3 e6 7.f3 b5 8.Qd2 Nbd7 9.g4 h6 10.O-O-O Bb7 11.h4 Rc8 12.Kb1 Ne5';
// [name, game moves in SAN (from startpos) | null, fen (when not from startpos), how many plies to play, models to run]
const CASES = [
  ['startpos', '', null, 0, ['1100', '1500', '1900']],
  ['1.e4, black to move', '1.e4', null, 1, ['1100', '1500', '1900']],
  ['opera ply 4, white to move', OPERA, null, 4, ['1100']],
  ['opera ply 9, black to move', OPERA, null, 9, ['1100']],
  ['opera ply 15, black, bishop trade', OPERA, null, 15, ['1100', '1900']],
  ['opera ply 21, black in check', OPERA, null, 21, ['1100']],
  ['opera ply 24, white after queenside castling', OPERA, null, 24, ['1100']],
  ['opera ply 26, white', OPERA, null, 26, ['1100', '1500']],
  ['opera ply 32, black, queen check', OPERA, null, 32, ['1100']],
  ['italian ply 10, white castles', ITALIAN, null, 10, ['1100', '1500', '1900']],
  ['italian ply 11, black castles', ITALIAN, null, 11, ['1100', '1500']],
  ['italian ply 17, middlegame, white', ITALIAN, null, 17, ['1500']],
  ['sicilian ply 21, opposite castling, black', SICILIAN, null, 21, ['1100', '1900']],
  ['sicilian ply 24, white', SICILIAN, null, 24, ['1500']],
  ['en passant available (history)', '1.e4 Nf6 2.e5 d5', null, 4, ['1100', '1500']],
  ['en passant available (FEN only)', null, 'rnbqkb1r/ppp1pppp/5n2/3pP3/8/8/PPPP1PPP/RNBQKBNR w KQkq d6 0 3', 0, ['1100']],
  ['black en passant (history)', '1.d4 a6 2.d5 e5', null, 4, ['1100']],
  // games that start from a FEN (what "play from this position" does): history is filled with copies of the first position
  ['FEN start + 3 plies, black to move', 'Bb5 Bc5 O-O', 'r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 4 4', 3, ['1100', '1500']],
  ['FEN start + 4 plies, white to move', 'Bb5 Bc5 O-O O-O', 'r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 4 4', 4, ['1100', '1900']],
  ['FEN start + 1 ply, with en passant square', 'Nf6', 'rnbqkbnr/pppp1ppp/8/8/3Pp3/5N2/PPP1PPPP/RNBQKB1R b KQkq d3 0 3', 0, ['1100']],
  ['FEN only, black to move, en passant capturable', null, 'rnbqkbnr/pppp1ppp/8/8/3Pp3/5N2/PPP1PPPP/RNBQKB1R b KQkq d3 0 3', 0, ['1100', '1500']],
  ['FEN only, en passant square nobody can capture', null, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1', 0, ['1100', '1500', '1900']],
  ['FEN start + 6 plies (history just full)', 'Bb5 Bc5 O-O O-O Re1 d6', 'r1bqkb1r/pppp1ppp/2n2n2/4p3/4P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 4 4', 6, ['1100']],
  ['threefold shuffle, repetition planes', '1.Nf3 Nf6 2.Ng1 Ng8 3.Nf3 Nf6 4.Ng1 Ng8', null, 8, ['1100', '1500']],
  ['halfmove clock 35, rook endgame', null, '8/5pk1/6p1/3r4/8/5K2/5RP1/8 w - - 35 70', 0, ['1100', '1500', '1900']],
  ['halfmove clock 20, bishop endgame, black', null, '8/5pk1/4b1p1/8/3B4/5K2/6P1/8 b - - 20 60', 0, ['1100']],
  ['both sides can castle, symmetrical', null, 'r3k2r/pppq1ppp/2n1bn2/3pp3/3PP3/2N1BN2/PPPQ1PPP/R3K2R w KQkq - 0 8', 0, ['1100', '1500', '1900']],
  ['both sides can castle, black to move', null, 'r3k2r/pppq1ppp/2n1bn2/3pp3/3PP3/2N1BN2/PPPQ1PPP/R3K2R b KQkq - 0 8', 0, ['1100']],
  ['partial castling rights, white', null, 'r3k2r/pppq1ppp/2n1bn2/3pp3/3PP3/2N1BN2/PPPQ1PPP/R3K2R w Qk - 0 8', 0, ['1100']],
  ['white promotion and capture-promotion', null, '3r1r2/4P1k1/8/8/8/8/8/6K1 w - - 0 1', 0, ['1100', '1500', '1900']],
  ['black promotion and capture-promotion', null, '6k1/8/8/8/8/8/p5K1/1R6 b - - 0 1', 0, ['1100', '1500']],
  ['promotion with check options', null, '8/P5k1/8/8/8/8/8/1K2r3 w - - 3 50', 0, ['1100']],
  ['middlegame, black', null, 'r1bq1rk1/pp3ppp/2n1pn2/2bp4/3P4/2PBPN2/PP3PPP/RNBQ1RK1 b - - 0 9', 0, ['1100', '1900']],
  ['pawn endgame', null, '8/8/4k3/3p4/3P4/4K3/8/8 w - - 0 40', 0, ['1100', '1500', '1900']],
  ['KQ vs K', null, '8/8/8/3k4/8/8/2Q5/4K3 w - - 0 1', 0, ['1100']]
];
// Six real puzzle positions, three per side, from the Lichess puzzle set the page ships. They are written out here
// rather than read from src/puzzles.json: that file is regenerated whenever the pool changes, and picking rows by
// position would swap these cases out from under their stored lc0 reference. (They were rows 1000, 1997, ... of the
// v3 pool on 2026-12-13.) Each FEN is the puzzle's starting position, before the opponent's setup move.
const PUZZLES = [
  ['Czhf3', '2rr2k1/4bppp/2q1p3/3nB2P/p2PN1Q1/1pP5/1P3PP1/2R1R1K1 b - - 1 24'],
  ['dfrzK', 'r1bqk2r/1pp2pp1/3p3p/p1bBp3/4P3/P2PBQ1P/1PP2PP1/R3K2R b KQkq - 0 11'],
  ['o9USP', 'r1b2rk1/1pp2ppp/4q3/4p3/pn4P1/2NPPN1P/1PPQ4/1K1R1B1R w - - 0 15'],
  ['rxCE4', '5k2/5ppp/B2p4/8/1P3P2/P5P1/7r/2n1RK2 w - - 0 38'],
  ['bKcMc', 'r1b1k2r/p2p1p2/1ppb2pp/8/3qnP2/1BN3Q1/PPP3PP/R1BR3K w kq - 0 17'],
  ['PpFpu', 'rn1qkbnr/pp1bp2p/2p2pN1/3p3Q/3P4/2N1P3/PPP2PPP/R1B1KB1R b KQkq - 0 7']
];
const ALL = CASES.concat(PUZZLES.map(([id, fen]) =>
  ['puzzle ' + id + ' (' + (fen.split(' ')[1] === 'w' ? 'white' : 'black') + ')', null, fen, 0, ['1100', '1500']]));

// expand a case into { start, moves (uci), fens (oldest first) }
function expand(c) {
  const [name, game, fen, plies] = c;
  const g = fen ? new Chess(fen) : new Chess();
  const start = fen || 'startpos';
  const fens = [g.fen()], moves = [];
  if (game) for (const san of sans(game).slice(0, plies)) {
    const m = g.move(san, { sloppy: true });
    if (!m) throw new Error(name + ': bad move ' + san);
    moves.push(m.from + m.to + (m.promotion || '')); fens.push(g.fen());
  }
  return { name, start, moves, fens, legal: g.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion || '')) };
}

// ---- lc0 driver ----
const isKingOnStart = (fen, u) => { const g = new Chess(fen); const p = g.get(u.slice(0, 2)); return !!p && p.type === 'k'; };
function lc0Run(model, cases) {
  return new Promise((resolve, reject) => {
    const exe = path.join(ROOT, 'data', 'lc0', 'lc0.exe');
    const w = path.join(ROOT, 'data', 'maia', 'maia-' + model + '.pb.gz');
    if (!fs.existsSync(exe) || !fs.existsSync(w)) return reject(new Error('need ' + exe + ' and ' + w));
    const p = spawn(exe, ['--weights=' + w, '--backend=blas', '--threads=1', '--minibatch-size=1', '--policy-softmax-temp=1', '--verbose-move-stats'], { cwd: path.dirname(exe) });
    let buf = '', cur = null, i = 0, timer = null; const res = [];
    const next = () => {
      clearTimeout(timer);
      if (i >= cases.length) { p.stdin.write('quit\n'); return; }
      const c = cases[i]; cur = { probs: {}, fen: c.fens[c.fens.length - 1] };
      timer = setTimeout(() => { p.kill(); reject(new Error('lc0 (maia-' + model + ') gave no bestmove for "' + c.name + '" within 60 s')); }, 60000);
      p.stdin.write('ucinewgame\nposition ' + (c.start === 'startpos' ? 'startpos' : 'fen ' + c.start) + (c.moves.length ? ' moves ' + c.moves.join(' ') : '') + '\ngo nodes 1\n');
    };
    p.stdout.on('data', (d) => {
      buf += d; let k;
      while ((k = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, k).trim(); buf = buf.slice(k + 1);
        const m = /^info string (\S+)\s+\(\s*(\d+)\s*\).*\(P:\s*([\d.]+)%\)/.exec(line);
        if (m && cur && m[1] !== 'node') {
          // lc0 prints castling as the king taking its own rook (e1h1); UCI and chess.js say e1g1
          const u = { e1h1: 'e1g1', e1a1: 'e1c1', e8h8: 'e8g8', e8a8: 'e8c8' }[m[1]];
          cur.probs[u && cur.fen && isKingOnStart(cur.fen, m[1]) ? u : m[1]] = +m[3];
        }
        else if (line.startsWith('bestmove') && cur) { res.push(cur); cur = null; i++; next(); }
      }
    });
    p.on('error', reject);
    p.on('close', () => {
      clearTimeout(timer);
      if (res.length < cases.length) reject(new Error('lc0 (maia-' + model + ') exited after ' + res.length + ' of ' + cases.length + ' positions'));
      else resolve(res);
    });
    p.stdin.write('uci\nisready\n');
    next();
  });
}

function loadModel(id, float) {
  if (float) {
    const mk = require('./make-maia.js');
    return core.prepare(mk.foldedModel(mk.readNet(path.join(ROOT, 'data', 'maia', 'maia-' + id + '.pb.gz'))));
  }
  const W = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'maia-weights.json'), 'utf8'));
  return core.unpack(new Uint8Array(Buffer.from(W[id], 'base64')));
}

function fuzz() {
  const m = loadModel('1100', false);
  const seen = { positions: 0, moves: 0, castle: 0, ep: 0, promo: 0, underpromo: 0, check: 0, bad: 0, forward: 0 };
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let gi = 0; gi < 50; gi++) {
    const g = new Chess(), fens = [g.fen()];
    for (let ply = 0; ply < 250 && !g.game_over(); ply++) {
      const legal = g.moves({ verbose: true });
      const ucis = legal.map((x) => x.from + x.to + (x.promotion || ''));
      const black = g.turn() === 'b', slots = new Set();
      legal.forEach((x, i) => {
        const castle = x.flags.includes('k') || x.flags.includes('q');
        const idx = core.moveIndex(ucis[i], black, castle);
        if (idx < 0 || slots.has(idx)) seen.bad++;
        slots.add(idx);
        if (castle) seen.castle++; if (x.flags.includes('e')) seen.ep++; if (x.promotion) { seen.promo++; if (x.promotion !== 'q') seen.underpromo++; }
      });
      seen.positions++; seen.moves += legal.length; if (g.in_check()) seen.check++;
      if (seen.positions % 40 === 0) {
        seen.forward++;
        const lg = core.policy(m, fens.slice(-40), ucis);
        if (lg.some((v) => !isFinite(v))) seen.bad++;
      }
      // prefer captures and promotions a little, so endgames and promotions turn up
      const pri = legal.filter((x) => x.captured || x.promotion || x.flags.includes('k') || x.flags.includes('q'));
      const from = pri.length && rnd() < 0.5 ? pri : legal;
      g.move(from[Math.floor(rnd() * from.length)]); fens.push(g.fen());
    }
  }
  console.log('fuzz:', JSON.stringify(seen));
  if (seen.bad) { console.log('FAIL: a legal move had no policy slot, shared one, or the logits were not finite'); process.exitCode = 1; } else console.log('ok: every legal move in ' + seen.positions + ' positions has its own policy slot (' + seen.castle + ' castling, ' + seen.ep + ' en passant, ' + seen.promo + ' promotions of which ' + seen.underpromo + ' under-promotions)');
}

async function main() {
  if (process.argv.includes('--fuzz')) return fuzz();
  const gen = process.argv.includes('--gen'), float = process.argv.includes('--float');
  const cases = ALL.map(expand);
  if (gen) {
    const ref = { lc0: 'v0.32.1 (official release, blas backend)', policySoftmaxTemp: 1, cases: [] };
    for (const model of ['1100', '1500', '1900']) {
      const idx = ALL.map((c, i) => (c[4].includes(model) ? i : -1)).filter((i) => i >= 0);
      console.log('lc0 maia-' + model + ': ' + idx.length + ' positions');
      const out = await lc0Run(model, idx.map((i) => cases[i]));
      idx.forEach((i, j) => ref.cases.push({ name: cases[i].name, model, start: cases[i].start, moves: cases[i].moves, probs: out[j].probs }));
    }
    fs.writeFileSync(REF, JSON.stringify(ref));
    console.log('wrote ' + REF + ' (' + ref.cases.length + ' cases)');
    return;
  }
  const ref = JSON.parse(fs.readFileSync(REF, 'utf8'));
  const byName = new Map(cases.map((c) => [c.name, c]));
  for (const label of float ? ['float32 weights (from the official .pb.gz)', 'shipped packed weights (src/maia-weights.json)'] : ['shipped packed weights (src/maia-weights.json)']) {
    const isFloat = label.startsWith('float');
    console.log('\n== ' + label + ' vs lc0 ==');
    const models = {}; let bad = 0, n = 0, worstTop5 = 0, worstAll = 0, sumAll = 0, cnt = 0, topMatch = 0, ties = 0;
    for (const r of ref.cases) {
      const c = byName.get(r.name);
      // a reference entry whose case was removed, renamed or edited since the last --gen is stale: report it and fail
      if (!c || c.start !== r.start || c.moves.join(' ') !== (r.moves || []).join(' ')) {
        n++; bad++;
        console.log('STALE ' + r.model + ' ' + r.name + ': ' + (c ? 'the case changed since the reference was made' : 'no such case any more') + '; rerun --gen');
        continue;
      }
      const m = models[r.model] || (models[r.model] = loadModel(r.model, isFloat));
      const ucis = c.legal;
      const lg = core.policy(m, c.fens, ucis), pr = core.softmax(lg, 1).map((x) => x * 100);
      const js = {}; ucis.forEach((u, i) => { js[u] = pr[i]; });
      // lc0 prints every legal move; the sets must match (this also checks legality and promotion/castling spelling)
      const missing = Object.keys(r.probs).filter((u) => !(u in js)), extra = Object.keys(js).filter((u) => !(u in r.probs));
      const refTop = Object.entries(r.probs).sort((a, b) => b[1] - a[1]), jsTop = Object.entries(js).sort((a, b) => b[1] - a[1]);
      let d5 = 0, dAll = 0;
      for (const [u, p] of refTop) { const d = Math.abs((js[u] || 0) - p); dAll = Math.max(dAll, d); sumAll += d; cnt++; }
      for (const [u, p] of refTop.slice(0, 5)) d5 = Math.max(d5, Math.abs((js[u] || 0) - p));
      const same = refTop[0][0] === jsTop[0][0];
      // a different top move is a tie when lc0 itself rates both within 0.3 points (the weights are rounded to 11 bits)
      const tie = !same && (r.probs[jsTop[0][0]] || 0) >= refTop[0][1] - 0.3;
      const ok = (same || tie) && !missing.length && !extra.length && dAll <= 1.0;
      n++; if (same) topMatch++; if (tie) ties++; if (!ok) bad++;
      worstTop5 = Math.max(worstTop5, d5); worstAll = Math.max(worstAll, dAll);
      console.log((ok ? 'ok  ' : 'FAIL') + ' ' + r.model + ' ' + c.name.padEnd(46) + ' top1 ' + refTop[0][0].padEnd(6) + (same ? '=' : '!' + jsTop[0][0]) + ' ' + refTop[0][1].toFixed(1).padStart(5) + '% / ' + jsTop[0][1].toFixed(1).padStart(5) + '%  max|d| top5 ' + d5.toFixed(2) + ' all ' + dAll.toFixed(2) + (missing.length || extra.length ? '  MOVE SETS DIFFER ' + missing + ' | ' + extra : '') + (tie ? ' (tie)' : ''));
    }
    console.log(label + ': ' + (n - bad) + '/' + n + ' positions pass; top-1 agrees in ' + topMatch + '/' + n + (ties ? ' (+' + ties + ' within a 0.3-pt tie)' : '') + '; worst |diff| top-5 ' + worstTop5.toFixed(2) + ' pts, over all legal moves ' + worstAll.toFixed(2) + ' pts (mean ' + (sumAll / cnt).toFixed(3) + ')');
    if (bad) process.exitCode = 1;
  }
  // The comparison walks the reference file, so a position added to ALL after the last --gen is never checked.
  // Name every such position so a gap cannot pass unnoticed.
  const have = new Set(ref.cases.map((r) => r.name + '|' + r.model));
  const unchecked = [];
  ALL.forEach((c, i) => c[4].forEach((model) => { if (!have.has(cases[i].name + '|' + model)) unchecked.push(model + ' ' + cases[i].name); }));
  if (unchecked.length) {
    console.log('\nNOT CHECKED: ' + unchecked.length + ' position/model pairs have no lc0 reference in maia-ref.json yet:');
    unchecked.forEach((u) => console.log('  ' + u));
    console.log('Regenerate the reference with --gen (needs lc0 and the Maia weights in data/; see the top of this file).');
    process.exitCode = 1;
  }
}
module.exports = { ALL, expand, core };
if (require.main === module) main().catch((e) => { console.error(e); process.exit(1); });
