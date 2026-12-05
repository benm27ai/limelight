// Rough cut: drafts a whole timeline from the show's sections, beat grid and lights.
// Pure module. See SPEC.md section 4.

import {
  newClip, newTrack, showDuration, segmentStarts, segmentDur, locate, fixtureById,
} from './model.js';
import { sectionsInShowTime, snapTime, beatDur, jumpTimes } from './time.js';
import { energyAt } from './analyze.js';
import { compile } from './compile.js';

export const TEMPLATES = [
  { id: 'reveal', name: 'The reveal', blurb: 'Starts in candlelight, teases both colors, goes dark, then shows the sealed color.' },
  { id: 'party', name: 'Party', blurb: 'Bold color and motion in every loud part, soft light in the quiet parts.' },
  { id: 'slowbuild', name: 'Slow build', blurb: 'One long climb from dim warm white to full color.' },
  { id: 'blank', name: 'Blank', blurb: 'An empty track for every light. Start from nothing.' },
];

const EPS = 1e-6;
const WARM = '#FFE3B3';
const BLACK = '#000000';

// ------------------------------------------------------------ small helpers

function hexToRgb(hex) {
  const h = String(hex).replace('#', '');
  return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
}

function mix(a, b, k) {
  if (a === b) return a;
  if (a === '$reveal' || b === '$reveal') return k < 0.5 ? a : b;
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  const out = A.map((v, i) => Math.round(v + (B[i] - v) * k));
  return '#' + out.map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
}

function dist(a, b) {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return Math.hypot(A[0] - B[0], A[1] - B[1], A[2] - B[2]);
}

/** Bold colors for the show: reveal a, reveal b, then the rest of the palette. */
function boldColors(show) {
  const list = [];
  for (const c of [show.reveal?.a?.color, show.reveal?.b?.color, ...(show.palette || [])]) {
    if (c && c !== '$reveal' && !list.includes(c)) list.push(c);
  }
  return list.length ? list : ['#FF6FB1', '#58B6FF'];
}

/** The palette color nearest to warm white (falls back to warm white itself). */
function warmColor(show) {
  const pal = (show.palette || []).filter((c) => c && c !== '$reveal');
  if (!pal.length) return WARM;
  return pal.reduce((best, c) => (dist(c, WARM) < dist(best, WARM) ? c : best));
}

/** A group that contains every fixture, or null. */
function roomGroup(show) {
  const ids = show.fixtures.map((f) => f.id);
  if (!ids.length) return null;
  return show.groups.find((g) => ids.every((id) => g.fixtureIds.includes(id))) || null;
}

function pickTree(show) {
  return show.fixtures.find((f) => /tree/i.test(f.name || '')) || show.fixtures[0];
}

function barDurAt(show, t) {
  const loc = locate(show, t);
  const seg = loc.segment;
  if (!seg) return 2;
  return beatDur(seg) * (seg.beatsPerBar || 4);
}

// ------------------------------------------------------------- the plan

/**
 * Sections of the show, snapped to bar lines, with energy and a plain role.
 * Edges of a song (start, jump, end) stay exact so nothing crosses a jump.
 */
