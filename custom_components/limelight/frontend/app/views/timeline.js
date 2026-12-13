// The timeline: a video-editor-style editor with one row per light or group and one block (clip) per
// thing that light does. Embedded by the Timeline screen (studio.js). See SPEC.md section 6.7.
//
// Layout: one scroller holds a sticky header (songs, sections, sound wave, ruler) and the lanes. Every row
// has a sticky label cell on the left and a content cell that is `show length * zoom` px wide. The wave,
// ruler and grid are canvases that only cover the visible window and are redrawn on scroll.

import { h, icon, clear } from '../ui.js';
import * as model from '../../core/model.js';
import * as time from '../../core/time.js';
import { mixHex, hexToRgb, resolveColor, hueHex, hexHue } from '../../core/color.js';
import { markerName } from '../../core/markers.js';

const LOOK_TYPE = 'application/x-limelight-look';
const MIN_DUR = 0.25;
const EPS = 1e-6;
const LANE_BG = '#1C1C1F';
const TAIL = 32; // px of empty space after the end of the show
const WAVE_H = 38;
const RULER_H = 24;
const DRAG_PX = 4;

export const styles = `
.ll-tl { --ll-tl-label: 170px; --ll-tl-lane: 46px; --ll-tl-w: 0px; --ll-tl-vw: 100%;
  position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 0; height: 100%;
  background: transparent; border: none; border-radius: 0;
  overflow: hidden; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.ll-tl.is-narrow { --ll-tl-label: 104px; --ll-tl-lane: 54px; }
.ll-tl:focus-visible { outline: 1px solid rgba(255,255,255,.14); outline-offset: -1px; border-radius: 12px; }
.ll-tl-scroll { flex: 1; min-height: 0; overflow: auto; position: relative; overscroll-behavior: contain; }
.ll-tl-inner { position: relative; width: calc(var(--ll-tl-label) + var(--ll-tl-w)); min-width: 100%; }

.ll-tl-head { position: sticky; top: 0; z-index: 6; background: var(--ll-bg); }
.ll-tl-row { display: flex; position: relative; }
.ll-tl-label { flex: none; position: sticky; left: 0; z-index: 4; width: var(--ll-tl-label); background: var(--ll-bg); }
.ll-tl-label--head { display: flex; align-items: center; padding: 0 10px 0 4px; font-size: 10px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--ll-text-3); background: var(--ll-bg); }
.ll-tl-cell { flex: none; position: relative; width: var(--ll-tl-w); }
.ll-tl-row--songs { height: 24px; }
.ll-tl-row--sections { height: 22px; }
.ll-tl-row--wave { height: ${WAVE_H + 6}px; padding: 3px 0; }
.ll-tl-row--ruler { height: ${RULER_H}px; }
.ll-tl-songs, .ll-tl-sections { overflow: hidden; }
.ll-tl-wave { cursor: pointer; background: rgba(255,255,255,.035); border-radius: 11px; }
.ll-tl-ruler { cursor: ew-resize; touch-action: none; background: var(--ll-bg); }
.ll-tl-cv { position: sticky; left: var(--ll-tl-label); display: block; pointer-events: none; }
.ll-tl-cv--wave1 { margin-bottom: -${WAVE_H}px; }
.ll-tl-song, .ll-tl-sec { position: absolute; top: 0; bottom: 0; display: flex; align-items: center; gap: 8px; padding: 0 8px;
  overflow: hidden; white-space: nowrap; font-size: 11.5px; }
.ll-tl-song { top: 2px; bottom: 2px; background: var(--ll-panel); border-radius: 7px; color: var(--ll-text); font-weight: 600; box-shadow: inset 1px 0 0 var(--ll-bg); }
.ll-tl-song span:last-child { color: var(--ll-text-3); font-variant-numeric: tabular-nums; font-weight: 400; font-size: 11px; }
.ll-tl-sec { color: var(--ll-text-3); cursor: pointer; border-left: 1px solid var(--ll-line-strong); padding: 0 7px;
  font-size: 10px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; }
.ll-tl-sec:hover { color: var(--ll-text); }
.ll-tl-sec b { overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
.ll-tl-jumps { position: absolute; top: 0; bottom: 0; left: var(--ll-tl-label); right: 0; pointer-events: none; z-index: 2; }
.ll-tl-head > .ll-tl-jumps { z-index: 1; }
.ll-tl-jump { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: rgba(230,243,156,.75); }
.ll-tl-line { position: absolute; top: 0; bottom: 0; left: var(--ll-tl-label); width: 2px; margin-left: -1px; background: #F5F5F7;
  pointer-events: none; z-index: 3; will-change: transform; }
.ll-tl-flag { position: absolute; top: 3px; left: 0; z-index: 2; pointer-events: none; will-change: transform; }
.ll-tl-flagtxt { display: block; transform: translateX(-50%); padding: 1px 7px; border-radius: 6px; background: #F5F5F7;
  color: #0B0B0C; font-size: 10.5px; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 16px; white-space: nowrap; }

.ll-tl-lanes { position: relative; }
.ll-tl-rows { position: relative; }
.ll-tl-grid { position: sticky; left: var(--ll-tl-label); display: block; pointer-events: none; z-index: 0; }
.ll-tl-lane { height: var(--ll-tl-lane); }
.ll-tl-lane .ll-tl-label { display: flex; align-items: center; gap: 2px; padding: 0 2px 0 4px; background: var(--ll-bg); }
.ll-tl-lbltext { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; }
.ll-tl-lblname { font-size: 13px; font-weight: 500; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ll-tl-lblsub { font-size: 11px; line-height: 1.2; color: var(--ll-text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ll-tl.is-narrow .ll-tl-lblsub { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; font-size: 10.5px; }
.ll-tl.is-narrow .ll-tl-lblname { font-size: 12.5px; }
.ll-tl-lblsub--fast { color: var(--ll-text-3); }
.ll-tl-lblsub--steady { color: var(--ll-text-3); }
.ll-tl-lblsub--slow { color: var(--ll-warn); }
.ll-tl-lblsub--missing { color: var(--ll-bad); }
.ll-tl-menubtn { flex: none; width: 30px; height: 30px; padding: 0; display: grid; place-items: center; border: 0; border-radius: 8px;
  background: transparent; color: var(--ll-text-3); cursor: pointer; }
.ll-tl.is-narrow .ll-tl-menubtn { width: 26px; }
.ll-tl-menubtn:hover { background: var(--ll-panel); color: var(--ll-text); }
.ll-tl-content { flex: none; position: relative; width: var(--ll-tl-w); touch-action: pan-x pan-y; }
.ll-tl-content::before { content: ''; position: absolute; left: 0; right: 0; top: 3px; bottom: 3px; border-radius: 11px; background: rgba(255,255,255,.035); pointer-events: none; }
.ll-tl-lane.is-drop .ll-tl-content::before { background: rgba(230,243,156,.1); box-shadow: inset 0 0 0 1px rgba(230,243,156,.45); }

.ll-tl-clip { position: absolute; top: 7px; height: calc(var(--ll-tl-lane) - 14px); border-radius: var(--ll-radius-clip, 9px); overflow: hidden;
  cursor: grab; touch-action: none; display: flex; align-items: center; gap: 6px; padding: 0 9px; font-size: 12px; font-weight: 600;
  white-space: nowrap; box-shadow: none; z-index: 1; }
.ll-tl-clip > .ll-icon { flex: none; pointer-events: none; opacity: .85; }
.ll-tl-clip.is-sel { box-shadow: 0 0 0 2px var(--ll-bg), 0 0 0 4px #F5F5F7; z-index: 2; }
.ll-tl-clip.is-over { box-shadow: 0 0 0 2px var(--ll-bg), 0 0 0 4px var(--ll-accent); }
.ll-tl-clip.is-dragging { z-index: 20; opacity: .93; cursor: grabbing; box-shadow: 0 8px 22px rgba(0,0,0,.6); }
.ll-tl-clip--blackout { box-shadow: inset 0 0 0 1px var(--ll-line-strong); }
.ll-tl-clip--blackout.is-sel { box-shadow: 0 0 0 2px var(--ll-bg), 0 0 0 4px #F5F5F7; }
.ll-tl-clip.has-fadeout { -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - var(--ll-fade, 14px)), rgba(0,0,0,.3)); mask-image: linear-gradient(90deg, #000 calc(100% - var(--ll-fade, 14px)), rgba(0,0,0,.3)); }
.ll-tl-clip--blackout.has-fadeout { -webkit-mask-image: none; mask-image: none; }
.ll-tl-fadein { position: absolute; top: 0; bottom: 0; left: 0; pointer-events: none; background: linear-gradient(90deg, rgba(245,245,247,.38), rgba(245,245,247,0)); }
.ll-tl-cliptext { min-width: 0; overflow: hidden; text-overflow: ellipsis; pointer-events: none; border-radius: 5px; }
.ll-tl-cliptext.is-chip { padding: 1px 6px; background: rgba(11,11,12,.6); color: #F5F5F7; }
.ll-tl-h { position: absolute; top: 0; bottom: 0; width: 10px; cursor: ew-resize; touch-action: none; z-index: 1; }
.ll-tl-h--l { left: 0; }
.ll-tl-h--r { right: 0; }
.ll-tl-h::after { content: ''; position: absolute; top: 50%; width: 5px; height: 60%; max-height: 22px; transform: translateY(-50%);
  border-radius: 3px; background: #F5F5F7; box-shadow: 0 0 0 1px rgba(0,0,0,.55); opacity: 0; }
.ll-tl-h--l::after { left: 2px; }
.ll-tl-h--r::after { right: 2px; }
.ll-tl-clip.is-sel .ll-tl-h::after { opacity: 1; }
@media (hover: hover) { .ll-tl-clip:hover .ll-tl-h::after { opacity: .6; } .ll-tl-clip.is-sel:hover .ll-tl-h::after { opacity: 1; } }
.ll-tl.is-dragging, .ll-tl.is-dragging * { cursor: grabbing !important; }

.ll-tl-add { position: sticky; left: 0; width: var(--ll-tl-vw); padding: 12px 4px 16px; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; }
.ll-tl-add .ll-btn { min-height: 36px; }
.ll-tl-hint { font-size: 12.5px; color: var(--ll-text-3); }
.ll-tl-empty { display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; padding: 22px 16px; width: 100%;
  border: 1.5px dashed var(--ll-line-strong); border-radius: 14px; color: var(--ll-text-2); font-size: 14px; }
.ll-tl-emptyfull { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; padding: 20px; text-align: center; color: var(--ll-text-2); }
.ll-tl-emptyfull .ll-tl-empty { border: 0; max-width: 460px; padding: 6px; }
.ll-tl-menu { position: fixed; left: 0; top: 0; z-index: 60; min-width: 200px; max-width: 290px; max-height: 60vh; overflow: auto; padding: 5px;
  background: #2C2C30; border: none; border-radius: 12px; box-shadow: 0 16px 40px rgba(0,0,0,.6); }
.ll-tl-menu button { display: block; width: 100%; min-height: 36px; padding: 0 12px; border: 0; border-radius: 8px; background: transparent;
  color: var(--ll-text); text-align: left; font-size: 14px; cursor: pointer; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ll-tl-menu button:hover, .ll-tl-menu button:focus-visible { background: #3A3A3F; outline: none; }
.ll-tl-menu button[disabled] { opacity: .4; cursor: not-allowed; }
.ll-tl-menu button.is-danger { color: var(--ll-bad); }
.ll-tl-menu .ll-tl-menuhead { padding: 6px 12px 2px; font-size: 11.5px; color: var(--ll-text-3); }

.ll-tl-lane--markers .ll-tl-label { background: var(--ll-bg); }
.ll-tl-mk { position: absolute; top: 10px; height: calc(var(--ll-tl-lane) - 20px); max-width: 230px; display: flex; align-items: center; gap: 6px;
  padding: 0 9px 0 8px; border-radius: 7px; background: var(--ll-raised-2); color: var(--ll-text);
  font-size: 11.5px; font-weight: 500; white-space: nowrap; cursor: grab; touch-action: none; z-index: 1; }
.ll-tl-mk > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; pointer-events: none; }
.ll-tl-mk > .ll-icon { flex: none; color: var(--ll-text-2); pointer-events: none; }
.ll-tl-mk--reveal > .ll-icon { color: var(--ll-accent); }
.ll-tl-mk--empty { opacity: .65; box-shadow: inset 0 0 0 1px var(--ll-line-strong); background: transparent; }
.ll-tl-mk.is-sel { box-shadow: 0 0 0 2px var(--ll-bg), 0 0 0 4px #F5F5F7; z-index: 2; }
.ll-tl-mk.is-dragging { z-index: 20; cursor: grabbing; box-shadow: 0 8px 22px rgba(0,0,0,.6); }
`;

