// What every fixture shows at a moment, and which clip wins. Pure module.
// See SPEC.md sections 3.2 and 4.

import { targetFixtureIds, trackSpecificity } from './model.js';
import { sample, fadeOutSeconds } from './effects.js';

/** Every (track, clip, fixture) pairing as candidates grouped by fixture id. */
function candidatesByFixture(show) {
  const map = new Map();
  show.tracks.forEach((track, trackIdx) => {
    const ids = targetFixtureIds(show, track.target);
    if (!ids.length) return;
    const spec = trackSpecificity(show, track);
    ids.forEach((id, fixtureIndex) => {
      let list = map.get(id);
      if (!list) map.set(id, (list = []));
      for (const clip of track.clips) {
        if (!(clip.dur > 0)) continue;
        list.push({ clip, track, trackIdx, spec, fixtureIndex, fixtureCount: ids.length });
      }
    });
  });
  return map;
}

/** True if a beats b under the "which clip wins" rule. */
function better(a, b) {
  if (!b) return true;
  if (a.spec !== b.spec) return a.spec < b.spec;
  if (a.trackIdx !== b.trackIdx) return a.trackIdx > b.trackIdx;
  return a.clip.start > b.clip.start;
}

function pick(list, t) {
  let best = null;
  for (const c of list) {
    if (t >= c.clip.start && t < c.clip.start + c.clip.dur && better(c, best)) best = c;
  }
  return best;
}

/** @returns {Map<string,{clip,track,fixtureIndex,fixtureCount}>} */
export function activeClipsAt(show, t) {
  const out = new Map();
  for (const [id, list] of candidatesByFixture(show)) {
    const w = pick(list, t);
    if (w) out.set(id, { clip: w.clip, track: w.track, fixtureIndex: w.fixtureIndex, fixtureCount: w.fixtureCount });
  }
  return out;
}

const OFF = { on: false, color: '#000000', brightness: 0 };
const EDGE = 1e-6;

function dimBy(st, k) {
  const b = st.brightness * Math.min(1, Math.max(0, k));
  return { on: st.on && b > 0.001, color: st.color, brightness: st.on ? b : 0 };
}

/** State of every fixture at show time t, fade-outs included. opts = { revealColor? } */
export function stateAt(show, t, opts = {}) {
  const byFixture = candidatesByFixture(show);
  const out = new Map();
  for (const f of show.fixtures) {
    const list = byFixture.get(f.id) || [];
    const ctxFor = (w) => ({
      show, fixtureId: f.id, fixtureIndex: w.fixtureIndex, fixtureCount: w.fixtureCount, speed: f.speed, revealColor: opts.revealColor,
    });
    const stateOf = (w, at) => sample(w.clip, at, ctxFor(w));
    const a = pick(list, t);
    if (a && a.clip.effect === 'blackout') {
      // fading to dark: from whatever the light showed just before
      const secs = fadeOutSeconds(a.clip, show, a.clip.start);
      const prev = secs > 0 && t - a.clip.start < secs ? pick(list, a.clip.start - EDGE) : null;
      out.set(f.id, prev ? dimBy(stateOf(prev, a.clip.start - EDGE), 1 - (t - a.clip.start) / secs) : { ...OFF });
      continue;
    }
    if (a) {
      out.set(f.id, stateOf(a, t));
      continue;
    }
    // nothing playing: maybe the clip that just ended is still fading out
    let tail = null;
    for (const c of list) {
      const end = c.clip.start + c.clip.dur;
      if (end > t || c.clip.effect === 'blackout' || (tail && end <= tail.end)) continue;
      tail = { c, end };
    }
    if (tail && pick(list, tail.end - EDGE) === tail.c) {
      const secs = fadeOutSeconds(tail.c.clip, show, tail.end - EDGE);
      if (secs > 0 && t - tail.end < secs) {
        out.set(f.id, dimBy(stateOf(tail.c, tail.end - EDGE), 1 - (t - tail.end) / secs));
        continue;
      }
    }
    out.set(f.id, { ...OFF });
  }
  return out;
}

/** Non-overlapping, time-ordered intervals for one fixture after the winner rule. */
export function resolveTimeline(show, fixtureId) {
  const list = candidatesByFixture(show).get(fixtureId) || [];
  if (!list.length) return [];
  const bounds = new Set();
  for (const c of list) {
    bounds.add(c.clip.start);
    bounds.add(c.clip.start + c.clip.dur);
  }
  const ts = [...bounds].sort((x, y) => x - y);
  const out = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    const t0 = ts[i];
    const t1 = ts[i + 1];
    if (!(t1 - t0 > 1e-9)) continue;
    const w = pick(list, (t0 + t1) / 2);
    if (!w) continue;
    const prev = out[out.length - 1];
    if (prev && prev.clip === w.clip && Math.abs(prev.t1 - t0) < 1e-9) {
      prev.t1 = t1;
    } else {
      out.push({ t0, t1, clip: w.clip, track: w.track, fixtureIndex: w.fixtureIndex, fixtureCount: w.fixtureCount });
    }
  }
  return out;
}
