// Rehearse: check the show, tune its timing and run it in gold before the real thing.

import { h, icon, clear, field, slider } from '../ui.js';
import { validateShow, showEntities, entitiesOf, showDuration } from '../../core/model.js';
import { markerWarnings } from '../../core/markers.js';
import { fmtTime, fmtClock } from '../../core/time.js';

export const meta = { id: 'rehearse', title: 'Rehearse' };

export const styles = `
.ll-rehearse { max-width: 1100px; }
.ll-rehearse-head { margin-bottom: 20px; display: flex; flex-direction: column; gap: 6px; }
.ll-rehearse-head p { max-width: 62ch; }
.ll-rehearse-grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 440px), 1fr)); align-items: start; }
.ll-rehearse-wide { grid-column: 1 / -1; }
.ll-rehearse-card { display: flex; flex-direction: column; gap: 14px; }
.ll-rehearse-card > .ll-h2 { font-size: 18px; }
.ll-rehearse-notes { display: flex; flex-direction: column; gap: 8px; }
.ll-rehearse-btns { display: flex; flex-wrap: wrap; gap: 10px; }
.ll-rehearse-live { display: flex; flex-direction: column; gap: 12px; padding: 14px; border: 1px solid var(--ll-line-strong); border-radius: 12px; background: var(--ll-bg); }
.ll-rehearse-livehead { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 14px; }
.ll-rehearse-state { font-family: var(--ll-display); font-weight: 700; font-size: 20px; }
.ll-rehearse-time { font-family: var(--ll-mono); font-size: 18px; font-feature-settings: 'tnum'; }
.ll-rehearse-chart { position: relative; width: 100%; height: 190px; }
.ll-rehearse-chart canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.ll-rehearse-warns { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.ll-rehearse-warns li { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding: 8px 12px; border: 1px solid rgba(255,198,74,.35); background: rgba(255,198,74,.06); border-radius: 10px; }
.ll-rehearse-warns li > .ll-icon { color: var(--ll-warn); }
.ll-rehearse-warns li.is-error { border-color: rgba(255,139,115,.45); background: rgba(255,139,115,.07); }
.ll-rehearse-warns li.is-error > .ll-icon { color: var(--ll-bad); }
.ll-rehearse-warns .ll-rehearse-msg { flex: 1 1 200px; min-width: 0; font-size: 14px; }
.ll-rehearse-lights { display: flex; flex-direction: column; gap: 10px; }
.ll-rehearse-light { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 10px 0; border-top: 1px solid var(--ll-line); }
.ll-rehearse-light:first-child { border-top: 0; padding-top: 0; }
.ll-rehearse-lname { flex: 1 1 140px; min-width: 0; font-weight: 500; overflow-wrap: anywhere; }
.ll-rehearse-lead { display: flex; align-items: center; gap: 8px; }
.ll-rehearse-lead .ll-input { width: 92px; }
.ll-rehearse-offset { display: grid; grid-template-columns: minmax(0, 1fr) 110px; gap: 12px; align-items: center; }
.ll-rehearse-ends { display: flex; justify-content: space-between; gap: 12px; font-size: 12.5px; color: var(--ll-text-3); }
.ll-rehearse-checks { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.ll-rehearse-check { display: flex; align-items: flex-start; gap: 12px; min-height: 44px; padding: 8px 6px; border-radius: 10px; cursor: pointer; }
.ll-rehearse-check:hover { background: var(--ll-raised); }
.ll-rehearse-check input { width: 22px; height: 22px; margin: 1px 0 0; accent-color: var(--ll-accent); flex: none; cursor: pointer; }
.ll-rehearse-check input[disabled] { cursor: default; }
.ll-rehearse-check small { display: block; color: var(--ll-text-3); font-size: 12.5px; margin-top: 2px; }
.ll-rehearse-check.is-auto { cursor: default; }
.ll-rehearse-check.is-auto:hover { background: transparent; }
`;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const STATE_WORDS = {
  starting: 'Starting',
  running: 'Playing',
  jumping: 'Jumping to the next song',
  finished: 'Finished',
  error: 'Something went wrong',
};

function lockWords(lock) {
  if (!lock || lock.quality === 'none') return 'Finding the music';
  if (lock.quality === 'tight') return `Locked to the music, within ${Math.max(1, Math.round(lock.width_ms || 0))} ms`;
  return 'Roughly locked';
}

