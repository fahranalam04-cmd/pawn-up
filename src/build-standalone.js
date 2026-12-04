// The offline copy: the built page with chess.js inlined and a full document around it, so it opens
// straight from disk in any browser. usage: node src/build-standalone.js [in=pawn-up.html] [out="Pawn Up Chess.html"]
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const src = process.argv[2] || path.join(root, 'pawn-up.html');
const out = process.argv[3] || path.join(root, 'Pawn Up Chess.html');
let page = fs.readFileSync(src, 'utf8');
const tag = '<script src="https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js"></script>';
if (!page.includes(tag)) throw new Error('chess.js tag not found');
const chess = fs.readFileSync(path.join(__dirname, 'vendor', 'chess.min.js'), 'utf8');
page = page.replace(tag, () => '<script>\n' + chess + '\n</script>');
// head: everything before the first <style>; body: the rest
const i = page.indexOf('<style>');
const html = '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' +
  page.slice(0, i) + page.slice(i, page.indexOf('</style>') + 8) + '\n</head>\n<body>\n' + page.slice(page.indexOf('</style>') + 8) + '\n</body>\n</html>\n';
fs.writeFileSync(out, html);
console.log('ok', (html.length / 1024 / 1024).toFixed(2), 'MB ->', out);
