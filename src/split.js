// One-off: recover editable sources from the built pawn-up.html (the old temp source folder was wiped).
const fs = require('fs');
const L = fs.readFileSync('pawn-up.html', 'utf8').split('\n');
const seg = (a, b) => L.slice(a - 1, b).join('\n');   // 1-based inclusive
const out = (f, s) => { fs.writeFileSync('src/' + f, s); console.log(f, s.length); };
out('head.html', seg(1, 5));
out('style.css', seg(7, 679));
out('body.html', seg(682, 969));
let pz = seg(973, 1654);
const m = pz.match(/^  const PUZZLES = (\[.*\])(\.map\(.*)$/m);
out('puzzles.json', m[1]);
out('puzzle.js', pz.replace(m[0], () => "  const PUZZLES = /*PUZZLES*/" + m[2]));
out('engine.html', seg(1656, 1673));
let play = seg(1675, 3639);
const b = play.match(/^  const BOOK = (\{.*\});$/m);
out('book.json', b[1]);
out('play.js', play.replace(b[0], '  const BOOK = /*BOOK*/;'));
