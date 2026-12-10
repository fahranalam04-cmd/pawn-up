// The puzzle path, no DOM: a trail of stops through the eight tiers (src/tiers.json), each stop a set of 8 unrated puzzles.
// Zones are the tiers (Starter at the bottom, Super-GM at the summit); a zone's stops step up through its rating band by
// cutting the tier's pool into equal-count slices (sorted by rating, then id), so stop 1 sits at the tier's floor and the
// last stop at its ceiling, and no two stops share a puzzle. Clear a stop with 6 of 8 solved first try (a hint, a wrong
// move, the solution or a skip is a miss); a failed stop is retried with a fresh set. No puzzle repeats within the path.
// Node require()s this file (src/tools/path-test.js); in the page it sets PU.path and uses PU.pz and PU.tiers.
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./puzzle.head.js') : root.PU.pz, node ? require('./tiers.js') : root.PU.tiers);
  if (node) module.exports = api;
  else { root.PU = root.PU || {}; root.PU.path = api; }
})(typeof self !== 'undefined' ? self : this, function (pz, TR) {
  'use strict';
  const SET = 8, NEED = 6;
  const TIERS = (TR && TR.TIERS) || [];
  // 10 stops per zone; Super-GM has only ~400 puzzles, so 8 stops of ~50 (about 6 fresh sets per stop before it runs dry)
  const STOPS = TIERS.map((t, i) => (i === TIERS.length - 1 ? 8 : 10));
  const ZONES = TIERS.map((t, i) => ({ id: t.id, name: t.name, tier: t, stops: STOPS[i] }));
  // global stop numbers (1-based) start here for each zone
  const FIRST = [];
  ZONES.reduce((n, z, i) => { FIRST[i] = n; return n + z.stops; }, 0);
  const TOTAL = STOPS.reduce((s, n) => s + n, 0);
  const num = (z, s) => FIRST[z] + s + 1;
  const key = (z, s) => z + '.' + s;
  const valid = (z, s) => Number.isInteger(z) && Number.isInteger(s) && z >= 0 && z < ZONES.length && s >= 0 && s < ZONES[z].stops;
  // the stop after (z, s) in path order, or null at the summit
  const after = (z, s) => (s + 1 < ZONES[z].stops ? [z, s + 1] : z + 1 < ZONES.length ? [z + 1, 0] : null);

  // ---------- stop slices (cached per pool) ----------
  const cache = new Map();
  function slices(pool, z) {
    let c = cache.get(pool);
    if (!c) cache.set(pool, (c = []));
    if (!c[z]) {
      const list = TR.poolOf(pool, ZONES[z].tier).list.slice().sort((a, b) => a.rating - b.rating || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const N = ZONES[z].stops, n = list.length;
      c[z] = [];
      for (let s = 0; s < N; s++) {
        const part = list.slice(Math.floor(s * n / N), Math.floor((s + 1) * n / N));
        const lo = part.length ? part[0].rating : 0, hi = part.length ? part[part.length - 1].rating : 0;
        c[z].push({ z, s, list: part, lo, hi, mid: Math.round((lo + hi) / 2), ids: new Set(part.map((p) => p.id)) });
      }
    }
    return c[z];
  }
  const slice = (pool, z, s) => slices(pool, z)[s];

  // ---------- state ----------
  // { v, base, at:[z,s], open:[zone...], done:{ 'z.s': best first-try count }, used:[ids], cur, last, anim }
  //   base: the zone you started in (zones below it are open to replay, any stop); open: zones you can play in
  //   cur: the set in progress { z, s, ids:[8], res:[1|0 per finished puzzle], miss: index already counted as a miss or -1, xp, jump }
  //   last: the last finished stop { z, s, ok, n, xp, from:[z,s], to:[z,s], res }; anim: the map should walk the pawn from -> to once
  function startZone(rating) { const t = TR.tierOf(typeof rating === 'number' && isFinite(rating) ? rating : 400); return Math.max(0, TIERS.findIndex((x) => x.id === t.id)); }
  function fresh(rating) {
    const b = startZone(rating);
    return { v: 1, base: b, at: [b, 0], open: Array.from({ length: b + 1 }, (_, i) => i), done: {}, used: [], cur: null, last: null, anim: false };
  }
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  const pair = (a) => Array.isArray(a) && valid(a[0], a[1]);
  /** Repair a saved path field by field (a missing or broken one gets the default for this rating); known(id) drops ids the pool no longer has. */
  function norm(st, rating, known) {
    const F = fresh(rating);
    if (!isObj(st)) return F;
    const out = { v: 1 };
    out.base = Number.isInteger(st.base) && st.base >= 0 && st.base < ZONES.length ? st.base : F.base;
    out.open = Array.isArray(st.open) ? [...new Set(st.open.filter((z) => Number.isInteger(z) && z >= 0 && z < ZONES.length))].sort((a, b) => a - b) : [];
    for (let z = 0; z <= out.base; z++) if (!out.open.includes(z)) out.open.push(z);
    out.open.sort((a, b) => a - b);
    out.done = {};
    if (isObj(st.done)) for (const k in st.done) { const [z, s] = k.split('.').map(Number); if (valid(z, s)) out.done[k] = Math.max(0, Math.min(SET, +st.done[k] || 0)); }
    const kn = known || (() => true);
    out.used = Array.isArray(st.used) ? [...new Set(st.used.filter((id) => typeof id === 'string' && kn(id)))] : [];
    out.at = pair(st.at) ? [st.at[0], st.at[1]] : F.at;
    // a stop you may not play (hand-edited or stale save) puts the pawn back at the start of your base zone
    if (!isOpen(out, out.at[0], out.at[1]) && !canJump(out, out.at[0], out.at[1])) out.at = [out.base, 0];
    const c = st.cur;
    out.cur = null;
    if (isObj(c) && valid(c.z, c.s) && Array.isArray(c.ids) && c.ids.length === SET && c.ids.every((id) => typeof id === 'string' && kn(id)) && Array.isArray(c.res) && c.res.length < SET) {
      out.cur = { z: c.z, s: c.s, ids: c.ids.slice(), res: c.res.map((x) => (x === 1 || x === true ? 1 : 0)), miss: Number.isInteger(c.miss) ? c.miss : -1, xp: Math.max(0, +c.xp || 0), jump: !!c.jump };
      c.ids.forEach((id) => { if (!out.used.includes(id)) out.used.push(id); });
      // the set must belong to a stop you may play: open, or a jump into a still-locked zone
      if (!isOpen(out, c.z, c.s) && !(out.cur.jump && canJump(out, c.z, c.s))) out.cur = null;
    }
    out.last = isObj(st.last) && valid(st.last.z, st.last.s) ? { z: st.last.z, s: st.last.s, ok: !!st.last.ok, n: +st.last.n || 0, xp: +st.last.xp || 0, from: pair(st.last.from) ? st.last.from.slice() : [st.last.z, st.last.s], to: pair(st.last.to) ? st.last.to.slice() : [st.last.z, st.last.s], res: Array.isArray(st.last.res) ? st.last.res.slice(0, SET).map((x) => (x === 1 || x === true ? 1 : 0)) : [] } : null;
    out.anim = !!st.anim && !!out.last;
    return out;
  }

  // ---------- what you can play ----------
  const isDone = (st, z, s) => st.done[key(z, s)] !== undefined;
  /** Playable without a jump: the zone is open and (it's below your start zone, or it's the zone's first stop, or the stop before is cleared). */
  function isOpen(st, z, s) {
    if (!valid(z, s) || !st.open.includes(z)) return false;
    return z < st.base || s === 0 || isDone(st, z, s - 1) || isDone(st, z, s);
  }
  /** A locked zone's first stop: you may try it, and clearing it opens the zone. */
  const canJump = (st, z, s) => valid(z, s) && s === 0 && !st.open.includes(z);
  /** 'done' | 'current' | 'open' | 'jump' | 'locked' (the pawn's stop is 'current' whatever else it is). */
  function status(st, z, s) {
    if (st.at[0] === z && st.at[1] === s) return 'current';
    if (isDone(st, z, s)) return 'done';
    if (isOpen(st, z, s)) return 'open';
    return canJump(st, z, s) ? 'jump' : 'locked';
  }
  /** Move the pawn to a stop you may play (or try as a jump). Returns false if it is locked. */
  function select(st, z, s) {
    if (!isOpen(st, z, s) && !canJump(st, z, s)) return false;
    st.at = [z, s];
    return true;
  }

  /**
   * Choose a level: zone z and every zone below it open at once, no clearing test, and every stop in them is playable
   * (z becomes at least your base zone). The pawn goes to the zone's first stop you haven't cleared, or stays put if it is
   * already in that zone. Cleared stops, used puzzles and the set in progress are kept. Returns false for a bad zone.
   */
  function setLevel(st, z) {
    if (!Number.isInteger(z) || z < 0 || z >= ZONES.length) return false;
    for (let i = 0; i <= z; i++) if (!st.open.includes(i)) st.open.push(i);
    st.open.sort((a, b) => a - b);
    st.base = Math.max(st.base, z);
    if (st.at[0] === z) return true;
    let s = 0;
    while (s < ZONES[z].stops - 1 && isDone(st, z, s)) s++;
    st.at = [z, s];
    return true;
  }

  // ---------- drawing a set ----------
  /**
   * Eight puzzles for stop (z, s) from its slice, never one used anywhere in the path before. Uses the variety picker
   * (pz.pick: phase/motif mix and cooldowns; above 1500 only the phase mix, as the tier ladder does) and prefers puzzles
   * you haven't seen. A slice that runs dry tops up from the nearest unused puzzles of the same tier; only a tier with
   * fewer than 8 unused puzzles left reuses the stop's own puzzles, the ones used longest ago first.
   * o: { pool, seen(id), rng, weak } -> array of 8 puzzles (fewer only if the tier itself has fewer than 8)
   */
  function draw(st, z, s, o) {
    const sl = slice(o.pool, z, s);
    const used = new Set(st.used), picked = [], ids = new Set();
    const avoid = () => new Set([...used, ...ids]);
    const mix = sl.mid >= TR.HIGH ? TR.HIGH_MIX : undefined;
    const base = { rating: sl.mid, windows: [[-1e9, 1e9]], minPool: 1, seen: o.seen, rng: o.rng || Math.random, weak: o.weak || null, mix, stretch: false };
    const zone = TR.poolOf(o.pool, ZONES[z].tier).list;
    for (let k = 0; k < SET; k++) {
      let p = pz.pick(Object.assign({}, base, { pool: sl.list, avoid: avoid(), recent: picked }));
      if (!p) {
        // the slice is used up: the closest unused puzzles of this tier
        const av = avoid();
        const near = zone.filter((x) => !av.has(x.id)).sort((a, b) => Math.abs(a.rating - sl.mid) - Math.abs(b.rating - sl.mid)).slice(0, 24);
        if (near.length) p = pz.pick(Object.assign({}, base, { pool: near, avoid: av, recent: picked }));
      }
      if (!p) {
        // the whole tier is used up: reuse this stop's puzzles, oldest first
        const order = new Map(st.used.map((id, i) => [id, i]));
        const back = sl.list.filter((x) => !ids.has(x.id)).sort((a, b) => (order.has(a.id) ? order.get(a.id) : -1) - (order.has(b.id) ? order.get(b.id) : -1));
        p = back[0] || null;
      }
      if (!p) break;
      picked.push(p); ids.add(p.id);
    }
    return picked;
  }
  /** Start (or restart with a fresh set) the stop the pawn is on. Returns st.cur. */
  function start(st, o) {
    const [z, s] = st.at;
    const set = draw(st, z, s, o);
    st.cur = { z, s, ids: set.map((p) => p.id), res: [], miss: -1, xp: 0, jump: canJump(st, z, s) };
    st.cur.ids.forEach((id) => { const i = st.used.indexOf(id); if (i >= 0) st.used.splice(i, 1); st.used.push(id); });
    return st.cur;
  }
  /** The set in progress for the pawn's stop, if there is one (a set for another stop is not resumed). */
  const current = (st) => (st.cur && st.cur.z === st.at[0] && st.cur.s === st.at[1] && st.cur.res.length < st.cur.ids.length ? st.cur : null);
  /** Index (0-7) of the puzzle to play next in the current set. */
  const index = (st) => (st.cur ? st.cur.res.length : 0);
  /** Remember that the puzzle at the current index already counts as a miss (a wrong move or a hint), so a reload can't undo it. */
  function markMiss(st) { if (st.cur) st.cur.miss = st.cur.res.length; }
  const cleared = (res) => res.reduce((n, x) => n + (x ? 1 : 0), 0) >= NEED;

  /**
   * One puzzle of the current set is over. clean = solved first try with no hint (the caller passes false for a skip).
   * Returns null while the set goes on, or the stop's result { z, s, ok, n, xp, from, to } after the 8th puzzle:
   * a clear stores the best count, opens a jumped-to zone, and walks the pawn on (the next stop, or the next zone's first,
   * which opens); a miss leaves the pawn where it is, to retry with a fresh set.
   */
  function result(st, clean, xp) {
    const c = st.cur;
    if (!c) return null;
    const ok1 = !!clean && c.miss !== c.res.length;
    c.res.push(ok1 ? 1 : 0);
    c.miss = -1;
    c.xp += Math.max(0, +xp || 0);
    if (c.res.length < c.ids.length) return null;
    const n = c.res.reduce((a, x) => a + x, 0), ok = n >= NEED;
    const from = [c.z, c.s];
    let to = from;
    if (ok) {
      const k = key(c.z, c.s);
      st.done[k] = Math.max(st.done[k] || 0, n);
      if (!st.open.includes(c.z)) { st.open.push(c.z); st.open.sort((a, b) => a - b); }
      // on to the next stop you haven't cleared. The walk only passes cleared stops, so reaching a new zone means the
      // previous zone's last stop is cleared, which opens it.
      let nx = after(c.z, c.s);
      while (nx) {
        if (!st.open.includes(nx[0])) { st.open.push(nx[0]); st.open.sort((a, b) => a - b); }
        if (!isDone(st, nx[0], nx[1])) break;
        const nn = after(nx[0], nx[1]);
        if (!nn) break;
        nx = nn;
      }
      if (nx && st.at[0] === c.z && st.at[1] === c.s) { st.at = [nx[0], nx[1]]; to = st.at.slice(); }
    }
    st.last = { z: c.z, s: c.s, ok, n, xp: c.xp, from, to, res: c.res.slice() };
    st.anim = to[0] !== from[0] || to[1] !== from[1];
    st.cur = null;
    return st.last;
  }

  /** Short label for a stop, e.g. "Stop 23 · Club". */
  const label = (z, s) => 'Stop ' + num(z, s) + ' · ' + ZONES[z].name;

  return { SET, NEED, ZONES, STOPS, TOTAL, FIRST, num, key, valid, after, slices, slice, startZone, fresh, norm, isDone, isOpen, canJump, status, select, setLevel, draw, start, current, index, markMiss, cleared, result, label };
});
