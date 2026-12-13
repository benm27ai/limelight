// App shell: top bar, tabs, view routing, autosave, keyboard, toasts and dialogs.

import { h, icon, clear } from './ui.js';
import { baseStyles } from './styles.js';
import { createStore } from './store.js';
import { createTransport } from './audio.js';
import { migrate, showDuration, uid } from '../core/model.js';
import { callsForState } from '../core/live.js';
import { VERSION, ENGINE_VERSION, versionNote } from './version.js';

const FONTS_ID = 'limelight-fonts';
const FONTS_HREF = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap';
const SESSION_KEY = 'limelight.session';
const AUTOSAVE_MS = 1200;

/** Views in rail order. Loaded on demand so one broken screen never stops the shell.
 * gap: a thin line before the item, splitting the rail into Set up, Create and Show. */
const VIEWS = [
  { id: 'shows', label: 'Shows', icon: 'shows', load: () => import('./views/shows.js') },
  { id: 'song', label: 'Music', icon: 'music', gap: true, load: () => import('./views/song.js') },
  { id: 'lights', label: 'Lights', icon: 'bulb', load: () => import('./views/lights.js') },
  { id: 'screen', label: 'TV', icon: 'tv', load: () => import('./views/screen.js') },
  { id: 'roughcut', label: 'Draft', icon: 'sparkles', gap: true, load: () => import('./views/roughcut.js') },
  { id: 'studio', label: 'Timeline', icon: 'timeline', load: () => import('./views/studio.js') },
  { id: 'finale', label: 'Reveal', icon: 'lock', load: () => import('./views/finale.js') },
  { id: 'rehearse', label: 'Rehearse', icon: 'repeat', gap: true, load: () => import('./views/rehearse.js') },
  { id: 'remote', label: 'Showtime', icon: 'phone', load: () => import('./views/remote.js') },
];
const VIEW_IDS = new Set(VIEWS.map((v) => v.id));

