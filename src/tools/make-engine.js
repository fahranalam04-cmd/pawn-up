// Pack Stockfish 19 (lite, single-threaded WebAssembly build from the stockfish npm package, GPLv3) into the page:
// the loader as a text block and the .wasm as base64, so it runs in a blob Web Worker with no network access.
// usage: node src/tools/make-engine.js  -> writes src/engine.html
const fs = require('fs'), path = require('path');
const V = path.join(__dirname, '..', 'vendor');
let js = fs.readFileSync(path.join(V, 'stockfish-19-lite-single.js'), 'utf8');
const wasm = fs.readFileSync(path.join(V, 'stockfish-19-lite-single.wasm'));
// The loader normally fetches stockfish.wasm next to itself. Hand it the embedded bytes instead.
const hook = 'var n=s();return function(e,t){return fetch(e)';
if (!js.includes(hook)) throw new Error('loader changed: wasm hook not found');
js = js.replace(hook, 'if(self.SFWASM)return WebAssembly.instantiate(self.SFWASM,e).then(function(o){return r(o.instance,o.module),o.instance.exports});' + hook);
if (/<\/script/i.test(js)) throw new Error('loader contains a script close tag');
const out = '<script type="text/plain" id="sfJs">' + js + '</script>\n<script type="text/plain" id="sfWasm">' + wasm.toString('base64') + '</script>';
fs.writeFileSync(path.join(__dirname, '..', 'engine.html'), out);
console.log('engine.html', (out.length / 1e6).toFixed(2) + 'MB');
