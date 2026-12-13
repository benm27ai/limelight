// Inspector: edits the selected clip or clips, or the show colors when nothing is selected.
// Not a routed view: the studio embeds it. See SPEC.md 6.7.

import { h, icon, clear, field, segmented, colorPicker, slider } from '../ui.js';
import {
  EFFECTS, findClip, showDuration, targetName, targetFixtureIds, fixtureById, locate, uid, RAINBOW_EVERY,
} from '../../core/model.js';
import { fmtTime, parseTime, barBeatAt, beatDur } from '../../core/time.js';
import { degraded } from '../../core/effects.js';
import {
  pickCall, pickLabel, pickOptions, pickValue, parsePickValue, markerWarnings,
} from '../../core/markers.js';

export const styles = `
.ll-insp {
  height: 100%; min-height: 0; overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain;
  display: flex; flex-direction: column; gap: 16px; padding: 14px;
  background: var(--ll-panel); border: none; border-radius: var(--ll-radius);
}
.ll-insp-head { display: flex; flex-direction: column; gap: 3px; }
.ll-insp-title { font-family: var(--ll-display); font-weight: 600; font-size: 21px; letter-spacing: -.02em; line-height: 1.2; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; }
.ll-insp-title .ll-chip { font-family: var(--ll-font); letter-spacing: 0; }
.ll-insp-range { font-size: 12.5px; color: var(--ll-text-3); font-variant-numeric: tabular-nums; }
.ll-insp-sec { display: flex; flex-direction: column; gap: 8px; }
.ll-insp-sectitle { font-size: 11.5px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: #C7C7CC; }
.ll-insp .ll-field { gap: 6px; }
.ll-insp .ll-label { font-size: 11.5px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: #C7C7CC; }
.ll-insp .ll-slider { min-height: 26px; }
.ll-insp .ll-insp-warns { gap: 6px; }
.ll-insp .ll-note { padding: 9px 12px; font-size: 13px; background: var(--ll-bg); }
.ll-insp .ll-note--warn { background: rgba(255,198,74,.1); }
.ll-insp .ll-input, .ll-insp .ll-select { min-height: 38px; background: var(--ll-bg); }
.ll-insp .ll-btn { min-height: 38px; }
.ll-insp .ll-slider { margin: -2px 0; }
.ll-insp .ll-seg { display: grid; grid-template-columns: repeat(auto-fit, minmax(72px, 1fr)); width: 100%; background: var(--ll-bg); }
.ll-insp .ll-seg-btn { padding: 0 8px; min-height: 32px; }
.ll-insp-two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.ll-insp-slide { display: grid; grid-template-columns: minmax(0, 1fr) 46px; align-items: center; gap: 10px; }
.ll-insp-pct { font-size: 13px; color: var(--ll-text-3); text-align: right; font-variant-numeric: tabular-nums; }
.ll-insp-time .ll-input { font-variant-numeric: tabular-nums; }
.ll-insp-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 2px; }
.ll-insp-actions .ll-btn { flex: 1 1 auto; padding: 0 12px; }
.ll-insp-look { display: flex; flex-wrap: wrap; gap: 8px; width: 100%; }
.ll-insp-look .ll-input { flex: 1 1 140px; }
.ll-insp-tips { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
.ll-insp-tips li { display: flex; gap: 10px; color: var(--ll-text-3); font-size: 12.5px; }
.ll-insp-tips .ll-icon { color: var(--ll-text-3); margin-top: 1px; }
.ll-insp-pal { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.ll-insp-pcell { position: relative; width: 36px; height: 36px; }
.ll-insp-pcolor { appearance: none; -webkit-appearance: none; width: 36px; height: 36px; padding: 0; border: 3px solid var(--ll-panel); border-radius: 50%; background: none; cursor: pointer; overflow: hidden; box-shadow: 0 0 0 1px var(--ll-line-strong); }
.ll-insp-pcolor::-webkit-color-swatch-wrapper { padding: 0; }
.ll-insp-pcolor::-webkit-color-swatch { border: none; border-radius: 50%; }
.ll-insp-pcolor::-moz-color-swatch { border: none; border-radius: 50%; }
.ll-insp-prem {
  position: absolute; top: -6px; right: -6px; width: 20px; height: 20px; padding: 0; display: grid; place-items: center;
  border-radius: 50%; border: none; background: #3A3A3F; color: var(--ll-text); cursor: pointer;
}
.ll-insp-prem:hover { background: var(--ll-bad); color: #0B0B0C; }
.ll-insp-prem { display: none; }
.ll-insp-pcell:hover .ll-insp-prem, .ll-insp-pcell:focus-within .ll-insp-prem { display: grid; }
@media (hover: none) { .ll-insp-prem { display: grid; } }
.ll-insp-padd { width: 36px; height: 36px; padding: 0; display: grid; place-items: center; border-radius: 50%; border: 1.5px dashed var(--ll-line-strong); background: transparent; color: var(--ll-text-2); cursor: pointer; }
.ll-insp-padd:hover { color: var(--ll-text); border-color: var(--ll-text-3); }
.ll-insp-padd[disabled] { opacity: .35; cursor: not-allowed; }
.ll-insp-warns { display: flex; flex-direction: column; gap: 8px; }
.ll-insp-warns .ll-note p { margin: 0; }
.ll-insp-pick { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 8px; }
.ll-insp-pick .ll-btn { padding: 0 12px; white-space: nowrap; }
`;