const shellStyles = `
.ll-app { height: 100%; container-type: inline-size; container-name: llapp; min-width: 0; overflow: hidden; background: var(--ll-frame); }
.ll-frame { height: 100%; display: flex; gap: 10px; padding: 10px; min-width: 0; }
.ll-rail { flex: none; width: 76px; display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 2px 0; overflow-y: auto; overflow-x: hidden; scrollbar-width: none; }
.ll-rail::-webkit-scrollbar { display: none; }
.ll-logo { flex: none; width: 72px; height: 58px; display: grid; place-items: center; }
.ll-logo-dot { width: 30px; height: 30px; border-radius: 50%; background: radial-gradient(circle at 36% 34%, #FBFFE6, #E6F39C 48%, #A9BE45); box-shadow: 0 0 22px rgba(230,243,156,.35); }
.ll-tab { flex: none; width: 72px; display: flex; flex-direction: column; align-items: center; gap: 5px; padding: 2px 0 6px; border: none; border-radius: 12px; background: transparent; color: var(--ll-text-3); font-size: 9.5px; font-weight: 600; letter-spacing: .07em; text-transform: uppercase; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.ll-tab-tile { width: 46px; height: 46px; display: grid; place-items: center; border-radius: 14px; color: #C7C7CC; transition: background .12s, color .12s; }
.ll-tab:hover .ll-tab-tile { background: var(--ll-bg); color: var(--ll-text); }
.ll-tab[aria-selected="true"] { color: var(--ll-text); }
.ll-tab[aria-selected="true"] .ll-tab-tile { background: var(--ll-accent); color: var(--ll-on-accent); }
.ll-tab:focus-visible { outline: none; }
.ll-tab:focus-visible .ll-tab-tile { outline: 2px solid var(--ll-accent); outline-offset: 2px; }
.ll-rail-gap { flex: none; width: 36px; height: 1px; margin: 6px 0; background: #26262A; }
.ll-panelwrap { flex: 1; min-width: 0; display: flex; flex-direction: column; border-radius: var(--ll-radius-panel); background: var(--ll-bg); overflow: hidden; position: relative; }
.ll-top { flex: none; display: flex; align-items: center; gap: 6px; min-height: 58px; padding: 10px 14px 4px 16px; }
.ll-showbar { display: flex; align-items: center; gap: 4px; flex: 1; min-width: 0; }
.ll-save { flex: none; display: inline-flex; align-items: center; color: var(--ll-text-3); }
.ll-save[data-state="saving"] { color: var(--ll-accent); }
.ll-save[data-state="dirty"] { color: var(--ll-warn); }
.ll-save-text { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.ll-namewrap { min-width: 0; flex: 0 1 auto; display: flex; }
.ll-name { min-width: 0; max-width: 100%; min-height: 38px; display: inline-flex; align-items: center; gap: 6px; padding: 0 8px; border: none; border-radius: 9px; background: transparent; cursor: text; font-family: var(--ll-display); font-weight: 600; font-size: 19px; letter-spacing: -.02em; color: var(--ll-text); }
.ll-name:hover { background: var(--ll-panel); }
.ll-name > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ll-name-input { min-width: 140px; max-width: 320px; font-family: var(--ll-display); font-weight: 600; font-size: 17px; }
.ll-hist { display: flex; gap: 2px; flex: none; margin-left: auto; }
.ll-version { flex: none; margin-left: 6px; padding: 3px 9px; border-radius: 999px; background: var(--ll-panel); font-family: var(--ll-mono); font-size: 11.5px; color: var(--ll-text-3); white-space: nowrap; cursor: default; }
.ll-version.is-warn { color: var(--ll-warn); background: rgba(255,198,74,.12); }
.ll-top:not(.is-open) .ll-version { margin-left: auto; }
.ll-view { flex: 1; min-height: 0; overflow: auto; position: relative; }
.ll-viewroot { height: 100%; min-width: 0; }
.ll-toasts { position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 8px; z-index: 1000; width: min(92vw, 460px); pointer-events: none; }
.ll-toast { display: flex; align-items: flex-start; gap: 10px; width: 100%; padding: 12px 14px; border-radius: 14px; background: #2C2C30; color: var(--ll-text); font-size: 14px; box-shadow: 0 12px 36px rgba(0,0,0,.55); animation: ll-toast-in .18s ease-out; transition: opacity .3s, transform .3s; pointer-events: auto; }
.ll-toast.is-leaving { opacity: 0; transform: translateY(6px); }
.ll-toast--ok > .ll-icon { color: var(--ll-ok); }
.ll-toast--warn > .ll-icon { color: var(--ll-warn); }
.ll-toast--error > .ll-icon { color: var(--ll-bad); }
.ll-toast--info > .ll-icon { color: var(--ll-text-2); }
@keyframes ll-toast-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
.ll-modal-back { position: fixed; inset: 0; z-index: 1100; display: flex; align-items: center; justify-content: center; padding: 20px; background: rgba(0,0,0,.6); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px); }
.ll-modal { width: min(100%, 420px); background: var(--ll-panel); border-radius: 18px; padding: 22px; box-shadow: 0 24px 70px rgba(0,0,0,.6); }
.ll-modal p { color: var(--ll-text); margin-bottom: 20px; font-size: 15px; }
.ll-modal-actions { display: flex; justify-content: flex-end; gap: 10px; flex-wrap: wrap; }
@container llapp (max-width: 700px) {
  .ll-frame { flex-direction: column; padding: 0; gap: 0; }
  .ll-rail { width: auto; flex-direction: row; overflow-x: auto; overflow-y: hidden; padding: 6px 8px 4px; gap: 0; }
  .ll-logo { display: none; }
  .ll-tab { width: 64px; }
  .ll-tab-tile { width: 42px; height: 38px; border-radius: 12px; }
  .ll-rail-gap { width: 1px; height: 32px; margin: 0 4px 14px; align-self: center; }
  .ll-panelwrap { border-radius: 0; }
  .ll-top { padding: 6px 10px 2px; min-height: 50px; }
  .ll-version-extra { display: none; }
  .ll-version { padding: 2px 7px; font-size: 11px; }
  .ll-name { padding: 0 6px; font-size: 17px; }
}
@container llapp (max-width: 420px) {
  .ll-name-input { min-width: 100px; }
}
`;