const BUSY_RE = /^(\d+) commands in one second/;

/**
 * Turn the raw warning list into a few rows. Busy-second warnings that sit next to each
 * other become one range; the same message for the same light is only listed once.
 */
function groupWarnings(warnings) {
  const rows = [];
  const busy = [];
  const seen = new Set();
  for (const w of warnings || []) {
    const m = !w.fixtureId && BUSY_RE.exec(w.message || '');
    if (m) { busy.push({ t: Math.floor(w.t), n: Number(m[1]) }); continue; }
    const key = `${w.fixtureId}|${w.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ t: w.t, level: w.level, text: w.message });
  }
  busy.sort((a, b) => a.t - b.t);
  for (let i = 0; i < busy.length;) {
    let j = i;
    let max = busy[i].n;
    while (j + 1 < busy.length && busy[j + 1].t === busy[j].t + 1) { j++; max = Math.max(max, busy[j].n); }
    const a = busy[i].t;
    const b = busy[j].t;
    rows.push({
      t: a, level: 'warn',
      text: a === b ? `${fmtClock(a)}: ${max} commands a second` : `${fmtClock(a)} to ${fmtClock(b)}: up to ${max} commands a second`,
    });
    i = j + 1;
  }
  rows.sort((x, y) => x.t - y.t);
  return rows;
}

export function mount(root, ctx) {
  const { store, api } = ctx;
  let alive = true;
  const disposers = [];
  let lastEdit = { key: '', at: 0 };
  let busy = false;
  let sealed = null; // null = unknown
  let compiled = null;
  let healthTimer = 0;
  let retryTimer = 0;
  let retries = 0;
  let activeTest = null;
  let fullRun = true; // did the run in progress begin at the start of the show?
  let pendingNudge = 0; // last non-zero nudge seen from a run of this show

  const showNow = () => store.get().show;

  function edit(key, fn, label) {
    const now = Date.now();
    const merge = lastEdit.key === key && now - lastEdit.at < 900;
    lastEdit = { key, at: now };
    store.update(fn, { label, undo: !merge });
  }

  const page = h('div', { class: 'll-page ll-rehearse' });
  root.appendChild(page);
  page.appendChild(h('div', { class: 'll-rehearse-head' },
    h('h1', { class: 'll-h1' }, "Rehearse until it's tight"),
    h('p', { class: 'll-muted' }, 'Limelight shifts every cue to match your real speaker and your real lights.')));
  const grid = h('div', { class: 'll-rehearse-grid' });
  page.appendChild(grid);

  // ============================================================ ready to run
  const problemsEl = h('div', { class: 'll-rehearse-notes' });
  const fullBtn = h('button', { type: 'button', class: 'll-btn ll-btn--primary', onClick: () => startRehearsal(0) }, icon('play', 16), 'Run a full rehearsal');
  const headBtn = h('button', { type: 'button', class: 'll-btn', onClick: () => startRehearsal(store.get().t) }, icon('target', 16), 'Rehearse from the playhead');
  const stateEl = h('span', { class: 'll-rehearse-state' });
  const timeEl = h('span', { class: 'll-rehearse-time' });
  const lockEl = h('div', { class: 'll-muted' });
  const msgEl = h('div', { class: 'll-muted', style: 'font-size:13.5px' });
  const stopBtn = h('button', { type: 'button', class: 'll-btn', onClick: () => stopEngine(false) }, icon('stop', 16), 'Stop');
  const stopRoomBtn = h('button', { type: 'button', class: 'll-btn', onClick: () => stopEngine(true) }, icon('sun', 16), 'Stop and bring the room back');
  const livePanel = h('div', { class: 'll-rehearse-live', role: 'status', hidden: true },
    h('div', { class: 'll-rehearse-livehead' }, stateEl, timeEl),
    lockEl, msgEl,
    h('div', { class: 'll-rehearse-btns' }, stopBtn, stopRoomBtn));
  grid.appendChild(h('section', { class: 'll-card ll-rehearse-card', attrs: { 'aria-label': 'Ready to run' } },
    h('h2', { class: 'll-h2' }, 'Ready to run'),
    problemsEl,
    h('div', { class: 'll-rehearse-btns' }, fullBtn, headBtn),
    h('div', { class: 'll-hint' }, 'Rehearsals reveal in gold, never the real color.'),
    livePanel));

  function engineForThisShow() {
    const { engine, show } = store.get();
    return engine.state !== 'idle' && (!engine.show_id || engine.show_id === show.id);
  }
  function engineBusy() {
    const e = store.get().engine;
    return ['intro', 'starting', 'running', 'jumping'].includes(e.state);
  }

  function renderProblems() {
    const show = showNow();
    if (!show) return;
    clear(problemsEl);
    const problems = validateShow(show);
    if (!problems.length) {
      problemsEl.appendChild(h('div', { class: 'll-note ll-note--ok' }, icon('check'), 'Everything needed is in place.'));
    } else {
      for (const p of problems) {
        problemsEl.appendChild(h('div', { class: 'll-note ll-note--warn' }, icon('alert'), p.message));
      }
    }
    updateButtons();
  }

  function updateButtons() {
    const show = showNow();
    if (!show) return;
    const hasError = validateShow(show).some((p) => p.level === 'error');
    const off = hasError || busy || engineBusy();
    fullBtn.disabled = off;
    headBtn.disabled = off;
    fullBtn.title = hasError ? 'Fix the problems above first.' : '';
    headBtn.title = fullBtn.title;
  }

  function liveTime() {
    const st = store.get();
    return st.playing === 'live' ? st.t : st.engine.t;
  }
  function updateTime() {
    const show = showNow();
    if (!show) return;
    timeEl.textContent = `${fmtTime(Math.min(liveTime(), showDuration(show)))} of ${fmtClock(showDuration(show))}`;
  }
  function updateLive() {
    const { engine } = store.get();
    const on = engineForThisShow();
    livePanel.hidden = !on;
    if (!on) return;
    stateEl.textContent = STATE_WORDS[engine.state] || engine.state;
    lockEl.textContent = engine.state === 'error' ? '' : lockWords(engine.lock);
    lockEl.hidden = engine.state === 'error' || engine.state === 'finished';
    msgEl.textContent = engine.message || '';
    msgEl.hidden = !engine.message;
    updateTime();
  }

  async function startRehearsal(fromT) {
    if (busy || engineBusy()) return;
    const show = showNow();
    busy = true;
    updateButtons();
    try {
      await ctx.saveNow?.();
      try { ctx.transport?.pause?.(); } catch { /* ignore */ }
      const from = clamp(Number(fromT) || 0, 0, showDuration(show));
      const res = await api.engineStart({ showId: show.id, rehearsal: true, fromT: from });
      if (res && res.warning) ctx.toast(res.warning, 'warn');
      store.set({ playing: 'live' });
    } catch (e) {
      console.warn('Limelight: could not start the rehearsal', e);
      ctx.toast((e && e.message) || 'Could not start the rehearsal.', 'error');
    } finally {
      busy = false;
      if (alive) updateButtons();
    }
  }

  async function stopEngine(houseLights) {
    try {
      await api.engineStop({ houseLights });
    } catch (e) {
      console.warn('Limelight: could not stop', e);
      ctx.toast('Could not stop the show.', 'error');
    }
  }

  // ============================================================ show health
  const canvas = h('canvas', { role: 'img', attrs: { 'aria-label': 'Commands per second across the show' } });
  const chartWrap = h('div', { class: 'll-rehearse-chart' }, canvas);
  const healthSummary = h('p');
  const healthWarns = h('div', { class: 'll-col' });
  const healthMissing = h('div', { class: 'll-note', hidden: true }, icon('info'),
    'The health check is not available yet. Limelight could not work out the cues for this show.');
  grid.appendChild(h('section', { class: 'll-card ll-rehearse-card ll-rehearse-wide', attrs: { 'aria-label': 'Show health' } },
    h('h2', { class: 'll-h2' }, 'Show health'),
    healthMissing, chartWrap, healthSummary, healthWarns));

  let drawRaf = 0;
  function scheduleDraw() {
    if (drawRaf) return;
    drawRaf = requestAnimationFrame(() => { drawRaf = 0; drawChart(); });
  }
  function drawChart() {
    if (!alive) return;
    const g = canvas.getContext('2d');
    if (!g) return;
    const w = Math.max(1, Math.round(chartWrap.clientWidth));
    const ht = Math.max(1, Math.round(chartWrap.clientHeight));
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(ht * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(ht * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, ht);
    if (!compiled) return;
    const per = compiled.health.perSecond || [];
    const L = 30;
    const R = 8;
    const T = 22;
    const B = 22;
    const pw = Math.max(10, w - L - R);
    const ph = Math.max(10, ht - T - B);
    const peak = Math.max(0, ...per, 0);
    const yMax = Math.max(12, peak + 1);
    const y = (v) => T + ph - (v / yMax) * ph;
    g.font = '11px "DM Mono", ui-monospace, monospace';
    g.textBaseline = 'middle';
    // grid lines and y labels
    g.strokeStyle = '#232634';
    g.fillStyle = '#9290A3';
    g.lineWidth = 1;
    g.textAlign = 'right';
    const stepY = yMax > 30 ? 10 : 5;
    for (let v = 0; v <= yMax; v += stepY) {
      g.beginPath();
      g.moveTo(L, Math.round(y(v)) + 0.5);
      g.lineTo(L + pw, Math.round(y(v)) + 0.5);
      g.stroke();
      g.fillText(String(v), L - 6, y(v));
    }
    // bars
    const n = per.length;
    if (n) {
      const bw = pw / n;
      for (let i = 0; i < n; i++) {
        const v = per[i];
        if (!v) continue;
        g.fillStyle = v >= 8 ? '#FFC64A' : '#7C86B8';
        const top = y(v);
        g.fillRect(L + i * bw, top, Math.max(1, bw - (bw > 3 ? 1 : 0)), T + ph - top);
      }
      // x labels
      g.fillStyle = '#9290A3';
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      const every = [5, 10, 15, 30, 60, 120, 300].find((s) => (s / n) * pw >= 54) || 300;
      for (let s = 0; s < n; s += every) {
        const x = Math.min(L + (s / n) * pw + (s === 0 ? 8 : 0), w - 14);
        g.fillText(fmtClock(s), x, ht - 6);
      }
    }
    // limit line
    g.setLineDash([6, 4]);
    g.strokeStyle = '#FF8B73';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(L, y(10));
    g.lineTo(L + pw, y(10));
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#FF8B73';
    g.textAlign = 'right';
    g.textBaseline = 'alphabetic';
    g.font = '12px "DM Sans", system-ui, sans-serif';
    g.fillText('About 10 a second is the limit', L + pw, y(10) - 6);
    // playhead
    const st = store.get();
    if (n && engineForThisShow() && (st.engine.state === 'running' || st.engine.state === 'jumping')) {
      const x = L + (Math.min(liveTime(), n) / n) * pw;
      g.strokeStyle = '#EEECF3';
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(x, T - 4);
      g.lineTo(x, T + ph);
      g.stroke();
    }
  }

  function goToTime(t) {
    store.set({ t });
    ctx.navigate('studio');
  }

  function renderHealth() {
    if (!alive) return;
    const show = showNow();
    if (!show) return;
    let c = null;
    try { c = ctx.compiled?.() ?? null; } catch (e) { console.warn(e); }
    compiled = c && c.health ? c : null;
    healthMissing.hidden = !!compiled;
    chartWrap.hidden = !compiled;
    clear(healthSummary);
    clear(healthWarns);
    if (!compiled) {
      healthSummary.hidden = true;
      // compile.js loads in the background; check again shortly
      if (retries < 12) { retries++; clearTimeout(retryTimer); retryTimer = setTimeout(renderHealth, 400); }
      return;
    }
    healthSummary.hidden = false;
    const hl = compiled.health;
    if (hl.peak > 0) {
      healthSummary.appendChild(document.createTextNode('Busiest second: '));
      healthSummary.appendChild(h('b', null, `${hl.peak} ${hl.peak === 1 ? 'command' : 'commands'}`));
      healthSummary.appendChild(document.createTextNode(` at ${fmtClock(hl.peakAt)}. Your lights can take about 10.`));
    } else {
      healthSummary.textContent = 'No commands yet. Add clips on the Edit tab.';
    }
    canvas.setAttribute('aria-label', hl.peak > 0
      ? `Commands per second across the show. The busiest second has ${hl.peak} commands at ${fmtClock(hl.peakAt)}.`
      : 'Commands per second across the show. Nothing is scheduled yet.');
    let markerRows = [];
    try { markerRows = markerWarnings(show, api.getStates()); } catch (e) { console.warn(e); }
    const rows = groupWarnings([...(hl.warnings || []), ...markerRows]);
    if (!rows.length) {
      healthWarns.appendChild(h('div', { class: 'll-note ll-note--ok' }, icon('check'), 'No warnings. Every light can keep up.'));
    } else {
      const MAX = 8;
      healthWarns.appendChild(h('ul', { class: 'll-rehearse-warns' }, rows.slice(0, MAX).map((r) =>
        h('li', { class: r.level === 'error' ? 'is-error' : '' },
          icon('alert', 16),
          h('span', { class: 'll-mono' }, fmtClock(r.t)),
          h('span', { class: 'll-rehearse-msg' }, r.text),
          h('button', {
            type: 'button', class: 'll-btn', attrs: { 'aria-label': `Go to ${fmtClock(r.t)}: ${r.text}` },
            onClick: () => goToTime(r.t),
          }, 'Go to it')))));
      if (rows.length > MAX) {
        healthWarns.appendChild(h('p', { class: 'll-muted' }, `and ${rows.length - MAX} more`));
      }
    }
    scheduleDraw();
  }
  function scheduleHealth() {
    clearTimeout(healthTimer);
    healthTimer = setTimeout(() => { retries = 0; renderHealth(); }, 200);
  }
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(() => scheduleDraw()) : null;
  if (ro) ro.observe(chartWrap);

  // ============================================================ light timing
  const lightsBody = h('div', { class: 'll-rehearse-lights' });
  grid.appendChild(h('section', { class: 'll-card ll-rehearse-card', attrs: { 'aria-label': 'Light timing' } },
    h('h2', { class: 'll-h2' }, 'Light timing'),
    h('p', { class: 'll-muted' }, 'Every light takes a moment to react. Limelight sends each cue early by that much.'),
    lightsBody,
    h('div', { class: 'll-hint' }, 'If the flash comes after the click, raise the number. If it comes first, lower it.')));

  const leadInputs = new Map();
  const testButtons = new Map();

  function buildLights() {
    const show = showNow();
    clear(lightsBody);
    leadInputs.clear();
    testButtons.clear();
    if (!show.fixtures.length) {
      lightsBody.appendChild(h('div', { class: 'll-note' }, icon('info'), 'Add lights on the Stage tab to set their timing.'));
      return;
    }
    for (const f of show.fixtures) {
      const id = `ll-rh-lead-${f.id}`;
      const input = h('input', {
        class: 'll-input', id, type: 'number', min: 0, max: 1500, step: 10, value: f.leadMs,
        onInput: (e) => {
          if (e.target.value === '') return;
          const v = Number(e.target.value);
          if (!Number.isFinite(v)) return;
          const c = clamp(Math.round(v), 0, 1500);
          edit(`lead-${f.id}`, (d) => {
            const fx = d.fixtures.find((x) => x.id === f.id);
            if (fx) fx.leadMs = c;
          }, `Change the timing of ${f.name}`);
        },
        onChange: (e) => {
          const fx = showNow().fixtures.find((x) => x.id === f.id);
          if (fx) e.target.value = String(fx.leadMs);
        },
      });
      const btn = h('button', {
        type: 'button', class: 'll-btn', disabled: !entitiesOf(f).length,
        attrs: { 'aria-label': `Test ${f.name}` }, onClick: () => runTest(f.id),
      }, icon('bolt', 16), 'Test');
      leadInputs.set(f.id, input);
      testButtons.set(f.id, btn);
      lightsBody.appendChild(h('div', { class: 'll-rehearse-light' },
        h('label', { class: 'll-rehearse-lname', for: id }, f.name),
        h('div', { class: 'll-rehearse-lead' }, input, h('span', { class: 'll-muted' }, 'ms early')),
        btn));
    }
  }
  function lightsSig() {
    return showNow().fixtures.map((f) => `${f.id}:${f.name}:${f.entity}:${f.entityA}:${f.entityB}`).join('|');
  }
  let lightsKey = '';
  function syncLights() {
    const key = lightsSig();
    if (key !== lightsKey) { lightsKey = key; buildLights(); return; }
    const active = root.getRootNode().activeElement;
    for (const f of showNow().fixtures) {
      const input = leadInputs.get(f.id);
      if (input && active !== input && input.value !== String(f.leadMs)) input.value = String(f.leadMs);
    }
  }

  // ---- the flash-against-a-click test
  function call(domain, service, data) {
    try {
      return Promise.resolve(api.callService(domain, service, data)).catch((e) => console.warn('Limelight: test call failed', e));
    } catch (e) {
      console.warn('Limelight: test call failed', e);
      return Promise.resolve();
    }
  }
  const domainOf = (entity) => (String(entity).startsWith('switch.') ? 'switch' : 'light');

  function runTest(fixtureId) {
    if (activeTest) return;
    const show = showNow();
    const f = show.fixtures.find((x) => x.id === fixtureId);
    if (!f) return;
    const ents = entitiesOf(f);
    if (!ents.length) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { ctx.toast('This browser cannot play the test clicks.', 'warn'); return; }
    let ac;
    try { ac = new AC(); } catch (e) { ctx.toast('Could not start the test clicks.', 'warn'); console.warn(e); return; }
    if (ac.state === 'suspended' && ac.resume) ac.resume().catch(() => {});
    const before = api.getStates() || {};
    const snap = ents.map((e) => ({ id: e, st: before[e] ? structuredClone(before[e]) : null }));
    const lead = clamp(Number(f.leadMs) || 0, 0, 1500);
    const colorful = f.kind === 'rgb';
    const dimmable = f.kind === 'rgb' || f.kind === 'white';
    const timers = [];
    const test = { ac, timers, fixtureId, done: false };
    activeTest = test;
    for (const [id, b] of testButtons) {
      b.disabled = true;
      if (id === fixtureId) b.lastChild.textContent = 'Testing';
    }

    const flashOn = () => {
      for (const e of ents) {
        const dom = domainOf(e);
        if (dom === 'switch' || !dimmable) call(dom, 'turn_on', { entity_id: e });
        else call('light', 'turn_on', { entity_id: e, brightness: 255, transition: 0, ...(colorful ? { rgb_color: [255, 255, 255] } : {}) });
      }
    };
    const flashDim = () => {
      for (const e of ents) {
        const dom = domainOf(e);
        if (dom === 'switch' || !dimmable) call(dom, 'turn_off', { entity_id: e });
        else call('light', 'turn_on', { entity_id: e, brightness: 38, transition: 0 });
      }
    };
    const restore = () => {
      for (const { id, st } of snap) {
        if (!st) continue;
        const dom = domainOf(id);
        if (st.state !== 'on') { call(dom, 'turn_off', { entity_id: id, ...(dom === 'light' ? { transition: 0.3 } : {}) }); continue; }
        if (dom === 'switch') { call('switch', 'turn_on', { entity_id: id }); continue; }
        const a = st.attributes || {};
        const data = { entity_id: id, transition: 0.3 };
        if (a.brightness != null) data.brightness = a.brightness;
        if (Array.isArray(a.rgb_color)) data.rgb_color = a.rgb_color;
        else if (a.color_temp_kelvin != null) data.color_temp_kelvin = a.color_temp_kelvin;
        call('light', 'turn_on', data);
      }
    };
    test.finish = (quick) => {
      if (test.done) return;
      test.done = true;
      for (const t of timers) clearTimeout(t);
      restore();
      try { ac.close(); } catch { /* ignore */ }
      if (activeTest === test) activeTest = null;
      if (!quick && alive) {
        for (const [id, b] of testButtons) {
          const fx = showNow().fixtures.find((x) => x.id === id);
          b.disabled = !(fx && entitiesOf(fx).length);
          b.lastChild.textContent = 'Test';
        }
      }
    };

    // 8 clicks at 100 bpm. Each flash is sent `lead` early so it lands with the click.
    const interval = 0.6;
    const now0 = ac.currentTime;
    const first = now0 + 0.5 + lead / 1000;
    for (let i = 0; i < 8; i++) {
      const at = first + i * interval;
      try {
        const osc = ac.createOscillator();
        const gain = ac.createGain();
        osc.type = 'square';
        osc.frequency.value = i % 4 === 0 ? 1600 : 1100;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.35, at + 0.002);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.045);
        osc.connect(gain);
        gain.connect(ac.destination);
        osc.start(at);
        osc.stop(at + 0.06);
      } catch (e) { console.warn(e); }
      const sendAt = Math.max(0, (at - now0) * 1000 - lead);
      timers.push(setTimeout(flashOn, sendAt));
      timers.push(setTimeout(flashDim, sendAt + 250));
    }
    timers.push(setTimeout(() => test.finish(false), (first + 8 * interval - now0) * 1000 + 400));
  }

  // ============================================================ music timing
  const offsetSlider = slider(0, { min: -500, max: 500, step: 10 }, (v) => setOffset(v));
  offsetSlider.setAttribute('aria-label', 'Music offset');
  const offsetInput = h('input', {
    class: 'll-input', id: 'll-rh-offset', type: 'number', min: -500, max: 500, step: 10,
    onInput: (e) => {
      if (e.target.value === '') return;
      const v = Number(e.target.value);
      if (Number.isFinite(v)) setOffset(v);
    },
    onChange: () => { offsetInput.value = String(showNow().musicOffsetMs || 0); },
  });
  const nudgeBox = h('div', { class: 'll-note ll-note--sealed', hidden: true });
  function setOffset(v) {
    const c = clamp(Math.round(Number(v) / 10) * 10, -500, 500);
    if (c === (showNow().musicOffsetMs || 0)) return;
    edit('music-offset', (d) => { d.musicOffsetMs = c; }, 'Change the music offset');
  }
  grid.appendChild(h('section', { class: 'll-card ll-rehearse-card', attrs: { 'aria-label': 'Music timing' } },
    h('h2', { class: 'll-h2' }, 'Music timing'),
    h('p', { class: 'll-muted' }, 'If every light is early or late by the same amount, fix it here.'),
    h('div', { class: 'll-rehearse-offset' },
      h('div', { class: 'll-col', style: 'gap:2px' },
        offsetSlider,
        h('div', { class: 'll-rehearse-ends' }, h('span', null, 'Lights earlier'), h('span', null, 'Lights later'))),
      field('Offset in ms', offsetInput)),
    nudgeBox));

  function syncOffset() {
    const show = showNow();
    const v = show.musicOffsetMs || 0;
    const active = root.getRootNode().activeElement;
    if (Number(offsetSlider.value) !== v) offsetSlider.value = String(v);
    if (active !== offsetInput && offsetInput.value !== String(v)) offsetInput.value = String(v);
  }
  let nudgeRehearsal = true;
  function renderNudge() {
    const { engine, show } = store.get();
    const n = Math.round(engine.nudge_ms || 0);
    if (engine.state === 'starting') pendingNudge = 0;
    if (n !== 0 && engine.show_id === show.id && engine.state !== 'idle') { pendingNudge = n; nudgeRehearsal = !!engine.rehearsal; }
    nudgeBox.hidden = pendingNudge === 0;
    if (nudgeBox.hidden) return;
    clear(nudgeBox);
    nudgeBox.append(icon('clock'),
      h('div', { class: 'll-col', style: 'gap:8px' },
        h('span', null, `You nudged by ${pendingNudge > 0 ? '+' : ''}${pendingNudge} ms during the ${nudgeRehearsal ? 'rehearsal' : 'show'}`),
        h('div', { class: 'll-rehearse-btns' },
          h('button', { type: 'button', class: 'll-btn', onClick: keepNudge }, 'Keep it'),
          h('button', { type: 'button', class: 'll-btn ll-btn--ghost', onClick: () => { pendingNudge = 0; renderNudge(); } }, 'Not now'))));
  }
  async function keepNudge() {
    const n = pendingNudge;
    if (!n) return;
    pendingNudge = 0;
    const cur = showNow().musicOffsetMs || 0;
    const next = clamp(cur + n, -500, 500);
    edit('keep-nudge', (d) => { d.musicOffsetMs = next; }, 'Keep the nudge');
    if (cur + n !== next) ctx.toast('The offset is at its limit, so it was capped at 500 ms.', 'warn');
    else ctx.toast(`Music offset is now ${next} ms.`, 'ok');
    // A run still going has the nudge applied already; take it back so it is not counted twice.
    const e = store.get().engine;
    if (e.state !== 'idle' && Math.round(e.nudge_ms || 0) === n) {
      try { await api.engineNudge(-n); } catch { /* the engine may have stopped */ }
    }
    renderNudge();
  }

  // ============================================================ checklist
  const checkEls = {};
  const CHECKS = [
    { key: 'crossfadeOff', label: 'Spotify crossfade is off', hint: 'Crossfade blurs the start of each song, so the lights drift.' },
    { key: 'volumeSet', label: 'Speaker volume is set' },
    { key: 'lights', label: 'Every light answers', auto: true },
    { key: 'rehearsed', label: 'One full rehearsal watched', persist: true },
    { key: 'sealed', label: 'The answer is sealed', auto: true },
  ];
  const checksList = h('ul', { class: 'll-rehearse-checks' });
  for (const c of CHECKS) {
    const input = h('input', {
      type: 'checkbox', disabled: !!c.auto,
      onChange: (e) => {
        const val = e.target.checked;
        edit(`check-${c.key}`, (d) => { d.checks = { ...(d.checks || {}), [c.key]: val }; }, `Tick ${c.label}`);
      },
    });
    const hint = h('small');
    const label = h('label', { class: `ll-rehearse-check${c.auto ? ' is-auto' : ''}` },
      input, h('span', null, c.label, hint));
    checkEls[c.key] = { input, hint };
    checksList.appendChild(h('li', null, label));
  }
  grid.appendChild(h('section', { class: 'll-card ll-rehearse-card', attrs: { 'aria-label': 'Before the party' } },
    h('h2', { class: 'll-h2' }, 'Before the party'), checksList));

  function lightsStatus() {
    const show = showNow();
    const states = api.getStates() || {};
    const ents = showEntities(show);
    const bad = ents.filter((e) => !states[e] || states[e].state === 'unavailable');
    return { ok: ents.length > 0 && !bad.length, bad, total: ents.length };
  }
  function renderChecks() {
    const show = showNow();
    if (!show) return;
    const checks = show.checks || {};
    for (const c of CHECKS) {
      const { input, hint } = checkEls[c.key];
      let on = !!checks[c.key];
      let note = c.hint || '';
      if (c.key === 'lights') {
        const s = lightsStatus();
        on = s.ok;
        if (!s.total) note = 'Add lights on the Stage tab first.';
        else if (!s.ok) note = `Not answering: ${s.bad.slice(0, 4).join(', ')}${s.bad.length > 4 ? ` and ${s.bad.length - 4} more` : ''}`;
        else note = 'Ticks itself when every light is there and awake.';
      } else if (c.key === 'sealed') {
        on = sealed === true;
        note = sealed === null ? 'Checking.' : 'Ticks itself once the answer is sealed on the Finale tab.';
      } else if (c.key === 'rehearsed') {
        note = 'Ticks itself when a rehearsal reaches the end.';
      }
      input.checked = on;
      hint.textContent = note;
      hint.hidden = !note;
    }
  }

  async function refreshSealed() {
    const show = showNow();
    if (!show) return;
    try {
      const res = await api.keeperStatus(show.id);
      if (!alive) return;
      const next = !!res.sealed;
      if (next !== sealed) { sealed = next; renderChecks(); }
    } catch (e) {
      console.warn('Limelight: could not check the sealed answer', e);
    }
  }
  const poll = setInterval(refreshSealed, 5000);
  disposers.push(() => clearInterval(poll));

  // ============================================================ wiring
  function onEngine() {
    updateLive();
    updateButtons();
    renderNudge();
    const { engine, show } = store.get();
    if (engine.state === 'starting') fullRun = (engine.t || 0) < 3;
    if (engine.state === 'finished' && engine.rehearsal && fullRun && engine.show_id === show.id && !(show.checks && show.checks.rehearsed)) {
      store.update((d) => { d.checks = { ...(d.checks || {}), rehearsed: true }; }, { undo: false, label: 'Rehearsal watched' });
    }
    scheduleDraw();
  }
  function onShow() {
    renderProblems();
    syncLights();
    syncOffset();
    renderChecks();
    renderNudge();
    updateTime();
    scheduleHealth();
  }
  disposers.push(store.subscribe(onShow, ['show']));
  disposers.push(store.subscribe(onEngine, ['engine', 'playing']));
  disposers.push(store.subscribe(() => { updateTime(); if (engineForThisShow() && engineBusy()) scheduleDraw(); }, ['t']));
  disposers.push(api.onStates(() => { if (alive) renderChecks(); }));

  renderProblems();
  syncLights();
  syncOffset();
  renderChecks();
  renderNudge();
  updateLive();
  renderHealth();
  refreshSealed();

  return {
    destroy() {
      alive = false;
      for (const d of disposers.splice(0)) { try { d(); } catch { /* ignore */ } }
      clearTimeout(healthTimer);
      clearTimeout(retryTimer);
      if (drawRaf) cancelAnimationFrame(drawRaf);
      if (ro) ro.disconnect();
      if (activeTest) activeTest.finish(true);
    },
  };
}
