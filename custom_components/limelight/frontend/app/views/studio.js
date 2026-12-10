// The Edit screen ("studio"): stage preview, inspector, transport bar, looks and the timeline.

import { h, icon, clear, segmented } from '../ui.js';
import { showDuration } from '../../core/model.js';
import { markerWarnings } from '../../core/markers.js';
import { createInspector, styles as inspectorStyles } from './inspector.js';
import { fmtTime, fmtClock, barBeatAt, sectionAt } from '../../core/time.js';
import { scaleHex } from '../../core/color.js';

export const meta = { id: 'studio', title: 'Edit' };

const ownStyles = `
.ll-studio {
  container-type: size; container-name: llstudio;
  display: flex; flex-direction: column; height: 100%; min-height: 0; min-width: 0;
  overflow-x: hidden; overflow-y: auto;
}
.ll-studio-in { flex: 1 0 auto; display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 10px 14px 10px; }
.ll-studio-in > * { flex: none; }
.ll-studio-top { display: flex; flex-wrap: wrap; gap: 12px; flex: none; min-height: 260px; min-width: 0; }
.ll-studio-stage { flex: 1 1 300px; overflow: hidden; display: flex; flex-direction: column; gap: 10px; min-width: 0; min-height: 0; padding: 12px 14px; background: var(--ll-panel); border: 1px solid var(--ll-line); border-radius: var(--ll-radius); }
.ll-studio-stagehead { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; }
.ll-studio-stagehead h2 { font-family: var(--ll-display); font-weight: 700; font-size: 17px; }
.ll-studio-moment { font-family: var(--ll-mono); font-size: 13px; color: var(--ll-text-2); white-space: nowrap; }
.ll-studio-stagehead .ll-seg { margin-left: auto; }
.ll-studio-stagehead .ll-seg-btn { min-height: 30px; padding: 0 12px; }
.ll-studio-stagebox { flex: 1; min-height: 120px; min-width: 0; position: relative; overflow: hidden; border-radius: 10px; }
.ll-studio-stagebox > .ll-stage { position: absolute; inset: 0; width: auto; height: auto; min-height: 0; max-height: none; aspect-ratio: auto !important; }
.ll-studio-ph { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; min-height: 120px; border: 1px dashed var(--ll-line-strong); border-radius: 10px; color: var(--ll-text-3); font-size: 13px; text-align: center; padding: 12px; background: #101118; }
.ll-studio-insp { flex: 0 0 340px; max-height: 420px; overflow: hidden; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.ll-studio-insphead { display: none; }
.ll-studio-inspbox { flex: 1; min-height: 0; }
.ll-studio-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; padding: 8px 14px; background: var(--ll-panel); border: 1px solid var(--ll-line); border-radius: var(--ll-radius); }
.ll-studio-play { width: 48px; height: 48px; padding: 0; border-radius: 50%; flex: none; }
.ll-studio-time { font-size: 17px; white-space: nowrap; }
.ll-studio-time .ll-studio-of { color: var(--ll-text-3); font-size: 14px; }
.ll-studio-ctl { display: inline-flex; align-items: center; gap: 8px; }
.ll-studio-ctl .ll-seg-btn { min-height: 34px; padding: 0 12px; }
.ll-studio-zoom { display: inline-flex; align-items: center; gap: 4px; }
.ll-studio-health { margin-left: auto; min-height: 34px; padding: 0 12px; cursor: pointer; font: inherit; font-size: 13px; }
.ll-studio-health:hover { border-color: #50546a; color: var(--ll-text); }
.ll-studio-health .ll-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ll-ok); }
.ll-studio-health[data-state="warn"] .ll-dot { background: var(--ll-warn); }
.ll-studio-health[data-state="warn"] { color: var(--ll-warn); border-color: rgba(255,198,74,.4); background: rgba(255,198,74,.08); }
.ll-studio-looks { display: flex; align-items: center; gap: 8px 16px; min-width: 0; }
.ll-studio-lookshead { flex: none; max-width: 230px; display: flex; flex-direction: column; }
.ll-studio-lookshead .ll-label { color: var(--ll-text); font-weight: 700; font-family: var(--ll-display); font-size: 15px; }
.ll-studio-lookshead .ll-hint { font-size: 12px; line-height: 1.3; }
.ll-studio-lookrow { flex: 1; min-width: 0; display: flex; gap: 8px; overflow-x: auto; overflow-y: hidden; padding: 8px 6px 6px; -webkit-overflow-scrolling: touch; }
.ll-studio-lookempty { color: var(--ll-text-3); font-size: 13px; }
.ll-studio-look { position: relative; flex: none; display: inline-flex; align-items: center; }
.ll-studio-lookbtn {
  display: inline-flex; align-items: center; gap: 8px; min-height: 38px; padding: 0 12px 0 8px; cursor: grab; white-space: nowrap;
  background: var(--ll-raised); border: 1px solid var(--ll-line-strong); border-radius: 999px; color: var(--ll-text); font-weight: 500; font-size: 14px;
  transition: background .12s, border-color .12s;
}
.ll-studio-lookbtn:hover { background: #262a38; border-color: #50546a; }
.ll-studio-lookbtn:active { cursor: grabbing; }
.ll-studio-lookx {
  position: absolute; top: -5px; right: -5px; width: 22px; height: 22px; padding: 0; display: none; place-items: center;
  border-radius: 50%; border: 1px solid var(--ll-line-strong); background: var(--ll-panel); color: var(--ll-text-2); cursor: pointer;
}
.ll-studio-lookx:hover { color: var(--ll-bad); border-color: var(--ll-bad); }
.ll-studio-look:hover .ll-studio-lookx, .ll-studio-look:focus-within .ll-studio-lookx { display: grid; }
@media (hover: none) { .ll-studio-lookx { display: grid; } }
.ll-studio-sw { width: 28px; height: 18px; border-radius: 5px; border: 1px solid rgba(255,255,255,.18); flex: none; }
.ll-studio-timeline { flex: 1 0 auto; min-height: 320px; min-width: 0; position: relative; display: flex; flex-direction: column; overflow: hidden; }
.ll-studio-timeline > * { flex: 1; min-height: 0; min-width: 0; }
@container llstudio (min-width: 1100px) {
  .ll-studio-in { display: grid; height: 100%; grid-template-columns: minmax(0, 1fr) 340px; grid-template-rows: max(240px, 34cqh) auto auto minmax(320px, 1fr);
    grid-template-areas: "stage insp" "bar insp" "looks insp" "timeline insp"; }
  .ll-studio-top { display: contents; }
  .ll-studio-stage { grid-area: stage; }
  .ll-studio-bar { grid-area: bar; }
  .ll-studio-looks { grid-area: looks; }
  .ll-studio-timeline { grid-area: timeline; min-height: 320px; }
  .ll-studio-insp { grid-area: insp; max-height: none; }
}
@container llstudio (max-width: 699px) {
  .ll-studio-top { flex: none; }
  .ll-studio-insp { max-height: none; }
  .ll-studio-in { padding: 10px 10px 18px; }
  .ll-studio-top { display: contents; }
  .ll-studio-stage { order: 1; flex: none; height: 280px; }
  .ll-studio-bar { order: 2; gap: 8px 10px; padding: 10px; }
  .ll-studio-looks { order: 3; }
  .ll-studio-timeline { order: 4; height: 340px; flex: none; }
  .ll-studio-insp { order: 5; flex: none; gap: 0; }
  .ll-studio-zoom .ll-btn--icon { width: 36px; }
  .ll-studio-ctl .ll-seg-btn { padding: 0 10px; }
  .ll-studio-zoom .ll-btn { min-height: 36px; }
  .ll-studio-ctl { margin-right: auto; }
  .ll-studio-insphead { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 44px; padding: 0 14px; width: 100%; cursor: pointer;
    background: var(--ll-panel); border: 1px solid var(--ll-line); border-radius: var(--ll-radius); color: var(--ll-text); font-family: var(--ll-display); font-weight: 700; font-size: 17px; }
  .ll-studio-inspbox { flex: none; margin-top: 8px; }
  .ll-studio-insp.is-collapsed .ll-studio-inspbox { display: none; }
  .ll-studio-insp.is-collapsed .ll-studio-insphead .ll-icon { transform: rotate(-90deg); }
  .ll-studio-insp .ll-insp { height: auto; overflow: visible; }
  .ll-studio-looks { flex-direction: column; align-items: stretch; }
  .ll-studio-lookshead { max-width: none; flex-direction: row; align-items: baseline; gap: 10px; flex-wrap: wrap; }
  .ll-studio-stagehead .ll-seg { margin-left: 0; }
  .ll-studio-health { margin-left: 0; }
}
`;