function buildPlan(show) {
  const total = showDuration(show);
  if (!show.fixtures.length || !show.segments.length || !(total > 0)) return null;
  const edges = [0, ...jumpTimes(show), total];
  const snapEdge = (t) => {
    for (const e of edges) if (Math.abs(t - e) < 1e-4) return e;
    return snapTime(show, t, 'bar');
  };
  let secs = [];
  for (const s of sectionsInShowTime(show)) {
    const t0 = snapEdge(s.t0);
    const t1 = snapEdge(s.t1);
    if (t1 - t0 > 0.05) secs.push({ t0, t1, name: s.name, segIndex: s.segIndex });
  }
  if (!secs.length) return null;
  // a section that ends where the next one starts must share the number exactly
  for (let i = 1; i < secs.length; i++) {
    if (Math.abs(secs[i].t0 - secs[i - 1].t1) < 1e-4) secs[i].t0 = secs[i - 1].t1;
  }
  // a single block cannot hold both a build and a finale: split it
  if (secs.length < 2) {
    const s = secs[0];
    const cut = snapEdge(s.t0 + 0.75 * (s.t1 - s.t0));
    if (cut > s.t0 + 0.05 && cut < s.t1 - 0.05) {
      secs = [
        { ...s, t1: cut, name: 'Part one' },
        { ...s, t0: cut, name: 'Part two' },
      ];
    }
  }
  const starts = segmentStarts(show);
  const raw = secs.map((s) => {
    const seg = show.segments[s.segIndex];
    if (!seg || !seg.peaks || !seg.peaks.length) return null;
    const tt = seg.in + (s.t0 - starts[s.segIndex]);
    return energyAt(seg.peaks, seg.peaksPerSec || 10, tt, tt + (s.t1 - s.t0));
  });
  const max = Math.max(0, ...raw.filter((v) => v !== null));
  const byName = { Intro: 0.25, Verse: 0.45, Build: 0.65, Drop: 1, Breakdown: 0.3, Outro: 0.3 };
  secs.forEach((s, i) => {
    s.energy = raw[i] !== null && max > 0 ? raw[i] / max : byName[s.name] ?? 0.5;
    s.level = s.name === 'Drop' || s.energy >= 0.75 ? 'high' : s.energy < 0.45 ? 'low' : 'mid';
  });
  return { total, secs, edges, room: roomGroup(show), warm: warmColor(show), colors: boldColors(show) };
}

/** Where the dark stretch of the reveal template sits, and when the lights come back. */
function revealMoments(show, plan) {
  const finale = plan.secs[plan.secs.length - 1];
  const F = finale.t0;
  const probe = F > EPS ? F - 1e-4 : F;
  const bar = barDurAt(show, probe);
  let darkStart = F;
  if (F > EPS) {
    const segStart = locate(show, probe).showStart;
    darkStart = snapTime(show, Math.max(segStart, F - 4 * bar), 'bar');
    if (darkStart < segStart) darkStart = segStart;
    if (darkStart > F) darkStart = F;
  }
  // the finale's own song sets how long two bars are
  const barF = barDurAt(show, F);
  let othersStart = snapTime(show, F + 2 * barF, 'bar');
  if (!(othersStart < finale.t1 - 0.5 * barF) || othersStart <= F) othersStart = F;
  return { F, darkStart, othersStart, end: finale.t1, finale, bar: barF };
}

// ----------------------------------------------------------- track builder

function makeBuilder(show, templateId) {
  const jumps = jumpTimes(show);
  const total = showDuration(show);
  const tracks = [];
  let clipN = 0;
  const trackFor = (type, id) => {
    let tr = tracks.find((t) => t.target.type === type && t.target.id === id);
    if (!tr) {
      tr = newTrack({ type, id });
      tr.id = `tr_${templateId}_${tracks.length + 1}`;
      tracks.push(tr);
    }
    return tr;
  };
  /**
   * Add a clip over [a, b). Cut at jumps and clamped to the show; never overlaps
   * the previous clip on the track. Fades keep their slope across a cut.
   */
  const place = (type, id, a, b, spec) => {
    const tr = trackFor(type, id);
    const lo = Math.max(0, a);
    const hi = Math.min(total, b);
    if (hi - lo < 0.05) return;
    const cuts = [lo, ...jumps.filter((j) => j > lo + EPS && j < hi - EPS), hi];
    for (let i = 0; i + 1 < cuts.length; i++) {
      const c0 = cuts[i];
      const c1 = cuts[i + 1];
      if (c1 - c0 < 0.05) continue;
      const prev = tr.clips[tr.clips.length - 1];
      if (prev && c0 < prev.start + prev.dur - EPS) continue;
      const clip = { ...spec };
      if (spec.effect === 'fade' && cuts.length > 2) {
        const f0 = (c0 - lo) / (hi - lo);
        const f1 = (c1 - lo) / (hi - lo);
        clip.color = mix(spec.color, spec.color2, f0);
        clip.color2 = mix(spec.color, spec.color2, f1);
        clip.brightness = spec.brightness + (spec.brightness2 - spec.brightness) * f0;
        clip.brightness2 = spec.brightness + (spec.brightness2 - spec.brightness) * f1;
      }
      const c = newClip({ ...clip, start: c0, dur: c1 - c0 });
      clipN += 1;
      c.id = `cl_${templateId}_${clipN}`;
      tr.clips.push(c);
    }
  };
  return { tracks, trackFor, place, finish: () => tracks.filter((t) => t.clips.length) };
}

