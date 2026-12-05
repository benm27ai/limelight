// What every fixture shows at a moment, and which clip wins. Pure module.
// See SPEC.md sections 3.2 and 4.

import { targetFixtureIds, trackSpecificity } from './model.js';
import { sample } from './effects.js';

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

/** State of every fixture at show time t. opts = { revealColor? } */
export function stateAt(show, t, opts = {}) {
  const active = activeClipsAt(show, t);
  const out = new Map();
  for (const f of show.fixtures) {
    const a = active.get(f.id);
    if (!a) {
      out.set(f.id, { on: false, color: '#000000', brightness: 0 });
      continue;
    }
    out.set(f.id, sample(a.clip, t, {
      show,
      fixtureId: f.id,
      fixtureIndex: a.fixtureIndex,
      fixtureCount: a.fixtureCount,
      speed: f.speed,
      revealColor: opts.revealColor,
    }));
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
