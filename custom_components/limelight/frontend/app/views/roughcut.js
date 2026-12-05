// Rough cut screen: pick a story, preview the draft section by section, then fill the timeline.

import { h, icon, clear, swatch } from '../ui.js';
import * as roughcut from '../../core/roughcut.js';
import { fmtClock } from '../../core/time.js';

export const meta = { id: 'roughcut', title: 'Rough cut' };

export const styles = `
.ll-rc-lead { margin: 6px 0 20px; max-width: 70ch; }
.ll-rc-stack { display: flex; flex-direction: column; gap: 18px; }
.ll-rc-stories { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); }
.ll-rc-story {
  display: flex; flex-direction: column; align-items: flex-start; gap: 6px; text-align: left;
  min-height: 96px; padding: 14px 16px; cursor: pointer;
  background: var(--ll-panel); color: var(--ll-text); border: 1px solid var(--ll-line-strong); border-radius: var(--ll-radius);
  transition: border-color .12s, background .12s;
}
.ll-rc-story:hover { border-color: #50546a; background: var(--ll-raised); }
.ll-rc-story[aria-pressed="true"] { border-color: var(--ll-accent); background: rgba(255,180,74,.09); box-shadow: 0 0 0 1px var(--ll-accent); }
.ll-rc-story-name { font-family: var(--ll-display); font-weight: 700; font-size: 18px; display: flex; align-items: center; gap: 8px; }
.ll-rc-story-name .ll-icon { color: var(--ll-accent); }
.ll-rc-story-blurb { font-size: 14px; color: var(--ll-text-2); }
.ll-rc-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; margin-bottom: 14px; }
.ll-rc-pal { display: flex; align-items: center; gap: 8px; color: var(--ll-text-2); font-size: 13px; }
.ll-rc-pal-sw { display: flex; gap: 6px; }
.ll-rc-rows { display: flex; flex-direction: column; }
.ll-rc-row {
  display: grid; gap: 6px 16px; align-items: center; padding: 12px 0; border-top: 1px solid var(--ll-line);
  grid-template-columns: 52px 132px 120px 110px minmax(0, 1fr);
}
.ll-rc-row:first-child { border-top: 0; }
.ll-rc-time { font-size: 14px; color: var(--ll-text-2); }
.ll-rc-name { font-weight: 700; overflow-wrap: anywhere; }
.ll-rc-bar { height: 8px; border-radius: 4px; background: var(--ll-bg); border: 1px solid var(--ll-line); overflow: hidden; }
.ll-rc-bar > span { display: block; height: 100%; background: var(--ll-accent); border-radius: 4px; }
.ll-rc-sw { display: flex; flex-wrap: wrap; gap: 6px; min-height: 22px; }
.ll-rc-text { color: var(--ll-text-2); font-size: 14px; }
.ll-rc-lessons { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr)); }
.ll-rc-lessons h3 { font-family: var(--ll-display); font-weight: 700; font-size: 16px; margin-bottom: 6px; }
.ll-rc-lessons p { font-size: 14px; color: var(--ll-text-2); }
.ll-rc-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.ll-rc-guard { display: flex; flex-direction: column; gap: 14px; }
.ll-rc-guard-item { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px; }
.ll-rc-guard-item .ll-note { flex: 1 1 280px; }
@media (max-width: 760px) {
  .ll-rc-row { grid-template-columns: 52px minmax(0, 1fr) 100px; grid-template-areas: "time name bar" "sw sw sw" "text text text"; }
  .ll-rc-row > .ll-rc-time { grid-area: time; }
  .ll-rc-row > .ll-rc-name { grid-area: name; }
  .ll-rc-row > .ll-rc-bar { grid-area: bar; }
  .ll-rc-row > .ll-rc-sw { grid-area: sw; }
  .ll-rc-row > .ll-rc-text { grid-area: text; }
}
`;

let lastTemplate = 'reveal'; // remembered while the app stays open

