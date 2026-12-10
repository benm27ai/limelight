import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../core/compile.js';
import { stateAt } from '../core/render.js';
import { commands } from '../core/effects.js';
import { migrate, newSegment } from '../core/model.js';
import { baseShow, addFixture, addTrack } from './fixtures.js';

// 120 bpm: a beat is 0.5 s, so 4 beats (1 bar) is 2 s
function setup(clips) {
  const show = baseShow({ out: 30 });
  const f = addFixture(show, { entity: 'light.tree', leadMs: 0 });
  addTrack(show, { type: 'fixture', id: f.id }, clips);
  return { show, f };
}
const offs = (show) => compile(show).segments[0].cues.filter((q) => q.service === 'light.turn_off');

test('a clip that ends with nothing after it fades out over its fadeOut', () => {
  const { show } = setup([{ start: 0, dur: 4, effect: 'hold', color: '#FF0000', brightness: 1, fadeOut: 4 }]);
  assert.deepEqual(offs(show).map((q) => [q.t, q.data.transition]), [[4, 2]]);
});

test('without a fadeOut it still goes off quickly', () => {
  const { show } = setup([{ start: 0, dur: 4, effect: 'hold', color: '#FF0000', brightness: 1 }]);
  assert.deepEqual(offs(show).map((q) => q.data.transition), [0.3]);
});

test('no fade when another clip follows straight away', () => {
  const { show } = setup([
    { start: 0, dur: 4, effect: 'hold', color: '#FF0000', brightness: 1, fadeOut: 4 },
    { start: 4, dur: 4, effect: 'hold', color: '#0000FF', brightness: 1 },
  ]);
  assert.deepEqual(offs(show).map((q) => q.t), [8]);
});

test('Blackout fades to dark over its fadeOut, never longer than the clip', () => {
  let { show } = setup([{ start: 2, dur: 6, effect: 'blackout', fadeOut: 4 }]);
  assert.deepEqual([offs(show)[0].t, offs(show)[0].data.transition], [2, 2]);
  ({ show } = setup([{ start: 2, dur: 1, effect: 'blackout', fadeOut: 8 }]));
  assert.deepEqual(offs(show)[0].data.transition, 1);
  ({ show } = setup([{ start: 2, dur: 6, effect: 'blackout' }]));
  assert.deepEqual(offs(show)[0].data.transition, 0);
});

test('a Blackout fade cut by a song change finishes in the next song', () => {
  const show = baseShow({ out: 3 });
  show.segments.push(newSegment({ id: 'sg2', uri: 'x', trackDuration: 60, in: 0, out: 20, bpm: 120 }));
  const f = addFixture(show, { entity: 'light.tree', leadMs: 0 });
  addTrack(show, { type: 'fixture', id: f.id }, [{ start: 2, dur: 6, effect: 'blackout', fadeOut: 4 }]);
  const clip = show.tracks[0].clips[0];
  const ctx = { show, fixtureId: f.id, fixtureIndex: 0, fixtureCount: 1, speed: 'fast' };
  assert.deepEqual(commands(clip, 0, 3, ctx).map((c) => [c.t, c.transition]), [[2, 2]]);
  assert.deepEqual(commands(clip, 3, 30, ctx).map((c) => [c.t, c.transition]), [[3, 1]]);
});

test('the preview dims through a fade-out, then goes dark', () => {
  const { show, f } = setup([{ start: 0, dur: 4, effect: 'hold', color: '#FF0000', brightness: 0.8, fadeOut: 4 }]);
  assert.equal(stateAt(show, 3).get(f.id).brightness, 0.8);
  const mid = stateAt(show, 5).get(f.id);
  assert.ok(mid.on && Math.abs(mid.brightness - 0.4) < 1e-6 && mid.color === '#FF0000');
  assert.equal(stateAt(show, 6.5).get(f.id).on, false);
});

test('the preview fades into a Blackout from what was showing', () => {
  const { show, f } = setup([
    { start: 0, dur: 4, effect: 'hold', color: '#00FF00', brightness: 1 },
    { start: 4, dur: 8, effect: 'blackout', fadeOut: 4 },
  ]);
  const mid = stateAt(show, 5).get(f.id);
  assert.ok(mid.on && Math.abs(mid.brightness - 0.5) < 1e-6 && mid.color === '#00FF00');
  assert.equal(stateAt(show, 7).get(f.id).on, false);
  // a Blackout with no fade is dark at once
  show.tracks[0].clips[1].fadeOut = 0;
  assert.equal(stateAt(show, 4.1).get(f.id).on, false);
});

test('older shows load with no fade-outs', () => {
  const show = migrate({ tracks: [{ id: 't', target: { type: 'fixture', id: 'x' }, clips: [{ id: 'c', start: 0, dur: 1, effect: 'hold' }] }] });
  assert.equal(show.tracks[0].clips[0].fadeOut, 0);
});
