// Puzzle difficulty, no DOM: the named tier ladder (src/tiers.json, on the Lichess puzzle rating scale, not FIDE or
// chess.com) and the relative offsets Easier / Normal / Harder / Hardest (Lichess PuzzleDifficulty.scala minus "Easiest").
// See docs/research/tiers.md. build.js inlines tiers.json at the TIERS marker; Node require()s this file (tiers-test.js).
// In the page it sets PU.tiers and uses PU.pz (puzzle.head.js), which is loaded just before it.
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const api = factory(node ? require('./puzzle.head.js') : root.PU.pz,
    /*TIERS*/null || (node ? require('./tiers.json') : []));
  if (node) module.exports = api;
  else { root.PU = root.PU || {}; root.PU.tiers = api; }
})(typeof self !== 'undefined' ? self : this, function (pz, TIERS) {
  'use strict';
  const OFFSETS = [
    { id: 'easier', name: 'Easier', off: -300 },
    { id: 'normal', name: 'Normal', off: 0 },
    { id: 'harder', name: 'Harder', off: 300 },
    { id: 'hardest', name: 'Hardest', off: 600 }
  ];
  const CLAMP = [400, 2850];
  // the harder tiers get their difficulty from quiet, defensive and long lines; the beginner variety targets in pick()
  // (veryLong 5%, quiet 1.5%, zugzwang 0) would sink exactly those, so from here up only the phase mix is balanced
  const HIGH = 1500;
  const HIGH_MIX = { phase: true, cat: false, len: false };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const byId = (id) => TIERS.find((t) => t.id === id) || null;
  // the first and last tiers are open-ended (the pool has puzzles rated 399, and the top tier is "2700+")
  const indexOf = (t) => TIERS.findIndex((x) => x.id === (t && t.id));
  const bandOf = (t) => { const i = indexOf(t); return [i === 0 ? -1e9 : t.min, i === TIERS.length - 1 ? 1e9 : t.max]; };
  const tierOf = (r) => TIERS.find((t) => { const [lo, hi] = bandOf(t); return r >= lo && r <= hi; }) || TIERS[0];
  const offsetById = (id) => OFFSETS.find((o) => o.id === id) || OFFSETS[1];
  const offsetTarget = (R, off) => clamp(R + off, CLAMP[0], CLAMP[1]);
  // short range text, e.g. "up to 899", "1200–1499" or "2700+"
  const rangeText = (t) => { const i = indexOf(t); return i === TIERS.length - 1 ? t.min + '+' : i === 0 ? 'up to ' + t.max : t.min + '–' + t.max; };

  /**
   * Rated, around your rating plus an offset. Normal (0) is exactly the old rated pick below 1500.
   * opts: as pz.pick (pool, rating = your real rating, seen, avoid, recent, weak, missRun, rng) plus off.
   * Three misses in a row serve one puzzle about 300 below the chosen level (pz.windowsFor), not below your rating.
   */
  function pickOffset(o) {
    if (!o.off) return pz.pick(o.rating >= HIGH ? Object.assign({}, o, { mix: HIGH_MIX }) : o);
    const t = offsetTarget(o.rating, o.off);
    const opts = Object.assign({}, o, { rating: t, windows: pz.windowsFor(t, o.missRun || 0) });
    if (t >= HIGH) opts.mix = HIGH_MIX;
    return pz.pick(opts);
  }

  // puzzles of one tier (cached per pool)
  const cache = new Map();
  function poolOf(pool, t) {
    let c = cache.get(pool);
    if (!c) cache.set(pool, (c = {}));
    if (!c[t.id]) {
      const [lo, hi] = bandOf(t);
      const list = pool.filter((p) => p.rating >= lo && p.rating <= hi);
      const rs = list.map((p) => p.rating);
      c[t.id] = { list, lo: rs.length ? Math.min(...rs) : t.min, hi: rs.length ? Math.max(...rs) : t.max };
    }
    return c[t.id];
  }
  /**
   * A puzzle from one tier only, never outside it. opts: as pz.pick plus tier (a TIERS entry) and missRun (the ladder's
   * own count of misses in a row). After 3 misses it drifts to the bottom of the tier (the lowest ~100, then ~200 points).
   */
  function pickTier(o) {
    const t = o.tier || TIERS[0];
    const band = poolOf(o.pool, t);
    if (!band.list.length) return null;
    const lo = band.lo, hi = band.hi;
    const low = (o.missRun || 0) >= 3;
    const windows = low ? [[lo, lo + 100], [lo, lo + 200], [lo, hi]] : [[lo, hi]];
    const centre = low ? lo + 50 : Math.round((lo + hi) / 2);
    const opts = Object.assign({}, o, { pool: band.list, rating: centre, windows, missRun: 0 });
    if (centre >= HIGH) opts.mix = HIGH_MIX;
    return pz.pick(opts);
  }

  /**
   * What the Puzzles tab remembers (S.lkeys) about a puzzle served from the ladder, so Back or a reload brings it back
   * with the same context. 1 = unrated ladder practice (the only value older saves hold), 2 = a rated ladder puzzle,
   * 0 = not a ladder puzzle (not stored). An older build reading a 2 treats it as unrated practice, which is safe.
   */
  function ladderKey(ctx) { return ctx && ctx.ladder ? (ctx.unr ? 1 : 2) : 0; }
  /** The load() context for a stored key: its tier id and whether it is unrated (any value but 2, so old saves stay unrated). */
  function ladderCtx(key, rating) { return key ? { ladder: tierOf(rating).id, unr: key !== 2 } : { ladder: null, unr: false }; }
  /** The "three misses in a row" count after a finished rated puzzle: a ladder puzzle moves the ladder's own count (S.diff.miss), anything else S.missRun. */
  function trackMiss(S, ladder, clean, failed) {
    if (ladder) S.diff.miss = clean ? 0 : failed ? S.diff.miss + 1 : S.diff.miss;
    else S.missRun = clean ? 0 : failed ? S.missRun + 1 : S.missRun;
  }

  return { TIERS, OFFSETS, CLAMP, HIGH, HIGH_MIX, byId, bandOf, tierOf, offsetById, offsetTarget, rangeText, pickOffset, poolOf, pickTier, ladderKey, ladderCtx, trackMiss };
});