// What each effect lets you edit. c1/c2: color labels, b: [prop, label] brightness sliders.
const CAPS = {
  hold: { c1: 'Color', b: [['brightness', 'Brightness']] },
  fade: { c1: 'From', c2: 'To', b: [['brightness', 'From'], ['brightness2', 'To']] },
  pulse: { c1: 'Color', b: [['brightness', 'Peak'], ['brightness2', 'Rest']], every: 'beats' },
  twinkle: { c1: 'Color', b: [['brightness', 'Peak'], ['brightness2', 'Rest']], every: 'beats' },
  chase: { c1: 'From', c2: 'To', b: [['brightness', 'Lit'], ['brightness2', 'Others']], every: 'beats' },
  rainbow: { c1: 'Start color', b: [['brightness', 'Brightness']], every: 'rainbow', noReveal: true, spread: true },
  blackout: { b: [] },
  reveal: { b: [['brightness', 'Brightness']], sealed: true },
};

// Fade-out lengths in beats (bars of 4 beats). 0 = at once.
const FADE_OPTIONS = [
  { value: 0, end: 'Off at once', dark: 'At once' },
  { value: 1, end: 'Fade out over 1 beat', dark: 'Over 1 beat' },
  { value: 2, end: 'Fade out over 2 beats', dark: 'Over 2 beats' },
  { value: 4, end: 'Fade out over 1 bar', dark: 'Over 1 bar' },
  { value: 8, end: 'Fade out over 2 bars', dark: 'Over 2 bars' },
  { value: 16, end: 'Fade out over 4 bars', dark: 'Over 4 bars' },
];

// Rainbow: beats for one trip round the color wheel (bars of 4 beats).
const RAINBOW_OPTIONS = [
  { value: 4, label: 'Every bar' },
  { value: 8, label: 'Every 2 bars' },
  { value: 16, label: 'Every 4 bars' },
  { value: 32, label: 'Every 8 bars' },
  { value: 64, label: 'Every 16 bars' },
];

const EVERY_OPTIONS = [
  { value: 0.5, label: 'Twice a beat' },
  { value: 1, label: 'Every beat' },
  { value: 2, label: 'Every 2 beats' },
  { value: 4, label: 'Every bar' },
];

const MIN_DUR = 0.2;
const EPS = 1e-6;

/** Caps shared by every effect in the list. A single effect gives its own caps. */
function capsFor(effects) {
  const uniq = [...new Set(effects)];
  if (uniq.length === 1) return CAPS[uniq[0]] || CAPS.hold;
  const all = (fn) => uniq.every((e) => fn(CAPS[e] || {}));
  const everyKinds = new Set(uniq.map((e) => (CAPS[e] || {}).every || null));
  return {
    c1: all((c) => c.c1) ? 'Color' : null,
    b: all((c) => c.b && c.b.length) ? [['brightness', 'Brightness']] : [],
    every: everyKinds.size === 1 ? [...everyKinds][0] : null,
    noReveal: uniq.some((e) => (CAPS[e] || {}).noReveal),
  };
}

const pct = (v) => `${Math.round((Number.isFinite(v) ? v : 0) * 100)}%`;

