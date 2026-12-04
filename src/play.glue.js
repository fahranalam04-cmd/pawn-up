  // ---------- the coach (coach.js: move ratings and explanations, tested against Stockfish in Node) ----------
  const Coach = window.PUCoachFactory(Chess);
  const { wpW, wpFor, mateFor, evText, cpScore, terminalEval, parseB, numbered, whoFor, goodPoints, standing, joinPts } = Coach;

  // One shared analysis per position, used by the coach, the eval bar and Game Review:
  // { e, pv, lines: [{ u, e, pv }] } with scores from White's point of view, best line first.
  const DEPTH = 14;
  const cache = new Map();
  function analysis(fen, tag) {
    if (cache.has(fen)) return cache.get(fen);
    const t = terminalEval(new Chess(fen));
    const p = t ? Promise.resolve({ e: t, pv: [], lines: [], terminal: true })
      : Engine.analyse(fen, { depth: DEPTH, multipv: 3, movetime: 2500, tag: tag || 'coach' }).then((r) => {
        if (!r || !r.lines.length) { cache.delete(fen); return null; }
        const lines = r.lines.map((l) => ({ u: l.pv[0], e: l.mate !== undefined ? { mate: l.mate } : { cp: l.cp }, pv: l.pv.slice(0, 12) }));
        return { e: lines[0].e, pv: lines[0].pv, lines };
      });
    cache.set(fen, p);
    if (cache.size > 400) cache.delete(cache.keys().next().value);
    return p;
  }
  // smaller copy for saving in localStorage
  const slim = (a) => ({ e: a.e, pv: a.pv.slice(0, 10), lines: a.lines.map((l) => ({ u: l.u, e: l.e, pv: l.pv.slice(0, 8) })), terminal: a.terminal || undefined });

  // ---------- board ----------
  const Board = window.PU.Board;
  const moveSound = (m, g, opp) => window.PU.moveSound(m, g, opp);
