// The example show used by the demo adapter. Pure data: no DOM.

import { newShow, newSegment, newFixture, newGroup, SPEEDS } from '../core/model.js';

/** Small seeded random generator (mulberry32). */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DURATION = 192;
const BPM = 118;
const BEAT_OFFSET = 0.32;
const PEAKS_PER_SEC = 10;

const SECTIONS = [
  { t: 0, name: 'Intro' },
  { t: 16, name: 'Tease' },
  { t: 48, name: 'Build' },
  { t: 64, name: 'Drop' },
  { t: 96, name: 'Breathe' },
  { t: 120, name: 'Final build' },
  { t: 148, name: 'Dark' },
  { t: 156, name: 'Reveal' },
];

/** Loudness shape of the made-up song: [time, level] corner points, linear in between. */
const SHAPE = [
  [0, 0.22], [16, 0.3], [16.01, 0.42], [48, 0.5], [64, 0.88], [64.01, 0.92], [96, 0.9],
  [96.01, 0.34], [120, 0.3], [120.01, 0.5], [148, 0.96], [148.01, 0.07], [156, 0.07],
  [156.01, 0.98], [176, 0.8], [192, 0.4],
];

function levelAt(t) {
  for (let i = 1; i < SHAPE.length; i++) {
    if (t <= SHAPE[i][0]) {
      const [t0, v0] = SHAPE[i - 1];
      const [t1, v1] = SHAPE[i];
      return v0 + (v1 - v0) * ((t - t0) / Math.max(1e-6, t1 - t0));
    }
  }
  return SHAPE[SHAPE.length - 1][1];
}

function syntheticPeaks() {
  const rand = rng(118);
  const n = Math.round(DURATION * PEAKS_PER_SEC);
  const beat = 60 / BPM;
  const peaks = [];
  for (let i = 0; i < n; i++) {
    const t = i / PEAKS_PER_SEC;
    const phase = (((t - BEAT_OFFSET) / beat) % 1 + 1) % 1;
    const kick = Math.exp(-phase * 4.5);
    const level = levelAt(t);
    const v = level * (0.7 + 0.3 * kick) + (rand() - 0.5) * 0.12 * level;
    peaks.push(Math.round(Math.min(1, Math.max(0.02, v)) * 1000) / 1000);
  }
  return peaks;
}

let clipN = 0;
function clip(start, dur, effect, p = {}) {
  clipN += 1;
  return {
    id: `cl_demo${clipN}`, start, dur, effect,
    color: '#FFE3B3', color2: '#FFE3B3', brightness: 0.8, brightness2: 0.15, every: 1,
    ...p,
  };
}

const WARM = '#FFE3B3';
const PINK = '#FF6FB1';
const BLUE = '#58B6FF';
const AMBER = '#FFC64A';

