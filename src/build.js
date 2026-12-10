// Build the single-file page from src/: node src/build.js [out.html]   (default: pawn-up.html)
// Then the offline copy: node src/build-standalone.js
// Order matters: core.js (board, sounds, piece sets) and coach.js come before the modules that use them; maia.js before play.js.
const fs = require('fs'), path = require('path');
const R = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8');
// tiers.js (difficulty ladder and offsets) sits between the pure puzzle logic and the Puzzles tab; tiers.json is inlined
// into it (the Go API reads the same file)
const tiers = R('tiers.js').replace('/*TIERS*/null', () => JSON.stringify(JSON.parse(R('tiers.json'))));
// path.js (the puzzle path's logic) and path.map.js (its map) come before the tail, which drives them
const puzzle = (R('puzzle.head.js') + tiers + R('path.js') + R('path.map.js') + R('puzzle.tail.js')).replace('/*PUZZLES*/', () => R('puzzles.json').trim());
const sounds = JSON.stringify(Object.fromEntries(['move', 'move2', 'capture', 'medium', 'soft'].map((k) => [k, fs.readFileSync(path.join(__dirname, 'sounds', k + '.mp3')).toString('base64')])));
const play = R('play.js').replace('/*BOOK*/', () => R('book.json').trim());
const s = [
  R('head.html'), '<style>', R('style.css'), R('pieces-neo.css'), R('puzzles.css'), R('path.css'), R('progress.css'), R('learn.css'), R('bot.css'), R('mobile.css'), '</style>', '',
  R('body.html').replace('<!--LEARN-->', () => R('learn.html')), '',
  '<script src="https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js"></script>',
  '<script>', R('backup.js'), '</script>',
  '<script>', R('core.js').replace('/*SOUNDS*/{}', () => sounds), '</script>',
  '<script>', R('coach.js'), '</script>',
  '<script>', R('progress.js'), '</script>',
  '<script>', puzzle, '</script>',
  R('engine.html'),
  '<script type="text/plain" id="maiaW">' + R('maia-weights.json').trim() + '</script>',   // packed Maia networks (src/tools/make-maia.js), decoded in a worker on demand
  '<script>', R('maia.js'), '</script>',
  '<script>', play, '</script>',
  '<script>', R('learn.js'), '</script>', '',
].join('\n');
const out = process.argv[2] || path.join(__dirname, '..', 'pawn-up.html');
fs.writeFileSync(out, s);
const scripts = [...s.matchAll(/<script>\n([\s\S]*?)<\/script>/g)].map((m) => m[1]);
scripts.forEach((js) => new Function(js));
console.log('ok', scripts.length, 'scripts,', (s.length / 1024 / 1024).toFixed(2), 'MB ->', out);
