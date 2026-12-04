  // ================= COACHES =================
  // Three original coach characters. They all read the same engine analysis and say the same facts;
  // what changes is the voice: the first line of every comment, and how they react to your opponent's slips.
  const face = (o) => '<svg viewBox="0 0 48 48" aria-hidden="true">' +
    '<circle cx="24" cy="24" r="24" fill="' + o.tile + '"/>' +
    '<path d="M7 48c1.5-9 8.5-13.5 17-13.5S39.5 39 41 48z" fill="' + o.shirt + '"/>' +
    '<path d="M20 31h8v5.5c-1.2 1.2-2.6 1.8-4 1.8s-2.8-.6-4-1.8z" fill="' + o.skin + '" opacity=".85"/>' +
    (o.back || '') +
    '<ellipse cx="24" cy="21.5" rx="10" ry="11.2" fill="' + o.skin + '"/>' +
    '<path d="' + o.hair + '" fill="' + o.hc + '"/>' +
    '<circle cx="20" cy="22.5" r="1.35" fill="#2b2522"/><circle cx="28" cy="22.5" r="1.35" fill="#2b2522"/>' +
    '<path d="M20.2 27.4c2.2 1.9 5.4 1.9 7.6 0" fill="none" stroke="#2b2522" stroke-width="1.5" stroke-linecap="round"/>' +
    (o.extra || '') + '</svg>';
  const COACHES = [
    {
      id: 'ada', name: 'Coach Ada', style: 'Kind and patient', bio: 'Explains every move in simple words and cheers on your good ideas.',
      av: face({ tile: '#5fb3a8', shirt: '#2f6f69', skin: '#f1c7a5', hc: '#5a3825', hair: 'M13.6 22c-.8-8 4-13.4 10.4-13.4 6.8 0 11.2 5.2 10.4 13.4-1.6-4-4.6-6.6-8.8-7.4-2.2 2.4-6.6 4.6-12 7.4z',
        back: '<path d="M12.5 21c0 8 1 15 3.5 17h16c2.5-2 3.5-9 3.5-17z" fill="#5a3825"/>' }),
      say: {
        brilliant: ['Wow, brilliant!', 'What a find!'], great: ['Great move!', 'That was the only good move. Well spotted!'],
        best: ['That’s the best move.', 'Exactly right.', 'Perfect.'], excellent: ['Very nice.', 'A strong move.'], good: ['Good move.', 'That works.'],
        book: ['A book move.', 'Nice, straight from the opening book.'], inaccuracy: ['Close, but there was something better.', 'Not bad, but let’s look closer.'],
        mistake: ['Hmm, that’s a mistake.', 'Careful, that one costs you.'], miss: ['Oh, you missed a chance!', 'There was something better here!'],
        blunder: ['Oh no, that’s a blunder.', 'Ouch. Let’s see what went wrong.']
      },
      opp: { blunder: 'Your opponent just blundered! Take your time and look for the punishment.', mistake: 'Your opponent made a mistake. Can you find a way to take advantage?', mate: 'There’s a checkmate on the board for you. Can you find it?' },
      start: 'Hi, I’m Ada. I’ll tell you about every move. Remember: checks, captures and threats first!',
      win: 'You won! I’m proud of you. Let’s look at the review together.', loss: 'That one didn’t go your way, but every game teaches something. Let’s review it.', draw: 'A draw. Let’s see where you could have pushed for more.'
    },
    {
      id: 'leo', name: 'Coach Leo', style: 'High energy', bio: 'Loud, funny and in love with attacking chess.',
      av: face({ tile: '#e07a5f', shirt: '#8a3b2a', skin: '#c68a5e', hc: '#1f1a17', hair: 'M14 19.5c0-7 4.5-11.5 10-11.5s10 4.5 10 11.5c-1.4-2.6-3.4-4.2-6-4.8l-1 2.6-1.6-3-1.8 3-1.4-3-1.4 2.8c-2.8.6-5 2-6.8 2.4z',
        extra: '<path d="M14.2 17.5c3-4 16.6-4 19.6 0" fill="none" stroke="#f2c14e" stroke-width="2.4" stroke-linecap="round"/>' }),
      say: {
        brilliant: ['BRILLIANT! Are you kidding me?!', 'That’s a highlight-reel move!'], great: ['Boom! Great move!', 'Only move, and you found it!'],
        best: ['Yes! That’s the one.', 'Spot on!', 'Textbook!'], excellent: ['Ooh, I like it.', 'Strong stuff!'], good: ['Solid.', 'Sure, that works.'],
        book: ['Book move. You know your stuff!', 'Straight out of the opening book.'], inaccuracy: ['Eh, there was something juicier.', 'Not the sharpest, but okay.'],
        mistake: ['Whoa, whoa, whoa. Mistake!', 'Yikes, that hands them chances.'], miss: ['You let them off the hook!', 'There was a knockout punch there!'],
        blunder: ['Nooo! That’s a blunder!', 'Oof. That one hurts to watch.']
      },
      opp: { blunder: 'They blundered! Go get them!', mistake: 'They slipped up! Attack, attack, attack!', mate: 'There’s a checkmate! Finish it!' },
      start: 'Leo here! Let’s play some aggressive chess. Go for the king!',
      win: 'WHAT A GAME! You crushed it!', loss: 'Tough one! Shake it off and let’s see what happened.', draw: 'A draw! Next time we go for the win.'
    },
    {
      id: 'mira', name: 'Coach Mira', style: 'Calm and precise', bio: 'A thoughtful strategist who tells you exactly what matters and why.',
      av: face({ tile: '#7d7fd1', shirt: '#3c3e85', skin: '#e9b892', hc: '#2c2340', hair: 'M13.5 23c-1-9 4.2-14.6 10.5-14.6 6.6 0 11.4 5.4 10.5 14.6l-1.5-.8c-.4-4-2.4-6.8-5.6-8-3.4 2.8-8 3.8-12.4 4.2z',
        back: '<circle cx="24" cy="9" r="4.4" fill="#2c2340"/>',
        extra: '<g fill="none" stroke="#2b2522" stroke-width="1.1"><circle cx="20" cy="22.5" r="3"/><circle cx="28" cy="22.5" r="3"/><path d="M23 22.5h2"/></g>' }),
      say: {
        brilliant: ['Brilliant. A real sacrifice, correctly calculated.', 'Brilliant. That is master-level vision.'], great: ['A great move. Alternatives were clearly worse.', 'Great. The critical move.'],
        best: ['Best move.', 'The engine agrees.', 'Correct.'], excellent: ['Excellent. Nearly the top choice.', 'Excellent.'], good: ['Good. Playable.', 'Good, though not the most precise.'],
        book: ['Book. A well-known opening move.', 'Theory.'], inaccuracy: ['An inaccuracy. Small, but worth understanding.', 'Slightly imprecise.'],
        mistake: ['A mistake. Let’s find the reason.', 'This is a real mistake.'], miss: ['A missed opportunity.', 'You missed the critical continuation.'],
        blunder: ['A blunder. This changes the evaluation a lot.', 'A blunder. Look at what it allows.']
      },
      opp: { blunder: 'Your opponent has blundered. Calculate carefully: there is a strong continuation.', mistake: 'Your opponent made a mistake. Look for a forcing move.', mate: 'A forced checkmate is available. Check every forcing move.' },
      start: 'I’m Mira. Play calmly, and before each move ask: what does my opponent want?',
      win: 'Well played. A clean result.', loss: 'A loss. The review will show the turning point.', draw: 'A draw. Let’s see whether either side missed a win.'
    }
  ];
  const COACH = Object.fromEntries(COACHES.map((c) => [c.id, c]));
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const coach = () => COACH[cfg.coachId] || COACHES[0];
  // the coach's opening words for a classification ("Oh no, that’s a blunder.")
  const voice = (cls, isYou) => {
    if (!isYou) return '';
    const s = coach().say[cls];
    return s ? pick(s) : '';
  };

  // ================= PLAY =================
  const cfg = Object.assign({ bot: 'mo', color: 'w', hints: true, takebacks: true, feedback: true, coach: false, evalbar: false, coachId: 'ada' }, store.get('pawnup.play.cfg', {}));
  if (!BOT[cfg.bot]) cfg.bot = 'mo';
  if (!COACH[cfg.coachId]) cfg.coachId = 'ada';
  const saveCfg = () => store.set('pawnup.play.cfg', cfg);
  let mode = 'setup';     // setup | game | review
  let G = null;           // the game being played
  let R = null;           // the game being reviewed
  let turnToken = 0;
  const pBoard = new Board($('pBoard'), {
    movable: () => {
      if (mode === 'game' && G && !G.over && !G.busy && G.g.turn() === G.you) return G.you;
      if (mode === 'review' && R && R.retry && !R.retry.done) return R.retry.color;
      return null;
    },
    // while the bot thinks you can queue your next move, like on the big sites
    premovable: () => (mode === 'game' && G && !G.over && G.g.turn() !== G.you ? G.you : null),
    onMove: (from, to, promo, dragged) => (mode === 'review' ? retryMove(from, to, promo, dragged) : userMove(from, to, promo, dragged))
  });

  // engine status chip
  Engine.onStatus((s, kind) => {
    const chip = $('engineChip');
    chip.className = 'engine-chip' + (s === 'ready' ? ' ok' : s === 'failed' ? ' bad' : '');
    chip.lastElementChild.textContent = s === 'loading' ? 'Starting Stockfish…' : s === 'ready' ? (kind === 'slow' ? 'Stockfish 10 ready (slow mode)' : 'Stockfish 19 ready') : 'The engine couldn’t start. Reload the page to try again.';
  });

  function renderSetup() {
    const b = BOT[cfg.bot];
    $('botHero').innerHTML = botAv(b) + '<div><h2>' + esc(b.name) + '</h2><span class="r">Rating ' + rText(b) + '</span></div>';
    $('botBio').textContent = b.bio;
    $('botGroups').innerHTML = GROUPS.map(([label, lo, hi]) => '<div><div class="label">' + label + '</div><div class="bot-grid">' +
      BOTS.filter((x) => x.r >= lo && x.r < hi).map((x) => '<button class="bot-tile" type="button" data-bot="' + x.id + '" aria-pressed="' + (x.id === cfg.bot) + '" title="' + esc(x.name) + ' (' + rText(x) + ')">' + botAv(x) + rText(x) + '</button>').join('') +
      '</div></div>').join('');
    $('coachPick').innerHTML = COACHES.map((c) => '<button class="coach-tile" type="button" data-coach="' + c.id + '" aria-pressed="' + (c.id === cfg.coachId) + '"><span class="coach-av">' + c.av + '</span><span><b>' + esc(c.name) + '</b><small>' + esc(c.style) + '</small></span></button>').join('');
    $('coachBio').textContent = coach().bio;
    document.querySelectorAll('#colorSeg button').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.color === cfg.color)));
    $('optHints').checked = cfg.hints; $('optFeedback').checked = cfg.feedback; $('optCoach').checked = cfg.coach;
    $('optTakebacks').checked = cfg.takebacks; $('optEval').checked = cfg.evalbar;
    const games = store.get('pawnup.games', []);
    $('recentCard').hidden = !games.length;
    $('recentList').innerHTML = games.slice(0, 6).map((r) => {
      const b2 = BOT[r.bot] || BOTS[0];
      const res = r.winner === r.you ? 'win' : r.winner ? 'loss' : 'draw';
      return '<div class="recent-row">' + botAv(b2) + '<span class="meta"><b>' + esc(b2.name) + '</b> · you played ' + SIDE[r.you] + ' · ' + Math.ceil(r.moves.length / 2) + ' moves</span>' +
        '<span class="res ' + res + '">' + (res === 'win' ? 'Won' : res === 'loss' ? 'Lost' : 'Draw') + '</span><button class="btn sm" type="button" data-review="' + r.id + '">Review</button></div>';
    }).join('');
    // show the chosen bot across the board while choosing
    if (mode === 'setup') {
      const g = new Chess();
      pBoard.flip = cfg.color === 'b';
      pBoard.arrows = []; pBoard.badge = null; pBoard.hints = []; pBoard.premove = null;
      pBoard.set(g, null);
      renderBars({ bot: b, you: cfg.color === 'b' ? 'b' : 'w', g });
      $('pEval').hidden = true;
    }
  }
  $('botGroups').addEventListener('click', (e) => { const t = e.target.closest('[data-bot]'); if (!t) return; cfg.bot = t.dataset.bot; saveCfg(); renderSetup(); });
  $('coachPick').addEventListener('click', (e) => { const t = e.target.closest('[data-coach]'); if (!t) return; cfg.coachId = t.dataset.coach; saveCfg(); renderSetup(); });
  $('colorSeg').addEventListener('click', (e) => { const t = e.target.closest('[data-color]'); if (!t) return; cfg.color = t.dataset.color; saveCfg(); renderSetup(); });
  [['optHints', 'hints'], ['optFeedback', 'feedback'], ['optCoach', 'coach'], ['optTakebacks', 'takebacks'], ['optEval', 'evalbar']].forEach(([id, k]) => {
    $(id).addEventListener('change', () => { cfg[k] = $(id).checked; saveCfg(); });
  });
  $('recentList').addEventListener('click', (e) => {
    const t = e.target.closest('[data-review]'); if (!t) return;
    const rec = store.get('pawnup.games', []).find((r) => r.id === t.dataset.review);
    if (rec) startReview(rec);
  });
  $('playBtn').addEventListener('click', () => startGame());

  function showPanel(which) {
    mode = which;
    $('pSetup').hidden = which !== 'setup';
    $('pGame').hidden = which !== 'game';
    $('pReview').hidden = which !== 'review';
  }

  function capturedBy(g) {
    // pieces each side has taken, worked out from what is missing on the board
    const start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
    const have = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
    parseB(g.fen()).forEach((p) => { if (p && p.t !== 'k') have[p.c][p.t]++; });
    const out = { w: [], b: [] };
    const mat = { w: 0, b: 0 };
    for (const c of ['w', 'b']) for (const t of ['q', 'r', 'b', 'n', 'p']) {
      mat[c] += have[c][t] * VAL[t];
      for (let i = have[c][t]; i < start[t]; i++) out[other(c)].push(c + t);
    }
    return { out, diff: mat.w - mat.b };
  }
  function barHTML(name, rating, av, caps, adv, side, thinking) {
    return av + '<span class="pinfo"><span class="pline"><span class="pname">' + esc(name) + '</span>' + (rating ? '<span class="pmeta">(' + rating + ')</span>' : '') +
      (thinking ? '<span class="dots" aria-label="Thinking"><i></i><i></i><i></i></span>' : '') + '</span>' +
      '<span class="caps">' + caps.map((c) => '<i>' + pcSpan(c) + '</i>').join('') + (adv > 0 ? '<em class="adv">+' + adv + '</em>' : '') + '</span></span>' +
      '<span class="side-dot ' + side + '" title="' + SIDE[side] + '"></span>';
  }
  const youAv = '<span class="avatar me"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8.2" r="4.6"/><path d="M2.5 24c.4-6 4.3-9.4 9.5-9.4s9.1 3.4 9.5 9.4z"/></svg></span>';
  function renderBars(o) {
    const { out, diff } = capturedBy(o.g);
    const botSide = other(o.you);
    const youTop = pBoard.flip ? o.you === 'w' : o.you === 'b';
    const youBar = barHTML('You', null, youAv, out[o.you], o.you === 'w' ? diff : -diff, o.you, false);
    const botBar = barHTML(o.bot.name, rText(o.bot), botAv(o.bot), out[botSide], botSide === 'w' ? diff : -diff, botSide, !!o.thinking);
    $('pTop').innerHTML = youTop ? youBar : botBar;
    $('pBottom').innerHTML = youTop ? botBar : youBar;
  }

  function setEvalBar(ev) {
    const bar = $('pEval');
    if (!ev) return;
    const wp = wpW(ev);
    bar.classList.toggle('flip', pBoard.flip);
    bar.querySelector('.fill').style.height = (Math.max(0.03, Math.min(0.97, wp)) * 100) + '%';
    const t = $('pEvalTxt');
    t.textContent = evText(ev).replace('+', '').replace('−', '');
    const whiteAhead = wp >= 0.5;
    // the number sits at the end of the winning side's colour
    t.className = 'evaltxt ' + ((whiteAhead !== pBoard.flip) ? 'at-bottom' : 'at-top') + ' ' + (whiteAhead ? 'on-white' : 'on-black');
  }

  // ---------- a game ----------
  function newGameRecord(you, startSans) {
    const g = new Chess();
    const fens = [g.fen()], moves = [], sans = [];
    for (const s of startSans || []) { const m = g.move(s); if (!m) break; moves.push(uciOf(m)); sans.push(m.san); fens.push(g.fen()); }
    return { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), date: Date.now(), bot: cfg.bot, you, g, fens, moves, sans, over: null, live: {}, cls: {}, hints: 0, hintStep: 0 };
  }
  function startGame(startSans) {
    Engine.boot();
    const you = cfg.color === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : cfg.color;
    G = newGameRecord(you, startSans);
    turnToken++;
    R = null;
    showPanel('game');
    pBoard.flip = you === 'b';
    pBoard.arrows = []; pBoard.badge = null; pBoard.hints = []; pBoard.premove = null; pBoard.clearAnno();
    $('overCard').hidden = true;
    $('pTools').hidden = false;
    say(BOT[G.bot].hi);
    setCoach(null, you === 'w' ? 'You play White' : 'You play Black', '<p class="why">' + (you === G.g.turn() ? 'Your move.' : esc(BOT[G.bot].name) + ' moves first.') + '</p>', null, coach().start);
    window.PU.sfx.start();
    renderGame();
    saveCur();
    nextTurn();
  }
  function lastMoveOf(rec) {
    const u = rec.moves[rec.moves.length - 1];
    return u ? { from: u.slice(0, 2), to: u.slice(2, 4) } : null;
  }
  function renderGame() {
    if (!G) return;
    pBoard.set(G.g, lastMoveOf(G));
    renderBars({ bot: BOT[G.bot], you: G.you, g: G.g, thinking: G.thinking });
    $('pEval').hidden = !cfg.evalbar;
    const yourTurn = !G.over && G.g.turn() === G.you;
    $('bestBtn').innerHTML = UI.bulb + (G.hintStep >= 1 ? 'Show move' : 'Hint');
    $('threatBtn').innerHTML = UI.eye + 'Threats';
    $('undoBtn').innerHTML = UI.undo + 'Takeback';
    $('flipBtn').innerHTML = UI.flip + 'Flip';
    $('resignBtn').innerHTML = UI.flag + 'Resign';
    $('bestBtn').disabled = !cfg.hints || !yourTurn;
    $('bestBtn').title = cfg.hints ? 'A nudge first; press again to see the move' : 'Turn on hints before the game';
    $('threatBtn').disabled = !yourTurn;
    $('undoBtn').disabled = !cfg.takebacks || !!G.over || !G.moves.some((u, i) => G.fens[i].split(' ')[1] === G.you);
    $('resignBtn').disabled = !!G.over;
    renderMoveList($('pMoves'), G.sans, G.fens, G.live, null);
    $('pOpening').textContent = openingName(G.fens) || '';
  }
  function renderMoveList(el, sans, fens, clsMap, cur) {
    if (!sans.length) { el.innerHTML = '<span class="empty">No moves yet.</span>'; return; }
    const startNo = +fens[0].split(' ')[5];
    const blackFirst = fens[0].split(' ')[1] === 'b';
    const html = [];
    let no = startNo;
    if (blackFirst) html.push('<span class="n">' + no + '.</span><span></span>');
    for (let i = 0; i < sans.length; i++) {
      const isWhite = fens[i].split(' ')[1] === 'w';
      if (isWhite) html.push('<span class="n">' + no + '.</span>');
      const c = clsMap && clsMap[i];
      html.push('<button type="button" data-ply="' + (i + 1) + '"' + (cur === i + 1 ? ' class="cur"' : '') + '>' + (c ? ci(c.cls || c) : '') + esc(sans[i]) + '</button>');
      if (!isWhite) no++;
    }
    el.innerHTML = html.join('');
    const curEl = el.querySelector('.cur');
    if (curEl) { const top = curEl.offsetTop - el.offsetTop; if (top < el.scrollTop || top > el.scrollTop + el.clientHeight - 30) el.scrollTop = top - 60; }
    if (cur === null) el.scrollTop = el.scrollHeight;
  }
  function say(text) {
    if (!G && !R) return;
    const b = BOT[(G || R.rec).bot];
    $('sayAv').outerHTML = botAv(b).replace('class="bot-av"', 'class="bot-av" id="sayAv"');
    $('sayText').innerHTML = '<b>' + esc(b.name) + '</b>' + esc(text);
  }
  // The coach's speech bubble. line = the coach's own words in their voice (optional)
  function coachCard(prefix, cls, title, body, icon, line) {
    const box = $(prefix);
    box.className = 'card feedback coach-card' + (cls ? ' cls' : '');
    box.style.setProperty('--cc', cls ? 'var(--c-' + cls + ')' : '');
    $(prefix + 'Av').innerHTML = coach().av;
    $(prefix + 'Av').title = coach().name;
    $(prefix + 'Ico').innerHTML = cls ? CLS[cls].ico : (icon || UI.move);
    $(prefix + 'Ico').hidden = !cls && !icon;
    $(prefix + 'Title').textContent = title;
    $(prefix + 'Say').textContent = line || '';
    $(prefix + 'Say').hidden = !line;
    $(prefix + 'Body').innerHTML = body || '';
  }
  const setCoach = (cls, title, body, icon, line) => coachCard('pCoach', cls, title, body, icon, line);
  const setRvCoach = (cls, title, body, icon, line) => coachCard('rvCoach', cls, title, body, icon, line);
  const paras = (parts) => parts.filter(Boolean).map((p) => '<p class="why">' + p + '</p>').join('');

  function saveCur() {
    if (!G || G.over) { store.del('pawnup.play.cur'); return; }
    store.set('pawnup.play.cur', { id: G.id, date: G.date, bot: G.bot, you: G.you, moves: G.moves, live: G.live, hints: G.hints });
  }
  function overState(g) {
    if (g.in_checkmate()) return { winner: other(g.turn()), reason: 'checkmate' };
    if (g.in_stalemate()) return { winner: null, reason: 'stalemate' };
    if (g.insufficient_material()) return { winner: null, reason: 'insufficient material' };
    if (g.in_threefold_repetition()) return { winner: null, reason: 'repetition' };
    if (g.in_draw()) return { winner: null, reason: 'the 50-move rule' };
    return null;
  }
  function nextTurn() {
    if (!G) return;
    const o = overState(G.g);
    if (o) { endGame(o); return; }
    if (cfg.evalbar) { const fen = G.g.fen(), id = G.id; analysis(fen).then((a) => { if (a && G && G.id === id && G.g.fen() === fen) setEvalBar(a.e); }); }
    if (G.g.turn() === G.you) yourTurn(); else botTurn();
  }
  function yourTurn() {
    G.hintStep = 0;
    pBoard.hints = [];
    renderGame();
    if (pBoard.premove) {
      // a queued premove goes off as soon as it is your turn, if it is still legal
      const fen = G.g.fen(), token = turnToken;
      setTimeout(() => { if (G && token === turnToken && G.g.fen() === fen && !pBoard.playPremove()) window.PU.sfx.illegal(); }, 40);
      return;
    }
    if (cfg.coach) showBest(true);
    else analysis(G.g.fen()); // warm up, so hints and the rating of your move are quick
  }
  async function botTurn() {
    const token = ++turnToken;
    const bot = BOT[G.bot];
    G.thinking = true; renderGame();
    const t0 = Date.now();
    const u = await botPick(G.g, bot, G.moves.length);
    const think = bot.r >= 2800 ? 300 + Math.random() * 500 : 450 + Math.random() * 900;
    const wait = think - (Date.now() - t0);
    if (wait > 0) await sleep(wait);
    if (token !== turnToken || !G || G.over) return;
    G.thinking = false;
    if (!u) { renderGame(); setCoach(null, 'The engine stopped', '<p class="why">The bot couldn’t find a move. Reload the page to restart the engine.</p>'); return; }
    pBoard.arrows = []; // your move's label stays until you move again, like chess.com
    const m = G.g.move(mv(u));
    if (!m) return;
    record(m);
    moveSound(m, G.g, true);
    if (m.captured && VAL[m.captured] >= 3 && Math.random() < 0.8) say(chat('took', NAME[m.captured]));
    else if (m.san.includes('+') && !m.san.includes('#') && Math.random() < 0.3) say(chat('check'));
    saveCur();
    if (cfg.feedback) oppFeedback(G.moves.length - 1);
    nextTurn();
  }
  function record(m) {
    G.moves.push(uciOf(m)); G.sans.push(m.san); G.fens.push(G.g.fen());
  }
  async function userMove(from, to, promo) {
    if (!G || G.over || G.g.turn() !== G.you) return;
    const m = G.g.move(promo ? { from, to, promotion: promo } : { from, to });
    if (!m) { pBoard.render(); return; }
    record(m);
    moveSound(m, G.g, false);
    pBoard.arrows = []; pBoard.badge = null; pBoard.hints = [];
    if (m.captured && VAL[m.captured] >= 3 && Math.random() < 0.6) say(chat('lost', NAME[m.captured]));
    const ply = G.moves.length - 1;
    renderGame();
    saveCur();
    if (cfg.feedback) liveFeedback(ply);
    else setCoach(null, 'Your move: ' + m.san, '');
    nextTurn();
  }
  const inBookAt = (fens, i) => fens.slice(1, i + 2).every((f) => bookEntry(f));
  // rate move i of the current game (needs the analyses before and after it); remembers the result
  async function rateMove(i) {
    if (G.cls[i]) return G.cls[i];
    const [A, B] = await Promise.all([analysis(G.fens[i]), analysis(G.fens[i + 1])]);
    if (!A || !B) return null;
    const prev = i > 0 ? G.cls[i - 1] || null : null;
    const c = Coach.classify({ fen: G.fens[i], u: G.moves[i], A, B, prev, inBook: inBookAt(G.fens, i) });
    const m = new Chess(G.fens[i]).move(mv(G.moves[i]));
    Object.assign(c, { san: m.san, to: m.to, captured: m.captured || null, A, B });
    G.cls[i] = c;
    return c;
  }
  async function liveFeedback(i) {
    const id = G.id;
    setCoach(null, 'Checking ' + G.sans[i] + '…', '', UI.chart);
    // book moves need no engine: label them straight away
    if (inBookAt(G.fens, i) && G.moves.length - 1 === i) { pBoard.badge = { sq: G.moves[i].slice(2, 4), cls: 'book' }; pBoard.render(); }
    // rate the opponent's move first, so "Miss" knows whether there was a mistake to punish
    if (i > 0 && !G.cls[i - 1]) await rateMove(i - 1);
    if (!G || G.id !== id || G.moves.length <= i) return;
    const c = await rateMove(i);
    if (!G || G.id !== id || G.moves.length <= i) return;
    if (!c) { setCoach(null, 'Coach unavailable', '<p class="why">The engine isn’t running, so moves can’t be rated. Reload the page to try again.</p>'); return; }
    G.live[i] = c.cls;
    const inBook = c.cls === 'book';
    const x = Coach.explain({ fen: G.fens[i], u: G.moves[i], A: c.A, B: c.B, cls: c.cls, isYou: true, prev: G.cls[i - 1] || null, bookName: inBook ? openingName(G.fens.slice(0, i + 2)) : null });
    const bad = !GOODISH.includes(c.cls);
    let body = paras(x.parts);
    const btns = [];
    if (bad && cfg.takebacks && !G.over) btns.push('<button class="btn sm" type="button" data-act="takeback">' + UI.undo + 'Take it back</button>');
    if (btns.length) body += '<div class="fb-btns">' + btns.join('') + '</div>';
    setCoach(c.cls, x.title, body, null, voice(c.cls, true));
    if (G.moves.length - 2 <= i) {
      // label on your move (it stays after the bot replies); the danger it allows as a red arrow while the position is still on the board
      pBoard.badge = { sq: G.moves[i].slice(2, 4), cls: c.cls };
      if (G.moves.length - 1 === i && bad && x.threat && ['mistake', 'blunder', 'miss'].includes(c.cls)) pBoard.arrows = [{ from: x.threat.u.slice(0, 2), to: x.threat.u.slice(2, 4), color: ARROW.bad, op: 0.75 }];
      pBoard.render();
    }
    if (['blunder', 'mistake', 'miss'].includes(c.cls)) sound('bad'); else if (['brilliant', 'great'].includes(c.cls)) sound('good');
    renderMoveList($('pMoves'), G.sans, G.fens, G.live, null);
    saveCur();
  }
  // after the bot moves: if it slipped up, the coach tells you there is something to find
  async function oppFeedback(i) {
    const id = G.id;
    const c = await rateMove(i);
    if (!c || !G || G.id !== id || G.over || G.moves.length - 1 !== i || G.g.turn() !== G.you) return;
    const myMate = mateFor(c.B.e, G.you);
    if (!['mistake', 'blunder', 'miss'].includes(c.cls) && !(myMate && myMate <= 3)) return;
    const k = myMate && myMate <= 3 ? 'mate' : c.cls === 'mistake' ? 'mistake' : 'blunder';
    const what = myMate ? 'There is a forced checkmate in ' + myMate + '.' : 'You can win material or get a big advantage here.';
    setCoach(c.cls, BOT[G.bot].name + ' played ' + c.san + (c.cls === 'blunder' ? '??' : '?'),
      '<p class="why">' + what + ' Look for checks, captures and threats.</p>' + (cfg.hints ? '<div class="fb-btns"><button class="btn sm" type="button" data-act="hint">' + UI.bulb + 'Give me a hint</button></div>' : ''),
      null, coach().opp[k]);
  }
  // Hints come in two steps, like a real coach: first the idea and the piece, then the move itself.
  async function showBest(auto) {
    if (!G || G.over || G.g.turn() !== G.you) return;
    const fen = G.g.fen(), id = G.id;
    if (!auto && G.hintStep === 0) setCoach(null, 'Thinking…', '', UI.bulb);
    const A = await analysis(fen);
    if (!A || !G || G.id !== id || G.g.fen() !== fen || !A.pv.length) return;
    const best = A.pv[0];
    if (!auto && G.hintStep === 0) {
      const h = Coach.hintFor(fen, A);
      G.hintStep = 1; G.hints++;
      pBoard.hints = [h.from]; pBoard.arrows = [];
      pBoard.render();
      setCoach(null, 'Hint', '<p class="why">' + esc(h.idea) + '</p><p class="why">The highlighted piece is the one to move.</p><div class="fb-btns"><button class="btn sm" type="button" data-act="hint">' + UI.bulb + 'Show the move</button></div>', UI.bulb);
      renderGame();
      return;
    }
    G.hintStep = 2;
    pBoard.hints = [];
    pBoard.arrows = [{ from: best.slice(0, 2), to: best.slice(2, 4), color: ARROW.best }];
    pBoard.render();
    const who = whoFor(G.you, true);
    const gp = goodPoints(fen, best, A.pv, who, mateFor(A.e, G.you), G.cls[G.moves.length - 1] || null);
    let body = '<p class="why">' + (gp.pts.length ? 'It ' + joinPts(gp.pts) + '. ' : '') + standing(A.e, G.you, who) + '</p>';
    const danger = Coach.threatsAgainst(fen, G.you).filter((t) => t.kind === 'piece' && t.sq !== best.slice(0, 2) && t.v >= 2);
    if (danger.length && !(gp.f && gp.f.saved.length)) body += '<p class="why">Also watch out: your ' + NAME[danger[0].t] + ' on ' + danger[0].sq + ' is under attack.</p>';
    body += '<div class="muted-line">Line: <b>' + esc(numbered(fen, A.pv, 5)) + '</b> · Eval ' + evText(A.e) + '</div>';
    setCoach('best', 'Best move: ' + (gp.f ? gp.f.san : best), body);
    renderGame();
  }
  // what your opponent is threatening right now, drawn on the board
  function showThreats() {
    if (!G || G.over || G.g.turn() !== G.you) return;
    const fen = G.g.fen();
    const ts = Coach.threatsAgainst(fen, G.you);
    pBoard.hints = []; pBoard.clearAnno();
    pBoard.arrows = ts.filter((t) => t.u).slice(0, 3).map((t) => ({ from: t.u.slice(0, 2), to: t.u.slice(2, 4), color: ARROW.bad, op: 0.8 }));
    ts.filter((t) => t.kind === 'piece').slice(0, 3).forEach((t) => { pBoard.annoSq[t.sq] = 'red'; });
    pBoard.render();
    let body;
    if (!ts.length) body = '<p class="why">Nothing is under attack right now: no hanging pieces and no checkmate threats. Look for your own best plan.</p>';
    else {
      body = ts.slice(0, 3).map((t) => t.kind === 'mate'
        ? '<p class="why">Your opponent threatens checkmate with <b>' + esc(t.san) + '</b>!</p>'
        : '<p class="why">Your ' + NAME[t.t] + ' on ' + t.sq + ' can be won' + (t.by ? ' by the ' + NAME[t.by] : '') + (t.v < VAL[t.t] ? ' (it is attacked more times than it is defended)' : '') + '.</p>').join('');
    }
    setCoach(null, ts.length ? 'Threats against you' : 'No threats', body, UI.eye);
  }
  function takeback() {
    if (!G || G.over || !cfg.takebacks) return;
    turnToken++;
    Engine.cancel('bot');
    G.thinking = false;
    pBoard.premove = null;
    let undone = 0;
    while (G.moves.length && (undone === 0 || G.g.turn() !== G.you)) {
      const moverWasYou = G.fens[G.moves.length - 1].split(' ')[1] === G.you;
      G.g.undo(); G.moves.pop(); G.sans.pop(); G.fens.pop();
      delete G.live[G.moves.length]; delete G.cls[G.moves.length];
      if (moverWasYou) undone++;
    }
    pBoard.arrows = []; pBoard.badge = null; pBoard.hints = [];
    setCoach(null, 'Move taken back', '<p class="why">Try again. Look for checks, captures and threats first.</p>', UI.undo);
    renderGame();
    saveCur();
    nextTurn();
  }
  function endGame(o) {
    if (!G || G.over) return;
    G.over = o;
    turnToken++;
    G.thinking = false;
    pBoard.premove = null;
    const youWon = o.winner === G.you;
    $('overTitle').textContent = o.winner ? (youWon ? 'You won!' : BOT[G.bot].name + ' won') : 'Draw';
    $('overReason').textContent = 'by ' + o.reason;
    $('overCard').hidden = false;
    $('resignConfirm').hidden = true;
    say(chat(o.winner ? (youWon ? 'loss' : 'win') : 'draw'));
    setCoach(null, $('overTitle').textContent, '<p class="why">Open <b>Game Review</b> to see every move rated, your accuracy and the key moments.</p>', UI.chart, coach()[o.winner ? (youWon ? 'win' : 'loss') : 'draw']);
    sound(youWon ? 'solved' : o.winner ? 'bad' : 'good');
    // keep the last few games for review
    const rec = { id: G.id, date: G.date, bot: G.bot, you: G.you, moves: G.moves.slice(), winner: o.winner, reason: o.reason };
    const games = store.get('pawnup.games', []).filter((r) => r.id !== rec.id);
    games.unshift(rec);
    store.set('pawnup.games', games.slice(0, 12));
    store.del('pawnup.play.cur');
    renderGame();
  }
  $('bestBtn').addEventListener('click', () => showBest(false));
  $('threatBtn').addEventListener('click', showThreats);
  $('undoBtn').addEventListener('click', takeback);
  $('pCoachBody').addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    if (t.dataset.act === 'takeback') takeback();
    if (t.dataset.act === 'hint') showBest(false);
  });
  $('flipBtn').addEventListener('click', () => {
    pBoard.flip = !pBoard.flip;
    if (G) { renderGame(); if (cfg.evalbar) analysis(G.g.fen()).then((a) => a && setEvalBar(a.e)); }
  });
  $('resignBtn').addEventListener('click', () => { if (G && !G.over) $('resignConfirm').hidden = false; });
  $('resignNo').addEventListener('click', () => { $('resignConfirm').hidden = true; });
  $('resignYes').addEventListener('click', () => { if (G && !G.over) endGame({ winner: other(G.you), reason: 'resignation' }); });
  $('reviewBtn').addEventListener('click', () => { const rec = store.get('pawnup.games', []).find((r) => G && r.id === G.id); if (rec) startReview(rec); });
  $('rematchBtn').addEventListener('click', () => startGame());
  $('newBotBtn').addEventListener('click', () => { G = null; showPanel('setup'); renderSetup(); });

  // ================= GAME REVIEW =================
  let reviewToken = 0;
  const KEY = ['brilliant', 'great', 'miss', 'mistake', 'blunder'];
  function reviewMeta(rec) {
    const g = new Chess();
    const fens = [g.fen()], sans = [];
    for (const u of rec.moves) { const m = g.move(mv(u)); if (!m) break; sans.push(m.san); fens.push(g.fen()); }
    return { fens, sans };
  }
  async function startReview(rec) {
    const token = ++reviewToken;
    turnToken++;
    Engine.cancel('bot');
    G = null;
    showPanel('review');
    Engine.boot();
    const { fens, sans } = reviewMeta(rec);
    // analyses saved by older versions (Stockfish 10, one line) are redone with the new engine
    const saved = rec.an && rec.anV === 2 && rec.an.length === fens.length ? rec.an : null;
    R = { rec, fens, sans, an: saved, ply: 0, retry: null };
    pBoard.flip = rec.you === 'b';
    pBoard.arrows = []; pBoard.badge = null; pBoard.hints = []; pBoard.premove = null; pBoard.clearAnno();
    pBoard.set(new Chess(fens[0]), null);
    renderBars({ bot: BOT[rec.bot] || BOTS[0], you: rec.you, g: new Chess(fens[fens.length - 1]) });
    ['rvCoach', 'rvNav', 'rvSummary', 'rvGraphCard', 'rvMovesCard'].forEach((id) => { $(id).hidden = true; });
    $('rvProgressCard').hidden = false;
    $('pEval').hidden = false;
    setEvalBar({ cp: 0 });
    if (!R.an) {
      const an = [];
      for (let i = 0; i < fens.length; i++) {
        $('rvProgressText').textContent = i === 0 ? 'Starting Stockfish 19…' : 'Analyzing move ' + i + ' of ' + (fens.length - 1) + '…';
        const a = await analysis(fens[i], 'review');
        if (token !== reviewToken) return;
        if (!a) { $('rvProgressText').textContent = 'The engine couldn’t finish. Reload the page and try again.'; return; }
        an.push(slim(a));
        $('rvBar').style.width = Math.round(((i + 1) / fens.length) * 100) + '%';
      }
      R.an = an;
      rec.an = an; rec.anV = 2;
      const games = store.get('pawnup.games', []);
      const k = games.findIndex((r) => r.id === rec.id);
      if (k >= 0) { games[k].an = an; games[k].anV = 2; store.set('pawnup.games', games); }
    }
    computeReview();
    $('rvProgressCard').hidden = true;
    ['rvCoach', 'rvNav', 'rvSummary', 'rvGraphCard', 'rvMovesCard'].forEach((id) => { $(id).hidden = false; });
    renderSummary();
    goPly(0);
  }
  // opening / middlegame / endgame for each position
  function phaseOf(fen, ply, book) {
    const B = parseB(fen);
    const pieces = B.reduce((s, p) => s + (p && p.t !== 'p' && p.t !== 'k' ? VAL[p.t] : 0), 0);
    if (pieces <= 20) return 'end';
    if (book || ply < 16) return 'open';
    return 'mid';
  }
  function computeReview() {
    const { fens, an, rec } = R;
    R.cls = [];
    R.phase = [];
    let inBook = true, prev = null, ph = 'open';
    for (let i = 0; i < rec.moves.length; i++) {
      inBook = inBook && !!bookEntry(fens[i + 1]);
      const c = Coach.classify({ fen: fens[i], u: rec.moves[i], A: an[i], B: an[i + 1], prev, inBook });
      const m = new Chess(fens[i]).move(mv(rec.moves[i]));
      Object.assign(c, { san: m.san, to: m.to, captured: m.captured || null });
      R.cls.push(c);
      prev = c;
      // phases only move forward
      const p = phaseOf(fens[i], i, inBook);
      if (ph === 'open' && p !== 'open') ph = p;
      else if (ph === 'mid' && p === 'end') ph = 'end';
      R.phase.push(ph);
    }
    R.opening = openingName(fens);
    R.keys = R.cls.map((c, i) => (KEY.includes(c.cls) ? i + 1 : 0)).filter(Boolean);
  }
  function accOf(color, filter) {
    const wps = R.an.map((a) => wpW(a.e));
    const accs = R.cls.map((c, i) => (filter && !filter(i) ? null : c.acc));
    return Coach.gameAccuracy(wps, accs, color, R.fens[0].split(' ')[1]);
  }
  // a phase grade, shown with the classification icon it is closest to
  const gradeOf = (a) => (a === null ? null : a >= 90 ? 'best' : a >= 80 ? 'excellent' : a >= 70 ? 'good' : a >= 55 ? 'inaccuracy' : a >= 40 ? 'mistake' : 'blunder');
  function renderSummary() {
    const { rec } = R;
    const bot = BOT[rec.bot] || BOTS[0];
    const counts = { w: {}, b: {} };
    R.cls.forEach((c, i) => { const side = R.fens[i].split(' ')[1]; counts[side][c.cls] = (counts[side][c.cls] || 0) + 1; });
    const name = (s) => (s === rec.you ? 'You' : bot.name);
    const a = (s) => { const v = accOf(s); return v === null ? '–' : v.toFixed(1); };
    const res = rec.winner ? (rec.winner === rec.you ? 'You won' : bot.name + ' won') + ' by ' + rec.reason : 'Draw by ' + rec.reason;
    const PH = [['open', 'Opening'], ['mid', 'Middlegame'], ['end', 'Endgame']];
    const phaseRow = PH.map(([k, label]) => {
      const cells = ['w', 'b'].map((s) => {
        const v = accOf(s, (i) => R.phase[i] === k);
        const gr = gradeOf(v);
        return '<td class="num">' + (gr ? '<span title="' + v.toFixed(0) + '% accuracy">' + ci(gr) + '</span>' : '–') + '</td>';
      }).join('');
      return '<tr><td class="lab">' + label + '</td>' + cells + '</tr>';
    }).join('');
    $('rvSummary').innerHTML = '<div class="label">Game Review</div><div style="margin-top:4px">' + esc(res) + (R.opening ? ' · ' + esc(R.opening) : '') + '</div>' +
      '<div class="acc">' + ['w', 'b'].map((s) => '<div><span class="who">' + esc(name(s)) + '</span><b class="badge-' + s + '">' + a(s) + '</b><span class="who">Accuracy</span></div>').join('') + '</div>' +
      '<table class="counts"><tr><td></td><td class="num">' + esc(name('w')) + '</td><td class="num">' + esc(name('b')) + '</td></tr>' +
      CLS_ORDER.map((k) => { const w = counts.w[k] || 0, b = counts.b[k] || 0; return '<tr class="' + (w + b ? '' : 'zero') + '"><td class="lab">' + ci(k) + CLS[k].label + '</td><td class="num">' + w + '</td><td class="num">' + b + '</td></tr>'; }).join('') +
      '<tr class="sep"><td colspan="3"></td></tr>' + phaseRow + '</table>';
  }
  function renderGraph() {
    const n = R.fens.length - 1;
    const W = 600, H = 100;
    const x = (i) => (n ? (i / n) * W : 0);
    const y = (i) => (1 - wpW(R.an[i].e)) * H;
    let d = 'M0,' + H;
    for (let i = 0; i <= n; i++) d += ' L' + x(i).toFixed(1) + ',' + y(i).toFixed(1);
    d += ' L' + W + ',' + H + ' Z';
    let dots = '';
    R.cls.forEach((c, i) => {
      if (KEY.includes(c.cls)) dots += '<circle cx="' + x(i + 1).toFixed(1) + '" cy="' + y(i + 1).toFixed(1) + '" r="4.5" fill="var(--c-' + c.cls + ')" stroke="var(--panel)" stroke-width="1.5" vector-effect="non-scaling-stroke"/>';
    });
    const cx = x(R.ply).toFixed(1);
    $('rvGraph').innerHTML = '<rect width="' + W + '" height="' + H + '" fill="var(--ev-black)"/><path d="' + d + '" fill="var(--ev-white)"/>' +
      '<line x1="0" x2="' + W + '" y1="50" y2="50" stroke="var(--muted)" stroke-width="1" stroke-dasharray="4 4" vector-effect="non-scaling-stroke" opacity=".6"/>' +
      '<line x1="' + cx + '" x2="' + cx + '" y1="0" y2="' + H + '" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/>' + dots;
  }
  $('rvGraph').addEventListener('click', (e) => {
    if (!R || !R.an) return;
    const b = $('rvGraph').getBoundingClientRect();
    reviewToken++;
    goPly(Math.round(((e.clientX - b.left) / b.width) * (R.fens.length - 1)));
  });
  function goPly(p) {
    if (!R || !R.an) return;
    p = Math.max(0, Math.min(R.fens.length - 1, p));
    R.ply = p;
    R.retry = null;
    const g = new Chess(R.fens[p]);
    const u = R.rec.moves[p - 1];
    const c = p > 0 ? R.cls[p - 1] : null;
    pBoard.badge = c ? { sq: u.slice(2, 4), cls: c.cls } : null;
    pBoard.arrows = []; pBoard.hints = []; pBoard.clearAnno();
    if (c && !GOODISH.includes(c.cls)) {
      const best = R.an[p - 1].pv[0];
      if (best) pBoard.arrows = [{ from: best.slice(0, 2), to: best.slice(2, 4), color: ARROW.best }];
    }
    pBoard.set(g, u ? { from: u.slice(0, 2), to: u.slice(2, 4) } : null);
    setEvalBar(R.an[p].e);
    renderReviewCoach();
    renderMoveList($('rvMoves'), R.sans, R.fens, R.cls, p);
    $('rvOpening').textContent = R.opening || '';
    renderGraph();
    $('rvFirst').disabled = $('rvPrev').disabled = p === 0;
    $('rvNext').disabled = $('rvLast').disabled = p === R.fens.length - 1;
    $('rvKPrev').disabled = !R.keys.some((k) => k < p);
    $('rvKNext').disabled = !R.keys.some((k) => k > p);
  }
  function renderReviewCoach() {
    const p = R.ply;
    const you = R.rec.you;
    if (p === 0) {
      const mine = R.cls.filter((c, i) => R.fens[i].split(' ')[1] === you);
      const n = (k) => mine.filter((c) => c.cls === k).length;
      const good = n('best') + n('great') + n('brilliant') + n('excellent');
      const bad = n('blunder') + n('mistake') + n('miss');
      const acc = accOf(you);
      let msg = 'You played ' + good + ' strong move' + (good === 1 ? '' : 's') + ' (best, excellent or better)';
      msg += bad ? ' and made ' + bad + ' serious error' + (bad === 1 ? '' : 's') + ' (mistakes, misses and blunders).' : ' and no serious errors. Great job!';
      const line = acc === null ? '' : acc >= 90 ? 'An outstanding game!' : acc >= 80 ? 'A really good game.' : acc >= 65 ? 'A decent game, with some lessons in it.' : 'A tough game. Let’s learn from it.';
      // the biggest turning point: your move that lost the most
      let worst = -1;
      R.cls.forEach((c, i) => { if (R.fens[i].split(' ')[1] === you && ['blunder', 'mistake', 'miss'].includes(c.cls) && (worst < 0 || c.loss > R.cls[worst].loss)) worst = i; });
      setRvCoach(null, 'Your game in review', '<p class="why">' + msg + '</p><p class="why">Step through with ▸ or the arrow keys, or jump between key moments. When a move could be better, a green arrow shows the best move.</p>' +
        (worst >= 0 ? '<div class="fb-btns"><button class="btn sm" type="button" data-act="goto" data-ply="' + (worst + 1) + '">Show the turning point</button></div>' : ''), UI.chart, line);
      return;
    }
    const i = p - 1;
    const c = R.cls[i];
    const mover = R.fens[i].split(' ')[1];
    const isYou = mover === you;
    const x = Coach.explain({ fen: R.fens[i], u: R.rec.moves[i], A: R.an[i], B: R.an[i + 1], cls: c.cls, isYou, prev: R.cls[i - 1] || null, bookName: c.cls === 'book' ? openingName(R.fens.slice(0, p + 1)) : null });
    let body = paras(x.parts);
    body += '<div class="muted-line">' + (isYou ? 'Your move' : esc((BOT[R.rec.bot] || BOTS[0]).name) + '’s move') + ' · Eval ' + x.evals + '</div>';
    const btns = [];
    if (!GOODISH.includes(c.cls) && R.an[i].pv.length) {
      if (isYou) btns.push('<button class="btn sm" type="button" data-act="retry">' + UI.undo + 'Retry</button>');
      btns.push('<button class="btn sm" type="button" data-act="line">' + UI.ok + 'Best line</button>');
      if (x.follow.length > 1) btns.push('<button class="btn sm" type="button" data-act="follow">' + UI.eye + 'Show follow-up</button>');
    }
    if (btns.length) body += '<div class="fb-btns">' + btns.join('') + '</div>';
    setRvCoach(c.cls, x.label + ' is ' + CLS[c.cls].phrase, body, null, voice(c.cls, isYou));
  }
  $('rvCoachBody').addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t || !R) return;
    const act = t.dataset.act;
    if (act === 'goto') { reviewToken++; goPly(+t.dataset.ply); }
    else if (act === 'retry') startRetry();
    else if (act === 'line') { const i = R.ply - 1; playLine(R.fens[i], R.an[i].pv.slice(0, 6), 'Best line', 'best'); }
    else if (act === 'follow') {
      const i = R.ply - 1;
      const x = Coach.explain({ fen: R.fens[i], u: R.rec.moves[i], A: R.an[i], B: R.an[i + 1], cls: R.cls[i].cls, isYou: R.fens[i].split(' ')[1] === R.rec.you });
      playLine(R.fens[i], x.follow.slice(0, 6), 'What happens after ' + R.sans[i], R.cls[i].cls);
    }
    else if (act === 'back') { reviewToken++; goPly(R.ply); }
    else if (act === 'answer') { const i = R.ply - 1; R.retry = null; const best = R.an[i].pv[0]; pBoard.arrows = [{ from: best.slice(0, 2), to: best.slice(2, 4), color: ARROW.best }]; pBoard.render(); }
  });
  function startRetry() {
    const i = R.ply - 1;
    const color = R.fens[i].split(' ')[1];
    R.retry = { i, color, tries: 0 };
    pBoard.badge = null; pBoard.arrows = [];
    pBoard.set(new Chess(R.fens[i]), i > 0 ? { from: R.rec.moves[i - 1].slice(0, 2), to: R.rec.moves[i - 1].slice(2, 4) } : null);
    setEvalBar(R.an[i].e);
    setRvCoach(null, 'Find a better move', '<p class="why">You played <b>' + esc(R.sans[i]) + '</b> here. Look for checks, captures and threats, then make your move on the board.</p><div class="fb-btns"><button class="btn sm" type="button" data-act="answer">Show me</button><button class="btn sm" type="button" data-act="back">Back to the game</button></div>', UI.bulb);
  }
  async function retryMove(from, to, promo) {
    const r = R && R.retry;
    if (!r || r.done) return;
    const fen = R.fens[r.i];
    const g = new Chess(fen);
    const m = g.move(promo ? { from, to, promotion: promo } : { from, to });
    if (!m) { pBoard.render(); return; }
    r.done = true;
    pBoard.set(g, { from: m.from, to: m.to });
    moveSound(m, g, false);
    const A = R.an[r.i];
    setRvCoach(null, 'Checking ' + m.san + '…', '', UI.chart);
    const B = await analysis(g.fen(), 'review');
    if (!R || R.retry !== r) return;
    if (!B) { r.done = false; return; }
    const inBook = R.fens.slice(1, r.i + 1).every((f) => bookEntry(f)) && !!bookEntry(g.fen());
    const c = Coach.classify({ fen, u: uciOf(m), A, B, prev: R.cls[r.i - 1] || null, inBook });
    pBoard.badge = { sq: m.to, cls: c.cls }; pBoard.render();
    const ok = GOODISH.includes(c.cls);
    const x = Coach.explain({ fen, u: uciOf(m), A, B, cls: c.cls, isYou: true, prev: R.cls[r.i - 1] || null, bookName: inBook ? openingName(R.fens.slice(0, r.i + 1).concat([g.fen()])) : null });
    let body = paras(x.parts);
    body += '<div class="fb-btns">' + (ok ? '' : '<button class="btn sm" type="button" data-act="retry">Try again</button>') + '<button class="btn sm" type="button" data-act="back">Back to the game</button></div>';
    setRvCoach(c.cls, x.title, body, null, ok ? 'Well found!' : voice(c.cls, true));
    sound(ok ? 'good' : 'bad');
  }
  // play a line of moves on the board, one at a time
  async function playLine(fen, pv, title, cls) {
    const token = ++reviewToken;
    const g = new Chess(fen);
    pBoard.badge = null; pBoard.arrows = [];
    pBoard.set(g, null);
    setRvCoach(cls || 'best', title, '<p class="why"><b>' + esc(numbered(fen, pv, 6)) + '</b></p><div class="fb-btns"><button class="btn sm" type="button" data-act="back">Back to the game</button></div>');
    for (const u of pv) {
      await sleep(800);
      if (token !== reviewToken || !R) return;
      const m = g.move(mv(u));
      if (!m) return;
      moveSound(m, g, false);
      pBoard.set(g, { from: m.from, to: m.to });
    }
  }
  const nextKey = (dir) => { const k = dir > 0 ? R.keys.find((x) => x > R.ply) : [...R.keys].reverse().find((x) => x < R.ply); if (k) { reviewToken++; goPly(k); } };
  $('rvMoves').addEventListener('click', (e) => { const t = e.target.closest('[data-ply]'); if (t) { reviewToken++; goPly(+t.dataset.ply); } });
  $('rvFirst').innerHTML = UI.first; $('rvPrev').innerHTML = UI.prev; $('rvNext').innerHTML = UI.next; $('rvLast').innerHTML = UI.last;
  $('rvKPrev').innerHTML = UI.prev + 'Key moment'; $('rvKNext').innerHTML = 'Key moment' + UI.next;
  $('rvFirst').addEventListener('click', () => { reviewToken++; goPly(0); });
  $('rvPrev').addEventListener('click', () => { reviewToken++; goPly(R.ply - 1); });
  $('rvNext').addEventListener('click', () => { reviewToken++; goPly(R.ply + 1); });
  $('rvLast').addEventListener('click', () => { reviewToken++; goPly(R.fens.length - 1); });
  $('rvKPrev').addEventListener('click', () => nextKey(-1));
  $('rvKNext').addEventListener('click', () => nextKey(1));
  $('rvNewBtn').addEventListener('click', () => { reviewToken++; Engine.cancel('review'); R = null; showPanel('setup'); renderSetup(); });
  $('rvRematchBtn').addEventListener('click', () => { reviewToken++; Engine.cancel('review'); if (R) { cfg.bot = R.rec.bot; saveCfg(); } startGame(); });

  let pendingResume = false;
  enter.play = () => {
    Engine.boot();
    if (mode === 'setup') renderSetup();
    else if (mode === 'game' && G) { renderGame(); if (pendingResume) { pendingResume = false; nextTurn(); } }
  };

  // resume an unfinished game after a reload
  (function resume() {
    const cur = store.get('pawnup.play.cur', null);
    if (!cur || !BOT[cur.bot]) return;
    const g = new Chess();
    const fens = [g.fen()], sans = [];
    for (const u of cur.moves) { const m = g.move(mv(u)); if (!m) return; sans.push(m.san); fens.push(g.fen()); }
    G = { id: cur.id, date: cur.date, bot: cur.bot, you: cur.you, g, fens, moves: cur.moves.slice(), sans, over: null, live: cur.live || {}, cls: {}, hints: cur.hints || 0, hintStep: 0 };
    showPanel('game');
    pBoard.flip = G.you === 'b';
    $('overCard').hidden = true;
    say('Welcome back! Let’s keep going.');
    setCoach(null, 'Game resumed', '<p class="why">Your unfinished game is back where you left it.</p>');
    pendingResume = true;
  })();
  if (mode === 'setup') renderSetup();
