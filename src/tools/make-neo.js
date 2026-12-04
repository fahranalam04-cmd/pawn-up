// Draw the "Neo-style" piece set: original artwork in the chunky, softly shaded look of modern chess sites
// (bold dark outline, gentle top-to-bottom gradient, a light rim on black pieces).
// usage: node src/tools/make-neo.js            -> writes src/pieces-neo.css (CSS custom properties)
//        node src/tools/make-neo.js --preview  -> also writes neo-preview.html next to the page
const fs = require('fs'), path = require('path');

// all shapes on a 100x100 canvas
const P = {
  // shared base: a wide plinth with a rim
  base: 'M20 85 C20 80.5 23 78.5 27 78.5 L73 78.5 C77 78.5 80 80.5 80 85 L80 88.5 C80 90.5 78.5 92 76.5 92 L23.5 92 C21.5 92 20 90.5 20 88.5 Z',
  pawn: [
    // body flaring down to the base
    'M39 50 C39 60 35 68 29 74 C27.5 75.5 27.5 78.5 30 78.5 L70 78.5 C72.5 78.5 72.5 75.5 71 74 C65 68 61 60 61 50 Z',
    // collar
    'M33 47.5 C33 44.5 36 43 40 43 L60 43 C64 43 67 44.5 67 47.5 C67 50.5 64 52 60 52 L40 52 C36 52 33 50.5 33 47.5 Z',
    // head
    'M50 15 C58.3 15 64.5 21.2 64.5 29.2 C64.5 37.2 58.3 43.5 50 43.5 C41.7 43.5 35.5 37.2 35.5 29.2 C35.5 21.2 41.7 15 50 15 Z'
  ],
  rook: [
    'M36 40 L64 40 L66 70 L34 70 Z',
    // lower ring
    'M27 72 C27 69.5 29 68.5 31.5 68.5 L68.5 68.5 C71 68.5 73 69.5 73 72 L73 75 C73 77.5 71 78.5 68.5 78.5 L31.5 78.5 C29 78.5 27 77.5 27 75 Z',
    // top ring
    'M29 37 C29 35 30.5 33.5 32.5 33.5 L67.5 33.5 C69.5 33.5 71 35 71 37 L71 40.5 C71 42 69.5 43 67.5 43 L32.5 43 C30.5 43 29 42 29 40.5 Z',
    // battlements
    'M28 17 C28 15.5 29 14.5 30.5 14.5 L37.5 14.5 C39 14.5 40 15.5 40 17 L40 21 L44.5 21 L44.5 17 C44.5 15.5 45.5 14.5 47 14.5 L53 14.5 C54.5 14.5 55.5 15.5 55.5 17 L55.5 21 L60 21 L60 17 C60 15.5 61 14.5 62.5 14.5 L69.5 14.5 C71 14.5 72 15.5 72 17 L72 33 C72 34.5 71 35.5 69.5 35.5 L30.5 35.5 C29 35.5 28 34.5 28 33 Z'
  ],
  bishop: [
    // stem
    'M40 60 L60 60 C60 66 63 71 68 75 C69.5 76.5 69 78.5 67 78.5 L33 78.5 C31 78.5 30.5 76.5 32 75 C37 71 40 66 40 60 Z',
    // collar
    'M33 61 C33 58 36 56.5 40 56.5 L60 56.5 C64 56.5 67 58 67 61 C67 64 64 65.5 60 65.5 L40 65.5 C36 65.5 33 64 33 61 Z',
    // mitre
    'M50 17 C60 24 68 34 68 44 C68 52 62 57.5 50 57.5 C38 57.5 32 52 32 44 C32 34 40 24 50 17 Z',
    // finial
    'M50 7 C53.6 7 56.2 9.6 56.2 13 C56.2 16.4 53.6 19 50 19 C46.4 19 43.8 16.4 43.8 13 C43.8 9.6 46.4 7 50 7 Z'
  ],
  bishopSlit: 'M53.5 29 L46 41',
  knight: [
    'M31 78.5 C29 69 31 63 37 57 C42 52 45 49 44 45.5 C40 47.5 36 48 33.5 51 C31 54 26.5 55.5 23 53 C19 50 19.5 46 22 42.5 C25.5 37.5 29 33 31.5 27.5 C33 24 35 21.5 38 19.5 L36.5 11 C36.3 9.6 37.6 8.9 38.6 9.8 L45 15.5 C47.5 14.7 50 14.5 52.5 14.8 C66 16 76 28 77.5 44 C78.7 57 76 68 73 78.5 Z'
  ],
  knightEye: 'M40.5 28.5 C42.3 27.6 44.4 28 45.4 29.4 C43.3 30.9 41.4 30.7 40.5 28.5 Z',
  knightMane: 'M53 18.5 C63 22 70 31 71.5 44 C72.5 54 71 64 68.5 74',
  knightNostril: 'M26.5 46.5 C27.6 46 28.6 46.6 28.7 47.6',
  queen: [
    // skirt
    'M33 60 L67 60 C66 66.5 68 71.5 72 75 C73.5 76.5 73 78.5 71 78.5 L29 78.5 C27 78.5 26.5 76.5 28 75 C32 71.5 34 66.5 33 60 Z',
    // collar
    'M31 59.5 C31 56.5 34 55 38 55 L62 55 C66 55 69 56.5 69 59.5 C69 62.5 66 64 62 64 L38 64 C34 64 31 62.5 31 59.5 Z',
    // crown: five points flaring up and out
    'M33 56 L23.5 27 L36.5 42 L40.5 22.5 L50 40.5 L59.5 22.5 L63.5 42 L76.5 27 L67 56 Z'
  ],
  queenBalls: [[23, 24.5, 4.2], [40.5, 19.5, 4.2], [50, 17.5, 4.4], [59.5, 19.5, 4.2], [77, 24.5, 4.2]],
  king: [
    'M34 60 L66 60 C65 66.5 67.5 71.5 71.5 75 C73 76.5 72.5 78.5 70.5 78.5 L29.5 78.5 C27.5 78.5 27 76.5 28.5 75 C32.5 71.5 35 66.5 34 60 Z',
    'M31 59.5 C31 56.5 34 55 38 55 L62 55 C66 55 69 56.5 69 59.5 C69 62.5 66 64 62 64 L38 64 C34 64 31 62.5 31 59.5 Z',
    // crown: two rounded lobes meeting at the middle
    'M33 56 C26 50 22 43 24 36.5 C26.5 29 35 27.5 41 32 C45 35 48 38.5 50 42 C52 38.5 55 35 59 32 C65 27.5 73.5 29 76 36.5 C78 43 74 50 67 56 Z',
    // cross
    'M46.5 9 L53.5 9 L53.5 15 L59.5 15 L59.5 21.5 L53.5 21.5 L53.5 35 L46.5 35 L46.5 21.5 L40.5 21.5 L40.5 15 L46.5 15 Z'
  ],
  kingBand: 'M36 50.5 C45 48 55 48 64 50.5'
};

