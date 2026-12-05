// Pack Maia networks for the page: node src/tools/make-maia.js [1100 1500 1900]
//
// Reads data/maia/maia-<N>.pb.gz (official CSSLab/maia-chess weights, lc0 format; data/ is gitignored, see
// docs for the download URL), keeps only what the policy needs (the value head is dropped), folds batch-norm into the
// convolutions the way lc0 does, quantises every convolution to 11 bits with one scale per output channel, and writes
// src/maia-weights.json = { "<N>": base64 } which src/build.js inlines.  Also exports readNet() for maia-verify.js.
const fs = require('fs'), path = require('path'), zlib = require('zlib');

// ---- minimal protobuf reader (wire types 0, 1, 2, 5) ----
function parse(b, s = 0, e = b.length) {
  const out = []; let p = s;
  const rv = () => { let r = 0, sh = 0, x; do { x = b[p++]; r += (x & 127) * Math.pow(2, sh); sh += 7; } while (x & 128); return r; };
  while (p < e) {
    const k = rv(), f = Math.floor(k / 8), t = k & 7;
    if (t === 0) out.push({ f, v: rv() });
    else if (t === 2) { const l = rv(); out.push({ f, s: p, e: p + l }); p += l; }
    else if (t === 5) { out.push({ f, v: b.readFloatLE(p), u: b.readUInt32LE(p) }); p += 4; }
    else if (t === 1) { p += 8; }
    else throw new Error('protobuf wire type ' + t);
  }
  return out;
}

// lc0 net.proto: Net { 3 min_version, 4 format { 1 weights_encoding, 2 network_format { 1 input, 2 output, 3 network, 4 policy, 5 value } }, 10 weights }
// Weights { 1 input, 2 residual[], 3 policy (conv 80), 6 value, 11 policy1 (conv + bn) }
// ConvBlock { 1 weights, 2 biases, 3 bn_means, 4 bn_stddivs (variance), 5 bn_gammas, 6 bn_betas }, SEunit { 1 w1, 2 b1, 3 w2, 4 b2 }
function readNet(file) {
  const buf = zlib.gunzipSync(fs.readFileSync(file));
  const top = parse(buf);
  const sub = (x) => parse(buf, x.s, x.e);
  const fmt = sub(top.find((x) => x.f === 4)), nf = sub(fmt.find((x) => x.f === 2));
  const nfv = {}; nf.forEach((x) => { nfv[x.f] = x.v; });
  const encoding = (fmt.find((x) => x.f === 1) || {}).v;
  // INPUT_CLASSICAL_112_PLANE = 1, NETWORK_SE (2) or NETWORK_SE_WITH_HEADFORMAT (4), POLICY_CONVOLUTION = 2 (what Maia uses)
  if (encoding !== 1 || nfv[1] !== 1 || (nfv[3] !== 2 && nfv[3] !== 4) || nfv[4] !== 2) throw new Error('unexpected network format ' + JSON.stringify({ encoding, ...nfv }));
  const layer = (x) => {
    if (!x) return null;
    const L = {}; for (const y of sub(x)) { if (y.f === 1) L.min = y.v; else if (y.f === 2) L.max = y.v; else if (y.f === 3) L.s = y.s, L.e = y.e; else if (y.f === 4) L.enc = y.v; }
    if (L.enc !== undefined && L.enc !== 1) throw new Error('layer encoding ' + L.enc);
    const n = (L.e - L.s) / 2, a = new Float32Array(n), r = (L.max - L.min) / 65535;
    for (let i = 0; i < n; i++) a[i] = L.min + buf.readUInt16LE(L.s + 2 * i) * r;   // LINEAR16
    return a;
  };
  const get = (parts, f) => layer(parts.find((x) => x.f === f));
  const conv = (x) => { const p = sub(x); return { w: get(p, 1), b: get(p, 2), mean: get(p, 3), var: get(p, 4), gamma: get(p, 5), beta: get(p, 6) }; };
  const W = sub(top.find((x) => x.f === 10));
  const net = { format: { encoding, ...nfv }, input: conv(W.find((x) => x.f === 1)), res: [], pol1: conv(W.find((x) => x.f === 11)), pol2: conv(W.find((x) => x.f === 3)) };
  for (const r of W.filter((x) => x.f === 2)) {
    const p = sub(r), s = sub(p.find((x) => x.f === 3));
    net.res.push({ c1: conv(p.find((x) => x.f === 1)), c2: conv(p.find((x) => x.f === 2)), se: { w1: get(s, 1), b1: get(s, 2), w2: get(s, 3), b2: get(s, 4) } });
  }
  return net;
}

