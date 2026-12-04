
  // Real puzzles from the Lichess puzzle database (CC0), each played and rated by hundreds to thousands of people.
  // Entry: [id, position before the opponent's move, moves in UCI (the first is the opponent's), rating, themes, game]
  const PUZZLES = /*PUZZLES*/.map(([id, fen, moves, rating, themes, game], i) => {
    const t = themes ? themes.split(' ') : [];
    return { id, fen, moves: moves.split(' '), rating, themes: t, game, n: i + 1, cat: catOf(t) };
  });
  const BY_ID = Object.fromEntries(PUZZLES.map((p) => [p.id, p]));
  const MIN_R = PUZZLES.reduce((m, p) => Math.min(m, p.rating), 9999), MAX_R = PUZZLES.reduce((m, p) => Math.max(m, p.rating), 0);

  const ICON = {
    ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    bad: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    move: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    bulb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>'
  };
  const $ = (id) => document.getElementById(id);
  const PU = window.PU;
  const sfx = PU.sfx;
  const uci = (m) => m.from + m.to + (m.promotion || '');
  const parseUci = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' });
  const PIECE = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
  function goalOf(p) {
    const m = p.themes.find((t) => /^mateIn\d$/.test(t));
    if (m) { const n = +m.slice(6); return 'Find checkmate in ' + n + (n === 1 ? ' move.' : n === 5 ? '+ moves.' : ' moves.'); }
    if (p.cat === 'defence') return 'Find the move that saves your position.';
    const mine = p.moves.length / 2;
    return mine === 1 ? 'Find the best move.' : 'Find the best move. ' + mine + ' moves to find.';
  }

  // ---------- saved progress (this browser only) ----------
  const KEY = 'pawnup.v2';
  const fresh = () => ({ rating: 400, streak: 0, best: 0, solved: [], missed: [], seen: [], history: [], filter: 'all', played: 0, pieces: 'cburnett', trail: [], pos: -1 });
  let S = fresh();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) S = Object.assign(fresh(), JSON.parse(raw));
    else {
      // carry rating and settings over from the first version's practice puzzles
      const old = JSON.parse(localStorage.getItem('pawnup.v1') || 'null');
      if (old) for (const k of ['rating', 'best', 'played', 'pieces']) if (old[k] !== undefined) S[k] = old[k];
    }
  } catch (e) {}
  if (S.filter !== 'all' && !CAT[S.filter]) S.filter = 'all';
  // every puzzle you have been shown counts as seen (solved, missed, skipped or looked up), so none comes back
  // by itself. Older saves only tracked solved and missed puzzles and the recent trail.
  if (!S.seenV) { S.seen = [...new Set([].concat(S.seen || [], S.solved, S.missed, S.trail))]; S.seenV = 1; }
  let SEEN = new Set(S.seen), SOLVED = new Set(S.solved), MISSED = new Set(S.missed);
  const PIECE_SETS = window.PU_PIECE_SETS;
  // the new Neo-style set becomes everyone's default once; any set can still be picked after that
  if (!S.classicV) { S.pieces = 'cburnett'; S.classicV = 1; }
  if (!PIECE_SETS[S.pieces]) S.pieces = 'cburnett';
  document.documentElement.dataset.pieces = S.pieces;
  const save = () => {
    S.seen = [...SEEN]; S.solved = [...SOLVED]; S.missed = [...MISSED];
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  };

  // ---------- puzzle state ----------
  let P = null, game = null, step = 0, player = 'w';
  let lastMove = null, mark = null, hintSq = [];
  let phase = 'play';      // play | busy | done | shown
  let failed = false, hinted = false, practice = false, hintLevel = 0;
  let deltaTimer = null, loadToken = 0;

  const board = new PU.Board($('board'), {
    movable: () => (P && game && phase === 'play' && game.turn() === player ? player : null),
    onMove: (from, to, promo) => tryMove(from, to, promo)
  });
  function render(opts) {
    board.flip = player === 'b';
    board.hints = hintSq;
    board.badge = mark;
    board.set(game, lastMove, opts);
  }
  const later = (ms, fn) => { const token = loadToken; setTimeout(() => { if (token === loadToken) fn(); }, ms); };

  function pickNext(avoid) {
    avoid = new Set([].concat(avoid || []));
    const f = S.filter;
    const pool = f === 'all' ? PUZZLES : PUZZLES.filter((p) => p.cat === f);
    let cands = pool.filter((p) => !SEEN.has(p.id) && !avoid.has(p.id));
    // everything here has been seen: bring back the ones you missed, for practice
    if (!cands.length) cands = pool.filter((p) => MISSED.has(p.id) && !avoid.has(p.id));
    if (!cands.length) return null;
    // the puzzles closest to your rating (at least 30 of them, or all within 75 points)...
    const r = S.rating;
    cands.sort((a, b) => Math.abs(a.rating - r) - Math.abs(b.rating - r));
    const within = cands.filter((p) => Math.abs(p.rating - r) <= 75);
    let near = within.length >= 30 ? within : cands.slice(0, 30);
    // ...preferring a different kind of tactic from the last few you saw
    if (f === 'all') {
      const recent = S.trail.slice(-5).map((id) => BY_ID[id] && BY_ID[id].cat);
      const fresh2 = near.filter((p) => !recent.includes(p.cat));
      if (fresh2.length) near = fresh2;
    }
    return near[Math.floor(Math.random() * near.length)];
  }

  function load(p, asPractice) {
    ++loadToken;
    P = p; game = new Chess(p.fen); step = 1;
    player = game.turn() === 'w' ? 'b' : 'w';   // the first move is your opponent's; you play the other side
    lastMove = null; mark = null; hintSq = []; board.clearAnno(); board.arrows = [];
    phase = 'busy'; failed = false; hinted = false; hintLevel = 0; practice = !!asPractice;
    if (!practice) SEEN.add(p.id);
    const side = player === 'w' ? 'White' : 'Black';
    $('turnChip').className = 'turn-chip ' + player;
    $('meDot').className = 'side-dot ' + player;
    $('oppDot').className = 'side-dot ' + (player === 'w' ? 'b' : 'w');
    $('turnChip').innerHTML = '<span class="pc ' + player + 'k"></span>';
    $('turnText').textContent = side + ' to move';
    $('goalText').textContent = S.filter === 'all' ? goalOf(p) : CAT[p.cat].label + ' · ' + goalOf(p);
    $('pzNum').textContent = 'Rated ' + p.rating;
    const revisit = practice && !asPractice.retry;
    const note = practice ? (revisit ? 'Solve it again for practice. This try won’t change your rating.' : 'This try won’t change your rating.') : '';
    setFeedback('neutral', 'Watch your opponent’s move…', '');
    $('prevBtn').disabled = S.pos <= 0;
    save();
    syncButtons();
    render({ animate: false });
    // play the opponent's move that sets up the puzzle, like on chess.com
    later(450, () => {
      const mv = game.move(parseUci(p.moves[0]));
      lastMove = { from: mv.from, to: mv.to };
      PU.moveSound(mv, game, true);
      phase = 'play';
      render();
      setFeedback('neutral', practice ? (revisit ? 'You’ve played this one' : 'Practice run') : 'Your move',
        (practice ? note + ' ' : '') + 'Your opponent played ' + mv.san + '.');
      syncButtons();
    });
  }

  function finishAll() {
    P = null; phase = 'done';
    setFeedback('good', 'You finished every puzzle here!',
      '<p>Great work. Pick another theme, or reset your progress below to play them again. Your rating is kept.</p>');
    $('turnText').textContent = 'All done';
    $('goalText').textContent = 'Every puzzle in this set is solved.';
    syncButtons();
  }

  // ---------- feedback panel ----------
  function setFeedback(kind, title, body) {
    const fb = $('feedback');
    fb.className = 'card feedback' + (kind === 'good' ? ' good' : kind === 'bad' ? ' bad' : '');
    $('fbIco').innerHTML = kind === 'good' ? ICON.ok : kind === 'bad' ? ICON.bad : kind === 'hint' ? ICON.bulb : kind === 'eye' ? ICON.eye : ICON.move;
    $('fbTitle').textContent = title;
    $('fbBody').innerHTML = body || '';
  }
  function explainBody() {
    // solution in normal notation, replayed from the start
    const g = new Chess(P.fen);
    const sans = P.moves.map((u) => { const m = g.move(parseUci(u)); return m ? m.san : u; });
    const mine = sans.slice(1).map((s, i) => (i % 2 === 0 ? '<b>' + s + '</b>' : s)).join('  ');
    const tags = [CAT[P.cat].label].concat(P.themes.filter((t) => NAMES[t] && NAMES[t] !== CAT[P.cat].label && !CAT[P.cat].themes.includes(t)).map((t) => NAMES[t]));
    const uniq = [...new Set(tags)].slice(0, 4);
    const pattern = P.themes.find((t) => PATTERNS[t]);
    const gameLink = P.game ? ' · <a href="https://lichess.org/' + P.game + '" target="_blank" rel="noopener">See the real game</a>' : '';
    return '<div class="tags">' + uniq.map((t) => '<span class="theme-tag">' + t + '</span>').join('') + '</div>'
      + '<p>' + CAT[P.cat].tip + '</p>'
      + (pattern ? '<p class="pattern">' + PATTERNS[pattern] + '</p>' : '')
      + '<div class="line">Opponent: ' + sans[0] + ' · Solution: ' + mine + gameLink + '</div>';
  }
  function syncButtons() {
    const playing = phase === 'play' || phase === 'busy';
    $('hintBtn').disabled = !P || !playing;
    $('solBtn').disabled = !P || !playing;
    $('retryBtn').disabled = !P || playing;
    $('skipBtn').hidden = !playing;
    $('nextBtn').hidden = playing;
    $('retryBtn').style.gridColumn = playing ? '' : '1 / -1';
    renderStats();
  }

  // ---------- rating ----------
  function expected(pr) { return 1 / (1 + Math.pow(10, (pr - S.rating) / 400)); }
  function showDelta(d) {
    const el = $('delta');
    el.textContent = d > 0 ? '+' + d : d < 0 ? '−' + Math.abs(d) : '±0';
    el.className = 'delta show ' + (d > 0 ? 'up' : d < 0 ? 'down' : 'flat');
    clearTimeout(deltaTimer);
    deltaTimer = setTimeout(() => { el.className = 'delta'; }, 4000);
  }
  function applyResult(kind) {
    // kind: ok | bad | help. Called once per puzzle.
    if (practice) return 0;
    const k = S.played < 15 ? 40 : 28;
    let d = 0;
    if (kind === 'ok') { d = Math.max(2, Math.round(k * (1 - expected(P.rating)))); S.streak++; S.best = Math.max(S.best, S.streak); }
    if (kind === 'bad') { d = -Math.max(2, Math.round(k * expected(P.rating))); S.streak = 0; }
    S.rating = Math.max(100, S.rating + d);
    S.played++;
    S.history.push(kind); S.history = S.history.slice(-24);
    if (kind === 'bad') MISSED.add(P.id);
    save(); showDelta(d); renderStats();
    return d;
  }
  function markSolved() {
    if (practice) return;
    SOLVED.add(P.id);
    if (!failed) MISSED.delete(P.id);
    save();
  }
  function renderStats() {
    $('ratingNum').textContent = S.rating;
    $('meRating').textContent = '(' + S.rating + ')';
    $('streakNum').textContent = S.streak;
    $('bestNum').textContent = S.best;
    $('solvedNum').textContent = SOLVED.size.toLocaleString();
    $('history').innerHTML = S.history.map((h) => '<i class="' + h + '" title="' + (h === 'ok' ? 'Solved' : h === 'bad' ? 'Missed' : 'Solved with a hint') + '"></i>').join('');
    $('countText').textContent = PUZZLES.length.toLocaleString() + ' puzzles from real games · rated ' + MIN_R + '–' + MAX_R + ' · ' + (PUZZLES.length - SEEN.size).toLocaleString() + ' you haven’t seen';
    $('soundLabel').textContent = PU.sound.muted ? 'Sound off' : 'Sound on';
    $('soundBtn').setAttribute('aria-pressed', String(!PU.sound.muted));
    $('soundWave').style.display = PU.sound.muted ? 'none' : '';
    document.querySelectorAll('#sets .set-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pieces === S.pieces)));
    document.querySelectorAll('#sndSets .set-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.snd === PU.sound.style)));
    $('sndCustom').hidden = PU.sound.style !== 'custom';
    document.querySelectorAll('#sndCustom [data-st]').forEach((el) => { el.textContent = PU.sound.hasCustom(el.dataset.st) ? '✓ saved' : ''; });
    const ps = PIECE_SETS[S.pieces];
    $('pieceCredit').textContent = 'Pieces: ' + ps.name + ' by ' + ps.by + ', ' + ps.lic;
    $('themeSel').value = S.filter;
  }

  // ---------- moves ----------
  function expectedMove() {
    const u = P.moves[step];
    if (!u) return null;
    const m = game.move(parseUci(u)); if (m) game.undo();
    return m;
  }
  function tryMove(from, to, promo) {
    if (phase !== 'play') return;
    const prevLast = lastMove;
    const mv = game.move({ from, to, promotion: promo || 'q' });
    if (!mv) { render(); return; }
    phase = 'busy'; hintSq = [];
    lastMove = { from, to };
    PU.moveSound(mv, game);
    judge(mv, prevLast);
  }

  function judge(mv, prevLast) {
    // Lichess solutions are "only moves": play the listed move, or any move that checkmates.
    const mate = game.in_checkmate();
    const lastStep = step >= P.moves.length - 1;
    const correct = mate || uci(mv) === P.moves[step];
    if (correct) {
      mark = { sq: mv.to, kind: 'ok', ico: ICON.ok };
      render();
      if (mate || lastStep) return solved();
      sfx.good();
      setFeedback('good', 'Best move! Keep going.', '');
      later(480, reply);
    } else {
      mark = { sq: mv.to, kind: 'bad', ico: ICON.bad };
      render(); sfx.bad();
      let d = null;
      if (!failed && !hinted) { failed = true; d = applyResult('bad'); }
      else failed = true;
      const msg = d !== null && !practice ? 'Rating ' + (d < 0 ? '−' + Math.abs(d) : '±0') + '. Look again: checks, captures, threats.' : 'Look again: checks, captures, threats.';
      setFeedback('bad', 'Not quite. Try again.', '<p>' + msg + '</p>');
      // the wrong move slides back
      later(800, () => { game.undo(); lastMove = prevLast; mark = null; phase = 'play'; render(); syncButtons(); });
    }
  }

  function reply() {
    const r = P.moves[step + 1];
    mark = null;
    const mv = r ? game.move(parseUci(r)) : null;
    if (!mv) return solved();
    lastMove = { from: mv.from, to: mv.to };
    PU.moveSound(mv, game, true);
    step += 2;
    hintLevel = 0;
    phase = 'play';
    render();
    setFeedback('neutral', 'Opponent played ' + mv.san + '. Your move.', '');
    syncButtons();
  }

  function solved() {
    phase = 'done';
    markSolved();
    let title = 'Solved!';
    if (!failed && !hinted) { const d = applyResult('ok'); title = practice ? 'Solved!' : 'Solved! Rating +' + d; }
    else if (!failed && hinted) { applyResult('help'); title = practice ? 'Solved!' : 'Solved with a hint'; }
    else if (failed) title = 'Solved on a later try';
    sfx.solved();
    setFeedback('good', title, explainBody());
    syncButtons();
  }

  function showSolution() {
    if (!P || (phase !== 'play')) return;
    if (!failed && !hinted) applyResult('bad');
    else if (!failed && hinted && !practice) { MISSED.add(P.id); save(); }
    failed = true;
    phase = 'shown';
    game = new Chess(P.fen);
    const setup = game.move(parseUci(P.moves[0]));
    step = 1; lastMove = { from: setup.from, to: setup.to }; mark = null; hintSq = [];
    render(); syncButtons();
    setFeedback('eye', 'Watch the solution', '');
    let i = 1;
    const playNext = () => {
      if (i >= P.moves.length) { setFeedback('eye', 'Here’s how it works', explainBody()); syncButtons(); return; }
      const mv = game.move(parseUci(P.moves[i]));
      lastMove = { from: mv.from, to: mv.to };
      PU.moveSound(mv, game, i % 2 === 0);
      render(); i++; later(800, playNext);
    };
    later(450, playNext);
  }

  function hint() {
    if (phase !== 'play') return;
    const exp = expectedMove();
    if (!exp) return;
    if (!hinted && !failed) hinted = true;
    hintLevel = 2;
    hintSq = [exp.from, exp.to];
    render();
    setFeedback('hint', 'Move your ' + PIECE[exp.piece] + ' to ' + exp.to + '.',
      '<p>Now make the move on the board.' + (practice || failed ? '' : ' Your rating won’t change for this one.') + '</p>');
  }

  // ---------- buttons ----------
  const rated = (id) => SOLVED.has(id) || MISSED.has(id);
  function open(id) {
    const p = BY_ID[id];
    if (p) load(p, rated(id) ? { retry: false } : false);
  }
  function next() {
    if (S.pos < S.trail.length - 1) { S.pos++; save(); open(S.trail[S.pos]); return; }
    const n = pickNext(S.trail.concat(P ? [P.id] : [])) || pickNext(P && P.id);
    if (!n) { finishAll(); $('prevBtn').disabled = S.pos < 0 || !S.trail.length; return; }
    S.trail.push(n.id);
    if (S.trail.length > 200) S.trail = S.trail.slice(-200);
    S.pos = S.trail.length - 1;
    load(n);
  }
  function back() {
    if (phase === 'busy') return;
    // from the "all done" screen, step back onto the last puzzle in the trail
    if (!P && S.trail.length) { S.pos = S.trail.length - 1; open(S.trail[S.pos]); return; }
    if (S.pos <= 0) return;
    S.pos--; save(); open(S.trail[S.pos]);
  }
  $('prevBtn').addEventListener('click', back);
  $('fwdBtn').addEventListener('click', () => { if (phase !== 'busy') next(); });
  $('nextBtn').addEventListener('click', next);
  $('skipBtn').addEventListener('click', () => { if (phase === 'play') next(); });
  $('hintBtn').addEventListener('click', hint);
  $('solBtn').addEventListener('click', showSolution);
  $('retryBtn').addEventListener('click', () => { if (P) load(P, { retry: true }); });
  $('soundBtn').addEventListener('click', () => { PU.sound.muted = !PU.sound.muted; renderStats(); if (!PU.sound.muted) sfx.move(); });
  $('sets').addEventListener('click', (e) => {
    const b = e.target.closest('.set-btn'); if (!b) return;
    S.pieces = b.dataset.pieces; document.documentElement.dataset.pieces = S.pieces;
    save(); renderStats();
  });
  $('sndSets').addEventListener('click', (e) => {
    const b = e.target.closest('.set-btn'); if (!b) return;
    PU.sound.style = b.dataset.snd; renderStats();
    sfx.move(); setTimeout(() => sfx.capture(), 380);
  });
  $('sndCustom').addEventListener('change', (e) => {
    const inp = e.target.closest('input[type=file]'); if (!inp || !inp.files[0]) return;
    const f = inp.files[0], k = inp.dataset.kind, st = document.querySelector('#sndCustom [data-st="' + k + '"]');
    if (f.size > 1024 * 1024) { st.textContent = 'Too big (max 1 MB)'; inp.value = ''; return; }
    const rd = new FileReader();
    rd.onload = () => PU.sound.setCustom(k, rd.result).then((ok) => {
      inp.value = '';
      if (!ok) { PU.sound.setCustom(k, null); st.textContent = 'Couldn’t play that file'; return; }
      renderStats();
      if (k === 'capture') sfx.capture(); else if (k === 'check') sfx.check(); else if (k === 'castle') sfx.castle(); else sfx.move();
    });
    rd.readAsDataURL(f);
  });
  // theme picker: "Mixed" plus every tactic type, with how many puzzles each has
  $('themeSel').innerHTML = '<option value="all">Mixed (recommended)</option>' + CATS.map(([k, label]) => {
    const n = PUZZLES.filter((p) => p.cat === k).length;
    return n ? '<option value="' + k + '">' + label + ' (' + n.toLocaleString() + ')</option>' : '';
  }).join('');
  $('themeSel').addEventListener('change', () => {
    S.filter = $('themeSel').value; save(); renderStats();
    // jump straight to a puzzle of the chosen type, adding it to your history
    if (phase === 'busy') return;
    S.pos = S.trail.length - 1;
    const fits = P && (S.filter === 'all' || P.cat === S.filter);
    if (!fits || phase === 'done' || phase === 'shown') next();
  });
  function resetUI() {
    $('resetWrap').innerHTML = '<button class="linkish" id="resetBtn" type="button">Reset progress</button>';
    $('resetBtn').addEventListener('click', () => {
      $('resetWrap').innerHTML = '<span class="confirm">Start over at 400? <button class="btn" id="resetYes" type="button">Reset</button><button class="btn" id="resetNo" type="button">Cancel</button></span>';
      $('resetYes').addEventListener('click', () => {
        const pcs = S.pieces; S = fresh(); S.pieces = pcs; S.seenV = 1;
        SEEN = new Set(); SOLVED = new Set(); MISSED = new Set();
        save(); resetUI(); showDelta(0); next();
      });
      $('resetNo').addEventListener('click', resetUI);
    });
  }
  resetUI();
  document.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input,textarea,select')) return;
    if (document.body.dataset.view && document.body.dataset.view !== 'puzzles') return;
    if ((e.key === 'Enter' || e.key === 'ArrowRight') && !$('nextBtn').hidden) { e.preventDefault(); next(); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
    if (e.key === 'h' || e.key === 'H') hint();
  });

  if (typeof Chess === 'undefined') {
    setFeedback('bad', 'The chess engine didn’t load', '<p>Check your internet connection and reload the page.</p>');
    return;
  }
  renderStats();
  S.pos = S.trail.length - 1;
  if (S.pos >= 0 && !rated(S.trail[S.pos]) && BY_ID[S.trail[S.pos]]) open(S.trail[S.pos]); else next();
})();
