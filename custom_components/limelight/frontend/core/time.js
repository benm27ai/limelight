// Beat, bar and section math. Pure module. See SPEC.md section 4.
// "Show time" is seconds from the start of the show. "Track time" is seconds
// inside one song. A segment plays track time [in, out) of its song.

import { locate, segmentDur, segmentStarts, showDuration } from './model.js';

/** Seconds per beat for a segment. */
export function beatDur(seg) {
  const bpm = seg.bpm > 0 ? seg.bpm : 120;
  return 60 / bpm;
}

/**
 * Beat instants in show time inside [t0, t1), across segments.
 * `every` is in beats: 1 = each beat, 2 = every other beat, 0.5 = twice a beat.
 * The grid is anchored to each song's beatOffset (a downbeat), so every=2 lands
 * on beats 1 and 3 of a 4-beat bar.
 * @returns {number[]} ascending show times
 */
export function beatTimesInRange(show, t0, t1, every = 1) {
  const out = [];
  if (!(t1 > t0)) return out;
  const step = Math.max(0.125, every);
  const starts = segmentStarts(show);
  show.segments.forEach((seg, i) => {
    const d = segmentDur(seg);
    const s0 = starts[i];
    const a = Math.max(t0, s0);
    const b = Math.min(t1, s0 + d);
    if (!(b > a)) return;
    const interval = beatDur(seg) * step;
    // show time of the anchor downbeat (may be before the segment starts)
    const anchor = s0 + (seg.beatOffset - seg.in);
    let k = Math.ceil((a - anchor) / interval - 1e-9);
    for (let t = anchor + k * interval; t < b - 1e-9; k++, t = anchor + k * interval) {
      out.push(t);
    }
  });
  return out;
}

/**
 * Snap a show time to the nearest beat or bar of the song playing at t.
 * mode: 'off' | 'beat' | 'bar'. The result is clamped to the show.
 */
export function snapTime(show, t, mode = 'beat') {
  const total = showDuration(show);
  const clamped = Math.min(Math.max(t, 0), total);
  if (mode === 'off') return clamped;
  const loc = locate(show, clamped);
  if (!loc.segment) return clamped;
  const seg = loc.segment;
  const interval = beatDur(seg) * (mode === 'bar' ? (seg.beatsPerBar || 4) : 1);
  const anchor = loc.showStart + (seg.beatOffset - seg.in);
  const snapped = anchor + Math.round((clamped - anchor) / interval) * interval;
  // stay inside the segment so a snap never crosses a jump
  const lo = loc.showStart;
  const hi = loc.showStart + segmentDur(seg);
  return Math.min(Math.max(snapped, lo), Math.min(hi, total));
}

/**
 * Bar and beat (both 1-based) of the song playing at show time t.
 * Bars count from the song's beatOffset; times before it report bar 1, beat 1.
 */
export function barBeatAt(show, t) {
  const loc = locate(show, t);
  if (!loc.segment) return { bar: 1, beat: 1 };
  const seg = loc.segment;
  const perBar = seg.beatsPerBar || 4;
  const beats = Math.floor((loc.trackTime - seg.beatOffset) / beatDur(seg) + 1e-6);
  if (beats < 0) return { bar: 1, beat: 1 };
  return { bar: Math.floor(beats / perBar) + 1, beat: (beats % perBar) + 1 };
}

/** "m:ss.d" for editing, e.g. 76.04 -> "1:16.0". */
export function fmtTime(t, decimals = 1) {
  const safe = Math.max(0, Number.isFinite(t) ? t : 0);
  const scale = 10 ** decimals;
  const total = Math.round(safe * scale) / scale;
  const m = Math.floor(total / 60);
  const s = total - m * 60;
  const whole = Math.floor(s);
  const frac = decimals > 0 ? '.' + String(Math.round((s - whole) * scale)).padStart(decimals, '0') : '';
  return `${m}:${String(whole).padStart(2, '0')}${frac}`;
}

/** "m:ss" for display, e.g. 192 -> "3:12". */
export function fmtClock(t) {
  return fmtTime(Math.floor(Math.max(0, t || 0)), 0);
}

/** Parse "m:ss", "m:ss.d" or plain seconds. Returns NaN if it cannot be read. */
export function parseTime(text) {
  const s = String(text).trim();
  if (!s) return NaN;
  if (s.includes(':')) {
    const [m, rest] = s.split(':');
    const v = Number(m) * 60 + Number(rest);
    return Number.isFinite(v) ? v : NaN;
  }
  const v = Number(s);
  return Number.isFinite(v) ? v : NaN;
}

/**
 * Song sections laid out in show time, clipped to each segment's played part.
 * @returns {{t0:number, t1:number, name:string, segIndex:number}[]}
 */
export function sectionsInShowTime(show) {
  const out = [];
  const starts = segmentStarts(show);
  show.segments.forEach((seg, i) => {
    const sorted = (seg.sections || []).slice().sort((a, b) => a.t - b.t);
    if (!sorted.length) {
      if (segmentDur(seg) > 0) out.push({ t0: starts[i], t1: starts[i] + segmentDur(seg), name: seg.title || `Song ${i + 1}`, segIndex: i });
      return;
    }
    sorted.forEach((sec, j) => {
      const a = Math.max(sec.t, seg.in);
      const b = Math.min(j + 1 < sorted.length ? sorted[j + 1].t : seg.trackDuration, seg.out);
      if (b - a > 0.01) out.push({ t0: starts[i] + (a - seg.in), t1: starts[i] + (b - seg.in), name: sec.name, segIndex: i });
    });
    // the part before the first section marker still needs a block
    const first = sorted[0];
    if (first.t > seg.in + 0.01) {
      const b = Math.min(first.t, seg.out);
      out.push({ t0: starts[i], t1: starts[i] + (b - seg.in), name: 'Intro', segIndex: i });
    }
  });
  return out.sort((x, y) => x.t0 - y.t0);
}

/** Name of the section playing at show time t, or ''. */
export function sectionAt(show, t) {
  for (const s of sectionsInShowTime(show)) if (t >= s.t0 && t < s.t1) return s.name;
  return '';
}

/**
 * Grid lines for drawing a timeline between show times t0 and t1.
 * @returns {{t:number, kind:'bar'|'beat', bar:number}[]}
 */
export function gridLines(show, t0, t1) {
  const out = [];
  const starts = segmentStarts(show);
  show.segments.forEach((seg, i) => {
    const d = segmentDur(seg);
    const s0 = starts[i];
    const a = Math.max(t0, s0);
    const b = Math.min(t1, s0 + d);
    if (!(b > a)) return;
    const interval = beatDur(seg);
    const perBar = seg.beatsPerBar || 4;
    const anchor = s0 + (seg.beatOffset - seg.in);
    let k = Math.ceil((a - anchor) / interval - 1e-9);
    for (let t = anchor + k * interval; t < b - 1e-9; k++, t = anchor + k * interval) {
      const onBar = ((k % perBar) + perBar) % perBar === 0;
      out.push({ t, kind: onBar ? 'bar' : 'beat', bar: Math.floor(k / perBar) + 1 });
    }
  });
  return out;
}

/** Show times where one song ends and the next begins. */
export function jumpTimes(show) {
  return segmentStarts(show).slice(1);
}
