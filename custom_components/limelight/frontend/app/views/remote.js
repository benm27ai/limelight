// Showtime (was Remote): the show control. Built for one hand on a phone, fine on a desktop too.

import { h, icon, clear, segmented } from '../ui.js';
import { entitiesOf, showEntities, showDuration, hasReveal, validateShow } from '../../core/model.js';
import { fmtClock } from '../../core/time.js';

export const meta = { id: 'remote', title: 'Showtime' };

export const styles = `
.ll-remote { min-height: 100%; display: flex; justify-content: center; padding: 18px 14px 44px; }
.ll-remote-col { width: 100%; max-width: 440px; min-width: 0; display: flex; flex-direction: column; gap: 18px; }
.ll-remote-head { display: flex; flex-direction: column; gap: 4px; }
.ll-remote-title { font-family: var(--ll-display); font-weight: 700; font-size: 32px; line-height: 1.15; letter-spacing: -.025em; overflow-wrap: anywhere; }
.ll-remote-sub { color: var(--ll-text-3); font-size: 15px; overflow-wrap: anywhere; }
.ll-remote-modes .ll-seg { display: flex; width: 100%; }
.ll-remote-modes .ll-seg { padding: 3px; border-radius: 12px; }
.ll-remote-modes .ll-seg-btn { flex: 1 1 0; min-height: 44px; font-size: 15px; white-space: normal; border-radius: 10px; }
.ll-remote-ready { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0; border-radius: 14px; background: var(--ll-panel); overflow: hidden; }
.ll-remote-row { display: flex; align-items: center; gap: 12px; min-height: 50px; padding: 8px 16px; background: transparent; font-size: 15px; }
.ll-remote-row + .ll-remote-row { box-shadow: inset 0 1px 0 var(--ll-line); }
.ll-remote-row > span { min-width: 0; overflow-wrap: anywhere; }
.ll-remote-row.is-ok > .ll-icon { color: var(--ll-ok); }
.ll-remote-row.is-bad { background: rgba(255,198,74,.08); }
.ll-remote-row.is-bad > .ll-icon { color: var(--ll-warn); }
.ll-remote-stage { display: flex; flex-direction: column; align-items: center; gap: 16px; padding: 6px 0; }
.ll-remote-start { width: 210px; height: 210px; border-radius: 50%; border: 0; cursor: pointer; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px;
  background: var(--ll-accent); color: var(--ll-on-accent);
  font-family: var(--ll-display); font-weight: 700; font-size: 18px; line-height: 1.15; letter-spacing: -.01em; text-align: center; padding: 0 28px;
  box-shadow: 0 0 0 12px rgba(230,243,156,.1), 0 0 70px rgba(230,243,156,.28); -webkit-tap-highlight-color: transparent; transition: transform .08s, box-shadow .15s; }
.ll-remote-start:hover { box-shadow: 0 0 0 12px rgba(230,243,156,.16), 0 0 80px rgba(230,243,156,.36); }
.ll-remote-start:active { transform: scale(.97); }
.ll-remote-start[disabled] { opacity: .4; cursor: not-allowed; box-shadow: none; transform: none; }
.ll-remote-ring { position: relative; width: 200px; height: 200px; }
.ll-remote-ring svg { width: 100%; height: 100%; display: block; transform: rotate(-90deg); }
.ll-remote-ring-bg { fill: none; stroke: var(--ll-raised); stroke-width: 8; }
.ll-remote-ring-fg { fill: none; stroke: var(--ll-accent); stroke-width: 8; stroke-linecap: round; }
.ll-remote-ring-mid { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; text-align: center; padding: 0 30px; }
.ll-remote-clock { font-family: var(--ll-display); font-variant-numeric: tabular-nums; font-size: 40px; font-weight: 600; letter-spacing: -.03em; line-height: 1; }
.ll-remote-clock small { display: block; margin-top: 6px; font-size: 15px; font-weight: 400; letter-spacing: 0; color: var(--ll-text-3); }
.ll-remote-state { font-family: var(--ll-display); font-weight: 600; font-size: 19px; letter-spacing: -.01em; margin-top: 6px; }
.ll-remote-lock { color: var(--ll-text-2); font-size: 14px; line-height: 1.3; }
.ll-remote-msg { color: var(--ll-text-2); font-size: 14px; text-align: center; }
.ll-remote .ll-btn { min-height: 52px; font-size: 15.5px; border-radius: 14px; padding: 0 18px; white-space: normal; text-align: center; }
.ll-remote-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; width: 100%; }
.ll-remote-nudge { width: 100%; display: flex; flex-direction: column; gap: 8px; }
.ll-remote-nudge-val { text-align: center; color: var(--ll-text-2); font-size: 15px; }
.ll-remote-nudge-val b { font-variant-numeric: tabular-nums; font-weight: 600; color: var(--ll-text); }
.ll-remote-reveal { position: relative; overflow: hidden; width: 100%; min-height: 60px; border-radius: 14px; border: none; background: var(--ll-primary); color: var(--ll-on-primary); cursor: pointer;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; font-weight: 600; font-size: 17px; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
.ll-remote-reveal-fill { position: absolute; inset: 0; background: var(--ll-accent); transform: scaleX(0); transform-origin: left center; pointer-events: none; }
.ll-remote-reveal > span { position: relative; display: inline-flex; align-items: center; gap: 8px; }
.ll-remote-reveal small { font-weight: 400; font-size: 13px; color: #48484D; }
.ll-remote-reveal:hover { background: #FFFFFF; }
.ll-remote-over { width: 100%; display: flex; flex-direction: column; gap: 14px; align-items: stretch; }
.ll-remote-foot { color: var(--ll-text-3); font-size: 14px; text-align: center; }
.ll-remote-count { position: fixed; inset: 0; z-index: 1050; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; width: 100%; border: 0; border-radius: 0; background: rgba(0,0,0,.97); color: var(--ll-text); cursor: pointer; }
.ll-remote-count-n { font-family: var(--ll-display); font-weight: 700; font-size: min(46vw, 220px); line-height: 1; color: var(--ll-accent); }
.ll-remote-count-hint { color: var(--ll-text-2); font-size: 17px; }
`;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const STATE_WORDS = {
  intro: 'Intro video playing',
  starting: 'Starting',
  running: 'Playing',
  jumping: 'Jumping to the next song',
  finished: 'Finished',
  error: 'Something went wrong',
};
const RUNNING = ['intro', 'starting', 'running', 'jumping'];

