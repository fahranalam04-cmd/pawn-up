
// The Puzzles tab: board, modes (Rated, Practice, Review, Rush, Daily), the Difficulty control, saved progress and the
// progression panel. Pure logic lives in puzzle.head.js (PU.pz) and tiers.js (PU.tiers); XP, goals and mastery in
// progress.js (PU.progress).
(function () {
  'use strict';
  const PU = window.PU;
  const pz = PU.pz;
  const TR = PU.tiers && PU.tiers.TIERS && PU.tiers.TIERS.length ? PU.tiers : null;
  const { CATS, CAT, PATTERNS, NAMES } = pz;

  // Real puzzles from the Lichess puzzle database (CC0), each played and rated by hundreds to thousands of people.
  const PUZZLES = pz.decode(/*PUZZLES*/);
  const BY_ID = Object.fromEntries(PUZZLES.map((p) => [p.id, p]));
  const known = (id) => Object.prototype.hasOwnProperty.call(BY_ID, id);
  const MIN_R = PUZZLES.reduce((m, p) => Math.min(m, p.rating), 9999), MAX_R = PUZZLES.reduce((m, p) => Math.max(m, p.rating), 0);

  const ICON = {
    ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    bad: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    move: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    bulb: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/></svg>'
  };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const VIEW = $('view-puzzles');
  const sfx = PU.sfx;
  const uci = (m) => m.from + m.to + (m.promotion || '');
  const parseUci = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || 'q' });
  const PIECE = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
  const PHASE_TAGS = new Set(['endgame', 'rookEndgame', 'pawnEndgame', 'bishopEndgame', 'knightEndgame', 'queenEndgame', 'queenRookEndgame', 'opening', 'middlegame']);
  const MODES = ['rated', 'practice', 'review', 'rush', 'daily'];
  function goalOf(p) {
    const m = p.themes.find((t) => /^mateIn\d$/.test(t));
    if (m) { const n = +m.slice(6); return 'Find checkmate in ' + n + (n === 1 ? ' move.' : n === 5 ? '+ moves.' : ' moves.'); }
    if (p.cat === 'defence') return 'Find the move that saves your position.';
    return plainGoal(p);
  }
  // Rated and Rush don't give the theme away (not even "checkmate") until the puzzle is over
  function plainGoal(p) {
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
  // every puzzle you have been shown counts as seen (solved, missed, skipped or looked up), so none comes back
  // by itself. Older saves only tracked solved and missed puzzles and the recent trail.
  if (!S.seenV) { S.seen = [...new Set([].concat(S.seen || [], S.solved, S.missed, S.trail))]; S.seenV = 1; }
  // Ids from older puzzle sets stay in the saved lists (so nothing is lost if they come back) but are skipped here.
  let SEEN = new Set(S.seen), SOLVED = new Set(S.solved), MISSED = new Set(S.missed), FIN = new Set(S.fin || []);
  let unseenN = PUZZLES.reduce((n, p) => n + (SEEN.has(p.id) ? 0 : 1), 0);
  S.trail = (S.trail || []).filter(known);
  S.pos = Math.min(S.pos, S.trail.length - 1);
  const PIECE_SETS = window.PU_PIECE_SETS;
  // the new Neo-style set becomes everyone's default once; any set can still be picked after that
  if (!S.classicV) { S.pieces = 'cburnett'; S.classicV = 1; }
  if (!PIECE_SETS[S.pieces]) S.pieces = 'cburnett';
  document.documentElement.dataset.pieces = S.pieces;
  // v3 fields: mode, practice themes, review queue { id: [box, dueDay] }, reviews done today, rush best, daily results
  // Difficulty (added later, so older saves get DIFF0, which is exactly the old Rated behaviour):
  //   kind 'offset' = rated, around your rating plus `off` (-300, 0 = Normal, +300, +600);
  //   kind 'tier'   = puzzles from one named tier only, unrated unless `rated`; `miss` = its own misses in a row.
  //   stats = { tierId: [solved first try, attempted] } over every finished puzzle (not replays), whatever the mode.
  // lkeys = { puzzleId: 1 | 2 } for ladder puzzles in the trail (1 = unrated practice, 2 = rated; see TR.ladderKey), so Back or a
  // reload never makes an unrated one rated and a rated one keeps counting its misses on the ladder.
  const DIFF0 = { kind: 'offset', off: 0, tier: '', rated: false, miss: 0, stats: {} };
  const defaults = { pmode: 'rated', pthemes: [], review: {}, revDay: { d: '', n: 0 }, revRecent: [], rushBest: 0, rushLast: null, daily: {}, dkeys: {}, missRun: 0, ptips: {}, tipOff: 0, diff: DIFF0, lkeys: {} };
  for (const k in defaults) if (S[k] === undefined || S[k] === null) S[k] = JSON.parse(JSON.stringify(defaults[k]));
  function normDiff() {
    const d = S.diff = Object.assign(JSON.parse(JSON.stringify(DIFF0)), S.diff && typeof S.diff === 'object' ? S.diff : {});
    if (d.kind !== 'tier' || !TR) d.kind = 'offset';
    if (!TR || !TR.OFFSETS.some((o) => o.off === d.off)) d.off = 0;
    if (!TR || !TR.byId(d.tier)) d.tier = TR ? TR.tierOf(S.rating).id : '';
    d.rated = d.rated === true; d.miss = Math.max(0, +d.miss || 0);
    if (!d.stats || typeof d.stats !== 'object' || Array.isArray(d.stats)) d.stats = {};
    if (!S.lkeys || typeof S.lkeys !== 'object') S.lkeys = {};
  }
  normDiff();
  // The puzzle path (src/path.js), saved as S.path in this same key. Older saves have none: they get the default for their
  // rating (start in the zone of their tier, earlier zones open to replay). Ids the pool no longer has are dropped.
  const PATH = PU.path && PU.path.ZONES && PU.path.ZONES.length && TR ? PU.path : null;
  function normPath() { if (PATH) S.path = PATH.norm(S.path, S.rating, known); }
  normPath();
  // Never written once another tab has saved (PU.progress.stale: this copy is out of date, a banner asks for a reload)
  // or while a restore is about to reload the page (PU.progress.frozen). Checked at write time, not at boot.
  const mayWrite = () => !(PU.progress && (PU.progress.stale || PU.progress.frozen));
  const save = () => {
    S.seen = [...SEEN]; S.solved = [...SOLVED]; S.missed = [...MISSED]; S.fin = [...FIN];
    if (!mayWrite()) return;
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  };
  const todayKey = () => pz.dayKey(new Date());
  const today = () => pz.dayNum(todayKey());

  // One-time upgrade of a v2 save: a theme filter becomes Practice mode, missed puzzles fill the Review queue
  // (spread 15 a day), and past solves count toward XP and theme mastery. Nothing is reset.
  function upgrade() {
    if (S.v3) return;
    if (S.filter && S.filter !== 'all') {
      const t = pz.chipOf(S.filter);
      if (CAT[t] || PATTERNS[t]) { S.pmode = 'practice'; S.pthemes = [t]; }
    }
    pz.reviewImport(S.review, S.missed.filter((id) => known(id) && !S.review[id]), today());
    if (PU.progress && PU.progress.importLegacy && (SOLVED.size || MISSED.size)) {
      const attempts = [];
      SOLVED.forEach((id) => { const p = BY_ID[id]; if (p) attempts.push({ themes: pz.tacticsOf(p.themes), s: MISSED.has(id) ? 0.5 : 1 }); });
      let missOnly = 0;
      MISSED.forEach((id) => { if (SOLVED.has(id)) return; missOnly++; const p = BY_ID[id]; if (p) attempts.push({ themes: pz.tacticsOf(p.themes), s: 0 }); });
      PU.progress.importLegacy({ xp: 10 * SOLVED.size + 2 * missOnly, attempts, rating: S.rating });
    }
    S.v3 = 1;
    save();
  }

  // ---------- puzzle state ----------
  let P = null, game = null, step = 0, player = 'w';
  let lastMove = null, mark = null, hintSq = [];
  let phase = 'play';      // play | busy | done | shown
  let failed = false, hinted = false, hintLevel = 0;
  let cur = { mode: 'rated', replay: false, retry: false, daily: null, ladder: null, unr: false };
  let recorded = false, ratingBefore = 0;
  let deltaTimer = null, loadToken = 0;
  let mode = MODES.includes(S.pmode) && S.pmode !== 'rush' ? S.pmode : 'rated';
  let dailyOff = 0, reviewIdle = false;
  // screen: 'home' (the path map) or 'board'. mode 'path' = playing a path stop (never saved as S.pmode).
  // pathEnd: the result of the stop that just ended (shown on the board until you go back to the map).
  let screen = 'board', pathEnd = null;
  const pset = { n: 0, clean: 0 };
  const rush = { on: false, end: 0, score: 0, strikes: 0, k: 0, ids: new Set(), R: 0, timer: null, recent: [], newBest: false };
  // cur.unr: a ladder puzzle played as unrated practice (the Rated tab, but your rating doesn't move)
  const unrated = () => cur.replay || cur.mode !== 'rated' || cur.unr;
  const dm = () => (PU.progress ? PU.progress.mode : 'full');

  const board = new PU.Board($('board'), {
    movable: () => (P && game && phase === 'play' && game.turn() === player ? player : null),
    onMove: (from, to, promo) => tryMove(from, to, promo)
  });
  // "Type a move" sits under the board, after the "You" bar
  if (board.mountInput) { const frame = $('board').parentNode; board.mountInput(frame && frame.nextElementSibling); }
  function render(opts) {
    board.flip = player === 'b';
    board.hints = hintSq;
    board.badge = mark;
    board.set(game, lastMove, opts);
  }
  const later = (ms, fn) => { const token = loadToken; setTimeout(() => { if (token === loadToken) fn(); }, ms); };
  const reduceMotion = () => !!(PU.reduced && PU.reduced());
  // Status text for a move waits until its piece has finished sliding (0.2 s), and is dropped if other feedback arrived meanwhile.
  let fbSeq = 0;
  const afterSlide = (fn) => { const seq = fbSeq; later(reduceMotion() ? 0 : 260, () => { if (seq === fbSeq) fn(); }); };
  // After Next, Skip or a mode change, bring the board back into view if (and only if) it has scrolled away.
  function ensureBoardVisible() {
    try {
      const el = $('board'), r = el && el.getBoundingClientRect && el.getBoundingClientRect();
      if (!r || !r.width) return;
      const vh = window.innerHeight || document.documentElement.clientHeight || 0;
      const shown = Math.min(r.bottom, vh) - Math.max(r.top, 0);
      if (shown >= Math.min(r.height, vh) * 0.6) return;   // already (mostly) in view: never jerk the page
      const target = (mode === 'path' ? $('pathBar') : $('pzModes')) || el;
      target.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
    } catch (e) {}
  }
  let booted = false;

  // ---------- picking ----------
  const recentServed = () => S.trail.slice(-30).map((id) => BY_ID[id]).filter(Boolean);
  const seenFn = (id) => SEEN.has(id);
  function weakSet() {
    const s = new Set();
    if (!PU.progress) return s;
    const th = PU.progress.state().themes;
    for (const k in th) if (th[k].label === 'Needs practice') s.add(k);
    return s;
  }
  // also keep out the puzzles of the path set in progress and the path's recent ones, so a puzzle is never met in Rated
  // and then again "first try" on the path (or the other way round)
  const avoidSet = () => new Set(S.trail.slice(-60).concat(P ? [P.id] : [],
    S.path && S.path.cur ? S.path.cur.ids : [], S.path && Array.isArray(S.path.used) ? S.path.used.slice(-200) : []));
  function pickRated() {
    const o = { pool: PUZZLES, rating: S.rating, seen: seenFn, avoid: avoidSet(), recent: recentServed(), weak: weakSet(), missRun: S.missRun, rng: Math.random };
    if (!TR) return pz.pick(o);
    // a tier: only its puzzles; three misses in a row drift to the bottom of the tier (its own miss count)
    if (S.diff.kind === 'tier') return TR.pickTier(Object.assign(o, { tier: TR.byId(S.diff.tier), missRun: S.diff.miss }));
    // an offset: centred on your rating plus the offset (Normal is the plain rated pick)
    return TR.pickOffset(Object.assign(o, { off: S.diff.off }));
  }
  function pickPractice() {
    const n = pz.pickPractice({ pool: PUZZLES, themes: S.pthemes, rating: S.rating, seen: seenFn, avoid: avoidSet(), recent: recentServed(), rng: Math.random });
    if (n) return n;
    // a small theme you've been through recently: bring back the one you saw longest ago
    const pool = PUZZLES.filter((p) => pz.matchesAny(p, S.pthemes));
    if (!pool.length) return null;
    const others = pool.filter((p) => !P || p.id !== P.id);
    const at = (id) => S.trail.lastIndexOf(id);
    return (others.length ? others : pool).sort((a, b) => at(a.id) - at(b.id))[0];
  }
  function rollRevDay() { const d = todayKey(); if (S.revDay.d !== d) S.revDay = { d, n: 0 }; }
  function dueCount() {
    rollRevDay();
    const due = pz.dueList(S.review, today(), known).length;
    return Math.max(0, Math.min(due, pz.REVIEW_CAP - S.revDay.n));
  }
  function dailyKeyAt(off) { const d = new Date(); d.setDate(d.getDate() + off); return pz.dayKey(d); }
  const prettyDay = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };

  function pushTrail(id) {
    S.trail.push(id);
    if (S.trail.length > 200) S.trail = S.trail.slice(-200);
    S.pos = S.trail.length - 1;
  }

  function load(p, ctx) {
    ctx = ctx || { mode };
    ++loadToken;
    P = p; game = new Chess(p.fen); step = 1;
    cur = { mode: ctx.mode || mode, replay: !!ctx.replay, retry: !!ctx.retry, daily: ctx.daily || null, ladder: ctx.ladder || null, unr: !!ctx.unr };
    recorded = false; ratingBefore = S.rating;
    player = p.side;   // the first move is your opponent's; you play the other side
    lastMove = null; mark = null; hintSq = []; board.clearAnno(); board.arrows = [];
    phase = 'busy'; failed = false; hinted = false; hintLevel = 0;
    if (!SEEN.has(p.id)) { SEEN.add(p.id); unseenN--; }
    const side = player === 'w' ? 'White' : 'Black';
    $('turnChip').className = 'turn-chip ' + player;
    $('meDot').className = 'side-dot ' + player;
    $('oppDot').className = 'side-dot ' + (player === 'w' ? 'b' : 'w');
    $('turnChip').innerHTML = '<span class="pc ' + player + 'k"></span>';
    $('turnText').textContent = side + ' to move';
    const theme = cur.mode === 'practice' ? (S.pthemes.find((t) => pz.matches(p, t)) || null) : null;
    $('goalText').textContent = cur.mode === 'rated' || cur.mode === 'rush' || cur.mode === 'path' ? plainGoal(p) : (theme ? pz.labelOf(theme) + ' · ' : '') + goalOf(p);
    $('pzNum').textContent = cur.mode === 'rush' ? 'Rush #' + rush.k : cur.mode === 'path' ? pathHeader() : cur.daily ? 'Daily · ' + prettyDay(cur.daily)
      : cur.mode === 'practice' && !cur.replay ? 'Practice · ' + p.rating : cur.mode === 'review' && !cur.replay ? 'Review · ' + p.rating
      : cur.unr ? 'Unrated · ' + p.rating : 'Rated ' + p.rating;
    // every puzzle names its tier (on the Lichess puzzle rating scale)
    if (TR) {
      const t = TR.tierOf(p.rating);
      $('pzTier').hidden = false;
      $('pzTier').textContent = t.name;
      $('pzTier').title = t.name + ' level: ' + TR.rangeText(t) + ' on the Lichess puzzle rating scale';
    }
    setFeedback('neutral', 'Watch your opponent’s move…', '');
    save();
    syncButtons();
    render({ animate: false });
    if (booted) ensureBoardVisible();
    // play the opponent's move that sets up the puzzle, like on chess.com
    later(450, () => {
      const mv = game.move(parseUci(p.moves[0]));
      lastMove = { from: mv.from, to: mv.to };
      PU.moveSound(mv, game, true);
      phase = 'play';
      render();
      syncButtons();
      // the text follows the piece: it says what was played once the move has been shown
      afterSlide(() => oppText(mv, theme));
    });
  }
  function oppText(mv, theme) {
    const p = P;
    {
      const opp = 'Your opponent played ' + mv.san + '.';
      if (cur.replay) setFeedback('neutral', cur.retry ? 'Practice run' : 'You’ve played this one', (cur.retry ? '' : 'Solve it again for practice. ') + 'This try won’t change your rating. ' + opp);
      else if (cur.mode === 'practice') {
        const n = theme ? (S.ptips[theme] || 0) : 99;
        // the first few puzzles of a theme come with its teaching blurb
        if (theme && n < 3) { S.ptips[theme] = n + 1; save(); }
        setFeedback('neutral', 'Your move', '<p>' + opp + '</p>' + (theme && n < 3 ? '<p class="pattern">' + esc(pz.tipOf(theme)) + '</p>' : ''));
      } else if (cur.mode === 'review') {
        const e = S.review[p.id];
        setFeedback('neutral', 'Review: you missed this one before', opp + (e ? ' Solve it cleanly to space it out further (step ' + (e[0] + 1) + ' of 5).' : ''));
      } else if (cur.mode === 'rush') setFeedback('neutral', 'Your move', opp);
      else if (cur.mode === 'path') setFeedback('neutral', 'Your move', opp + ' Unrated: path puzzles earn points, your rating stays ' + S.rating + '.');
      else if (cur.daily) setFeedback('neutral', 'Daily puzzle · ' + prettyDay(cur.daily), opp + ' Unrated.');
      else if (cur.unr) setFeedback('neutral', 'Your move', opp + ' ' + TR.tierOf(p.rating).name + ' level, unrated: your rating won’t change.');
      else setFeedback('neutral', 'Your move', opp + newHereTip());
    }
  }
  // a brand-new profile in Rated mode gets one dismissible line (no modal)
  function newHereTip() {
    if (cur.mode !== 'rated' || cur.replay || cur.unr || S.played > 0 || S.tipOff) return '';
    return '<p class="fb-tip" id="fbTip"><span>New here? Try the Learn tab first, or switch to Practice for unrated puzzles.</span>' +
      '<button type="button" class="linkish" data-tipx="1" aria-label="Dismiss tip">Dismiss</button></p>';
  }

  function finishAll() {
    ++loadToken;   // cancel any reply or solution replay still pending for the old puzzle
    P = null; phase = 'done';
    const empty = mode === 'practice';
    setFeedback('good', empty ? 'No puzzles for these themes' : 'You finished every puzzle here!',
      empty ? '<p>Pick other themes above.</p>' : '<p>Great work. Pick other themes, or reset your progress below to play them again. Your rating is kept.</p>');
    $('turnText').textContent = empty ? 'Nothing here' : 'All done';
    $('goalText').textContent = empty ? 'Pick other themes.' : 'Every puzzle in this set is solved.';
    syncButtons();
  }

  // ---------- feedback panel ----------
  function setFeedback(kind, title, body) {
    fbSeq++;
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
    // tactic names first; phase tags (Endgame, Rook endgame...) only when the board really is thin, never on a crowded one
    const roomy = pz.pieceCount(P.fen) <= 12;
    const isPhase = (t) => PHASE_TAGS.has(t);
    const label = P.cat === 'endgame' && !roomy ? CAT.other.label : CAT[P.cat].label;
    const rest = P.themes.filter((t) => NAMES[t] && NAMES[t] !== label && !CAT[P.cat].themes.includes(t) && (roomy || !isPhase(t)));
    rest.sort((a, b) => (pz.TACTIC.has(b) ? 1 : 0) - (pz.TACTIC.has(a) ? 1 : 0));
    const uniq = [...new Set([label].concat(rest.map((t) => NAMES[t])))].slice(0, 4);
    const pattern = P.themes.find((t) => PATTERNS[t]);
    const url = pz.gameUrl(P);
    const gameLink = url ? ' · <a href="' + url + '" target="_blank" rel="noopener">See the real game</a>' : '';
    return '<div class="tags">' + uniq.map((t) => '<span class="theme-tag">' + t + '</span>').join('') + '</div>'
      + '<p>' + CAT[P.cat].tip + '</p>'
      + (pattern ? '<p class="pattern">' + PATTERNS[pattern] + '</p>' : '')
      + '<div class="line">Opponent: ' + sans[0] + ' · Solution: ' + mine + gameLink + '</div>';
  }
  function syncButtons() {
    const playing = phase === 'play' || phase === 'busy';
    // only while it's your move: during animations they would do nothing
    $('hintBtn').disabled = !P || phase !== 'play';
    $('solBtn').disabled = !P || phase !== 'play';
    $('retryBtn').disabled = !P || playing || rush.on || mode === 'rush';
    $('skipBtn').hidden = !playing;
    $('nextBtn').hidden = playing;
    $('nextBtn').textContent = mode === 'rush' && !rush.on ? 'Start rush' : mode === 'review' && reviewIdle ? 'Go to rated puzzles'
      : mode === 'path' ? (pathEnd ? 'Back to map' : 'Next puzzle') : mode === 'daily' && !S.trail.slice(S.pos + 1).length ? 'Earlier daily puzzle' : 'Next puzzle';
    // a path stop runs forward only (its puzzles stay out of the Back/Next history)
    $('prevBtn').disabled = rush.on || mode === 'path' || (P ? S.pos <= 0 : !S.trail.length);
    $('fwdBtn').disabled = rush.on || mode === 'path';
    if (mode === 'path') renderPathBar();
    renderStats();
  }

  // ---------- rating ----------
  function showDelta(d) {
    if (dm() === 'zen') return;
    const el = $('delta');
    el.textContent = d > 0 ? '+' + d : d < 0 ? '−' + Math.abs(d) : '±0';
    el.className = 'delta show ' + (d > 0 ? 'up' : d < 0 ? 'down' : 'flat');
    clearTimeout(deltaTimer);
    deltaTimer = setTimeout(() => { el.className = 'delta'; }, 4000);
  }
  function applyResult(kind) {
    // kind: ok | bad | help. Called once per rated puzzle; null when this try doesn't count for rating.
    if (unrated()) return null;
    const d = pz.ratingDelta(S.rating, P.rating, S.played, kind);
    if (kind === 'ok') { S.streak++; S.best = Math.max(S.best, S.streak); }
    if (kind === 'bad') S.streak = 0;
    S.rating = Math.max(100, S.rating + d);
    S.played++;
    S.history.push(kind); S.history = S.history.slice(-24);
    if (kind === 'bad') MISSED.add(P.id);
    save(); showDelta(d); renderStats();
    return d;
  }
  function markSolved() {
    if (unrated()) return;
    SOLVED.add(P.id);
    if (!failed) MISSED.delete(P.id);
    save();
  }

  // Called exactly once per puzzle, when it is over (solved, solution shown, or left after a wrong move).
  function finish(solvedOk) {
    if (!P || recorded) return [];
    recorded = true;
    const clean = !!solvedOk && !failed && !hinted;
    FIN.add(P.id);
    const t = today();
    if (cur.mode === 'review' && !cur.replay && !cur.retry) {
      rollRevDay();
      pz.reviewResult(S.review, P.id, clean, t);
      S.revDay.n++;
      S.revRecent = S.revRecent.concat(P.id).slice(-6);
    } else if (!clean) pz.reviewMiss(S.review, P.id, t);   // a hint or the solution counts as a miss for review
    if (cur.daily && !cur.replay) {
      S.daily[cur.daily] = clean ? 'ok' : solvedOk ? 'help' : 'bad';
      const keys = Object.keys(S.daily).sort();
      if (keys.length > 60) keys.slice(0, keys.length - 60).forEach((k) => delete S.daily[k]);
    }
    // three misses in a row bring an easier puzzle: the ladder keeps its own count (and stays inside its tier)
    if (cur.mode === 'rated' && !cur.replay) {
      TR ? TR.trackMiss(S, cur.ladder, clean, failed) : (S.missRun = clean ? 0 : failed ? S.missRun + 1 : S.missRun);
    }
    if (TR && !cur.replay) {
      const tid = TR.tierOf(P.rating).id, st = S.diff.stats[tid] || (S.diff.stats[tid] = [0, 0]);
      st[1]++; if (clean) st[0]++;
    }
    if (cur.mode === 'practice' && !cur.replay) { pset.n++; if (clean) pset.clean++; }
    save();
    let ev = [];
    if (PU.progress) {
      ev = PU.progress.record({
        kind: 'puzzle', id: P.id, rating: P.rating, userRating: ratingBefore, themes: pz.tacticsOf(P.themes),
        solved: !!solvedOk, clean, hinted, rated: !unrated(), replay: !!cur.replay, newRating: S.rating
      });
      toastEvents(ev);
    }
    if (cur.mode === 'path' && !cur.replay) pathResult(clean, ev);
    renderMode();
    return ev;
  }
  // leaving a puzzle after a wrong move still counts it as played
  function abandon() { if (P && !recorded && failed) finish(false); }
  // The first wrong move or hint marks the puzzle as touched right away (saved), so a reload or Back can't replay it
  // for full credit; a wrong move also queues it for review then, not only when the puzzle ends.
  function touch(miss) {
    if (!P) return;
    FIN.add(P.id);
    pathMiss();
    if (miss && !(cur.mode === 'review' && !cur.replay && !cur.retry)) pz.reviewMiss(S.review, P.id, today());
    save();
  }
  // milestones only (level, goal, a theme turning Strong, 7- and 30-day streaks), one at a time; the XP bar shows the rest
  function toastEvents(ev) {
    const pick = (t) => ev.find((e) => e.type === t);
    const lv = pick('level'), goal = pick('goal'), mas = pick('mastery'), st = ev.find((e) => e.type === 'streak' && (e.n === 7 || e.n === 30));
    const text = lv ? 'Level ' + lv.level + '!' : st ? st.n + '-day streak!' : goal ? 'Daily goal reached' : mas ? pz.labelOf(mas.theme) + ' is now Strong' : '';
    if (text) PU.progress.toast(text);
  }

  function renderStats() {
    $('ratingNum').textContent = S.rating;
    $('meRating').textContent = '(' + S.rating + ')';
    $('streakNum').textContent = S.streak;
    $('bestNum').textContent = S.best;
    $('solvedNum').textContent = SOLVED.size.toLocaleString();
    $('history').innerHTML = S.history.map((h) => '<i class="' + h + '" title="' + (h === 'ok' ? 'Solved' : h === 'bad' ? 'Missed' : 'Solved with a hint') + '"></i>').join('');
    $('countText').textContent = PUZZLES.length.toLocaleString() + ' puzzles from real games · rated ' + MIN_R + '–' + MAX_R + ' · ' + Math.max(0, unseenN).toLocaleString() + ' you haven’t seen';
    $('soundLabel').textContent = PU.sound.muted ? 'Sound off' : 'Sound on';
    $('soundBtn').setAttribute('aria-pressed', String(!PU.sound.muted));
    $('soundWave').style.display = PU.sound.muted ? 'none' : '';
    document.querySelectorAll('#sets .set-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pieces === S.pieces)));
    document.querySelectorAll('#sndSets .set-btn').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.snd === PU.sound.style)));
    $('sndCustom').hidden = PU.sound.style !== 'custom';
    document.querySelectorAll('#sndCustom [data-st]').forEach((el) => { el.textContent = PU.sound.hasCustom(el.dataset.st) ? '✓ saved' : ''; });
    const ps = PIECE_SETS[S.pieces];
    $('pieceCredit').textContent = 'Pieces: ' + ps.name + ' by ' + ps.by + ', ' + ps.lic;
    const due = dueCount();
    $('dueBadge').hidden = !due;
    $('dueBadge').textContent = due;
    $('dueBadge2').hidden = !due;
    $('dueBadge2').textContent = due;
    renderHmRated();
  }
  // the home screen's Rated button: your rating, or the level Rated is set to
  function renderHmRated() {
    const t = TR && S.diff.kind === 'tier' ? TR.byId(S.diff.tier) : null;
    $('hmRated').textContent = t ? t.name : String(S.rating);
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
    if (phase === 'busy') syncButtons();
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
      if (cur.mode === 'rush' && rush.on) {
        // Rush: a wrong move is a strike and the puzzle is over
        failed = true; phase = 'done';
        finish(false);
        rush.strikes++; renderRush();
        game.undo();
        const right = expectedMove();
        game.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
        strikeNote('Strike ' + rush.strikes + '/3' + (right ? ' — the move was ' + right.san : ''));
        later(1000, rushAfter);
        return;
      }
      let d = null;
      if (!failed && !hinted) { failed = true; d = applyResult('bad'); }
      else failed = true;
      touch(true);
      const msg = d !== null && dm() !== 'zen' ? 'Rating ' + (d < 0 ? '−' + Math.abs(d) : '±0') + '. Look again: checks, captures, threats.' : 'Look again: checks, captures, threats.';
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
    syncButtons();
    afterSlide(() => setFeedback('neutral', 'Opponent played ' + mv.san + '. Your move.', ''));
  }

  function solved() {
    phase = 'done';
    markSolved();
    let title = 'Solved!';
    if (!failed && !hinted) { const d = applyResult('ok'); if (d !== null && dm() !== 'zen') title = 'Solved! Rating +' + d; }
    else if (!failed && hinted) { applyResult('help'); title = unrated() ? 'Solved!' : 'Solved with a hint'; }
    else if (failed) title = 'Solved on a later try';
    sfx.solved();
    finish(true);
    if (cur.mode === 'rush' && rush.on) {
      if (!hinted) rush.score++;
      renderRush();
      setFeedback('good', hinted ? 'Solved (with a hint, no point)' : 'Solved! ' + rush.score + ' so far', '');
      syncButtons();
      later(350, rushNext);
      return;
    }
    let extra = '';
    if (cur.mode === 'practice' && !cur.replay && pset.n >= 10) {
      extra = '<p class="set-done">Set of 10 done: ' + pset.clean + ' solved first try. Keep going for another set.</p>';
      pset.n = 0; pset.clean = 0;
    }
    setFeedback('good', title, pathCard() + explainBody() + extra);
    syncButtons();
    renderMode();
    // Zen: straight on to the next one (a path stop stops at its result)
    if (dm() === 'zen' && (cur.mode === 'rated' || cur.mode === 'practice' || cur.mode === 'review' || (cur.mode === 'path' && !pathEnd))) later(400, next);
  }

  function showSolution() {
    if (!P || (phase !== 'play')) return;
    if (!failed && !hinted) applyResult('bad');
    else if (!failed && hinted && !unrated()) { MISSED.add(P.id); save(); }
    failed = true;
    phase = 'shown';
    finish(false);
    const inRush = cur.mode === 'rush' && rush.on;
    if (inRush) { rush.strikes++; renderRush(); }
    game = new Chess(P.fen);
    const setup = game.move(parseUci(P.moves[0]));
    step = 1; lastMove = { from: setup.from, to: setup.to }; mark = null; hintSq = [];
    render(); syncButtons();
    setFeedback('eye', inRush ? 'Strike ' + rush.strikes + '/3 · watch the solution' : 'Watch the solution', '');
    if (inRush) strikeBanner('Strike ' + rush.strikes + '/3');
    let i = 1;
    const playNext = () => {
      if (i >= P.moves.length) {
        if (inRush) { later(500, rushAfter); return; }
        setFeedback('eye', 'Here’s how it works', pathCard() + explainBody()); syncButtons(); return;
      }
      const mv = game.move(parseUci(P.moves[i]));
      lastMove = { from: mv.from, to: mv.to };
      PU.moveSound(mv, game, i % 2 === 0);
      render(); i++; later(inRush ? 450 : 800, playNext);
    };
    later(inRush ? 250 : 450, playNext);
  }

  function hint() {
    if (phase !== 'play') return;
    const exp = expectedMove();
    if (!exp) return;
    if (!hinted && !failed) hinted = true;
    if (!FIN.has(P.id)) touch(false);
    else if (cur.mode === 'path') { pathMiss(); save(); }
    hintLevel = 2;
    hintSq = [exp.from, exp.to];
    render();
    setFeedback('hint', 'Move your ' + PIECE[exp.piece] + ' to ' + exp.to + '.',
      '<p>Now make the move on the board.' + (cur.mode === 'rush' ? ' In Rush a hinted puzzle scores no point.' : unrated() || failed ? '' : ' Your rating won’t change for this one.') + '</p>');
  }

  // a strike in Rush: a message in the feedback card plus a short banner over the board (it never takes clicks)
  let strikeTimer = null;
  function strikeBanner(text) {
    const el = $('pzStrike');
    if (!el) return;
    el.textContent = '✗ ' + text;
    el.classList.add('show');
    clearTimeout(strikeTimer);
    strikeTimer = setTimeout(() => el.classList.remove('show'), 1000);
  }
  function strikeNote(text) { setFeedback('bad', '✗ ' + text, ''); strikeBanner(text); }

  // ---------- Rush: 3 minutes, 3 strikes, getting harder ----------
  function startRush() {
    abandon();
    Object.assign(rush, { on: true, end: Date.now() + 180000, score: 0, strikes: 0, k: 0, ids: new Set(), R: S.rating, recent: [], newBest: false });
    clearInterval(rush.timer);
    rush.timer = setInterval(rushTick, 250);
    renderRush(); renderMode();
    rushNext();
  }
  function rushTick() {
    if (!rush.on) return;
    if (rush.end - Date.now() <= 0) endRush('time'); else renderRush();
  }
  function rushNext() {
    if (!rush.on) return;
    const n = pz.pickRush({ pool: PUZZLES, rating: rush.R, k: rush.k, seen: seenFn, avoid: rush.ids, recent: rush.recent, rng: Math.random });
    if (!n) { endRush('empty'); return; }
    rush.k++; rush.ids.add(n.id); rush.recent.push(n);
    pushTrail(n.id);
    load(n, { mode: 'rush' });
  }
  function rushAfter() { if (!rush.on) return; if (rush.strikes >= 3) endRush('strikes'); else rushNext(); }
  function endRush(why) {
    if (!rush.on) return;
    rush.on = false;
    clearInterval(rush.timer);
    ++loadToken;   // stop anything still animating
    if (P && !recorded && phase !== 'done' && phase !== 'shown') { if (failed) finish(false); }
    phase = 'done';
    rush.newBest = rush.score > S.rushBest;
    if (rush.newBest) S.rushBest = rush.score;
    S.rushLast = rush.score;
    save();
    if (why !== 'left' && why !== 'switch') {
      const head = why === 'time' ? 'Time’s up!' : why === 'strikes' ? 'Three strikes.' : 'Out of puzzles.';
      setFeedback('good', head + ' You solved ' + rush.score, '<p>' + (rush.newBest ? 'New best score!' : 'Best: ' + S.rushBest + '.') + ' Press Start rush to go again.</p>');
    }
    renderRush(); renderMode(); syncButtons();
  }
  function renderRush() {
    $('rushHud').hidden = !rush.on;
    if (!rush.on) return;
    const left = Math.max(0, rush.end - Date.now()), s = Math.ceil(left / 1000);
    $('rushClock').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    $('rushClock').classList.toggle('low', s <= 20);
    $('rushScore').textContent = rush.score;
    [...$('rushStrikes').children].forEach((el, i) => el.classList.toggle('on', i < rush.strikes));
  }

  // ---------- next / back / modes ----------
  const replayed = (id) => FIN.has(id) || SOLVED.has(id) || MISSED.has(id);
  function open(id) {
    const p = BY_ID[id];
    if (!p) return;
    // a daily puzzle stays a daily puzzle when you step back or forward onto it
    const dk = S.dkeys[id];
    if (dk && mode === 'daily') { load(p, { mode: 'daily', daily: dk, replay: !!S.daily[dk] }); return; }
    // stepping back through your history: played puzzles are practice runs; unplayed ones count as normal (unrated outside
    // Rated, and a puzzle served as unrated ladder practice stays unrated)
    // (a rated ladder puzzle keeps its ladder context too, so a miss on it still counts on the ladder, not toward missRun)
    const lc = TR ? TR.ladderCtx(S.lkeys[id], p.rating) : { ladder: null, unr: false };
    load(p, { mode: mode === 'rated' ? 'rated' : 'practice', replay: replayed(id), ladder: lc.ladder, unr: lc.unr });
  }
  // fresh = pick a new puzzle for the current mode (ignore the forward history)
  function next(fresh) {
    // in a rush, Next after a finished puzzle goes through the strike check (a third strike ends the rush)
    if (rush.on) { if (phase === 'play') skipRush(); else if (phase !== 'busy') rushAfter(); return; }
    if (mode === 'path') { pathNext(); return; }
    // skipping a review puzzle: it goes behind the others for now
    const skippedReview = cur.mode === 'review' && !cur.replay && !cur.retry && P && !recorded ? P.id : null;
    if (skippedReview) S.revRecent = S.revRecent.filter((x) => x !== skippedReview).concat(skippedReview).slice(-6);
    if (fresh !== true && S.pos < S.trail.length - 1) { abandon(); S.pos++; save(); open(S.trail[S.pos]); return; }
    abandon();
    S.pos = S.trail.length - 1;
    let n = null;
    const ctx = { mode };
    if (mode === 'rush') { startRush(); return; }
    if (mode === 'review' && reviewIdle && fresh !== true) { reviewIdle = false; setMode('rated'); return; }
    if (mode === 'rated') {
      n = pickRated();
      if (n && TR && S.diff.kind === 'tier') { ctx.ladder = S.diff.tier; ctx.unr = !S.diff.rated; }
    }
    else if (mode === 'practice') n = pickPractice();
    else if (mode === 'review') {
      rollRevDay();
      let id = S.revDay.n >= pz.REVIEW_CAP ? null : pz.reviewPick(S.review, today(), S.revRecent, known);
      // the one you just skipped only comes back once nothing else is due
      if (id && id === skippedReview) id = pz.dueList(S.review, today(), (x) => known(x) && x !== skippedReview)[0] || null;
      if (!id) { reviewDone(); return; }
      reviewIdle = false;
      n = BY_ID[id];
    } else if (mode === 'daily') {
      if (fresh !== true) dailyOff--;
      const key = dailyKeyAt(dailyOff);
      n = pz.daily(PUZZLES, key);
      ctx.daily = key; ctx.replay = !!S.daily[key];
    }
    if (!n) { finishAll(); return; }
    // practice can come back to a puzzle you've done (small themes): no XP for that one
    if (mode === 'practice' && replayed(n.id)) ctx.replay = true;
    pushTrail(n.id);
    const lkey = TR ? TR.ladderKey(ctx) : 0;
    if (lkey) S.lkeys[n.id] = lkey;
    if (lkey || Object.keys(S.lkeys).length > 220) {
      const live = new Set(S.trail);
      for (const k in S.lkeys) if (!live.has(k)) delete S.lkeys[k];
    }
    if (ctx.daily) {
      S.dkeys[n.id] = ctx.daily;
      const live = new Set(S.trail);
      for (const k in S.dkeys) if (!live.has(k)) delete S.dkeys[k];
    }
    load(n, ctx);
  }
  // nothing loaded yet (the tab opened on the path map): show the starting position instead of an empty board
  function idleBoard(title, goal) {
    if (P) return;
    game = new Chess(); player = 'w'; lastMove = null; mark = null; hintSq = [];
    $('turnText').textContent = title; $('goalText').textContent = goal; $('pzNum').textContent = ''; $('pzTier').hidden = true;
    render({ animate: false });
  }
  function reviewDone() {
    reviewIdle = true;
    ++loadToken;
    phase = 'done';
    idleBoard('Review', 'Nothing due right now.');
    const capped = S.revDay.n >= pz.REVIEW_CAP;
    const later2 = Object.keys(S.review).filter(known).map((id) => S.review[id][1]).sort((a, b) => a - b)[0];
    const when = later2 === undefined ? '' : later2 <= today() ? ' More are waiting for tomorrow.' : ' Next one due ' + prettyDay(pz.keyOfNum(later2)) + '.';
    setFeedback('good', capped ? 'That’s ' + pz.REVIEW_CAP + ' reviews for today' : 'Nothing to review right now',
      '<p>' + (capped ? 'Enough for one day; reviews work best spaced out.' : Object.keys(S.review).filter(known).length ? 'You’re all caught up.' : 'Puzzles you miss (or solve with a hint) come back here a few days later.') + when + '</p>');
    syncButtons(); renderMode();
  }
  function back() {
    if (phase === 'busy' || rush.on || mode === 'path' || screen === 'home') return;
    // from an "all done" screen, step back onto the last puzzle in the trail
    if (!P && S.trail.length) { S.pos = S.trail.length - 1; open(S.trail[S.pos]); return; }
    if (S.pos <= 0) return;
    abandon();
    S.pos--; save(); open(S.trail[S.pos]);
  }
  function skipRush() {
    // skipping in Rush costs a strike
    if (phase !== 'play') return;
    failed = true; phase = 'done';
    finish(false);
    rush.strikes++; renderRush();
    strikeNote('Skipped, strike ' + rush.strikes + '/3');
    later(700, rushAfter);
  }
  function setMode(m, opts) {
    opts = opts || {};
    if (!MODES.includes(m)) return;
    if (rush.on && m !== 'rush') endRush('switch');
    pathEnd = null;
    showHome(false);
    if (opts.themes && opts.themes.length) {
      // themes with no puzzles in this set are dropped (if none is left, the weakest themes are used)
      const list = [...new Set(opts.themes.map(pz.chipOf))].filter((t) => countFor(t) > 0);
      S.pthemes = list; pset.n = 0; pset.clean = 0;
    }
    if (m === 'practice' && !S.pthemes.length) S.pthemes = weakestThemes().map(pz.chipOf);
    if (m !== mode) { pset.n = 0; pset.clean = 0; }
    mode = m; S.pmode = m; reviewIdle = false; dailyOff = 0;
    S.pos = S.trail.length - 1;
    save();
    buildChips();
    renderMode();
    if (m === 'rush') {
      // wait for Start; leave the board as it is
      abandon(); ++loadToken; phase = 'done';
      idleBoard('Puzzle Rush', 'Press Start rush.');
      ensureBoardVisible();
      setFeedback('neutral', 'Puzzle Rush', '<p>Solve as many as you can in 3 minutes. They start easy and get harder. Three wrong moves and it’s over. Unrated.</p>');
      syncButtons();
      return;
    }
    next(true);
  }

  // ---------- mode panel ----------
  const CHIP_KEYS = ['mate1', 'mate2', 'backRankMate', 'smotheredMate', 'hanging', 'fork', 'pin', 'skewer', 'discovered', 'doubleCheck', 'removeDefender', 'trapped',
    'deflection', 'attraction', 'interference', 'intermezzo', 'quiet', 'xray', 'sacrifice', 'promotion', 'defence', 'mate3', 'endgame'];
  // short names where the full one is long (chips and mastery tiles wrap, but short reads better)
  const SHORT = { removeDefender: 'Remove defender', capturingDefender: 'Remove defender', discovered: 'Discovered', discoveredAttack: 'Discovered',
    interference: 'Clearance', backRankMate: 'Back-rank mate', smotheredMate: 'Smothered mate', trapped: 'Trapped piece', trappedPiece: 'Trapped piece',
    hanging: 'Hanging piece', hangingPiece: 'Hanging piece', doubleCheck: 'Double check', quiet: 'Quiet move', xray: 'X-ray' };
  const shortOf = (k) => SHORT[k] || pz.labelOf(k);
  const chipCount = {};
  const countFor = (k) => (chipCount[k] !== undefined ? chipCount[k] : (chipCount[k] = PUZZLES.reduce((n, p) => n + (pz.matches(p, k) ? 1 : 0), 0)));
  function buildChips() {
    const keys = CHIP_KEYS.concat(S.pthemes.filter((t) => !CHIP_KEYS.includes(t))).filter((k) => countFor(k) > 0);
    $('themeChips').innerHTML = keys.map((k) => '<button type="button" class="tchip" data-t="' + esc(k) + '" aria-pressed="' + S.pthemes.includes(k) + '">' +
      esc(shortOf(k)) + ' <small>' + countFor(k).toLocaleString() + '</small></button>').join('');
  }
  function renderMode() {
    VIEW.dataset.mode = mode;
    renderDiff();
    document.querySelectorAll('#pzModes button[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
    $('modeCard').hidden = mode === 'rated' || mode === 'path';
    $('pzModes').hidden = mode === 'path';
    $('pathBar').hidden = mode !== 'path';
    $('practiceBox').hidden = mode !== 'practice';
    $('reviewBox').hidden = mode !== 'review';
    $('rushBox').hidden = mode !== 'rush';
    $('dailyBox').hidden = mode !== 'daily';
    if (mode === 'practice') {
      document.querySelectorAll('#themeChips .tchip').forEach((b) => b.setAttribute('aria-pressed', String(S.pthemes.includes(b.dataset.t))));
      $('themeBlurbs').innerHTML = S.pthemes.slice(0, 3).map((t) => '<p><b>' + esc(pz.labelOf(t)) + '.</b> ' + esc(pz.tipOf(t)) + '</p>').join('');
      $('setLine').textContent = 'This set: ' + pset.n + ' of 10 · ' + pset.clean + ' first try';
    }
    if (mode === 'review') {
      rollRevDay();
      const due = pz.dueList(S.review, today(), known).length, total = Object.keys(S.review).filter(known).length;
      $('reviewInfo').textContent = due + ' due · ' + S.revDay.n + ' of ' + pz.REVIEW_CAP + ' done today · ' + total + ' in the queue. A clean solve spaces a puzzle out (1, 3, 7, then 21 days); a miss brings it back.';
    }
    if (mode === 'rush') {
      $('rushStart').hidden = rush.on;
      $('rushInfo').textContent = rush.on ? 'Go! Hints score no point; a skip or the solution is a strike.' : 'Best: ' + S.rushBest + (S.rushLast !== null ? ' · last: ' + S.rushLast : '') + '. Starts about 350 below your rating and climbs.';
    }
    if (mode === 'daily') {
      const key = cur.daily || todayKey(), res = S.daily[key];
      $('dailyInfo').textContent = (key === todayKey() ? 'Today' : prettyDay(key)) + ': ' + (res === 'ok' ? 'solved first try.' : res === 'help' ? 'solved.' : res === 'bad' ? 'missed. Try again tomorrow!' : 'not solved yet.') + ' Next shows earlier days.';
    }
    renderStats();
  }

  // ---------- difficulty (Rated tab): offsets around your rating, or one named tier ----------
  let diffOpen = false;
  const signed = (n) => (n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '±0');
  function buildDiff() {
    if (!TR) return;
    $('diffOffsets').innerHTML = TR.OFFSETS.map((o) => '<button type="button" class="diff-btn" data-off="' + o.off + '" aria-pressed="false">' +
      esc(o.name) + '<small>' + (o.off ? signed(o.off) : 'your level') + '</small></button>').join('');
    $('diffTiers').innerHTML = TR.TIERS.map((t) => '<button type="button" class="diff-btn diff-tier" data-tier="' + esc(t.id) + '" aria-pressed="false">' +
      '<b>' + esc(t.name) + '</b><small>' + esc(TR.rangeText(t)) + '</small><small class="diff-st" data-st="' + esc(t.id) + '"></small></button>').join('');
  }
  function diffSummary() {
    const d = S.diff;
    if (d.kind === 'tier') { const t = TR.byId(d.tier); return t.name + ' · ' + TR.rangeText(t) + (d.rated ? '' : ' · unrated'); }
    const o = TR.OFFSETS.find((x) => x.off === d.off);
    return o.name + (d.off ? ' (' + signed(d.off) + ')' : '');
  }
  function renderDiff() {
    const card = $('diffCard');
    if (!TR) { card.hidden = true; return; }
    card.hidden = mode !== 'rated';
    if (card.hidden) return;
    const d = S.diff;
    $('diffNow').textContent = diffSummary();
    $('diffToggle').setAttribute('aria-expanded', String(diffOpen));
    $('diffBody').hidden = !diffOpen;
    VIEW.dataset.diff = d.kind;
    document.querySelectorAll('#diffOffsets .diff-btn').forEach((b) => b.setAttribute('aria-pressed', String(d.kind === 'offset' && +b.dataset.off === d.off)));
    document.querySelectorAll('#diffTiers .diff-btn').forEach((b) => b.setAttribute('aria-pressed', String(d.kind === 'tier' && b.dataset.tier === d.tier)));
    document.querySelectorAll('#diffTiers .diff-st').forEach((el) => {
      const st = d.stats[el.dataset.st];
      el.textContent = st && st[1] ? st[0] + '/' + st[1] + ' first try' : '';
    });
    $('diffRatedWrap').hidden = d.kind !== 'tier';
    $('diffRated').checked = !!d.rated;
    let info;
    if (d.kind === 'tier') {
      const t = TR.byId(d.tier), st = d.stats[t.id];
      info = '<p><b>' + esc(t.name) + ' (' + esc(TR.rangeText(t)) + ').</b> ' + esc(t.blurb) + '</p>' +
        '<p class="diff-meta">' + (st && st[1] ? 'You: ' + st[0] + ' of ' + st[1] + ' solved first try. ' : '') +
        (d.rated ? 'Rated: your rating moves as usual.' : 'Unrated practice: your rating stays ' + S.rating + '.') + ' Three misses in a row bring one from the bottom of this level.</p>';
    } else {
      const target = TR.offsetTarget(S.rating, d.off);
      info = '<p class="diff-meta">Rated. ' + (d.off ? 'Puzzles around ' + target + ' (your ' + S.rating + ' ' + signed(d.off) + (target !== S.rating + d.off ? ', kept within ' + TR.CLAMP[0] + '–' + TR.CLAMP[1] : '') + ').'
        : 'Puzzles around your rating, ' + S.rating + '.') + ' Three misses in a row bring one easier puzzle.</p>';
    }
    $('diffInfo').innerHTML = info;
  }
  function setDiff(ch) {
    const before = JSON.stringify([S.diff.kind, S.diff.off, S.diff.tier]);
    Object.assign(S.diff, ch);
    const changed = JSON.stringify([S.diff.kind, S.diff.off, S.diff.tier]) !== before;
    if (changed && S.diff.kind === 'tier') S.diff.miss = 0;
    save(); renderDiff();
    // a new level takes effect at once (like Skip); the rated switch applies from the next puzzle
    if (changed && mode === 'rated' && !rush.on) next(true);
  }

  // ---------- the puzzle path: the Puzzles home screen (logic in path.js, drawing in path.map.js) ----------
  const ZN = (z) => PATH.ZONES[z].name;
  // the board's path puzzle is the one the saved set is waiting for (so a result never lands on the wrong set)
  const pathOwns = () => { const c = PATH && S.path.cur; return !!(c && P && c.ids[c.res.length] === P.id); };
  function pathHeader() {
    const c = S.path && S.path.cur;
    if (!PATH || !c) return 'Path';
    return ZN(c.z) + ' · Stop ' + PATH.num(c.z, c.s) + ' · ' + Math.min(c.res.length + 1, PATH.SET) + '/' + PATH.SET;
  }
  // a wrong move or a hint: this puzzle is a miss for the stop, saved now so a reload can't take it back
  function pathMiss() { if (cur.mode === 'path' && !cur.replay && pathOwns()) PATH.markMiss(S.path); }
  function pathResult(clean, ev) {
    if (!pathOwns()) return;
    const xp = (ev || []).reduce((n, e) => n + (e.type === 'xp' ? e.amount : 0), 0);
    const r = PATH.result(S.path, clean, xp);
    if (r) pathEnd = r;
    save();
  }
  // the bar above the board while you play a stop: back to the map, where you are, and a dot per puzzle
  function renderPathBar() {
    if (!PATH) return;
    const c = S.path.cur, e = pathEnd;
    const z = e ? e.z : c ? c.z : S.path.at[0], s = e ? e.s : c ? c.s : S.path.at[1];
    const res = e ? e.res : c ? c.res : [];
    const k = e ? PATH.SET : Math.min(PATH.SET, res.length + (recorded ? 0 : 1));
    $('pathBarZone').textContent = ZN(z) + ' · Stop ' + PATH.num(z, s);
    $('pathBarStop').textContent = e ? (e.ok ? 'Cleared · ' : 'Not cleared · ') + e.n + '/' + PATH.SET + ' first try' : 'Puzzle ' + k + ' of ' + PATH.SET + ' · ' + res.reduce((a, x) => a + x, 0) + ' first try';
    let dots = '';
    for (let i = 0; i < PATH.SET; i++) dots += '<i class="' + (i < res.length ? (res[i] ? 'ok' : 'miss') : i === res.length && !e ? 'now' : '') + '"></i>';
    $('pathDots').innerHTML = dots;
  }
  // the result card after the 8th puzzle (in the feedback card: never a modal)
  function pathCard() {
    const e = pathEnd;
    if (!e || cur.mode !== 'path') return '';
    const nm = 'Stop ' + PATH.num(e.z, e.s);
    const moved = e.to[0] !== e.from[0] || e.to[1] !== e.from[1];
    const more = e.ok ? (moved ? 'Your pawn moves on to Stop ' + PATH.num(e.to[0], e.to[1]) + (e.to[0] !== e.z ? ', the start of the ' + ZN(e.to[0]) + ' zone.' : '.') : e.z === PATH.ZONES.length - 1 && e.s === PATH.ZONES[e.z].stops - 1 ? 'You reached the summit!' : 'Pick your next stop on the map.')
      : 'A clear needs ' + PATH.NEED + ' of ' + PATH.SET + ' first try (a hint, a wrong move or the solution is a miss). Try again with a fresh set.';
    return '<div class="path-result ' + (e.ok ? 'ok' : 'no') + '"><b>' + esc(e.ok ? nm + ' cleared!' : nm + ' not cleared') + '</b>' +
      '<p class="pr-n"><span>' + e.n + ' of ' + PATH.SET + ' first try</span><span>+' + e.xp + ' XP</span></p><p>' + esc(more) + '</p>' +
      '<button type="button" class="btn primary" data-pathx="map">Back to map</button></div>';
  }
  function loadPath() {
    const c = PATH.current(S.path);
    const p = c && BY_ID[c.ids[c.res.length]];
    if (!p) { goHome(); return; }
    mode = 'path'; showHome(false); renderMode();
    load(p, { mode: 'path' });
  }
  // Solve Puzzles: carry on with the puzzle you left, or the next one of this stop's set (a new set if there is none)
  function playPath() {
    if (!PATH) return;
    if (rush.on) endRush('switch');
    const c0 = PATH.current(S.path);
    if (c0 && P && cur.mode === 'path' && !cur.replay && !recorded && P.id === c0.ids[c0.res.length]) {
      mode = 'path'; pathEnd = null; showHome(false); renderMode(); syncButtons(); return;
    }
    abandon();   // a puzzle left after a wrong move is recorded first
    pathEnd = null;
    if (!PATH.current(S.path)) PATH.start(S.path, { pool: PUZZLES, seen: seenFn, rng: Math.random });
    save();
    loadPath();
  }
  // Next / Skip in a stop: an unfinished puzzle counts as a miss; after the 8th, back to the map
  function pathNext() {
    if (P && !recorded && cur.mode === 'path' && !cur.replay && (phase === 'play' || phase === 'busy')) {
      ++loadToken; failed = true; phase = 'done';
      finish(false);
      if (pathEnd) { setFeedback('bad', 'Skipped', pathCard()); syncButtons(); return; }
    } else abandon();
    if (pathEnd || !PATH.current(S.path)) { goHome(); return; }
    loadPath();
  }
  function showHome(on) {
    if (!PATH) on = false;
    screen = on ? 'home' : 'board';
    VIEW.dataset.screen = screen;
    $('pathHome').hidden = !on;
    if (on) renderHome();
    // phones: a puzzle opens with the board at the top of the screen, even if the page was scrolled down
    else try { if (matchMedia('(max-width: 700px)').matches && VIEW.getBoundingClientRect().top < 0) window.scrollTo(0, 0); } catch (e) {}
  }
  function goHome() {
    if (!PATH) return;
    if (rush.on) endRush('switch');
    pathEnd = null;
    showHome(true);
    renderCoach(true);
    // coming back from a result card further down the page: bring the map up first, so the pawn's walk is seen
    try {
      const r = $('pathHome').getBoundingClientRect(), vh = window.innerHeight || 0;
      if (r && (r.top < 0 || r.top > vh * 0.4)) $('pathHome').scrollIntoView({ block: 'start' });
    } catch (e) {}
    revealMap(true);
  }
  // scroll the pawn's stop into view and, once after a finished stop, walk it on (only while the map is visible)
  function revealMap(walk) {
    if (!mapCtl || screen !== 'home') return;
    const st = S.path;
    mapCtl.reveal(false);
    if (walk && st.anim && st.last) {
      st.anim = false; save();
      mapCtl.walk(st.last.from, st.last.to, reduceMotion());
    }
  }
  let mapCtl = null;
  function stopLabel(z, s, stt) {
    const st = S.path, best = st.done[PATH.key(z, s)];
    const word = { current: 'current stop', done: 'cleared', open: 'open', jump: 'locked, tap to choose this level', locked: st.open.includes(z) ? 'locked' : 'locked, tap to choose this level' }[stt];
    return 'Stop ' + PATH.num(z, s) + ', ' + ZN(z) + ' zone, ' + word + (best !== undefined ? (stt === 'current' ? ', cleared' : '') + ', best ' + best + ' of ' + PATH.SET : '');
  }
  function renderHomeStats() {
    const prog = PU.progress ? PU.progress.state() : null;
    $('phXp').textContent = prog ? prog.xp.toLocaleString() : '0';
    $('phStreak').textContent = prog ? prog.streak : 0;
  }
  function renderHome() {
    if (!PATH) return;
    if (!mapCtl && PU.pathMap) {
      mapCtl = PU.pathMap.mount($('pathMap'), PATH, { names: PATH.ZONES.map((z) => ({ name: z.name, range: TR.rangeText(z.tier) })), onStop: tapStop });
    }
    const st = S.path, z = st.at[0], s = st.at[1];
    renderHomeStats();
    const c = PATH.current(st), res = c ? c.res : [];
    const n = res.length, first = res.reduce((a, x) => a + x, 0);
    const done = PATH.isDone(st, z, s), jump = PATH.canJump(st, z, s);
    $('phStopName').textContent = 'Stop ' + PATH.num(z, s) + ' · ' + ZN(z);
    $('phStopTxt').textContent = n ? n + '/' + PATH.SET + ' · ' + first + ' first try' : done ? 'Cleared · best ' + st.done[PATH.key(z, s)] + '/' + PATH.SET : '0/' + PATH.SET;
    $('phBarFill').style.width = (100 * n / PATH.SET).toFixed(1) + '%';
    $('phBar').setAttribute('aria-valuenow', String(n));
    $('phBar').setAttribute('aria-valuetext', n + ' of ' + PATH.SET + ' puzzles done, ' + first + ' first try');
    $('pathGoSub').textContent = n ? 'Continue: puzzle ' + (n + 1) + ' of ' + PATH.SET : jump ? 'Jump ahead: clear it to open ' + ZN(z) : done ? 'Stop ' + PATH.num(z, s) + ' again, a fresh set' : 'Stop ' + PATH.num(z, s) + ': ' + PATH.SET + ' puzzles, ' + PATH.NEED + ' first try to clear';
    if (mapCtl) mapCtl.update({ at: st.at, status: (zz, ss) => PATH.status(st, zz, ss), locked: (zz) => !st.open.includes(zz), label: stopLabel });
    renderLevels();
    renderHmRated();
    renderCoach(false);
  }
  // the Level row: all eight tiers, any of them open at once (the path and Rated both follow it)
  function renderLevels() {
    const row = $('phLevels');
    if (!row.firstChild) {
      row.innerHTML = PATH.ZONES.map((zn, z) => '<button type="button" class="ph-lvl" data-z="' + z + '" aria-pressed="false" title="' +
        esc(zn.name + ' (' + TR.rangeText(zn.tier) + '): ' + zn.tier.blurb) + '"><b>' + esc(zn.name) + '</b><small>' + esc(TR.rangeText(zn.tier)) + '</small></button>').join('');
    }
    const z = S.path.at[0];
    let on = null;
    row.querySelectorAll('.ph-lvl').forEach((b) => { const yes = +b.dataset.z === z; b.setAttribute('aria-pressed', String(yes)); if (yes) on = b; });
    // keep the chosen level in view inside the row (sideways only, never moving the page)
    if (on && row.scrollWidth > row.clientWidth) {
      const l = on.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft, r = l + on.offsetWidth;
      if (l < row.scrollLeft || r > row.scrollLeft + row.clientWidth) row.scrollLeft = Math.max(0, l - (row.clientWidth - on.offsetWidth) / 2);
    }
  }
  // Rated has moved to a new level: entering Rated from home starts a puzzle there instead of resuming the old one
  let levelPending = false;
  function chooseLevel(z) {
    if (!PATH || !PATH.setLevel(S.path, z)) return;
    const t = PATH.ZONES[z].tier;
    if (!(S.diff.kind === 'tier' && S.diff.tier === t.id)) { S.diff.kind = 'tier'; S.diff.tier = t.id; S.diff.miss = 0; levelPending = true; }
    save();
    renderHome();
    revealMap(false);
    // phones get one short line (the map gives up room for it); wider screens also say what the level is like
    let phone = false;
    try { phone = matchMedia('(max-width: 700px)').matches; } catch (e) {}
    note(t.name + ' (' + TR.rangeText(t) + ') is open. ' + (phone ? '' : t.blurb + ' ') + 'Press Solve Puzzles.');
  }
  const note = (t) => { $('pathNote').textContent = t || ''; };
  function tapStop(z, s) {
    const st = S.path, stt = PATH.status(st, z, s);
    note('');
    if (stt === 'current') { playPath(); return; }
    // a stop in a zone you haven't opened: that zone is a level you can simply choose
    if (!st.open.includes(z)) { chooseLevel(z); return; }
    if (stt === 'open' || stt === 'done') {
      PATH.select(st, z, s); save(); renderHome();
      note('Stop ' + PATH.num(z, s) + ' selected. Press Solve Puzzles to start.');
      return;
    }
    note('Stop ' + PATH.num(z, s) + ' is locked. Clear Stop ' + PATH.num(z, s - 1) + ' first.');
  }
  // the coaches from the Play tab (play.js loads later, so read them when drawing) with a rotating short tip
  const TIPS = [
    'Checks, captures, threats: look at all three before you move.', 'First ask what your opponent’s last move wants.',
    'A piece nobody guards is a target. Count the defenders.', 'Knights love forks. Look for two targets one hop apart.',
    'Before a sacrifice, find the follow-up, not just the first move.', 'Stuck? Try every check, even the scary-looking ones.',
    'In the endgame your king is a fighter. Bring it closer.', 'Six of eight first try clears a stop. Take your time.',
    'A hint shows the move, but here it counts as a miss.', 'A pinned piece can’t really move. Pile up on it.',
    'Quiet moves win too. Not every winner is a check.', 'Two of your pieces lined up on the king? Look for a discovery.'
  ];
  let tipN = Math.floor(Math.random() * TIPS.length);
  function renderCoach(nextTip) {
    if (nextTip) tipN++;
    const list = Array.isArray(PU.coaches) ? PU.coaches : [];
    const c = list.length ? list[tipN % list.length] : null;
    $('phAv').innerHTML = c ? c.av : '';   // static SVG faces from play.js, no user data
    $('phAv').hidden = !c;
    $('phCoachName').textContent = c ? c.name.replace(/^Coach /, '') + ':' : 'Tip:';
    $('phTip').textContent = TIPS[tipN % TIPS.length];
  }
  // a mode from the home screen: back to the puzzle you left in that mode, or where that mode would start
  function enterMode(m) {
    if (!MODES.includes(m)) return;
    note('');
    const fresh = m === 'rated' && levelPending;
    if (m === 'rated') levelPending = false;
    if (fresh) { setMode(m); return; }
    if (m === mode && m !== 'rush' && P && cur.mode !== 'path') { showHome(false); renderMode(); syncButtons(); if (booted) ensureBoardVisible(); return; }
    if (m === mode && m !== 'rush' && !P) { showHome(false); renderMode(); resume(); return; }
    setMode(m);
  }
  function resume() {
    S.pos = S.trail.length - 1;
    const last = S.trail[S.pos];
    if (mode === 'rated' && last && !replayed(last)) open(last); else next(true);
  }

  // ---------- progression panel ----------
  const CORE = ['mateIn1', 'mateIn2', 'backRankMate', 'hangingPiece', 'fork', 'pin', 'skewer', 'discoveredAttack', 'capturingDefender', 'trappedPiece', 'deflection', 'attraction'];
  function weakestThemes() {
    if (!PU.progress) return ['fork', 'pin', 'hangingPiece'];
    const th = PU.progress.state().themes;
    const scored = Object.keys(th).filter((k) => th[k].label !== 'New' && countFor(k) > 0).sort((a, b) => th[a].mastery - th[b].mastery);
    const weak = scored.filter((k) => th[k].label === 'Needs practice').concat(scored.filter((k) => th[k].label === 'Learning')).slice(0, 3);
    if (weak.length) return weak;
    return CORE.slice(3).sort((a, b) => ((th[a] && th[a].n) || 0) - ((th[b] && th[b].n) || 0)).slice(0, 3);
  }
  let progQueued = false;
  function scheduleProg() {
    if (progQueued) return;
    progQueued = true;
    (window.requestAnimationFrame || setTimeout)(() => { progQueued = false; renderProg(); });
  }
  function renderProg() {
    const m = dm();
    VIEW.dataset.dm = m;
    document.querySelectorAll('#dmSwitch button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.dm === m)));
    if (!PU.progress) { VIEW.dataset.noprog = '1'; return; }
    const st = PU.progress.state();
    $('lvlNum').textContent = 'Lv ' + st.level;
    $('lvlFill').style.width = (100 * st.xpInLevel / st.xpForNext).toFixed(1) + '%';
    $('lvlXp').textContent = st.xpInLevel + ' / ' + st.xpForNext + ' XP';
    const solvedToday = st.today.solved;
    $('goalRing').setAttribute('stroke-dasharray', Math.min(100, 100 * solvedToday / st.goal).toFixed(1) + ' 100');
    $('goalNum').textContent = solvedToday + '/' + st.goal;
    $('goalBtn').classList.toggle('done', solvedToday >= st.goal);
    $('goalBtn').title = 'Daily goal: ' + st.goal + ' puzzles. Click to change (3, 5, 10 or 20).';
    $('streakDays').textContent = st.streak;
    $('streakSub').textContent = (st.streak === 1 ? 'day' : 'days') + (st.freezes ? ' · ' + st.freezes + ' freeze' + (st.freezes > 1 ? 's' : '') : '') + (st.best > st.streak ? ' · best ' + st.best : '');
    // sparkline of the rating history, with the change over the last 7 days
    const h = st.hist.slice(-300);
    if (h.length > 1) {
      const lo = Math.min(...h.map((x) => x[1])), hi = Math.max(...h.map((x) => x[1])), span = Math.max(20, hi - lo);
      $('sparkLine').setAttribute('points', h.map((x, i) => (120 * i / (h.length - 1)).toFixed(1) + ',' + (33 - 30 * (x[1] - lo) / span).toFixed(1)).join(' '));
    } else $('sparkLine').setAttribute('points', '');
    const weekAgo = Date.now() - 7 * 864e5;
    const base = h.find((x) => x[0] >= weekAgo);
    const prevPt = h[h.indexOf(base) - 1] || base;
    const wk = base ? S.rating - prevPt[1] : 0;
    $('sparkTxt').textContent = 'Rating ' + S.rating + (base && wk ? ' (' + (wk > 0 ? '+' : '−') + Math.abs(wk) + ' this week)' : '');
    $('progMin').textContent = solvedToday + ' today · Rating ' + S.rating;
    if (screen === 'home' && PATH) renderHomeStats();
    if (m !== 'full') return;
    // theme mastery grid: the core beginner themes plus anything else you've practised
    const th = st.themes;
    const keys = CORE.concat(Object.keys(th).filter((k) => !CORE.includes(k) && th[k].effN >= 5).sort((a, b) => th[b].n - th[a].n)).filter((k) => countFor(k) > 0).slice(0, 18);
    const cls = { New: 'new', Learning: 'learning', 'Needs practice': 'weak', Strong: 'strong' };
    $('masteryGrid').innerHTML = keys.map((k) => {
      const x = th[k], label = x ? x.label : 'New';
      const pct = x && label !== 'New' ? Math.round(100 * x.mastery) : 0;
      return '<button type="button" class="mtile m-' + cls[label] + (x && x.rusty ? ' rusty' : '') + '" data-theme="' + esc(k) + '" title="' +
        esc(pz.labelOf(k) + ': ' + label + (x ? ', ' + x.n + ' tried' : '') + (x && x.rusty ? ', not practised for a month' : '') + '. Click to practise.') + '">' +
        '<b>' + esc(shortOf(k)) + '</b><span class="mbar"><i style="width:' + pct + '%"></i></span><small>' + label + '</small></button>';
    }).join('');
    const weak = Object.keys(th).filter((k) => th[k].label === 'Needs practice').sort((a, b) => th[a].mastery - th[b].mastery)[0];
    $('masteryNext').textContent = weak ? 'Try next: ' + pz.labelOf(weak) + ' (needs practice, ' + th[weak].n + ' tried)' : '';
  }

  // ---------- wiring ----------
  $('prevBtn').addEventListener('click', back);
  $('fwdBtn').addEventListener('click', () => { if (phase !== 'busy') next(); });
  $('nextBtn').addEventListener('click', () => next());
  $('skipBtn').addEventListener('click', () => { if (phase !== 'play') return; if (rush.on) skipRush(); else next(); });
  $('hintBtn').addEventListener('click', hint);
  $('solBtn').addEventListener('click', showSolution);
  $('retryBtn').addEventListener('click', () => {
    if (!P || rush.on) return;
    abandon();
    load(P, { mode: cur.mode === 'rush' || cur.mode === 'review' ? 'practice' : cur.mode, replay: true, retry: true, daily: cur.daily });
  });
  $('fbBody').addEventListener('click', (e) => {
    const x = e.target.closest && e.target.closest('[data-tipx]');
    if (!x) { if (e.target.closest && e.target.closest('[data-pathx]')) goHome(); return; }
    S.tipOff = 1; save();
    const tip = $('fbTip'); if (tip && tip.remove) tip.remove();
  });
  $('pzModes').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mode],button[data-home]');
    if (!b) return;
    if (b.dataset.home) goHome(); else setMode(b.dataset.mode);
  });
  // the path home screen
  $('pathGo').addEventListener('click', playPath);
  $('pathBack').addEventListener('click', goHome);
  $('homeModes').addEventListener('click', (e) => { const b = e.target.closest('button[data-mode]'); if (b) enterMode(b.dataset.mode); });
  $('phLevels').addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button[data-z]'); if (b) chooseLevel(+b.dataset.z); });
  // the coaches' faces come from play.js, which runs after this script
  window.addEventListener('DOMContentLoaded', () => { if (screen === 'home' && PATH) renderCoach(false); });
  $('themeChips').addEventListener('click', (e) => {
    const b = e.target.closest('.tchip'); if (!b) return;
    const t = b.dataset.t;
    if (S.pthemes.includes(t)) { if (S.pthemes.length === 1) return; S.pthemes = S.pthemes.filter((x) => x !== t); }
    else S.pthemes = S.pthemes.concat(t);
    pset.n = 0; pset.clean = 0;
    save(); renderMode();
    // jump straight to a puzzle that fits, unless you're in the middle of one that does
    if (phase === 'busy') return;
    const fits = P && cur.mode === 'practice' && pz.matchesAny(P, S.pthemes);
    if (!fits || phase === 'done' || phase === 'shown') next(true);
  });
  $('rushStart').addEventListener('click', () => { if (!rush.on) startRush(); });
  $('diffToggle').addEventListener('click', () => { diffOpen = !diffOpen; renderDiff(); });
  $('diffBody').addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('button[data-off],button[data-tier]');
    if (!b || !TR) return;
    if (b.dataset.tier !== undefined) { if (TR.byId(b.dataset.tier)) setDiff({ kind: 'tier', tier: b.dataset.tier }); }
    else if (TR.OFFSETS.some((o) => o.off === +b.dataset.off)) setDiff({ kind: 'offset', off: +b.dataset.off });
  });
  $('diffRated').addEventListener('change', (e) => setDiff({ rated: !!e.target.checked }));
  $('dmSwitch').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-dm]'); if (!b || !PU.progress) return;
    PU.progress.mode = b.dataset.dm;
    renderProg();
  });
  $('goalBtn').addEventListener('click', () => {
    if (!PU.progress) return;
    const G = PU.progress.goals || [3, 5, 10, 20], g = PU.progress.state().goal;
    PU.progress.setGoal(G[(G.indexOf(g) + 1) % G.length]);
  });
  $('masteryGrid').addEventListener('click', (e) => { const b = e.target.closest('.mtile'); if (b) api.practice([b.dataset.theme]); });
  $('weakBtn').addEventListener('click', () => api.practice(weakestThemes()));
  if (PU.progress) PU.progress.onChange(scheduleProg);
  document.addEventListener('pu:view', (e) => {
    if (e.detail !== 'puzzles' && rush.on) endRush('left');
    // the map can only scroll to the pawn once it is on screen
    if (e.detail === 'puzzles' && screen === 'home') setTimeout(() => revealMap(true), 0);
  });
  // closing or reloading mid-puzzle after a wrong move still records it (then flush progress, whose own pagehide ran first)
  window.addEventListener('pagehide', () => { abandon(); if (PU.progress && PU.progress.flush) PU.progress.flush(); });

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
  function resetUI() {
    $('resetWrap').innerHTML = '<button class="linkish" id="resetBtn" type="button">Reset progress</button>';
    $('resetBtn').addEventListener('click', () => {
      $('resetWrap').innerHTML = '<span class="confirm">Start over at 400? <button class="btn" id="resetYes" type="button">Reset</button><button class="btn" id="resetNo" type="button">Cancel</button></span>';
      $('resetYes').addEventListener('click', () => {
        if (rush.on) endRush('switch');
        const pcs = S.pieces, dif = S.diff; S = fresh(); S.pieces = pcs; S.seenV = 1; S.classicV = 1; S.v3 = 1;
        for (const k in defaults) S[k] = JSON.parse(JSON.stringify(defaults[k]));
        // the difficulty setting survives a reset; its per-tier results don't
        S.diff = Object.assign(S.diff, { kind: dif.kind, off: dif.off, tier: dif.tier, rated: dif.rated }); normDiff();
        // the path starts over too, at the Starter zone (rating 400)
        S.path = null; normPath(); pathEnd = null;
        SEEN = new Set(); SOLVED = new Set(); MISSED = new Set(); FIN = new Set(); unseenN = PUZZLES.length;
        mode = 'rated';
        save(); resetUI(); showDelta(0); buildChips(); renderMode();
        if (screen === 'home') { ++loadToken; P = null; phase = 'done'; renderHome(); } else next(true);
      });
      $('resetNo').addEventListener('click', resetUI);
    });
  }
  resetUI();
  document.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('input,textarea,select,#diffCard,#pathBar,.pz-map')) return;
    if (document.body.dataset.view && document.body.dataset.view !== 'puzzles') return;
    if (screen === 'home') return;   // the map has its own buttons; the board's shortcuts wait until a puzzle is open
    if ((e.key === 'Enter' || e.key === 'ArrowRight') && !$('nextBtn').hidden) { e.preventDefault(); next(); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
    if (e.key === 'h' || e.key === 'H') hint();
  });

  // ---------- public API (docs/DESIGN.md) ----------
  const api = {
    // puzzle objects { id, fen, moves[], rating, themes[], phase, cat }; themes may be Lichess names or type keys
    query: (o) => pz.query(PUZZLES, o, seenFn),
    // switch to the Puzzles tab in Practice mode on these themes
    practice(themes) {
      const list = (Array.isArray(themes) ? themes : [themes]).filter(Boolean);
      if (PU.showView) PU.showView('puzzles');
      if (typeof Chess === 'undefined') return;
      setMode('practice', { themes: list });
    },
    rating: () => S.rating,
    // the difficulty setting: { kind: 'offset' | 'tier', off, tier, rated }
    difficulty: () => ({ kind: S.diff.kind, off: S.diff.off, tier: S.diff.tier, rated: S.diff.rated }),
    count: () => PUZZLES.length,
    // the puzzle path: a copy of its saved state; open the map; play the pawn's stop
    path: () => (PATH ? JSON.parse(JSON.stringify(S.path)) : null),
    home: () => goHome(),
    playPath: () => playPath(),
    // read-only peek for the headless smoke test (src/tools/puzzle-smoke.js)
    _debug: () => ({ P, step, phase, mode, screen, pathEnd, cur: Object.assign({}, cur), rush: { on: rush.on, score: rush.score, strikes: rush.strikes }, S })
  };
  PU.puzzles = api;

  if (typeof Chess === 'undefined') {
    setFeedback('bad', 'The chess engine didn’t load', '<p>Check your internet connection and reload the page.</p>');
    return;
  }
  upgrade();
  if (!MODES.includes(S.pmode) || S.pmode === 'rush') S.pmode = mode;
  mode = S.pmode;
  // nothing due: open on Rated rather than an empty board
  if (mode === 'review' && !dueCount()) mode = S.pmode = 'rated';
  S.pthemes = S.pthemes.filter((t) => countFor(t) > 0);
  if (mode === 'practice' && !S.pthemes.length) S.pthemes = weakestThemes().map(pz.chipOf);
  buildChips(); buildDiff();
  renderStats(); renderMode(); renderProg();
  // the Puzzles tab opens on the path map; the board (and a puzzle) waits until you pick a stop or a mode
  if (PATH) { phase = 'done'; showHome(true); syncButtons(); revealMap(false); } else resume();
  booted = true;
})();
