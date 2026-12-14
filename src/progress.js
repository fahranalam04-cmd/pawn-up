// Optional progression (docs/research/progression.md): XP, levels, daily goal, streak with earned freezes, theme mastery
// and rating history. Pure logic plus a debounced save to localStorage 'pawnup.prog'. In the page this is window.PU.progress;
// Node gets the factory and the pure helpers (src/tools/progress-test.js).
//
// Contract (docs/DESIGN.md):
//   record({ kind:'puzzle', id, rating, userRating, themes, solved, clean, hinted, rated, replay [, newRating] }) -> events
//   recordLesson({ id, stars, firstTime }) -> events
//   state() -> { level, xp, xpInLevel, xpForNext, today, goal, streak, best, themes, hist, mode }
//   mode ('full' | 'minimal' | 'zen'), onChange(fn) -> unsubscribe, toast(text)
// Extras: setGoal(n), freezes(), importLegacy({ xp, attempts, rating }), flush(), stale, freeze(on).
// Two tabs: when another tab saves puzzle progress or XP (a 'storage' event for pawnup.v2 or pawnup.prog, or a cleared
// store), this tab's copy is out of date, so it stops writing for good (`stale`; the Puzzles tab checks it too) and shows a
// banner with a Reload button. A tab writes only what changed since its last save, so a tab that was only looked at
// never overwrites anything when it is hidden or closed.
// `newRating` (optional) is your rating after a rated puzzle; it feeds the sparkline history.
(function (root, factory) {
  const lib = factory();
  if (typeof module === 'object' && module.exports) { module.exports = lib; return; }
  let storage = null;
  try { storage = root.localStorage; } catch (e) {}
  root.PU = root.PU || {};
  root.PU.progress = lib.create({ storage, doc: root.document, win: root });
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const KEY = 'pawnup.prog';
  const WATCHED = ['pawnup.v2', 'pawnup.prog'];   // keys whose change in another tab makes this tab's saved state stale
  const MODES = ['full', 'minimal', 'zen'];
  const GOALS = [3, 5, 10, 20];
  const DAY = 864e5;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const pad = (n) => (n < 10 ? '0' : '') + n;
  const dayKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const dayNum = (key) => { const [y, m, d] = key.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY); };

  // ---------- XP ----------
  // never negative; a hint or a wrong try only skips the +3 clean bonus; reviewing the solution still earns 2
  function xpFor(r) {
    if (!r.solved) return 2;
    const diff = clamp(Math.round(((r.rating || 0) - (r.userRating == null ? r.rating || 0 : r.userRating)) / 25), -4, 8);
    return Math.max(6, 10 + diff) + (r.clean ? 3 : 0);
  }
  const lessonXp = (l) => (l.firstTime ? 20 + 5 * clamp(l.stars | 0, 0, 3) : 0);
  // levels: going from level L to L+1 takes 100 + 25L XP (level 2 at 125 XP, level 5 at 650)
  const xpStep = (L) => 100 + 25 * L;
  const xpToReach = (L) => 100 * (L - 1) + 12.5 * L * (L - 1);
  function levelOf(xp) {
    let L = 1, left = Math.max(0, xp);
    while (left >= xpStep(L)) { left -= xpStep(L); L++; }
    return { level: L, xpInLevel: left, xpForNext: xpStep(L) };
  }

  // ---------- streak ----------
  // A day counts once the daily goal is reached. Missed days are covered by freezes (earned 1 per 7 streak days, at most 2,
  // used automatically); past that the streak quietly restarts at 1 and `best` is kept. Returns a new object.
  function applyStreak(s, today) {
    s = Object.assign({ n: 0, best: 0, freezes: 0, last: null }, s);
    const ev = { counted: false, freezeUsed: 0, freezeEarned: false, reset: false };
    // same day, or the clock went backwards: nothing changes
    if (s.last === today || (s.last != null && today < s.last)) return { s, ev };
    if (s.last == null) s.n = 1;
    else {
      const gap = today - s.last - 1;
      if (gap <= 0) s.n++;
      else if (gap <= s.freezes) { s.freezes -= gap; ev.freezeUsed = gap; s.n++; }
      else { s.n = 1; ev.reset = true; }
    }
    s.last = today;
    s.best = Math.max(s.best, s.n);
    if (s.n % 7 === 0 && s.freezes < 2) { s.freezes++; ev.freezeEarned = true; }
    ev.counted = true;
    return { s, ev };
  }
  // the streak as shown today: alive while the missed days since the last counted day can still be covered by freezes
  function liveStreak(s, today) {
    if (!s || s.last == null) return 0;
    return today - s.last - 1 <= s.freezes ? s.n : 0;
  }

  // ---------- theme mastery: Beta(2,2) prior, evidence decays 2% per attempt ----------
  function updateMastery(m, score, w, ts) {
    m = Object.assign({ a: 0, b: 0, n: 0, t: 0 }, m);
    m.a = m.a * 0.98 + w * score;
    m.b = m.b * 0.98 + w * (1 - score);
    m.n++;
    m.t = ts;
    return m;
  }
  const masteryOf = (m) => (m.a + 2) / (m.a + m.b + 4);
  function labelOf(m) {
    const eff = m.a + m.b, p = masteryOf(m);
    if (eff < 5) return 'New';
    if (p >= 0.8 && eff >= 12) return 'Strong';
    if (p <= 0.5 && eff >= 8) return 'Needs practice';
    return 'Learning';
  }
  const scoreOf = (r) => (r.solved && r.clean ? 1 : r.solved ? 0.5 : 0);

  const fresh = () => ({ v: 1, mode: 'full', xp: 0, goal: 5, day: { d: '', solved: 0, xp: 0 }, streak: { n: 0, best: 0, freezes: 0, last: null }, themes: {}, hist: [] });

  function create(opts) {
    opts = opts || {};
    const storage = opts.storage || null, doc = opts.doc || null, win = opts.win || null;
    const now = opts.now || (() => new Date());
    const debounce = opts.debounce == null ? 1200 : opts.debounce;
    let S = fresh(), existed = false;
    try {
      const raw = storage && storage.getItem(KEY);
      if (raw) { const o = JSON.parse(raw); if (o && typeof o === 'object') { S = Object.assign(fresh(), o); existed = true; } }
    } catch (e) {}
    // repair anything malformed field by field, so a bad save can never crash state() or record()
    const F = fresh(), num = (x, d) => (typeof x === 'number' && isFinite(x) ? x : d);
    const obj = (x) => x && typeof x === 'object' && !Array.isArray(x);
    if (!MODES.includes(S.mode)) S.mode = S.mode === 'off' ? 'zen' : 'full';
    if (!GOALS.includes(S.goal)) S.goal = 5;
    S.xp = Math.max(0, num(+S.xp, 0) || 0);
    if (!obj(S.day) || typeof S.day.d !== 'string') S.day = F.day;
    S.day.solved = Math.max(0, num(S.day.solved, 0)); S.day.xp = Math.max(0, num(S.day.xp, 0));
    if (!obj(S.streak)) S.streak = F.streak;
    S.streak = { n: Math.max(0, num(S.streak.n, 0)), best: Math.max(0, num(S.streak.best, 0)), freezes: clamp(num(S.streak.freezes, 0), 0, 2), last: typeof S.streak.last === 'number' ? S.streak.last : null };
    if (!obj(S.themes)) S.themes = {};
    for (const k in S.themes) {
      const m = S.themes[k];
      if (!obj(m) || !isFinite(m.a) || !isFinite(m.b) || m.a < 0 || m.b < 0) delete S.themes[k];
      else { m.n = num(m.n, 0); m.t = num(m.t, 0); }
    }
    if (!Array.isArray(S.hist)) S.hist = [];
    S.hist = S.hist.filter((h) => Array.isArray(h) && isFinite(h[0]) && isFinite(h[1]));

    // ---------- saving (debounced; flushed when the page is hidden or closed) ----------
    // dirty: changed since the last write. stale: another tab has saved since this one loaded (never cleared: reload).
    // frozen: a restore is about to reload the page (see backup.js), so nothing may land on the restored values.
    let timer = null, dirty = false, stale = false, frozen = false;
    function flush() {
      if (timer) { clearTimeout(timer); timer = null; }
      if (!dirty || stale || frozen || !storage) return;
      try { storage.setItem(KEY, JSON.stringify(S)); dirty = false; } catch (e) {}
    }
    function save(now2) {
      dirty = true;
      if (now2 || !debounce) return flush();
      if (!timer) { timer = setTimeout(flush, debounce); if (timer && timer.unref) timer.unref(); }
    }
    if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', () => { if (doc.visibilityState === 'hidden') flush(); });
    if (win && win.addEventListener) win.addEventListener('pagehide', flush);
    // Another tab wrote. Only the progress keys count: every page load writes its tab ('pawnup.view'), and settings such as
    // sound don't overwrite anyone's progress. sessionStorage events (the parked restore) are not ours.
    function onStorage(e) {
      if (!e || stale) return;
      try { if (e.storageArea && win.sessionStorage && e.storageArea === win.sessionStorage) return; } catch (err) {}
      if (e.key != null && WATCHED.indexOf(e.key) < 0) return;
      stale = true;
      if (timer) { clearTimeout(timer); timer = null; }
      showStale();
    }
    if (win && win.addEventListener) win.addEventListener('storage', onStorage);

    const subs = new Set();
    const notify = () => subs.forEach((fn) => { try { fn(api.state()); } catch (e) {} });

    function rollDay() {
      const d = dayKey(now());
      if (S.day.d !== d) S.day = { d, solved: 0, xp: 0 };
      return d;
    }
    function addXp(n, ev) {
      if (!(n > 0)) return;
      const before = levelOf(S.xp).level;
      S.xp += n; S.day.xp += n;
      ev.push({ type: 'xp', amount: n, total: S.xp });
      const after = levelOf(S.xp).level;
      if (after > before) ev.push({ type: 'level', level: after });
    }
    function countDay(ev) {
      S.day.solved++;
      checkGoal(ev);
    }
    // the day counts once, the first time the ring closes (also when the goal is lowered below today's count)
    function checkGoal(ev) {
      if (!S.day.hit && S.day.solved >= S.goal) {
        S.day.hit = true;
        ev.push({ type: 'goal', solved: S.day.solved, goal: S.goal });
        const { s, ev: e } = applyStreak(S.streak, dayNum(S.day.d));
        S.streak = s;
        if (e.counted) ev.push({ type: 'streak', n: s.n, best: s.best, freezeUsed: e.freezeUsed, freezeEarned: e.freezeEarned });
      }
    }

    const api = {
      record(r) {
        r = r || {};
        const ev = [];
        rollDay();
        const ts = now().getTime();
        if (!r.replay) {
          addXp(xpFor(r), ev);
          if (r.solved) countDay(ev);
          // theme mastery: each theme of the puzzle gets weight 1/sqrt(number of themes)
          const themes = (r.themes || []).filter(Boolean);
          const w = themes.length ? 1 / Math.sqrt(themes.length) : 0;
          const sc = scoreOf(r);
          for (const t of themes) {
            const before = S.themes[t] ? labelOf(S.themes[t]) : 'New';
            S.themes[t] = updateMastery(S.themes[t], sc, w, ts);
            const after = labelOf(S.themes[t]);
            if (after === 'Strong' && before !== 'Strong') ev.push({ type: 'mastery', theme: t, label: after });
          }
        }
        if (r.rated && typeof r.newRating === 'number') {
          S.hist.push([ts, r.newRating]);
          if (S.hist.length > 300) S.hist = S.hist.slice(-300);
        }
        save();
        notify();
        return ev;
      },
      recordLesson(l) {
        l = l || {};
        const ev = [];
        rollDay();
        addXp(lessonXp(l), ev);
        if (l.firstTime || (l.stars | 0) > 0) countDay(ev);
        save();
        notify();
        return ev;
      },
      state() {
        const d = rollDay();
        const today = dayNum(d), t = now().getTime();
        const lv = levelOf(S.xp);
        const themes = {};
        for (const k in S.themes) {
          const m = S.themes[k];
          themes[k] = { mastery: masteryOf(m), effN: m.a + m.b, n: m.n, label: labelOf(m), t: m.t, rusty: m.t > 0 && t - m.t > 30 * DAY };
        }
        return {
          level: lv.level, xp: S.xp, xpInLevel: lv.xpInLevel, xpForNext: lv.xpForNext,
          today: { date: d, solved: S.day.solved, xp: S.day.xp, done: S.day.solved >= S.goal },
          goal: S.goal, streak: liveStreak(S.streak, today), best: S.streak.best, freezes: S.streak.freezes,
          themes, hist: S.hist.slice(), mode: S.mode
        };
      },
      get mode() { return S.mode; },
      set mode(m) { if (!MODES.includes(m) || m === S.mode) return; S.mode = m; save(true); notify(); },
      setGoal(n) { if (!GOALS.includes(n)) return; S.goal = n; rollDay(); checkGoal([]); save(true); notify(); },
      goals: GOALS,
      onChange(fn) { subs.add(fn); return () => subs.delete(fn); },
      // one-time upgrade from saves made before progression existed; ignored once progression has its own save
      importLegacy(o) {
        if (existed || S.xp > 0 || !o) return false;
        S.xp = Math.max(0, Math.round(o.xp || 0));
        const ts = now().getTime();
        for (const a of o.attempts || []) {
          const th = (a.themes || []).filter(Boolean), w = th.length ? 1 / Math.sqrt(th.length) : 0;
          for (const t of th) S.themes[t] = updateMastery(S.themes[t], a.s, w, a.t || ts);
        }
        if (typeof o.rating === 'number' && !S.hist.length) S.hist.push([ts, o.rating]);
        existed = true;
        save(true); notify();
        return true;
      },
      flush,
      // true once another tab has saved: nothing here (progress or puzzles) is written again until the page is reloaded
      get stale() { return stale; },
      // stop (or allow again) every write without a banner, for a restore that writes the store itself and then reloads
      freeze(on) { frozen = on !== false; if (frozen && timer) { clearTimeout(timer); timer = null; } },
      get frozen() { return frozen; },
      toast(text) { if (S.mode === 'full' && text) showToast(String(text)); }
    };

    // ---------- the "updated in another tab" banner: fixed, never modal, made here so the page needs no markup ----------
    let staleBar = null;
    function showStale() {
      if (staleBar || !doc || !doc.body || !doc.createElement) return;
      try {
        staleBar = doc.createElement('div');
        staleBar.className = 'pu-stale';
        staleBar.setAttribute('role', 'alert');
        const msg = doc.createElement('span');
        msg.textContent = 'Pawn Up was updated in another tab. Reload to continue with your latest progress.';
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'btn primary';
        btn.textContent = 'Reload';
        btn.addEventListener('click', () => { try { win.location.reload(); } catch (e) {} });
        staleBar.appendChild(msg);
        staleBar.appendChild(btn);
        doc.body.appendChild(staleBar);
      } catch (e) {}
    }

    // ---------- toasts: fixed, never take clicks or focus, 1.5 s, merged when they come fast ----------
    let box = null, hideT = null, shownAt = 0, parts = [];
    function showToast(text) {
      if (!doc || !doc.body) return;
      if (!box) {
        box = doc.createElement('div');
        box.className = 'pu-toast';
        box.setAttribute('role', 'status');
        box.setAttribute('aria-live', 'polite');
        doc.body.appendChild(box);
      }
      const t = Date.now();
      const visible = box.classList.contains('show');
      parts = visible && t - shownAt < 2000 ? parts.concat(text).slice(-3) : [text];
      shownAt = t;
      box.textContent = parts.join('  ·  ');
      box.classList.add('show');
      clearTimeout(hideT);
      hideT = setTimeout(() => { box.classList.remove('show'); parts = []; }, 1500);
    }
    return api;
  }

  return { create, WATCHED, xpFor, lessonXp, levelOf, xpStep, xpToReach, applyStreak, liveStreak, updateMastery, masteryOf, labelOf, scoreOf, dayKey, dayNum, KEY, MODES, GOALS };
});
