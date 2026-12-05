// Finale: seal the reveal color. The editor never learns the answer; it only learns "sealed" or "not sealed".

import { h, icon, clear, field, segmented, colorPicker } from '../ui.js';
import { targetName, showDuration, REVEAL } from '../../core/model.js';
import { fmtTime } from '../../core/time.js';
import * as render from '../../core/render.js';

export const meta = { id: 'finale', title: 'Finale' };

export const styles = `
.ll-finale { max-width: 1100px; }
.ll-finale-head { margin-bottom: 20px; display: flex; flex-direction: column; gap: 6px; }
.ll-finale-head p { max-width: 62ch; }
.ll-finale-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; align-items: start; }
@container llapp (min-width: 860px) { .ll-finale-grid { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); } }
.ll-finale-col { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
.ll-finale-card { display: flex; flex-direction: column; gap: 14px; }
.ll-finale-card > .ll-h2 { font-size: 18px; }
.ll-finale-answers { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); }
.ll-finale-answer { display: flex; flex-direction: column; gap: 10px; padding: 14px; border: 1px solid var(--ll-line); border-radius: 12px; background: var(--ll-bg); min-width: 0; }
.ll-finale-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 16px; }
.ll-finale-step { display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 12px; align-items: start; }
.ll-finale-num { width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; background: var(--ll-raised); border: 1px solid var(--ll-line-strong); font-family: var(--ll-mono); font-size: 13px; font-weight: 500; color: var(--ll-text-2); }
.ll-finale-step b { display: block; font-weight: 700; margin-bottom: 2px; }
.ll-finale-linkrow { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
.ll-finale-linkrow .ll-input { flex: 1 1 220px; font-family: var(--ll-mono); font-size: 13px; }
.ll-finale-known { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr)); }
.ll-finale-known .ll-btn { min-height: 76px; font-size: 18px; font-family: var(--ll-display); font-weight: 700; flex-direction: column; gap: 8px; white-space: normal; }
.ll-finale-status { display: flex; flex-direction: column; gap: 10px; }
.ll-finale-status .ll-note b { font-weight: 700; }
.ll-finale-status small { display: block; color: var(--ll-text-2); font-size: 13px; margin-top: 2px; }
.ll-finale-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.ll-finale-list li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.ll-finale-list .ll-finale-what { flex: 1 1 140px; min-width: 0; overflow-wrap: anywhere; }
.ll-finale-stage { min-height: 240px; border-radius: 12px; overflow: hidden; background: #08090d; }
.ll-finale-stage-ph { min-height: 240px; display: flex; align-items: center; justify-content: center; text-align: center; padding: 20px; color: var(--ll-text-3); font-size: 13px; border: 1px dashed var(--ll-line-strong); border-radius: 12px; }
.ll-finale-cap { display: flex; align-items: center; gap: 10px; color: var(--ll-text-2); font-size: 14px; }
.ll-finale-faq { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 10px; }
.ll-finale-faq b { font-weight: 700; }
`;

const isRevealClip = (c) => c.effect === 'reveal' || c.color === REVEAL || c.color2 === REVEAL;

/** Every reveal clip with its track, earliest first. */
function revealClips(show) {
  const out = [];
  for (const track of show.tracks) for (const clip of track.clips) if (isRevealClip(clip)) out.push({ clip, track });
  out.sort((a, b) => a.clip.start - b.clip.start);
  return out;
}