export function mount(root, ctx) {
  const { store } = ctx;
  let alive = true;
  let templateId = lastTemplate;
  let busy = false;

  const page = h('div', { class: 'll-page' });
  root.appendChild(page);

  // The shell is built once; only the parts that depend on the show are redrawn.
  const guardHost = h('div');
  const body = h('div', { class: 'll-rc-stack' });
  const storyButtons = new Map();
  const storyEl = h('div', { class: 'll-rc-stories', role: 'group', attrs: { 'aria-label': 'Pick a story' } });
  for (const tpl of roughcut.TEMPLATES) {
    const b = h('button', {
      type: 'button', class: 'll-rc-story', dataset: { template: tpl.id },
      onClick: () => { templateId = lastTemplate = tpl.id; paintStories(); paintDraft(); },
    }, h('span', { class: 'll-rc-story-name' }, tpl.name), h('span', { class: 'll-rc-story-blurb' }, tpl.blurb));
    storyButtons.set(tpl.id, b);
    storyEl.appendChild(b);
  }
  const draftHost = h('section', { class: 'll-card', attrs: { 'aria-labelledby': 'll-rc-draft-h' } });
  const lessonsHost = h('div', { class: 'll-rc-lessons' });
  const useBtn = h('button', { type: 'button', class: 'll-btn ll-btn--primary', onClick: () => useDraft() }, icon('check', 16), 'Use this draft');
  const actionsEl = h('div', { class: 'll-rc-actions' }, useBtn,
    h('span', { class: 'll-muted', style: 'font-size:14px' }, 'You can change every clip afterwards in the editor.'));

  body.appendChild(h('section', { attrs: { 'aria-labelledby': 'll-rc-story-h' } },
    h('h2', { class: 'll-h2', id: 'll-rc-story-h', style: 'margin-bottom:12px' }, 'Pick a story'), storyEl));
  body.appendChild(draftHost);
  body.appendChild(h('section', { attrs: { 'aria-labelledby': 'll-rc-learn-h' } },
    h('h2', { class: 'll-h2', id: 'll-rc-learn-h', style: 'margin-bottom:12px' }, 'What the draft borrows from stage lighting'), lessonsHost));
  body.appendChild(actionsEl);

  page.append(
    h('h1', { class: 'll-h1' }, 'Start with a rough cut'),
    h('p', { class: 'll-muted ll-rc-lead' }, 'Pick a story. Limelight drafts the whole show from the shape of your songs, and you edit from there.'),
    guardHost, body);

  function paintStories() {
    for (const [id, b] of storyButtons) {
      const on = id === templateId;
      b.setAttribute('aria-pressed', String(on));
      const name = b.firstChild;
      const mark = name.querySelector('.ll-icon');
      if (on && !mark) name.appendChild(icon('check', 16));
      if (!on && mark) mark.remove();
    }
  }

  function missing(show) {
    const out = [];
    if (!show.segments.length) out.push({ text: 'Add at least one song first. The draft follows the shape of your songs.', label: 'Go to Song', view: 'song' });
    if (!show.fixtures.length) out.push({ text: 'Add at least one light first. The draft needs lights to put clips on.', label: 'Go to Stage', view: 'lights' });
    return out;
  }

  function paintGuard(show) {
    clear(guardHost);
    const list = missing(show);
    body.hidden = list.length > 0;
    if (!list.length) return;
    guardHost.appendChild(h('div', { class: 'll-card ll-rc-guard' },
      list.map((m) => h('div', { class: 'll-rc-guard-item' },
        h('div', { class: 'll-note ll-note--warn' }, icon('alert'), m.text),
        h('button', { type: 'button', class: 'll-btn', onClick: () => ctx.navigate(m.view) }, m.label)))));
  }


  function paintLessons(show) {
    clear(lessonsHost);
    const a = show.reveal?.a?.name || 'Pink';
    const b = show.reveal?.b?.name || 'Blue';
    const items = [
      ['A small palette', `${a}, ${b}, warm white and gold. With fewer colors, each one means something.`],
      ['One idea per phrase', 'Looks change every 4 or 8 bars, the way the music does. Not on every beat.'],
      ['Dark is part of the show', 'The room starts dim and goes black before the reveal, so the reveal feels bright.'],
      ['Save the best for last', 'Full brightness and the fastest effects wait for the finale.'],
    ];
    for (const [title, text] of items) lessonsHost.appendChild(h('div', { class: 'll-card' }, h('h3', null, title), h('p', null, text)));
  }

  function paintDraft() {
    const show = store.get().show;
    clear(draftHost);
    if (!show) return;
    let rows = [];
    try { rows = roughcut.describe(show, templateId); } catch (e) { console.warn(e); }
    const palette = (show.palette || []).filter(Boolean);
    draftHost.appendChild(h('div', { class: 'll-rc-head' },
      h('h2', { class: 'll-h2', id: 'll-rc-draft-h' }, 'Your draft, section by section'),
      palette.length ? h('div', { class: 'll-rc-pal' }, 'Palette',
        h('span', { class: 'll-rc-pal-sw' }, palette.map((c) => swatch(c, { size: 22 })))) : null));
    if (!rows.length) {
      draftHost.appendChild(h('div', { class: 'll-note' }, icon('info'), 'There is nothing to draft yet. Check that your songs have a length and your lights are set up.'));
    } else {
      draftHost.appendChild(h('div', { class: 'll-rc-rows', role: 'list' }, rows.map((r) => {
        const pct = Math.round(Math.min(1, Math.max(0, r.energy)) * 100);
        return h('div', { class: 'll-rc-row', role: 'listitem' },
          h('span', { class: 'll-rc-time ll-mono' }, fmtClock(r.t0)),
          h('span', { class: 'll-rc-name' }, r.name),
          h('span', { class: 'll-rc-bar', role: 'img', attrs: { 'aria-label': `Energy ${pct} percent` }, title: `Energy ${pct}%` }, h('span', { style: { width: `${pct}%` } })),
          h('span', { class: 'll-rc-sw' }, (r.colors || []).map((c) => swatch(c, { size: 22 }))),
          h('span', { class: 'll-rc-text' }, r.text));
      })));
    }
    useBtn.disabled = !rows.length && templateId !== 'blank';
  }

  async function useDraft() {
    if (busy) return;
    const show = store.get().show;
    if (!show) return;
    busy = true;
    try {
      if (show.tracks.some((t) => t.clips.length)) {
        const ok = await ctx.confirm('Replace the current timeline with this draft?', 'Replace');
        if (!ok || !alive) return;
      }
      store.update((s) => { s.tracks = roughcut.generate(s, templateId); }, { label: 'Rough cut' });
      ctx.toast('Draft ready', 'ok');
      ctx.navigate('studio');
    } catch (e) {
      console.warn(e);
      ctx.toast('Could not make the draft.', 'error');
    } finally {
      busy = false;
    }
  }

  function render() {
    const show = store.get().show;
    if (!show) return;
    paintGuard(show);
    paintStories();
    paintLessons(show);
    paintDraft();
  }

  render();
  const unsub = store.subscribe(() => { if (alive) render(); }, ['show']);

  return {
    destroy() {
      alive = false;
      unsub();
    },
  };
}