/** A complete example show: "Baby reveal". */
export function demoShow() {
  clipN = 0;
  const show = newShow('Baby reveal');
  show.id = 'sh_demo_baby';
  show.rev = 0;
  show.updatedAt = new Date().toISOString();
  show.speaker = 'media_player.living_room';
  show.volume = 0.4;

  show.segments = [newSegment({
    id: 'sg_demo1', title: 'Demo song', artist: 'Demo artist', uri: 'spotify:track:demo',
    trackDuration: DURATION, in: 0, out: DURATION, bpm: BPM, beatOffset: BEAT_OFFSET, beatsPerBar: 4,
    sections: SECTIONS.map((s) => ({ ...s })), peaks: syntheticPeaks(), peaksPerSec: PEAKS_PER_SEC,
  })];

  const fx = (id, name, speed, extra) => newFixture({ id, name, speed, leadMs: SPEEDS[speed].defaultLeadMs, ...extra });
  show.fixtures = [
    fx('fx_tree', 'Tree', 'fast', { kind: 'rgb', entity: 'light.christmas_tree', pin: { x: 0.86, y: 0.55 } }),
    fx('fx_tv', 'TV strip', 'fast', { kind: 'rgb', entity: 'light.hue_lightstrip_outdoor_1', pin: { x: 0.5, y: 0.3 } }),
    fx('fx_floor', 'Floor lamp', 'fast', { kind: 'rgb', entity: 'light.floor_lamp', pin: { x: 0.1, y: 0.58 } }),
    fx('fx_side', 'Side lamp', 'fast', { kind: 'rgb', entity: 'light.side_lamp', pin: { x: 0.24, y: 0.82 } }),
    fx('fx_reading', 'Reading lamp', 'steady', { kind: 'rgb', entity: 'light.reading_lamp', pin: { x: 0.7, y: 0.8 } }),
    fx('fx_fan', 'Fan light', 'slow', { kind: 'white', entity: 'light.ceiling_fan', pin: { x: 0.5, y: 0.08 } }),
  ];
  show.groups = [
    newGroup({ id: 'gr_all', name: 'Whole room', fixtureIds: show.fixtures.map((f) => f.id) }),
    newGroup({ id: 'gr_left', name: 'Left lamps', fixtureIds: ['fx_floor', 'fx_side'] }),
  ];

  // Times: Intro 0, Tease 16, Build 48, Drop 64, Breathe 96, Final build 120, Dark 148, Reveal 156.
  // The other lights reveal 4 s (about 2 bars) after the tree.
  const REV = 156;
  const REV2 = 160;
  const END = DURATION;

  const whole = [
    clip(0, 16, 'hold', { name: 'Dawn', color: '#FFB070', brightness: 0.18 }),
    clip(16, 32, 'hold', { name: 'Low glow', color: WARM, brightness: 0.14 }),
    clip(48, 16, 'fade', { name: 'Swell', color: WARM, color2: AMBER, brightness: 0.14, brightness2: 0.55 }),
    clip(64, 32, 'hold', { color: WARM, brightness: 0.3 }),
    clip(96, 24, 'fade', { name: 'Breathe', color: AMBER, color2: WARM, brightness: 0.45, brightness2: 0.12 }),
    clip(120, 28, 'hold', { color: WARM, brightness: 0.25 }),
    clip(148, REV2 - 148, 'blackout', { name: 'Dark', color: '#000000', color2: '#000000', brightness: 0, brightness2: 0 }),
    clip(REV2, END - REV2, 'reveal', { name: 'Reveal', brightness: 0.9 }),
  ];

  const left = [
    clip(16, 32, 'hold', { name: 'Pink side', color: PINK, brightness: 0.7 }),
    clip(48, 16, 'fade', { name: 'Swell', color: PINK, color2: PINK, brightness: 0.5, brightness2: 1 }),
    clip(64, 32, 'pulse', { name: 'Drop pulse', color: PINK, color2: PINK, brightness: 1, brightness2: 0.15, every: 2 }),
    clip(96, 24, 'fade', { name: 'Slide to blue', color: PINK, color2: BLUE, brightness: 0.6, brightness2: 0.2 }),
    clip(120, 14, 'chase', { name: 'Trade', color: PINK, color2: BLUE, brightness: 0.95, brightness2: 0.25, every: 2 }),
    clip(134, 10, 'chase', { name: 'Faster trade', color: PINK, color2: BLUE, brightness: 0.95, brightness2: 0.25, every: 1 }),
    clip(148, REV2 - 148, 'blackout', { color: '#000000', color2: '#000000', brightness: 0, brightness2: 0 }),
    clip(REV2, END - REV2, 'reveal', { brightness: 0.9 }),
  ];

  const tree = [
    clip(16, 32, 'hold', { name: 'Blue side', color: BLUE, brightness: 0.6 }),
    clip(48, 16, 'fade', { name: 'Swell', color: BLUE, color2: BLUE, brightness: 0.4, brightness2: 1 }),
    clip(64, 32, 'pulse', { name: 'Drop pulse', color: BLUE, color2: BLUE, brightness: 1, brightness2: 0.15, every: 2 }),
    clip(96, 24, 'fade', { name: 'Breathe', color: BLUE, color2: PINK, brightness: 0.6, brightness2: 0.1 }),
    clip(120, 14, 'hold', { name: 'Blue glow', color: BLUE, brightness: 0.8 }),
    clip(134, 10, 'fade', { name: 'Rising', color: BLUE, color2: PINK, brightness: 0.8, brightness2: 1 }),
    clip(148, REV - 148, 'blackout', { color: '#000000', color2: '#000000', brightness: 0, brightness2: 0 }),
    clip(REV, END - REV, 'reveal', { name: 'Reveal', brightness: 1 }),
  ];

  const tv = [
    clip(16, 32, 'fade', { name: 'Trade colors', color: PINK, color2: BLUE, brightness: 0.5, brightness2: 0.5 }),
    clip(48, 16, 'fade', { name: 'Swell', color: WARM, color2: WARM, brightness: 0.5, brightness2: 1 }),
    clip(64, 32, 'hold', { name: 'Bright', color: WARM, brightness: 0.8 }),
    clip(96, 24, 'fade', { name: 'Breathe', color: BLUE, color2: PINK, brightness: 0.45, brightness2: 0.15 }),
    clip(120, 24, 'chase', { name: 'Trade', color: PINK, color2: BLUE, brightness: 0.9, brightness2: 0.9, every: 2 }),
    clip(148, REV2 - 148, 'blackout', { color: '#000000', color2: '#000000', brightness: 0, brightness2: 0 }),
    clip(REV2, END - REV2, 'reveal', { brightness: 1 }),
  ];

  const reading = [
    clip(16, 32, 'hold', { name: 'Blue side', color: BLUE, brightness: 0.5 }),
    clip(48, 16, 'fade', { name: 'Swell', color: BLUE, color2: BLUE, brightness: 0.4, brightness2: 0.9 }),
    clip(64, 32, 'fade', { name: 'Drift', color: BLUE, color2: PINK, brightness: 0.9, brightness2: 0.5 }),
    clip(96, 24, 'fade', { name: 'Breathe', color: BLUE, color2: WARM, brightness: 0.5, brightness2: 0.12 }),
    clip(120, 24, 'fade', { name: 'Trade', color: BLUE, color2: PINK, brightness: 0.8, brightness2: 0.9 }),
    clip(148, REV2 - 148, 'blackout', { color: '#000000', color2: '#000000', brightness: 0, brightness2: 0 }),
    clip(REV2, END - REV2, 'reveal', { brightness: 0.9 }),
  ];

  const track = (id, type, targetId, clips) => ({ id, target: { type, id: targetId }, clips });
  show.tracks = [
    track('tr_all', 'group', 'gr_all', whole),
    track('tr_left', 'group', 'gr_left', left),
    track('tr_tree', 'fixture', 'fx_tree', tree),
    track('tr_tv', 'fixture', 'fx_tv', tv),
    track('tr_reading', 'fixture', 'fx_reading', reading),
  ];
  return show;
}