function lockWords(lock) {
  if (!lock || lock.quality === 'none') return 'Finding the music';
  if (lock.quality === 'tight') return `Locked to the music, within ${Math.max(1, Math.round(lock.width_ms || 0))} ms`;
  return 'Roughly locked';
}

let rememberedMode = 'real';

export function mount(root, ctx) {
  const { store, api } = ctx;
  let alive = true;
  const disposers = [];
  let mode = rememberedMode;
  let sealed = null; // null = not known yet
  let starting = false;
  let countdown = null; // { el, timer }
  let phaseKey = '';
  let recvAt = performance.now();
  let skewed = false;
  let hold = null;
  let ticker = 0;
  const showNow = () => store.get().show;
  const engineMine = () => {
    const { engine, show } = store.get();
    return !engine.show_id || engine.show_id === show.id;
  };
  const phase = () => {
    const e = store.get().engine;
    if (RUNNING.includes(e.state)) return 'running';
    if (e.state === 'error' && engineMine()) return 'error';
    if (e.state === 'finished' && engineMine()) return 'finished';
    return 'idle';
  };

  // ------------------------------------------------------------ skeleton
  const titleEl = h('h1', { class: 'll-remote-title' });
  const subEl = h('p', { class: 'll-remote-sub' });
  const modesEl = h('div', { class: 'll-remote-modes' });
  const readyEl = h('ul', { class: 'll-remote-ready', attrs: { 'aria-label': 'Ready to go' } });
  const stageEl = h('div', { class: 'll-remote-stage' });
  const col = h('div', { class: 'll-remote-col' },
    h('div', { class: 'll-remote-head' }, titleEl, subEl),
    modesEl, readyEl, stageEl,
    h('p', { class: 'll-remote-foot' }, 'House lights stops the show and puts the room back the way it was.'));
  root.appendChild(h('div', { class: 'll-remote' }, col));

  // -------------------------------------------------------------- header
  function renderHeader() {
    const show = showNow();
    if (!show) return;
    const states = api.getStates() || {};
    const sp = show.speaker ? (states[show.speaker]?.attributes?.friendly_name || show.speaker) : 'No speaker chosen';
    const n = showEntities(show).length ? show.fixtures.filter((f) => entitiesOf(f).length).length : 0;
    titleEl.textContent = show.name;
    subEl.textContent = `${sp}, ${n} ${n === 1 ? 'light' : 'lights'}, ${fmtClock(showDuration(show))}`;
  }

  // ---------------------------------------------------------------- mode
  const modeSeg = segmented([
    { value: 'real', label: 'Real show' },
    { value: 'rehearsal', label: 'Rehearsal (gold)' },
  ], mode, (v) => { mode = v; rememberedMode = v; renderReady(); renderStage(true); });
  modesEl.appendChild(modeSeg);

  // ----------------------------------------------------------- readiness
  let readySig = '';
  function readiness() {
    const show = showNow();
    const states = api.getStates() || {};
    const rows = [];
    // speaker
    const sp = show.speaker ? states[show.speaker] : null;
    if (!show.speaker) rows.push({ ok: false, text: 'Pick a speaker on the Music page.' });
    else if (!sp || sp.state === 'unavailable') rows.push({ ok: false, text: `${sp?.attributes?.friendly_name || show.speaker} is not answering.` });
    else rows.push({ ok: true, text: `${sp.attributes?.friendly_name || show.speaker} is ready.` });
    // lights
    const fixtures = show.fixtures.filter((f) => entitiesOf(f).length);
    const bad = fixtures.filter((f) => entitiesOf(f).some((e) => !states[e] || states[e].state === 'unavailable'));
    if (!fixtures.length) rows.push({ ok: false, text: 'No lights are set up yet.' });
    else if (!bad.length) rows.push({ ok: true, text: `All ${fixtures.length} ${fixtures.length === 1 ? 'light is' : 'lights are'} answering.` });
    else rows.push({ ok: false, text: `${bad.length} of ${fixtures.length} lights not answering: ${bad.slice(0, 3).map((f) => f.name).join(', ')}${bad.length > 3 ? '...' : ''}` });
    // answer
    if (mode === 'rehearsal') rows.push({ ok: true, text: 'Rehearsal: reveal shows in gold' });
    else if (!hasReveal(show)) rows.push({ ok: true, text: 'This show has no reveal.' });
    else if (sealed === null) rows.push({ ok: false, text: 'Checking the answer.' });
    else if (sealed) rows.push({ ok: true, text: 'The answer is sealed.' });
    else rows.push({ ok: false, text: 'The answer is not sealed. The reveal will show in gold.' });
    return rows;
  }
  function renderReady() {
    if (!showNow()) return;
    const rows = readiness();
    const sig = rows.map((r) => `${r.ok}|${r.text}`).join('\n');
    if (sig === readySig) return;
    readySig = sig;
    clear(readyEl);
    for (const r of rows) {
      readyEl.appendChild(h('li', { class: `ll-remote-row ${r.ok ? 'is-ok' : 'is-bad'}` }, icon(r.ok ? 'check' : 'alert', 22), h('span', null, r.text)));
    }
  }

  async function refreshSealed() {
    const show = showNow();
    if (!show) return;
    try {
      const res = await api.keeperStatus(show.id);
      if (!alive) return;
      const next = !!res.sealed;
      if (next !== sealed) { sealed = next; renderReady(); }
    } catch (e) { console.warn('Limelight: could not check the sealed answer', e); }
  }

  // ------------------------------------------------------------ starting
  async function onStart() {
    if (starting || countdown) return;
    const show = showNow();
    starting = true;
    renderStage(true);
    try {
      try { await ctx.saveNow?.(); } catch (e) { console.warn(e); }
      const problem = validateShow(showNow()).find((p) => p.level === 'error');
      if (problem) { ctx.toast(problem.message, 'warn'); return; }
      const rehearsal = mode === 'rehearsal';
      if (!rehearsal && hasReveal(show)) {
        try { const res = await api.keeperStatus(show.id); sealed = !!res.sealed; renderReady(); } catch { /* fall back to what we know */ }
        if (sealed !== true) {
          const ok = await ctx.confirm('The answer is not sealed. The reveal will show in gold. Start anyway?', 'Start');
          if (!ok || !alive) return;
        }
      }
      if (!alive) return;
      const go = await runCountdown();
      if (!go || !alive) return;
      try { ctx.transport?.pause?.(); } catch { /* ignore */ }
      const res = await api.engineStart({ showId: show.id, rehearsal, fromT: 0 });
      if (res && res.warning) ctx.toast(res.warning, 'warn');
      store.set({ playing: 'live' });
    } catch (e) {
      console.warn('Limelight: could not start the show', e);
      if (alive) ctx.toast((e && e.message) || 'Could not start the show.', 'error');
    } finally {
      starting = false;
      if (alive) renderStage(true);
    }
  }

  /** 3, 2, 1. Resolves true when it finishes, false if the user taps to cancel. */
  function runCountdown() {
    return new Promise((resolve) => {
      let n = 3;
      const numEl = h('div', { class: 'll-remote-count-n', attrs: { 'aria-hidden': 'true' } }, String(n));
      const live = h('span', { class: 'll-sr', style: 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)', role: 'status' }, 'Starting in 3');
      const el = h('button', { type: 'button', class: 'll-remote-count', attrs: { 'aria-label': 'Cancel the countdown' }, onClick: () => finish(false) },
        numEl, live, h('div', { class: 'll-remote-count-hint' }, 'Tap anywhere to cancel'));
      const c = { el, timer: 0 };
      countdown = c;
      function finish(go) {
        if (countdown !== c) return;
        clearInterval(c.timer);
        el.remove();
        countdown = null;
        resolve(go);
      }
      c.finish = finish;
      c.timer = setInterval(() => {
        n -= 1;
        if (n <= 0) { finish(true); return; }
        numEl.textContent = String(n);
        live.textContent = String(n);
      }, 1000);
      root.appendChild(el);
      el.focus();
    });
  }

  // ------------------------------------------------------------- running
  let ringFg = null;
  let clockEl = null;
  let stateEl = null;
  let lockEl = null;
  let msgEl = null;
  let nudgeVal = null;
  const RING_R = 100;
  const CIRC = 2 * Math.PI * RING_R;

  function liveT() {
    const e = store.get().engine;
    const total = showDuration(showNow());
    if (e.state !== 'running' && e.state !== 'jumping') return clamp(e.t || 0, 0, total);
    const age = skewed ? (performance.now() - recvAt) / 1000 : Date.now() / 1000 - e.ts;
    return clamp((e.t || 0) + Math.max(0, age), 0, total);
  }
  function updateRunning() {
    if (!ringFg) return;
    const e = store.get().engine;
    const total = showDuration(showNow());
    const t = liveT();
    const p = total > 0 ? t / total : 0;
    ringFg.style.strokeDashoffset = String(CIRC * (1 - p));
    const clock = `${fmtClock(t)} of ${fmtClock(total)}`;
    if (clockEl.dataset.v !== clock) {
      clockEl.dataset.v = clock;
      clockEl.firstChild.textContent = fmtClock(t);
      clockEl.lastChild.textContent = `of ${fmtClock(total)}`;
    }
    stateEl.textContent = STATE_WORDS[e.state] || e.state;
    lockEl.textContent = lockWords(e.lock);
    msgEl.textContent = e.message || '';
    msgEl.hidden = !e.message;
    const n = Math.round(e.nudge_ms || 0);
    nudgeVal.replaceChildren(document.createTextNode('Nudge '), h('b', null, `${n > 0 ? '+' : ''}${n} ms`));
  }

  async function nudge(delta) {
    try {
      const res = await api.engineNudge(delta);
      if (alive && res && Number.isFinite(res.nudge_ms)) {
        const e = store.get().engine;
        if (e.nudge_ms !== res.nudge_ms) store.set({ engine: { ...e, nudge_ms: res.nudge_ms } });
      }
    } catch (e) {
      console.warn('Limelight: could not nudge', e);
      ctx.toast('Could not nudge the lights.', 'error');
    }
  }
  async function stop(houseLights) {
    try { await api.engineStop({ houseLights }); } catch (e) {
      console.warn('Limelight: could not stop', e);
      ctx.toast('Could not stop the show.', 'error');
    }
  }
  async function fireReveal() {
    try {
      await api.engineRevealNow();
      ctx.toast('Reveal sent.', 'ok');
    } catch (e) {
      console.warn('Limelight: could not reveal now', e);
      ctx.toast((e && e.message) || 'Could not fire the reveal.', 'error');
    }
  }

  function revealButton() {
    const fill = h('span', { class: 'll-remote-reveal-fill', attrs: { 'aria-hidden': 'true' } });
    const btn = h('button', {
      type: 'button', class: 'll-remote-reveal',
      attrs: { 'aria-label': 'Reveal now. Hold for one second.' },
      onContextmenu: (e) => e.preventDefault(),
    }, fill, h('span', null, icon('bolt', 22), 'Reveal now'), h('small', { style: 'position:relative' }, 'Hold for 1 second'));
    const reset = () => {
      if (hold) cancelAnimationFrame(hold.raf);
      hold = null;
      fill.style.transform = 'scaleX(0)';
    };
    btn.addEventListener('pointerdown', (e) => {
      if (hold || (e.button != null && e.button > 0)) return;
      e.preventDefault();
      const mine = { start: performance.now(), raf: 0 };
      hold = mine;
      const step = () => {
        if (hold !== mine) return;
        const p = (performance.now() - mine.start) / 1000;
        fill.style.transform = `scaleX(${Math.min(1, p)})`;
        if (p >= 1) { reset(); fireReveal(); return; }
        mine.raf = requestAnimationFrame(step);
      };
      step();
    });
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(ev, reset);
    // A click with no pointer (Enter, Space, a screen reader) asks first instead.
    btn.addEventListener('click', async (e) => {
      if (e.detail !== 0) return;
      const ok = await ctx.confirm('Fire the reveal now?', 'Reveal now');
      if (ok && alive) fireReveal();
    });
    return btn;
  }

  function renderStage(force) {
    const show = showNow();
    if (!show) return;
    const ph = phase();
    const errs = validateShow(show).filter((p) => p.level === 'error');
    const key = `${ph}|${starting}|${errs[0]?.message || ''}|${mode}`;
    if (!force && key === phaseKey) return;
    phaseKey = key;
    if (hold) { cancelAnimationFrame(hold.raf); hold = null; }
    ringFg = null;
    clear(stageEl);
    const engine = store.get().engine;
    const running = ph === 'running';
    modesEl.hidden = ph !== 'idle';
    readyEl.hidden = ph !== 'idle';
    if (running) {
      stageEl.appendChild(h('span', { class: `ll-chip${engine.rehearsal ? ' ll-chip--warn' : ''}` }, engine.rehearsal ? 'Rehearsal (gold)' : 'Real show'));
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 224 224');
      svg.setAttribute('aria-hidden', 'true');
      const bg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      const fg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      for (const [c, cls] of [[bg, 'll-remote-ring-bg'], [fg, 'll-remote-ring-fg']]) {
        c.setAttribute('cx', '112'); c.setAttribute('cy', '112'); c.setAttribute('r', String(RING_R));
        c.setAttribute('class', cls);
        svg.appendChild(c);
      }
      fg.style.strokeDasharray = String(CIRC);
      ringFg = fg;
      clockEl = h('div', { class: 'll-remote-clock' }, document.createTextNode(''), h('small', null));
      stateEl = h('div', { class: 'll-remote-state', role: 'status' });
      lockEl = h('div', { class: 'll-remote-lock' });
      msgEl = h('div', { class: 'll-remote-msg', hidden: true });
      nudgeVal = h('div', { class: 'll-remote-nudge-val', attrs: { 'aria-live': 'polite' } });
      stageEl.appendChild(h('div', { class: 'll-remote-ring' }, svg,
        h('div', { class: 'll-remote-ring-mid' }, clockEl, stateEl, lockEl)));
      stageEl.appendChild(msgEl);
      stageEl.appendChild(h('div', { class: 'll-remote-nudge' },
        h('div', { class: 'll-remote-pair' },
          h('button', { type: 'button', class: 'll-btn', onClick: () => nudge(-25) }, icon('chevronLeft', 20), 'Lights earlier'),
          h('button', { type: 'button', class: 'll-btn', onClick: () => nudge(25) }, 'Lights later', icon('chevronRight', 20))),
        nudgeVal));
      stageEl.appendChild(revealButton());
      stageEl.appendChild(h('div', { class: 'll-remote-pair' },
        h('button', { type: 'button', class: 'll-btn', onClick: () => stop(true) }, icon('sun', 20), 'House lights'),
        h('button', { type: 'button', class: 'll-btn', onClick: () => stop(false) }, icon('stop', 20), 'Stop')));
      updateRunning();
      return;
    }
    if (ph === 'finished') {
      stageEl.appendChild(h('div', { class: 'll-remote-over' },
        h('div', { class: 'll-note ll-note--ok', role: 'status' }, icon('check'), 'The show is over. The lights will stay like this until you bring the room back.'),
        h('button', { type: 'button', class: 'll-btn ll-btn--primary', onClick: () => stop(true) }, icon('sun', 20), 'House lights'),
        h('button', { type: 'button', class: 'll-btn', disabled: starting, onClick: onStart }, icon('play', 20), 'Run it again'),
        tvButtons()));
      return;
    }
    if (ph === 'error') {
      stageEl.appendChild(h('div', { class: 'll-remote-over' },
        h('div', { class: 'll-note ll-note--warn', role: 'alert' }, icon('alert'), engine.message || 'Something went wrong.'),
        h('button', { type: 'button', class: 'll-btn ll-btn--primary', onClick: () => stop(true) }, icon('sun', 20), 'House lights')));
      return;
    }
    if (errs.length) {
      stageEl.appendChild(h('div', { class: 'll-note ll-note--warn', style: 'width:100%' }, icon('alert'), errs[0].message));
    }
    stageEl.appendChild(h('button', {
      type: 'button', class: 'll-remote-start', disabled: starting || errs.length > 0, onClick: onStart,
    }, icon('play', 44), 'Start the show'));
    const tv = tvButtons();
    if (tv) stageEl.appendChild(tv);
  }

  /** The TV (TV page): show the waiting loop, or close the video. Empty if there is no TV. */
  function tvButtons() {
    const sc = showNow()?.screen;
    if (!sc || !sc.player) return null;
    const run = async (video, ok) => {
      try {
        await api.callService('limelight', 'screen', { entity_id: sc.player, video });
        ctx.toast(ok, 'ok');
      } catch (e) {
        ctx.toast((e && e.message) || 'The TV did not take it.', 'error');
      }
    };
    return h('div', { class: 'll-remote-pair' },
      h('button', { type: 'button', class: 'll-btn', disabled: !sc.waiting, onClick: () => run(sc.waiting, 'The waiting screen is on the TV.') }, icon('image', 20), 'Waiting screen'),
      h('button', { type: 'button', class: 'll-btn', onClick: () => run('off', 'Closed the video on the TV.') }, icon('close', 20), 'TV video off'));
  }

  // -------------------------------------------------------------- wiring
  function onEngine() {
    recvAt = performance.now();
    const e = store.get().engine;
    skewed = Math.abs(Date.now() / 1000 - e.ts) > 1.5;
    renderStage(false);
    updateRunning();
  }
  disposers.push(store.subscribe(onEngine, ['engine']));
  disposers.push(store.subscribe(() => { renderHeader(); renderReady(); renderStage(false); }, ['show']));
  disposers.push(api.onStates(() => { if (alive) { renderHeader(); renderReady(); } }));
  const poll = setInterval(refreshSealed, 5000);
  disposers.push(() => clearInterval(poll));
  ticker = setInterval(() => { if (alive && ringFg) updateRunning(); }, 100);

  renderHeader();
  renderReady();
  renderStage(true);
  refreshSealed();

  return {
    destroy() {
      alive = false;
      for (const d of disposers.splice(0)) { try { d(); } catch { /* ignore */ } }
      clearInterval(ticker);
      if (countdown) countdown.finish(false);
      if (hold) { cancelAnimationFrame(hold.raf); hold = null; }
    },
  };
}
