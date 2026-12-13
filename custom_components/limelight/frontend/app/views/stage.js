// Room preview: a canvas that shows what the room looks like at a moment in the show.
// Not a routed view. Other screens embed it with createStage(). See SPEC.md section 6.7.

import { h } from '../ui.js';
import { stateAt } from '../../core/render.js';
import { hexToRgb, mixHex } from '../../core/color.js';

export const styles = `
.ll-stage { position: relative; width: 100%; height: 100%; min-height: var(--ll-stage-min, 280px); max-height: min(78vh, 780px);
  border-radius: 14px; overflow: hidden; background: #0B0A0E; border: none; touch-action: manipulation; user-select: none; -webkit-user-select: none; }
.ll-stage--edit { cursor: crosshair; }
.ll-stage-canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.ll-stage-pins { position: absolute; inset: 0; pointer-events: none; }
.ll-stage-pin { position: absolute; width: 44px; height: 44px; margin: -22px 0 0 -22px; padding: 0; border: 0; border-radius: 50%;
  background: transparent; pointer-events: auto; cursor: grab; touch-action: none; -webkit-tap-highlight-color: transparent; }
.ll-stage-pin::after { content: ''; position: absolute; inset: 9px; border-radius: 50%; border: 1.5px dashed transparent; transition: border-color .12s, background .12s; }
.ll-stage-pin:hover::after { border-color: rgba(255,255,255,.55); background: rgba(255,255,255,.06); }
.ll-stage-pin:focus-visible { outline: none; }
.ll-stage-pin:focus-visible::after { border: 2px solid var(--ll-accent); background: rgba(230,243,156,.12); }
.ll-stage-pin.is-drag { cursor: grabbing; }
.ll-stage-pin.is-drag::after { border: 2px solid var(--ll-accent); }
`;

const WARM_WHITE = '#FFD9A0';
const LABEL_FONT = '500 11px -apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif';
const clamp01 = (v) => Math.min(1, Math.max(0, v));

// ---------------------------------------------------------------- helpers

const photoCache = new Map(); // data URL -> {img, ready}
function loadPhoto(src, onReady) {
  let rec = photoCache.get(src);
  if (!rec) {
    const img = new Image();
    rec = { img, ready: false, failed: false, waiters: new Set() };
    img.onload = () => { rec.ready = true; for (const w of rec.waiters) w(); rec.waiters.clear(); };
    img.onerror = () => { rec.failed = true; rec.waiters.clear(); };
    img.src = src;
    photoCache.set(src, rec);
    if (photoCache.size > 4) photoCache.delete(photoCache.keys().next().value);
  }
  if (!rec.ready && !rec.failed) rec.waiters.add(onReady);
  return rec.ready ? rec.img : null;
}

function colorName(hex, brightness) {
  const [r, g, b] = hexToRgb(hex);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  const v = max / 255;
  const s = max ? d / max : 0;
  let name;
  if (s < 0.18) name = v > 0.85 ? 'white' : 'grey';
  else {
    let hue;
    if (d === 0) hue = 0;
    else if (max === r) hue = ((g - b) / d + 6) % 6;
    else if (max === g) hue = (b - r) / d + 2;
    else hue = (r - g) / d + 4;
    hue *= 60;
    if (hue < 15 || hue >= 345) name = s < 0.55 ? 'pink' : 'red';
    else if (hue < 40) name = s < 0.5 ? 'warm white' : 'orange';
    else if (hue < 65) name = s < 0.45 ? 'warm white' : 'amber';
    else if (hue < 165) name = 'green';
    else if (hue < 200) name = 'teal';
    else if (hue < 255) name = 'blue';
    else if (hue < 290) name = 'purple';
    else name = 'pink';
  }
  const level = brightness >= 0.7 ? 'bright' : brightness >= 0.35 ? 'medium' : 'dim';
  return `${level} ${name}`;
}

function glowColor(fixture, st) {
  if (fixture.kind === 'white') return WARM_WHITE;
  const [r, g, b] = hexToRgb(st.color);
  if (r + g + b < 30) return WARM_WHITE; // plug that is on but carries no color
  return st.color;
}