// fold batch-norm into the conv: w' = w * g / sqrt(var + eps), b' = beta + g * (b - mean) / sqrt(var + eps)   (eps = 1e-5, as lc0)
function fold(c, out) {
  const K = c.w.length / out, w = new Float32Array(c.w.length), b = new Float32Array(out);
  for (let o = 0; o < out; o++) {
    const g = c.var ? (c.gamma ? c.gamma[o] : 1) / Math.sqrt(c.var[o] + 1e-5) : 1;
    for (let k = 0; k < K; k++) w[o * K + k] = c.w[o * K + k] * g;
    b[o] = (c.beta ? c.beta[o] : 0) + g * ((c.b ? c.b[o] : 0) - (c.mean ? c.mean[o] : 0));
    if (!c.var) b[o] = c.b ? c.b[o] : 0;
  }
  return { w, b, out, inn: K / 9 };
}
function foldedModel(net) {
  const m = { input: fold(net.input, 64), res: [], pol1: fold(net.pol1, 64), pol2: fold(net.pol2, 80) };
  for (const r of net.res) m.res.push({ c1: fold(r.c1, 64), c2: fold(r.c2, 64), se: { w1: r.se.w1, b1: r.se.b1, w2: r.se.w2, b2: r.se.b2 } });
  return m;
}

// ---- pack: see makeMaiaCore().unpack for the layout ----
const BITS = +process.env.MAIA_BITS || 11;     // int8 left single-move probabilities up to 4 points off lc0; 11 bits stay under 0.7 (maia-verify.js)
function pack(m, bits) {
  bits = bits || BITS;
  const half = 1 << (bits - 1), qmax = half - 1;
  const parts = [Buffer.from([77, 65, 73, 65, 2, 64, 6, 8, 80, bits])];
  const f32 = (a) => Buffer.from(new Uint8Array(Float32Array.from(a).buffer));
  const conv = (L, skip) => {
    const K = L.w.length / L.out, scale = new Float32Array(L.out), q = new Int32Array(L.w.length);
    const skipped = (k) => skip && k >= skip[0] && k < skip[1];      // columns kept as f32 instead (the fifty-move plane)
    for (let o = 0; o < L.out; o++) {
      let mx = 0; for (let k = 0; k < K; k++) if (!skipped(k)) mx = Math.max(mx, Math.abs(L.w[o * K + k]));
      scale[o] = mx / qmax || 1;
      for (let k = 0; k < K; k++) q[o * K + k] = skipped(k) ? 0 : Math.max(-qmax, Math.min(qmax, Math.round(L.w[o * K + k] / scale[o])));
    }
    const bytes = Buffer.alloc(Math.ceil(q.length * bits / 8)); let acc = 0, have = 0, p = 0;
    for (const v of q) {
      acc |= (v + half) << have; have += bits;
      while (have >= 8) { bytes[p++] = acc & 255; acc >>>= 8; have -= 8; }
    }
    if (have) bytes[p++] = acc & 255;
    parts.push(f32(scale), f32(L.b), bytes);
    if (skip) { const r = []; for (let o = 0; o < L.out; o++) for (let k = skip[0]; k < skip[1]; k++) r.push(L.w[o * K + k]); parts.push(f32(r)); }
  };
  conv(m.input, [109 * 9, 110 * 9]);
  for (const r of m.res) { conv(r.c1); conv(r.c2); parts.push(f32(r.se.w1), f32(r.se.b1), f32(r.se.w2), f32(r.se.b2)); }
  conv(m.pol1); conv(m.pol2);
  return Buffer.concat(parts);
}

module.exports = { readNet, foldedModel, pack, parse };

if (require.main === module) {
  const root = path.join(__dirname, '..', '..');
  const ids = process.argv.slice(2).length ? process.argv.slice(2) : ['1100', '1500', '1900'];
  const out = {};
  let total = 0;
  for (const id of ids) {
    const file = path.join(root, 'data', 'maia', 'maia-' + id + '.pb.gz');
    if (!fs.existsSync(file)) { console.error('missing ' + file + '\nDownload it from https://github.com/CSSLab/maia-chess/tree/master/maia_weights into data/maia/'); process.exit(1); }
    const packed = pack(foldedModel(readNet(file)));
    out[id] = packed.toString('base64');
    total += out[id].length;
    console.log('maia-' + id + ':', packed.length, 'bytes packed,', out[id].length, 'bytes base64');
  }
  fs.writeFileSync(path.join(root, 'src', 'maia-weights.json'), JSON.stringify(out));
  console.log('wrote src/maia-weights.json,', (total / 1024 / 1024).toFixed(2), 'MB of base64');
}