function loadFonts() {
  try {
    if (document.getElementById(FONTS_ID)) return;
    const link = document.createElement('link');
    link.id = FONTS_ID;
    link.rel = 'stylesheet';
    link.href = FONTS_HREF;
    document.head.appendChild(link);
  } catch { /* fonts are optional */ }
}

function readSession() {
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
}
function writeSession(value) {
  try {
    if (value) sessionStorage.setItem(SESSION_KEY, JSON.stringify(value));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch { /* ignore */ }
}

let compilePromise = null;
function loadCompile() {
  compilePromise ??= import('../core/compile.js').then((m) => m.compile || null).catch(() => null);
  return compilePromise;
}
let renderPromise = null;
function loadRender() {
  renderPromise ??= import('../core/render.js').catch(() => null);
  return renderPromise;
}
// compile.js is loaded early so ctx.compiled() can answer synchronously.
let compileFn = null;
loadCompile().then((fn) => { compileFn = fn; });

/**
 * Mount the app into a shadow root.
 * @param {ShadowRoot} root
 * @param {{api: object, serverVersion?: string|null}} options
 *   serverVersion: the Limelight version Home Assistant is running (null in the demo)
 */
export function mountApp(root, { api, serverVersion = null }) {
  loadFonts();
  const store = createStore();
  const transport = createTransport(store);
  const disposers = [];
  let compiledCache = { show: null, value: null };
  let destroyed = false;

  // ------------------------------------------------------------- base DOM
  const baseStyleEl = h('style', null, baseStyles + shellStyles);
  root.appendChild(baseStyleEl);

  const nameWrap = h('div', { class: 'll-namewrap' });
  const saveText = h('span', { class: 'll-save-text' }, 'Saved');
  const saveEl = h('div', { class: 'll-save', role: 'status', title: 'Saved', attrs: { 'aria-live': 'polite' } }, icon('cloud', 22), saveText);
  const undoBtn = h('button', {
    type: 'button', class: 'll-btn ll-btn--ghost ll-btn--icon', title: 'Undo', attrs: { 'aria-label': 'Undo' },
    onClick: () => store.undo(),
  }, icon('undo'));
  const redoBtn = h('button', {
    type: 'button', class: 'll-btn ll-btn--ghost ll-btn--icon', title: 'Redo', attrs: { 'aria-label': 'Redo' },
    onClick: () => store.redo(),
  }, icon('redo'));
  const showBar = h('div', { class: 'll-showbar', hidden: true }, saveEl, nameWrap, h('div', { class: 'll-hist' }, undoBtn, redoBtn));
  const versionEl = h('div', { class: 'll-version' });
  const pageBuild = { version: VERSION, engine: ENGINE_VERSION };
  function showVersion(installed) {
    const note = versionNote(pageBuild, serverVersion, installed);
    versionEl.className = `ll-version${note.warn ? ' is-warn' : ''}`;
    versionEl.title = note.title;
    clear(versionEl);
    versionEl.append(note.text);
    if (note.extra) versionEl.append(h('span', { class: 'll-version-extra' }, ` · ${note.extra}`));
  }
  showVersion(null);
  const topEl = h('header', { class: 'll-top' }, showBar, versionEl);

  const tabButtons = new Map();
  const tabsEl = h('nav', { class: 'll-rail', role: 'tablist', attrs: { 'aria-label': 'Steps', 'aria-orientation': 'vertical' } },
    h('div', { class: 'll-logo', title: 'Limelight' }, h('span', { class: 'll-logo-dot', attrs: { role: 'img', 'aria-label': 'Limelight' } })));
  for (const v of VIEWS) {
    if (v.gap) tabsEl.appendChild(h('span', { class: 'll-rail-gap', dataset: { gap: v.id }, attrs: { 'aria-hidden': 'true' } }));
    const btn = h('button', {
      type: 'button', role: 'tab', class: 'll-tab', title: v.id === 'shows' ? 'All your shows' : v.label,
      dataset: { view: v.id }, onClick: () => (v.id === 'shows' ? closeShow() : ctx.navigate(v.id)),
    }, h('span', { class: 'll-tab-tile' }, icon(v.icon, 21)), h('span', { class: 'll-tab-label' }, v.label));
    tabButtons.set(v.id, btn);
    tabsEl.appendChild(btn);
  }

  const viewEl = h('main', { class: 'll-view' });
  const toastsEl = h('div', { class: 'll-toasts', attrs: { 'aria-live': 'polite' } });
  const panelEl = h('div', { class: 'll-panelwrap' }, topEl, viewEl);
  const appEl = h('div', { class: 'll-app' }, h('div', { class: 'll-frame' }, tabsEl, panelEl), toastsEl);
  root.appendChild(appEl);

  // ---------------------------------------------------------------- toast
  function toast(message, kind = 'info') {
    const iconName = kind === 'ok' ? 'check' : kind === 'warn' || kind === 'error' ? 'alert' : 'info';
    const el = h('div', { class: `ll-toast ll-toast--${kind}`, role: kind === 'error' ? 'alert' : 'status' },
      icon(iconName, 18), h('span', null, String(message)));
    toastsEl.appendChild(el);
    const t1 = setTimeout(() => el.classList.add('is-leaving'), 4000);
    const t2 = setTimeout(() => el.remove(), 4350);
    disposers.push(() => { clearTimeout(t1); clearTimeout(t2); });
  }

  // -------------------------------------------------------------- confirm
  let openDialog = null;
  function confirmDialog(message, okLabel = 'OK', cancelLabel = 'Cancel') {
    if (openDialog) openDialog.close(false);
    return new Promise((resolve) => {
      const previous = root.activeElement || null;
      let done = false;
      const okBtn = h('button', { type: 'button', class: 'll-btn ll-btn--primary', onClick: () => close(true) }, okLabel);
      const cancelBtn = h('button', { type: 'button', class: 'll-btn', onClick: () => close(false) }, cancelLabel);
      const dialog = h('div', {
        class: 'll-modal', role: 'alertdialog',
        attrs: { 'aria-modal': 'true', 'aria-describedby': 'll-confirm-msg' },
      }, h('p', { id: 'll-confirm-msg' }, message), h('div', { class: 'll-modal-actions' }, cancelBtn, okBtn));
      const back = h('div', { class: 'll-modal-back', onMousedown: (e) => { if (e.target === back) close(false); } }, dialog);
      dialog.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(false); }
        else if (e.key === 'Tab') {
          const items = [cancelBtn, okBtn];
          const i = items.indexOf(root.activeElement);
          e.preventDefault();
          items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus();
        }
      });
      function close(result) {
        if (done) return;
        done = true;
        back.remove();
        if (openDialog && openDialog.back === back) openDialog = null;
        if (previous && previous.focus) { try { previous.focus(); } catch { /* ignore */ } }
        resolve(result);
      }
      openDialog = { close, back };
      appEl.appendChild(back);
      okBtn.focus();
    });
  }

  // ----------------------------------------------------------------- ctx
  const ctx = {
    store, api, transport,
    navigate(viewId) {
      let view = VIEW_IDS.has(viewId) ? viewId : 'shows';
      if (!store.get().show && view !== 'shows') view = 'shows';
      store.set({ route: { view } });
      persistSession();
    },
    toast,
    confirm: confirmDialog,
    revealColor() {
      const { show, revealPreview } = store.get();
      if (!show) return '#FFC64A';
      if (revealPreview === 'a') return show.reveal.a.color;
      if (revealPreview === 'b') return show.reveal.b.color;
      return show.reveal.rehearsalColor;
    },
    saveNow: () => saveNow(),
    /** compile(state.show), cached until the show object changes. Null if compile.js is unavailable. */
    compiled() {
      const show = store.get().show;
      if (!show || !compileFn) return null;
      if (compiledCache.show !== show) {
        let value = null;
        try { value = compileFn(show); } catch (e) { console.warn('Limelight: could not compile the show', e); }
        compiledCache = { show, value };
      }
      return compiledCache.value;
    },
    /** Send the show's state at time t to the real lights once. */
    async showOnLights(t) {
      const show = store.get().show;
      const render = await loadRender();
      if (!show || !render) return;
      const states = render.stateAt(show, t, { revealColor: ctx.revealColor() });
      await Promise.all(callsForState(show, states).map((c) => Promise.resolve(api.callService(c.domain, c.service, c.data)).catch((e) => console.warn(e))));
    },
    /** Open a show (a document or an id) on a view. Used by the shows screen. */
    openShow,
    /** Go back to the list of shows. */
    closeShow,
  };

  function persistSession() {
    const { show, route } = store.get();
    writeSession(show ? { showId: show.id, view: route.view } : null);
  }

  async function openShow(source, view = 'song') {
    await saveNow();
    const doc = typeof source === 'string' ? await api.getShow(source) : source;
    const show = migrate(doc);
    serverRev = Number.isInteger(doc?.rev) ? doc.rev : 0;
    conflicted = false;
    transport.pause();
    store.resetHistory();
    store.set({
      show, dirty: false, saving: false, savedAt: null, sel: { clipIds: [], trackId: null, markerId: null },
      t: 0, playing: 'stopped', revealPreview: 'sealed', route: { view: VIEW_IDS.has(view) ? view : 'song' },
    });
    persistSession();
    transport.restore(show).catch(() => {});
  }

  async function closeShow() {
    await saveNow();
    transport.pause();
    store.resetHistory();
    store.set({ show: null, dirty: false, saving: false, t: 0, playing: 'stopped', route: { view: 'shows' } });
    persistSession();
  }

  // ------------------------------------------------------------- autosave
  let saveTimer = 0;
  let inflight = null;
  let retryTimer = 0;
  // The rev of the open show as Home Assistant last told this window. It goes with every save,
  // so a window holding an older copy cannot overwrite newer work. (Not show.rev: undo brings
  // back older copies of the show that carry older revs.)
  let serverRev = 0;
  let conflicted = false; // saving is paused until the user chooses what to keep

  function scheduleSave(ms = AUTOSAVE_MS) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { saveNow(); }, ms);
  }

  async function compileShow(show) {
    const compile = await loadCompile();
    if (!compile) return null;
    try { return compile(show); } catch (e) { console.warn('Limelight: could not compile the show', e); return null; }
  }

  function saveNow() {
    clearTimeout(saveTimer);
    clearTimeout(retryTimer);
    if (inflight) return inflight.then(() => (store.get().dirty ? saveNow() : undefined));
    const snap = store.get().show;
    if (!snap || !store.get().dirty || conflicted) return Promise.resolve();
    store.set({ saving: true });
    inflight = (async () => {
      try {
        const compiled = await compileShow(snap);
        const res = await api.saveShow(snap, compiled, serverRev);
        if (store.get().show?.id === snap.id) serverRev = res.rev;
        const cur = store.get();
        const stamp = new Date().toISOString();
        for (const doc of new Set([snap, cur.show])) {
          if (doc && doc.id === snap.id) { doc.rev = res.rev; doc.updatedAt = stamp; }
        }
        const unchanged = cur.show === snap;
        store.set({
          saving: false, savedAt: Date.now(), dirty: !unchanged,
          shows: cur.shows.map((s) => (s.id === snap.id ? { ...s, rev: res.rev, updatedAt: stamp, name: snap.name } : s)),
        });
        if (!unchanged) scheduleSave();
      } catch (e) {
        store.set({ saving: false });
        if (e && (e.code === 'conflict' || e.code === 'outdated_editor') && store.get().show?.id === snap.id) {
          conflicted = true;
          resolveConflict(e.code);
          return;
        }
        toast('Could not save. Limelight will try again.', 'error');
        console.warn('Limelight: save failed', e);
        retryTimer = setTimeout(() => { if (store.get().dirty) saveNow(); }, 5000);
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  /** Someone else saved this show since this window loaded it. Nothing is overwritten. */
  async function resolveConflict(code) {
    const keepSaved = await confirmDialog(code === 'outdated_editor'
      ? 'This Limelight page is out of date, so your latest change was not saved. Load the saved show, or keep your version here as a separate copy?'
      : 'This show was saved from another window since you opened it, so your latest change was not saved. Load the saved show, or keep your version here as a separate copy?',
    'Load the saved show', 'Keep mine as a copy');
    if (destroyed) return;
    const mine = store.get().show;
    if (!mine) return;
    if (keepSaved) {
      store.set({ dirty: false });
      try { await openShow(mine.id, store.get().route.view); } catch (e) { conflicted = false; toast('Could not load the saved show.', 'error'); console.warn(e); }
      if (code === 'outdated_editor') toast('Reload this page without the cache (in Safari: Option-Command-R) before editing again.', 'warn');
      return;
    }
    const copy = { ...structuredClone(mine), id: uid('sh'), name: `${mine.name} (my copy)`, rev: 0 };
    try {
      const compiled = await compileShow(copy);
      const res = await api.saveShow(copy, compiled);
      copy.rev = res.rev;
      store.set({ dirty: false });
      await openShow(copy, store.get().route.view);
      toast(`Your version is saved as "${copy.name}". The other one is unchanged.`, 'ok');
    } catch (e) {
      toast('Could not save your copy. Your changes are still on this page.', 'error');
      console.warn(e);
    }
  }

  disposers.push(store.subscribe((s) => { if (s.dirty && s.show && !inflight) scheduleSave(); }, ['dirty', 'show']));

  // --------------------------------------------------------- shell updates
  function renderName() {
    const { show } = store.get();
    clear(nameWrap);
    if (!show) return;
    const btn = h('button', {
      type: 'button', class: 'll-name', title: 'Click to rename',
      attrs: { 'aria-label': `Show name: ${show.name}. Click to rename.` }, onClick: edit,
    }, h('span', null, show.name));
    nameWrap.appendChild(btn);
    function edit() {
      const input = h('input', {
        class: 'll-input ll-name-input', type: 'text', value: show.name, maxLength: 80,
        attrs: { 'aria-label': 'Show name' },
      });
      let finished = false;
      const finish = (commit) => {
        if (finished) return;
        finished = true;
        const name = input.value.trim();
        if (commit && name && name !== show.name) store.update((d) => { d.name = name; }, { label: 'Rename show' });
        else renderName();
      };
      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); finish(true); }
        else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
      });
      input.addEventListener('blur', () => finish(true));
      clear(nameWrap);
      nameWrap.appendChild(input);
      input.focus();
      input.select();
    }
  }

  let renderedShowId = null;
  let renderedName = null;
  function syncShell() {
    const st = store.get();
    const open = !!st.show;
    showBar.hidden = !open;
    topEl.classList.toggle('is-open', open);
    for (const [id, btn] of tabButtons) if (id !== 'shows') btn.hidden = !open;
    for (const gap of tabsEl.querySelectorAll('.ll-rail-gap')) gap.hidden = !open;
    if (open) {
      if (renderedShowId !== st.show.id || renderedName !== st.show.name) {
        renderedShowId = st.show.id;
        renderedName = st.show.name;
        renderName();
      }
      const state = st.saving ? 'saving' : st.dirty ? 'dirty' : 'saved';
      saveEl.dataset.state = state;
      saveText.textContent = state === 'saving' ? 'Saving' : state === 'dirty' ? 'Unsaved changes' : 'Saved';
      saveEl.title = saveText.textContent;
      undoBtn.disabled = !store.canUndo();
      redoBtn.disabled = !store.canRedo();
    } else {
      renderedShowId = null;
      renderedName = null;
    }
    const current = open ? st.route.view : 'shows';
    for (const [id, btn] of tabButtons) {
      const on = id === current;
      btn.setAttribute('aria-selected', String(on));
      btn.tabIndex = on ? 0 : -1;
      if (on && tabsEl.scrollWidth > tabsEl.clientWidth) {
        // keep the active step in sight when the rail runs across a narrow screen
        const left = btn.offsetLeft - tabsEl.clientWidth / 2 + btn.offsetWidth / 2;
        tabsEl.scrollLeft = Math.max(0, left);
      }
    }
  }
  disposers.push(store.subscribe(syncShell, ['show', 'route', 'dirty', 'saving', 'savedAt']));
  tabsEl.addEventListener('keydown', (e) => {
    const dir = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    if (!dir || !store.get().show) return;
    e.preventDefault();
    const ids = [...tabButtons.keys()].filter((id) => id !== 'shows');
    const i = ids.indexOf(store.get().route.view);
    const next = ids[(i + dir + ids.length) % ids.length];
    ctx.navigate(next);
    requestAnimationFrame(() => tabButtons.get(next)?.focus());
  });

  // -------------------------------------------------------------- routing
  const loadedStyles = new Set();
  let mounted = null; // { key, destroy }
  let mountToken = 0;

  async function renderRoute() {
    const st = store.get();
    let viewId = st.route.view;
    if (!st.show && viewId !== 'shows') viewId = 'shows';
    const key = `${viewId}:${st.show ? st.show.id : ''}`;
    if (mounted && mounted.key === key) return;
    const token = ++mountToken;
    if (mounted) {
      try { mounted.destroy(); } catch (e) { console.error(e); }
      mounted = null;
    }
    clear(viewEl);
    const def = VIEWS.find((v) => v.id === viewId);
    const host = h('div', { class: 'll-viewroot' });
    let mod;
    try {
      mod = await def.load();
    } catch (e) {
      console.error(`Limelight: could not load the ${def.label} screen`, e);
      if (token !== mountToken) return;
      host.appendChild(h('div', { class: 'll-page' }, h('div', { class: 'll-note ll-note--warn' }, icon('alert'), `The ${def.label} screen could not be loaded.`)));
      viewEl.appendChild(host);
      mounted = { key, destroy() {} };
      return;
    }
    if (token !== mountToken || destroyed) return;
    if (mod.styles && !loadedStyles.has(viewId)) {
      loadedStyles.add(viewId);
      root.appendChild(h('style', { dataset: { view: viewId } }, mod.styles));
    }
    viewEl.appendChild(host);
    viewEl.scrollTop = 0;
    let instance;
    try {
      instance = mod.mount(host, ctx) || {};
    } catch (e) {
      console.error(`Limelight: the ${def.label} screen failed`, e);
      clear(host);
      host.appendChild(h('div', { class: 'll-page' }, h('div', { class: 'll-note ll-note--warn' }, icon('alert'), `The ${def.label} screen hit a problem.`)));
      instance = {};
    }
    mounted = { key, destroy: () => { if (instance.destroy) instance.destroy(); } };
  }
  disposers.push(store.subscribe(() => { renderRoute(); }, ['route', 'show']));

  // ------------------------------------------------------- engine status
  let statusRecvAt = 0;
  let statusSkewed = false;
  disposers.push(api.onEngineStatus((status) => {
    statusRecvAt = performance.now();
    statusSkewed = Math.abs(Date.now() / 1000 - status.ts) > 1.5;
    const patch = { engine: status };
    if (store.get().playing === 'live' && ['finished', 'idle', 'error'].includes(status.state)) patch.playing = 'stopped';
    store.set(patch);
  }));
  Promise.resolve(api.engineStatus && api.engineStatus()).then((s) => {
    if (s && !destroyed && store.get().engine.state === 'idle') { statusRecvAt = performance.now(); store.set({ engine: s }); }
  }).catch(() => {});

  let liveRaf = 0;
  function liveFrame() {
    liveRaf = 0;
    const st = store.get();
    if (destroyed || st.playing !== 'live' || !(st.engine.state === 'running' || st.engine.state === 'jumping')) return;
    const e = st.engine;
    // With a trustworthy clock use the server timestamp; otherwise count from when the status arrived.
    const age = statusSkewed ? (performance.now() - statusRecvAt) / 1000 : Date.now() / 1000 - e.ts;
    const total = st.show ? showDuration(st.show) : Infinity;
    store.set({ t: Math.min(Math.max(0, e.t + Math.max(0, age)), total) });
    liveRaf = requestAnimationFrame(liveFrame);
  }
  function syncLive() {
    const st = store.get();
    const want = st.playing === 'live' && (st.engine.state === 'running' || st.engine.state === 'jumping');
    if (want && !liveRaf) liveRaf = requestAnimationFrame(liveFrame);
  }
  disposers.push(store.subscribe(syncLive, ['engine', 'playing']));

  // ------------------------------------------------------------- keyboard
  function onKeyDown(e) {
    const st = store.get();
    if (!st.show || openDialog) return;
    const target = (e.composedPath && e.composedPath()[0]) || e.target;
    const tag = target && target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || (target && target.isContentEditable)) return;
    const mod = e.metaKey || e.ctrlKey;
    if (mod && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      if (e.shiftKey) store.redo(); else store.undo();
      return;
    }
    if (mod && !e.altKey && (e.key === 'y' || e.key === 'Y')) {
      e.preventDefault();
      store.redo();
      return;
    }
    if (e.key === ' ' && !mod && !e.altKey && tag !== 'BUTTON' && tag !== 'A') {
      e.preventDefault();
      transport.toggle();
    }
  }
  window.addEventListener('keydown', onKeyDown);
  disposers.push(() => window.removeEventListener('keydown', onKeyDown));

  // -------------------------------------------------------------- version
  // Read the installed version.js afresh (a new URL skips the cache), so the
  // badge can tell a stale page from an update that needs a restart.
  async function checkInstalled() {
    try {
      const m = await import(`./version.js?check=${Date.now()}`);
      if (!destroyed) showVersion({ version: m.VERSION, engine: m.ENGINE_VERSION });
    } catch { /* offline or blocked: keep what the page knows */ }
  }
  const onVisible = () => { if (document.visibilityState === 'visible') checkInstalled(); };
  document.addEventListener('visibilitychange', onVisible);
  disposers.push(() => document.removeEventListener('visibilitychange', onVisible));
  checkInstalled();

  // ---------------------------------------------------------------- start
  syncShell();
  renderRoute();
  const saved = readSession();
  if (saved && saved.showId) {
    Promise.resolve(api.getShow(saved.showId)).then((doc) => {
      if (!destroyed && doc && !store.get().show) return openShow(doc, saved.view);
    }).catch(() => { writeSession(null); });
  }

  return {
    store, ctx,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      mountToken++;
      if (store.get().dirty) saveNow();
      if (mounted) { try { mounted.destroy(); } catch (e) { console.error(e); } mounted = null; }
      for (const d of disposers.splice(0)) { try { d(); } catch { /* ignore */ } }
      if (liveRaf) cancelAnimationFrame(liveRaf);
      clearTimeout(saveTimer);
      clearTimeout(retryTimer);
      if (openDialog) openDialog.close(false);
      transport.destroy();
      baseStyleEl.remove();
      appEl.remove();
      for (const el of root.querySelectorAll('style[data-view]')) el.remove();
    },
  };
}