const hold = (color, brightness, name) => ({ effect: 'hold', color, color2: color, brightness, brightness2: brightness, every: 1, name });
const dark = (name = 'Dark') => ({ effect: 'blackout', color: BLACK, color2: BLACK, brightness: 0, brightness2: 0, every: 1, name });

/** A clip for one moving light: calm things for slow lights, motion for fast ones. */
function motion(fx, kind, c1, c2, level, name) {
  const slow = fx.speed === 'slow';
  const every = fx.speed === 'fast' ? 1 : 2;
  if (kind === 'chase' && !slow) {
    return { effect: 'chase', color: c1, color2: c2, brightness: Math.min(1, level), brightness2: 0.25, every, name };
  }
  if (kind === 'pulse' && !slow) {
    return { effect: 'pulse', color: c1, color2: c2, brightness: Math.min(1, level), brightness2: 0.15, every, name };
  }
  if (kind === 'ease' || slow || kind === 'chase' || kind === 'pulse') {
    return { effect: 'fade', color: c1, color2: c2, brightness: Math.max(0.2, level - 0.3), brightness2: Math.min(1, level), every: 1, name };
  }
  return hold(c1, level, name);
}

// ---------------------------------------------------------------- templates

const MAX_PER_SECOND = 10;

/** Which lights get beat-rate motion in a section: a few at a time, rotating by section. */
function movers(show, sectionIndex, max) {
  const cands = show.fixtures.filter((f) => f.speed !== 'slow');
  const out = new Set();
  for (let k = 0; k < Math.min(max, cands.length); k++) out.add(cands[(sectionIndex + k) % cands.length].id);
  return out;
}

function genReveal(show, plan) {
  const b = makeBuilder(show, 'reveal');
  const { secs, colors, warm, room } = plan;
  const A = show.reveal?.a?.color || colors[0];
  const B = show.reveal?.b?.color || colors[1] || colors[0];
  const m = revealMoments(show, plan);
  const tree = pickTree(show);
  const wholeRoom = (a, z, spec) => {
    if (room) b.place('group', room.id, a, z, spec);
    else for (const f of show.fixtures) b.place('fixture', f.id, a, z, spec);
  };
  const target = (j) => (j % 2 === 0 ? A : B);

  show.fixtures.forEach((f) => b.trackFor('fixture', f.id));
  secs.forEach((s, i) => {
    const a = s.t0;
    const z = Math.min(s.t1, m.darkStart);
    if (i === secs.length - 1 || z - a < 0.05) return;
    if (i === 0) {
      wholeRoom(a, z, hold(warm, 0.25, 'Candlelight'));
      return;
    }
    const mv = movers(show, i, s.level === 'high' ? 3 : 2);
    show.fixtures.forEach((f, j) => {
      const c1 = target(j);
      const c2 = target(j + 1);
      let spec;
      if (s.level === 'low') {
        spec = { effect: 'fade', color: warm, color2: c1, brightness: 0.25, brightness2: 0.3 + 0.3 * s.energy, every: 1, name: 'Tease' };
      } else if (s.level === 'mid') {
        spec = motion(f, mv.has(f.id) ? 'pulse' : 'ease', c1, c2, 0.6 + 0.2 * s.energy, 'Build');
      } else {
        spec = motion(f, mv.has(f.id) ? (f.speed === 'fast' ? 'chase' : 'pulse') : 'ease', c1, c2, 0.9 + 0.1 * s.energy, 'Push');
      }
      b.place('fixture', f.id, a, z, spec);
    });
  });

  // the dark stretch before the finale, and the lights that wait for the reveal
  const revealSpec = { effect: 'reveal', color: '$reveal', color2: '$reveal', brightness: 1, brightness2: 1, every: 1, name: 'Reveal' };
  if (room && m.othersStart > m.darkStart + 0.05) b.place('group', room.id, m.darkStart, m.othersStart, dark('Dark'));
  show.fixtures.forEach((f) => {
    const isTree = f.id === tree.id;
    const from = isTree ? m.F : m.othersStart;
    if (!room && from > m.darkStart + 0.05) b.place('fixture', f.id, m.darkStart, from, dark('Dark'));
    b.place('fixture', f.id, from, m.end, revealSpec);
  });
  return b.finish();
}

