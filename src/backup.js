// Progress backup and restore. Everything Pawn Up remembers lives in this browser's localStorage under 'pawnup.*'
// keys, and each artifact link has its own storage. A backup file (or code) lets a player keep their progress or
// move it to another device or link.
//
// Restore is two-phase: the chosen backup is parked in sessionStorage and the page reloads. This script runs
// first in the page, so the next load writes the backup into localStorage before any module reads its state.
// Writing directly would not work: the modules' own pagehide handlers would save over it during the reload.
//
// The write is all or nothing: the current pawnup.* values are kept in memory, and if any write fails (usually the
// browser's storage quota: custom sounds take megabytes) they are put back, and the panel says why. Progress keys are
// written before the big sound keys.
(function () {
  'use strict';
  const PREFIX = 'pawnup.';
  const PARK = 'pawnup-restore';
  const KEY_RE = /^pawnup\.[A-Za-z0-9_.-]{1,40}$/;
  const MAX = 8e6;

  // Phase 2 (top of the page): apply a parked restore. The parked copy is removed only once the backup is written, or
  // once it has failed and been rolled back (then the panel offers it again rather than retrying it on every later
  // load, where it could replace progress made since without asking). A parked copy that isn't a backup is dropped.
  let restored = null, failed = null;
  let session = null;
  try { session = window.sessionStorage; } catch (e) {}
  try {
    const parked = session && session.getItem(PARK);
    if (parked) {
      const b = parse(parked);
      if (!b.ok) session.removeItem(PARK);
      else {
        const w = writeAll(b.data);
        session.removeItem(PARK);
        if (w.ok) restored = b; else failed = { b, w };
      }
    }
  } catch (e) {}

  function ls() { try { return window.localStorage; } catch (e) { return null; } }
  function ourKeys(store) {
    const out = [];
    for (let i = 0; i < store.length; i++) { const k = store.key(i); if (k && k.indexOf(PREFIX) === 0) out.push(k); }
    return out;
  }
  // progress first (the puzzle save, XP and streak, lessons, games), then everything else, then the custom sounds
  // smallest first; a write that runs out of room then fails on a sound, after the progress was already in
  // (function declarations, not consts: phase 2 above runs before this point)
  function rank(k) { return k === 'pawnup.v2' || k === 'pawnup.prog' ? 0 : k.indexOf('pawnup.snd.') === 0 ? 2 : 1; }
  function isQuota(e) { return !!e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22 || e.code === 1014); }
  // Replace every pawnup.* key with the backup's, all or nothing. Returns { ok } or { ok: false, quota, lost }:
  // quota = out of storage space; lost = even the old values could not all be put back (should not happen: they fitted).
  function writeAll(data) {
    const store = ls();
    if (!store) return { ok: false, quota: false, lost: false, none: true };
    const before = {};
    let keys;
    try { keys = ourKeys(store); keys.forEach((k) => { before[k] = store.getItem(k); }); } catch (e) { return { ok: false, quota: false, lost: false, none: true }; }
    const order = Object.keys(data).sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? data[a].length - data[b].length : 0));
    try {
      keys.forEach((k) => store.removeItem(k));   // first, so the old sounds don't count against the space for the new ones
      order.forEach((k) => store.setItem(k, data[k]));
      return { ok: true };
    } catch (e) {
      // roll back: clear every pawnup.* key (new values under old names hold space too), then put the old ones back
      let lost = false;
      try { ourKeys(store).forEach((k) => store.removeItem(k)); } catch (e2) { lost = true; }
      Object.keys(before).sort((a, b) => rank(a) - rank(b)).forEach((k) => {
        try { store.setItem(k, before[k]); } catch (e3) { lost = true; }
      });
      return { ok: false, quota: isQuota(e), lost };
    }
  }
  function failText(w) {
    if (w.none) return 'This browser won’t let Pawn Up save anything (private window or blocked storage), so there is nowhere to restore to.';
    return 'Your backup couldn’t be restored: ' +
      (w.quota ? 'this browser is out of storage space for Pawn Up (custom sounds take the most room).' : 'this browser refused to save it.') +
      (w.lost ? ' Some of your current progress could not be put back.' : ' Your progress here was left as it was.');
  }

  // A backup is { app: 'pawn-up', v: 1, saved: ISO date, data: { 'pawnup.x': '<raw stored string>' } }.
  // The "code" form is the same JSON, base64-encoded, so it survives chat apps and notes.
  function parse(text) {
    text = String(text || '').trim();
    if (!text) return { ok: false, why: 'That backup is empty.' };
    if (text.length > MAX) return { ok: false, why: 'That file is too big to be a Pawn Up backup.' };
    let obj = null;
    try { obj = JSON.parse(text); } catch (e) {
      try { obj = JSON.parse(decodeURIComponent(escape(atob(text.replace(/\s+/g, ''))))); } catch (e2) {}
    }
    if (!obj || obj.app !== 'pawn-up' || !obj.data || typeof obj.data !== 'object') {
      return { ok: false, why: 'That isn’t a Pawn Up backup. Choose the .json file you saved, or paste the whole backup code.' };
    }
    const data = {};
    for (const k of Object.keys(obj.data)) {
      if (KEY_RE.test(k) && typeof obj.data[k] === 'string') data[k] = obj.data[k];
    }
    if (!Object.keys(data).length) return { ok: false, why: 'That backup has no progress in it.' };
    return { ok: true, data, saved: typeof obj.saved === 'string' ? obj.saved : '' };
  }

  function snapshot() {
    try { if (window.PU && PU.progress && PU.progress.flush) PU.progress.flush(); } catch (e) {}
    const store = ls();
    const data = {};
    if (store) ourKeys(store).sort().forEach((k) => { data[k] = store.getItem(k); });
    return { app: 'pawn-up', v: 1, saved: new Date().toISOString(), data };
  }
  const toCode = (obj) => btoa(unescape(encodeURIComponent(JSON.stringify(obj))));

  // A short summary so people can see what a backup holds before replacing their progress with it.
  function describe(b) {
    const bits = [];
    if (b.saved) {
      const d = new Date(b.saved);
      if (!isNaN(d)) bits.push('saved ' + d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }));
    }
    try { const p = JSON.parse(b.data['pawnup.prog'] || 'null'); if (p && p.xp > 0) bits.push(Number(p.xp).toLocaleString() + ' XP'); } catch (e) {}
    try { const v = JSON.parse(b.data['pawnup.v2'] || 'null'); if (v && v.rating) bits.push('puzzle rating ' + Math.round(v.rating)); } catch (e) {}
    try { const g = JSON.parse(b.data['pawnup.games'] || 'null'); if (Array.isArray(g) && g.length) bits.push(g.length + (g.length === 1 ? ' game' : ' games')); } catch (e) {}
    return bits.join(' · ');
  }

  // ---------- UI: a header button that opens a small panel (never a modal) ----------
  const $ = (id) => document.getElementById(id);
  const soundBtn = $('soundBtn');
  if (!soundBtn) return;

  const btn = document.createElement('button');
  btn.className = 'icon-btn';
  btn.id = 'backupBtn';
  btn.type = 'button';
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', 'backupPanel');
  btn.title = 'Back up or restore your progress';
  btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/></svg><span class="bk-lab">Backup</span>';

  const group = document.createElement('div');
  group.className = 'top-tools';
  soundBtn.parentNode.insertBefore(group, soundBtn);
  group.appendChild(btn);
  group.appendChild(soundBtn);

  const panel = document.createElement('section');
  panel.className = 'bk-panel';
  panel.id = 'backupPanel';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Back up or restore progress');
  panel.innerHTML =
    '<div class="bk-head"><b>Your progress</b><button type="button" class="bk-x" id="bkClose" aria-label="Close">×</button></div>' +
    '<p class="bk-note">Pawn Up saves your puzzles, lessons and games in this browser only. A backup lets you keep them or move them to another device.</p>' +
    '<div class="bk-row"><button type="button" class="btn primary" id="bkSave">Save backup file</button><button type="button" class="btn" id="bkCopy">Copy backup code</button></div>' +
    '<div class="bk-sep">Restore</div>' +
    '<div class="bk-row"><label class="btn" for="bkFile">Choose backup file</label><input type="file" id="bkFile" accept=".json,application/json,text/plain" class="bk-file"></div>' +
    '<label class="bk-paste-lab" for="bkPaste">or paste a backup code</label>' +
    '<div class="bk-row bk-paste"><textarea id="bkPaste" rows="2" spellcheck="false" autocomplete="off" placeholder="Paste the code here"></textarea><button type="button" class="btn" id="bkUse">Use code</button></div>' +
    '<div class="bk-confirm" id="bkConfirm" hidden><p id="bkConfirmText"></p><div class="bk-row"><button type="button" class="btn primary" id="bkDo">Replace my progress</button><button type="button" class="btn" id="bkCancel">Cancel</button></div></div>' +
    '<p class="bk-status" id="bkStatus" role="status" aria-live="polite"></p>';
  document.querySelector('.top').after(panel);

  const status = (t, bad) => { const s = $('bkStatus'); s.textContent = t || ''; s.classList.toggle('bad', !!bad); };
  function open(on) {
    panel.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
    if (!on) { $('bkConfirm').hidden = true; pending = null; status(''); }
  }
  btn.addEventListener('click', () => open(panel.hidden));
  $('bkClose').addEventListener('click', () => { open(false); btn.focus(); });
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); open(false); btn.focus(); } });

  // Saving: the artifact viewer offers files only through its downloads capability. Outside it (a local file
  // or dev server) a plain download link works. If neither can save, copying the code still can.
  let dl;
  const getDl = () => (dl !== undefined ? Promise.resolve(dl)
    : (window.claude && claude.use ? claude.use('downloads').catch(() => null) : Promise.resolve(null)).then((d) => (dl = d)));
  getDl();
  const inViewer = () => { try { return window.self !== window.top; } catch (e) { return true; } };
  const fileName = () => 'pawn-up-backup-' + new Date().toISOString().slice(0, 10) + '.json';

  $('bkSave').addEventListener('click', () => {
    const text = JSON.stringify(snapshot(), null, 1);
    const name = fileName();
    const fallback = () => {
      if (inViewer()) { status('Saving files isn’t available here. Use “Copy backup code” and keep the code somewhere safe.', true); return; }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      status('Backup saved as ' + name + '.');
    };
    const go = (d) => {
      if (!d) return fallback();
      d.save({ filename: name, data: text }).then(
        () => status('Backup saved as ' + name + '.'),
        (err) => {
          const c = err && err.code;
          if (c === 'declined') status('Not saved.');
          else if (c === 'rate_limited') status('A save is already waiting for your answer.');
          else if (c === 'host_unavailable') status('This app can’t save files. Use “Copy backup code”, or open Pawn Up in a browser.', true);
          else status('Saving files isn’t available here. Use “Copy backup code” instead.', true);
        });
    };
    if (dl !== undefined) go(dl); else getDl().then(go);
  });

  $('bkCopy').addEventListener('click', () => {
    const code = toCode(snapshot());
    const shown = () => { const t = $('bkPaste'); t.value = code; t.focus(); t.select(); };
    let p = null;
    try { p = navigator.clipboard && navigator.clipboard.writeText(code); } catch (e) {}
    if (p && p.then) {
      p.then(() => status('Backup code copied (' + Math.ceil(code.length / 1024) + ' KB). Paste it somewhere safe.'),
        () => { shown(); status('Copy didn’t work here, so the code is selected in the box below. Copy it from there.'); });
    } else { shown(); status('The code is selected in the box below. Copy it from there.'); }
  });

  let pending = null;
  function offer(text) {
    const b = parse(text);
    if (!b.ok) { $('bkConfirm').hidden = true; pending = null; status(b.why, true); return; }
    pending = b;
    const what = describe(b);
    $('bkConfirmText').textContent = 'Replace the progress in this browser with this backup' + (what ? ' (' + what + ')' : '') + '? Your current progress here will be overwritten.';
    $('bkConfirm').hidden = false;
    status('');
    $('bkDo').focus();
  }
  $('bkFile').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > MAX) { status('That file is too big to be a Pawn Up backup.', true); return; }
    const r = new FileReader();
    r.onload = () => offer(r.result);
    r.onerror = () => status('That file couldn’t be read. Try choosing it again.', true);
    r.readAsText(f);
  });
  $('bkUse').addEventListener('click', () => offer($('bkPaste').value));
  $('bkCancel').addEventListener('click', () => { $('bkConfirm').hidden = true; pending = null; status('Nothing changed.'); });
  $('bkDo').addEventListener('click', () => {
    if (!pending) return;
    const raw = JSON.stringify({ app: 'pawn-up', v: 1, saved: pending.saved, data: pending.data });
    try { session.setItem(PARK, raw); location.reload(); return; } catch (e) {}
    // No sessionStorage: write directly and reload at once. Saving is frozen first (progress and puzzles both check it),
    // so no debounced or pagehide save can land on the restored values before the page is gone.
    const prog = window.PU && PU.progress && PU.progress.freeze ? PU.progress : null;
    if (prog) prog.freeze(true);
    const w = writeAll(pending.data);
    if (w.ok) { location.reload(); return; }
    if (prog) prog.freeze(false);   // rolled back: this page's state is current again, so it must keep saving
    status(failText(w), true);
  });

  if (restored) {
    const show = () => { if (window.PU && PU.progress && PU.progress.toast && PU.progress.mode === 'full') PU.progress.toast('Progress restored'); else { open(true); status('Progress restored from your backup.'); } };
    setTimeout(show, 600);
  }
  // a parked restore that failed: say why, and offer the same backup again (nothing was changed)
  if (failed) {
    open(true);
    pending = failed.b;
    const what = describe(failed.b);
    $('bkConfirmText').textContent = 'Try this backup again' + (what ? ' (' + what + ')' : '') + '? Free some space first, for example by removing custom sounds.';
    $('bkConfirm').hidden = false;
    status(failText(failed.w), true);
  }

  window.PU = window.PU || {};
  window.PU.backup = { snapshot, parse, toCode, describe };
})();