export function createInspector(root, ctx) {
  const { store } = ctx;
  const el = h('div', { class: 'll-insp', dataset: { testid: 'inspector' } });
  root.appendChild(el);

  let alive = true;
  let lastKey = null;
  let lastIds = '';
  let syncs = [];
  let looking = null; // { name } while the "Save as look" form is open

  const activeEl = () => {
    const r = el.getRootNode();
    return r && r.activeElement ? r.activeElement : null;
  };
  const isFocused = (node) => {
    const a = activeEl();
    return !!a && (a === node || node.contains(a));
  };

  // ---------------------------------------------------------- selection
  function selection() {
    const st = store.get();
    if (!st.show) return [];
    const out = [];
    for (const id of st.sel.clipIds) {
      const f = findClip(st.show, id);
      if (f) out.push(f);
    }
    return out;
  }

  function selectedMarker() {
    const st = store.get();
    if (!st.show || !st.sel.markerId) return null;
    return (st.show.markers || []).find((m) => m.id === st.sel.markerId) || null;
  }

  function structKey(sel) {
    const st = store.get();
    if (!st.show) return 'none';
    const mk = selectedMarker();
    if (mk) return JSON.stringify(['marker', mk.id, mk.kind, st.show.reveal.a.name, st.show.reveal.b.name]);
    if (!sel.length) return `empty|${st.show.palette.length}`;
    const effects = sel.map((s) => s.clip.effect);
    return JSON.stringify([
      sel.map((s) => s.clip.id), effects, sel[0].track.id, sel.length === 1 ? sel[0].track.target : null,
      st.show.palette.join(','),
    ]);
  }

  // --------------------------------------------------------- live edits
  // Slider and colour drags: the first change of a drag is one undo step (it keeps the state from
  // before the drag); every later change of the same drag skips history. end() closes the drag.
  function liveEditor(label) {
    let open = false;
    return {
      reset() { open = false; },
      end() { open = false; },
      input(apply) {
        store.update(apply, open ? { undo: false } : { label });
        open = true;
      },
    };
  }

  function editClips(ids, label, fn, opts = {}) {
    store.update((d) => {
      for (const id of ids) {
        const f = findClip(d, id);
        if (f) fn(f.clip, f.track, d);
      }
    }, { label, ...opts });
  }

  // -------------------------------------------------------------- build
  function focusKey() {
    const a = activeEl();
    if (!a || !el.contains(a)) return null;
    const holder = a.closest('[data-k]');
    return holder ? holder.dataset.k : null;
  }

  function restoreFocus(key) {
    if (!key) return;
    const holder = el.querySelector(`[data-k="${key}"]`);
    if (!holder) return;
    const target = holder.matches('input,select,button,textarea') ? holder
      : holder.querySelector('button.is-on, input, select, button');
    if (target) target.focus({ preventScroll: true });
  }

  function runSyncs() {
    for (const fn of syncs) { try { fn(); } catch (e) { console.warn(e); } }
  }

  function build() {
    const key = focusKey();
    const scroll = el.scrollTop;
    clear(el);
    syncs = [];
    const st = store.get();
    if (!st.show) return;
    const sel = selection();
    const mk = selectedMarker();
    if (mk) markerView(mk.id);
    else if (!sel.length) emptyView(st.show);
    else clipView(sel);
    runSyncs();
    el.scrollTop = scroll;
    restoreFocus(key);
  }

  // ----------------------------------------------------- nothing selected
  function emptyView(show) {
    const live = liveEditor('Change show color');
    const row = h('div', { class: 'll-insp-pal', dataset: { k: 'palette' } });
    const inputs = [];
    show.palette.forEach((color, i) => {
      const input = h('input', {
        type: 'color', class: 'll-insp-pcolor', value: color, title: `Show color ${i + 1}`,
        attrs: { 'aria-label': `Show color ${i + 1}` },
        onPointerdown: () => live.reset(),
        onInput: (e) => { const v = e.target.value.toUpperCase(); live.input((d) => { d.palette[i] = v; }); },
        onChange: () => live.end(),
      });
      inputs.push(input);
      const cell = h('div', { class: 'll-insp-pcell' }, input);
      if (show.palette.length > 2) {
        cell.appendChild(h('button', {
          type: 'button', class: 'll-insp-prem', title: 'Remove color', attrs: { 'aria-label': `Remove show color ${i + 1}` },
          onClick: () => store.update((d) => { d.palette.splice(i, 1); }, { label: 'Remove show color' }),
        }, icon('close', 11)));
      }
      row.appendChild(cell);
    });
    row.appendChild(h('button', {
      type: 'button', class: 'll-insp-padd', disabled: show.palette.length >= 8, title: 'Add a color',
      attrs: { 'aria-label': 'Add a show color' },
      onClick: () => store.update((d) => { if (d.palette.length < 8) d.palette.push('#FFFFFF'); }, { label: 'Add show color' }),
    }, icon('plus', 16)));
    el.appendChild(h('div', { class: 'll-insp-sec' },
      h('h3', { class: 'll-insp-sectitle' }, 'Colours in this show'),
      row,
      h('p', { class: 'll-hint' }, 'Offered whenever you pick a colour for a clip. Between 2 and 8.')));

    const tips = [
      ['plus', 'Double-click a light’s row to add a clip.'],
      ['bolt', 'Double-click the Home Assistant row to run a scene, a light effect or a TV video at that moment.'],
      ['play', 'Press Space to play and pause.'],
    ];
    el.appendChild(h('ul', { class: 'll-insp-tips' }, tips.map(([ic, text]) => h('li', null, icon(ic, 14), h('span', null, text)))));
    syncs.push(() => {
      const pal = store.get().show.palette;
      inputs.forEach((inp, i) => { if (pal[i] && !isFocused(inp)) inp.value = pal[i]; });
    });
  }

  // ------------------------------------------------------- clip controls
  function clipView(sel) {
    const st = store.get();
    const show = st.show;
    const ids = sel.map((s) => s.clip.id);
    const multi = sel.length > 1;
    const effects = sel.map((s) => s.clip.effect);
    const uniform = new Set(effects).size === 1 ? effects[0] : null;
    const caps = capsFor(effects);
    const first = () => {
      const f = findClip(store.get().show, ids[0]);
      return f ? f.clip : sel[0].clip;
    };
    const effectName = (id) => EFFECTS.find((e) => e.id === id)?.name ?? id;

    // heading
    const head = h('div', { class: 'll-insp-head' });
    if (multi) {
      head.appendChild(h('h2', { class: 'll-insp-title' }, `${sel.length} clips`));
    } else {
      const { track } = sel[0];
      const rangeEl = h('div', { class: 'll-insp-range' });
      head.appendChild(h('h2', { class: 'll-insp-title' },
        h('span', { dataset: { role: 'title' } }, effectName(uniform)),
        h('span', { class: 'll-chip' }, targetName(show, track.target))));
      head.appendChild(rangeEl);
      syncs.push(() => {
        const f = findClip(store.get().show, ids[0]);
        if (!f) return;
        const c = f.clip;
        const loc = locate(store.get().show, c.start);
        let bars = '';
        if (loc.segment) {
          const n = c.dur / (beatDur(loc.segment) * (loc.segment.beatsPerBar || 4));
          const r = Math.round(n * 10) / 10;
          bars = `, ${r} ${r === 1 ? 'bar' : 'bars'}`;
        }
        rangeEl.textContent = `${fmtTime(c.start)} to ${fmtTime(c.start + c.dur)}${bars}`;
        head.querySelector('[data-role=title]').textContent = effectName(c.effect);
      });
    }
    el.appendChild(head);

    const body = h('div', { class: 'll-insp-sec' });
    el.appendChild(body);

    // name (single only)
    if (!multi) {
      const input = h('input', {
        type: 'text', class: 'll-input', maxLength: 40, placeholder: 'Optional, shown on the clip', value: first().name || '',
        dataset: { k: 'name' },
        onChange: (e) => {
          const v = e.target.value.trim();
          editClips(ids, 'Rename clip', (c) => { if (v) c.name = v; else delete c.name; });
          e.target.value = first().name || '';
        },
      });
      input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { input.value = first().name || ''; input.blur(); } });
      body.appendChild(field('Name', input));
      syncs.push(() => { if (!isFocused(input)) input.value = first().name || ''; });
    }

    // effect
    const seg = segmented(EFFECTS.map((e) => ({ value: e.id, label: e.name })), uniform || undefined,
      (v) => editClips(ids, 'Change effect', (c) => {
        c.effect = v;
        // the rainbow goes round over bars; the other rhythms are a beat or so
        if (v === 'rainbow' && !(c.every >= 4)) c.every = RAINBOW_EVERY;
        else if (v !== 'rainbow' && c.every > 4) c.every = 1;
      }));
    seg.dataset.k = 'effect';
    body.appendChild(field('Effect', seg));
    syncs.push(() => { const e = new Set(ids.map((id) => findClip(store.get().show, id)?.clip.effect)); seg.setValue(e.size === 1 ? [...e][0] : undefined); });

    // colors
    const colorField = (label, prop) => {
      const live = liveEditor(`Change ${label.toLowerCase()} color`);
      let viaClick = false;
      const apply = (v) => (d) => {
        for (const id of ids) { const f = findClip(d, id); if (f) f.clip[prop] = v; }
      };
      const picker = colorPicker(first()[prop], show.palette, (c) => {
        live.input(apply(c));
        if (viaClick) live.end();
      }, { allowReveal: !caps.noReveal });
      picker.addEventListener('click', () => { viaClick = true; setTimeout(() => { viaClick = false; }, 0); }, true);
      picker.addEventListener('change', () => live.end());
      picker.dataset.k = `color-${prop}`;
      syncs.push(() => { if (!isFocused(picker)) picker.setValue(first()[prop]); });
      body.appendChild(field(label, picker));
    };
    if (caps.sealed && uniform) {
      body.appendChild(h('div', { class: 'll-note ll-note--sealed' }, icon('lock', 16),
        h('span', null, 'Uses the sealed color. Rehearsals show it in gold.')));
    }
    if (caps.c1) colorField(caps.c1, 'color');
    if (caps.c2) colorField(caps.c2, 'color2');

    // brightness
    const sliderField = (label, prop) => {
      const live = liveEditor(`Change ${label.toLowerCase()} brightness`);
      const out = h('span', { class: 'll-insp-pct' }, pct(first()[prop]));
      const apply = (v) => (d) => {
        for (const id of ids) { const f = findClip(d, id); if (f) f.clip[prop] = v; }
      };
      const input = slider(first()[prop], { min: 0, max: 1, step: 0.01 }, (v) => {
        out.textContent = pct(v);
        live.input(apply(v));
      });
      input.dataset.k = `bri-${prop}`;
      input.setAttribute('aria-valuetext', pct(first()[prop]));
      input.addEventListener('pointerdown', () => live.reset());
      input.addEventListener('change', () => {
        const v = Number(input.value);
        out.textContent = pct(v);
        input.setAttribute('aria-valuetext', pct(v));
        live.end();
      });
      syncs.push(() => {
        const v = first()[prop];
        out.textContent = pct(v);
        if (!isFocused(input)) input.value = v;
      });
      const text = caps.b.length > 1 ? `Brightness: ${label}` : 'Brightness';
      body.appendChild(field(text, h('div', { class: 'll-insp-slide' }, input, out)));
    };
    for (const [prop, label] of caps.b) sliderField(label, prop);

    // rhythm
    if (caps.every) {
      const rainbow = caps.every === 'rainbow';
      const options = (rainbow ? RAINBOW_OPTIONS : EVERY_OPTIONS).slice();
      const cur = Number(first().every);
      if (!options.some((o) => o.value === cur)) options.push({ value: cur, label: `Every ${cur} beats` });
      const sel2 = h('select', {
        class: 'll-select', dataset: { k: 'every' },
        onChange: (e) => { const v = Number(e.target.value); editClips(ids, rainbow ? 'Change rainbow speed' : 'Change rhythm', (c) => { c.every = v; }); },
      }, options.map((o) => h('option', { value: String(o.value) }, o.label)));
      sel2.value = String(cur);
      body.appendChild(field(rainbow ? 'Once round the rainbow' : 'Rhythm', sel2));
      syncs.push(() => { if (!isFocused(sel2)) sel2.value = String(first().every); });
    }

    // rainbow on a group: one color for all, or spread round the wheel
    if (caps.spread && uniform === 'rainbow' && sel.every((x) => x.track.target.type === 'group')) {
      const spreadSeg = segmented([
        { value: false, label: 'All the same' },
        { value: true, label: 'Spread out' },
      ], !!first().spread, (v) => editClips(ids, 'Change rainbow spread', (c) => { c.spread = v; }));
      spreadSeg.dataset.k = 'spread';
      body.appendChild(field('Colors across the group', spreadSeg));
      syncs.push(() => spreadSeg.setValue(!!first().spread));
    }
    if (uniform === 'rainbow') {
      body.appendChild(h('p', { class: 'll-hint' }, 'Each light glides from color to color on its own between steps, so it stays smooth.'));
    }

    // fade out: Blackout fades to dark; anything else fades out when it ends
    const allBlackout = effects.every((e) => e === 'blackout');
    const noBlackout = effects.every((e) => e !== 'blackout');
    if (allBlackout || noBlackout) {
      const curFade = Number(first().fadeOut) || 0;
      const fadeOpts = FADE_OPTIONS.slice();
      if (!fadeOpts.some((o) => o.value === curFade)) fadeOpts.push({ value: curFade, end: `Fade out over ${curFade} beats`, dark: `Over ${curFade} beats` });
      const fadeSel = h('select', {
        class: 'll-select', dataset: { k: 'fadeOut' },
        onChange: (e) => { const v = Number(e.target.value); editClips(ids, allBlackout ? 'Change fade to dark' : 'Change fade out', (c) => { c.fadeOut = v; }); },
      }, fadeOpts.map((o) => h('option', { value: String(o.value) }, allBlackout ? o.dark : o.end)));
      fadeSel.value = String(curFade);
      body.appendChild(field(allBlackout ? 'Go dark' : 'When it ends', fadeSel,
        allBlackout ? 'Fades from whatever the light was showing.' : 'Only when nothing comes next on this light.'));
      syncs.push(() => { if (!isFocused(fadeSel)) fadeSel.value = String(Number(first().fadeOut) || 0); });
    }

    // timing, warnings (single only)
    if (!multi) {
      timingSection(body, sel[0], ids);
      warningsSection(body, ids);
    }

    // actions
    const actions = h('div', { class: 'll-insp-actions', dataset: { k: 'actions' } });
    el.appendChild(actions);
    const renderActions = () => {
      clear(actions);
      if (looking && !multi) {
        const input = h('input', {
          type: 'text', class: 'll-input', maxLength: 40, placeholder: 'Name this look', value: looking.name,
          attrs: { 'aria-label': 'Look name' },
          onInput: (e) => { looking.name = e.target.value; },
        });
        const save = () => saveAsLook(looking.name);
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); save(); }
          else if (e.key === 'Escape') { e.preventDefault(); looking = null; renderActions(); }
        });
        actions.appendChild(h('div', { class: 'll-insp-look' }, input,
          h('button', { type: 'button', class: 'll-btn ll-btn--primary', onClick: save }, icon('check', 16), 'Save'),
          h('button', { type: 'button', class: 'll-btn ll-btn--ghost', onClick: () => { looking = null; renderActions(); } }, 'Cancel')));
        input.focus({ preventScroll: true });
        return;
      }
      if (!multi) {
        actions.appendChild(h('button', {
          type: 'button', class: 'll-btn', dataset: { act: 'look' },
          onClick: () => { looking = { name: '' }; renderActions(); },
        }, icon('bolt', 16), 'Save as look'));
        actions.appendChild(h('button', { type: 'button', class: 'll-btn', dataset: { act: 'duplicate' }, onClick: () => duplicate(ids[0]) }, icon('copy', 16), 'Duplicate'));
      }
      actions.appendChild(h('button', { type: 'button', class: 'll-btn ll-btn--danger', dataset: { act: 'delete' }, onClick: () => remove(ids) }, icon('trash', 16), 'Delete'));
    };
    renderActions();
  }

  // ------------------------------------------------------------ markers
  function markerView(markerId) {
    const show = store.get().show;
    const states = ctx.api?.getStates?.() || {};
    const groups = pickOptions(states, show);
    const live = () => (store.get().show.markers || []).find((m) => m.id === markerId) || null;
    const editMarker = (label, fn) => store.update((d) => {
      const m = (d.markers || []).find((x) => x.id === markerId);
      if (m) fn(m);
    }, { label });
    const m = live();
    if (!m) return;

    const rangeEl = h('div', { class: 'll-insp-range' });
    el.appendChild(h('div', { class: 'll-insp-head' },
      h('h2', { class: 'll-insp-title' }, m.kind === 'reveal' ? 'Reveal marker' : 'Home Assistant marker'),
      rangeEl));
    const body = h('div', { class: 'll-insp-sec' });
    el.appendChild(body);

    const name = h('input', {
      type: 'text', class: 'll-input', maxLength: 40, placeholder: 'Optional, shown on the timeline', value: m.name || '',
      dataset: { k: 'mk-name' },
      onChange: (e) => { const v = e.target.value.trim(); editMarker('Rename marker', (x) => { x.name = v; }); },
    });
    body.appendChild(field('Name', name));

    body.appendChild(field('What it does', segmented([
      { value: 'run', label: 'Run something' },
      { value: 'reveal', label: 'Reveal' },
    ], m.kind, (v) => editMarker('Change marker', (x) => { x.kind = v; }))));

    const tryPick = async (pick) => {
      const call = pickCall(pick, store.get().show);
      if (!call) return;
      const [domain, service] = call.service.split('.');
      try {
        await ctx.api.callService(domain, service, { ...call.data, entity_id: call.entity_ids });
        ctx.toast(`Ran ${pickLabel(pick, states, store.get().show)}.`, 'ok');
      } catch (e) {
        ctx.toast((e && e.message) || 'Home Assistant could not run that.', 'error');
      }
    };

    const pickField = (label, key, emptyLabel) => {
      const select = h('select', {
        class: 'll-select', dataset: { k: `mk-${key}` },
        onChange: (e) => editMarker('Choose what runs', (x) => { x[key] = parsePickValue(e.target.value); }),
      }, h('option', { value: '' }, emptyLabel));
      for (const g of groups) {
        select.appendChild(h('optgroup', { label: g.label }, g.options.map((o) => h('option', { value: o.value }, o.label))));
      }
      const current = pickValue(m[key]);
      if (current && !groups.some((g) => g.options.some((o) => o.value === current))) {
        select.appendChild(h('option', { value: current }, `${pickLabel(m[key], states, show)} (not found)`));
      }
      select.value = current;
      const tryBtn = h('button', {
        type: 'button', class: 'll-btn', title: 'Run it on your devices now',
        disabled: !pickCall(m[key], show), onClick: () => tryPick(live()?.[key]),
      }, icon('play', 16), 'Try it now');
      syncs.push(() => {
        const x = live();
        if (!x) return;
        if (!isFocused(select)) select.value = pickValue(x[key]);
        tryBtn.disabled = !pickCall(x[key], store.get().show);
      });
      return h('div', { class: 'll-insp-pick' }, field(label, select), tryBtn);
    };

    if (m.kind === 'reveal') {
      body.appendChild(h('p', { class: 'll-hint' },
        'At showtime Limelight runs the one that matches the sealed answer. Nobody sees which until it happens.'));
      body.appendChild(pickField(`If it is ${show.reveal.a.name}`, 'a', 'Choose...'));
      body.appendChild(pickField(`If it is ${show.reveal.b.name}`, 'b', 'Choose...'));
      body.appendChild(pickField('In rehearsals', 'rehearsal', 'Nothing'));
      body.appendChild(h('p', { class: 'll-hint' },
        'It runs once. Try it now runs the one you click, so checking both gives nothing away.'));
    } else {
      body.appendChild(pickField('Runs', 'run', 'Choose...'));
      if (!groups.length) {
        body.appendChild(h('p', { class: 'll-hint' }, 'No scenes, scripts, automations or light effects found in Home Assistant.'));
      }
    }
    if (!show.screen?.player) {
      body.appendChild(h('p', { class: 'll-hint' }, 'To play videos on the TV from here, pick your TV on the TV page.'));
    }

    const atIn = h('input', { type: 'text', class: 'll-input', inputMode: 'decimal', autocomplete: 'off', dataset: { k: 'mk-at' } });
    const setAt = () => { const x = live(); if (x) atIn.value = fmtTime(x.t); };
    atIn.addEventListener('change', () => {
      const v = parseTime(atIn.value);
      const x = live();
      if (x && Number.isFinite(v)) {
        const t = Math.min(Math.max(v, 0), showDuration(store.get().show));
        if (Math.abs(t - x.t) > EPS) editMarker('Move marker', (y) => { y.t = t; });
      }
      setAt();
    });
    atIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); atIn.blur(); } else if (e.key === 'Escape') { setAt(); atIn.blur(); }
    });
    body.appendChild(h('div', { class: 'll-insp-sec ll-insp-time' }, field('At', atIn)));
    setAt();

    const warns = h('div', { class: 'll-insp-warns' });
    body.appendChild(warns);
    syncs.push(() => {
      const x = live();
      if (!x) return;
      const bb = barBeatAt(store.get().show, x.t);
      rangeEl.textContent = `At ${fmtTime(x.t)}${store.get().show.segments.length ? `, bar ${bb.bar}, beat ${bb.beat}` : ''}`;
      if (!isFocused(atIn)) atIn.value = fmtTime(x.t);
      if (!isFocused(name)) name.value = x.name || '';
      clear(warns);
      const list = markerWarnings(store.get().show, ctx.api?.getStates?.() || null).filter((w) => w.markerId === markerId);
      if (list.length) {
        warns.appendChild(h('div', { class: `ll-note ll-note--warn` }, icon('alert', 16),
          h('div', null, list.map((w) => h('p', null, w.message)))));
      }
    });

    el.appendChild(h('div', { class: 'll-insp-actions', dataset: { k: 'actions' } },
      h('button', {
        type: 'button', class: 'll-btn ll-btn--danger', dataset: { act: 'delete' },
        onClick: () => {
          store.update((d) => { d.markers = (d.markers || []).filter((x) => x.id !== markerId); }, { label: 'Delete marker' });
          store.set({ sel: { clipIds: [], trackId: null, markerId: null } });
        },
      }, icon('trash', 16), 'Delete')));
  }

  // ------------------------------------------------------------- timing
  function neighbours(show, track, clip) {
    const total = showDuration(show) || Infinity;
    let prevEnd = 0;
    let nextStart = total;
    for (const o of track.clips) {
      if (o.id === clip.id) continue;
      if (o.start < clip.start) prevEnd = Math.max(prevEnd, o.start + o.dur);
      else nextStart = Math.min(nextStart, o.start);
    }
    return { prevEnd, nextStart, total };
  }

  function timingSection(body, sel0, ids) {
    const id = ids[0];
    const live = () => findClip(store.get().show, id);
    const startIn = h('input', { type: 'text', class: 'll-input', inputMode: 'decimal', autocomplete: 'off', dataset: { k: 'start' } });
    const lenIn = h('input', { type: 'text', class: 'll-input', inputMode: 'decimal', autocomplete: 'off', dataset: { k: 'length' } });
    const barLine = h('div', { class: 'll-hint' });
    const paint = () => {
      const f = live();
      if (!f) return;
      if (!isFocused(startIn)) startIn.value = fmtTime(f.clip.start);
      if (!isFocused(lenIn)) lenIn.value = fmtTime(f.clip.dur);
      const bb = barBeatAt(store.get().show, f.clip.start);
      barLine.textContent = store.get().show.segments.length ? `Starts at bar ${bb.bar}, beat ${bb.beat}.` : '';
    };
    const forceValues = () => {
      const f = live();
      if (!f) return;
      startIn.value = fmtTime(f.clip.start);
      lenIn.value = fmtTime(f.clip.dur);
    };
    const bind = (input, which) => {
      input.addEventListener('change', () => {
        const v = parseTime(input.value);
        const f = live();
        if (!f || !Number.isFinite(v)) { forceValues(); return; }
        const { prevEnd, nextStart, total } = neighbours(store.get().show, f.track, f.clip);
        if (which === 'start') {
          const start = Math.min(Math.max(v, prevEnd), Math.max(prevEnd, nextStart - f.clip.dur));
          if (Math.abs(start - f.clip.start) > EPS) editClips(ids, 'Move clip', (c) => { c.start = start; });
        } else {
          const dur = Math.min(Math.max(v, MIN_DUR), Math.max(MIN_DUR, Math.min(nextStart, total) - f.clip.start));
          if (Math.abs(dur - f.clip.dur) > EPS) editClips(ids, 'Resize clip', (c) => { c.dur = dur; });
        }
        forceValues();
      });
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
        else if (e.key === 'Escape') { forceValues(); input.blur(); }
      });
    };
    bind(startIn, 'start');
    bind(lenIn, 'length');
    body.appendChild(h('div', { class: 'll-insp-sec ll-insp-time' },
      h('div', { class: 'll-insp-two' }, field('Start', startIn), field('Length', lenIn)),
      barLine));
    forceValues();
    syncs.push(paint);
  }

  // ----------------------------------------------------------- warnings
  function warningsSection(body, ids) {
    const box = h('div', { class: 'll-insp-warns' });
    body.appendChild(box);
    const paint = () => {
      const show = store.get().show;
      const f = findClip(show, ids[0]);
      clear(box);
      if (!f) return;
      const fixtureIds = targetFixtureIds(show, f.track.target);
      const seen = new Set();
      const fadeOnLight = f.clip.effect === 'fade';
      fixtureIds.forEach((fid, i) => {
        const fx = fixtureById(show, fid);
        if (!fx) return;
        let msg = null;
        try {
          msg = degraded(f.clip, {
            show, fixtureId: fid, fixtureIndex: i, fixtureCount: fixtureIds.length, speed: fx.speed, revealColor: ctx.revealColor?.(),
          });
        } catch { msg = null; }
        if (msg) seen.add(msg);
        if (f.clip.effect === 'rainbow' && (fx.kind === 'white' || fx.kind === 'switch')) {
          seen.add(`${fx.name} cannot show colors, so the rainbow will just stay on.`);
        }
      });
      if (seen.size) {
        box.appendChild(h('div', { class: 'll-note ll-note--warn' }, icon('alert', 16),
          h('div', null, [...seen].map((m) => h('p', null, m)))));
      }
      if (fadeOnLight) {
        box.appendChild(h('p', { class: 'll-hint' }, 'The light runs this fade on its own. Limelight sends one command and the light does the rest, so it stays smooth.'));
      }
    };
    paint();
    syncs.push(paint);
  }

  // ------------------------------------------------------------ actions
  function saveAsLook(name) {
    const f = findClip(store.get().show, selection()[0]?.clip.id);
    const nm = String(name || '').trim();
    if (!f) return;
    if (!nm) { ctx.toast('Give the look a name first.', 'warn'); return; }
    const c = f.clip;
    store.update((d) => {
      d.looks.push({
        id: uid('lk'), name: nm, effect: c.effect, color: c.color, color2: c.color2,
        brightness: c.brightness, brightness2: c.brightness2, every: c.every, spread: !!c.spread, fadeOut: Number(c.fadeOut) || 0,
      });
    }, { label: 'Save look' });
    looking = null;
    ctx.toast('Look saved.', 'ok');
    build();
  }

  function duplicate(id) {
    const show = store.get().show;
    const f = findClip(show, id);
    if (!f) return;
    const { clip, track } = f;
    const total = showDuration(show) || Infinity;
    // the original counts as taken space too, so a copy never lands on top of it
    const others = track.clips.slice().sort((a, b) => a.start - b.start);
    const place = (from) => {
      let cand = from;
      for (const o of others) {
        if (cand < o.start + o.dur - EPS && cand + clip.dur > o.start + EPS) cand = o.start + o.dur;
      }
      return cand + clip.dur <= total + EPS ? cand : null;
    };
    const start = place(clip.start + clip.dur) ?? place(0);
    if (start == null) { ctx.toast('There is no free space for a copy on this track.', 'warn'); return; }
    const copy = { ...structuredClone(clip), id: uid('cl'), start };
    store.update((d) => {
      const tr = d.tracks.find((t) => t.id === track.id);
      if (!tr) return;
      tr.clips.push(copy);
      tr.clips.sort((a, b) => a.start - b.start);
    }, { label: 'Duplicate clip' });
    store.set({ sel: { clipIds: [copy.id], trackId: track.id } });
  }

  function remove(ids) {
    store.update((d) => {
      for (const tr of d.tracks) tr.clips = tr.clips.filter((c) => !ids.includes(c.id));
    }, { label: ids.length > 1 ? 'Delete clips' : 'Delete clip' });
    store.set({ sel: { clipIds: [], trackId: null } });
  }

  // -------------------------------------------------------------- store
  function onChange() {
    if (!alive) return;
    const sel = selection();
    const key = structKey(sel);
    if (key !== lastKey) {
      const ids = sel.map((s) => s.clip.id).join(',');
      if (ids !== lastIds) looking = null;
      lastIds = ids;
      lastKey = key;
      build();
    } else {
      runSyncs();
    }
  }

  const unsub = store.subscribe(onChange, ['show', 'sel', 'revealPreview']);
  lastKey = structKey(selection());
  lastIds = selection().map((s) => s.clip.id).join(',');
  build();

  return {
    destroy() {
      alive = false;
      unsub();
      el.remove();
    },
  };
}