export const styles = ownStyles + inspectorStyles;

async function loadPart(loader) {
  try { return await loader(); } catch (e) { console.warn('Limelight studio: could not load a part', e); return null; }
}

/** CSS background drawn like the clip backgrounds on the timeline. */
function lookBackground(look) {
  const rc = (c) => (c === '$reveal' ? '#B79BFF' : c || '#888888');
  const c1 = rc(look.color);
  const c2 = rc(look.color2);
  switch (look.effect) {
    case 'fade': return `linear-gradient(90deg, ${c1}, ${c2})`;
    case 'pulse': return `repeating-linear-gradient(90deg, ${c1} 0 3px, ${scaleHex(c1, 0.22)} 3px 7px)`;
    case 'twinkle': return `radial-gradient(circle at 50% 50%, ${c1} 1.4px, transparent 2px) 0 0 / 7px 7px, #14151c`;
    case 'chase': return `repeating-linear-gradient(135deg, ${c1} 0 4px, ${c2} 4px 8px)`;
    case 'blackout': return 'repeating-linear-gradient(45deg, #0a0a0e 0 3px, #2a2c38 3px 5px)';
    case 'reveal': return 'repeating-linear-gradient(45deg, #B79BFF 0 5px, #6E54C8 5px 10px)';
    default: return c1;
  }
}

