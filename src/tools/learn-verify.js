// Verifies every Learn lesson as shipped in src/learn.js: FEN legality, mates, lines and traps (chess.js), and the
// endgame / conversion claims with one Stockfish 19 process. Plays the engine drills out with the same checkStep
// judge the page uses. usage: node src/tools/learn-verify.js [--quick]   (quick = skip Stockfish)
const { Chess } = require('../vendor/chess.min.js');
const { SECTIONS, LESSONS, BANK, makeLogic } = require('../learn.js');
const SF = require('./learn-sf.js');
const LG = makeLogic(Chess);
const quick = process.argv.includes('--quick');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  FAIL ' + msg); } return cond; };
const info = (msg) => console.log('  ' + msg);

function legalFen(fen, where) {
  const g = new Chess();
  const v = g.validate_fen(fen);
  if (!ok(v.valid, where + ': invalid FEN ' + fen + ' (' + v.error + ')')) return null;
  if (!ok(g.load(fen), where + ': chess.js refused ' + fen)) return null;
  const kings = { w: 0, b: 0 };
  LG.SQS.forEach((s) => { const p = g.get(s); if (p && p.type === 'k') kings[p.color]++; });
  ok(kings.w === 1 && kings.b === 1, where + ': needs exactly one king per side');
  // the side NOT to move must not be in check
  const t = LG.load(LG.withTurn(fen, g.turn() === 'w' ? 'b' : 'w'));
  ok(t && !t.in_check(), where + ': side not to move is in check');
  return g;
}
function gameOf(step, where) {
  if (step.pre) {
    const g = new Chess();
    for (const s of step.pre.split(' ')) if (!ok(g.move(s), where + ': illegal pre move ' + s)) return null;
    return g;
  }
  // a lone-piece teaching board (collect steps, or a step marked loose) may have no kings: it only has to load
  if (step.fen && (step.loose || step.type === 'collect')) { const g = new Chess(); return ok(g.load(step.fen), where + ': chess.js refused ' + step.fen) ? g : null; }
  return step.fen ? legalFen(step.fen, where) : new Chess();
}
// every move the step accepts as a verbose chess.js move: its accept list, or all legal moves that stop a mate in 1
function acceptedMoves(step, g) {
  if (step.acceptIf === 'noMateIn1') return g.moves({ verbose: true }).filter((m) => { g.move(m); const r = !LG.mateIn1(g); g.undo(); return r; });
  return (step.accept || []).map((u) => new Chess(g.fen()).move(LG.toMove(u))).filter(Boolean);
}
const uciKey = (m) => m.from + m.to + (m.promotion || '');
const normHint = (t) => String(t).trim().toLowerCase();
function mateIn(g, n) { // can the side to move force mate within n moves?
  for (const m of g.moves({ verbose: true })) {
    g.move(m);
    let win = g.in_checkmate();
    if (!win && n > 1 && !g.game_over()) {
      win = g.moves({ verbose: true }).every((r) => { g.move(r); const w = mateIn(g, n - 1); g.undo(); return w; });
    }
    g.undo();
    if (win) return m;
  }
  return null;
}

