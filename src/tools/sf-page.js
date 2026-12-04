// Node Stockfish 19 lite that reproduces the page's analysis() (play.js "engine" + analysis() + scoreMove()):
// Hash 32, MultiPV 3, "go depth 14 movetime <cap>", same info-line parsing, same result shape
//   { e, pv, lines: [{ u, e, pv, d }] }  (White's point of view, best line first; d = depth reached),
// terminal positions without the engine. scoreMove = the played move searched alone ("searchmoves") from the
// position before it, as the page does when the move isn't in the top lines.
// Settings can be overridden (e.g. a small movetime to imitate a busy PC that cuts searches short).
// One process only (the PC is short on RAM). Results are cached on disk, keyed by position AND settings.
const path = require('path'), fs = require('fs'), { spawn } = require('child_process');
const { Chess } = require('../vendor/chess.min.js');

// the page's settings (play.js analysis()): keep in sync
const PAGE = { depth: 14, multipv: 3, movetime: 8000, hash: 32 };
// what v23 used (analysis() capped every search at 2.5 s)
const V23 = { depth: 14, multipv: 3, movetime: 2500, hash: 32 };

class PageEngine {
  constructor(Coach, cacheFile, settings) {
    this.Coach = Coach;
    this.S = Object.assign({}, PAGE, settings || {});
    this.tag = 'd' + this.S.depth + '|t' + this.S.movetime + '|';
    this.cacheFile = cacheFile || null;
    this.cache = {};
    if (this.cacheFile && fs.existsSync(this.cacheFile)) { try { this.cache = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8')); } catch (e) { this.cache = {}; } }
    this.p = null; this.buf = ''; this.wait = null; this.calls = 0; this.ms = 0; this.depths = [];
  }
  start() {
    if (this.p) return;
    this.p = spawn(process.execPath, [path.join(__dirname, '..', 'vendor', 'stockfish-19-lite-single.js')]);
    this.p.stdout.on('data', (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) { const l = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1); if (this.wait) this.wait(l); }
    });
    this.send('uci'); this.send('setoption name Hash value ' + this.S.hash);
  }
  send(s) { this.p.stdin.write(s + '\n'); }
  save() {
    if (!this.cacheFile) return;
    // merge with what is on disk, so separate runs don't drop each other's entries
    let disk = {};
    try { if (fs.existsSync(this.cacheFile)) disk = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8')); } catch (e) { disk = {}; }
    fs.writeFileSync(this.cacheFile, JSON.stringify(Object.assign(disk, this.cache)));
  }
  // raw search, parsed the way play.js onLine() does
  go(fen, multipv, extra) {
    this.start();
    const t0 = Date.now();
    return new Promise((res) => {
      const cur = [];
      this.wait = (line) => {
        if (line.startsWith('info') && line.includes(' pv ') && line.includes(' score ') && !/ (lowerbound|upperbound)/.test(line)) {
          const k = +((/ multipv (\d+)/.exec(line) || [0, 1])[1]);
          const d = +((/ depth (\d+)/.exec(line) || [0, 0])[1]);
          const sc = / score (cp|mate) (-?\d+)/.exec(line);
          if (!sc) return;
          const l = { depth: d, pv: line.split(' pv ')[1].trim().split(' ') };
          l[sc[1]] = +sc[2];
          cur[k - 1] = l;
        } else if (line.startsWith('bestmove')) {
          this.wait = null;
          this.calls++; this.ms += Date.now() - t0;
          const white = fen.split(' ')[1] === 'w';
          res(cur.filter(Boolean).map((l) => {
            const o = { depth: l.depth, pv: l.pv };
            if (l.mate !== undefined) o.mate = white ? l.mate : -l.mate; else o.cp = white ? l.cp : -l.cp;
            return o;
          }));
        }
      };
      this.send('setoption name MultiPV value ' + multipv);
      this.send('position fen ' + fen);
      this.send('go depth ' + this.S.depth + (this.S.movetime ? ' movetime ' + this.S.movetime : '') + (extra || ''));
    });
  }
  // = play.js analysis(fen)
  async analyse(fen) {
    const key = 'A|' + this.tag + fen;
    if (this.cache[key]) return this.cache[key];
    const t = this.Coach.terminalEval(new Chess(fen));
    let r;
    if (t) r = { e: t, pv: [], lines: [], terminal: true };
    else {
      const ls = await this.go(fen, this.S.multipv);
      const lines = ls.map((l) => ({ u: l.pv[0], e: l.mate !== undefined ? { mate: l.mate } : { cp: l.cp }, pv: l.pv.slice(0, 12), d: l.depth }));
      r = { e: lines[0].e, pv: lines[0].pv, lines };
      this.depths.push(Math.min(...lines.map((l) => l.d)));
    }
    this.cache[key] = r;
    return r;
  }
  // = play.js scoreMove(fen, u): the move searched alone from the position before it, same depth
  async scoreMove(fen, u) {
    const key = 'M|' + this.tag + fen + '|' + u;
    if (this.cache[key]) return this.cache[key];
    const ls = await this.go(fen, 1, ' searchmoves ' + u);
    const l = ls[0];
    const r = l ? { u: l.pv[0], e: l.mate !== undefined ? { mate: l.mate } : { cp: l.cp }, pv: l.pv.slice(0, 12), d: l.depth } : null;
    if (r) this.depths.push(r.d);
    this.cache[key] = r;
    return r;
  }
  quit() { if (this.p) this.send('quit'); this.save(); }
}
module.exports = { PageEngine, PAGE, V23 };
