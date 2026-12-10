// Effects: what one fixture shows at time t (sample) and which commands to send
// to make a real light do it (commands). Pure module. See SPEC.md sections 3.1 and 4.

import { SPEEDS, REVEAL, locate } from './model.js';
import { beatDur, beatTimesInRange } from './time.js';
import { hexToRgb, rgbToHex, mixHex, resolveColor, hueHex, hexHue } from './color.js';

const EPS = 1e-6;
const ON_MIN = 0.001;
const MAX_STEPS = 4000;

const clamp01 = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
const num = (v, d) => (Number.isFinite(v) ? v : d);
const speedOf = (ctx) => (SPEEDS[ctx?.speed] ? ctx.speed : 'fast');
const minIv = (ctx) => SPEEDS[speedOf(ctx)].minInterval;
const normHex = (h) => rgbToHex(hexToRgb(h));

/** FNV-1a hash of a string, 32 bit. */
export function hashString(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Small seeded PRNG. Returns a function giving floats in [0,1). */
export function mulberry32(seed) {
  let a = seed | 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ helpers

function state(clip, ctx, color, brightness) {
  const b = clamp01(brightness);
  return { on: b > ON_MIN, color: resolveColor(color, ctx.show, ctx.revealColor), brightness: b };
}

/** Color as it goes into a command: '$reveal' stays a token. */
function cmdColor(color) {
  return color === REVEAL ? { color: REVEAL, reveal: true } : { color: normHex(color), reveal: false };
}

function cmd(t, color, brightness, transition) {
  const c = cmdColor(color);
  const b = clamp01(brightness);
  return { t, on: b > ON_MIN, color: c.color, brightness: b, transition: Math.max(0, transition), reveal: c.reveal };
}

/** Keep commands at least minInterval apart. Nudges near misses, drops real ones. */
function enforceSpacing(cmds, minInterval) {
  const sorted = cmds.slice().sort((a, b) => a.t - b.t);
  const out = [];
  for (const c of sorted) {
    const last = out[out.length - 1];
    if (last) {
      const gap = c.t - last.t;
      if (gap < minInterval - EPS) continue;
      if (gap < minInterval) c.t = last.t + minInterval + 1e-9;
    }
    out.push(c);
  }
  return out;
}

function intervalAt(show, t, every) {
  const step = Math.max(0.125, num(every, 1));
  const loc = locate(show, t);
  return (loc.segment ? beatDur(loc.segment) : 0.5) * step;
}

/** Beat-aligned step times inside the whole clip, with a plain grid as a fallback. */
function rawSteps(clip, ctx) {
  const every = Math.max(0.125, num(clip.every, 1));
  const a = clip.start;
  const b = clip.start + clip.dur;
  let ts = beatTimesInRange(ctx.show, a, b, every);
  if (!ts.length) {
    const step = 0.5 * every;
    ts = [];
    for (let k = 0; k < MAX_STEPS; k++) {
      const t = a + k * step;
      if (t >= b - 1e-9) break;
      ts.push(t);
    }
  }
  return ts.length > MAX_STEPS ? ts.slice(0, MAX_STEPS) : ts;
}

/** Steps thinned so no two are closer than the speed class allows. */
function stepPlan(clip, ctx) {
  const raw = rawSteps(clip, ctx);
  const minGap = minIv(ctx);
  const steps = [];
  for (const t of raw) {
    if (!steps.length || t - steps[steps.length - 1] >= minGap - EPS) steps.push(t);
  }
  return { steps, widened: steps.length < raw.length };
}

/** Index of the last step at or before t, or -1. */
function stepIndexAt(steps, t) {
  let lo = 0;
  let hi = steps.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (steps[mid] <= t + EPS) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

function stepLen(steps, i, clipEnd) {
  const next = i + 1 < steps.length ? steps[i + 1] : clipEnd;
  return Math.max(0.05, next - steps[i]);
}

// -------------------------------------------------------------------- pulse

function pulsePlan(clip, ctx) {
  const every = Math.max(0.125, num(clip.every, 1));
  const raw = rawSteps(clip, ctx);
  const m0 = minIv(ctx);
  const attackGap = Math.max(0.1, m0);
  const need = attackGap + m0;
  if (!raw.length) return { mode: 'pulse', m: 1, pulses: [], attackGap };
  let minI = Infinity;
  for (const t of raw) minI = Math.min(minI, intervalAt(ctx.show, t, every));
  let m = 0;
  for (const cand of [1, 2, 4]) {
    if (minI * cand >= need - 1e-9) {
      m = cand;
      break;
    }
  }
  if (!m) return { mode: 'hold', m: 0, pulses: [], attackGap };
  const pulses = [];
  raw.forEach((t, i) => {
    if (i % m) return;
    if (pulses.length && t - pulses[pulses.length - 1].t < need - 1e-9) return;
    pulses.push({ t, I: intervalAt(ctx.show, t, every) * m });
  });
  return { mode: 'pulse', m, pulses, attackGap };
}

function pulseState(clip, t, ctx, plan) {
  if (plan.mode === 'hold') return state(clip, ctx, clip.color, (clamp01(clip.brightness) + clamp01(clip.brightness2)) / 2);
  const ts = plan.pulses.map((p) => p.t);
  const i = stepIndexAt(ts, t);
  if (i < 0) return state(clip, ctx, clip.color, clip.brightness2);
  const p = plan.pulses[i];
  const k = Math.min(1, Math.max(0, (t - p.t) / (0.8 * p.I)));
  const b1 = clamp01(clip.brightness);
  const b2 = clamp01(clip.brightness2);
  return state(clip, ctx, clip.color, b1 + (b2 - b1) * k);
}

function pulseCommands(clip, a, end, ctx) {
  const plan = pulsePlan(clip, ctx);
  const mi = minIv(ctx);
  if (plan.mode === 'hold') {
    const s = pulseState(clip, a, ctx, plan);
    return [cmd(a, clip.color, s.brightness, 0.2)];
  }
  const out = [];
  const g = plan.attackGap;
  const b1 = clamp01(clip.brightness);
  const b2 = clamp01(clip.brightness2);
  const inWindow = plan.pulses.filter((p) => p.t >= a - EPS && p.t < end - EPS);
  if (!inWindow.length || inWindow[0].t > a + EPS) {
    // mid-clip start: set the state now, and finish a decay that is already running
    const s = pulseState(clip, a, ctx, plan);
    out.push(cmd(a, clip.color, s.brightness, 0));
    const i = stepIndexAt(plan.pulses.map((p) => p.t), a);
    if (i >= 0) {
      const p = plan.pulses[i];
      const decEnd = p.t + 0.8 * p.I;
      const at = a + g;
      const next = inWindow.length ? inWindow[0].t : Infinity;
      if (decEnd - at >= 0.05 && at < end - EPS && next - at >= mi - EPS) {
        out.push(cmd(at, clip.color, b2, decEnd - at));
      }
    }
  }
  inWindow.forEach((p, idx) => {
    out.push(cmd(p.t, clip.color, b1, 0));
    const at = p.t + g;
    const next = idx + 1 < inWindow.length ? inWindow[idx + 1].t : Infinity;
    if (at < end - EPS && next - at >= mi - EPS) {
      out.push(cmd(at, clip.color, b2, Math.max(0.05, 0.8 * p.I - g)));
    }
  });
  return out;
}

// --------------------------------------------------------------------- fade

function fadeFraction(clip, t) {
  return clip.dur > 0 ? Math.min(1, Math.max(0, (t - clip.start) / clip.dur)) : 0;
}

function fadeState(clip, t, ctx) {
  const k = fadeFraction(clip, t);
  const b1 = clamp01(clip.brightness);
  const b2 = clamp01(clip.brightness2);
  const c1 = resolveColor(clip.color, ctx.show, ctx.revealColor);
  const c2 = resolveColor(clip.color2, ctx.show, ctx.revealColor);
  const b = b1 + (b2 - b1) * k;
  return { on: b > ON_MIN, color: mixHex(c1, c2, k), brightness: b };
}

/** Fade state for a command: keeps the '$reveal' token when a color cannot be mixed ahead of time. */
function fadeCmd(clip, t, transition, stateT = t) {
  const k = fadeFraction(clip, stateT);
  const b = clamp01(clip.brightness) + (clamp01(clip.brightness2) - clamp01(clip.brightness)) * k;
  let color;
  if (clip.color === REVEAL || clip.color2 === REVEAL) color = k < 0.5 ? clip.color : clip.color2;
  else color = mixHex(clip.color, clip.color2, k);
  return cmd(t, color, b, transition);
}

function fadeCommands(clip, a, end, ctx) {
  const total = end - a;
  const mi = minIv(ctx);
  const gap = Math.max(0.1, mi);
  const cEnd = clip.start + clip.dur;
  const endCmd = (t, tr) => {
    if (end >= cEnd - 1e-9) return cmd(t, clip.color2, clip.brightness2, tr);
    return fadeCmd(clip, t, tr, end);
  };
  if (speedOf(ctx) === 'slow' || total < gap + Math.max(0.1, mi)) {
    return [endCmd(a, total)];
  }
  return [fadeCmd(clip, a, 0), endCmd(a + gap, end - (a + gap))];
}

// ------------------------------------------------------------------ twinkle

function twinkleValue(clip, ctx, k) {
  const r = mulberry32(hashString(`${clip.id}|${ctx.fixtureId}|${k}`))();
  const hi = clamp01(clip.brightness);
  const lo = clamp01(clip.brightness2);
  return lo + (hi - lo) * r;
}

function twinkleBrightness(clip, t, ctx, plan) {
  const i = stepIndexAt(plan.steps, t);
  if (i < 0) return twinkleValue(clip, ctx, -1);
  const L = stepLen(plan.steps, i, clip.start + clip.dur);
  const k = Math.min(1, Math.max(0, (t - plan.steps[i]) / L));
  const prev = twinkleValue(clip, ctx, i - 1);
  const cur = twinkleValue(clip, ctx, i);
  return prev + (cur - prev) * k;
}

function twinkleCommands(clip, a, end, ctx) {
  const plan = stepPlan(clip, ctx);
  const cEnd = clip.start + clip.dur;
  const out = [];
  const inWin = [];
  plan.steps.forEach((t, i) => {
    if (t >= a - EPS && t < end - EPS) inWin.push(i);
  });
  if (!inWin.length || plan.steps[inWin[0]] > a + EPS) {
    out.push(cmd(a, clip.color, twinkleBrightness(clip, a, ctx, plan), 0));
  }
  for (const i of inWin) {
    out.push(cmd(plan.steps[i], clip.color, twinkleValue(clip, ctx, i), stepLen(plan.steps, i, cEnd)));
  }
  return out;
}

// -------------------------------------------------------------------- chase

const mod = (n, m) => ((n % m) + m) % m;

function chaseLit(idx, ctx) {
  const n = ctx.fixtureCount >= 2 ? ctx.fixtureCount : 0;
  if (n) return mod(idx, n) === num(ctx.fixtureIndex, 0);
  return mod(idx, 2) === 0;
}

function chaseLevel(clip, idx, ctx) {
  return chaseLit(idx, ctx)
    ? { color: clip.color, brightness: clip.brightness }
    : { color: clip.color2, brightness: clip.brightness2 };
}

function chaseCommands(clip, a, end, ctx) {
  const plan = stepPlan(clip, ctx);
  const cEnd = clip.start + clip.dur;
  const out = [];
  const inWin = [];
  plan.steps.forEach((t, i) => {
    if (t >= a - EPS && t < end - EPS) inWin.push(i);
  });
  if (!inWin.length || plan.steps[inWin[0]] > a + EPS) {
    const lv = chaseLevel(clip, stepIndexAt(plan.steps, a), ctx);
    out.push(cmd(a, lv.color, lv.brightness, 0));
  }
  for (const i of inWin) {
    const lv = chaseLevel(clip, i, ctx);
    out.push(cmd(plan.steps[i], lv.color, lv.brightness, Math.min(0.15, stepLen(plan.steps, i, cEnd))));
  }
  return out;
}

// ------------------------------------------------------------------ rainbow
// One trip around the color wheel every `every` beats (at the tempo where the clip starts),
// starting from the hue of `color`. On a group with `spread`, each light starts further round
// the wheel so the colors travel across the room. Every step sends the color the light should
// reach by the next step, with a transition that long, so the light glides between them.

const RAINBOW_MIN_STEP = 0.5; // s; also keeps the command rate kind to light bridges
const RAINBOW_MAX_STEPS = 12; // per trip around the wheel

function rainbowPlan(clip, ctx) {
  const every = Math.max(0.25, num(clip.every, 16));
  const loc = locate(ctx.show, clip.start);
  const cycle = (loc.segment ? beatDur(loc.segment) : 0.5) * every;
  const minStep = Math.max(RAINBOW_MIN_STEP, minIv(ctx));
  let n = Math.min(RAINBOW_MAX_STEPS, Math.floor(cycle / minStep + 1e-9));
  let effCycle = cycle;
  if (n < 3) { // too fast to show the wheel at this speed: go round more slowly
    n = 3;
    effCycle = 3 * minStep;
  }
  const start = clip.color === REVEAL ? 0 : hexHue(clip.color);
  const spread = clip.spread && ctx.fixtureCount > 1 ? (360 * num(ctx.fixtureIndex, 0)) / ctx.fixtureCount : 0;
  return { cycle: effCycle, step: effCycle / n, slowed: effCycle > cycle + 1e-6, hue0: start + spread };
}

const rainbowHue = (clip, plan, t) => plan.hue0 + (360 * (t - clip.start)) / plan.cycle;

function rainbowCommands(clip, a, end, ctx) {
  const plan = rainbowPlan(clip, ctx);
  const mi = minIv(ctx);
  const gap = Math.max(0.1, mi);
  const b = clip.brightness;
  const gridT = (k) => clip.start + k * plan.step;
  const out = [cmd(a, hueHex(rainbowHue(clip, plan, a)), b, 0)];
  let k = Math.floor((a - clip.start) / plan.step + 1e-9) + 1; // first grid point after a
  // start gliding at once, unless the first step is too close to fit another command
  if (gridT(k) - (a + gap) >= mi - EPS && a + gap < end - EPS) {
    out.push(cmd(a + gap, hueHex(rainbowHue(clip, plan, gridT(k))), b, gridT(k) - (a + gap)));
  }
  for (; gridT(k) < end - EPS && out.length < MAX_STEPS; k++) {
    const t = gridT(k);
    if (t - out[out.length - 1].t < mi - EPS) continue;
    const next = Math.min(gridT(k + 1), clip.start + clip.dur);
    out.push(cmd(t, hueHex(rainbowHue(clip, plan, next)), b, next - t));
  }
  return out;
}

// ----------------------------------------------------------------- fade out

/**
 * Seconds a clip's fade-out lasts at show time t (`fadeOut` is in beats), or 0 for none.
 * Blackout: fade to dark at its start. Anything else: fade out when it ends, if nothing follows.
 */
export function fadeOutSeconds(clip, show, t) {
  const beats = num(clip?.fadeOut, 0);
  if (!(beats > 0)) return 0;
  const loc = locate(show, t);
  return beats * (loc.segment ? beatDur(loc.segment) : 0.5);
}

// ------------------------------------------------------------------- public

/**
 * State of one fixture at show time t (clip.start <= t < clip.start + clip.dur).
 * ctx = { show, fixtureId, fixtureIndex, fixtureCount, speed, revealColor }
 */
export function sample(clip, t, ctx) {
  switch (clip.effect) {
    case 'blackout':
      return { on: false, color: '#000000', brightness: 0 };
    case 'reveal':
      return state(clip, ctx, REVEAL, clip.brightness);
    case 'fade':
      return fadeState(clip, t, ctx);
    case 'pulse':
      return pulseState(clip, t, ctx, pulsePlan(clip, ctx));
    case 'twinkle':
      return state(clip, ctx, clip.color, twinkleBrightness(clip, t, ctx, stepPlan(clip, ctx)));
    case 'chase': {
      const plan = stepPlan(clip, ctx);
      const lv = chaseLevel(clip, stepIndexAt(plan.steps, t), ctx);
      return state(clip, ctx, lv.color, lv.brightness);
    }
    case 'rainbow':
      return state(clip, ctx, hueHex(rainbowHue(clip, rainbowPlan(clip, ctx), t)), clip.brightness);
    case 'hold':
    default:
      return state(clip, ctx, clip.color, clip.brightness);
  }
}

/**
 * Commands for the part of the clip inside [t0, t1). The first command is at t0
 * (or at clip.start if t0 is earlier) and sets the state the fixture should have then.
 * Command = { t, on, color, brightness, transition, reveal }
 */
export function commands(clip, t0, t1, ctx) {
  if (!clip || !(clip.dur > 0)) return [];
  const a = Math.max(t0, clip.start);
  const end = Math.min(t1, clip.start + clip.dur);
  if (!(end > a + 1e-9)) return [];
  let out;
  switch (clip.effect) {
    case 'blackout': {
      // a fade to dark finishes `fadeOut` beats after the clip starts (or at its end if sooner)
      const fadeEnd = clip.start + Math.min(fadeOutSeconds(clip, ctx.show, clip.start), clip.dur);
      out = [cmd(a, '#000000', 0, Math.max(0, fadeEnd - a))];
      break;
    }
    case 'reveal':
      out = [cmd(a, REVEAL, clip.brightness, 0)];
      break;
    case 'fade':
      out = fadeCommands(clip, a, end, ctx);
      break;
    case 'pulse':
      out = pulseCommands(clip, a, end, ctx);
      break;
    case 'twinkle':
      out = twinkleCommands(clip, a, end, ctx);
      break;
    case 'chase':
      out = chaseCommands(clip, a, end, ctx);
      break;
    case 'rainbow':
      out = rainbowCommands(clip, a, end, ctx);
      break;
    case 'hold':
    default:
      out = [cmd(a, clip.color, clip.brightness, 0.2)];
  }
  return enforceSpacing(out, minIv(ctx));
}

const ORDINAL = { 2: '2nd', 4: '4th' };

/** Plain-language warning if the effect cannot be done at this speed, else null. */
export function degraded(clip, ctx) {
  if (!clip || !(clip.dur > 0)) return null;
  const speed = speedOf(ctx);
  if (clip.effect === 'pulse') {
    const plan = pulsePlan(clip, ctx);
    if (plan.mode === 'hold') return `Pulse is too fast for a ${speed} light. It will hold instead.`;
    if (plan.m > 1) return `Pulse is too fast for a ${speed} light. It will pulse on every ${ORDINAL[plan.m]} beat instead.`;
  } else if (clip.effect === 'twinkle') {
    if (stepPlan(clip, ctx).widened) return `Twinkle is too fast for a ${speed} light. It will change less often.`;
  } else if (clip.effect === 'chase') {
    if (stepPlan(clip, ctx).widened) return `Chase is too fast for a ${speed} light. It will step less often.`;
  } else if (clip.effect === 'rainbow') {
    const plan = rainbowPlan(clip, ctx);
    if (plan.slowed) return `Rainbow is too fast for a ${speed} light. It will go round every ${Math.round(plan.cycle * 10) / 10} seconds instead.`;
  }
  return null;
}