function applyLookToClip(clip, look) {
  clip.effect = look.effect;
  clip.color = look.color;
  clip.color2 = look.color2;
  clip.brightness = look.brightness;
  clip.brightness2 = look.brightness2;
  clip.every = look.every;
  clip.spread = !!look.spread;
  clip.fadeOut = Number(look.fadeOut) || 0;
}

let lastFittedId = null;

export function mount(root, ctx) {
  const { store } = ctx;
  let alive = true;
  const disposers = [];
  const timers = new Set();
  const later = (fn, ms) => { const id = setTimeout(() => { timers.delete(id); fn(); }, ms); timers.add(id); return id; };

  // --------------------------------------------------------------- DOM
  const stageBox = h('div', { class: 'll-studio-stagebox' });
  const momentEl = h('span', { class: 'll-studio-moment', attrs: { 'aria-live': 'off' } });
  let revealSeg = null;
  let revealKey = '';
  const segHolder = h('span', { style: 'display:contents' });
  const showBtn = ctx.showOnLights
    ? h('button', {
      type: 'button', class: 'll-btn', style: 'min-height:34px;padding:0 12px', onClick: sendToLights,
    }, icon('bolt', 16), 'Show on the lights')
    : null;
  const stage = h('section', { class: 'll-studio-stage', attrs: { 'aria-label': 'Stage preview' } },
    h('div', { class: 'll-studio-stagehead' }, h('h2', null, 'Stage'), momentEl, segHolder, showBtn),
    stageBox);

  const inspBox = h('div', { class: 'll-studio-inspbox' });
  const inspHeadChevron = icon('chevronDown', 18);
  const inspHead = h('button', {
    type: 'button', class: 'll-studio-insphead', attrs: { 'aria-expanded': 'true' },
    onClick: () => {
      const collapsed = insp.classList.toggle('is-collapsed');
      inspHead.setAttribute('aria-expanded', String(!collapsed));
    },
  }, h('span', null, 'Inspector'), inspHeadChevron);
  const insp = h('aside', { class: 'll-studio-insp', attrs: { 'aria-label': 'Inspector' } }, inspHead, inspBox);

  // transport bar
  const playBtn = h('button', {
    type: 'button', class: 'll-btn ll-btn--primary ll-studio-play', attrs: { 'aria-label': 'Play' },
    onClick: () => ctx.transport.toggle(),
  });
  const timeNow = h('b', { style: 'font-weight:500' });
  const timeTotal = h('span', { class: 'll-studio-of' });
  const timeEl = h('span', { class: 'll-mono ll-studio-time', dataset: { testid: 'time' } }, timeNow, ' ', timeTotal);
  const barChip = h('span', { class: 'll-chip ll-mono', dataset: { testid: 'barbeat' } });
  const snapSeg = segmented([{ value: 'off', label: 'Off' }, { value: 'beat', label: 'Beat' }, { value: 'bar', label: 'Bar' }],
    store.get().snap, (v) => store.set({ snap: v }));
  snapSeg.setAttribute('aria-label', 'Snap');
  const clampZoom = (z) => Math.min(60, Math.max(2, z));
  const zoomBy = (k) => store.set({ zoom: clampZoom(store.get().zoom * k) });
  const timelineBox = h('div', { class: 'll-studio-timeline' });
  const fitBtn = h('button', { type: 'button', class: 'll-btn', style: 'min-height:34px;padding:0 12px', onClick: fit }, 'Fit');
  const healthBtn = h('button', {
    type: 'button', class: 'll-chip ll-studio-health', hidden: true, onClick: () => ctx.navigate('rehearse'),
    dataset: { testid: 'health' },
  });
  const bar = h('div', { class: 'll-studio-bar', role: 'toolbar', attrs: { 'aria-label': 'Playback and zoom' } },
    playBtn, timeEl, barChip,
    h('div', { class: 'll-studio-ctl' }, h('span', { class: 'll-label' }, 'Snap'), snapSeg),
    h('div', { class: 'll-studio-zoom' },
      h('button', { type: 'button', class: 'll-btn ll-btn--icon', title: 'Zoom out', attrs: { 'aria-label': 'Zoom out' }, onClick: () => zoomBy(1 / 1.4) }, icon('zoomOut')),
      h('button', { type: 'button', class: 'll-btn ll-btn--icon', title: 'Zoom in', attrs: { 'aria-label': 'Zoom in' }, onClick: () => zoomBy(1.4) }, icon('zoomIn')),
      fitBtn),
    healthBtn);

  const lookRow = h('div', { class: 'll-studio-lookrow', role: 'list' });
  const looks = h('section', { class: 'll-studio-looks', attrs: { 'aria-label': 'Looks' } },
    h('div', { class: 'll-studio-lookshead' },
      h('span', { class: 'll-label' }, 'Looks'),
      h('span', { class: 'll-hint' }, 'Drag one onto a track, or click one to apply it to the selected clip')),
    lookRow);

  const top = h('div', { class: 'll-studio-top' }, stage, insp);
  const wrap = h('div', { class: 'll-studio' }, h('div', { class: 'll-studio-in' }, top, bar, looks, timelineBox));
  root.appendChild(wrap);

  // -------------------------------------------------------- embedded parts
  const instances = [];
  function placeholder(box, text) {
    clear(box);
    box.appendChild(h('div', { class: 'll-studio-ph' }, text));
  }
  function addStyles(css) {
    if (typeof css === 'string' && css.trim()) wrap.appendChild(h('style', null, css));
  }

  const inspector = createInspector(inspBox, ctx);
  instances.push(inspector);

  let timelineApi = null;
  (async () => {
    const [stageMod, tlMod] = await Promise.all([
      loadPart(() => import('./stage.js')),
      loadPart(() => import('./timeline.js')),
    ]);
    if (!alive) return;
    if (stageMod) addStyles(stageMod.styles);
    if (tlMod) addStyles(tlMod.styles);
    if (stageMod && typeof stageMod.createStage === 'function') {
      try { instances.push(stageMod.createStage(stageBox, ctx, { labels: true, minHeight: 120 })); } catch (e) {
        console.warn('Limelight studio: stage failed', e);
        placeholder(stageBox, 'The stage preview is not available.');
      }
    } else placeholder(stageBox, 'The stage preview is not available.');
    if (tlMod && typeof tlMod.createTimeline === 'function') {
      try { timelineApi = tlMod.createTimeline(timelineBox, ctx); instances.push(timelineApi); } catch (e) {
        console.warn('Limelight studio: timeline failed', e);
        placeholder(timelineBox, 'The timeline is not available.');
      }
      const id = store.get().show?.id;
      if (id && id !== lastFittedId) {
        lastFittedId = id;
        later(() => requestAnimationFrame(() => { if (alive) fit(); }), 120);
      }
    } else placeholder(timelineBox, 'The timeline is not available.');
  })();

  // ----------------------------------------------------------- behaviors
  async function sendToLights() {
    try {
      await ctx.showOnLights(store.get().t);
      ctx.toast('Sent to your lights', 'ok');
    } catch (e) {
      console.warn(e);
      ctx.toast('Could not reach the lights.', 'error');
    }
  }

  function fit() {
    const show = store.get().show;
    const total = show ? showDuration(show) : 0;
    if (!(total > 0)) return;
    let avail = null;
    try { avail = timelineApi && typeof timelineApi.visibleWidth === 'function' ? timelineApi.visibleWidth() : null; } catch { avail = null; }
    if (!(avail > 0)) avail = Math.max(120, timelineBox.clientWidth - 150); // room for the track names
    store.set({ zoom: clampZoom(avail / total) });
  }

  function paintTime() {
    const st = store.get();
    if (!st.show) return;
    const total = showDuration(st.show);
    timeNow.textContent = fmtTime(st.t);
    timeTotal.textContent = `of ${fmtClock(total)}`;
    const bb = barBeatAt(st.show, st.t);
    barChip.textContent = `Bar ${bb.bar}, beat ${bb.beat}`;
    const sec = sectionAt(st.show, st.t);
    momentEl.textContent = sec ? `${fmtTime(st.t)}, ${sec}` : fmtTime(st.t);
  }

  function paintPlay() {
    const playing = store.get().playing !== 'stopped';
    clear(playBtn);
    playBtn.appendChild(icon(playing ? 'pause' : 'play', 22));
    playBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    playBtn.title = playing ? 'Pause' : 'Play';
    playBtn.dataset.state = playing ? 'playing' : 'stopped';
  }

  function paintReveal() {
    const st = store.get();
    if (!st.show) return;
    const r = st.show.reveal;
    const key = `${r.a.name}|${r.b.name}`;
    if (key !== revealKey || !revealSeg) {
      revealKey = key;
      revealSeg = segmented([
        { value: 'sealed', label: 'Sealed' },
        { value: 'a', label: r.a.name || 'A' },
        { value: 'b', label: r.b.name || 'B' },
      ], st.revealPreview, (v) => store.set({ revealPreview: v }));
      revealSeg.setAttribute('aria-label', 'Reveal preview');
      clear(segHolder);
      segHolder.appendChild(revealSeg);
    } else revealSeg.setValue(st.revealPreview);
  }

  function paintHealth() {
    let health = null;
    try { health = ctx.compiled?.()?.health || null; } catch { health = null; }
    if (!health) { healthBtn.hidden = true; return; }
    let all = health.warnings || [];
    try { all = all.concat(markerWarnings(store.get().show, ctx.api?.getStates?.() || null)); } catch { /* ignore */ }
    // count distinct messages, ignoring numbers, so one problem repeated on many rows counts once
    const warnings = new Set(all.map((w) => String(w.message || '').replace(/\d+(\.\d+)?/g, '#'))).size;
    const good = health.peak <= 10 && warnings === 0;
    healthBtn.hidden = false;
    healthBtn.dataset.state = good ? 'good' : 'warn';
    clear(healthBtn);
    healthBtn.appendChild(h('span', { class: 'll-dot' }));
    healthBtn.appendChild(h('span', { style: 'color:var(--ll-text-2)' }, 'Show health'));
    healthBtn.appendChild(h('span', { style: 'font-weight:700' },
      good ? 'Good' : warnings ? `${warnings} ${warnings === 1 ? 'warning' : 'warnings'}` : 'Busy'));
    healthBtn.title = good ? 'Show health is good. Open Rehearse for details.' : 'Open Rehearse to see what to fix.';
  }
  let healthTimer = 0;
  function scheduleHealth() {
    if (healthTimer) return;
    healthTimer = later(() => { healthTimer = 0; paintHealth(); }, 300);
  }

  // ------------------------------------------------------------- looks
  let looksKey = null;
  function paintLooks() {
    const show = store.get().show;
    const list = show ? show.looks : [];
    const key = JSON.stringify(list);
    if (key === looksKey) return;
    looksKey = key;
    clear(lookRow);
    if (!list.length) {
      lookRow.appendChild(h('span', { class: 'll-studio-lookempty' }, 'No saved looks yet. Select a clip and choose Save as look.'));
      return;
    }
    for (const look of list) {
      const btn = h('button', {
        type: 'button', class: 'll-studio-lookbtn', title: `Apply ${look.name} to the selected clip`,
        onClick: () => applyLook(look.id),
      }, h('span', { class: 'll-studio-sw', style: { background: lookBackground(look) } }), look.name);
      const del = h('button', {
        type: 'button', class: 'll-studio-lookx', title: `Delete ${look.name}`, attrs: { 'aria-label': `Delete look ${look.name}` },
        onClick: async (e) => {
          e.stopPropagation();
          const ok = await ctx.confirm(`Delete the look "${look.name}"? Clips that already use it stay as they are.`, 'Delete');
          if (ok) store.update((d) => { d.looks = d.looks.filter((l) => l.id !== look.id); }, { label: 'Delete look' });
        },
      }, icon('close', 12));
      const chip = h('div', {
        class: 'll-studio-look', role: 'listitem', draggable: true, dataset: { look: look.id },
        onDragstart: (e) => {
          if (!e.dataTransfer) return;
          e.dataTransfer.setData('application/x-limelight-look', look.id);
          e.dataTransfer.setData('text/plain', look.name);
          e.dataTransfer.effectAllowed = 'copy';
        },
      }, btn, del);
      lookRow.appendChild(chip);
    }
  }

  function applyLook(lookId) {
    const st = store.get();
    const look = st.show.looks.find((l) => l.id === lookId);
    const ids = st.sel.clipIds;
    if (!look) return;
    if (!ids.length) { ctx.toast('Select a clip first, or drag this look onto a track.', 'info'); return; }
    store.update((d) => {
      for (const id of ids) {
        for (const tr of d.tracks) {
          const c = tr.clips.find((x) => x.id === id);
          if (c) applyLookToClip(c, look);
        }
      }
    }, { label: `Apply ${look.name}` });
  }

  // ------------------------------------------------------------- wiring
  paintReveal();
  paintPlay();
  paintTime();
  paintLooks();
  paintHealth();
  disposers.push(store.subscribe(paintTime, ['t', 'show']));
  disposers.push(store.subscribe(paintPlay, ['playing']));
  disposers.push(store.subscribe(() => { paintReveal(); paintLooks(); scheduleHealth(); }, ['show']));
  disposers.push(store.subscribe(() => paintReveal(), ['revealPreview']));
  disposers.push(store.subscribe((s) => snapSeg.setValue(s.snap), ['snap']));

  return {
    destroy() {
      alive = false;
      for (const d of disposers.splice(0)) { try { d(); } catch { /* ignore */ } }
      for (const id of timers) clearTimeout(id);
      timers.clear();
      for (const inst of instances.splice(0)) { try { inst && inst.destroy && inst.destroy(); } catch (e) { console.warn(e); } }
      wrap.remove();
    },
  };
}