// ---------------- static checks ----------------
function staticChecks() {
  console.log('\n== Lessons (chess.js) ==');
  ok(new Set(LESSONS.map((l) => l.id)).size === LESSONS.length, 'lesson ids unique');
  for (const L of LESSONS) {
    ok(SECTIONS.some((s) => s.id === L.section), L.id + ': unknown section');
    ok(L.intro && L.remember && L.title, L.id + ': needs title, intro and remember');
    L.steps.forEach((st, i) => {
      const where = L.id + ' step ' + (i + 1);
      if (st.gen) { ok(['puzzles', 'hanging', 'threat', 'blunder'].includes(st.gen), where + ': unknown generator'); return; }
      ok(st.text && st.title, where + ': needs title and text');
      if (st.type === 'coords') return;
      if (st.type === 'route') {
        const d = LG.knightDist(st.from, st.to);
        ok(d.n === st.n, where + ': knight ' + st.from + '-' + st.to + ' is ' + d.n + ' moves, data says ' + st.n);
        return;
      }
      if (st.type === 'line') {
        const g = new Chess();
        let good = true;
        st.moves.forEach(([san], k) => { const m = g.move(san); if (!ok(m, where + ': illegal line move ' + (k + 1) + ' ' + san)) good = false; else ok(st.moves[k][1], where + ': move ' + san + ' needs a comment'); });
        if (good && /#$/.test(st.moves[st.moves.length - 1][0])) ok(g.in_checkmate(), where + ': line should end in mate');
        (st.punish || []).forEach((p) => {
          const h = new Chess();
          st.moves.slice(0, p.ply).forEach(([s]) => h.move(s));
          ok((st.side === 'w') === (p.ply % 2 === 0), where + ': punish ply ' + p.ply + ' is not the user\'s move');
          if (!ok(h.move(p.san), where + ': punished move ' + p.san + ' illegal')) return;
          p.reply.forEach((s) => ok(h.move(s), where + ': punish reply ' + s + ' illegal'));
          if (/#$/.test(p.reply[p.reply.length - 1])) ok(h.in_checkmate(), where + ': punish line should mate');
        });
        info(where + ': line of ' + st.moves.length + ' plies legal' + (good && /#$/.test(st.moves[st.moves.length - 1][0]) ? ', ends in mate' : ''));
        return;
      }
      const g = gameOf(st, where);
      if (!g) return;
      if (st.type === 'mate-in') {
        const m = mateIn(g, st.n);
        ok(m, where + ': no forced mate in ' + st.n);
        (st.answer || []).forEach((u) => {
          const h = new Chess(g.fen()), mm = h.move(LG.toMove(u));
          ok(mm, where + ': answer ' + u + ' illegal');
          if (mm && st.n === 1) ok(h.in_checkmate(), where + ': answer ' + u + ' is not mate');
          if (mm && st.n > 1) ok(h.moves({ verbose: true }).every((r) => { h.move(r); const w = mateIn(h, st.n - 1); h.undo(); return w; }), where + ': answer ' + u + ' does not force mate');
        });
        info(where + ': mate in ' + st.n + ' confirmed (' + (m && m.san) + ')');
      }
      if (st.type === 'quiz') (st.options || []).forEach((o) => {
        if (!o.move || !o.expect) return; // engine claims (o.sf) are checked with Stockfish below
        const h = new Chess(g.fen()), mm = h.move(LG.toMove(o.move));
        if (!ok(mm, where + ': option move ' + o.move + ' illegal')) return;
        const got = h.in_checkmate() ? 'mate' : h.in_stalemate() ? 'stalemate' : 'ok';
        ok(got === o.expect, where + ': ' + mm.san + ' is ' + got + ', expected ' + o.expect);
        info(where + ': ' + mm.san + ' -> ' + got);
      });
      if (st.type === 'play-best' && st.acceptIf === 'noMateIn1') {
        ok(LG.mateIn1(new Chess(LG.withTurn(g.fen(), g.turn() === 'w' ? 'b' : 'w'))), where + ': there should be a mate threat to defend against');
        const goods = g.moves({ verbose: true }).filter((m) => { g.move(m); const r = !LG.mateIn1(g); g.undo(); return r; }).map((m) => m.san);
        info(where + ': defences that stop the mate: ' + goods.join(' '));
        ok(goods.length > 0 && goods.length < g.moves().length, where + ': defence test must separate good and bad moves');
      }
      if (st.type === 'play-best' && st.accept) st.accept.forEach((u) => ok(new Chess(g.fen()).move(LG.toMove(u)), where + ': accepted move ' + u + ' illegal'));

      // ---- success text must match the move that was actually played (every accepted answer gets its own words) ----
      if (st.type === 'play-best' && (st.accept || st.acceptIf)) {
        const acc = acceptedMoves(st, g);
        ok(acc.length > 0, where + ': no accepted moves');
        const by = st.onSuccessBy || {};
        acc.forEach((m) => {
          const text = LG.successText(st, m);
          ok(text, where + ': ' + m.san + ' is accepted but has no success message');
          ok(!/little pawn move/i.test(text) || m.piece === 'p', where + ': ' + m.san + ' is not a pawn move but its message calls it the little pawn move (luft)');
          if (acc.length > 1) ok(by[uciKey(m)] || by[m.piece] || st.neutral, where + ': ' + m.san + ' has no message of its own (add onSuccessBy, or neutral: true if the generic text is true for every accepted move)');
        });
        Object.keys(by).forEach((k) => ok(acc.some((m) => uciKey(m) === k || m.piece === k), where + ': onSuccessBy key ' + k + ' matches no accepted move'));
        info(where + ': ' + acc.length + ' accepted answers, ' + (Object.keys(by).length ? Object.keys(by).length + ' with their own message' : 'one message'));
      }
      // ---- hint ladders never repeat ----
      (st.hints || []).forEach((h, k, a) => { if (k) ok(normHint(h) !== normHint(a[k - 1]), where + ': hint ' + (k + 1) + ' repeats hint ' + k); });
      ok(!st.hints || new Set(st.hints.map(normHint)).size === st.hints.length, where + ': a hint appears twice');
      // a wrong answer's reason and the closing explanation are shown together once only one option is left: they must differ
      if (st.type === 'quiz') (st.options || []).forEach((o) => ok(!o.why || normHint(o.why) !== normHint(st.explain || ''), where + ': an option\'s reason repeats the explanation'));
      // ---- quiz positions that claim a game state ----
      if (st.type === 'quiz' && st.status) {
        const got = g.in_checkmate() ? 'mate' : g.in_stalemate() ? 'stalemate' : g.in_check() ? 'check' : 'none';
        ok(got === st.status, where + ': position is ' + got + ', step says ' + st.status);
        const right = st.options[st.answer].text.toLowerCase();
        ok((st.status === 'mate' && /checkmate/.test(right)) || (st.status === 'stalemate' && /stalemate/.test(right)) || (st.status === 'check' && /only check/.test(right)), where + ': the answer "' + right + '" does not say ' + st.status);
      }
      if (st.type === 'quiz' && st.castle) {
        const ms = g.moves();
        ok(ms.includes('O-O') === st.castle.k && ms.includes('O-O-O') === st.castle.q, where + ': castling is ' + ['O-O', 'O-O-O'].filter((c) => ms.includes(c)).join('+') + ' but the step says k=' + st.castle.k + ' q=' + st.castle.q);
      }
      // ---- collect: solvable, within n moves, stars on empty squares or enemy pieces only ----
      if (st.type === 'collect') {
        ok(st.stars && st.stars.length, where + ': needs stars');
        ok(st.fen.split(' ')[1] === (st.side || g.turn()), where + ': the side to move must be the side that plays');
        st.stars.forEach((sq) => { const p = g.get(sq); ok(!p || p.color !== g.turn(), where + ': star ' + sq + ' holds your own piece'); });
        const plan = LG.collectPlan(st.fen, g.turn(), st.stars, 10);
        ok(plan, where + ': the stars can not all be reached');
        if (plan) {
          ok(!st.n || plan.length <= st.n, where + ': needs ' + plan.length + ' moves but n is ' + st.n);
          if (st.n) ok(st.fail, where + ': a move limit needs its own fail text');
          info(where + ': stars ' + st.stars.join(' ') + ' in ' + plan.length + ' moves (' + plan.join(' ') + ')');
        }
        ok(st.done, where + ': needs a done text');
      }
    });
  }
  // ---- the beginner lessons: positions behave as the texts say ----
  console.log('\n== Chess basics (chess.js) ==');
  {
    const L = LESSONS.find((l) => l.id === 'cb-check');
    const legal = (st) => new Chess(st.fen).moves({ verbose: true });
    const [, mv, bl, cp] = L.steps;
    [mv, bl, cp].forEach((st, k) => {
      const g = new Chess(st.fen), ms = legal(st);
      ok(g.in_check(), 'cb-check: way ' + (k + 1) + ' must start in check');
      ok(ms.length === st.accept.length && ms.every((m) => st.accept.includes(uciKey(m))), 'cb-check: way ' + (k + 1) + ' accepts exactly the legal moves');
      ok(ms.every((m) => k === 0 ? m.piece === 'k' : k === 1 ? m.piece !== 'k' && !m.captured : !!m.captured && m.piece !== 'k'), 'cb-check: way ' + (k + 1) + ' offers only ' + ['king moves', 'blocks', 'captures'][k]);
    });
    const ep = LESSONS.find((l) => l.id === 'cb-pawn2').steps;
    const g = new Chess(ep[1].fen);
    ep[1].moves.forEach((u, k) => { const m = g.move(LG.toMove(u)); ok(m, 'cb-pawn2: en passant line move ' + u + ' legal'); if (k === 1 && m) ok(m.flags.includes('e') && m.captured === 'p', 'cb-pawn2: the capture must be en passant'); });
    const eg = new Chess(ep[0].fen);
    ok(eg.moves({ verbose: true }).some((m) => m.flags.includes('e') && uciKey(m) === 'e5d6'), 'cb-pawn2: the info position allows exd6 e.p.');
    const pr = new Chess(ep[2].fen), pm = pr.move({ from: 'e7', to: 'e8', promotion: 'q' });
    ok(pm && !pr.in_stalemate(), 'cb-pawn2: promoting to a queen must not stalemate');
    ok(new Chess(ep[2].fen).moves({ verbose: true }).filter((m) => m.promotion).length === 4, 'cb-pawn2: all four promotions are offered');
    const cs = LESSONS.find((l) => l.id === 'cb-castle').steps;
    [[cs[0], 'k'], [cs[1], 'q']].forEach(([st, side]) => { const h = gameOf(st, 'cb-castle'); const m = h && h.moves({ verbose: true }).find((x) => uciKey(x) === st.accept[0]); ok(m && m.flags.includes(side), 'cb-castle: ' + st.accept[0] + ' is castling ' + side); });
    // each lesson of the section is 3-5 steps, opens the section, and the section comes first
    const basics = LESSONS.filter((l) => l.section === 'chess');
    ok(basics.length >= 6 && SECTIONS[0].id === 'chess' && LESSONS.slice(0, basics.length).every((l) => l.section === 'chess'), 'chess basics is the first section and its lessons come first');
    basics.forEach((l) => ok(l.steps.length >= 3 && l.steps.length <= 5, l.id + ': ' + l.steps.length + ' steps (want 3-5)'));
    info('chess basics: ' + basics.length + ' lessons, ' + basics.reduce((n, l) => n + l.steps.length, 0) + ' steps');
  }
  // "Win when you're ahead": the material in the text is the material on the board
  {
    const L = LESSONS.find((l) => l.id === 'end-convert'), st = L.steps[0], g = new Chess(st.fen);
    const lead = LG.material(g, 'w') - LG.material(g, 'b'), cw = LG.count(g, 'w'), cb = LG.count(g, 'b');
    ok(lead === st.lead && new RegExp('\\b' + lead + ' points').test(st.title + ' ' + st.text), 'end-convert: board is ' + lead + ' points ahead, step says ' + st.lead);
    ok(cw.q - cb.q === 1 && cb.b - cw.b === 1 && cw.p - cb.p === 1, 'end-convert: queen for a bishop plus a pawn, as the text says');
    ok(!/queen up|extra queen/i.test(JSON.stringify(L)), 'end-convert: still says "queen up" or "extra queen"');
    info('end-convert: White ' + LG.material(g, 'w') + ' vs Black ' + LG.material(g, 'b') + ' = +' + lead);
  }

  console.log('\n== Fallback bank ==');
  Object.entries(BANK.puzzles || {}).forEach(([t, list]) => {
    ok(list.length >= 6, 'bank ' + t + ': only ' + list.length + ' puzzles');
    list.forEach((p) => { const q = LG.normPuzzle({ fen: p[0], moves: p[1] }); if (ok(q, 'bank ' + t + ' puzzle replays')) legalFen(p[0], 'bank ' + t); });
    info('puzzles ' + t + ': ' + list.length + ' replay legally');
  });
  (BANK.hanging || []).forEach((fen) => { legalFen(fen, 'hanging bank'); const h = LG.hangingInfo(fen, ['w', 'b']); ok(h.length >= 1 && h.length <= 3, 'hanging bank: ' + h.length + ' hanging in ' + fen); });
  info('hanging: ' + (BANK.hanging || []).length + ' positions, 1-3 free pieces each');
  (BANK.threat || []).forEach(([before, u, okl]) => {
    legalFen(before, 'threat bank');
    const t = LG.threatsAfter(before, u);
    if (!ok(t && t.threats.length === 1, 'threat bank: expected exactly one threat ' + before + ' ' + u)) return;
    // unambiguous: the threatened piece is the ONLY one of theirs hanging after the move (and it can be saved)
    ok(LG.cleanThreat(before, u), 'threat bank: another piece is already hanging, so the answer is ambiguous ' + before + ' ' + u);
    ok(LG.load(t.fen).moves({ verbose: true }).some((x) => LG.saveCheck(t.fen, LG.uciOf(x), LG.VAL[t.threats[0].piece]).ok), 'threat bank: no saving move');
    okl.forEach((x) => ok(LG.load(t.fen).move(LG.toMove(x)), 'threat bank: ok move illegal ' + x));
  });
  info('threat: ' + (BANK.threat || []).length + ' positions, one threat each, nothing else hanging, saveable');
  // the three ambiguous items from code review must be rejected by the clean-threat test
  [['r3r1k1/pbp2ppp/1p1q4/3p4/3P1N2/2P1RP2/PP1Q2PP/5RK1 b - - 0 20', 'b7a6'], ['r7/1p1bkr2/4p3/p7/3bB3/P4N2/1P4PP/R3B2K w - - 0 27', 'e4g6'],
    ['r4rk1/pp3ppp/4p3/q1P1n3/2Q3P1/2N3P1/PP3P2/3R1RK1 w - - 6 20', 'c4b5']].forEach(([b, u]) => ok(!LG.cleanThreat(b, u), 'threat: ambiguous review item accepted ' + u));

  // lesson puzzles through PU.puzzles.query semantics (ANY listed theme matches): every multi-theme lesson still fills up
  console.log('\n== Puzzle queries (ANY-theme emulation over puzzles.json) ==');
  // puzzles.json v3: { t: theme names, p: [[id, fen, moves, rating, themeCodes, game]] } (older builds: a plain array with theme strings)
  const RAW = require('../puzzles.json');
  const ALPHA = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!#$%&()*+,-./:;<=>?@[]^_`{|}~';
  const DB = (Array.isArray(RAW) ? RAW : RAW.p).map(([id, fen, moves, rating, themes]) => ({ id, fen, moves: moves.split(' '), rating, themes: Array.isArray(RAW) ? themes.split(' ') : [...themes].map((c) => RAW.t[ALPHA.indexOf(c)]) }));
  const anyQuery = (o) => DB.filter((p) => o.themes.some((t) => p.themes.includes(t)) && p.rating >= o.minRating && p.rating <= o.maxRating);
  LESSONS.forEach((L) => L.steps.filter((s) => s.gen === 'puzzles').forEach((spec) => {
    const n = spec.count || 3;
    const got = LG.pickPuzzles(anyQuery({ themes: [spec.themes[0]], minRating: spec.min || 400, maxRating: spec.max || 1000 }), spec.themes, n);
    ok(got.length >= n && got.every((p) => spec.themes.every((t) => p.themes.includes(t))), L.id + ': query gave ' + got.length + ' of ' + n + ' puzzles with ' + spec.themes.join('+'));
    if (spec.themes.length > 1) {
      // what the old code did: limit 3n over ANY of the themes, then keep those with all of them
      const old = anyQuery({ themes: spec.themes, minRating: spec.min || 400, maxRating: spec.max || 1000 });
      const both = old.filter((p) => spec.themes.every((t) => p.themes.includes(t))).length;
      info(L.id + ': ' + got.length + '/' + n + ' (old limit-' + n * 3 + ' query kept ~' + (both / old.length * n * 3).toFixed(1) + ' on average)');
    }
  }));
  (BANK.blunder || []).forEach(([fen, u, safe, ref]) => {
    legalFen(fen, 'blunder bank');
    const g = LG.load(fen), m = g.move(LG.toMove(u));
    ok(m, 'blunder bank: candidate illegal ' + u);
    if (!safe) ok(m && g.move(LG.toMove(ref)), 'blunder bank: refutation illegal ' + ref);
  });
  info('blunder: ' + (BANK.blunder || []).filter((b) => !b[2]).length + ' unsafe + ' + (BANK.blunder || []).filter((b) => b[2]).length + ' safe');

  // the judge itself
  console.log('\n== checkStep / helpers ==');
  const hb = LG.hangingInfo('4k3/8/8/3n4/8/8/8/3RK3 w - - 0 1', ['w', 'b']);
  ok(hb.length === 1 && hb[0].sq === 'd5', 'hanging: undefended knight attacked by rook');
  ok(LG.hangingInfo('4k3/4p3/3n4/8/8/8/8/3RK3 w - - 0 1', ['b']).length === 0, 'hanging: defended knight attacked by rook is not hanging');
  ok(LG.hangingInfo('4k3/8/3n4/4P3/8/8/8/4K3 w - - 0 1', ['b']).some((h) => h.why === 'cheaper'), 'hanging: knight attacked by pawn counts');
  ok(LG.checkStep({ type: 'route', to: 'e5', n: 2 }, { at: 'e5', userMoves: 2 }).result === 'success', 'route: success');
  ok(LG.checkStep({ type: 'route', to: 'e5', n: 2 }, { at: 'f3', userMoves: 2 }).result === 'fail', 'route: out of moves');
  ok(LG.checkStep({ type: 'find-squares', answer: ['a1', 'b2'] }, { marks: ['b2', 'a1'] }).result === 'success', 'find-squares: match');
  ok(LG.checkStep({ type: 'find-squares', answer: ['a1'] }, { marks: ['a1', 'c3'] }).result === 'miss', 'find-squares: extra mark');
  const st = LG.load('k7/8/1K6/8/8/8/8/2Q5 w - - 0 1'); st.move('Qc7');
  ok(LG.checkStep({ type: 'play-vs-engine', goal: { mate: true, cap: 30 } }, { g: st, side: 'w', after: 'user', userMoves: 3 }).reason === 'stalemate', 'play-vs-engine: stalemate fails');
  ok(LG.starsFor(0, 5) === 3 && LG.starsFor(2, 5) === 2 && LG.starsFor(5, 5) === 1, 'stars');
  // a capture by the opponent mid-trade must not fail the conversion drill; the user's own move decides
  const cv = LESSONS.find((l) => l.id === 'end-convert').steps[1];
  const tr = LG.load('r1b2rk1/pp3ppp/8/8/8/2n5/PPP2PPP/3QK2R w K - 0 2'); // you are now behind
  ok(LG.checkStep(cv, { g: tr, side: 'w', after: 'opp', userMoves: 1 }).result === 'continue', 'convert: opponent capture mid-trade does not fail');
  ok(LG.checkStep(cv, { g: tr, side: 'w', after: 'user', userMoves: 2 }).reason === 'lead', 'convert: lead lost after your move fails');
  // a promotion with check next to their king is not safe; a check that hangs the checker is caught
  const pr = LG.load('3k4/4P3/4K3/8/8/8/8/8 w - - 0 1'); const pm = pr.move('e8=Q+');
  ok(LG.checkStep({ type: 'play-vs-engine', goal: { promote: true, cap: 12 } }, { g: pr, side: 'w', after: 'user', userMoves: 1, move: pm }).result === 'continue', 'promote: queen the king can take is not success');
  ok(LG.hangingInfo('4k3/8/8/8/8/8/3q4/4K3 w - - 0 1', ['b']).some((h) => h.sq === 'd2'), 'hanging: checking queen the king can take');
  // underpromotion: K+N (or K+B) vs K is a draw, so only a queen or rook counts
  const goalP = { type: 'play-vs-engine', goal: { promote: true, cap: 12 } };
  for (const [san, want] of [['e8=Q', 'success'], ['e8=R', 'success'], ['e8=N', 'not success'], ['e8=B', 'not success']]) {
    const g = LG.load('8/4P3/8/8/8/8/k7/4K3 w - - 0 1'), m = g.move(san);
    const r = LG.checkStep(goalP, { g, side: 'w', after: 'user', userMoves: 1, move: m }).result;
    ok(want === 'success' ? r === 'success' : r !== 'success', 'promote: ' + san + ' should be ' + want);
  }
  // saving the threatened piece while leaving an already-hanging pawn en prise is not a save (Nc3 attacked by b4, d4 by Nf5)
  const sv = '6k1/8/8/5n2/1p1P4/2N5/8/6K1 w - - 0 1';
  ok(LG.hangingInfo(sv, ['w']).length === 2, 'saveCheck setup: knight and pawn both hanging');
  ok(!LG.saveCheck(sv, 'c3a4', 3).ok, 'saveCheck: Na4 leaves the d4 pawn hanging');
  ok(LG.saveCheck(sv, 'c3e2', 3).ok, 'saveCheck: Ne2 saves the knight and guards d4');
  // draws by repetition say so
  const rp = new Chess(); ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8'].forEach((x) => rp.move(x));
  ok(LG.checkStep({ type: 'play-vs-engine', goal: { mate: true, cap: 30 } }, { g: rp, side: 'b', after: 'user', userMoves: 4 }).reason === 'repetition', 'draw by repetition is reported as repetition');
}

// ---------------- Stockfish checks ----------------
async function engineChecks() {
  const sf = new SF();
  const best = async (fen, depth) => (await sf.analyse(fen, { depth: depth || 14 })).lines[0];
  const fmt = (l) => (l.mate !== undefined ? 'mate ' + l.mate : (l.cp / 100).toFixed(2));
  const lesson = (id) => LESSONS.find((l) => l.id === id);
  const stepOf = (id, type, k) => lesson(id).steps.filter((s) => s.type === type)[k || 0];

  console.log('\n== Endgame claims (Stockfish 19) ==');
  // distance to mate from the drill positions vs the 3-star targets
  for (const [id, label] of [['mate-ladder', 'two rooks'], ['mate-kq', 'K+Q vs K'], ['mate-kr', 'K+R vs K']]) {
    const s = stepOf(id, 'play-vs-engine');
    const l = await best(s.fen, 30);
    ok(l.mate > 0, id + ': should be a forced mate');
    ok(l.mate <= s.goal.star3, id + ': mate in ' + l.mate + ' but the 3-star target is ' + s.goal.star3);
    info(label + ' (' + s.fen.split(' ')[0] + '): best play mates in ' + l.mate + '; 3 stars at <= ' + s.goal.star3 + ', hard cap ' + s.goal.cap);
  }
  const sq = lesson('end-square').steps;
  const f8 = await best(sq[0].fen, 26);
  ok(f8.cp !== undefined && Math.abs(f8.cp) <= 40, 'F8 should be a draw, got ' + fmt(f8));
  info('F8 square of the pawn, White to move: ' + fmt(f8) + ' (draw)');
  const q1 = await best(sq[1].fen, 22);
  ok(q1.mate > 0 || q1.cp >= 500, 'square quiz 1 (king outside, White to move) should win for White, got ' + fmt(q1));
  info('Square quiz, Ke6 White to move: ' + fmt(q1) + ' (pawn promotes)');
  const q2 = await best(sq[2].fen, 26);
  ok(q2.cp !== undefined && Math.abs(q2.cp) <= 40, 'square quiz 2 (Black to move) should draw, got ' + fmt(q2));
  info('Square quiz, Ke6 Black to move: ' + fmt(q2) + ' (caught)');

  const op = lesson('end-opposition').steps;
  const f9 = await best(op[0].fen, 26);
  ok(f9.mate > 0 || f9.cp >= 500, 'F9 should win, got ' + fmt(f9));
  info('F9 opposition, White to move: ' + fmt(f9));
  // every quiz option with an outcome claim (sf: win | draw | lose, for the side that plays it)
  for (const L of LESSONS) for (const [k, q] of L.steps.entries()) {
    if (q.type !== 'quiz') continue;
    for (const [j, o] of (q.options || []).entries()) {
      if (!o.sf) continue;
      const g = new Chess(q.fen), m = g.move(LG.toMove(o.move));
      if (!ok(m, L.id + ': quiz option ' + o.move + ' illegal')) continue;
      const l = g.game_over() ? { cp: 0 } : await best(g.fen(), 26);
      const v = -SF.score(l); // the opponent moves next: flip to the mover's view
      const got = v >= 500 ? 'win' : v <= -500 ? 'lose' : Math.abs(v) <= 40 ? 'draw' : 'unclear';
      ok(got === o.sf, L.id + ' step ' + (k + 1) + ': ' + m.san + ' should ' + o.sf + ', engine says ' + got + ' (' + fmt(l) + ' for the opponent)');
      ok((j === q.answer) === (o.sf === (q.options[q.answer].sf)), L.id + ' step ' + (k + 1) + ': only the answer should have its outcome');
      info(L.id + ' quiz "' + q.title + '": ' + m.san + ' -> ' + got + (j === q.answer ? ' (answer)' : ''));
    }
  }

  const cv = lesson('end-convert').steps[1];
  const f7 = await best(cv.fen, 18);
  ok(f7.mate > 0 || f7.cp >= 400, 'F7 should be clearly winning, got ' + fmt(f7));
  info('F7 conversion position: ' + fmt(f7));

  const kq = lesson('mate-kq').steps[1];
  { const g = new Chess(kq.fen); g.move('Qg1'); const l = await best(g.fen(), 20); ok(l.mate < 0, 'after Qg1 Black should be getting mated'); info('KQ quiz: after Qg1, ' + fmt(l) + ' (still winning)'); }

  console.log('\n== Opening steps (Stockfish 19) ==');
  for (const L of LESSONS.filter((x) => x.section === 'openings')) {
    for (const s of L.steps.filter((x) => x.type === 'play-best')) {
      const g = gameOf(s, L.id);
      const r = await sf.analyse(g.fen(), { depth: 16, multipv: 8 });
      const top = SF.score(r.lines[0]);
      const good = r.lines.filter((l) => top - SF.score(l) <= 80).map((l) => l.u);
      const san = (u) => new Chess(g.fen()).move(LG.toMove(u)).san;
      info(L.id + ' "' + s.title + '": engine-good moves ' + good.map(san).join(' ') + '; accepted ' + (s.accept || []).map(san).join(' '));
      ok(s.accept && s.accept.length, L.id + ': accept list empty');
      ok(good.includes(r.lines[0].u) && (s.accept || []).includes(r.lines[0].u), L.id + ': engine best ' + san(r.lines[0].u) + ' should be accepted');
      (s.accept || []).forEach((u) => {
        const l = r.lines.find((x) => x.u === u);
        ok(l && top - SF.score(l) <= 80, L.id + ': accepted ' + san(u) + ' is ' + (l ? (top - SF.score(l)) + 'cp' : 'far') + ' worse than best');
      });
    }
  }

  console.log('\n== Engine drills played out (user = SF depth 14, defender = SF as in the page) ==');
  const drills = [['mate-ladder', 0], ['mate-kq', 0], ['mate-kr', 0], ['end-square', 0], ['end-opposition', 0], ['end-convert', 0]];
  for (const [id] of drills) {
    const s = stepOf(id, 'play-vs-engine');
    const g = new Chess(s.fen), side = s.side;
    let userMoves = 0, v = { result: 'continue' };
    for (let ply = 0; ply < 200 && v.result === 'continue'; ply++) {
      const mover = g.turn();
      const r = await sf.analyse(g.fen(), { depth: mover === side ? 14 : (s.opp && s.opp.depth) || 8 });
      const m = g.move(LG.toMove(r.lines[0].u));
      if (mover === side) userMoves++;
      v = LG.checkStep(s, { g, side, after: mover === side ? 'user' : 'opp', userMoves, move: m });
    }
    ok(v.result === 'success', id + ': drill played well should succeed, got ' + v.result + ' (' + v.reason + ')');
    if (s.goal.star3) ok(userMoves <= s.goal.star3, id + ': good play took ' + userMoves + ' moves, more than the 3-star target ' + s.goal.star3);
    info(id + ': ' + v.result + ' (' + v.reason + ') in ' + userMoves + ' user moves');
  }

  console.log('\n== Bank re-check (Stockfish 19) ==');
  let bad = 0;
  for (const [fen, u, safe] of BANK.blunder || []) {
    const r = await sf.analyse(fen, { depth: 14 });
    const g = LG.load(fen); g.move(LG.toMove(u));
    const a = await sf.analyse(g.fen(), { depth: 14 });
    const drop = SF.score(r.lines[0]) + SF.score(a.lines[0]);
    if (!ok(safe ? drop <= 60 : drop >= 200, 'blunder bank label wrong at depth 14: ' + fen + ' ' + u + ' drop ' + drop)) bad++;
  }
  info('blunder labels re-checked at depth 14: ' + ((BANK.blunder || []).length - bad) + '/' + (BANK.blunder || []).length + ' agree');
  let pz = 0, pzn = 0;
  for (const [t, list] of Object.entries(BANK.puzzles || {})) for (const [fen, ms] of list) {
    pzn++;
    const m = ms.split(' '), g = LG.load(fen); g.move(LG.toMove(m[0]));
    const r = await sf.analyse(g.fen(), { depth: 14 });
    if (ok(r.lines[0].u === m[1] || r.lines[0].mate > 0 && (() => { const h = LG.load(g.fen()); h.move(LG.toMove(m[1])); return true; })(), 'bank ' + t + ': first move not best at depth 14 ' + fen)) pz++;
  }
  info('bank puzzles, first move is the engine\'s best at depth 14: ' + pz + '/' + pzn);
  sf.quit();
}

(async () => {
  staticChecks();
  if (!quick) await engineChecks();
  console.log('\n' + (fail ? 'FAILED' : 'ALL PASSED') + ': ' + pass + ' checks passed, ' + fail + ' failed');
  process.exitCode = fail ? 1 : 0;
})();
