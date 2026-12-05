// Page-side helpers for the keyboard-input checks in puzzle-smoke, play-smoke and learn-smoke.
// require() gives the source of a <script> body that defines window.KB; the smokes put it into the page they run in headless Chrome.
// Everything goes through real DOM events on the page's own elements (keydown on the board, typing in the "Type a move" field).
module.exports = `
window.KB = (function () {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const key = (el, k, o) => el.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o || {})));
  const colour = (boardEl) => boardEl.querySelector('.cb-sqs').children;
  const col = (boardEl) => boardEl.closest('.board-col');
  const kit = {
    sleep, key,
    field: (boardEl) => col(boardEl).querySelector('.cb-type-in'),
    error: (boardEl) => col(boardEl).querySelector('.cb-type-err').textContent,
    live: (boardEl) => boardEl.querySelector('.cb-live').textContent,
    // type text into the field and press Enter, like a player would
    type(boardEl, text) {
      const f = kit.field(boardEl);
      f.value = text;
      f.dispatchEvent(new Event('input', { bubbles: true }));
      key(f, 'Enter');
      return f;
    },
    // where the keyboard cursor is, as a square name, or null when it is hidden
    cursor(boardEl) {
      const kc = boardEl.querySelector('.cb-kc');
      if (!kc || kc.hidden) return null;
      return colour(boardEl)[Math.round(parseFloat(kc.style.top) / 12.5) * 8 + Math.round(parseFloat(kc.style.left) / 12.5)].dataset.sq;
    },
    pos(boardEl, sq) { const i = [...colour(boardEl)].findIndex((d) => d.dataset.sq === sq); return [i & 7, i >> 3]; },
    dests: (boardEl) => [...boardEl.querySelectorAll('.sq.dest')].map((d) => d.dataset.sq).sort(),
    // arrow keys until the cursor is on sq (the first arrow only shows the cursor)
    goto(boardEl, sq) {
      boardEl.focus();
      if (!kit.cursor(boardEl)) key(boardEl, 'ArrowUp');
      for (let i = 0; i < 24; i++) {
        const c = kit.cursor(boardEl);
        if (c === sq) return true;
        const [x, y] = kit.pos(boardEl, c), [tx, ty] = kit.pos(boardEl, sq);
        key(boardEl, x < tx ? 'ArrowRight' : x > tx ? 'ArrowLeft' : y < ty ? 'ArrowDown' : 'ArrowUp');
      }
      return kit.cursor(boardEl) === sq;
    },
    // pick the piece on from, drop it on to
    drag(boardEl, from, to) {
      if (!kit.goto(boardEl, from)) return 'no cursor at ' + from;
      key(boardEl, 'Enter');
      const dots = kit.dests(boardEl);
      if (!kit.goto(boardEl, to)) return 'no cursor at ' + to;
      key(boardEl, ' ');
      return { dots };
    }
  };
  return kit;
})();
`;
