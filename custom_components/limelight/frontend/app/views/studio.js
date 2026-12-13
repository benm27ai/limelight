// The Timeline screen ("studio"): looks library or clip settings on the left; stage preview,
// transport bar and the timeline on the right.

import { h, icon, clear, segmented } from '../ui.js';
import { showDuration } from '../../core/model.js';
import { markerWarnings } from '../../core/markers.js';
import { createInspector, styles as inspectorStyles } from './inspector.js';
import { fmtTime, fmtClock, barBeatAt, sectionAt } from '../../core/time.js';
import { hexToRgb } from '../../core/color.js';

export const meta = { id: 'studio', title: 'Timeline' };

const ownStyles = `
.ll-studio {
  container-type: size; container-name: llstudio;
  display: flex; flex-direction: column; height: 100%; min-height: 0; min-width: 0;
  overflow-x: hidden; overflow-y: auto;
}
.ll-studio-in { flex: 1 0 auto; display: flex; flex-direction: column; gap: 12px; min-width: 0; padding: 4px 16px 14px; }
.ll-studio-in > * { flex: none; }
.ll-studio-side { display: flex; flex-direction: column; gap: 14px; min-width: 0; min-height: 0; padding: 18px; background: var(--ll-panel); border-radius: 18px; overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain; }
.ll-studio-side .ll-input, .ll-studio-side .ll-select, .ll-studio-side .ll-textarea { background: var(--ll-bg); }
.ll-studio-side .ll-seg { background: var(--ll-raised); }
.ll-studio-sidehead { display: none; }
.ll-studio-back { align-self: flex-start; display: inline-flex; align-items: center; gap: 2px; min-height: 28px; padding: 0 8px 0 2px; margin: -6px 0 -6px -4px; border: none; border-radius: 8px; background: transparent; color: var(--ll-text-2); font-size: 13px; cursor: pointer; }
.ll-studio-back:hover { color: var(--ll-text); background: var(--ll-raised); }
.ll-lib { display: flex; flex-direction: column; gap: 14px; }
.ll-lib-head { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.ll-lib-head h2 { font-family: var(--ll-display); font-size: 20px; font-weight: 600; letter-spacing: -.02em; }
.ll-lib-search { display: flex; align-items: center; gap: 10px; min-height: 40px; padding: 0 12px; border-radius: 11px; background: var(--ll-bg); color: var(--ll-text-3); }
.ll-lib-search input { flex: 1; min-width: 0; border: none; outline: none; background: transparent; color: var(--ll-text); font-size: 14px; }
.ll-lib-search input::placeholder { color: var(--ll-text-3); }
.ll-lib-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 10px; }
.ll-lib-empty { color: var(--ll-text-3); font-size: 13px; }
.ll-look { position: relative; min-width: 0; }
.ll-look-btn { display: flex; flex-direction: column; gap: 6px; width: 100%; padding: 0; border: none; background: transparent; color: var(--ll-text-2); font-size: 12px; text-align: left; cursor: grab; }
.ll-look-btn:hover { color: var(--ll-text); }
.ll-look-btn:active { cursor: grabbing; }
.ll-look-thumb { display: block; width: 100%; aspect-ratio: 1 / 1; border-radius: 12px; box-shadow: inset 0 0 0 1px rgba(255,255,255,.07); transition: transform .12s, box-shadow .12s; }
.ll-look-btn:hover .ll-look-thumb { transform: scale(1.03); box-shadow: inset 0 0 0 1px rgba(255,255,255,.18); }
.ll-look-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ll-look-x { position: absolute; top: -6px; right: -6px; width: 22px; height: 22px; padding: 0; display: none; place-items: center; border-radius: 50%; border: none; background: #3A3A3F; color: var(--ll-text); cursor: pointer; box-shadow: 0 2px 6px rgba(0,0,0,.5); }
.ll-look-x:hover { background: var(--ll-bad); color: #0B0B0C; }
.ll-look:hover .ll-look-x, .ll-look:focus-within .ll-look-x { display: grid; }
@media (hover: none) { .ll-look-x { display: grid; } }
.ll-studio-main { display: flex; flex-direction: column; gap: 12px; min-width: 0; min-height: 0; }
.ll-studio-stage { position: relative; min-width: 0; min-height: 200px; height: 300px; border-radius: 14px; overflow: hidden; background: #0B0A0E; }
.ll-studio-stagebox { position: absolute; inset: 0; }
.ll-studio-stagebox > .ll-stage { position: absolute; inset: 0; width: auto; height: auto; min-height: 0; max-height: none; aspect-ratio: auto !important; border-radius: 0; }
.ll-studio-ph { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: var(--ll-text-3); font-size: 13px; text-align: center; padding: 12px; }
.ll-glass { background: rgba(18,18,20,.62); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px); box-shadow: inset 0 0 0 1px rgba(255,255,255,.08); }
.ll-studio-moment { display: inline-flex; align-items: center; gap: 8px; min-height: 30px; padding: 0 11px; border-radius: 10px; color: #E5E5EA; font-size: 12.5px; font-variant-numeric: tabular-nums; white-space: nowrap; pointer-events: none; }
.ll-studio-reveal { position: absolute; right: 12px; top: 12px; z-index: 3; display: inline-flex; align-items: center; gap: 6px; padding: 3px 3px 3px 12px; border-radius: 12px; }
.ll-studio-reveal > span { font-size: 10px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: #AEAEB2; }
.ll-studio-reveal .ll-seg { background: transparent; padding: 0; }
.ll-studio-reveal .ll-seg-btn { min-height: 28px; padding: 0 11px; color: #E5E5EA; }
.ll-studio-reveal .ll-seg-btn.is-on { background: #F5F5F7; color: #0B0B0C; }
.ll-studio-overlay { position: absolute; left: 12px; top: 12px; z-index: 3; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; max-width: calc(100% - 320px); }
.ll-studio-lightsbtn { min-height: 30px; padding: 0 11px; border: none; border-radius: 10px; color: #E5E5EA; font-size: 12.5px; }
.ll-studio-lightsbtn:hover { background: rgba(40,40,44,.8); }
.ll-studio-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; min-height: 44px; }
.ll-studio-spacer { flex: 1; }
.ll-studio-play { width: 40px; height: 40px; padding: 0; border-radius: 50%; flex: none; background: transparent; border: 1.5px solid var(--ll-text); color: var(--ll-text); }
.ll-studio-play:hover { background: var(--ll-raised); }
.ll-studio-play[data-state="playing"] { background: var(--ll-text); color: #0B0B0C; }
.ll-studio-time { display: inline-flex; align-items: center; gap: 10px; font-size: 17px; font-weight: 600; font-variant-numeric: tabular-nums; letter-spacing: -.01em; white-space: nowrap; }
.ll-studio-time .ll-studio-of { color: var(--ll-text-3); font-weight: 400; }
.ll-studio-time .ll-studio-div { width: 1px; height: 18px; background: var(--ll-line-strong); }
.ll-studio-sec { padding: 3px 9px; border-radius: 7px; background: var(--ll-raised); font-size: 10.5px; font-weight: 600; letter-spacing: .07em; text-transform: uppercase; color: #E5E5EA; white-space: nowrap; }
.ll-studio-barbeat { font-size: 12px; color: var(--ll-text-3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ll-studio-ctl { display: inline-flex; align-items: center; gap: 6px; }
.ll-studio-ctl .ll-label { font-size: 12px; color: var(--ll-text-3); }
.ll-studio-ctl .ll-seg-btn { min-height: 28px; padding: 0 11px; font-size: 12.5px; }
.ll-studio-zoom { display: inline-flex; align-items: center; gap: 2px; }
.ll-studio-zoom .ll-btn { min-height: 34px; }
.ll-studio-zoom .ll-btn--icon { width: 34px; }
.ll-studio-health { min-height: 32px; padding: 0 12px; cursor: pointer; font: inherit; font-size: 12.5px; }
.ll-studio-health:hover { color: var(--ll-text); background: var(--ll-raised-2); }
.ll-studio-health .ll-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--ll-ok); }
.ll-studio-health[data-state="warn"] .ll-dot { background: var(--ll-warn); }
.ll-studio-health[data-state="warn"] { color: var(--ll-warn); background: rgba(255,198,74,.12); }
.ll-studio-timeline { flex: 1 0 auto; min-height: 300px; min-width: 0; position: relative; display: flex; flex-direction: column; overflow: hidden; }
.ll-studio-timeline > * { flex: 1; min-height: 0; min-width: 0; }
.ll-studio-side .ll-insp { height: auto; overflow: visible; padding: 0; background: transparent; border: none; border-radius: 0; }
@container llstudio (min-width: 1000px) {
  .ll-studio-in { display: grid; height: 100%; grid-template-columns: 300px minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); gap: 14px; }
  .ll-studio-side { grid-column: 1; grid-row: 1; }
  .ll-studio-main { grid-column: 2; grid-row: 1; display: grid; grid-template-rows: max(200px, 36cqh) auto minmax(260px, 1fr); }
  .ll-studio-stage { height: auto; }
  .ll-studio-timeline { min-height: 0; }
}
@container llstudio (max-width: 999px) {
  .ll-studio-in { padding: 4px 10px 18px; }
  .ll-studio-main { order: 1; }
  .ll-studio-stage { height: 260px; }
  .ll-studio-timeline { height: 360px; flex: none; }
  .ll-studio-side { order: 2; overflow: visible; }
  .ll-studio-sidehead { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 30px; width: 100%; padding: 0; border: none; background: transparent; cursor: pointer; color: var(--ll-text); font-family: var(--ll-display); font-weight: 600; font-size: 17px; }
  .ll-studio-side.is-collapsed > :not(.ll-studio-sidehead) { display: none; }
  .ll-studio-side.is-collapsed .ll-studio-sidehead .ll-icon { transform: rotate(-90deg); }
  .ll-studio-reveal > span { display: none; }
  .ll-studio-overlay { max-width: calc(100% - 200px); }
}
`;

