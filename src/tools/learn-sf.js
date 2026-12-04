// One Stockfish 19 (WASM, vendored) process for the Learn tools. Scores are from the side to move.
// usage: const SF = require('./learn-sf.js'); const sf = new SF(); await sf.analyse(fen, { depth, multipv }); sf.quit();
const path = require('path'), { spawn } = require('child_process');

class SF {
  constructor() {
    this.p = spawn(process.execPath, [path.join(__dirname, '..', 'vendor', 'stockfish-19-lite-single.js')]);
    this.buf = ''; this.wait = null;
    this.p.stdout.on('data', (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) { const l = this.buf.slice(0, i).trim(); this.buf = this.buf.slice(i + 1); if (this.wait) this.wait(l); }
    });
    this.p.on('exit', () => { this.dead = true; if (this.wait) this.wait('bestmove (none)'); });
    this.send('uci'); this.send('setoption name Hash value 32');
  }
  send(s) { if (!this.dead) this.p.stdin.write(s + '\n'); }
  // { best, lines: [{ u, cp | mate, pv, depth }] }; never call on a finished game
  analyse(fen, o) {
    o = o || {};
    return new Promise((res) => {
      const lines = [];
      let timer = null;
      this.wait = (l) => {
        if (l.startsWith('info') && l.includes(' pv ') && !/ (upper|lower)bound/.test(l)) {
          const k = +((/ multipv (\d+)/.exec(l) || [0, 1])[1]);
          const sc = / score (cp|mate) (-?\d+)/.exec(l);
          if (!sc) return;
          const pv = l.split(' pv ')[1].trim().split(' ');
          const x = { u: pv[0], pv, depth: +((/ depth (\d+)/.exec(l) || [0, 0])[1]) };
          x[sc[1]] = +sc[2];
          lines[k - 1] = x;
        } else if (l.startsWith('bestmove')) {
          clearTimeout(timer);
          this.wait = null;
          res({ best: l.split(' ')[1], lines: lines.filter(Boolean) });
        }
      };
      this.send('setoption name MultiPV value ' + (o.multipv || 1));
      this.send('position fen ' + fen);
      this.send('go ' + (o.movetime ? 'movetime ' + o.movetime : 'depth ' + (o.depth || 12)));
      timer = setTimeout(() => this.send('stop'), o.timeout || 60000);
    });
  }
  // a single number from the side to move: centipawns, mates as +-(100000 - 100 * moves)
  static score(l) { return l.mate !== undefined ? (l.mate > 0 ? 100000 - 100 * l.mate : -100000 - 100 * l.mate) : l.cp; }
  quit() { this.send('quit'); setTimeout(() => { try { this.p.kill(); } catch (e) {} }, 500); }
}
module.exports = SF;
