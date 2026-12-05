// Home screen: the list of shows.

import { h, icon, clear } from '../ui.js';
import { newShow, showDuration, migrate, uid } from '../../core/model.js';
import { fmtClock } from '../../core/time.js';

export const meta = { id: 'shows', title: 'Shows' };

export const styles = `
.ll-shows-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 18px; }
.ll-shows-new { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px; margin-bottom: 18px; }
.ll-shows-new .ll-field { flex: 1 1 240px; }
.ll-shows-card { display: flex; flex-direction: column; gap: 12px; }
.ll-shows-card h2 { overflow-wrap: anywhere; }
.ll-shows-meta { display: flex; flex-wrap: wrap; gap: 6px; }
.ll-shows-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: auto; }
.ll-shows-actions .ll-btn--primary { flex: 1 1 auto; }
.ll-shows-demo { margin-bottom: 18px; }
`;

const details = new Map(); // `${id}:${rev}` -> {songs, length}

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

  const page = h('div', { class: 'll-page' });
  root.appendChild(page);

  async function refresh() {
    try {
      const list = await api.listShows();
      if (!alive) return;
      list.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
      loading = false;
      store.set({ shows: list });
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
    const ok = await ctx.confirm(`Delete "${s.name}"? This cannot be undone.`, 'Delete');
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

  function showCard(s) {
    return h('article', { class: 'll-card ll-shows-card' },
      h('h2', { class: 'll-h2' }, s.name),
      h('div', { class: 'll-shows-meta', dataset: { meta: s.id } }, metaChips(s), h('span', { class: 'll-muted', style: 'font-size:13px' }, ago(s.updatedAt))),
      h('div', { class: 'll-shows-actions' },
        h('button', { type: 'button', class: 'll-btn ll-btn--primary', onClick: () => open(s) }, 'Open'),
        h('button', { type: 'button', class: 'll-btn ll-btn--icon', title: 'Duplicate', attrs: { 'aria-label': `Duplicate ${s.name}` }, onClick: () => duplicate(s) }, icon('copy')),
        h('button', { type: 'button', class: 'll-btn ll-btn--icon ll-btn--danger', title: 'Delete', attrs: { 'aria-label': `Delete ${s.name}` }, onClick: () => remove(s) }, icon('trash'))));
  }

  function render() {
    const shows = store.get().shows;
    clear(page);
    page.appendChild(h('div', { class: 'll-shows-head' },
      h('h1', { class: 'll-h1' }, 'Your shows'),
      creating ? null : h('button', { type: 'button', class: 'll-btn ll-btn--primary', onClick: () => { creating = true; render(); } }, icon('plus'), 'New show')));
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
      page.appendChild(h('div', { class: 'll-grid' }, shows.map(showCard)));
      loadDetails(shows);
    }
  }

  render();
  const unsub = store.subscribe(() => render(), ['shows']);
  refresh();

  return {
    destroy() {
      alive = false;
      unsub();
    },
  };
}
