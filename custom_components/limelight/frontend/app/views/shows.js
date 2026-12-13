// Home screen: the list of shows.

import { h, icon, clear } from '../ui.js';
import { newShow, showDuration, migrate, uid } from '../../core/model.js';
import { fmtClock } from '../../core/time.js';
import { showFile, showFileName, readShowFile } from '../../core/transfer.js';
import { VERSION } from '../version.js';

export const meta = { id: 'shows', title: 'Shows' };

export const styles = `
.ll-shows-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px 16px; margin-bottom: 24px; }
.ll-shows-headtext { flex: 1 1 320px; min-width: 0; }
.ll-shows-grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr)); }
.ll-shows-new { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px; margin-bottom: 18px; }
.ll-shows-new .ll-field { flex: 1 1 240px; }
.ll-shows-card { display: flex; flex-direction: column; padding: 0; overflow: hidden; }
.ll-shows-card h2 { overflow-wrap: anywhere; }
.ll-shows-cover { display: block; width: 100%; aspect-ratio: 16 / 8; border: none; padding: 0; cursor: pointer; transition: filter .15s; }
.ll-shows-cover:hover { filter: brightness(1.15); }
.ll-shows-body { display: flex; flex-direction: column; gap: 10px; padding: 14px 16px 16px; }
.ll-shows-meta { display: flex; flex-wrap: wrap; gap: 6px; }
.ll-shows-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: auto; }
.ll-shows-actions .ll-btn--primary { margin-right: auto; padding: 0 20px; }
.ll-shows-actions .ll-btn--icon { width: 34px; min-height: 34px; }
.ll-shows-demo { margin-bottom: 18px; }
.ll-shows-headbtns { display: flex; flex-wrap: wrap; gap: 8px; }
.ll-shows-deleted { margin-top: 28px; display: flex; flex-direction: column; gap: 10px; }
.ll-shows-delrow { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; padding: 10px 14px; }
.ll-shows-delrow b { flex: 1 1 200px; overflow-wrap: anywhere; }
.ll-shows-vmodal { width: min(100%, 600px); max-height: min(86vh, 760px); display: flex; flex-direction: column; gap: 12px; }
.ll-shows-vlist { list-style: none; margin: 0; padding: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; min-height: 0; }
.ll-shows-vrow { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 12px; border: none; border-radius: 12px; background: var(--ll-raised); }
.ll-shows-vrow.is-now { background: transparent; box-shadow: inset 0 0 0 1px var(--ll-line-strong); }
.ll-shows-vwhen { flex: 1 1 220px; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ll-shows-vwhen b { font-size: 14px; }
.ll-shows-vwhen span { font-size: 12.5px; color: var(--ll-text-2); }
.ll-shows-vrow .ll-btn { min-height: 36px; }
`;

const details = new Map(); // `${id}:${rev}` -> {songs, length}

/** "Today 9:42 PM", "Yesterday 9:42 PM" or "Dec 3, 9:42 PM". */
function fmtWhen(iso) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(d)) / 86400000);
  if (diff === 0) return `Today ${time}`;
  if (diff === 1) return `Yesterday ${time}`;
  return `${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${time}`;
}

function counts(c) {
  const n = (v, one, many) => `${v} ${v === 1 ? one : many}`;
  return [n(c.songs, 'song', 'songs'), n(c.clips, 'clip', 'clips'), n(c.markers, 'marker', 'markers')].join(', ');
}

function summaryOf(show) {
  return {
    songs: (show.segments || []).length,
    clips: (show.tracks || []).reduce((n, t) => n + (t.clips || []).length, 0),
    markers: (show.markers || []).length,
  };
}

async function compileShow(show) {
  try {
    const { compile } = await import('../../core/compile.js');
    return compile(show);
  } catch (e) {
    console.warn('Limelight: could not compile the show', e);
    return null;
  }
}

