// The puzzle path's map: one inline SVG landscape (built once), a winding trail of stepping stones that climbs from the
// Starter meadow to the Super-GM summit, with an HTML list of real buttons laid over the stones for touch, keyboard and
// screen readers. Status changes only swap classes; the pawn is a single SVG group moved by a CSS transform, and walks
// once (Web Animations) after a finished stop unless the user prefers reduced motion. Colours are CSS variables
// (src/path.css), so the same drawing serves the dark and light themes. Original art: no third-party assets.
// In the page this sets PU.pathMap; it needs PU.path (src/path.js) and PU.tiers for the zone ranges.
(function (root) {
  'use strict';
  const PU = root.PU = root.PU || {};
  const W = 360, DY = 80, GAP = 118, BOTTOM = 64, SUMMIT = 230;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f1 = (n) => Math.round(n * 10) / 10;
  // a small seeded generator so the scenery is the same on every visit
  const rng = (seed) => { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  // scenery per zone (by tier order): meadow, orchard, forest, rolling hills, river valley, foothills, mountains, summit
  const SCENE = ['meadow', 'orchard', 'forest', 'hills', 'valley', 'foothills', 'mountains', 'summit'];
  const DECOR = {
    meadow: [['flower', 4], ['bush', 3], ['tuft', 3]],
    orchard: [['fruit', 5], ['flower', 2], ['tuft', 2]],
    forest: [['pine', 4], ['tree', 3], ['bush', 1]],
    hills: [['mound', 3], ['bush', 3], ['tree', 1], ['tuft', 2]],
    valley: [['reed', 3], ['rock', 3], ['tree', 2]],
    foothills: [['rock', 4], ['pine', 3], ['mound', 2]],
    mountains: [['rock', 4], ['pine', 2], ['crag', 3]],
    summit: [['snowpine', 4], ['rock', 2], ['drift', 3]]
  };

  // ---------- shapes: a base, a shadow plane and a light edge each, reused with <use> ----------
  const DEFS = '<defs>' +
    '<symbol id="pm-tree" viewBox="-20 -46 40 50" overflow="visible"><ellipse class="pm-sh" cx="3" cy="1" rx="15" ry="4.5"/><path class="pm-trunk" d="M-2.5 0v-14h5v14z"/>' +
      '<circle class="pm-leaf" cx="0" cy="-24" r="15"/><path class="pm-leaf-d" d="M15 -24a15 15 0 0 1-26 10.2a17 17 0 0 0 20-17.6z"/><path class="pm-leaf-l" d="M-10 -31a12 12 0 0 1 9-6"/></symbol>' +
    '<symbol id="pm-fruit" viewBox="-20 -46 40 50" overflow="visible"><use href="#pm-tree" x="-20" y="-46" width="40" height="50"/><circle class="pm-fr" cx="-6" cy="-25" r="2.4"/><circle class="pm-fr" cx="5" cy="-30" r="2.4"/><circle class="pm-fr" cx="6" cy="-18" r="2.4"/><circle class="pm-fr" cx="-3" cy="-16" r="2"/></symbol>' +
    '<symbol id="pm-pine" viewBox="-18 -52 36 56" overflow="visible"><ellipse class="pm-sh" cx="3" cy="1" rx="13" ry="4"/><path class="pm-trunk" d="M-2 0v-8h4v8z"/>' +
      '<path class="pm-pine" d="M0 -50l15 26h-7l10 17h-36l10-17h-7z"/><path class="pm-pine-d" d="M0 -50l15 26h-7l10 17h-18z"/><path class="pm-leaf-l" d="M-3 -44l-7 13M-6 -22l-7 11"/></symbol>' +
    '<symbol id="pm-snowpine" viewBox="-18 -52 36 56" overflow="visible"><use href="#pm-pine" x="-18" y="-52" width="36" height="56"/><path class="pm-snow" d="M0 -50l6 10.4c-3 1.6-6-1-6 1-1-2-4 0-6-1z"/><path class="pm-snow" d="M-9 -24h18l-2 3c-3-1-4 1-7 0-2 1-5 0-7 0z"/></symbol>' +
    '<symbol id="pm-bush" viewBox="-18 -20 36 24" overflow="visible"><ellipse class="pm-sh" cx="2" cy="1" rx="15" ry="4"/><path class="pm-leaf" d="M-15 0a8 8 0 0 1 4-12a9 9 0 0 1 15-3a8 8 0 0 1 11 15z"/>' +
      '<path class="pm-leaf-d" d="M15 0a8 8 0 0 0-6-11.6c1 6-4 10-12 11.6z"/><path class="pm-leaf-l" d="M-10 -10a7 7 0 0 1 6-4"/></symbol>' +
    '<symbol id="pm-flower" viewBox="-10 -16 20 18" overflow="visible"><path class="pm-stem" d="M0 0v-9M-5 0q2-6 5-5M5 0q-2-5-5-4"/><circle class="pm-fl" cx="0" cy="-11" r="3.2"/><circle class="pm-fl2" cx="-5" cy="-6" r="2.4"/><circle class="pm-fl" cx="5" cy="-7" r="2.4"/><circle class="pm-fl-c" cx="0" cy="-11" r="1.1"/></symbol>' +
    '<symbol id="pm-tuft" viewBox="-10 -12 20 14" overflow="visible"><path class="pm-grass" d="M-7 0q1-7 3-10q0 6 2 10q1-9 4-12q0 8 1 12q2-6 5-8q-2 5-2 8z"/></symbol>' +
    '<symbol id="pm-reed" viewBox="-10 -26 20 28" overflow="visible"><path class="pm-stem" d="M-4 0q-1-12 -2-20M0 0v-24M4 0q1-10 3-17"/><path class="pm-trunk" d="M-6.6 -22h2v7h-2zM-1 -26h2v8h-2z"/></symbol>' +
    '<symbol id="pm-rock" viewBox="-18 -18 36 22" overflow="visible"><ellipse class="pm-sh" cx="2" cy="1" rx="16" ry="4"/><path class="pm-rock" d="M-15 0l3-11l9-5l10 3l8 13z"/><path class="pm-rock-d" d="M-3 -16l10 3l8 13h-13z"/><path class="pm-rock-l" d="M-12 -11l9-5"/></symbol>' +
    '<symbol id="pm-crag" viewBox="-26 -40 52 44" overflow="visible"><ellipse class="pm-sh" cx="2" cy="1" rx="24" ry="5"/><path class="pm-mt" d="M-24 0l14-26l7 6l9-18l18 38z"/><path class="pm-mt-d" d="M6 -38l18 38h-15l-4-20z"/><path class="pm-snow" d="M6 -38l5 10.5l-4-2l-3 3l-3-3z"/><path class="pm-rock-l" d="M-21 -4l11-22"/></symbol>' +
    '<symbol id="pm-mound" viewBox="-34 -22 68 24" overflow="visible"><path class="pm-hill" d="M-33 0c6-14 18-21 33-21s27 7 33 21z"/><path class="pm-hill-d" d="M33 0c-6-14-18-21-33-21c12 4 17 12 18 21z"/><path class="pm-hill-l" d="M-26 -6c6-8 14-12 22-13"/></symbol>' +
    '<symbol id="pm-drift" viewBox="-26 -10 52 12" overflow="visible"><path class="pm-snow" d="M-25 0c4-6 12-9 21-8c8-3 17-1 22 3c4 1 6 3 7 5z"/><path class="pm-drift-d" d="M25 0c-3-4-9-7-15-6c4 2 6 4 6 6z"/></symbol>' +
    // a stepping stone: shadow, side (the shadow plane), top, light edge
    '<symbol id="pm-stone" viewBox="-34 -20 68 42" overflow="visible"><ellipse class="pm-sh" cx="4" cy="12" rx="32" ry="11"/><path class="st-side" d="M-28 0v8a28 15 0 0 0 56 0v-8z"/>' +
      '<ellipse class="st-top" cx="0" cy="0" rx="28" ry="15"/><path class="st-edge" d="M-23.5 -5.5a28 15 0 0 1 31-9"/></symbol>' +
    // the pawn (an original figure): shadow, base, body, collar, head; a shade on the right, a light edge on the left
    '<symbol id="pm-pawn" viewBox="-18 -50 36 54" overflow="visible"><ellipse class="pm-sh" cx="2" cy="1" rx="15" ry="5"/>' +
      '<path class="pw-b" d="M-14 0c0-5 3-7.5 6.5-7.5h15c3.5 0 6.5 2.5 6.5 7.5z"/><path class="pw-b" d="M-7.5 -7.5c.8-7 2.6-12 4.2-15.5h6.6c1.6 3.5 3.4 8.5 4.2 15.5z"/>' +
      '<ellipse class="pw-b" cx="0" cy="-23.5" rx="8.6" ry="3"/><circle class="pw-b" cx="0" cy="-33" r="8"/>' +
      '<path class="pw-d" d="M14 0c0-5-3-7.5-6.5-7.5h-2c2.5 1.4 3.8 4 3.8 7.5zM7.5 -7.5c-.8-7-2.6-12-4.2-15.5h-2c1.2 4 2 9.2 2.2 15.5zM8 -33a8 8 0 0 1-9.6 7.8a9 9 0 0 0 6.2-14.6a8 8 0 0 1 3.4 6.8z"/>' +
      '<path class="pw-l" d="M-5 -37.5a5.6 5.6 0 0 1 4-2.6M-11 -2.4c.4-1.6 1.4-2.6 2.8-3"/></symbol>' +
    '<symbol id="pm-check" viewBox="-9 -8 18 16" overflow="visible"><path class="st-check" d="M-6.5 .5l4.2 4.2l8.8-9.4"/></symbol>' +
    '<symbol id="pm-lock" viewBox="-6 -8 12 14" overflow="visible"><path class="st-lock" d="M-3.4 -2.6v-2.2a3.4 3.4 0 0 1 6.8 0v2.2"/><rect class="st-lockb" x="-5" y="-2.8" width="10" height="7.6" rx="1.6"/></symbol>' +
    '</defs>';

  // ---------- layout: stop positions bottom-up, a zone band and a banner per zone ----------
  function layout(P) {
    const zones = P.ZONES, n = P.TOTAL;
    let yb = BOTTOM;
    const Z = [], stops = [];
    let i = 0;
    zones.forEach((z, zi) => {
      const zone = { zi, from: yb, banner: yb + 46, stops: [] };
      yb += GAP;
      for (let s = 0; s < z.stops; s++, i++) {
        const x = W / 2 + 92 * Math.sin(i * 0.8 + 0.5);
        stops.push({ z: zi, s, i, x, yb });
        zone.stops.push(stops.length - 1);
        if (s < z.stops - 1) yb += DY;
      }
      yb += 54;
      zone.to = yb;
      Z.push(zone);
    });
    const H = Math.round(yb + SUMMIT);
    const y = (b) => H - b;
    stops.forEach((p) => { p.y = y(p.yb); });
    Z.forEach((z) => { z.top = y(z.to); z.bottom = y(z.from); z.by = y(z.banner); });
    return { H, Z, stops, n, y };
  }

  // a smooth trail through the stops (Catmull-Rom as cubic Béziers), plus a lead-in from the bottom and on to the summit
  function trailPath(pts) {
    let d = 'M' + f1(pts[0].x) + ' ' + f1(pts[0].y);
    for (let k = 0; k < pts.length - 1; k++) {
      const p0 = pts[k - 1] || pts[k], p1 = pts[k], p2 = pts[k + 1], p3 = pts[k + 2] || p2;
      d += 'C' + f1(p1.x + (p2.x - p0.x) / 6) + ' ' + f1(p1.y + (p2.y - p0.y) / 6) + ' ' + f1(p2.x - (p3.x - p1.x) / 6) + ' ' + f1(p2.y - (p3.y - p1.y) / 6) + ' ' + f1(p2.x) + ' ' + f1(p2.y);
    }
    return d;
  }
  // a wavy ridge line across the map at height y (the top edge of a zone)
  function ridge(y, seed, amp) {
    const r = rng(seed);
    let d = 'M0 ' + f1(y);
    const k = 5;
    for (let j = 1; j <= k; j++) {
      const x = W * j / k, cx = x - W / k / 2;
      d += 'Q' + f1(cx) + ' ' + f1(y - amp * (0.5 + r())) + ' ' + f1(x) + ' ' + f1(y + (r() - 0.5) * amp * 0.6);
    }
    return d;
  }

  function svgOf(P, L, names) {
    const out = [];
    out.push('<svg class="pm-svg" viewBox="0 0 ' + W + ' ' + L.H + '" preserveAspectRatio="xMidYMin meet" aria-hidden="true" focusable="false">' + DEFS);
    // sky above the summit, then the zone grounds from the top down (each overlaps the one above with a ridge edge)
    out.push('<rect class="pm-sky" x="0" y="0" width="' + W + '" height="' + f1(L.Z[L.Z.length - 1].top + 40) + '"/>');
    // a few stars (only the dark theme gives them a colour)
    const sr = rng(2024);
    let stars = '';
    for (let k = 0; k < 16; k++) stars += '<circle cx="' + f1(8 + sr() * (W - 16)) + '" cy="' + f1(8 + sr() * (L.Z[L.Z.length - 1].top - 60)) + '" r="' + f1(0.7 + sr() * 1.1) + '"/>';
    out.push('<g class="pm-stars">' + stars + '</g>');
    // far peaks behind the summit
    const st = L.Z[L.Z.length - 1].top;
    out.push('<path class="pm-far" d="M-10 ' + f1(st + 30) + 'L60 ' + f1(st - 70) + 'L112 ' + f1(st - 16) + 'L180 ' + f1(st - 150) + 'L252 ' + f1(st - 24) + 'L300 ' + f1(st - 84) + 'L370 ' + f1(st + 30) + 'z"/>');
    out.push('<path class="pm-far-d" d="M180 ' + f1(st - 150) + 'L252 ' + f1(st - 24) + 'L300 ' + f1(st - 84) + 'L370 ' + f1(st + 30) + 'L196 ' + f1(st + 30) + 'z"/>');
    out.push('<path class="pm-snow" d="M180 ' + f1(st - 150) + 'L199 ' + f1(st - 110) + 'L189 ' + f1(st - 114) + 'L180 ' + f1(st - 104) + 'L171 ' + f1(st - 114) + 'L161 ' + f1(st - 110) + 'z"/>');
    for (let zi = L.Z.length - 1; zi >= 0; zi--) {
      const z = L.Z[zi];
      out.push('<g class="pm-zone pm-' + SCENE[zi] + '">');
      const rg = ridge(z.top, 31 + zi * 7, zi === L.Z.length - 1 ? 16 : 22);
      out.push('<path class="pm-ground" d="' + rg + 'L' + W + ' ' + f1(z.bottom + 2) + 'L0 ' + f1(z.bottom + 2) + 'z"/>');
      out.push('<path class="pm-ground-l" d="' + rg + '"/>');
      out.push(feature(SCENE[zi], z, L));
      out.push('</g>');
    }
    // the trail: an edge, the path itself, and a light centre line
    // the trail ends at the flag, on the summit's ground
    const fy = st + 46;
    const pts = [{ x: L.stops[0].x, y: L.H + 10 }].concat(L.stops, [{ x: W / 2, y: fy }]);
    const d = trailPath(pts);
    out.push('<path class="pm-trail-e" d="' + d + '"/><path class="pm-trail" d="' + d + '"/><path class="pm-trail-c" d="' + d + '"/>');
    // decorations, back to front
    out.push(decor(L));
    // the summit flag
    out.push('<g class="pm-flag" transform="translate(' + W / 2 + ' ' + f1(fy) + ')"><ellipse class="pm-sh" cx="3" cy="2" rx="14" ry="4"/><path class="pm-pole" d="M0 2V-64"/>' +
      '<path class="pm-pennant" d="M1 -63h30l-8 10l8 10h-30z"/><path class="pm-pennant-d" d="M23 -53l8 10h-30v-4h22z"/><circle class="pm-knob" cx="0" cy="-65" r="2.6"/></g>');
    // fog over locked zones (toggled by class)
    L.Z.forEach((z) => out.push('<rect class="pm-fog" data-fog="' + z.zi + '" x="0" y="' + f1(z.top + 6) + '" width="' + W + '" height="' + f1(z.bottom - z.top - 6) + '"/>'));
    // the stones
    L.stops.forEach((p, k) => {
      out.push('<g class="pm-stop" data-k="' + k + '" transform="translate(' + f1(p.x) + ' ' + f1(p.y) + ')"><use href="#pm-stone" x="-34" y="-20" width="68" height="42"/>' +
        '<text class="st-num" x="0" y="5.5">' + (k + 1) + '</text><use class="st-ok" href="#pm-check" x="-9" y="-8" width="18" height="16"/>' +
        '<use class="st-lk" href="#pm-lock" x="13" y="-17" width="12" height="14"/><path class="st-ring" d="M-34 0a34 19 0 1 0 68 0a34 19 0 1 0-68 0"/></g>');
    });
    // zone banners: a cloth ribbon with folded tails
    L.Z.forEach((z) => {
      const by = z.by, nm = names[z.zi];
      out.push('<g class="pm-banner" data-banner="' + z.zi + '" transform="translate(' + W / 2 + ' ' + f1(by) + ')">' +
        '<path class="bn-tail" d="M-104 -6h26v26h-26l9-13z"/><path class="bn-tail" d="M104 -6h-26v26h26l-9-13z"/><path class="bn-fold" d="M-84 14l6 6v-6zM84 14l-6 6v-6z"/>' +
        '<rect class="bn-main" x="-84" y="-14" width="168" height="28" rx="3"/><path class="bn-light" d="M-80 -10.5h160"/>' +
        '<text class="bn-t" x="0" y="1">' + esc(nm.name.toUpperCase()) + '</text><text class="bn-r" x="0" y="11.5">' + esc(nm.range) + '</text>' +
        '<use class="bn-lk" href="#pm-lock" x="-78" y="-7" width="12" height="14"/></g>');
    });
    out.push('<g class="pm-pawn" id="pmPawn"><use href="#pm-pawn" x="-18" y="-50" width="36" height="54" transform="translate(0 -2) scale(1.15)"/></g>');
    out.push('</svg>');
    return out.join('');
  }

  // a zone's big feature: the river across the valley, hills behind the hills, mountains behind the mountains
  function feature(scene, z, L) {
    const h = z.bottom - z.top, r = rng(z.zi * 101 + 7);
    if (scene === 'valley') {
      const y0 = z.top + h * 0.58, y1 = z.top + h * 0.36;
      const d = 'M-20 ' + f1(y0) + 'C80 ' + f1(y0 - 60) + ' 120 ' + f1(y1 + 90) + ' 200 ' + f1(y1 + 20) + 'S320 ' + f1(y1 - 40) + ' 380 ' + f1(y1 - 10);
      return '<path class="pm-bank" d="' + d + '"/><path class="pm-water" d="' + d + '"/><path class="pm-ripple" d="' + d + '"/>';
    }
    if (scene === 'hills' || scene === 'foothills') {
      let s = '';
      for (let k = 0; k < 4; k++) {
        const cy = z.top + h * (0.18 + 0.22 * k), cx = (k % 2 ? 300 : 60) + (r() - 0.5) * 40;
        s += '<use href="#pm-mound" x="-34" y="-22" width="68" height="24" transform="translate(' + f1(cx) + ' ' + f1(cy) + ') scale(' + f1(2 + r()) + ' ' + f1(1.6 + r() * 0.6) + ')"/>';
      }
      return s;
    }
    if (scene === 'mountains' || scene === 'summit') {
      let s = '';
      for (let k = 0; k < 3; k++) {
        const cy = z.top + h * (0.22 + 0.3 * k), cx = k % 2 ? 318 : 42;
        s += '<use href="#pm-crag" x="-26" y="-40" width="52" height="44" transform="translate(' + f1(cx) + ' ' + f1(cy) + ') scale(' + f1(1.8 + r() * 0.6) + ')"/>';
      }
      return s;
    }
    return '';
  }

  // small scenery beside the trail, on the side away from it, deterministic per stop
  function decor(L) {
    const items = [];
    L.stops.forEach((p, k) => {
      const scene = SCENE[p.z], r = rng(k * 977 + 13), list = DECOR[scene];
      const total = list.reduce((s2, x) => s2 + x[1], 0);
      const pickOne = () => { let t = r() * total; for (const [nm, w] of list) { t -= w; if (t <= 0) return nm; } return list[0][0]; };
      const count = 2 + (r() < 0.5 ? 1 : 0);
      for (let c = 0; c < count; c++) {
        // keep clear of the trail: the far side of this stop, at least 60 units away
        const left = p.x > W / 2 ? r() < 0.85 : r() < 0.15;
        const lo = left ? 14 : p.x + 62, hi = left ? p.x - 62 : W - 14;
        if (hi - lo < 8) continue;
        const x = lo + r() * (hi - lo), y = p.y - 34 + r() * 66;
        // and clear of the neighbouring stones and of the trail between them
        let near = false;
        for (let j = Math.max(0, k - 2); j <= Math.min(L.stops.length - 1, k + 2) && !near; j++) {
          const q = L.stops[j], q2 = L.stops[j + 1];
          if (Math.abs(q.x - x) < 60 && Math.abs(q.y - y) < 46) near = true;
          if (q2 && y <= Math.max(q.y, q2.y) + 20 && y >= Math.min(q.y, q2.y) - 20) {
            const tx = q.x + (q2.x - q.x) * ((y - q.y) / ((q2.y - q.y) || 1));
            if (Math.abs(tx - x) < 40) near = true;
          }
        }
        if (near) continue;
        items.push({ nm: pickOne(), x, y, sc: 0.85 + r() * 0.35, z: p.z });
      }
    });
    items.sort((a, b) => a.y - b.y);
    const box = { tree: [-20, -46, 40, 50], fruit: [-20, -46, 40, 50], pine: [-18, -52, 36, 56], snowpine: [-18, -52, 36, 56], bush: [-18, -20, 36, 24], flower: [-10, -16, 20, 18],
      tuft: [-10, -12, 20, 14], reed: [-10, -26, 20, 28], rock: [-18, -18, 36, 22], crag: [-26, -40, 52, 44], mound: [-34, -22, 68, 24], drift: [-26, -10, 52, 12] };
    return items.map((it) => {
      const b = box[it.nm];
      return '<use class="dz' + it.z + '" href="#pm-' + it.nm + '" x="' + b[0] + '" y="' + b[1] + '" width="' + b[2] + '" height="' + b[3] + '" transform="translate(' + f1(it.x) + ' ' + f1(it.y) + ') scale(' + f1(it.sc) + ')"/>';
    }).join('');
  }

  /**
   * mount(el, P, opts) builds the map into el (a scroll container) once and returns a controller.
   * opts: { names: [{ name, range }] per zone, onStop(z, s) }
   * controller: update(view) where view = { status(z,s), label(z,s), at:[z,s], locked(z) } ; walk(from, to) ; reveal(smooth)
   */
  function mount(el, P, opts) {
    const L = layout(P);
    const canvas = document.createElement('div');
    if (!canvas || typeof canvas.querySelector !== 'function' || !el || typeof el.appendChild !== 'function') return null;   // no real DOM (Node tests)
    canvas.className = 'pm-canvas';
    canvas.style.aspectRatio = W + ' / ' + L.H;
    let html = svgOf(P, L, opts.names);
    html += '<ol class="pm-list">' + L.stops.map((p, k) => '<li style="left:' + f1(100 * p.x / W) + '%;top:' + (100 * p.y / L.H).toFixed(3) + '%"><button type="button" class="pm-btn" data-k="' + k + '" data-z="' + p.z + '" data-s="' + p.s + '"></button></li>').join('') + '</ol>';
    canvas.innerHTML = html;
    el.textContent = '';
    el.appendChild(canvas);
    const svg = canvas.querySelector('svg');
    const groups = [...svg.querySelectorAll('.pm-stop')];
    const btns = [...canvas.querySelectorAll('.pm-btn')];
    const fogs = [...svg.querySelectorAll('.pm-fog')];
    const banners = [...svg.querySelectorAll('.pm-banner')];
    const pawn = svg.querySelector('#pmPawn');
    const idx = (z, s) => P.FIRST[z] + s;
    canvas.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('.pm-btn');
      if (b && opts.onStop) opts.onStop(+b.dataset.z, +b.dataset.s);
    });
    const place = (k) => 'translate(' + f1(L.stops[k].x) + 'px, ' + f1(L.stops[k].y - 6) + 'px)';
    let atK = 0, anim = null;
    const ctl = {
      layout: L,
      update(v) {
        atK = idx(v.at[0], v.at[1]);
        L.stops.forEach((p, k) => {
          const st = v.status(p.z, p.s);
          groups[k].setAttribute('class', 'pm-stop is-' + st);
          const b = btns[k];
          b.className = 'pm-btn is-' + st;
          b.setAttribute('aria-label', v.label(p.z, p.s, st));
          if (st === 'current') b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
          if (st === 'locked') b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
        });
        fogs.forEach((f, zi) => f.classList.toggle('on', v.locked(zi)));
        banners.forEach((g, zi) => g.classList.toggle('is-locked', v.locked(zi)));
        if (!anim) pawn.style.transform = place(atK);
      },
      // one hop from a finished stop to the next; instant under reduced motion
      walk(from, to, reduced) {
        const a = idx(from[0], from[1]), b = idx(to[0], to[1]);
        pawn.style.transform = place(b);
        if (reduced || a === b || !pawn.animate) return;
        const pa = L.stops[a], pb = L.stops[b];
        const mid = 'translate(' + f1((pa.x + pb.x) / 2) + 'px, ' + f1(Math.min(pa.y, pb.y) - 52) + 'px)';
        if (anim) anim.cancel();
        anim = pawn.animate([{ transform: place(a) }, { transform: mid, offset: 0.5 }, { transform: place(b) }], { duration: 760, easing: 'cubic-bezier(.45,0,.3,1)', delay: 260, fill: 'backwards' });
        anim.onfinish = anim.oncancel = () => { anim = null; };
      },
      // scroll so the pawn's stop sits a little below the middle (only works while the map is visible)
      reveal(smooth, k) {
        const p = L.stops[k === undefined ? atK : k];
        const h = canvas.getBoundingClientRect().height;
        if (!h) return;
        const top = p.y / L.H * h - el.clientHeight * 0.58;
        if (smooth && el.scrollTo) el.scrollTo({ top, behavior: 'smooth' }); else el.scrollTop = top;
      },
      focusCurrent() { const b = btns[atK]; if (b && b.focus) b.focus({ preventScroll: true }); }
    };
    return ctl;
  }

  PU.pathMap = { mount, layout, SCENE };
})(typeof self !== 'undefined' ? self : this);