export function mount(root, ctx) {
  const { store, api } = ctx;
  let alive = true;
  const disposers = [];
  let mode = 'else';
  let linkUrl = '';
  let busy = false;
  let status = null;
  let statusSeq = 0;
  let stage = null;
  let stageStyle = null;
  let lastEdit = { key: '', at: 0 };

  const showNow = () => store.get().show;

  /** Edit the show. Quick repeated edits of the same thing (dragging a color) share one undo step. */
  function edit(key, fn, label) {
    const now = Date.now();
    const merge = lastEdit.key === key && now - lastEdit.at < 900;
    lastEdit = { key, at: now };
    store.update(fn, { label, undo: !merge });
  }

  // ------------------------------------------------------------- skeleton
  const page = h('div', { class: 'll-page ll-finale' });
  root.appendChild(page);
  page.appendChild(h('div', { class: 'll-finale-head' },
    h('h1', { class: 'll-h1' }, 'Seal the answer'),
    h('p', { class: 'll-muted' }, 'The finale color stays hidden from everyone, you included, until the song gets there.')));

  const leftCol = h('div', { class: 'll-finale-col' });
  const rightCol = h('div', { class: 'll-finale-col' });
  page.appendChild(h('div', { class: 'll-finale-grid' }, leftCol, rightCol));

  // ----------------------------------------------------- card: two answers
  const answerInputs = {};
  const answerPickers = {};
  function answerBlock(key, letter) {
    const reveal = showNow().reveal;
    const input = h('input', {
      class: 'll-input', type: 'text', maxLength: 30, value: reveal[key].name,
      onInput: (e) => { const v = e.target.value; if (!v.trim()) return; edit(`name-${key}`, (d) => { d.reveal[key].name = v; }, `Rename answer ${letter}`); },
      onChange: (e) => {
        if (!e.target.value.trim()) {
          const fallback = `Answer ${letter}`;
          e.target.value = fallback;
          edit(`name-${key}`, (d) => { d.reveal[key].name = fallback; }, `Rename answer ${letter}`);
        }
      },
    });
    const picker = colorPicker(reveal[key].color, showNow().palette, (c) => {
      edit(`color-${key}`, (d) => { d.reveal[key].color = c; }, `Change color of answer ${letter}`);
    });
    answerInputs[key] = input;
    answerPickers[key] = picker;
    return h('div', { class: 'll-finale-answer' },
      field(`Answer ${letter} name`, input),
      field(`Answer ${letter} color`, picker));
  }
  const rehearsalPicker = colorPicker(showNow().reveal.rehearsalColor, showNow().palette, (c) => {
    edit('color-rehearsal', (d) => { d.reveal.rehearsalColor = c; }, 'Change rehearsal color');
  });
  leftCol.appendChild(h('section', { class: 'll-card ll-finale-card', attrs: { 'aria-label': 'The two answers' } },
    h('h2', { class: 'll-h2' }, 'The two answers'),
    h('div', { class: 'll-finale-answers' }, answerBlock('a', 'A'), answerBlock('b', 'B')),
    field('Rehearsal color', rehearsalPicker, 'Used for rehearsals, previews and when nothing is sealed.')));

  // ------------------------------------------------ card: who knows
  const modeSeg = segmented([
    { value: 'else', label: 'Someone else' },
    { value: 'known', label: 'We already know' },
  ], mode, (v) => { mode = v; renderMode(); });
  const modeBody = h('div', { class: 'll-col' });
  const statusEl = h('div', { class: 'll-finale-status', attrs: { 'aria-live': 'polite' } });
  leftCol.appendChild(h('section', { class: 'll-card ll-finale-card', attrs: { 'aria-label': 'Who knows the answer' } },
    h('h2', { class: 'll-h2' }, 'Who knows the answer?'),
    h('div', null, modeSeg),
    modeBody, statusEl));

  function renderMode() {
    const show = showNow();
    if (!show) return;
    clear(modeBody);
    if (mode === 'else') {
      const linkBits = [];
      if (linkUrl) {
        const input = h('input', {
          class: 'll-input', type: 'text', readOnly: true, value: linkUrl,
          attrs: { 'aria-label': 'Keeper link' }, onFocus: (e) => e.target.select(),
        });
        const copyBtn = h('button', { type: 'button', class: 'll-btn', onClick: () => copyLink(input) }, icon('copy', 16), 'Copy link');
        linkBits.push(h('div', { class: 'll-finale-linkrow' }, input, copyBtn));
      } else if (status && status.hasLink) {
        linkBits.push(h('p', { class: 'll-hint', style: 'margin-top:8px' }, 'A link exists. For safety it is only shown once, when you make it. Make a new one to see it again.'));
      }
      modeBody.appendChild(h('ol', { class: 'll-finale-steps' },
        h('li', { class: 'll-finale-step' },
          h('span', { class: 'll-finale-num' }, '1'),
          h('div', null,
            h('b', null, 'Send the keeper link'),
            h('div', { class: 'll-muted' }, 'Creating a new link makes the old one stop working.'),
            h('div', { style: 'margin-top:10px' },
              h('button', { type: 'button', class: `ll-btn${linkUrl ? '' : ' ll-btn--primary'}`, disabled: busy, onClick: createLink },
                icon('link', 16), linkUrl ? 'Create a new link' : 'Create link')),
            linkBits)),
        h('li', { class: 'll-finale-step' },
          h('span', { class: 'll-finale-num' }, '2'),
          h('div', null,
            h('b', null, `They tap ${show.reveal.a.name} or ${show.reveal.b.name}`),
            h('div', { class: 'll-muted' }, 'The page shows two buttons and nothing else.'))),
        h('li', { class: 'll-finale-step' },
          h('span', { class: 'll-finale-num' }, '3'),
          h('div', null,
            h('b', null, 'Limelight seals it'),
            h('div', { class: 'll-muted' }, 'The answer is stored in Home Assistant. The editor, the previews and the rehearsals never show it.')))));
    } else {
      const btn = (key) => {
        const opt = show.reveal[key];
        return h('button', { type: 'button', class: 'll-btn', disabled: busy, onClick: () => sealNow(key) },
          h('span', { class: 'll-swatch', style: { '--sw': '22px', background: opt.color }, attrs: { 'aria-hidden': 'true' } }),
          opt.name);
      };
      modeBody.appendChild(h('div', { class: 'll-col' },
        h('p', { class: 'll-muted' }, 'Tap the answer to seal it. After that the editor cannot show it again.'),
        h('div', { class: 'll-finale-known' }, btn('a'), btn('b'))));
    }
  }

  async function copyLink(input) {
    try {
      await navigator.clipboard.writeText(linkUrl);
      ctx.toast('Link copied.', 'ok');
    } catch {
      input.focus();
      input.select();
      ctx.toast('Copy it from the box', 'warn');
    }
  }

  async function createLink() {
    if (busy) return;
    busy = true;
    renderMode();
    try {
      const res = await api.keeperCreate(showNow().id);
      linkUrl = (res && (res.url || (res.path ? location.origin + res.path : ''))) || '';
      if (!linkUrl) throw new Error('No link came back');
      if (alive) ctx.toast('Link created. Any older link no longer works.', 'ok');
    } catch (e) {
      console.warn('Limelight: could not create the keeper link', e);
      if (alive) ctx.toast('Could not create the link.', 'error');
    } finally {
      busy = false;
      if (alive) { renderMode(); refreshStatus(); }
    }
  }

  async function sealNow(key) {
    if (busy) return;
    const show = showNow();
    const name = show.reveal[key].name;
    const ok = await ctx.confirm(`Seal ${name} as the answer?`, 'Seal it');
    if (!ok || !alive) return;
    busy = true;
    renderMode();
    try {
      await api.keeperSet(show.id, key);
      if (alive) ctx.toast('Sealed.', 'ok');
    } catch (e) {
      console.warn('Limelight: could not seal the answer', e);
      if (alive) ctx.toast('Could not seal the answer.', 'error');
    } finally {
      busy = false;
      if (alive) { renderMode(); refreshStatus(); }
    }
  }

  async function clearAnswer() {
    const ok = await ctx.confirm('Clear the sealed answer? The reveal will show in the rehearsal color until someone seals it again.', 'Clear it');
    if (!ok || !alive) return;
    try {
      await api.keeperClear(showNow().id);
      if (alive) ctx.toast('The answer is cleared.', 'ok');
    } catch (e) {
      console.warn('Limelight: could not clear the answer', e);
      if (alive) ctx.toast('Could not clear the answer.', 'error');
    }
    if (alive) refreshStatus();
  }

  // ---------------------------------------------------------------- status
  function renderStatus() {
    clear(statusEl);
    if (!status) {
      statusEl.appendChild(h('div', { class: 'll-note' }, icon('info'), 'Checking whether the answer is sealed.'));
      return;
    }
    if (status.sealed) {
      let when = '';
      const d = status.sealedAt ? new Date(status.sealedAt) : null;
      if (d && !Number.isNaN(d.getTime())) when = d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
      statusEl.appendChild(h('div', { class: 'll-note ll-note--sealed' }, icon('lock'),
        h('div', null, h('b', null, 'Sealed'), when ? h('small', null, when) : null)));
      statusEl.appendChild(h('div', null,
        h('button', { type: 'button', class: 'll-btn ll-btn--danger', onClick: clearAnswer }, icon('trash', 16), 'Clear the answer and start over')));
    } else {
      statusEl.appendChild(h('div', { class: 'll-note ll-note--warn' }, icon('alert'),
        'Not sealed yet. The reveal will show in the rehearsal color.'));
    }
  }

  async function refreshStatus() {
    const seq = ++statusSeq;
    const show = showNow();
    if (!show) return;
    try {
      const res = await api.keeperStatus(show.id);
      if (!alive || seq !== statusSeq) return;
      const hadLink = status && status.hasLink;
      const changed = !status || status.sealed !== !!res.sealed || status.sealedAt !== (res.sealedAt || null);
      status = { sealed: !!res.sealed, sealedAt: res.sealedAt || null, hasLink: !!res.hasLink };
      if (changed) renderStatus();
      if (hadLink !== status.hasLink && !linkUrl) renderMode();
    } catch (e) {
      if (!alive || seq !== statusSeq) return;
      console.warn('Limelight: could not check the sealed answer', e);
    }
  }
  const poll = setInterval(refreshStatus, 5000);
  disposers.push(() => clearInterval(poll));

  // -------------------------------------------------- card: if it goes wrong
  leftCol.appendChild(h('section', { class: 'll-card ll-finale-card', attrs: { 'aria-label': 'If something goes wrong' } },
    h('h2', { class: 'll-h2' }, 'If something goes wrong'),
    h('ul', { class: 'll-finale-faq' },
      h('li', null, h('b', null, 'A light misses its cue: '), h('span', { class: 'll-muted' }, 'Limelight sends the reveal color again every 2 seconds for the first 10 seconds.')),
      h('li', null, h('b', null, 'The music hiccups: '), h('span', { class: 'll-muted' }, 'Reveal now on the remote fires the finale by hand.')))));

  // ------------------------------------------------------ card: preview
  const previewSegBox = h('div');
  const stageBox = h('div', { class: 'll-finale-stage' });
  const captionEl = h('div', { class: 'll-finale-cap', attrs: { 'aria-live': 'polite' } });
  rightCol.appendChild(h('section', { class: 'll-card ll-finale-card', attrs: { 'aria-label': 'Finale preview' } },
    h('h2', { class: 'll-h2' }, 'Finale preview'),
    previewSegBox, stageBox, captionEl));

  let segKey = '';
  function renderPreviewControls() {
    const show = showNow();
    if (!show) return;
    const key = `${show.reveal.a.name}|${show.reveal.b.name}`;
    if (key !== segKey) {
      segKey = key;
      clear(previewSegBox);
      previewSegBox.appendChild(segmented([
        { value: 'sealed', label: 'Sealed' },
        { value: 'a', label: show.reveal.a.name },
        { value: 'b', label: show.reveal.b.name },
      ], store.get().revealPreview, (v) => store.set({ revealPreview: v })));
    } else {
      const seg = previewSegBox.firstChild;
      if (seg && seg.setValue) seg.setValue(store.get().revealPreview);
    }
    const rp = store.get().revealPreview;
    const text = rp === 'sealed' ? 'Sealed. Previews and rehearsals use gold.'
      : `Preview: if the answer is ${rp === 'a' ? show.reveal.a.name : show.reveal.b.name}`;
    clear(captionEl);
    captionEl.appendChild(h('span', { class: 'll-swatch', style: { '--sw': '18px', background: ctx.revealColor() }, attrs: { 'aria-hidden': 'true' } }));
    captionEl.appendChild(h('span', null, text));
  }

  /** The moment the stage shows: a few seconds after the first reveal begins. */
  function previewStates() {
    const show = showNow();
    const list = show ? revealClips(show) : [];
    const total = show ? showDuration(show) : 0;
    let t = list.length ? list[0].clip.start + 4 : Math.max(0, total - 1);
    t = Math.max(0, Math.min(t, Math.max(0, total - 0.05)));
    return render.stateAt(show, t, { revealColor: ctx.revealColor() });
  }

  function placeholder() {
    return h('div', { class: 'll-finale-stage-ph' }, 'The room preview is not available yet.');
  }
  async function mountStage() {
    clear(stageBox);
    stageBox.appendChild(placeholder());
    let mod;
    try {
      mod = await import('./stage.js');
    } catch (e) {
      console.warn('Limelight: the stage preview could not load', e);
      return;
    }
    if (!alive || typeof mod.createStage !== 'function') return;
    const holder = h('div');
    clear(stageBox);
    stageBox.appendChild(holder);
    try {
      if (mod.styles) { stageStyle = h('style', null, mod.styles); root.appendChild(stageStyle); }
      stage = mod.createStage(holder, ctx, { getStates: previewStates });
    } catch (e) {
      console.warn('Limelight: the stage preview failed', e);
      stage = null;
      if (stageStyle) { stageStyle.remove(); stageStyle = null; }
      clear(stageBox);
      stageBox.appendChild(placeholder());
    }
  }

  // ------------------------------------------------------ card: where
  const whereBody = h('div', { class: 'll-col' });
  rightCol.appendChild(h('section', { class: 'll-card ll-finale-card', attrs: { 'aria-label': 'Where the reveal happens' } },
    h('h2', { class: 'll-h2' }, 'Where the reveal happens'), whereBody));

  function goTo(t, clip, track) {
    store.set({ t, sel: { clipIds: [clip.id], trackId: track.id } });
    ctx.navigate('studio');
  }
  function renderWhere() {
    const show = showNow();
    if (!show) return;
    clear(whereBody);
    const list = revealClips(show);
    if (!list.length) {
      whereBody.appendChild(h('div', { class: 'll-note ll-note--warn' }, icon('alert'),
        'Your timeline has no reveal yet. Add a Reveal clip on the Edit tab, or start from the rough cut.'));
      whereBody.appendChild(h('div', null,
        h('button', { type: 'button', class: 'll-btn', onClick: () => ctx.navigate('roughcut') }, 'Open the Rough cut tab')));
      return;
    }
    whereBody.appendChild(h('ul', { class: 'll-finale-list' }, list.map(({ clip, track }) => {
      const where = targetName(show, track.target);
      return h('li', null,
        h('span', { class: 'll-mono' }, fmtTime(clip.start)),
        h('span', { class: 'll-finale-what' }, where),
        h('button', {
          type: 'button', class: 'll-btn', attrs: { 'aria-label': `Go to the reveal on ${where} at ${fmtTime(clip.start)}` },
          onClick: () => goTo(clip.start, clip, track),
        }, 'Go to it'));
    })));
  }

  // ------------------------------------------------------ keep in sync
  function syncInputs() {
    const show = showNow();
    if (!show) return;
    const active = root.getRootNode().activeElement;
    for (const key of ['a', 'b']) {
      const input = answerInputs[key];
      if (active !== input && input.value !== show.reveal[key].name) input.value = show.reveal[key].name;
      answerPickers[key].setValue(show.reveal[key].color);
    }
    rehearsalPicker.setValue(show.reveal.rehearsalColor);
  }
  let modeKey = '';
  function onShow() {
    syncInputs();
    renderPreviewControls();
    renderWhere();
    // The steps only quote the two names, so leave them alone (and keep any selected link) otherwise.
    const show = showNow();
    const key = `${show.reveal.a.name}|${show.reveal.b.name}|${show.reveal.a.color}|${show.reveal.b.color}`;
    if (key !== modeKey) { modeKey = key; renderMode(); }
  }
  disposers.push(store.subscribe(onShow, ['show']));
  disposers.push(store.subscribe(renderPreviewControls, ['revealPreview']));

  renderMode();
  modeKey = (() => { const r = showNow().reveal; return `${r.a.name}|${r.b.name}|${r.a.color}|${r.b.color}`; })();
  renderStatus();
  renderPreviewControls();
  renderWhere();
  mountStage();
  refreshStatus();

  return {
    destroy() {
      alive = false;
      for (const d of disposers.splice(0)) { try { d(); } catch { /* ignore */ } }
      if (stage && stage.destroy) { try { stage.destroy(); } catch { /* ignore */ } }
      stage = null;
      if (stageStyle) stageStyle.remove();
    },
  };
}