// -------------------------------------------------------------------- main

/**
 * @param {HTMLElement|ShadowRoot} root element to append the stage to
 * @param {object} ctx app context ({store, revealColor})
 * @param {object} [opts] see SPEC.md 6.7
 */
export function createStage(root, ctx, opts = {}) {
  const { store } = ctx;
  const minHeight = opts.minHeight ?? 280;
  const showLabels = opts.labels !== false;
  const editable = !!opts.editable;

  const canvas = h('canvas', { class: 'll-stage-canvas', attrs: { 'aria-hidden': 'true' } });
  const pinsEl = h('div', { class: 'll-stage-pins' });
  const wrap = h('div', {
    class: `ll-stage${editable ? ' ll-stage--edit' : ''}`,
    style: { '--ll-stage-min': `${minHeight}px`, aspectRatio: '16 / 9' },
    role: 'group',
    attrs: { 'aria-label': 'Room preview' },
  }, canvas, editable ? pinsEl : null);
  root.appendChild(wrap);

  const g = canvas.getContext('2d');
  let cssW = 0;
  let cssH = 0;
  let dpr = 1;
  let raf = 0;
  let alive = true;
  let bg = null; // offscreen background
  let bgKey = '';
  let bgImg = null;
  let aspectKey = '';
  let lastAria = 0;
  let lastAriaText = '';
  let drag = null; // {id, x, y, moved, startX, startY, pointerId, rect}
  const pinButtons = new Map(); // fixtureId -> button
  let suppressClick = false;

  // ------------------------------------------------------------ background
  function paintRoom(c, w, hgt) {
    const wall = c.createLinearGradient(0, 0, 0, hgt);
    wall.addColorStop(0, '#18161D');
    wall.addColorStop(1, '#0F0E13');
    c.fillStyle = wall;
    c.fillRect(0, 0, w, hgt);
    const floorY = Math.round(hgt * 0.7);
    const floor = c.createLinearGradient(0, floorY, 0, hgt);
    floor.addColorStop(0, '#131218');
    floor.addColorStop(1, '#070709');
    c.fillStyle = floor;
    c.fillRect(0, floorY, w, hgt - floorY);
    c.fillStyle = 'rgba(255,255,255,0.07)';
    c.fillRect(0, floorY, w, 1.5);
    c.fillStyle = 'rgba(255,255,255,0.025)';
    c.fillRect(0, floorY - Math.round(hgt * 0.035), w, Math.round(hgt * 0.035)); // baseboard
  }

  function buildBackground(photo, img) {
    const key = `${cssW}x${cssH}@${dpr}|${photo ? photo.length : 0}|${img ? 1 : 0}|${editable}`;
    if (key === bgKey && bg && img === bgImg) return;
    bgKey = key;
    bgImg = img;
    bg = document.createElement('canvas');
    bg.width = Math.max(1, Math.round(cssW * dpr));
    bg.height = Math.max(1, Math.round(cssH * dpr));
    const c = bg.getContext('2d');
    c.scale(dpr, dpr);
    if (img) {
      const s = Math.max(cssW / img.naturalWidth, cssH / img.naturalHeight);
      const dw = img.naturalWidth * s;
      const dh = img.naturalHeight * s;
      c.drawImage(img, (cssW - dw) / 2, (cssH - dh) / 2, dw, dh);
      c.fillStyle = 'rgba(0,0,0,0.65)'; // photo at about 35%
      c.fillRect(0, 0, cssW, cssH);
    } else {
      paintRoom(c, cssW, cssH);
      if (editable && !photo) {
        c.fillStyle = 'rgba(180,178,194,0.75)';
        c.font = '500 13px "DM Sans", system-ui, sans-serif';
        c.textAlign = 'left';
        c.textBaseline = 'top';
        c.fillText('Add a photo of your room', 14, 14);
      }
    }
  }

  // --------------------------------------------------------------- drawing
  function currentStates(show) {
    if (opts.getStates) return opts.getStates() || new Map();
    return stateAt(show, store.get().t, { revealColor: ctx.revealColor() });
  }

  function drawGlow(c, x, y, color, b) {
    const [r, gg, bl] = hexToRgb(color);
    const k = Math.pow(clamp01(b), 0.75);
    const R = cssW * 0.14 * (0.5 + 0.5 * k); // a full glow spans about a quarter of the width, plus a wider halo
    const a = 0.35 + 0.55 * k; // a dim light still reads as coloured light
    const rgba = (al) => `rgba(${r},${gg},${bl},${(al * a).toFixed(3)})`;
    const grad = c.createRadialGradient(x, y, 0, x, y, R);
    grad.addColorStop(0, rgba(0.95));
    grad.addColorStop(0.12, rgba(0.8));
    grad.addColorStop(0.3, rgba(0.5));
    grad.addColorStop(0.55, rgba(0.22));
    grad.addColorStop(0.8, rgba(0.07));
    grad.addColorStop(1, rgba(0));
    c.fillStyle = grad;
    c.beginPath();
    c.arc(x, y, R, 0, Math.PI * 2);
    c.fill();
    // wide faint halo, so the light seems to fill the room
    const R2 = R * 1.9;
    const g2 = c.createRadialGradient(x, y, R * 0.2, x, y, R2);
    g2.addColorStop(0, rgba(0.16));
    g2.addColorStop(1, rgba(0));
    c.fillStyle = g2;
    c.beginPath();
    c.arc(x, y, R2, 0, Math.PI * 2);
    c.fill();
    // bright core: tinted, so it never reads as a plain white dot
    const coreR = 4 + 4 * k;
    const [cr, cg, cb] = hexToRgb(mixHex(color, '#FFFFFF', 0.5));
    const cg2 = c.createRadialGradient(x, y, 0, x, y, coreR * 1.7);
    cg2.addColorStop(0, `rgba(${cr},${cg},${cb},1)`);
    cg2.addColorStop(0.5, `rgba(${cr},${cg},${cb},${(0.55 + 0.4 * k).toFixed(3)})`);
    cg2.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    c.fillStyle = cg2;
    c.beginPath();
    c.arc(x, y, coreR * 1.7, 0, Math.PI * 2);
    c.fill();
  }

  function drawLabel(c, text, x, y, placed) {
    c.font = LABEL_FONT;
    const w = Math.ceil(c.measureText(text).width) + 12;
    const hh = 18;
    let lx = x - w / 2;
    lx = Math.min(cssW - w - 3, Math.max(3, lx));
    let ly = y + 13; // under the pin, clear of the core
    if (ly + hh > cssH - 3) ly = y - 13 - hh; // no room below: above
    ly = Math.min(cssH - hh - 3, Math.max(3, ly));
    // nudge down/up to avoid sitting on another label
    for (let i = 0; i < 4; i++) {
      const hit = placed.find((p) => lx < p.x + p.w && lx + w > p.x && ly < p.y + p.h && ly + hh > p.y);
      if (!hit) break;
      ly = hit.y + hit.h + 2 + hh > cssH ? Math.max(3, hit.y - hh - 2) : hit.y + hit.h + 2;
    }
    placed.push({ x: lx, y: ly, w, h: hh });
    c.fillStyle = 'rgba(10,10,12,0.62)';
    c.beginPath();
    if (c.roundRect) c.roundRect(lx, ly, w, hh, 6); else c.rect(lx, ly, w, hh);
    c.fill();
    c.fillStyle = '#F5F5F7';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(text, lx + w / 2, ly + hh / 2 + 0.5);
  }

  function draw() {
    raf = 0;
    if (!alive) return;
    const show = store.get().show;
    if (!show || !cssW || !cssH) return;
    const photo = show.stage?.photo || null;
    let img = null;
    if (photo) img = loadPhoto(photo, scheduleDraw);
    buildBackground(photo, img);

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.clearRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bg, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);

    const states = currentStates(show);
    const items = [];
    for (const f of show.fixtures) {
      const pin = drag && drag.id === f.id ? { x: drag.x, y: drag.y } : f.pin;
      if (!pin) continue;
      const st = states.get(f.id) || { on: false, color: '#000000', brightness: 0 };
      items.push({ f, st, x: pin.x * cssW, y: pin.y * cssH });
    }

    // lights add together
    g.globalCompositeOperation = 'lighter';
    for (const it of items) {
      const lit = it.st.on && it.st.brightness > 0.01;
      if (lit) drawGlow(g, it.x, it.y, glowColor(it.f, it.st), it.st.brightness);
    }
    g.globalCompositeOperation = 'source-over';

    for (const it of items) {
      const lit = it.st.on && it.st.brightness > 0.01;
      if (!lit) {
        g.strokeStyle = 'rgba(190,190,210,0.4)';
        g.lineWidth = 1.5;
        g.beginPath();
        g.arc(it.x, it.y, 6.5, 0, Math.PI * 2);
        g.stroke();
        g.fillStyle = 'rgba(190,190,210,0.28)';
        g.beginPath();
        g.arc(it.x, it.y, 1.8, 0, Math.PI * 2);
        g.fill();
      }
      if (drag && drag.id === it.f.id) {
        g.strokeStyle = 'rgba(230,243,156,0.9)';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(it.x, it.y, 13, 0, Math.PI * 2);
        g.stroke();
      }
    }
    if (showLabels) {
      const placed = [];
      for (const it of items) drawLabel(g, it.f.name || 'Light', it.x, it.y, placed);
    }

    const now = performance.now();
    if (now - lastAria > 500) {
      lastAria = now;
      const parts = items.map((it) => {
        const lit = it.st.on && it.st.brightness > 0.01;
        return `${it.f.name || 'Light'}: ${lit ? colorName(glowColor(it.f, it.st), it.st.brightness) : 'off'}`;
      });
      const text = items.length ? `Room preview. ${parts.join('. ')}.` : 'Room preview. No lights are placed yet.';
      if (text !== lastAriaText) { lastAriaText = text; wrap.setAttribute('aria-label', text); }
    }
  }

  function scheduleDraw() {
    if (raf || !alive) return;
    raf = requestAnimationFrame(draw);
  }

  // ------------------------------------------------------------ size/aspect
  function syncAspect() {
    const photo = store.get().show?.stage?.photo || null;
    const key = photo ? `p${photo.length}` : 'none';
    if (key === aspectKey) return;
    aspectKey = key;
    if (!photo) { wrap.style.aspectRatio = '16 / 9'; return; }
    const img = loadPhoto(photo, () => { aspectKey = ''; if (alive) { syncAspect(); scheduleDraw(); } });
    if (img && img.naturalWidth) wrap.style.aspectRatio = `${img.naturalWidth} / ${img.naturalHeight}`;
  }

  function measure() {
    const w = wrap.clientWidth;
    const hh = wrap.clientHeight;
    const d = Math.min(3, window.devicePixelRatio || 1);
    if (w === cssW && hh === cssH && d === dpr) return;
    cssW = w; cssH = hh; dpr = d;
    canvas.width = Math.max(1, Math.round(w * d));
    canvas.height = Math.max(1, Math.round(hh * d));
    scheduleDraw();
  }
  const ro = new ResizeObserver(measure);
  ro.observe(wrap);

  // ------------------------------------------------------------------ pins
  function pinLabel(f) {
    return `${f.name || 'Light'}. Drag to move it, or use the arrow keys.`;
  }

  function placePinButton(btn, f) {
    const p = drag && drag.id === f.id ? drag : f.pin;
    btn.style.left = `${p.x * 100}%`;
    btn.style.top = `${p.y * 100}%`;
  }

  function syncPins() {
    if (!editable) return;
    const show = store.get().show;
    const wanted = new Set();
    for (const f of show ? show.fixtures : []) {
      if (!f.pin) continue;
      wanted.add(f.id);
      let btn = pinButtons.get(f.id);
      if (!btn) {
        btn = makePinButton(f.id);
        pinButtons.set(f.id, btn);
        pinsEl.appendChild(btn);
      }
      btn.setAttribute('aria-label', pinLabel(f));
      placePinButton(btn, f);
    }
    for (const [id, btn] of pinButtons) {
      if (!wanted.has(id)) { btn.remove(); pinButtons.delete(id); }
    }
  }

  function fixtureOf(id) {
    return store.get().show?.fixtures.find((f) => f.id === id) || null;
  }

  function makePinButton(id) {
    const btn = h('button', { type: 'button', class: 'll-stage-pin', dataset: { fixture: id } });
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      const f = fixtureOf(id);
      if (!f || !f.pin) return;
      e.preventDefault();
      btn.focus({ preventScroll: true });
      try { btn.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      drag = { id, x: f.pin.x, y: f.pin.y, moved: false, startX: e.clientX, startY: e.clientY, pointerId: e.pointerId, rect: wrap.getBoundingClientRect(), ox: f.pin.x, oy: f.pin.y };
      btn.classList.add('is-drag');
    });
    btn.addEventListener('pointermove', (e) => {
      if (!drag || drag.id !== id || e.pointerId !== drag.pointerId) return;
      if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 4) return;
      drag.moved = true;
      drag.x = clamp01((e.clientX - drag.rect.left) / drag.rect.width);
      drag.y = clamp01((e.clientY - drag.rect.top) / drag.rect.height);
      placePinButton(btn, { id, pin: drag });
      scheduleDraw();
    });
    const finish = (e, cancelled) => {
      if (!drag || drag.id !== id || e.pointerId !== drag.pointerId) return;
      const d = drag;
      drag = null;
      btn.classList.remove('is-drag');
      try { btn.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
      if (d.moved) {
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 0);
        if (!cancelled) opts.onPinMove?.(id, { x: d.x, y: d.y });
      }
      const f = fixtureOf(id);
      if (f?.pin) placePinButton(btn, f);
      scheduleDraw();
    };
    btn.addEventListener('pointerup', (e) => finish(e, false));
    btn.addEventListener('pointercancel', (e) => finish(e, true));
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (suppressClick) return;
      const r = wrap.getBoundingClientRect();
      const pos = e.detail > 0 && r.width && r.height ? { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) } : null;
      opts.onPinClick?.(id, pos);
    });
    btn.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 0.05 : 0.01;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      else if (e.key === 'ArrowRight') dx = step;
      else if (e.key === 'ArrowUp') dy = -step;
      else if (e.key === 'ArrowDown') dy = step;
      else return;
      e.preventDefault();
      const f = fixtureOf(id);
      if (!f?.pin) return;
      opts.onPinMove?.(id, { x: clamp01(f.pin.x + dx), y: clamp01(f.pin.y + dy) });
    });
    return btn;
  }

  function onWrapClick(e) {
    if (!editable || !opts.onStageClick) return;
    if (e.target.closest && e.target.closest('.ll-stage-pin')) return;
    const r = wrap.getBoundingClientRect();
    if (!r.width || !r.height) return;
    opts.onStageClick({ x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) });
  }
  wrap.addEventListener('click', onWrapClick);

  // ----------------------------------------------------------- subscription
  const unsub = store.subscribe((state, changed) => {
    if (changed.has('show')) { syncAspect(); syncPins(); }
    scheduleDraw();
  }, ['show', 'revealPreview', 't']);

  syncAspect();
  syncPins();
  measure();
  scheduleDraw();

  return {
    redraw() {
      lastAria = 0;
      syncAspect();
      syncPins();
      measure();
      if (alive) { if (raf) cancelAnimationFrame(raf); raf = 0; draw(); }
    },
    destroy() {
      if (!alive) return;
      alive = false;
      unsub();
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
      wrap.removeEventListener('click', onWrapClick);
      wrap.remove();
      pinButtons.clear();
    },
  };
}