const STYLE = {
  w: { top: '#ffffff', bot: '#d9d5cc', stroke: '#3b3a37', detail: '#8f8b84', rim: null, sw: 3.4 },
  b: { top: '#6b6763', bot: '#2c2a28', stroke: '#1b1a18', detail: '#9a9690', rim: 'rgba(255,255,255,.22)', sw: 3.4 }
};

function svg(color, type) {
  const s = STYLE[color];
  const id = color + type;
  const fill = 'url(#g' + id + ')';
  const shape = (d) => '<path d="' + d + '" fill="' + fill + '" stroke="' + s.stroke + '" stroke-width="' + s.sw + '" stroke-linejoin="round"/>';
  const line = (d, c, w) => '<path d="' + d + '" fill="none" stroke="' + c + '" stroke-width="' + (w || 2.4) + '" stroke-linecap="round" stroke-linejoin="round"/>';
  let body = shape(P.base);
  const parts = { p: P.pawn, r: P.rook, b: P.bishop, n: P.knight, q: P.queen, k: P.king }[type];
  // draw back to front: the order in each list already goes bottom-up, so reverse for overlap
  const order = type === 'p' ? [0, 1, 2] : type === 'r' ? [0, 2, 3, 1] : type === 'b' ? [0, 2, 1, 3] : type === 'q' ? [0, 2, 1] : type === 'k' ? [3, 0, 2, 1] : [0];
  order.forEach((i) => { body += shape(parts[i]); });
  if (type === 'q') P.queenBalls.forEach(([x, y, r]) => { body += '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + fill + '" stroke="' + s.stroke + '" stroke-width="' + s.sw + '"/>'; });
  if (type === 'b') body += line(P.bishopSlit, s.stroke, 3);
  if (type === 'n') {
    body += line(P.knightMane, color === 'w' ? s.detail : 'rgba(255,255,255,.28)', 2.6);
    body += '<path d="' + P.knightEye + '" fill="' + s.stroke + '"/>';
    body += line(P.knightNostril, s.stroke, 2);
  }
  if (type === 'k') body += line(P.kingBand, color === 'w' ? s.detail : 'rgba(255,255,255,.3)', 2.6);
  // soft shading: a darker band down the right side, clipped to the piece
  const defs = '<defs><linearGradient id="g' + id + '" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="' + s.top + '"/><stop offset="1" stop-color="' + s.bot + '"/></linearGradient></defs>';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' + defs + body + '</svg>';
}

const out = [];
const css = ['[data-pieces="neo"] {'];
for (const c of ['w', 'b']) for (const t of ['k', 'q', 'r', 'b', 'n', 'p']) {
  const s = svg(c, t);
  out.push([c + t, s]);
  css.push('  --p-' + c + t + ": url('data:image/svg+xml;base64," + Buffer.from(s).toString('base64') + "');");
}
css.push('}');
fs.writeFileSync(path.join(__dirname, '..', 'pieces-neo.css'), css.join('\n') + '\n');
if (process.argv.includes('--preview')) {
  const sq = (light) => light ? '#ebecd0' : '#739552';
  let html = '<!doctype html><meta charset="utf-8"><title>Neo preview</title><body style="margin:0;background:#171b19;padding:16px;font:14px sans-serif;color:#ccc">';
  for (const size of [210, 100, 56]) {
    html += '<div style="display:flex;flex-wrap:wrap;margin-bottom:12px">';
    out.forEach(([k, s], i) => { html += '<div style="width:' + size + 'px;height:' + size + 'px;background:' + sq((i + (i >= 6 ? 1 : 0)) % 2 === 0) + '"><img width="' + size + '" height="' + size + '" src="data:image/svg+xml;base64,' + Buffer.from(s).toString('base64') + '"></div>'; });
    html += '</div>';
  }
  fs.writeFileSync(path.join(__dirname, '..', '..', 'neo-preview.html'), html);
}
console.log('ok');