function ago(iso) {
  const ms = Date.now() - Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const min = Math.round(ms / 60000);
  if (min < 1) return 'Edited just now';
  if (min < 60) return `Edited ${min} min ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `Edited ${hr} hr ago`;
  const day = Math.round(hr / 24);
  if (day < 14) return `Edited ${day} ${day === 1 ? 'day' : 'days'} ago`;
  return `Edited ${new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}`;
}

export function mount(root, ctx) {
  const { store, api } = ctx;
  let alive = true;
  let creating = false;
  let loading = true;
  let busy = false;
  let deleted = []; // shows deleted in the last 30 days that can be brought back
  let modal = null; // the open Versions window

  const page = h('div', { class: 'll-page' });
  root.appendChild(page);
  const fileInput = h('input', {
    type: 'file', accept: '.json,application/json', hidden: true,
    onChange: (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) importFile(f); },
  });
  root.appendChild(fileInput);

  async function loadDeleted() {
    try {
      deleted = api.historyDeleted ? await api.historyDeleted() : [];
    } catch (e) {
      deleted = [];
      console.warn(e);
    }
    if (alive) render();
  }

  // ------------------------------------------------------------ files
  function downloadDoc(doc) {
    const d = new Date();
    const now = d.toISOString();
    const localDay = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const name = showFileName(doc, localDay);
    const blob = new Blob([JSON.stringify(showFile(doc, { appVersion: VERSION, exportedAt: now }), null, 1)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: name, style: 'display:none' });
    page.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
    ctx.toast(`Downloaded "${name}". Keep it somewhere safe.`, 'ok');
  }

  async function download(s) {
    try {
      downloadDoc(await api.getShow(s.id));
    } catch (e) {
      ctx.toast('Could not download the show.', 'error');
      console.warn(e);
    }
  }

  async function importFile(file) {
    let show;
    try {
      show = readShowFile(await file.text(), { newId: uid('sh') });
    } catch (e) {
      ctx.toast(e.message || 'This file is not a Limelight show.', 'error');
      return;
    }
    try {
      await api.saveShow(show, await compileShow(show));
      ctx.toast(`Imported "${show.name}".`, 'ok');
      await refresh();
    } catch (e) {
      ctx.toast('Could not import the show.', 'error');
      console.warn(e);
    }
  }

  // --------------------------------------------------------- versions
  async function restoreVersion(showId, rev) {
    const doc = await api.historyGet(showId, rev);
    const current = await api.getShow(showId).catch(() => null);
    const show = migrate(doc);
    show.id = showId;
    // keepVersion: the version being replaced stays in the list, so a restore can be undone
    await api.saveShow(show, await compileShow(show), current ? current.rev : undefined, { keepVersion: true });
    return show;
  }

  function closeModal() {
    if (!modal) return;
    const m = modal;
    modal = null;
    m.back.remove();
    document.removeEventListener('keydown', m.onKey, true);
    if (m.returnTo && m.returnTo.isConnected) { try { m.returnTo.focus(); } catch { /* ignore */ } }
  }

  async function openVersions(s, returnTo) {
    closeModal();
    const list = h('ul', { class: 'll-shows-vlist' }, h('li', { class: 'll-muted' }, 'Loading earlier versions'));
    const closeBtn = h('button', { type: 'button', class: 'll-btn ll-btn--ghost ll-btn--icon', title: 'Close', attrs: { 'aria-label': 'Close' }, onClick: closeModal }, icon('close'));
    const box = h('div', { class: 'll-modal ll-shows-vmodal', role: 'dialog', attrs: { 'aria-modal': 'true', 'aria-label': `Earlier versions of ${s.name}` } },
      h('div', { class: 'll-row', style: 'justify-content:space-between;align-items:center' }, h('h2', { class: 'll-h2' }, 'Earlier versions'), closeBtn),
      h('p', { class: 'll-hint', style: 'margin:0' }, 'Limelight keeps a version every 5 minutes while you edit, the last 40. Restoring one keeps the version it replaces here too, so you can always go back.'),
      list);
    const back = h('div', { class: 'll-modal-back', onMousedown: (e) => { if (e.target === back) closeModal(); } }, box);
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeModal(); } };
    document.addEventListener('keydown', onKey, true);
    modal = { back, onKey, returnTo };
    root.appendChild(back);
    closeBtn.focus();
    let versions = [];
    let current = null;
    try {
      [versions, current] = await Promise.all([api.historyList(s.id), api.getShow(s.id)]);
    } catch (e) {
      clear(list);
      list.appendChild(h('li', { class: 'll-note ll-note--warn' }, icon('alert'), 'Could not load the earlier versions.'));
      console.warn(e);
      return;
    }
    if (!modal || modal.back !== back) return;
    clear(list);
    list.appendChild(h('li', { class: 'll-shows-vrow is-now' },
      h('div', { class: 'll-shows-vwhen' }, h('b', null, `Now: ${fmtWhen(current.updatedAt)}`), h('span', null, counts(summaryOf(current))))));
    if (!versions.length) {
      list.appendChild(h('li', { class: 'll-muted', style: 'padding:6px 4px' }, 'No earlier versions yet. They appear as you edit.'));
      return;
    }
    for (const v of versions) {
      const restoreBtn = h('button', {
        type: 'button', class: 'll-btn ll-btn--primary',
        onClick: async () => {
          restoreBtn.disabled = true;
          try {
            await restoreVersion(s.id, v.rev);
            closeModal();
            ctx.toast(`Restored the version from ${fmtWhen(v.savedAt)}.`, 'ok');
            await refresh();
          } catch (e) {
            restoreBtn.disabled = false;
            ctx.toast('Could not restore that version.', 'error');
            console.warn(e);
          }
        },
      }, icon('history', 16), 'Restore');
      const dlBtn = h('button', {
        type: 'button', class: 'll-btn ll-btn--icon', title: 'Download this version', attrs: { 'aria-label': `Download the version from ${fmtWhen(v.savedAt)}` },
        onClick: async () => {
          try { downloadDoc(await api.historyGet(s.id, v.rev)); } catch (e) { ctx.toast('Could not download that version.', 'error'); console.warn(e); }
        },
      }, icon('download'));
      list.appendChild(h('li', { class: 'll-shows-vrow' },
        h('div', { class: 'll-shows-vwhen' },
          h('b', null, fmtWhen(v.savedAt) + (v.name && v.name !== current.name ? `, named "${v.name}"` : '')),
          h('span', null, counts(v))),
        restoreBtn, dlBtn));
    }
  }

  async function restoreDeleted(d) {
    try {
      const [latest] = await api.historyList(d.id);
      if (!latest) throw new Error('nothing kept');
      const show = migrate(await api.historyGet(d.id, latest.rev));
      show.id = d.id;
      await api.saveShow(show, await compileShow(show));
      ctx.toast(`"${show.name}" is back.`, 'ok');
      await refresh();
    } catch (e) {
      ctx.toast('Could not bring that show back.', 'error');
      console.warn(e);
    }
  }

  async function refresh() {
    try {
      const list = await api.listShows();
      if (!alive) return;
      list.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
      loading = false;
      store.set({ shows: list });
      loadDeleted();
    } catch (e) {
      loading = false;
      ctx.toast('Could not load your shows.', 'error');
      console.warn(e);
      render();
    }
  }

  async function loadDetails(list) {
    for (const s of list) {
      const key = `${s.id}:${s.rev}`;
      if (details.has(key)) continue;
      try {
        const doc = migrate(await api.getShow(s.id));
        details.set(key, { songs: doc.segments.length, length: showDuration(doc) });
      } catch {
        details.set(key, null);
      }
      if (!alive) return;
      updateMeta(s.id, key);
    }
  }

  function metaChips(s) {
    const d = details.get(`${s.id}:${s.rev}`);
    const chips = [];
    if (d) {
      chips.push(h('span', { class: 'll-chip' }, icon('music', 14), `${d.songs} ${d.songs === 1 ? 'song' : 'songs'}`));
      chips.push(h('span', { class: 'll-chip ll-mono' }, icon('clock', 14), fmtClock(d.length)));
    }
    return chips;
  }

  function updateMeta(id, key) {
    const el = page.querySelector(`[data-meta="${CSS.escape(id)}"]`);
    if (!el) return;
    clear(el);
    const s = store.get().shows.find((x) => x.id === id);
    if (s && `${s.id}:${s.rev}` === key) for (const c of metaChips(s)) el.appendChild(c);
    el.appendChild(h('span', { class: 'll-muted', style: 'font-size:13px' }, s ? ago(s.updatedAt) : ''));
  }

  async function create(name) {
    if (busy) return;
    busy = true;
    try {
      const show = newShow(name.trim() || 'New show');
      const { rev } = await api.saveShow(show, null);
      show.rev = rev;
      await ctx.openShow(show, 'song');
    } catch (e) {
      ctx.toast('Could not create the show.', 'error');
      console.warn(e);
    } finally {
      busy = false;
    }
  }

  async function duplicate(s) {
    try {
      const doc = migrate(await api.getShow(s.id));
      doc.id = uid('sh');
      doc.name = `${doc.name} copy`;
      doc.rev = 0;
      await api.saveShow(doc, null);
      ctx.toast('Show duplicated.', 'ok');
      await refresh();
    } catch (e) {
      ctx.toast('Could not duplicate the show.', 'error');
      console.warn(e);
    }
  }

  async function remove(s) {
    const ok = await ctx.confirm(`Delete "${s.name}"? You can bring it back from Recently deleted for 30 days.`, 'Delete');
    if (!ok) return;
    try {
      await api.deleteShow(s.id);
      ctx.toast('Show deleted.', 'ok');
      await refresh();
    } catch (e) {
      ctx.toast('Could not delete the show.', 'error');
      console.warn(e);
    }
  }

  async function open(s) {
    try {
      await ctx.openShow(s.id, 'song');
    } catch (e) {
      ctx.toast('Could not open the show.', 'error');
      console.warn(e);
    }
  }

  function newForm() {
    const input = h('input', {
      class: 'll-input', type: 'text', maxLength: 80, placeholder: 'For example, Baby reveal', value: '',
    });
    const go = () => create(input.value);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); go(); }
      else if (e.key === 'Escape') { creating = false; render(); }
    });
    const form = h('form', { class: 'll-shows-new', onSubmit: (e) => { e.preventDefault(); go(); } },
      h('div', { class: 'll-field' },
        h('label', { class: 'll-label', for: 'll-shows-name' }, 'Name your show'),
        Object.assign(input, { id: 'll-shows-name' })),
      h('button', { type: 'submit', class: 'll-btn ll-btn--primary' }, icon('check'), 'Create show'),
      h('button', { type: 'button', class: 'll-btn ll-btn--ghost', onClick: () => { creating = false; render(); } }, 'Cancel'));
    setTimeout(() => input.focus(), 0);
    return form;
  }

  /** A soft glow picture for each show, the same every time for the same show. */
  function cover(id) {
    const tones = [['230,243,156', '245,245,247'], ['245,226,194', '230,243,156'], ['201,182,255', '245,245,247'], ['245,245,247', '230,243,156']];
    let n = 0;
    for (const ch of String(id)) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
    const [a, b] = tones[n % tones.length];
    const x = 30 + (n % 40);
    return `radial-gradient(circle at ${x}% 58%, rgba(${a},.95) 0 5%, rgba(${a},.28) 11%, rgba(${a},0) 30%), radial-gradient(circle at ${x + 22}% 46%, rgba(${b},.8) 0 3.5%, rgba(${b},.2) 9%, rgba(${b},0) 24%), linear-gradient(180deg, #17151C, #0B0A0E)`;
  }

  function showCard(s) {
    return h('article', { class: 'll-card ll-shows-card' },
      h('button', { type: 'button', class: 'll-shows-cover', style: { background: cover(s.id) }, title: `Open ${s.name}`, attrs: { 'aria-label': `Open ${s.name}` }, onClick: () => open(s) }),
      h('div', { class: 'll-shows-body' },
      h('h2', { class: 'll-h2' }, s.name),
      h('div', { class: 'll-shows-meta', dataset: { meta: s.id } }, metaChips(s), h('span', { class: 'll-muted', style: 'font-size:13px' }, ago(s.updatedAt))),
      h('div', { class: 'll-shows-actions' },
        h('button', { type: 'button', class: 'll-btn ll-btn--primary', onClick: () => open(s) }, 'Open'),
        h('button', { type: 'button', class: 'll-btn ll-btn--ghost ll-btn--icon', title: 'Earlier versions', attrs: { 'aria-label': `Earlier versions of ${s.name}` }, onClick: (e) => openVersions(s, e.currentTarget) }, icon('history')),
        h('button', { type: 'button', class: 'll-btn ll-btn--ghost ll-btn--icon', title: 'Download to a file', attrs: { 'aria-label': `Download ${s.name} to a file` }, onClick: () => download(s) }, icon('download')),
        h('button', { type: 'button', class: 'll-btn ll-btn--ghost ll-btn--icon', title: 'Duplicate', attrs: { 'aria-label': `Duplicate ${s.name}` }, onClick: () => duplicate(s) }, icon('copy')),
        h('button', { type: 'button', class: 'll-btn ll-btn--ghost ll-btn--icon ll-btn--danger', title: 'Delete', attrs: { 'aria-label': `Delete ${s.name}` }, onClick: () => remove(s) }, icon('trash')))));
  }

  function render() {
    const shows = store.get().shows;
    clear(page);
    page.appendChild(h('div', { class: 'll-shows-head' },
      h('div', { class: 'll-shows-headtext' },
        h('h1', { class: 'll-h1' }, 'Your shows'),
        h('p', { class: 'll-lead' }, 'Each show is your music, your lights and a timeline that ties them together.')),
      h('div', { class: 'll-shows-headbtns' },
        h('button', { type: 'button', class: 'll-btn', title: 'Load a show from a file you downloaded', onClick: () => fileInput.click() }, icon('upload'), 'Import'),
        creating ? null : h('button', { type: 'button', class: 'll-btn ll-btn--primary', onClick: () => { creating = true; render(); } }, icon('plus'), 'New show'))));
    if (api.mode === 'demo') {
      page.appendChild(h('div', { class: 'll-note ll-shows-demo' }, icon('info'),
        'This is a demo with pretend lights and a pretend speaker. Nothing here controls real devices.'));
    }
    if (creating) page.appendChild(newForm());
    if (loading) {
      page.appendChild(h('p', { class: 'll-muted' }, 'Loading your shows'));
    } else if (!shows.length) {
      if (!creating) {
        page.appendChild(h('div', { class: 'll-empty' },
          icon('bolt', 28),
          h('h2', { class: 'll-h2' }, 'Make your first show'),
          h('p', null, 'A show is a song, your lights and a timeline that ties them together.'),
          h('button', { type: 'button', class: 'll-btn ll-btn--primary', onClick: () => { creating = true; render(); } }, icon('plus'), 'New show')));
      }
    } else {
      page.appendChild(h('div', { class: 'll-shows-grid' }, shows.map(showCard)));
      loadDetails(shows);
    }
    if (deleted.length) {
      page.appendChild(h('section', { class: 'll-shows-deleted', attrs: { 'aria-label': 'Recently deleted' } },
        h('h2', { class: 'll-h2' }, 'Recently deleted'),
        h('p', { class: 'll-hint', style: 'margin:0' }, 'Deleted shows can be brought back for 30 days, with their sealed answer.'),
        deleted.map((d) => h('div', { class: 'll-card ll-shows-delrow' },
          h('b', null, d.name || 'Show'),
          h('span', { class: 'll-muted', style: 'font-size:13px' }, `Deleted ${fmtWhen(d.deletedAt)}`),
          h('button', { type: 'button', class: 'll-btn', onClick: () => restoreDeleted(d) }, icon('history', 16), 'Bring back')))));
    }
  }

  render();
  const unsub = store.subscribe(() => render(), ['shows']);
  refresh();

  return {
    destroy() {
      alive = false;
      closeModal();
      unsub();
      fileInput.remove();
    },
  };
}
