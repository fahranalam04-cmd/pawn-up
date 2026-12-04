// Picks the Learn hub's fallback positions from the Lichess puzzle set (src/puzzles.json, CC0) and writes them
// into src/learn.js between the BANK markers. Uses one Stockfish process to label the blunder-check moves.
// usage: node src/tools/learn-pick.js
const fs = require('fs'), path = require('path');
const { Chess } = require('../vendor/chess.min.js');
const SF = require('./learn-sf.js');
const { makeLogic } = require('../learn.js');
const LG = makeLogic(Chess);
const P = require('../puzzles.json'); // [id, fen, uci, rating, themes, url]

const after = (fen, u) => { const g = LG.load(fen); return g.move(LG.toMove(u)) ? g.fen() : null; };
const pieces = (fen) => LG.SQS.filter((s) => LG.load(fen).get(s)).length;
// n items spread evenly over a sorted list
const spread = (arr, n) => { if (arr.length <= n) return arr; const out = []; for (let i = 0; i < n; i++) out.push(arr[Math.floor((i + 0.5) * arr.length / n)]); return out; };
const sortR = (a) => a.slice().sort((x, y) => x[3] - y[3] || (x[0] < y[0] ? -1 : 1));

(async () => {
  const sf = new SF();
  const only = process.argv[2]; // redo one section: puzzles | hanging | threat | blunder
  const BANK = only ? JSON.parse(JSON.stringify(require("../learn.js").BANK)) : { puzzles: {}, hanging: [], threat: [], blunder: [] };
  const run = (k) => !only || only === k;

  // ---------- themed puzzles ----------
  const THEMES = { fork: 1000, pin: 1000, skewer: 1000, discoveredAttack: 1000, capturingDefender: 1100, mateIn2: 1100, backRankMate: 1000 };
  if (run("puzzles")) for (const [t, max] of Object.entries(THEMES)) {
    let pool = P.filter((p) => p[3] >= 400 && p[3] <= max && p[4].split(' ').includes(t) && p[2].split(' ').length <= 4);
    if (t === 'backRankMate') pool = pool.filter((p) => p[4].split(' ').includes('mateIn1'));
    else pool = pool.filter((p) => !p[4].split(' ').includes('endgame'));
    const picked = [];
    for (const p of spread(sortR(pool), 14)) {
      if (picked.length >= 7) break;
      const q = LG.normPuzzle({ fen: p[1], moves: p[2] });
      if (!q) continue;
      const pos = after(p[1], q.moves[0]);
      const r = await sf.analyse(pos, { depth: 12, multipv: 2 });
      const top = r.lines[0], sec = r.lines[1];
      // the first solution move must be the engine's best, and clearly better than the second choice
      const ok = top && top.u === q.moves[1] && (!sec || SF.score(top) - SF.score(sec) >= 150 || top.mate > 0);
      if (ok) picked.push([p[1], p[2]]);
    }
    BANK.puzzles[t] = picked;
    console.log('puzzles', t, picked.length, 'of', pool.length);
  }

  // ---------- hanging pieces: real positions with 1-3 free pieces ----------
  if (run("hanging")) {
    const pool = [];
    for (const p of sortR(P)) {
      if (p[3] < 400 || p[3] > 1300 || p[4].includes('endgame')) continue;
      const pos = after(p[1], p[2].split(' ')[0]);
      if (!pos || LG.load(pos).in_check() || pieces(pos) < 14) continue;
      const h = LG.hangingInfo(pos, ['w', 'b']);
      if (h.length >= 1 && h.length <= 3 && h.some((x) => LG.VAL[x.piece] >= 3)) pool.push(pos);
    }
    BANK.hanging = spread(pool, 16);
    console.log('hanging', BANK.hanging.length, 'of', pool.length);
  }

  // ---------- threats: in a real position, a sound quiet move that attacks exactly one piece, which can be saved ----------
  if (run("threat")) {
    BANK.threat = [];
    const pool = [];
    const src = spread(sortR(P).filter((p) => p[3] >= 400 && p[3] <= 1200 && !p[4].includes('endgame')), 500);
    for (const p of src) {
      if (pool.length >= 160) break;
      const before = p[1], g0 = LG.load(before);
      if (!g0 || g0.in_check() || pieces(before) < 14) continue;
      const cands = g0.moves({ verbose: true }).filter((m) => !m.captured && !m.san.includes('+')).map((m) => LG.uciOf(m)).filter((u) => {
        const t = LG.threatsAfter(before, u);
        if (!t || t.threats.length !== 1) return false;
        const minVal = LG.VAL[t.threats[0].piece];
        return LG.load(t.fen).moves({ verbose: true }).some((x) => LG.saveCheck(t.fen, LG.uciOf(x), minVal).ok);
      });
      if (cands.length) pool.push([before, cands[0]]);
    }
    for (const [before, u] of pool) {
      if (BANK.threat.length >= 12) break;
      const r0 = await sf.analyse(before, { depth: 10 });
      const fen = after(before, u);
      const r = await sf.analyse(fen, { depth: 12, multipv: 4 });
      if (!r0.lines.length || !r.lines.length) continue;
      const best = SF.score(r.lines[0]);
      // the threat must be a sensible move (not a blunder) and the defender must be fine after parrying it
      if (SF.score(r0.lines[0]) + best > 250 || best < -250 || best > 400) continue;
      const ok = r.lines.filter((l) => best - SF.score(l) <= 60).map((l) => l.u);
      BANK.threat.push([before, u, ok]);
    }
    console.log('threat', BANK.threat.length, 'of', pool.length);
  }

  // ---------- blunder check: the puzzle's set-up move is a real blunder; the engine's best move is safe ----------
  if (run("blunder")) {
    const pool = sortR(P).filter((p) => p[3] >= 400 && p[3] <= 1000 && !p[4].includes('endgame') && /hangingPiece|fork|pin|skewer|discoveredAttack/.test(p[4]));
    const unsafe = [], safe = [];
    for (const p of spread(pool, 60)) {
      if (unsafe.length >= 9 && safe.length >= 9) break;
      const fen = p[1], u0 = p[2].split(' ')[0];
      const g = LG.load(fen);
      if (!g || g.in_check() || pieces(fen) < 14) continue;
      const r = await sf.analyse(fen, { depth: 12, multipv: 3 });
      if (!r.lines.length) continue;
      const best = SF.score(r.lines[0]);
      const want = unsafe.length <= safe.length ? 'unsafe' : 'safe';
      if (want === 'unsafe' && unsafe.length < 9) {
        const pos = after(fen, u0);
        const ra = await sf.analyse(pos, { depth: 12 });
        if (!ra.lines.length) continue;
        const drop = best + SF.score(ra.lines[0]);
        if (drop >= 250 && Math.abs(best) < 300) unsafe.push([fen, u0, false, ra.lines[0].u]);
      } else if (safe.length < 9) {
        // a calm, safe move: the engine's choice when it is a non-capture and not the puzzle's blunder
        const l = r.lines.find((x) => x.u !== u0 && !g.moves({ verbose: true }).find((m) => LG.uciOf(m) === x.u).captured && best - SF.score(x) <= 40);
        if (l && Math.abs(best) < 300) safe.push([fen, l.u, true]);
      }
    }
    BANK.blunder = unsafe.concat(safe);
    console.log('blunder', unsafe.length, 'unsafe,', safe.length, 'safe');
  }
  sf.quit();

  const file = path.join(__dirname, '..', 'learn.js');
  const src = fs.readFileSync(file, 'utf8');
  const body = '  const BANK = ' + JSON.stringify(BANK).replace(/\],\[/g, '],\n    [').replace(/:\{/g, ': {').replace(/,"/g, ',\n    "') + ';\n';
  const out = src.replace(/(\/\/ BANK:start\n)[\s\S]*?(\s*\/\/ BANK:end)/, (m, a, b) => a + body + b.replace(/^\s*\n/, ''));
  fs.writeFileSync(file, out);
  console.log('wrote BANK:', (JSON.stringify(BANK).length / 1024).toFixed(1), 'KB');
})();