function genParty(show, plan) {
  const b = makeBuilder(show, 'party');
  const { secs, colors, warm, room } = plan;
  const L = colors.length;
  show.fixtures.forEach((f) => b.trackFor('fixture', f.id));
  secs.forEach((s, i) => {
    if (s.level === 'low') {
      if (room) b.place('group', room.id, s.t0, s.t1, hold(warm, 0.35, 'Warm glow'));
      else show.fixtures.forEach((f) => b.place('fixture', f.id, s.t0, s.t1, hold(warm, 0.35, 'Warm glow')));
      return;
    }
    const mv = movers(show, i, 3);
    show.fixtures.forEach((f, j) => {
      const c1 = colors[j % L];
      const c2 = colors[(j + 1) % L];
      let spec;
      if (s.level === 'mid') {
        spec = { effect: 'fade', color: c1, color2: c2, brightness: 0.5, brightness2: 0.7, every: 1, name: 'Color moves' };
      } else {
        spec = motion(f, mv.has(f.id) ? (i % 2 === 0 ? 'pulse' : 'chase') : 'ease', c1, c2, 1, 'Party');
      }
      b.place('fixture', f.id, s.t0, s.t1, spec);
    });
  });
  return b.finish();
}

function genSlowBuild(show, plan) {
  const b = makeBuilder(show, 'slowbuild');
  const { colors, warm } = plan;
  show.fixtures.forEach((f, j) => {
    b.place('fixture', f.id, 0, plan.total, {
      effect: 'fade', color: warm, color2: colors[j % colors.length], brightness: 0.15, brightness2: 1, every: 1, name: 'Climb',
    });
  });
  return b.finish();
}

function genBlank(show) {
  return show.fixtures.map((f, i) => {
    const tr = newTrack({ type: 'fixture', id: f.id });
    tr.id = `tr_blank_${i + 1}`;
    return tr;
  });
}

/**
 * Draft the whole timeline for a template.
 * @returns {object[]} Track[]; never mutates `show`
 */
export function generate(show, templateId) {
  if (!show || !show.fixtures || !show.fixtures.length) return [];
  if (!show.segments || !show.segments.length) return [];
  const plan = buildPlan(show);
  if (!plan) return [];
  switch (templateId) {
    case 'reveal': return fitBudget(show, genReveal(show, plan));
    case 'party': return fitBudget(show, genParty(show, plan));
    case 'slowbuild': return fitBudget(show, genSlowBuild(show, plan));
    case 'blank': return genBlank(show);
    default: return [];
  }
}

const MOTION = new Set(['pulse', 'twinkle', 'chase']);

/**
 * Thin out the busiest seconds until the compiled show sends at most
 * MAX_PER_SECOND commands in any second: slow the motion down first, then
 * turn what is left into fades.
 */