export const styles = ownStyles + inspectorStyles;

async function loadPart(loader) {
  try { return await loader(); } catch (e) { console.warn('Limelight studio: could not load a part', e); return null; }
}

/** A small picture of a look: its light glowing in a dark room. */
function lookTile(look) {
  const rc = (c) => (c === '$reveal' ? '#F5F5F7' : /^#[0-9a-f]{6}$/i.test(c || '') ? c : '#8E8E93');
  const rgba = (c, a) => { const [r, g, b] = hexToRgb(c); return `rgba(${r},${g},${b},${a})`; };
  const glow = (c, at = '50% 58%', a = 0.95) => `radial-gradient(circle at ${at}, ${rgba(c, a)} 0%, ${rgba(c, a * 0.4)} 30%, ${rgba(c, 0)} 68%)`;
  const c1 = rc(look.color);
  const c2 = rc(look.color2 || look.color);
  const dark = '#121215';
  switch (look.effect) {
    case 'fade': return `${glow(c1, '24% 55%')}, ${glow(c2, '78% 55%')}, ${dark}`;
    case 'pulse': return `repeating-radial-gradient(circle at 50% 55%, ${rgba(c1, 0.6)} 0 5px, ${rgba(c1, 0.06)} 5px 12px), ${dark}`;
    case 'twinkle': return ['22% 30%', '70% 22%', '48% 62%', '80% 72%', '30% 80%'].map((at) => `radial-gradient(circle at ${at}, #FFFFFF 0 1.6px, transparent 2.6px)`).join(', ') + `, ${glow(c1)}, ${dark}`;
    case 'chase': return `repeating-linear-gradient(90deg, ${rgba(c1, 0.85)} 0 9px, ${rgba(c2, 0.14)} 9px 21px), ${dark}`;
    case 'rainbow': return 'radial-gradient(circle at 50% 50%, rgba(18,18,21,0) 0%, rgba(18,18,21,.75) 72%), conic-gradient(from 30deg, #FF7A7A, #FFD36E, #8BF0A0, #78C8FF, #B48CFF, #FF7A7A)';
    case 'blackout': return '#050506';
    case 'reveal': return `${glow('#F5F5F7', '50% 58%', 0.55)}, repeating-linear-gradient(45deg, #1F1F22 0 6px, #18181B 6px 12px)`;
    default: return `${glow(c1)}, ${dark}`;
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
  // stage preview, with its controls floating on top
  const stageBox = h('div', { class: 'll-studio-stagebox' });
  const momentEl = h('span', { class: 'll-studio-moment ll-glass', attrs: { 'aria-live': 'off' } });
  let revealSeg = null;
  let revealKey = '';
  const segHolder = h('span', { style: 'display:contents' });
  const revealBox = h('div', { class: 'll-studio-reveal ll-glass' }, h('span', null, 'Reveal as'), segHolder);
  const showBtn = ctx.showOnLights
    ? h('button', { type: 'button', class: 'll-btn ll-glass ll-studio-lightsbtn', onClick: sendToLights }, icon('bolt', 14), 'Show on the lights')
    : null;
  const stage = h('section', { class: 'll-studio-stage', attrs: { 'aria-label': 'Stage preview' } },
    stageBox, h('div', { class: 'll-studio-overlay' }, momentEl, showBtn), revealBox);

  // left panel: the looks library, or the settings of what is selected
  const searchInput = h('input', {
    type: 'search', placeholder: 'Search looks', attrs: { 'aria-label': 'Search looks' },
    onInput: () => { looksKey = null; paintLooks(); },
  });
  const lookGrid = h('div', { class: 'll-lib-grid', role: 'list' });
  const library = h('section', { class: 'll-lib', attrs: { 'aria-label': 'Looks' } },
    h('div', { class: 'll-lib-head' }, h('h2', null, 'Looks'), h('span', { class: 'll-hint' }, 'Drag one onto a light')),
    h('label', { class: 'll-lib-search' }, icon('search', 16), searchInput),
    lookGrid);
  const backBtn = h('button', {
    type: 'button', class: 'll-studio-back', hidden: true,
    onClick: () => store.set({ sel: { clipIds: [], trackId: null, markerId: null } }),
  }, icon('chevronLeft', 16), 'Looks');
  const inspBox = h('div', { class: 'll-studio-inspbox' });
  const sideHead = h('button', {
    type: 'button', class: 'll-studio-sidehead', attrs: { 'aria-expanded': 'true' },
    onClick: () => {
      const collapsed = side.classList.toggle('is-collapsed');
      sideHead.setAttribute('aria-expanded', String(!collapsed));
    },
  }, h('span', null, 'Looks and settings'), icon('chevronDown', 18));
  const side = h('aside', { class: 'll-studio-side', attrs: { 'aria-label': 'Looks and settings' } }, sideHead, backBtn, library, inspBox);

  // transport bar
  const playBtn = h('button', {
    type: 'button', class: 'll-btn ll-studio-play', attrs: { 'aria-label': 'Play' },
    onClick: () => ctx.transport.toggle(),
  });
  const timeNow = h('span', null);
  const timeTotal = h('span', { class: 'll-studio-of' });
  const timeEl = h('span', { class: 'll-studio-time', dataset: { testid: 'time' } }, timeNow, h('span', { class: 'll-studio-div' }), timeTotal);
  const secChip = h('span', { class: 'll-studio-sec', hidden: true });
  const barChip = h('span', { class: 'll-studio-barbeat', dataset: { testid: 'barbeat' } });
  const snapSeg = segmented([{ value: 'off', label: 'Off' }, { value: 'beat', label: 'Beat' }, { value: 'bar', label: 'Bar' }],
    store.get().snap, (v) => store.set({ snap: v }));
  snapSeg.setAttribute('aria-label', 'Snap');
  const clampZoom = (z) => Math.min(60, Math.max(2, z));
  const zoomBy = (k) => store.set({ zoom: clampZoom(store.get().zoom * k) });
  const timelineBox = h('div', { class: 'll-studio-timeline' });
  const fitBtn = h('button', { type: 'button', class: 'll-btn ll-btn--ghost', onClick: fit }, 'Fit');
  const healthBtn = h('button', {
    type: 'button', class: 'll-chip ll-studio-health', hidden: true, onClick: () => ctx.navigate('rehearse'),
    dataset: { testid: 'health' },
  });
  const bar = h('div', { class: 'll-studio-bar', role: 'toolbar', attrs: { 'aria-label': 'Playback and zoom' } },
    h('div', { class: 'll-studio-ctl' }, h('span', { class: 'll-label' }, 'Snap'), snapSeg),
    h('span', { class: 'll-studio-spacer' }),
    playBtn, timeEl, secChip, barChip,
    h('span', { class: 'll-studio-spacer' }),
    h('div', { class: 'll-studio-zoom' },
      h('button', { type: 'button', class: 'll-btn ll-btn--ghost ll-btn--icon', title: 'Zoom out', attrs: { 'aria-label': 'Zoom out' }, onClick: () => zoomBy(1 / 1.4) }, icon('minusCircle', 19)),
      h('button', { type: 'button', class: 'll-btn ll-btn--ghost ll-btn--icon', title: 'Zoom in', attrs: { 'aria-label': 'Zoom in' }, onClick: () => zoomBy(1.4) }, icon('plusCircle', 19)),
      fitBtn),
    healthBtn);

  const main = h('div', { class: 'll-studio-main' }, stage, bar, timelineBox);
  const wrap = h('div', { class: 'll-studio' }, h('div', { class: 'll-studio-in' }, side, main));
  root.appendChild(wrap);

  // what the left panel shows: the library, or the selected clip or marker
  function paintSide() {
    const sel = store.get().sel || {};
    const picked = (sel.clipIds && sel.clipIds.length > 0) || !!sel.markerId;
    library.hidden = picked;
    backBtn.hidden = !picked;
  }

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
    timeTotal.textContent = fmtClock(total);
    const bb = barBeatAt(st.show, st.t);
    barChip.textContent = `Bar ${bb.bar} · beat ${bb.beat}`;
    const sec = sectionAt(st.show, st.t);
    secChip.hidden = !sec;
    secChip.textContent = sec || '';
    momentEl.textContent = sec ? `${fmtTime(st.t)} · ${sec}` : fmtTime(st.t);
  }

  function paintPlay() {
    const playing = store.get().playing !== 'stopped';
    clear(playBtn);
    playBtn.appendChild(icon(playing ? 'pause' : 'play', 16));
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
    healthBtn.appendChild(h('span', null,
      good ? 'Lights keep up' : warnings ? `${warnings} ${warnings === 1 ? 'warning' : 'warnings'}` : 'Lights are busy'));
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
    const all = show ? show.looks : [];
    const q = searchInput.value.trim().toLowerCase();
    const list = q ? all.filter((l) => String(l.name || '').toLowerCase().includes(q)) : all;
    const key = JSON.stringify([q, list]);
    if (key === looksKey) return;
    looksKey = key;
    clear(lookGrid);
    if (!all.length) {
      lookGrid.appendChild(h('span', { class: 'll-lib-empty', style: 'grid-column: 1 / -1' }, 'No saved looks yet. Select a clip and choose Save as look.'));
      return;
    }
    if (!list.length) {
      lookGrid.appendChild(h('span', { class: 'll-lib-empty', style: 'grid-column: 1 / -1' }, 'No looks match that search.'));
      return;
    }
    for (const look of list) {
      const btn = h('button', {
        type: 'button', class: 'll-look-btn', title: `Apply ${look.name} to the selected clip, or drag it onto a light`,
        onClick: () => applyLook(look.id),
      }, h('span', { class: 'll-look-thumb', style: { background: lookTile(look) } }), h('span', { class: 'll-look-name' }, look.name));
      const del = h('button', {
        type: 'button', class: 'll-look-x', title: `Delete ${look.name}`, attrs: { 'aria-label': `Delete look ${look.name}` },
        onClick: async (e) => {
          e.stopPropagation();
          const ok = await ctx.confirm(`Delete the look "${look.name}"? Clips that already use it stay as they are.`, 'Delete');
          if (ok) store.update((d) => { d.looks = d.looks.filter((l) => l.id !== look.id); }, { label: 'Delete look' });
        },
      }, icon('close', 12));
      const tile = h('div', {
        class: 'll-look', role: 'listitem', draggable: true, dataset: { look: look.id },
        onDragstart: (e) => {
          if (!e.dataTransfer) return;
          e.dataTransfer.setData('application/x-limelight-look', look.id);
          e.dataTransfer.setData('text/plain', look.name);
          e.dataTransfer.effectAllowed = 'copy';
        },
      }, btn, del);
      lookGrid.appendChild(tile);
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
  disposers.push(store.subscribe(paintSide, ['sel']));
  paintSide();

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
