// Shared by Puzzles, Play and Openings: a smooth chess board (pieces slide between squares, drag follows
// the pointer, premoves, right-click marks and arrows), synthesized move sounds, and arrow drawing.
// Everything is exposed on window.PU.
(function () {
  'use strict';
  const PU = window.PU = window.PU || {};
  const FILES = 'abcdefgh';
  const reduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  PU.reduced = reduced;

  // ---------- sound: recordings of real chess pieces ("Light pieces", Freesound CC0; default), the original tones, or your own files ----------
  const SKEY = 'pawnup.sound', STYLE_KEY = 'pawnup.soundStyle5';
  const SOUNDS = /*SOUNDS*/{};
  let muted = false, style = 'wood';
  try {
    const v = localStorage.getItem(SKEY);
    if (v !== null) muted = v === '1';
    else { const old = JSON.parse(localStorage.getItem('pawnup.v2') || 'null'); if (old && old.muted) muted = true; }
    const st = localStorage.getItem(STYLE_KEY);
    if (st === 'classic' || st === 'custom') style = st;
  } catch (e) {}
  let ctx = null;
  const bufs = {};
  let ac = function () {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      // decode the recordings once; decoding works before the audio is unlocked
      Object.keys(SOUNDS).forEach((k) => {
        try {
          const bin = atob(SOUNDS[k]), arr = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
          const pr = ctx.decodeAudioData(arr.buffer, (b) => { bufs[k] = b; }, () => {}); if (pr && pr.catch) pr.catch(() => {});
        } catch (e) {}
      });
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  };
  const CUSTOM_KINDS = ['move', 'capture', 'check', 'castle'];
  const customKey = (k) => 'pawnup.snd.' + k;
  function decodeCustom(k) {
    let url = null;
    try { url = localStorage.getItem(customKey(k)); } catch (e) {}
    delete bufs['c_' + k];
    if (!url || !ctx) return Promise.resolve(false);
    // decoded by hand rather than fetch(), which a sandboxed page may not allow for data: URLs
    return new Promise((res) => {
      try {
        const bin = atob(url.slice(url.indexOf(',') + 1)), arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        const pr = ctx.decodeAudioData(arr.buffer, (b) => { bufs['c_' + k] = b; res(true); }, () => res(false)); if (pr && pr.catch) pr.catch(() => {});
      } catch (e) { res(false); }
    });
  }
  let customsLoaded = false;
  function loadCustoms() { if (customsLoaded || !ctx) return; customsLoaded = true; CUSTOM_KINDS.forEach(decodeCustom); }
  const _ac = ac;
  ac = function () { const c = _ac(); loadCustoms(); return c; };
  // browsers only allow audio after a tap or click: get ready on the first one, before any move happens
  ['pointerdown', 'keydown'].forEach((ev) => window.addEventListener(ev, function once() { try { ac(); } catch (e) {} window.removeEventListener(ev, once, true); }, true));
  function tone(freq, dur, type, vol, when) {
    if (muted) return;
    try {
      ac();
      const t = ctx.currentTime + (when || 0);
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type || 'triangle'; o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(vol || 0.12, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch (e) {}
  }
  // a soft note: quick fade-in, through a low-pass filter
  function softTone(f, dur, vol, when) {
    if (muted) return;
    try {
      ac();
      const t = ctx.currentTime + (when || 0), o = ctx.createOscillator(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
      fl.type = 'lowpass'; fl.frequency.value = 2000; o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(fl); fl.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dur + 0.03);
    } catch (e) {}
  }
  // a struck bar or bell: a few decaying partials, each [frequency, decay, level]
  function struck(modes, when, vol) {
    if (muted) return;
    try {
      ac();
      const t = ctx.currentTime + (when || 0);
      modes.forEach(([f, d, a]) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(a * vol, t + 0.0015); g.gain.exponentialRampToValueAtTime(0.0001, t + d * 4);
        o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + d * 4 + 0.02);
      });
    } catch (e) {}
  }
  const bell = (f, when, vol) => struck([[f, 0.18, 0.2], [f * 2.76, 0.05, 0.06], [f * 5.4, 0.02, 0.03]], when, vol);
  const marimba = (f, when, vol) => struck([[f, 0.07, 0.25], [f * 4, 0.015, 0.06]], when, vol);
  // play a recording; false if it isn't decoded yet, so the caller can fall back to a tone
  function sample(k, when, vol, rate) {
    try {
      ac();
      const b = bufs[k];
      if (!b) return false;
      const t = ctx.currentTime + (when || 0);
      const src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = b; src.playbackRate.value = rate || 1; g.gain.value = vol == null ? 1 : vol;
      src.connect(g); g.connect(ctx.destination); src.start(t);
      return true;
    } catch (e) { return true; }
  }
  const classic = {
    move: () => tone(220, 0.08, 'triangle', 0.16),
    capture: () => { tone(160, 0.1, 'square', 0.07); tone(120, 0.12, 'triangle', 0.12, 0.02); },
    premove: () => tone(220, 0.05, 'triangle', 0.06)
  };
  const wood = {
    move: () => sample('move', 0, 0.9),
    moveOpp: () => sample('move', 0, 0.85, 0.97),
    capture: () => sample('capture', 0, 1),
    castle: () => sample('move', 0, 0.85) && sample('move2', 0.12, 0.8),
    check: () => { if (!sample('move', 0, 0.9)) return false; bell(1760, 0.02, 0.35); return true; },
    promote: () => { if (!sample('move', 0, 0.9)) return false; marimba(784, 0.12, 0.8); marimba(1175, 0.2, 0.8); return true; },
    premove: () => sample('soft', 0, 0.35, 1.3),
    illegal: () => sample('soft', 0, 0.6, 0.8)
  };
  const own = (k, vol) => sample('c_' + k, 0, vol) || sample('c_move', 0, vol);
  const custom = {
    move: () => own('move'), moveOpp: () => own('move'), capture: () => own('capture'),
    castle: () => own('castle'), check: () => own('check'), promote: () => own('move'),
    premove: () => own('move', 0.35), illegal: () => true
  };
  const fallback = { moveOpp: 'move', castle: 'move', check: 'move', promote: 'move' };
  // board sounds follow the chosen style; the wooden ones fall back to the classic tone until decoded
  const board = (k) => () => {
    if (muted) return;
    if (style === 'wood' && wood[k] && wood[k]()) return;
    if (style === 'custom' && custom[k] && custom[k]()) return;
    const c = classic[k] || classic[fallback[k]];
    if (c) c();
  };
  const none = () => {};
  const sfx = {
    move: board('move'), moveOpp: board('moveOpp'), capture: board('capture'), castle: board('castle'),
    check: board('check'), promote: board('promote'), premove: board('premove'), illegal: board('illegal'),
    start: none, end: none,
    good: () => { tone(660, 0.12, 'sine', 0.1); tone(880, 0.18, 'sine', 0.1, 0.1); },
    solved: () => { tone(523, 0.14, 'sine', 0.1); tone(659, 0.14, 'sine', 0.1, 0.1); tone(784, 0.26, 'sine', 0.11, 0.2); },
    // soft, low and short: says "not quite" without a buzzer
    bad: () => { [392, 330, 262].forEach((f, i) => softTone(f, 0.18, 0.07, i * 0.11)); }
  };
  PU.sfx = sfx;
  PU.sound = {
    get muted() { return muted; },
    set muted(v) { muted = !!v; try { localStorage.setItem(SKEY, muted ? '1' : '0'); } catch (e) {} },
    get style() { return style; },
    set style(v) { style = v === 'classic' || v === 'custom' ? v : 'wood'; try { localStorage.setItem(STYLE_KEY, style); } catch (e) {} },
    kinds: CUSTOM_KINDS,
    hasCustom(k) { try { return !!localStorage.getItem(customKey(k)); } catch (e) { return false; } },
    // save one of your own sounds (a data: URL); resolves to false if it can't be stored or played
    setCustom(k, url) {
      try { if (url) localStorage.setItem(customKey(k), url); else localStorage.removeItem(customKey(k)); } catch (e) { return Promise.resolve(false); }
      ac();
      return url ? decodeCustom(k) : Promise.resolve(true);
    }
  };
  // the right sound for a chess.js move object; g is the game after the move
  PU.moveSound = (m, g, opp) => {
    if (!m) return;
    if (g && g.in_check && g.in_check()) sfx.check();
    else if (m.promotion) sfx.promote();
    else if (m.flags && (m.flags.includes('k') || m.flags.includes('q'))) sfx.castle();
    else if (m.captured) sfx.capture();
    else (opp ? sfx.moveOpp : sfx.move)();
  };

  // ---------- arrows (same look as the big chess sites; knight moves bend) ----------
  function arrowSVG(p1, p2, color, opacity) {
    const [x1, y1] = p1, [x2, y2] = p2;
    const dx = x2 - x1, dy = y2 - y1;
    const knight = (Math.abs(dx) === 1 && Math.abs(dy) === 2) || (Math.abs(dx) === 2 && Math.abs(dy) === 1);
    const pts = knight ? (Math.abs(dy) > Math.abs(dx) ? [[x1, y1], [x1, y2], [x2, y2]] : [[x1, y1], [x2, y1], [x2, y2]]) : [[x1, y1], [x2, y2]];
    const [px, py] = pts[pts.length - 2];
    const len = Math.hypot(x2 - px, y2 - py), ux = (x2 - px) / len, uy = (y2 - py) / len;
    const head = 0.46, half = 0.27, w = 0.2;
    const bx = x2 - ux * head, by = y2 - uy * head;
    const sx = pts[1][0] - pts[0][0], sy = pts[1][1] - pts[0][1], sl = Math.hypot(sx, sy);
    pts[0] = [x1 + (sx / sl) * 0.28, y1 + (sy / sl) * 0.28];
    pts[pts.length - 1] = [bx + ux * 0.01, by + uy * 0.01];
    return '<g opacity="' + opacity + '"><polyline points="' + pts.map((p) => p.join(',')).join(' ') + '" fill="none" stroke="' + color + '" stroke-width="' + w + '" stroke-linejoin="miter"/>' +
      '<polygon fill="' + color + '" points="' + [[x2, y2], [bx - uy * half, by + ux * half], [bx + uy * half, by - ux * half]].map((p) => p.join(',')).join(' ') + '"/></g>';
  }
  PU.arrowSVG = arrowSVG;

  // Right-click marks, like chess.com: click a square to highlight it, drag to draw an arrow.
  // Shift = green, Alt = blue, Ctrl = orange. A left click clears them.
  const ANNO = {
    red: { sq: 'rgba(235, 97, 80, .8)', ar: 'rgb(255, 170, 0)' },
    green: { sq: 'rgba(172, 206, 89, .8)', ar: 'rgb(159, 207, 63)' },
    blue: { sq: 'rgba(82, 176, 220, .8)', ar: 'rgb(72, 193, 249)' },
    orange: { sq: 'rgba(255, 170, 0, .8)', ar: 'rgb(235, 97, 80)' }
  };
  const annoColor = (e) => (e.shiftKey ? 'green' : e.altKey ? 'blue' : (e.ctrlKey || e.metaKey) ? 'orange' : 'red');
  const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

  // ---------- typed moves ----------
  // parseMove(game, text) reads what a player typed against the game's legal moves. It never changes the game.
  //   { empty: true }                   nothing typed
  //   { move: {from, to, promotion?} }  one legal move
  //   { move, pick: true }              a promotion move without the piece: the board opens its picker
  //   { err: 'text for the player' }    unreadable, illegal or ambiguous
  // SAN is case-forgiving, but a lowercase a-h first letter is a pawn ("b4" is never a bishop): "nf3" is Nf3, and "bc4"
  // is Bc4 only when no b-pawn can capture there. UCI ("e2e4", "e7e8q") and castling (O-O, 0-0-0, ooo) work too.
  const PIECE_NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  const plainSan = (m) => m.san.replace(/[+#]/g, '');
  function parseMove(g, raw) {
    const shown = String(raw == null ? '' : raw).trim();
    if (!shown) return { empty: true };
    if (!g || typeof g.moves !== 'function') return { err: 'No move can be typed here.' };
    const legal = g.moves({ verbose: true });
    const hint = 'Try e4, Nf3, O-O or e2e4.';
    const illegal = (msg) => ({ err: msg || shown + ' isn’t a legal move here.' });
    const ambiguous = (cands) => {
      const sans = [...new Set(cands.map(plainSan))];
      const froms = [...new Set(cands.map((m) => m.from))];
      const kind = PIECE_NAME[cands[0].piece];
      return { err: shown + ' could be ' + (froms.length === 2 ? 'either ' + kind : 'more than one ' + kind) + '. Try ' + sans.slice(0, 4).join(' or ') + '.' };
    };
    const finish = (cands, promo) => {
      if (!cands.length) return illegal();
      if ([...new Set(cands.map((m) => m.from + m.to))].length > 1) return ambiguous(cands);
      let c = cands;
      if (c[0].promotion) {
        if (promo) c = c.filter((m) => m.promotion === promo);
        if (!c.length) return illegal();
        if (!promo) return { move: { from: c[0].from, to: c[0].to }, pick: true };
      }
      return { move: { from: c[0].from, to: c[0].to, promotion: c[0].promotion } };
    };
    const s = shown.replace(/[‐-―−]/g, '-').replace(/[+#!?]+$/, '').trim();
    // castling: O-O, 0-0, o-o-o, ooo ...
    if (/^[0oO](\s*-?\s*[0oO]){1,2}$/.test(s)) {
      const long = s.replace(/[^0oO]/g, '').length === 3;
      const c = legal.filter((m) => m.flags.indexOf(long ? 'q' : 'k') >= 0);
      return c.length ? { move: { from: c[0].from, to: c[0].to } } : illegal('You can’t castle ' + (long ? 'long' : 'short') + ' right now.');
    }
    // UCI: e2e4, e2-e4, e7e8q, e7e8=Q
    let m = /^([a-h][1-8])\s*-?\s*([a-h][1-8])\s*=?\s*([qrbn])?$/i.exec(s);
    if (m) return finish(legal.filter((x) => x.from === m[1].toLowerCase() && x.to === m[2].toLowerCase()), m[3] && m[3].toLowerCase());
    // SAN, with or without x, = and the disambiguation
    let t = s.replace(/^P(?=[a-hA-H])/, '').replace(/[\sx:=-]/gi, '');
    let promo = null;
    m = /^(.*[18])([qrbn])$/i.exec(t);
    if (m) { t = m[1]; promo = m[2].toLowerCase(); }
    const unread = { err: 'I couldn’t read “' + shown + '”. ' + hint };
    if (!t) return unread;
    const asPawn = () => {
      const p = /^([a-h])?([a-h][1-8])$/.exec(t.toLowerCase());
      return p && finish(legal.filter((x) => x.piece === 'p' && x.to === p[2] && (!p[1] || x.from[0] === p[1])), promo);
    };
    const asPiece = () => {
      const p = /^([nbrqk])([a-h])?([1-8])?([a-h][1-8])$/.exec(t.toLowerCase());
      return p && finish(legal.filter((x) => x.piece === p[1] && x.to === p[4] && (!p[2] || x.from[0] === p[2]) && (!p[3] || x.from[1] === p[3])), null);
    };
    let out;
    if (/^[a-h]/.test(t)) {
      // a lowercase a-h is a pawn; "b" can also be a bishop, but only when no pawn move fits and the text is longer than a square
      out = asPawn();
      if (t[0] === 'b' && t.length > 2 && (!out || out.err)) { const alt = asPiece(); if (alt && !alt.err) out = alt; }
    } else if (/^[A-H]/.test(t)) out = t[0] === 'B' ? asPiece() : asPawn();
    else out = asPiece();
    return out || unread;
  }
  PU.parseMove = parseMove;

  // ---------- the board ----------
  // Pieces are real elements that stay alive between positions. set() works out which piece went where and
  // slides it there (captured pieces fade, castling moves both pieces), so moves, takebacks and stepping
  // through a game all animate. Squares, highlights, arrows and badges sit in their own layers.
  //
  // o.movable()    -> colour the user may move now, or null
  // o.premovable() -> colour that may queue a premove while waiting, or null (optional)
  // o.onMove(from, to, promo, dragged)
  // o.keyOff()     -> true while the view handles the board's keys itself (optional; Learn's square-picking steps)
  // o.typable()    -> false while the view takes no typed moves at all, which hides the field but keeps its space (optional)
  // Keyboard: Tab to the board, arrows move a square cursor, Enter/Space picks a piece up and drops it, Esc cancels.
  // mountInput(after) adds the "Type a move" field; a live region on the board announces the opponent's move.
  let boardUid = 0;
  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  class Board {
    constructor(el, o) {
      this.el = el; this.o = o || {};
      this.flip = false; this.g = null; this.last = null;
      this.sel = null; this.dests = []; this.arrows = []; this.badge = null; this.hints = []; this.promo = null;
      this.annoSq = {}; this.annoAr = {}; this.rdrag = null; this.drag = null; this.premove = null;
      this.pcs = new Map(); this.sqEls = {}; this.laidOut = null; this.fen = null; this.badgeKey = '';
      this.kcur = null; this.kb = false; this.ptr = false; this.field = null; this.annKey = '';
      el.classList.add('cb'); el._cb = this;   // (the smoke tests reach the board through this)
      el.innerHTML = '<div class="cb-sqs"></div><div class="cb-pcs"></div><svg class="arrows" viewBox="0 0 8 8" aria-hidden="true"></svg><div class="cb-fx"></div><div class="cb-kc" hidden></div><div class="cb-live sr-only" aria-live="polite" aria-atomic="true"></div>';
      this.sqLayer = el.firstChild; this.pcLayer = this.sqLayer.nextSibling; this.svg = this.pcLayer.nextSibling; this.fx = this.svg.nextSibling;
      this.kcEl = this.fx.nextSibling; this.liveEl = this.kcEl.nextSibling;
      if (!el.hasAttribute('tabindex')) el.tabIndex = 0;
      el.addEventListener('pointerdown', () => { this.ptr = true; this.kb = false; if (this.kcur) { this.kcur = null; this.drawCursor(); } }, true);
      el.addEventListener('focus', () => { this.kb = !this.ptr; this.drawCursor(); });   // ptr stays set until blur: a board the mouse focused keeps the page's arrow shortcuts
      el.addEventListener('blur', () => { this.kb = false; this.ptr = false; this.drawCursor(); });
      el.addEventListener('keydown', (e) => this.key(e));
      this.fx.addEventListener('click', (e) => { const b = this.promo && e.target.closest && e.target.closest('[data-promo]'); if (b) this.pickPromo(b.dataset.promo); });
      for (let i = 0; i < 64; i++) {
        const d = document.createElement('div');
        d.innerHTML = '<i class="hl"></i><i class="mk"></i><i class="dt"></i>';
        this.sqLayer.appendChild(d);
      }
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      el.addEventListener('pointerdown', (e) => this.down(e));
      el.addEventListener('pointermove', (e) => this.moved(e));
      el.addEventListener('pointerup', (e) => this.up(e));
      el.addEventListener('pointercancel', () => this.cancelDrag());
      el.addEventListener('lostpointercapture', () => { if (this.drag && this.drag.moved) this.cancelDrag(); });
    }
    // board geometry
    cr(sq) { const f = FILES.indexOf(sq[0]), r = +sq[1] - 1; return [this.flip ? 7 - f : f, this.flip ? r : 7 - r]; }
    xy(sq) { const [c, r] = this.cr(sq); return [c + 0.5, r + 0.5]; }
    sqAt(x, y) {
      const b = this.el.getBoundingClientRect();
      const col = Math.floor((x - b.left) / (b.width / 8)), row = Math.floor((y - b.top) / (b.height / 8));
      if (col < 0 || col > 7 || row < 0 || row > 7) return null;
      return FILES[this.flip ? 7 - col : col] + ((this.flip ? row : 7 - row) + 1);
    }
    layout() {
      const kids = this.sqLayer.children;
      this.sqEls = {};
      for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
        const f = this.flip ? 7 - col : col, r = this.flip ? row : 7 - row;
        const sq = FILES[f] + (r + 1);
        const d = kids[row * 8 + col];
        d.dataset.sq = sq; d.dataset.base = 'sq ' + ((f + r) % 2 === 1 ? 'l' : 'd');
        d.querySelectorAll('.coord').forEach((x) => x.remove());
        if (col === 0) d.insertAdjacentHTML('beforeend', '<span class="coord rk">' + (r + 1) + '</span>');
        if (row === 7) d.insertAdjacentHTML('beforeend', '<span class="coord fl">' + FILES[f] + '</span>');
        this.sqEls[sq] = d;
      }
      this.laidOut = this.flip;
    }
    sqEl(sq) { return this.sqEls[sq]; }
    // ---------- position ----------
    // set(game, lastMove, {animate}) — keeps a selection or premove if the position did not change
    set(g, last, opts) {
      const fen = g ? g.fen() : null;
      const same = fen === this.fen && (this.last && last ? this.last.from === last.from && this.last.to === last.to : this.last === (last || null));
      this.g = g; this.last = last || null;
      if (!same) { this.sel = null; this.dests = []; this.promo = null; }
      this.fen = fen;
      this.syncPieces(!(opts && opts.animate === false));
      this.render();
      if (!same) {
        this.fieldError('');
        // an opponent's move that leaves it your turn is read out in SAN once its piece has finished sliding
        if (last && g && typeof g.history === 'function' && this.annKey !== fen) {
          // views switch to "your move" a little after drawing the position, so look again for a couple of seconds
          const attempt = (n) => {
            if (this.fen !== fen || this.annKey === fen) return;
            const me = this.o.movable ? this.o.movable() : null;
            if (me && g.turn() === me) {
              const h = g.history();
              if (h.length) { this.annKey = fen; this.say('Opponent played ' + h[h.length - 1] + '.'); }
            } else if (n < 8) setTimeout(() => attempt(n + 1), 250);
          };
          setTimeout(() => attempt(0), reduced() ? 50 : 320);
        }
      }
    }
    syncPieces(anim) {
      if (this.laidOut !== this.flip) { this.layout(); this.pcs.forEach((rec, sq) => this.place(rec.el, sq, false)); anim = false; }
      const want = new Map();
      if (this.g) for (let i = 0; i < 64; i++) { const sq = FILES[i % 8] + ((i >> 3) + 1); const p = this.g.get(sq); if (p) want.set(sq, p.color + p.type); }
      const next = new Map(), left = [];
      this.pcs.forEach((rec, sq) => { if (want.get(sq) === rec.code) next.set(sq, rec); else left.push({ sq, rec }); });
      const dist = (a, b) => Math.hypot(FILES.indexOf(a[0]) - FILES.indexOf(b[0]), a[1] - b[1]);
      want.forEach((code, sq) => {
        if (next.has(sq)) return;
        // the nearest piece of the same kind that is no longer where it was slides over
        let best = null;
        left.forEach((x) => { if (x.rec && x.rec.code === code && (!best || dist(x.sq, sq) < dist(best.sq, sq))) best = x; });
        let rec;
        if (best) { rec = best.rec; best.rec = null; this.place(rec.el, sq, anim); }
        else { rec = { el: this.makePiece(code), code }; this.place(rec.el, sq, false); if (anim && !reduced()) { rec.el.classList.add('born'); requestAnimationFrame(() => rec.el.classList.remove('born')); } }
        next.set(sq, rec);
      });
      left.forEach((x) => { if (x.rec) this.dropPiece(x.rec.el, anim); });
      this.pcs = next;
    }
    makePiece(code) {
      const el = document.createElement('div');
      el.className = 'pc cb-pc ' + code;
      this.pcLayer.appendChild(el);
      return el;
    }
    place(el, sq, anim) {
      const [c, r] = this.cr(sq);
      const tf = 'translate(' + c * 100 + '%,' + r * 100 + '%)';
      el.dataset.sq = sq;
      if (!anim || reduced()) {
        el.classList.add('still');
        el.style.transform = tf;
        void el.offsetWidth;
        el.classList.remove('still');
      } else if (el.style.transform !== tf) {
        el.classList.add('sliding');
        el.style.transform = tf;
        clearTimeout(el._t);
        el._t = setTimeout(() => el.classList.remove('sliding'), 260);
      }
    }
    dropPiece(el, anim) {
      if (!anim || reduced()) { el.remove(); return; }
      el.classList.add('gone');
      setTimeout(() => el.remove(), 220);
    }
    animate() { return Promise.resolve(); } // set() animates on its own now
    // ---------- overlays ----------
    render() {
      if (this.laidOut !== this.flip) this.syncPieces(false);
      const g = this.g;
      let chk = null;
      if (g && g.in_check()) { const t = g.turn(); this.pcs.forEach((rec, sq) => { if (rec.code === t + 'k') chk = sq; }); }
      const tint = this.badge && this.badge.cls && this.last && this.last.to === this.badge.sq ? 'var(--c-' + this.badge.cls + ')' : null;
      for (const sq in this.sqEls) {
        const d = this.sqEls[sq];
        const c = [d.dataset.base];
        const isLast = this.last && (this.last.from === sq || this.last.to === sq);
        if (isLast) c.push(tint ? 'tint' : 'last');
        if (this.sel === sq) c.push(this.premove === null && this.selPre ? 'presel' : 'sel');
        if (this.premove && (this.premove.from === sq || this.premove.to === sq)) c.push('pre');
        if (chk === sq) c.push('check');
        if (this.hints.includes(sq)) c.push('hint');
        if (this.dests.includes(sq)) c.push(this.pcs.has(sq) ? 'dest occ' : 'dest');
        if (this.annoSq[sq]) c.push('mk-' + this.annoSq[sq]);
        const cls = c.join(' ');
        if (d.className !== cls) d.className = cls;
        if (isLast && tint) d.style.setProperty('--cc', tint); else d.style.removeProperty('--cc');
        const rec = this.pcs.get(sq);
        const label = sq + (rec ? ' ' + (rec.code[0] === 'w' ? 'white ' : 'black ') + NAME[rec.code[1]] : '');
        if (d.getAttribute('aria-label') !== label) d.setAttribute('aria-label', label);
      }
      this.renderFx();
      this.drawArrows();
      this.drawCursor();
      this.refreshInput();
    }
    drawCursor() {
      const k = this.kb && this.kcur && !this.promo ? this.kcur : null;
      if (!k) { this.kcEl.hidden = true; return; }
      const [c, r] = this.cr(k);
      this.kcEl.style.left = c * 12.5 + '%'; this.kcEl.style.top = r * 12.5 + '%';
      this.kcEl.hidden = false;
    }
    // announce text to screen readers (the live region is on the board, so it needs no field)
    say(text) { this.liveEl.textContent = ''; setTimeout(() => { this.liveEl.textContent = text; }, 30); }
    renderFx() {
      const b = this.badge;
      const key = b ? b.sq + (b.cls || '') + (b.kind || '') + this.flip : '';
      if (key !== this.badgeKey || this.promo || this.fx.querySelector('.promo')) {
        this.badgeKey = key;
        let html = '';
        if (b) {
          const [c, r] = this.cr(b.sq);
          const style = 'left:' + (c + 1) * 12.5 + '%;top:' + r * 12.5 + '%;' + (b.cls ? '--cc:var(--c-' + b.cls + ')' : '');
          html += '<span class="badge ' + (b.cls ? 'cls' : b.kind || '') + '" style="' + style + '">' + (b.ico || (b.cls && PU.clsIco ? PU.clsIco(b.cls) : '')) + '</span>';
        }
        if (this.promo) {
          const color = this.promo.color;
          const [c] = this.cr(this.promo.to);
          const atTop = (this.promo.to[1] === '8') !== this.flip;
          html += '<div class="promo-veil"></div><div class="promo' + (atTop ? '' : ' up') + '" style="left:' + c * 12.5 + '%;' + (atTop ? 'top:0' : 'bottom:0') + '">' +
            ['q', 'n', 'r', 'b'].map((p) => '<button type="button" data-promo="' + p + '" aria-label="Promote to ' + NAME[p] + '"><span class="pc ' + color + p + '"></span></button>').join('') + '</div>';
        }
        // the picker is rebuilt on every render while it is open: keep the focus on the piece that had it
        const had = this.promo && document.activeElement && this.fx.contains(document.activeElement) ? document.activeElement.dataset.promo : null;
        this.fx.innerHTML = html;
        if (this.promo && this.promo.kb) {
          const b = had ? this.fx.querySelector('[data-promo="' + had + '"]') : this.promo.focused ? null : this.fx.querySelector('[data-promo]');
          if (b) { b.focus(); this.promo.focused = true; }
        }
      }
    }
    drawArrows() {
      let html = this.arrows.map((a) => arrowSVG(this.xy(a.from), this.xy(a.to), a.color, a.op || 0.85)).join('');
      html += Object.entries(this.annoAr).map(([k, c]) => { const [a, b] = k.split('-'); return arrowSVG(this.xy(a), this.xy(b), ANNO[c].ar, 0.8); }).join('');
      if (this.rdrag && this.rdrag.to !== this.rdrag.from) html += arrowSVG(this.xy(this.rdrag.from), this.xy(this.rdrag.to), ANNO[this.rdrag.color].ar, 0.8);
      this.svg.innerHTML = html;
    }
    clearAnno() { this.annoSq = {}; this.annoAr = {}; }
    hasAnno() { return Object.keys(this.annoSq).length > 0 || Object.keys(this.annoAr).length > 0; }
    // ---------- moves ----------
    legalFrom(sq) { return this.g ? this.g.moves({ square: sq, verbose: true }) : []; }
    // squares a piece could reach once it is your turn (used for premoves): moves as if it were your turn,
    // plus pawn captures onto squares that are empty now
    preDests(sq) {
      const p = this.g.get(sq);
      if (!p) return [];
      const parts = this.g.fen().split(' ');
      parts[1] = p.color; parts[3] = '-';
      let out = [];
      try {
        const t = new (window.Chess)(parts.join(' '));
        out = t.moves({ square: sq, verbose: true }).map((m) => m.to);
      } catch (e) {}
      if (p.type === 'p') {
        const f = FILES.indexOf(sq[0]), r = +sq[1] + (p.color === 'w' ? 1 : -1);
        [f - 1, f + 1].forEach((x) => { if (x >= 0 && x < 8 && r >= 1 && r <= 8) out.push(FILES[x] + r); });
      }
      return [...new Set(out)];
    }
    select(sq, pre) {
      this.sel = sq; this.selPre = !!pre;
      this.dests = pre ? this.preDests(sq) : this.legalFrom(sq).map((m) => m.to);
      this.render();
    }
    deselect() { if (this.sel) { this.sel = null; this.dests = []; this.selPre = false; this.render(); } }
    cancelPremove() { if (this.premove) { this.premove = null; this.render(); } }
    tryMove(from, to, dragged, src) {
      const ms = this.legalFrom(from).filter((m) => m.to === to);
      this.sel = null; this.dests = []; this.selPre = false;
      if (!ms.length) { this.syncPieces(true); this.render(); return; }
      if (ms.some((m) => m.promotion)) { this.promo = { from, to, dragged, color: ms[0].color, kb: !!src, src }; this.render(); return; }
      this.render();
      this.o.onMove(from, to, undefined, dragged);
    }
    // play the queued premove if it is legal now; returns true if it was played
    playPremove() {
      const p = this.premove;
      if (!p) return false;
      this.premove = null;
      const ms = this.legalFrom(p.from).filter((m) => m.to === p.to);
      if (!ms.length) { this.render(); return false; }
      this.render();
      this.o.onMove(p.from, p.to, ms.some((m) => m.promotion) ? 'q' : undefined, false);
      return true;
    }
    // ---------- keyboard input ----------
    describe(sq) {
      const p = this.g && this.g.get(sq);
      return sq + (p ? ', ' + (p.color === 'w' ? 'white ' : 'black ') + PIECE_NAME[p.type] : ', empty') + (this.sel && this.dests.includes(sq) ? ', legal move' : '');
    }
    key(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (this.o.keyOff && this.o.keyOff()) return;
      if (!this.ptr) this.kb = true;   // a key press that reaches the board is keyboard use, unless the mouse focused it
      const k = e.key;
      if (this.promo) {
        // the promotion picker: arrows move between the pieces, Q N R B pick one, Enter or Space picks the focused one, Esc cancels
        const bs = [...this.fx.querySelectorAll('[data-promo]')];
        const L = k.length === 1 ? k.toLowerCase() : '';
        if (L && 'qnrb'.indexOf(L) >= 0) { e.preventDefault(); e.stopPropagation(); this.pickPromo(L); }
        else if (k === 'Enter' || k === ' ') { e.preventDefault(); e.stopPropagation(); const i = bs.indexOf(document.activeElement); this.pickPromo(bs[i >= 0 ? i : 0].dataset.promo); }
        else if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); this.cancelPromo(); }
        else if (ARROWS[k] && bs.length) {
          e.preventDefault(); e.stopPropagation();
          const d = ARROWS[k];
          let step = d[0] || d[1];
          if (d[1] && this.fx.querySelector('.promo.up')) step = -step;
          const i = Math.max(0, bs.indexOf(document.activeElement));
          bs[(i + step + bs.length) % bs.length].focus();
        }
        return;
      }
      const me = this.o.movable ? this.o.movable() : null;
      const pre = !me && this.o.premovable ? this.o.premovable() : null;
      if (k === 'Escape') {
        if (this.sel || this.premove) { e.preventDefault(); e.stopPropagation(); this.sel = null; this.dests = []; this.selPre = false; this.premove = null; this.render(); this.say('Cancelled'); }
        else if (this.kcur) { this.kcur = null; this.drawCursor(); }
        return;
      }
      if (!this.kb || !this.g || !(me || pre)) return;
      const d = ARROWS[k];
      if (d) {
        e.preventDefault(); e.stopPropagation();   // not also the page's Back / Next arrows
        if (!this.kcur) this.kcur = this.sel || (this.flip ? 'e5' : 'e4');
        else {
          const [c, r] = this.cr(this.kcur);
          const nc = Math.max(0, Math.min(7, c + d[0])), nr = Math.max(0, Math.min(7, r + d[1]));
          this.kcur = FILES[this.flip ? 7 - nc : nc] + ((this.flip ? nr : 7 - nr) + 1);
        }
        this.drawCursor();
        this.say(this.describe(this.kcur));
      } else if (k === 'Enter' || k === ' ') {
        e.preventDefault(); e.stopPropagation();
        if (!this.kcur) { this.kcur = this.sel || (this.flip ? 'e5' : 'e4'); this.drawCursor(); this.say(this.describe(this.kcur)); return; }
        this.pressSq(this.kcur, me, pre);
      }
    }
    // Enter or Space on a square: the keyboard version of a click (pick up, drop, pick another piece, or put it back)
    pressSq(sq, me, pre) {
      const side = me || pre;
      if (this.sel && this.dests.includes(sq) && this.sel !== sq) {
        if (this.selPre) { this.premove = { from: this.sel, to: sq }; this.sel = null; this.dests = []; this.selPre = false; sfx.premove(); this.render(); }
        else this.tryMove(this.sel, sq, false, 'board');
        return;
      }
      const p = this.g.get(sq);
      if (p && p.color === side) {
        if (this.premove) this.premove = null;
        if (this.sel === sq) { this.deselect(); this.say('Put back'); return; }
        this.select(sq, !me);
        this.say('Picked up ' + this.describe(sq) + '. ' + (this.dests.length ? 'Moves to ' + this.dests.join(', ') + '.' : 'No legal moves.'));
      } else {
        if (this.premove) this.premove = null;
        this.sel = null; this.dests = []; this.selPre = false; this.render();
      }
    }
    pickPromo(piece) {
      const p = this.promo;
      if (!p) return;
      this.promo = null;
      this.render();
      if (p.kb) this.refocus(p.src);
      this.o.onMove(p.from, p.to, piece, true);
    }
    cancelPromo() {
      const p = this.promo;
      this.promo = null; this.syncPieces(true); this.render();
      if (p && p.kb) this.refocus(p.src);
    }
    refocus(src) { try { (src === 'field' && this.field && !this.field.input.disabled ? this.field.input : this.el).focus(); } catch (e) {} }

    // ---------- typed moves ----------
    // Reads the text against the legal moves and plays it exactly like a click would: through tryMove (so a promotion
    // without a piece opens the picker) or, with the piece given, through onMove as the picker would.
    typeMove(text) {
      const me = this.o.movable ? this.o.movable() : null;
      if (!this.g || typeof this.g.move !== 'function' || !me || this.g.turn() !== me) return { err: 'It isn’t your turn.' };
      const r = parseMove(this.g, text);
      if (r.empty || r.err) return r;
      const f = this.field;
      this.promo = null; this.sel = null; this.dests = []; this.selPre = false; this.premove = null;
      this.keepFocus = !!(f && document.activeElement === f.input);
      if (r.pick || !r.move.promotion) this.tryMove(r.move.from, r.move.to, false, 'field');
      else { this.render(); this.o.onMove(r.move.from, r.move.to, r.move.promotion, true); }
      return { ok: true };
    }
    // the "Type a move" field, placed after the element `after` (default: after the board's frame)
    mountInput(after) {
      if (this.field) return this.field;
      const id = 'cbt' + (++boardUid);
      const form = document.createElement('form');
      form.className = 'cb-type';
      form.setAttribute('autocomplete', 'off');
      form.noValidate = true;
      form.innerHTML = '<input class="cb-type-in" id="' + id + '" type="text" enterkeyhint="go" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="24" ' +
        'placeholder="e.g. Nf3, e4, O-O, e2e4" aria-label="Type a move" aria-describedby="' + id + 'e" title="Type a move and press Enter. To use the keyboard on the board instead: Tab to it, arrow keys to move the cursor, Enter to pick up and drop a piece, Esc to cancel.">' +
        '<span class="cb-type-err" id="' + id + 'e" role="alert"></span>';
      const input = form.firstChild, err = input.nextSibling;
      const f = this.field = { form, input, err };
      const host = after || this.el.parentNode;
      host.parentNode.insertBefore(form, host.nextSibling);
      const submit = () => {
        const r = this.typeMove(input.value);
        if (r.empty) return;
        if (r.err) this.fieldError(r.err);
        else { input.value = ''; this.fieldError(''); }
      };
      input.addEventListener('input', () => this.fieldError(''));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); submit(); }
        else if (e.key === 'Escape') { input.value = ''; this.fieldError(''); }
      });
      form.addEventListener('submit', (e) => { e.preventDefault(); submit(); });
      // keeps itself current even when the view changes whose turn it is without redrawing the board
      f.timer = setInterval(() => { if (!form.isConnected) clearInterval(f.timer); else this.refreshInput(); }, 250);
      this.refreshInput();
      return f;
    }
    fieldError(msg) {
      const f = this.field;
      if (!f) return;
      if (f.err.textContent !== msg) f.err.textContent = msg;
      if (msg) f.input.setAttribute('aria-invalid', 'true'); else f.input.removeAttribute('aria-invalid');
    }
    refreshInput() {
      const f = this.field;
      if (!f) return;
      const g = this.g, real = !!(g && typeof g.move === 'function');
      const typable = real && (this.o.typable ? !!this.o.typable() : true);
      const me = this.o.movable ? this.o.movable() : null;
      const on = !!(typable && me && g.turn() === me);
      f.form.classList.toggle('na', !typable);
      if (f.input.disabled === on) {
        // a disabled field loses focus; hand it back when it is the player's turn again (not on touch screens, where that would raise the keyboard)
        if (!on && document.activeElement === f.input) this.keepFocus = true;
        f.input.disabled = !on;
      }
      if (on && this.keepFocus) {
        this.keepFocus = false;
        const a = document.activeElement;
        if ((!a || a === document.body) && !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches)) { try { f.input.focus(); } catch (e) {} }
      }
    }

    // ---------- pointer input ----------
    down(e) {
      if (this.promo) {
        e.preventDefault();
        const pb = e.target.closest && e.target.closest('[data-promo]');
        const p = this.promo; this.promo = null;
        if (pb) this.o.onMove(p.from, p.to, pb.dataset.promo, true);
        else { this.syncPieces(true); this.render(); }
        return;
      }
      const sq = this.sqAt(e.clientX, e.clientY);
      if (e.button === 2) {
        if (!sq) return;
        e.preventDefault();
        this.rdrag = { from: sq, to: sq, color: annoColor(e) };
        try { this.el.setPointerCapture(e.pointerId); } catch (err) {}
        if (this.sel) { this.sel = null; this.dests = []; }
        if (this.premove) this.premove = null;
        this.render();
        return;
      }
      if (e.button !== undefined && e.button !== 0) return;
      if (this.hasAnno()) { this.clearAnno(); this.render(); }
      if (!sq || !this.g) return;
      const me = this.o.movable ? this.o.movable() : null;
      const pre = !me && this.o.premovable ? this.o.premovable() : null;
      const side = me || pre;
      if (!side) { this.deselect(); return; }
      e.preventDefault();
      // second click of a click-click move (or premove)
      if (this.sel && this.dests.includes(sq) && this.sel !== sq) {
        if (this.selPre) { this.premove = { from: this.sel, to: sq }; this.sel = null; this.dests = []; this.selPre = false; sfx.premove(); this.render(); }
        else this.tryMove(this.sel, sq, false);
        return;
      }
      const p = this.g.get(sq);
      if (p && p.color === side) {
        if (this.premove) this.premove = null;
        const wasSel = this.sel === sq;
        this.select(sq, !me);
        const rec = this.pcs.get(sq);
        if (rec) {
          this.drag = { from: sq, el: rec.el, x: e.clientX, y: e.clientY, moved: false, wasSel, pre: !me };
          try { this.el.setPointerCapture(e.pointerId); } catch (err) {}
        }
      } else {
        if (this.premove) this.premove = null;
        this.sel = null; this.dests = []; this.selPre = false; this.render();
      }
    }
    moved(e) {
      if (this.rdrag) {
        const sq = this.sqAt(e.clientX, e.clientY);
        if (sq && sq !== this.rdrag.to) { this.rdrag.to = sq; this.drawArrows(); }
        return;
      }
      const d = this.drag;
      if (!d) return;
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) { d.moved = true; d.el.classList.add('dragging'); this.el.classList.add('is-dragging'); }
      if (!d.moved) return;
      const b = this.el.getBoundingClientRect(), s = b.width / 8;
      d.el.style.transform = 'translate(' + (e.clientX - b.left - s / 2) + 'px,' + (e.clientY - b.top - s / 2) + 'px)';
      const over = this.sqAt(e.clientX, e.clientY);
      if (over !== d.over) {
        if (d.over && this.sqEls[d.over]) this.sqEls[d.over].classList.remove('over');
        d.over = over;
        if (over && this.sqEls[over] && (this.dests.includes(over) || over === d.from)) this.sqEls[over].classList.add('over');
      }
    }
    up(e) {
      if (this.rdrag) {
        if (e.button !== 2) return;
        const d = this.rdrag; this.rdrag = null;
        const to = this.sqAt(e.clientX, e.clientY) || d.to;
        if (to === d.from) { if (this.annoSq[to] === d.color) delete this.annoSq[to]; else this.annoSq[to] = d.color; }
        else { const k = d.from + '-' + to; if (this.annoAr[k] === d.color) delete this.annoAr[k]; else this.annoAr[k] = d.color; }
        this.render();
        return;
      }
      const d = this.drag;
      if (!d) return;
      this.drag = null;
      this.el.classList.remove('is-dragging');
      if (d.over && this.sqEls[d.over]) this.sqEls[d.over].classList.remove('over');
      d.el.classList.remove('dragging');
      const to = this.sqAt(e.clientX, e.clientY);
      if (!d.moved) {
        if (d.wasSel) this.deselect();
        return;
      }
      if (to && to !== d.from && this.dests.includes(to)) {
        if (d.pre) {
          this.place(d.el, d.from, false);
          this.premove = { from: d.from, to }; this.sel = null; this.dests = []; this.selPre = false;
          sfx.premove(); this.render();
          return;
        }
        // drop: the piece lands on the square at once, the capture disappears, then the game decides
        const victim = this.pcs.get(to);
        if (victim) { victim.el.remove(); this.pcs.delete(to); }
        const rec = this.pcs.get(d.from);
        this.pcs.delete(d.from);
        if (rec) { this.pcs.set(to, rec); this.place(rec.el, to, false); }
        this.tryMove(d.from, to, true);
      } else {
        // back to its square; stays selected so a tap can finish the move
        this.place(d.el, d.from, true);
        this.render();
      }
    }
    cancelDrag() {
      const d = this.drag;
      if (!d) return;
      this.drag = null;
      this.el.classList.remove('is-dragging');
      d.el.classList.remove('dragging');
      if (d.over && this.sqEls[d.over]) this.sqEls[d.over].classList.remove('over');
      this.place(d.el, d.from, true);
    }
  }
  PU.Board = Board;

  // ---------- piece sets (the artwork itself is in the stylesheet) ----------
  window.PU_PIECE_SETS = {
    neo: { name: 'Neo-style', by: 'Pawn Up', lic: 'original artwork' },
    staunty: { name: 'Staunty', by: 'sadsnake1', lic: 'CC BY-NC-SA 4.0' },
    gioco: { name: 'Gioco', by: 'sadsnake1', lic: 'CC BY-NC-SA 4.0' },
    maestro: { name: 'Maestro', by: 'sadsnake1', lic: 'CC BY-NC-SA 4.0' },
    california: { name: 'California', by: 'Jerry S.', lic: 'CC BY-NC-SA 4.0' },
    cardinal: { name: 'Cardinal', by: 'sadsnake1', lic: 'CC BY-NC-SA 4.0' },
    chessnut: { name: 'Chessnut', by: 'Alexis Luengas', lic: 'Apache 2.0' },
    cburnett: { name: 'Classic', by: 'Colin M.L. Burnett', lic: 'GPLv2+' }
  };
})();