function fitBudget(show, tracks) {
  for (let iter = 0; iter < 300; iter++) {
    const health = compile({ ...show, tracks }).health;
    const per = health.perSecond;
    let sec = -1;
    for (let i = 0; i < per.length; i++) if (per[i] > MAX_PER_SECOND && (sec < 0 || per[i] > per[sec])) sec = i;
    if (sec < 0) return tracks;
    const hits = [];
    tracks.forEach((tr, ti) => tr.clips.forEach((c) => {
      if (c.start < sec + 1 && c.start + c.dur > sec && MOTION.has(c.effect)) hits.push({ ti, c });
    }));
    const slowable = hits.filter((h) => h.c.every < 4).sort((a, b) => a.c.every - b.c.every || a.ti - b.ti);
    if (slowable.length) {
      slowable[0].c.every *= 2;
      continue;
    }
    const fades = [];
    tracks.forEach((tr, ti) => tr.clips.forEach((c) => {
      if (c.effect === 'fade' && c.start > sec - 1 && c.start < sec + 1) fades.push({ ti, c });
    }));
    if (fades.length) {
      // fades that all begin in this second become holds
      const c = fades[fades.length - 1].c;
      c.effect = 'hold';
      c.brightness = (c.brightness + c.brightness2) / 2;
      c.brightness2 = c.brightness;
      c.color2 = c.color;
      continue;
    }
    if (!hits.length) return tracks;
    // everything left is already slow: the last light loses its motion (the first keeps it)
    const h = hits[hits.length - 1];
    h.c.effect = 'fade';
    h.c.every = 1;
    h.c.brightness2 = h.c.brightness;
    h.c.brightness = Math.max(0.2, h.c.brightness - 0.3);
    h.c.color2 = h.c.color;
  }
  return tracks;
}

// ------------------------------------------------------------- description

const lower = (s) => String(s || '').toLowerCase();

/**
 * One row per section for the rough cut screen.
 * @returns {{t0:number,t1:number,name:string,energy:number,colors:string[],text:string}[]}
 */
export function describe(show, templateId) {
  if (!show || !show.fixtures || !show.fixtures.length || !show.segments || !show.segments.length) return [];
  const plan = buildPlan(show);
  if (!plan) return [];
  const { secs, colors, warm } = plan;
  const A = show.reveal?.a?.color || colors[0];
  const B = show.reveal?.b?.color || colors[1] || colors[0];
  const an = lower(show.reveal?.a?.name) || 'the first color';
  const bn = lower(show.reveal?.b?.name) || 'the second color';
  const rows = [];
  const m = templateId === 'reveal' ? revealMoments(show, plan) : null;
  const last = secs.length - 1;
  secs.forEach((s, i) => {
    let text = '';
    let cols = [];
    if (templateId === 'reveal') {
      if (i === last) {
        const later = Math.round((m.othersStart - m.F) * 10) / 10;
        text = later > 0
          ? `The reveal. The tree shows the sealed color first, and the other lights join about ${later} seconds later.`
          : 'The reveal. Every light shows the sealed color.';
        cols = ['$reveal'];
      } else if (s.t0 >= m.darkStart - EPS) {
        text = 'Everything goes dark. The pause makes the reveal land.';
        cols = [BLACK];
      } else if (i === 0) {
        text = 'Candlelight. The room starts nearly dark, so the show has somewhere to go.';
        cols = [warm];
      } else if (s.level === 'low') {
        text = `A first hint. Some lights drift toward ${an} and others toward ${bn}, slowly.`;
        cols = [warm, A, B];
      } else if (s.level === 'mid') {
        text = `The build. Lights pulse in ${an} and ${bn}, and the energy climbs.`;
        cols = [A, B];
      } else {
        text = `Full energy. Lights chase and flash in ${an} and ${bn}.`;
        cols = [A, B];
      }
    } else if (templateId === 'party') {
      if (s.level === 'low') {
        text = 'Soft glow. The room rests in warm light until the music picks up.';
        cols = [warm];
      } else if (s.level === 'mid') {
        text = 'Color moves. Each light drifts slowly between two bold colors.';
        cols = colors.slice(0, 3);
      } else {
        text = 'Party time. Bold colors flash and chase on the beat.';
        cols = colors.slice();
      }
    } else if (templateId === 'slowbuild') {
      if (i === 0) {
        text = 'Dim and warm. The room starts quiet and glows softly.';
        cols = [warm];
      } else if (i === last) {
        text = 'Full color. The lights reach their brightest right at the end.';
        cols = colors.slice(0, 3);
      } else {
        text = 'Color creeps in. The lights get a little brighter and a little bolder.';
        cols = [warm, ...colors.slice(0, 2)];
      }
    } else if (templateId === 'blank') {
      text = 'Empty. Nothing is placed here yet, so you can start from scratch.';
      cols = [];
    }
    rows.push({ t0: s.t0, t1: s.t1, name: s.name, energy: s.energy, colors: cols, text });
  });
  return rows;
}
