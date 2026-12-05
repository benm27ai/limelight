// Shared builders for the show-logic tests (not a test file itself).
import {
  newShow, newSegment, newFixture, newGroup, newTrack, newClip,
} from '../core/model.js';

/** Show with one 60 s song at 120 bpm (beat = 0.5 s) and no lights. */
export function baseShow(opts = {}) {
  const show = newShow('Test');
  show.speaker = 'media_player.test';
  show.segments = [newSegment({
    id: 'sg1', uri: 'spotify:track:1', trackDuration: 60, in: 0, out: opts.out ?? 60, bpm: opts.bpm ?? 120, beatOffset: 0,
  })];
  return show;
}

let n = 0;
export function addFixture(show, partial = {}) {
  n++;
  const f = newFixture({ id: `fx${n}`, name: `Light ${n}`, entity: `light.l${n}`, ...partial });
  show.fixtures.push(f);
  return f;
}

export function addTrack(show, target, clips = []) {
  const tr = newTrack(target);
  tr.clips = clips.map((c) => newClip(c));
  show.tracks.push(tr);
  return tr;
}

export function addGroup(show, fixtures, name = 'Group') {
  const g = newGroup({ name, fixtureIds: fixtures.map((f) => f.id) });
  show.groups.push(g);
  return g;
}

export function ctxFor(show, fixture, extra = {}) {
  return {
    show, fixtureId: fixture.id, fixtureIndex: 0, fixtureCount: 1, speed: fixture.speed, ...extra,
  };
}

/** Deterministic PRNG for fuzz tests. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