// ------------------------------------------------------------------ helpers

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** A colour at some brightness, mixed toward the lane background so dim clips keep readable text. */
function dimmed(color, brightness) {
  return mixHex(LANE_BG, color, 0.22 + 0.78 * clamp(brightness ?? 0, 0, 1));
}

function speedText(fx) {
  if (fx.speed === 'slow') return 'Slow light, fades only';
  if (fx.speed === 'steady') return 'Steady light';
  return 'Fast light';
}

const effectName = (id) => model.EFFECTS.find((e) => e.id === id)?.name ?? id;
const CLIP_ICONS = { hold: 'hold', fade: 'fade', pulse: 'pulse', twinkle: 'twinkle', chase: 'chase', rainbow: 'rainbow', blackout: 'moon', reveal: 'lock' };

// ---------------------------------------------------------------- component

/**
 * @param {HTMLElement} host
 * @param {object} ctx  see SPEC.md section 6.3
 * @returns {{destroy():void, visibleWidth():number}}
 */
export function createTimeline(host, ctx) {
  const { store } = ctx;
  const disposers = [];
  let destroyed = false;

  let narrow = false;
  let cw = 600; // visible width of the content area, css px
  let lastZoom = store.get().zoom;
  let pendingAnchor = null;
  let lastUserInput = 0;
  let drag = null; // pointer gesture on a clip
  let bg = null; // pointer gesture on empty lane
  let lastTap = null;
  let clipboard = []; // [{trackId, clip}]
  let menu = null; // {el, anchor, close}
  const clipEls = new Map();
  const markerEls = new Map();
  let mdrag = null; // pointer gesture on a marker
  let laneEls = []; // content cells, in track order (not the marker row)
  let scrubbing = null;

  const LABEL = () => (narrow ? 104 : 170);
  const LANE = () => (narrow ? 54 : 46);
  const st = () => store.get();
  const showOf = () => store.get().show;
  const totalOf = () => (showOf() ? model.showDuration(showOf()) : 0);

  // ------------------------------------------------------------------- DOM
  const canvas = (cls) => h('canvas', { class: `ll-tl-cv ${cls}` });
  const waveDim = canvas('ll-tl-cv--wave1');
  const waveBright = canvas('ll-tl-cv--wave2');
  const rulerCanvas = canvas('ll-tl-cv--ruler');
  const gridCanvas = h('canvas', { class: 'll-tl-grid' });

  const headLabel = (text) => h('div', { class: 'll-tl-label ll-tl-label--head' }, text);
  const songsCell = h('div', { class: 'll-tl-cell ll-tl-songs' });
  const sectionsCell = h('div', { class: 'll-tl-cell ll-tl-sections' });
  const waveCell = h('div', { class: 'll-tl-cell ll-tl-wave' }, waveDim, waveBright);
  const flagTxt = h('span', { class: 'll-tl-flagtxt' }, '0:00.0');
  const flag = h('div', { class: 'll-tl-flag' }, flagTxt);
  const rulerCell = h('div', { class: 'll-tl-cell ll-tl-ruler' }, rulerCanvas, flag);
  const songsRow = h('div', { class: 'll-tl-row ll-tl-row--songs' }, headLabel('Songs'), songsCell);
  const sectionsRow = h('div', { class: 'll-tl-row ll-tl-row--sections' }, headLabel('Sections'), sectionsCell);
  const waveRow = h('div', { class: 'll-tl-row ll-tl-row--wave' }, headLabel('Sound'), waveCell);
  const rulerRow = h('div', { class: 'll-tl-row ll-tl-row--ruler' }, headLabel('Time'), rulerCell);
  const headJumps = h('div', { class: 'll-tl-jumps' });
  const headLine = h('div', { class: 'll-tl-line' });
  const head = h('div', { class: 'll-tl-head' }, songsRow, sectionsRow, waveRow, rulerRow, headJumps, headLine);

  const lanesRows = h('div', { class: 'll-tl-rows' });
  const lanesJumps = h('div', { class: 'll-tl-jumps' });
  const lanesLine = h('div', { class: 'll-tl-line' });
  const lanes = h('div', { class: 'll-tl-lanes' }, gridCanvas, lanesRows, lanesJumps, lanesLine);
  const addArea = h('div', { class: 'll-tl-add' });
  const inner = h('div', { class: 'll-tl-inner' }, head, lanes, addArea);
  const scroll = h('div', { class: 'll-tl-scroll' }, inner);
  const emptyFull = h('div', { class: 'll-tl-emptyfull', hidden: true });
  const rootEl = h('div', {
    class: 'll-tl', tabindex: 0, role: 'group', attrs: { 'aria-label': 'Timeline' },
  }, scroll, emptyFull);
  host.appendChild(rootEl);

  // ----------------------------------------------------------------- utils
  function listen(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    disposers.push(() => target.removeEventListener(type, fn, opts));
  }

  function toast(msg, kind = 'info') {
    if (ctx.toast) ctx.toast(msg, kind);
  }

  function seek(t) {
    const total = totalOf();
    const v = clamp(t, 0, total);
    if (ctx.transport && typeof ctx.transport.seek === 'function') ctx.transport.seek(v);
    else store.set({ t: v });
  }

  function setSel(clipIds, trackId) {
    const cur = st().sel;
    store.set({ sel: { clipIds, trackId: trackId === undefined ? cur.trackId : trackId, markerId: null } });
  }

  function setMarkerSel(markerId) {
    store.set({ sel: { clipIds: [], trackId: null, markerId } });
  }

  function focusRoot() {
    if (rootEl.getRootNode().activeElement !== rootEl) rootEl.focus({ preventScroll: true });
  }

  function snapT(t, alt) {
    const s = st();
    if (alt || s.snap === 'off') return Math.round(clamp(t, 0, totalOf()) * 100) / 100;
    return time.snapTime(s.show, t, s.snap);
  }

  /** Four bars of the song playing at show time t. */
  function fourBars(t) {
    const loc = model.locate(showOf(), t);
    if (!loc.segment) return 4;
    return 4 * (loc.segment.beatsPerBar || 4) * time.beatDur(loc.segment);
  }

  function trackById(show, id) {
    return show.tracks.find((tr) => tr.id === id) || null;
  }

  // -------------------------------------------------------------- layout
  function measure() {
    const w = scroll.clientWidth;
    const n = host.clientWidth > 0 && host.clientWidth < 600;
    const changed = n !== narrow;
    narrow = n;
    rootEl.classList.toggle('is-narrow', narrow);
    cw = Math.max(60, w - LABEL());
    rootEl.style.setProperty('--ll-tl-vw', `${Math.max(0, w)}px`);
    return changed;
  }

  function applyWidth() {
    const zoom = st().zoom;
    const W = Math.ceil(totalOf() * zoom) + TAIL;
    rootEl.style.setProperty('--ll-tl-w', `${W}px`);
  }

  const px = (t) => t * st().zoom;

  // ---------------------------------------------------------------- render
  function renderAll() {
    closeMenu();
    const s = st();
    const show = s.show;
    if (!show) return;
    const noSong = !show.segments.length;
    scroll.hidden = noSong;
    emptyFull.hidden = !noSong;
    if (noSong) {
      clear(emptyFull);
      emptyFull.appendChild(h('div', { class: 'll-tl-empty' },
        icon('music', 24),
        h('div', null, 'This show has no song yet. Add a song on the Music page and the timeline will appear here.'),
        h('button', { type: 'button', class: 'll-btn', onClick: () => ctx.navigate('song') }, 'Go to Music')));
      if (!show.fixtures.length) {
        emptyFull.appendChild(h('div', { class: 'll-tl-hint' }, 'You also need lights. Add them on the Lights page.'));
      }
      return;
    }
    applyWidth();
    renderHead(show);
    renderLanes(show);
    paintCanvases();
    paintSelection();
    paintPlayhead();
  }

  function renderHead(show) {
    const starts = model.segmentStarts(show);
    songsRow.hidden = show.segments.length <= 1;
    clear(songsCell);
    show.segments.forEach((seg, i) => {
      const d = model.segmentDur(seg);
      songsCell.appendChild(h('div', { class: 'll-tl-song', style: { left: `${px(starts[i])}px`, width: `${Math.max(1, px(d))}px` }, title: `${seg.title || `Song ${i + 1}`}, ${time.fmtClock(d)}` },
        h('span', null, seg.title || `Song ${i + 1}`), h('span', null, time.fmtClock(d))));
    });
    clear(sectionsCell);
    for (const sec of time.sectionsInShowTime(show)) {
      sectionsCell.appendChild(h('div', { class: 'll-tl-sec', style: { left: `${px(sec.t0)}px`, width: `${Math.max(1, px(sec.t1 - sec.t0))}px` }, title: sec.name },
        h('b', null, sec.name)));
    }
    for (const jumps of [headJumps, lanesJumps]) {
      clear(jumps);
      for (const t of time.jumpTimes(show)) jumps.appendChild(h('div', { class: 'll-tl-jump', style: { left: `${px(t)}px` } }));
    }
  }

  // Clips are soft solid pills in the light's colour (a little toward white), dimmer when the
  // light is dimmer. The effect shows as an icon and its name; moving effects keep a faint rhythm.
  function clipLook(clip, show, revealColor) {
    const col = (c) => resolveColor(c, show, revealColor);
    const c1 = col(clip.color);
    const c2 = col(clip.color2);
    const b1 = clip.brightness ?? 0.8;
    const b2 = clip.brightness2 ?? 0.15;
    const zoom = st().zoom;
    const soft = (c, b) => mixHex(LANE_BG, mixHex(c, '#FFFFFF', 0.3), 0.4 + 0.6 * clamp(b ?? 0, 0, 1));
    let bgCss;
    let chip = false;
    let base;
    switch (clip.effect) {
      case 'fade': {
        const a = soft(c1, b1);
        const b = soft(c2, b2);
        bgCss = `linear-gradient(90deg, ${a}, ${b})`;
        base = luminance(a) > luminance(b) ? a : b;
        break;
      }
      case 'pulse': {
        const loc = model.locate(show, clip.start);
        const beat = loc.segment ? time.beatDur(loc.segment) : 0.5;
        const period = clamp(beat * (clip.every || 1) * zoom, 8, 80);
        base = soft(c1, b1);
        const off = mixHex(base, soft(c1, b2), 0.3);
        bgCss = `repeating-linear-gradient(90deg, ${base} 0px, ${base} ${(period * 0.55).toFixed(1)}px, ${off} ${(period * 0.55).toFixed(1)}px, ${off} ${period.toFixed(1)}px)`;
        break;
      }
      case 'twinkle': {
        base = soft(c1, (b1 + b2) / 2 + 0.2);
        bgCss = `radial-gradient(circle, rgba(255,255,255,.7) 1px, transparent 1.6px) 0 0 / 11px 11px, radial-gradient(circle, rgba(255,255,255,.5) .8px, transparent 1.4px) 5px 6px / 15px 13px, ${base}`;
        break;
      }
      case 'chase': {
        const a = soft(c1, b1);
        const b = soft(c2, Math.max(b2, 0.5));
        bgCss = `repeating-linear-gradient(135deg, ${a} 0 12px, ${mixHex(a, b, 0.6)} 12px 24px)`;
        base = a;
        break;
      }
      case 'rainbow': {
        // one band of the gradient per trip round the wheel, so its width shows the speed
        const loc = model.locate(show, clip.start);
        const beat = loc.segment ? time.beatDur(loc.segment) : 0.5;
        const period = clamp(beat * (clip.every || model.RAINBOW_EVERY) * zoom, 24, 4000);
        const h0 = clip.color === model.REVEAL ? 0 : hexHue(clip.color);
        const stops = [0, 1, 2, 3, 4, 5, 6].map((i) => `${soft(hueHex(h0 + i * 60), b1)} ${((period * i) / 6).toFixed(1)}px`);
        bgCss = `repeating-linear-gradient(90deg, ${stops.join(', ')})`;
        chip = true;
        break;
      }
      case 'blackout':
        return { bgCss: '#0B0B0C', chip: false, text: '#8E8E93' };
      case 'reveal':
        // never coloured: the timeline does not know the answer
        return { bgCss: '#F5F5F7', chip: false, text: '#111114' };
      default:
        base = soft(c1, b1);
        bgCss = base;
    }
    const text = chip ? null : luminance(base) > 0.3 ? '#111114' : '#F5F5F7';
    return { bgCss, chip, text };
  }

  function makeClip(clip, show, revealColor) {
    const zoom = st().zoom;
    const w = Math.max(2, clip.dur * zoom);
    const look = clipLook(clip, show, revealColor);
    const name = clip.name || effectName(clip.effect);
    const showText = w >= Math.min(60, name.length * 6.8 + (look.chip ? 26 : 18));
    const hw = clamp(w * 0.28, 5, 12);
    // fade-out: drawn as the clip's last stretch fading (or, for Blackout, light fading from its start)
    const fadeSecs = Number(clip.fadeOut) > 0 ? Number(clip.fadeOut) * (() => {
      const loc = model.locate(show, clip.effect === 'blackout' ? clip.start : clip.start + clip.dur - 1e-6);
      return loc.segment ? time.beatDur(loc.segment) : 0.5;
    })() : 0;
    const fadePx = Math.min(w, Math.max(8, fadeSecs * zoom));
    const el = h('div', {
      class: `ll-tl-clip ll-tl-clip--${clip.effect}${fadeSecs > 0 ? ' has-fadeout' : ''}`, role: 'button', tabindex: -1, dataset: { id: clip.id },
      title: `${name}: ${time.fmtTime(clip.start)} to ${time.fmtTime(clip.start + clip.dur)}`,
      attrs: { 'aria-label': `${name}, ${time.fmtTime(clip.start)} to ${time.fmtTime(clip.start + clip.dur)}`, 'aria-pressed': 'false' },
      style: { left: `${clip.start * zoom}px`, width: `${w}px`, background: look.bgCss, color: look.text || '#F5F5F7', '--ll-fade': `${Math.min(fadePx, w * 0.6).toFixed(1)}px` },
    },
    fadeSecs > 0 && clip.effect === 'blackout' ? h('span', { class: 'll-tl-fadein', style: { width: `${fadePx.toFixed(1)}px` } }) : null,
    h('span', { class: 'll-tl-h ll-tl-h--l', dataset: { edge: 'l' }, style: { width: `${hw}px` } }),
    showText && w >= name.length * 6.8 + 46 ? icon(CLIP_ICONS[clip.effect] || 'hold', 13) : null,
    showText ? h('span', { class: `ll-tl-cliptext${look.chip ? ' is-chip' : ''}` }, name) : null,
    h('span', { class: 'll-tl-h ll-tl-h--r', dataset: { edge: 'r' }, style: { width: `${hw}px` } }));
    return el;
  }

  function laneLabel(track, index, show) {
    const fx = track.target.type === 'fixture' ? model.fixtureById(show, track.target.id) : null;
    const grp = track.target.type === 'group' ? model.groupById(show, track.target.id) : null;
    let sub;
    if (track.target.type === 'fixture') {
      sub = fx ? h('div', { class: `ll-tl-lblsub ll-tl-lblsub--${fx.speed}`, title: speedText(fx) }, speedText(fx))
        : h('div', { class: 'll-tl-lblsub ll-tl-lblsub--missing' }, 'Light was removed');
    } else if (grp) {
      const n = model.targetFixtureIds(show, track.target).length;
      sub = h('div', { class: 'll-tl-lblsub' }, `Group, ${n} ${n === 1 ? 'light' : 'lights'}`);
    } else {
      sub = h('div', { class: 'll-tl-lblsub ll-tl-lblsub--missing' }, 'Group was removed');
    }
    const name = model.targetName(show, track.target);
    const btn = h('button', {
      type: 'button', class: 'll-tl-menubtn', title: 'Track options', attrs: { 'aria-label': `Options for ${name}`, 'aria-haspopup': 'menu' },
      onClick: (e) => {
        e.stopPropagation();
        openMenu(btn, [
          { label: 'Move up', disabled: index === 0, onClick: () => moveTrack(track.id, -1) },
          { label: 'Move down', disabled: index === show.tracks.length - 1, onClick: () => moveTrack(track.id, 1) },
          { label: 'Remove track', danger: true, onClick: () => removeTrack(track.id) },
        ], 'right');
      },
    }, icon('chevronDown', 16));
    return h('div', { class: 'll-tl-label' },
      h('div', { class: 'll-tl-lbltext' }, h('div', { class: 'll-tl-lblname', title: name }, name), sub), btn);
  }

  function renderMarkers(show) {
    markerEls.clear();
    const states = ctx.api?.getStates?.() || {};
    const content = h('div', { class: 'll-tl-content', dataset: { markers: '1' } });
    for (const m of show.markers || []) {
      const name = markerName(m, states, show);
      const empty = m.kind === 'reveal' ? !(m.a && m.b) : !(m.run && m.run.entity);
      const el = h('div', {
        class: `ll-tl-mk ll-tl-mk--${m.kind === 'reveal' ? 'reveal' : 'run'}${empty ? ' ll-tl-mk--empty' : ''}`,
        role: 'button', tabindex: -1, dataset: { id: m.id },
        title: `${name} at ${time.fmtTime(m.t)}`,
        attrs: { 'aria-label': `${m.kind === 'reveal' ? 'Reveal marker' : 'Marker'} ${name} at ${time.fmtTime(m.t)}`, 'aria-pressed': 'false' },
        style: { left: `${px(m.t)}px` },
      }, icon(m.kind === 'reveal' ? 'lock' : 'bolt', 14), h('span', null, name));
      markerEls.set(m.id, el);
      content.appendChild(el);
    }
    const addBtn = h('button', {
      type: 'button', class: 'll-tl-menubtn', title: 'Add a marker at the playhead',
      attrs: { 'aria-label': 'Add a Home Assistant marker at the playhead' },
      onClick: (e) => { e.stopPropagation(); addMarkerAt(st().t, false); },
    }, icon('plus', 16));
    const label = h('div', { class: 'll-tl-label' },
      h('div', { class: 'll-tl-lbltext' },
        h('div', { class: 'll-tl-lblname', title: 'Home Assistant' }, 'Home Assistant'),
        h('div', { class: 'll-tl-lblsub', title: 'Scenes, scripts, automations and light effects' }, 'Scenes and effects')),
      addBtn);
    lanesRows.appendChild(h('div', { class: 'll-tl-lane ll-tl-row ll-tl-lane--markers' }, label, content));
  }

  function renderLanes(show) {
    clear(lanesRows);
    clipEls.clear();
    laneEls = [];
    renderMarkers(show);
    const revealColor = ctx.revealColor ? ctx.revealColor() : show.reveal.rehearsalColor;
    show.tracks.forEach((track, i) => {
      const content = h('div', { class: 'll-tl-content', dataset: { track: track.id } });
      for (const clip of track.clips) {
        const el = makeClip(clip, show, revealColor);
        clipEls.set(clip.id, el);
        content.appendChild(el);
      }
      laneEls.push(content);
      lanesRows.appendChild(h('div', { class: 'll-tl-lane ll-tl-row', dataset: { track: track.id } }, laneLabel(track, i, show), content));
    });
    renderAdd(show);
  }

  function renderAdd(show) {
    clear(addArea);
    if (!show.fixtures.length) {
      addArea.appendChild(h('div', { class: 'll-tl-empty' },
        icon('bolt', 22),
        h('div', null, 'No lights yet. Add your lights on the Lights page, then come back to give each one something to do.'),
        h('button', { type: 'button', class: 'll-btn', onClick: () => ctx.navigate('lights') }, 'Go to Lights')));
      return;
    }
    const free = freeTargets(show);
    const btn = h('button', {
      type: 'button', class: 'll-btn', disabled: !free.length, attrs: { 'aria-haspopup': 'menu' },
      title: free.length ? 'Add a track for a light or group' : 'Every light and group already has a track',
      onClick: () => {
        const items = [];
        const lightsFree = free.filter((f) => f.type === 'fixture');
        const groupsFree = free.filter((f) => f.type === 'group');
        if (lightsFree.length) items.push({ header: 'Lights' }, ...lightsFree.map((f) => ({ label: f.name, onClick: () => addTrack(f) })));
        if (groupsFree.length) items.push({ header: 'Groups' }, ...groupsFree.map((f) => ({ label: f.name, onClick: () => addTrack(f) })));
        openMenu(btn, items, 'left');
      },
    }, icon('plus', 16), 'Add track');
    addArea.appendChild(btn);
    if (!show.tracks.length) addArea.appendChild(h('div', { class: 'll-tl-hint' }, 'Add a track for each light or group you want to give something to do.'));
  }

  function freeTargets(show) {
    const used = new Set(show.tracks.map((tr) => `${tr.target.type}:${tr.target.id}`));
    const out = [];
    for (const f of show.fixtures) if (!used.has(`fixture:${f.id}`)) out.push({ type: 'fixture', id: f.id, name: f.name });
    for (const g of show.groups) if (!used.has(`group:${g.id}`)) out.push({ type: 'group', id: g.id, name: g.name });
    return out;
  }

  function paintSelection() {
    const ids = new Set(st().sel.clipIds);
    for (const [id, el] of clipEls) {
      const on = ids.has(id);
      el.classList.toggle('is-sel', on);
      el.setAttribute('aria-pressed', String(on));
    }
    const mk = st().sel.markerId;
    for (const [id, el] of markerEls) {
      el.classList.toggle('is-sel', id === mk);
      el.setAttribute('aria-pressed', String(id === mk));
    }
  }

  // ------------------------------------------------------------- canvases
  function sizeCanvas(c, w, hgt) {
    const dpr = window.devicePixelRatio || 1;
    const bw = Math.max(1, Math.round(w * dpr));
    const bh = Math.max(1, Math.round(hgt * dpr));
    if (c.width !== bw || c.height !== bh) { c.width = bw; c.height = bh; }
    c.style.width = `${w}px`;
    c.style.height = `${hgt}px`;
    const g = c.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, hgt);
    return g;
  }

  function paintCanvases() {
    const show = showOf();
    if (!show || !show.segments.length || scroll.hidden) return;
    drawWave(show);
    drawRuler(show);
    drawGrid(show);
    clipWave();
  }

  function drawWave(show) {
    const zoom = st().zoom;
    const left = scroll.scrollLeft;
    const starts = model.segmentStarts(show);
    const gd = sizeCanvas(waveDim, cw, WAVE_H);
    const gb = sizeCanvas(waveBright, cw, WAVE_H);
    gd.fillStyle = '#48484D';
    gb.fillStyle = '#C7C7CC';
    const BAR = 3;
    show.segments.forEach((seg, i) => {
      const d = model.segmentDur(seg);
      const x0 = Math.max(left, starts[i] * zoom);
      const x1 = Math.min(left + cw, (starts[i] + d) * zoom);
      if (!(x1 > x0)) return;
      const peaks = seg.peaks || [];
      const pps = seg.peaksPerSec || 10;
      if (!peaks.length) {
        for (const g of [gd, gb]) {
          g.save();
          g.strokeStyle = g === gd ? 'rgba(142,142,147,.5)' : 'rgba(199,199,204,.85)';
          g.lineWidth = 1;
          g.setLineDash([4, 4]);
          g.beginPath();
          g.moveTo(x0 - left, WAVE_H / 2 + 0.5);
          g.lineTo(x1 - left, WAVE_H / 2 + 0.5);
          g.stroke();
          g.restore();
        }
        return;
      }
      const first = Math.floor(x0 / BAR) * BAR;
      for (let x = first; x < x1; x += BAR) {
        const a = seg.in + (x / zoom - starts[i]);
        const b = seg.in + ((x + BAR) / zoom - starts[i]);
        let ia = Math.floor(a * pps);
        let ib = Math.max(ia, Math.ceil(b * pps) - 1);
        ia = clamp(ia, 0, peaks.length - 1);
        ib = clamp(ib, ia, peaks.length - 1);
        let v = 0;
        for (let k = ia; k <= ib; k++) if (peaks[k] > v) v = peaks[k];
        const bh = Math.max(1.5, v * (WAVE_H - 6));
        const y = (WAVE_H - bh) / 2;
        gd.fillRect(x - left, y, 2, bh);
        gb.fillRect(x - left, y, 2, bh);
      }
    });
  }

  /** Bars before the playhead use the bright canvas; the rest show the dim one underneath. */
  function clipWave() {
    const x = clamp(st().t * st().zoom - scroll.scrollLeft, 0, cw);
    waveBright.style.clipPath = `inset(0 ${(cw - x).toFixed(1)}px 0 0)`;
  }

  function drawRuler(show) {
    const zoom = st().zoom;
    const left = scroll.scrollLeft;
    const g = sizeCanvas(rulerCanvas, cw, RULER_H);
    const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300];
    const step = steps.find((s) => s * zoom >= 70) || 600;
    const minor = step >= 5 ? (step % 5 === 0 ? step / 5 : step / 3) : step / 2;
    g.strokeStyle = 'rgba(142,142,147,.45)';
    g.fillStyle = '#8E8E93';
    g.font = '500 10.5px -apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif';
    g.textBaseline = 'middle';
    g.lineWidth = 1;
    const total = model.showDuration(show);
    const t0 = Math.floor(left / zoom / minor) * minor;
    const t1 = (left + cw) / zoom;
    g.beginPath();
    if (minor * zoom >= 5) {
      for (let t = t0; t <= t1; t += minor) {
        if (t > total + EPS) break;
        const x = Math.round(t * zoom - left) + 0.5;
        g.moveTo(x, RULER_H - 5);
        g.lineTo(x, RULER_H);
      }
    }
    for (let t = Math.floor(left / zoom / step) * step; t <= t1; t += step) {
      if (t > total + EPS) break;
      const x = Math.round(t * zoom - left) + 0.5;
      g.moveTo(x, RULER_H - 11);
      g.lineTo(x, RULER_H);
    }
    g.stroke();
    for (let t = Math.floor(left / zoom / step) * step; t <= t1; t += step) {
      if (t > total + EPS) break;
      g.fillText(time.fmtClock(t), Math.round(t * zoom - left) + 4, 8);
    }
  }

  function drawGrid(show) {
    const zoom = st().zoom;
    const left = scroll.scrollLeft;
    const H = (show.tracks.length + 1) * LANE(); // + the Home Assistant row
    gridCanvas.hidden = H === 0;
    gridCanvas.style.marginBottom = `-${H}px`;
    if (H === 0) return;
    const g = sizeCanvas(gridCanvas, cw, H);
    const starts = model.segmentStarts(show);
    const t0 = left / zoom - 0.5;
    const t1 = (left + cw) / zoom + 0.5;
    show.segments.forEach((seg, i) => {
      const d = model.segmentDur(seg);
      const a = Math.max(t0, starts[i]);
      const b = Math.min(t1, starts[i] + d);
      if (!(b > a)) return;
      const barDur = time.beatDur(seg) * (seg.beatsPerBar || 4);
      const every = Math.max(1, Math.ceil(7 / (zoom * barDur)));
      const lines = time.gridLines(show, a, b);
      g.lineWidth = 1;
      for (const kind of ['beat', 'bar']) {
        if (kind === 'beat' && zoom < 20) continue;
        g.strokeStyle = kind === 'bar' ? 'rgba(255,255,255,.07)' : 'rgba(255,255,255,.03)';
        g.beginPath();
        for (const l of lines) {
          if (l.kind !== kind) continue;
          if (kind === 'bar' && (l.bar - 1) % every !== 0) continue;
          const x = Math.round(l.t * zoom - left) + 0.5;
          g.moveTo(x, 0);
          g.lineTo(x, H);
        }
        g.stroke();
      }
    });
  }

  // ------------------------------------------------------------- playhead
  function paintPlayhead() {
    const s = st();
    if (!s.show || scroll.hidden) return;
    const x = s.t * s.zoom;
    const tf = `translateX(${x}px)`;
    headLine.style.transform = tf;
    lanesLine.style.transform = tf;
    flag.style.transform = tf;
    flagTxt.style.transform = x - scroll.scrollLeft < 34 ? 'translateX(-2px)' : '';
    const label = time.fmtTime(s.t);
    if (flagTxt.textContent !== label) flagTxt.textContent = label;
    clipWave();
    if (s.playing !== 'stopped' && !drag && performance.now() - lastUserInput > 1500) {
      const left = scroll.scrollLeft;
      if (x > left + cw - 40 || x < left) scroll.scrollLeft = Math.max(0, x - cw * 0.15);
    }
  }

  // ----------------------------------------------------------------- menu
  function closeMenu() {
    if (!menu) return;
    const m = menu;
    menu = null;
    m.el.remove();
    if (m.anchor && m.anchor.isConnected && m.refocus) { try { m.anchor.focus({ preventScroll: true }); } catch { /* ignore */ } }
  }

  function openMenu(anchor, items, align = 'left') {
    closeMenu();
    const el = h('div', { class: 'll-tl-menu', role: 'menu' });
    const buttons = [];
    for (const it of items) {
      if (it.header) { el.appendChild(h('div', { class: 'll-tl-menuhead' }, it.header)); continue; }
      const b = h('button', {
        type: 'button', role: 'menuitem', class: it.danger ? 'is-danger' : '', disabled: !!it.disabled,
        onClick: () => { closeMenu(); it.onClick && it.onClick(); },
      }, it.label);
      buttons.push(b);
      el.appendChild(b);
    }
    el.addEventListener('keydown', (e) => {
      const i = buttons.indexOf(e.target);
      if (e.key === 'ArrowDown') { e.preventDefault(); buttons[(i + 1) % buttons.length]?.focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); buttons[(i - 1 + buttons.length) % buttons.length]?.focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (menu) menu.refocus = true; closeMenu(); }
    });
    rootEl.appendChild(el);
    // position: fixed is relative to the page unless an ancestor contains it; measure where 0,0 really is
    const origin = el.getBoundingClientRect();
    const a = anchor.getBoundingClientRect();
    const mw = el.offsetWidth;
    const mh = el.offsetHeight;
    let x = align === 'right' ? a.right - mw : a.left;
    let y = a.bottom + 4;
    if (y + mh > window.innerHeight - 8) y = Math.max(8, a.top - mh - 4);
    x = clamp(x, 8, Math.max(8, window.innerWidth - mw - 8));
    el.style.left = `${x - origin.left}px`;
    el.style.top = `${y - origin.top}px`;
    menu = { el, anchor, refocus: false };
    buttons.find((b) => !b.disabled)?.focus({ preventScroll: true });
  }

  listen(window, 'pointerdown', (e) => {
    if (!menu) return;
    const path = e.composedPath ? e.composedPath() : [];
    if (path.includes(menu.el) || path.includes(menu.anchor)) return;
    closeMenu();
  }, true);

  // ------------------------------------------------------- track actions
  function addTrack(target) {
    store.update((d) => { d.tracks.push(model.newTrack({ type: target.type, id: target.id })); }, { label: 'Add track' });
  }

  function moveTrack(trackId, dir) {
    store.update((d) => {
      const i = d.tracks.findIndex((tr) => tr.id === trackId);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= d.tracks.length) return;
      [d.tracks[i], d.tracks[j]] = [d.tracks[j], d.tracks[i]];
    }, { label: 'Move track' });
  }

  async function removeTrack(trackId) {
    const show = showOf();
    const track = trackById(show, trackId);
    if (!track) return;
    if (track.clips.length) {
      const n = track.clips.length;
      const ok = await ctx.confirm(`Remove the track for ${model.targetName(show, track.target)}? Its ${n} ${n === 1 ? 'clip' : 'clips'} will go too. You can undo this.`, 'Remove track');
      if (!ok || destroyed) return;
    }
    const gone = new Set(track.clips.map((c) => c.id));
    store.update((d) => { d.tracks = d.tracks.filter((tr) => tr.id !== trackId); }, { label: 'Remove track' });
    const sel = st().sel;
    if (sel.clipIds.some((id) => gone.has(id))) setSel(sel.clipIds.filter((id) => !gone.has(id)), null);
  }

  // ------------------------------------------------------ free-space maths
  const fits = (spans, start, dur, total) => start >= -EPS && start + dur <= total + EPS
    && spans.every((c) => start + dur <= c.start + EPS || start >= c.end - EPS);

  /** Free gap {lo, hi} around show time t on a track, or null if t is inside a clip. */
  function gapAt(clips, t, total, skip) {
    let lo = 0;
    let hi = total;
    for (const c of clips) {
      if (skip && skip.has(c.id)) continue;
      const e = c.start + c.dur;
      if (t > c.start + EPS && t < e - EPS) return null;
      if (e <= t + EPS) lo = Math.max(lo, e);
      else if (c.start >= t - EPS) hi = Math.min(hi, c.start);
    }
    return { lo, hi };
  }

  /** Best start and length for a new clip near rawT. */
  function fitNew(clips, rawT, snapped, desired) {
    const total = totalOf();
    const gap = gapAt(clips, rawT, total);
    if (!gap || gap.hi - gap.lo < MIN_DUR - EPS) return null;
    const start = clamp(snapped, gap.lo, gap.hi - MIN_DUR);
    const dur = Math.min(desired, gap.hi - start);
    return { start, dur };
  }

  /** How far (seconds) a set of clips may move, given the clips that stay put. */
  function moveBounds(show, items) {
    const moving = new Set(items.map((i) => i.id));
    const total = model.showDuration(show);
    let lo = -Infinity;
    let hi = Infinity;
    for (const it of items) {
      const tr = trackById(show, it.trackId);
      let prevEnd = 0;
      let nextStart = total;
      for (const c of tr.clips) {
        if (moving.has(c.id)) continue;
        const e = c.start + c.dur;
        if (e <= it.start + EPS) prevEnd = Math.max(prevEnd, e);
        else if (c.start >= it.start + it.dur - EPS) nextStart = Math.min(nextStart, c.start);
      }
      lo = Math.max(lo, prevEnd - it.start);
      hi = Math.min(hi, nextStart - (it.start + it.dur));
    }
    if (lo > hi) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
    return { lo: Math.min(lo, 0), hi: Math.max(hi, 0) };
  }

  /** Where a clip of this length can sit on another track, close to wanted. Null if it does not fit. */
  function fitInTrack(track, wanted, dur, skipId) {
    const total = totalOf();
    const s = clamp(wanted, 0, Math.max(0, total - dur));
    const centre = s + dur / 2;
    const gap = gapAt(track.clips, centre, total, new Set([skipId]));
    if (!gap || gap.hi - gap.lo < dur - EPS) return null;
    return clamp(s, gap.lo, gap.hi - dur);
  }

  function selectedItems(show) {
    const items = [];
    for (const id of st().sel.clipIds) {
      const f = model.findClip(show, id);
      if (f) items.push({ id, trackId: f.track.id, start: f.clip.start, dur: f.clip.dur });
    }
    return items;
  }

  // ------------------------------------------------------- clip gestures
  function laneAtY(y) {
    for (const el of laneEls) {
      const r = el.getBoundingClientRect();
      if (y >= r.top && y < r.bottom) return el;
    }
    return null;
  }

  function onLanePointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const laneEl = e.target.closest ? e.target.closest('.ll-tl-content') : null;
    if (!laneEl) return;
    lastUserInput = performance.now();
    const mkEl = laneEl.dataset.markers ? e.target.closest('.ll-tl-mk') : null;
    const clipEl = laneEl.dataset.markers ? null : e.target.closest('.ll-tl-clip');
    if (mkEl) startMarkerGesture(e, mkEl);
    else if (clipEl) startClipGesture(e, clipEl, laneEl);
    else bg = { x: e.clientX, y: e.clientY, moved: false, laneEl, pointerId: e.pointerId, id: e.pointerId };
  }

  // ----------------------------------------------------- marker gestures
  function startMarkerGesture(e, mkEl) {
    const id = mkEl.dataset.id;
    const m = (showOf().markers || []).find((x) => x.id === id);
    if (!m) return;
    if (st().sel.markerId !== id) setMarkerSel(id);
    mdrag = { pointerId: e.pointerId, x0: e.clientX, started: false, id, t0: m.t, t: m.t };
    try { lanesRows.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (e.pointerType === 'mouse') e.preventDefault();
  }

  function moveMarkerDrag(e) {
    const dxPx = e.clientX - mdrag.x0;
    if (!mdrag.started) {
      if (Math.abs(dxPx) < DRAG_PX) return;
      mdrag.started = true;
      rootEl.classList.add('is-dragging');
      markerEls.get(mdrag.id)?.classList.add('is-dragging');
    }
    mdrag.t = clamp(snapT(mdrag.t0 + dxPx / st().zoom, e.altKey), 0, totalOf());
    const el = markerEls.get(mdrag.id);
    if (el) el.style.left = `${px(mdrag.t)}px`;
  }

  function endMarkerDrag(commit) {
    const d = mdrag;
    mdrag = null;
    rootEl.classList.remove('is-dragging');
    try { lanesRows.releasePointerCapture(d.pointerId); } catch { /* ignore */ }
    if (!d.started) return;
    if (commit && Math.abs(d.t - d.t0) > EPS) {
      store.update((dr) => {
        const m = (dr.markers || []).find((x) => x.id === d.id);
        if (m) m.t = d.t;
      }, { label: 'Move marker' });
    } else renderAll();
  }

  function addMarkerAt(rawT, alt) {
    const t = snapT(clamp(rawT, 0, totalOf()), alt);
    const marker = model.newMarker({ t });
    store.update((d) => {
      if (!Array.isArray(d.markers)) d.markers = [];
      d.markers.push(marker);
      d.markers.sort((a, b) => a.t - b.t);
    }, { label: 'Add marker' });
    setMarkerSel(marker.id);
  }

  function deleteMarker(id) {
    store.update((d) => { d.markers = (d.markers || []).filter((m) => m.id !== id); }, { label: 'Delete marker' });
    setMarkerSel(null);
  }

  function nudgeMarker(dir) {
    const show = showOf();
    const m = (show.markers || []).find((x) => x.id === st().sel.markerId);
    if (!m) return false;
    const loc = model.locate(show, m.t);
    const beat = loc.segment ? time.beatDur(loc.segment) : 0.5;
    let t = m.t + dir * (st().snap === 'bar' && loc.segment ? beat * (loc.segment.beatsPerBar || 4) : beat);
    if (st().snap !== 'off') {
      const snapped = time.snapTime(show, t, st().snap);
      if (Math.abs(snapped - m.t) > EPS && Math.sign(snapped - m.t) === dir) t = snapped;
    }
    t = clamp(t, 0, totalOf());
    if (Math.abs(t - m.t) < EPS) return true;
    store.update((d) => {
      const x = (d.markers || []).find((y) => y.id === m.id);
      if (x) x.t = t;
    }, { label: 'Nudge marker' });
    return true;
  }

  function startClipGesture(e, clipEl, laneEl) {
    const show = showOf();
    const id = clipEl.dataset.id;
    const trackId = laneEl.dataset.track;
    const ids = st().sel.clipIds;
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    let pendingToggle = false;
    let pendingCollapse = false;
    if (additive) {
      if (!ids.includes(id)) setSel([...ids, id], trackId);
      else pendingToggle = true;
    } else if (!ids.includes(id)) setSel([id], trackId);
    else pendingCollapse = ids.length > 1;
    const edge = e.target.dataset ? e.target.dataset.edge : undefined;
    const kind = edge === 'l' ? 'resizeL' : edge === 'r' ? 'resizeR' : 'move';
    const found = model.findClip(show, id);
    if (!found) return;
    const primary = { id, trackId, start: found.clip.start, dur: found.clip.dur };
    const items = kind === 'move' ? selectedItems(show) : [primary];
    if (!items.find((i) => i.id === id)) items.push(primary);
    drag = {
      kind, pointerId: e.pointerId, x0: e.clientX, y0: e.clientY, started: false, id, primary, items,
      bounds: moveBounds(show, items), pendingToggle, pendingCollapse, target: null, dt: 0, newStart: primary.start, newDur: primary.dur,
    };
    try { lanesRows.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (e.pointerType === 'mouse') e.preventDefault();
  }

  function onPointerMove(e) {
    if (bg && e.pointerId === bg.pointerId && !drag) {
      if (Math.hypot(e.clientX - bg.x, e.clientY - bg.y) > DRAG_PX) bg.moved = true;
    }
    if (mdrag && e.pointerId === mdrag.pointerId) { moveMarkerDrag(e); return; }
    if (!drag || e.pointerId !== drag.pointerId) return;
    const dxPx = e.clientX - drag.x0;
    const dyPx = e.clientY - drag.y0;
    if (!drag.started) {
      if (Math.hypot(dxPx, dyPx) < DRAG_PX) return;
      drag.started = true;
      rootEl.classList.add('is-dragging');
      for (const it of drag.items) clipEls.get(it.id)?.classList.add('is-dragging');
    }
    const s = st();
    const zoom = s.zoom;
    const dx = dxPx / zoom;
    const p = drag.primary;
    const total = totalOf();
    const prim = clipEls.get(drag.id);
    if (drag.kind === 'move') {
      const wanted = snapT(p.start + dx, e.altKey) - p.start;
      const dt = clamp(wanted, drag.bounds.lo, drag.bounds.hi);
      drag.dt = dt;
      drag.target = null;
      for (const it of drag.items) {
        const el = clipEls.get(it.id);
        if (el) { el.style.left = `${(it.start + dt) * zoom}px`; el.style.transform = ''; }
      }
      if (drag.items.length === 1) {
        const lane = laneAtY(e.clientY);
        if (lane && lane.dataset.track !== p.trackId) {
          const tr = trackById(s.show, lane.dataset.track);
          const wantStart = p.start + wanted;
          const spot = tr ? fitInTrack(tr, wantStart, p.dur, p.id) : null;
          if (spot !== null) {
            drag.target = { trackId: tr.id, start: spot };
            const from = prim.parentElement.getBoundingClientRect();
            const to = lane.getBoundingClientRect();
            prim.style.left = `${spot * zoom}px`;
            prim.style.transform = `translateY(${to.top - from.top}px)`;
          }
        }
      }
    } else {
      const show = s.show;
      const tr = trackById(show, p.trackId);
      const others = tr.clips.filter((c) => c.id !== p.id);
      if (drag.kind === 'resizeL') {
        let prevEnd = 0;
        for (const c of others) if (c.start + c.dur <= p.start + EPS) prevEnd = Math.max(prevEnd, c.start + c.dur);
        const end = p.start + p.dur;
        const ns = clamp(snapT(p.start + dx, e.altKey), prevEnd, end - MIN_DUR);
        drag.newStart = ns;
        drag.newDur = end - ns;
      } else {
        let nextStart = total;
        for (const c of others) if (c.start >= p.start + p.dur - EPS) nextStart = Math.min(nextStart, c.start);
        const end = clamp(snapT(p.start + p.dur + dx, e.altKey), p.start + MIN_DUR, Math.max(p.start + MIN_DUR, nextStart));
        drag.newStart = p.start;
        drag.newDur = end - p.start;
      }
      if (prim) { prim.style.left = `${drag.newStart * zoom}px`; prim.style.width = `${Math.max(2, drag.newDur * zoom)}px`; }
    }
  }

  function endDrag(commit, e) {
    const d = drag;
    drag = null;
    rootEl.classList.remove('is-dragging');
    try { lanesRows.releasePointerCapture(d.pointerId); } catch { /* ignore */ }
    if (!d.started) {
      if (commit) {
        const ids = st().sel.clipIds;
        if (d.pendingToggle) setSel(ids.filter((i) => i !== d.id));
        else if (d.pendingCollapse) setSel([d.id], d.primary.trackId);
      }
      return;
    }
    if (!commit) { renderAll(); return; }
    const p = d.primary;
    if (d.kind === 'move') {
      if (d.target) {
        const target = d.target;
        store.update((dr) => {
          const from = trackById(dr, p.trackId);
          const to = trackById(dr, target.trackId);
          const i = from.clips.findIndex((c) => c.id === p.id);
          const [clip] = from.clips.splice(i, 1);
          clip.start = target.start;
          to.clips.push(clip);
          model.sortClips(dr);
        }, { label: 'Move clip to another track' });
        setSel([p.id], target.trackId);
      } else if (Math.abs(d.dt) > EPS) {
        const dt = d.dt;
        const ids = new Set(d.items.map((i) => i.id));
        store.update((dr) => {
          for (const tr of dr.tracks) for (const c of tr.clips) if (ids.has(c.id)) c.start = Math.max(0, c.start + dt);
          model.sortClips(dr);
        }, { label: ids.size > 1 ? 'Move clips' : 'Move clip' });
      } else renderAll();
    } else if (Math.abs(d.newStart - p.start) > EPS || Math.abs(d.newDur - p.dur) > EPS) {
      store.update((dr) => {
        const f = model.findClip(dr, p.id);
        if (!f) return;
        f.clip.start = d.newStart;
        f.clip.dur = d.newDur;
        model.sortClips(dr);
      }, { label: 'Resize clip' });
    } else renderAll();
  }

  function onPointerUp(e) {
    if (mdrag && e.pointerId === mdrag.pointerId) { endMarkerDrag(true); return; }
    if (drag && e.pointerId === drag.pointerId) { endDrag(true, e); return; }
    if (bg && e.pointerId === bg.pointerId) {
      const b = bg;
      bg = null;
      if (b.moved || e.type === 'pointercancel') return;
      emptyLaneTap(e, b.laneEl);
    }
  }

  function onPointerCancel(e) {
    if (mdrag && e.pointerId === mdrag.pointerId) endMarkerDrag(false);
    if (drag && e.pointerId === drag.pointerId) endDrag(false, e);
    if (bg && e.pointerId === bg.pointerId) bg = null;
  }

  function emptyLaneTap(e, laneEl) {
    const rect = laneEl.getBoundingClientRect();
    const t = clamp((e.clientX - rect.left) / st().zoom, 0, totalOf());
    if (!(e.shiftKey || e.metaKey || e.ctrlKey) && (st().sel.clipIds.length || st().sel.markerId)) setSel([], null);
    const now = e.timeStamp || performance.now();
    const trackId = laneEl.dataset.markers ? '__markers' : laneEl.dataset.track;
    if (lastTap && lastTap.trackId === trackId && now - lastTap.time < 450 && Math.abs(e.clientX - lastTap.x) < 14) {
      lastTap = null;
      if (laneEl.dataset.markers) addMarkerAt(t, e.altKey);
      else addClipAt(trackId, t, e.altKey);
      return;
    }
    lastTap = { time: now, x: e.clientX, trackId };
    seek(t);
  }

  function addClipAt(trackId, rawT, alt) {
    const show = showOf();
    const tr = trackById(show, trackId);
    if (!tr) return;
    const snapped = snapT(rawT, alt);
    const fit = fitNew(tr.clips, rawT, snapped, fourBars(snapped));
    if (!fit) { toast('There is no room for a clip there.', 'warn'); return; }
    const look = show.looks[0];
    const clip = look ? model.clipFromLook(look, fit.start, fit.dur) : model.newClip({ start: fit.start, dur: fit.dur });
    store.update((d) => {
      trackById(d, trackId).clips.push(clip);
      model.sortClips(d);
    }, { label: 'Add clip' });
    setSel([clip.id], trackId);
  }

  // ------------------------------------------------------- look drag/drop
  function hasLook(e) {
    const types = e.dataTransfer && e.dataTransfer.types;
    return !!types && Array.from(types).includes(LOOK_TYPE);
  }

  let dropMark = [];
  function clearDropMarks() {
    for (const el of dropMark) el.classList.remove('is-drop', 'is-over');
    dropMark = [];
  }

  function onDragOver(e) {
    if (!hasLook(e)) return;
    const laneEl = e.target.closest ? e.target.closest('.ll-tl-content') : null;
    if (!laneEl || laneEl.dataset.markers) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    clearDropMarks();
    const clipEl = e.target.closest('.ll-tl-clip');
    const mark = clipEl || laneEl.parentElement;
    mark.classList.add(clipEl ? 'is-over' : 'is-drop');
    dropMark.push(mark);
  }

  function onDrop(e) {
    if (!hasLook(e)) return;
    const laneEl = e.target.closest ? e.target.closest('.ll-tl-content') : null;
    clearDropMarks();
    if (!laneEl || laneEl.dataset.markers) return;
    e.preventDefault();
    const lookId = e.dataTransfer.getData(LOOK_TYPE);
    const show = showOf();
    const look = show.looks.find((l) => l.id === lookId);
    if (!look) return;
    const trackId = laneEl.dataset.track;
    const clipEl = e.target.closest('.ll-tl-clip');
    if (clipEl) {
      const id = clipEl.dataset.id;
      store.update((d) => {
        const f = model.findClip(d, id);
        if (!f) return;
        Object.assign(f.clip, { effect: look.effect, color: look.color, color2: look.color2, brightness: look.brightness, brightness2: look.brightness2, every: look.every, spread: !!look.spread, fadeOut: Number(look.fadeOut) || 0 });
      }, { label: `Apply ${look.name}` });
      setSel([id], trackId);
      return;
    }
    const tr = trackById(show, trackId);
    const rect = laneEl.getBoundingClientRect();
    const rawT = clamp((e.clientX - rect.left) / st().zoom, 0, totalOf());
    const snapped = snapT(rawT, e.altKey);
    const fit = tr ? fitNew(tr.clips, rawT, snapped, fourBars(snapped)) : null;
    if (!fit) { toast('There is no room for that look there.', 'warn'); return; }
    const clip = model.clipFromLook(look, fit.start, fit.dur);
    store.update((d) => {
      trackById(d, trackId).clips.push(clip);
      model.sortClips(d);
    }, { label: `Add ${look.name}` });
    setSel([clip.id], trackId);
  }

  // -------------------------------------------------------------- keyboard
  function deleteSelected() {
    const ids = new Set(st().sel.clipIds);
    if (!ids.size) return;
    store.update((d) => { for (const tr of d.tracks) tr.clips = tr.clips.filter((c) => !ids.has(c.id)); }, { label: ids.size > 1 ? 'Delete clips' : 'Delete clip' });
    setSel([], null);
  }

  function spansOf(track, extra = []) {
    return [...track.clips.map((c) => ({ start: c.start, end: c.start + c.dur })), ...extra];
  }

  function duplicateSelected() {
    const show = showOf();
    const total = totalOf();
    const picks = selectedItems(show).sort((a, b) => a.start - b.start);
    const placed = [];
    const extra = new Map();
    for (const it of picks) {
      const tr = trackById(show, it.trackId);
      const spans = spansOf(tr, extra.get(tr.id) || []);
      let pos = it.start + it.dur;
      for (let guard = 0; guard < spans.length + 2; guard++) {
        const hit = spans.find((c) => pos < c.end - EPS && pos + it.dur > c.start + EPS);
        if (!hit) break;
        pos = hit.end;
      }
      if (fits(spans, pos, it.dur, total)) {
        placed.push({ srcId: it.id, trackId: tr.id, start: pos });
        extra.set(tr.id, [...(extra.get(tr.id) || []), { start: pos, end: pos + it.dur }]);
      }
    }
    if (!placed.length) { toast('There is no free space after the selected clips.', 'warn'); return; }
    const newIds = [];
    store.update((d) => {
      for (const p of placed) {
        const f = model.findClip(d, p.srcId);
        if (!f) continue;
        const copy = { ...structuredClone(f.clip), id: model.uid('cl'), start: p.start };
        trackById(d, p.trackId).clips.push(copy);
        newIds.push(copy.id);
      }
      model.sortClips(d);
    }, { label: placed.length > 1 ? 'Duplicate clips' : 'Duplicate clip' });
    setSel(newIds);
    if (placed.length < picks.length) toast('Some clips had no free space after them.', 'info');
  }

  function copySelected() {
    const show = showOf();
    clipboard = [];
    for (const id of st().sel.clipIds) {
      const f = model.findClip(show, id);
      if (f) clipboard.push({ trackId: f.track.id, clip: structuredClone(f.clip) });
    }
    if (clipboard.length) toast(`Copied ${clipboard.length} ${clipboard.length === 1 ? 'clip' : 'clips'}`, 'info');
  }

  function pasteClipboard() {
    if (!clipboard.length) return;
    const show = showOf();
    const total = totalOf();
    const base = Math.min(...clipboard.map((c) => c.clip.start));
    const t = st().t;
    const extra = new Map();
    const placed = [];
    for (const entry of [...clipboard].sort((a, b) => a.clip.start - b.clip.start)) {
      const tr = trackById(show, entry.trackId);
      if (!tr) continue;
      const start = t + (entry.clip.start - base);
      const spans = spansOf(tr, extra.get(tr.id) || []);
      if (fits(spans, start, entry.clip.dur, total)) {
        placed.push({ entry, trackId: tr.id, start });
        extra.set(tr.id, [...(extra.get(tr.id) || []), { start, end: start + entry.clip.dur }]);
      }
    }
    if (!placed.length) { toast('There is no free space at the playhead on that track.', 'warn'); return; }
    const newIds = [];
    store.update((d) => {
      for (const p of placed) {
        const copy = { ...structuredClone(p.entry.clip), id: model.uid('cl'), start: p.start };
        trackById(d, p.trackId).clips.push(copy);
        newIds.push(copy.id);
      }
      model.sortClips(d);
    }, { label: placed.length > 1 ? 'Paste clips' : 'Paste clip' });
    setSel(newIds, placed[0].trackId);
    if (placed.length < clipboard.length) toast('Some clips had no free space and were skipped.', 'info');
  }

  function nudge(dir) {
    const show = showOf();
    const items = selectedItems(show);
    if (!items.length) return false;
    const first = items.slice().sort((a, b) => a.start - b.start)[0];
    const loc = model.locate(show, first.start);
    const beat = loc.segment ? time.beatDur(loc.segment) : 0.5;
    const unit = st().snap === 'bar' && loc.segment ? beat * (loc.segment.beatsPerBar || 4) : beat;
    let dt = dir * unit;
    if (st().snap !== 'off') {
      const target = time.snapTime(show, first.start + dt, st().snap);
      if (Math.abs(target - first.start) > EPS && Math.sign(target - first.start) === dir) dt = target - first.start;
    }
    const b = moveBounds(show, items);
    dt = clamp(dt, b.lo, b.hi);
    if (Math.abs(dt) < EPS) return true;
    const ids = new Set(items.map((i) => i.id));
    store.update((d) => {
      for (const tr of d.tracks) for (const c of tr.clips) if (ids.has(c.id)) c.start += dt;
      model.sortClips(d);
    }, { label: ids.size > 1 ? 'Nudge clips' : 'Nudge clip' });
    return true;
  }

  function onKeyDown(e) {
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (menu && e.target.closest && e.target.closest('.ll-tl-menu')) return;
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key;
    if (key === 'Escape') {
      if (mdrag) { e.preventDefault(); endMarkerDrag(false); return; }
      if (drag) { e.preventDefault(); endDrag(false, e); return; }
      if (st().sel.clipIds.length || st().sel.markerId) { e.preventDefault(); setSel([], null); }
      return;
    }
    if (drag || mdrag) return;
    if (st().sel.markerId && !mod && !e.altKey) {
      if (key === 'Delete' || key === 'Backspace') { e.preventDefault(); deleteMarker(st().sel.markerId); return; }
      if (key === 'ArrowLeft' || key === 'ArrowRight') { if (nudgeMarker(key === 'ArrowRight' ? 1 : -1)) e.preventDefault(); return; }
    }
    if ((key === 'Delete' || key === 'Backspace') && !mod) {
      if (st().sel.clipIds.length) { e.preventDefault(); deleteSelected(); }
    } else if (mod && (key === 'd' || key === 'D')) {
      e.preventDefault();
      if (st().sel.clipIds.length) duplicateSelected();
    } else if (mod && (key === 'c' || key === 'C')) {
      if (st().sel.clipIds.length) { e.preventDefault(); copySelected(); }
    } else if (mod && (key === 'v' || key === 'V')) {
      e.preventDefault();
      pasteClipboard();
    } else if (mod && (key === 'a' || key === 'A')) {
      e.preventDefault();
      const show = showOf();
      const all = show.tracks.flatMap((tr) => tr.clips.map((c) => c.id));
      setSel(all, show.tracks.find((tr) => tr.clips.length)?.id ?? null);
    } else if (!mod && !e.altKey && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      if (nudge(key === 'ArrowRight' ? 1 : -1)) e.preventDefault();
    }
  }

  // ------------------------------------------------------ seeking by drag
  function bindScrub(cell) {
    cell.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      lastUserInput = performance.now();
      focusRoot();
      scrubbing = { pointerId: e.pointerId, cell };
      try { cell.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      scrubTo(e);
    });
    cell.addEventListener('pointermove', (e) => { if (scrubbing && scrubbing.pointerId === e.pointerId) scrubTo(e); });
    const stop = (e) => {
      if (!scrubbing || scrubbing.pointerId !== e.pointerId) return;
      try { cell.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      scrubbing = null;
    };
    cell.addEventListener('pointerup', stop);
    cell.addEventListener('pointercancel', stop);
  }

  function scrubTo(e) {
    const rect = scrubbing.cell.getBoundingClientRect();
    seek((e.clientX - rect.left) / st().zoom);
  }
  bindScrub(rulerCell);
  bindScrub(waveCell);
  bindScrub(sectionsCell);

  // ----------------------------------------------------------- wire events
  lanesRows.addEventListener('pointerdown', onLanePointerDown);
  lanesRows.addEventListener('pointermove', onPointerMove);
  lanesRows.addEventListener('pointerup', onPointerUp);
  lanesRows.addEventListener('pointercancel', onPointerCancel);
  lanesRows.addEventListener('dragover', onDragOver);
  lanesRows.addEventListener('dragleave', (e) => { if (!lanesRows.contains(e.relatedTarget)) clearDropMarks(); });
  lanesRows.addEventListener('drop', onDrop);
  rootEl.addEventListener('keydown', onKeyDown);
  rootEl.addEventListener('pointerdown', (e) => {
    const inButton = e.target.closest && e.target.closest('button, .ll-tl-menu');
    if (!inButton) focusRoot();
  });

  listen(scroll, 'scroll', () => { paintCanvases(); }, { passive: true });
  listen(scroll, 'wheel', (e) => {
    lastUserInput = performance.now();
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    const rect = scroll.getBoundingClientRect();
    const sx = Math.max(0, e.clientX - rect.left - LABEL());
    const zoom = st().zoom;
    pendingAnchor = { t: (scroll.scrollLeft + sx) / zoom, sx };
    const scale = e.deltaMode === 1 ? 0.05 : 0.0025;
    store.set({ zoom: clamp(zoom * Math.exp(-e.deltaY * scale), 2, 60) });
    pendingAnchor = null;
  }, { passive: false });
  listen(scroll, 'touchstart', () => { lastUserInput = performance.now(); }, { passive: true });

  // -------------------------------------------------------------- store
  const onStore = (state, changed) => {
    if (destroyed) return;
    if (changed.has('zoom') || changed.has('show') || changed.has('revealPreview')) {
      if (changed.has('zoom') && state.zoom !== lastZoom) {
        const old = lastZoom;
        let anchor = pendingAnchor;
        if (!anchor) {
          const sx = state.t * old - scroll.scrollLeft;
          anchor = sx >= 0 && sx <= cw ? { t: state.t, sx } : { t: (scroll.scrollLeft + cw / 2) / old, sx: cw / 2 };
        }
        lastZoom = state.zoom;
        renderAll();
        scroll.scrollLeft = Math.max(0, anchor.t * state.zoom - anchor.sx);
        paintCanvases();
      } else renderAll();
      return;
    }
    if (changed.has('sel')) paintSelection();
  };
  disposers.push(store.subscribe(onStore, ['show', 'sel', 'zoom', 'revealPreview']));
  disposers.push(store.subscribe(() => { if (!destroyed) paintPlayhead(); }, ['t', 'playing']));
  disposers.push(store.subscribe(() => { if (!destroyed) { paintCanvases(); } }, ['snap']));

  let ro = null;
  if (typeof ResizeObserver === 'function') {
    ro = new ResizeObserver(() => {
      if (destroyed) return;
      const changed = measure();
      if (changed) renderAll();
      else paintCanvases();
    });
    ro.observe(host);
    ro.observe(scroll);
    disposers.push(() => ro.disconnect());
  }

  measure();
  renderAll();

  return {
    destroy() {
      if (destroyed) return;
      destroyed = true;
      closeMenu();
      for (const d of disposers.splice(0)) { try { d(); } catch { /* ignore */ } }
      rootEl.remove();
    },
    /** Width in px of the area that shows time (without the track names). Used by the Fit button. */
    visibleWidth() {
      measure();
      return Math.max(60, cw - 8);
    },
  };
}
