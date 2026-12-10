import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commands, sample, degraded } from '../core/effects.js';
import { hueHex, hexHue, hexToRgb } from '../core/color.js';
import { newClip, newSegment, SPEEDS } from '../core/model.js';
import { compile } from '../core/compile.js';
import { baseShow, addFixture, addTrack, addGroup } from './fixtures.js';

// 120 bpm: a beat is 0.5 s, so the default 16 beats is 8 s round the wheel
const rainbow = (over = {}) => newClip({ start: 2, dur: 20, effect: 'rainbow', color: '#FF0000', every: 16, brightness: 1, ...over });
const ctxOf = (show, over = {}) => ({ show, fixtureId: 'f', fixtureIndex: 0, fixtureCount: 1, speed: 'fast', ...over });

test('hue helpers', () => {
  assert.equal(hueHex(0), '#FF0000');
  assert.equal(hueHex(120), '#00FF00');
  assert.equal(hueHex(240), '#0000FF');
  assert.equal(hueHex(360 + 60), '#FFFF00');
  assert.equal(Math.round(hexHue('#00FFFF')), 180);
  assert.equal(hexHue('#808080'), 0);
});

test('sample goes once round the wheel per cycle, from the start color', () => {
  const show = baseShow();
  const ctx = ctxOf(show);
  const clip = rainbow({ color: '#00FF00' });
  assert.equal(sample(clip, 2, ctx).color, '#00FF00');
  assert.equal(Math.round(hexHue(sample(clip, 4, ctx).color)), 210); // a quarter round
  assert.equal(sample(clip, 10, ctx).color, '#00FF00'); // one full trip
  assert.equal(sample(clip, 5, ctx).brightness, 1);
});

test('commands glide step to step and arrive where sample says', () => {
  const show = baseShow();
  const ctx = ctxOf(show);
  const clip = rainbow();
  const cmds = commands(clip, 0, 60, ctx);
  assert.equal(cmds[0].t, 2);
  assert.equal(cmds[0].color, '#FF0000');
  assert.equal(cmds[0].transition, 0);
  for (const c of cmds.slice(1)) {
    // each command heads for the color due when its transition ends
    const arrive = c.t + c.transition;
    if (arrive > clip.start + clip.dur - 1e-9) continue;
    assert.deepEqual(hexToRgb(c.color), hexToRgb(sample(clip, arrive, ctx).color), `command at ${c.t}`);
  }
  // 12 steps per 8 s trip after the start
  assert.ok(cmds.length >= 20 / (8 / 12) && cmds.length <= 20 / (8 / 12) + 3);
});

test('never two commands closer than the light allows', () => {
  const show = baseShow();
  for (const speed of Object.keys(SPEEDS)) {
    for (const every of [1, 4, 16, 64]) {
      const cmds = commands(rainbow({ every }), 0, 60, ctxOf(show, { speed }));
      for (let i = 1; i < cmds.length; i++) {
        assert.ok(cmds[i].t - cmds[i - 1].t >= SPEEDS[speed].minInterval - 1e-6, `${speed}, every ${every}: ${cmds[i].t - cmds[i - 1].t}`);
      }
    }
  }
});

test('too fast for a light: it goes round more slowly, and says so', () => {
  const show = baseShow();
  assert.equal(degraded(rainbow(), ctxOf(show)), null);
  assert.match(degraded(rainbow({ every: 1 }), ctxOf(show, { speed: 'slow' })), /too fast for a slow light.*4\.5 seconds/);
  assert.match(degraded(rainbow({ every: 1 }), ctxOf(show)), /too fast for a fast light/);
});

test('split at a song change, the steps line up with the unsplit clip', () => {
  const show = baseShow();
  const ctx = ctxOf(show);
  const clip = rainbow();
  const whole = commands(clip, 0, 60, ctx).filter((c) => c.transition > 0 && c.t > 2.2).map((c) => c.t.toFixed(3));
  const parts = [...commands(clip, 0, 9, ctx), ...commands(clip, 9, 60, ctx)].filter((c) => c.transition > 0 && c.t > 2.2).map((c) => c.t.toFixed(3));
  const onGrid = (t) => Math.abs(((Number(t) - 2) / (8 / 12)) - Math.round((Number(t) - 2) / (8 / 12))) < 1e-3;
  assert.deepEqual(parts.filter(onGrid), whole.filter(onGrid));
});

test('spread puts each light of a group further round the wheel', () => {
  const show = baseShow();
  const clip = rainbow({ spread: true });
  const hues = [0, 1, 2].map((i) => Math.round(hexHue(sample(clip, 2, ctxOf(show, { fixtureIndex: i, fixtureCount: 3 })).color)));
  assert.deepEqual(hues, [0, 120, 240]);
  const same = [0, 1, 2].map((i) => sample(rainbow(), 2, ctxOf(show, { fixtureIndex: i, fixtureCount: 3 })).color);
  assert.deepEqual(new Set(same).size, 1);
});

test('compiles to color commands, and warns for a light that cannot show color', () => {
  const show = baseShow();
  const tree = addFixture(show, { kind: 'rgb', entity: 'light.tree' });
  const lamp = addFixture(show, { kind: 'white', entity: 'light.lamp' });
  addTrack(show, { type: 'group', id: addGroup(show, [tree, lamp]).id }, [{ start: 0, dur: 8, effect: 'rainbow', every: 16 }]);
  const c = compile(show);
  const treeCues = c.segments[0].cues.filter((q) => q.entity_ids.includes('light.tree'));
  assert.ok(treeCues.length > 5);
  assert.ok(treeCues.every((q) => q.service !== 'light.turn_on' || Array.isArray(q.data.rgb_color)));
  assert.ok(c.health.warnings.some((w) => /cannot show colors/.test(w.message)));
  assert.ok(!c.health.warnings.some((w) => /tree/i.test(w.message) && /cannot/.test(w.message)));
});

test('a reveal start color is treated as red, not the sealed color', () => {
  const show = baseShow();
  assert.equal(sample(rainbow({ color: '$reveal' }), 2, ctxOf(show, { revealColor: '#0000FF' })).color, '#FF0000');
});

test('a clip that starts in a faster song uses that tempo', () => {
  const show = baseShow({ out: 10 });
  show.segments.push(newSegment({ id: 'sg2', uri: 'x', trackDuration: 60, in: 0, out: 30, bpm: 60 }));
  const clip = newClip({ start: 12, dur: 10, effect: 'rainbow', color: '#FF0000', every: 4, brightness: 1 });
  // 60 bpm: 4 beats = 4 s round the wheel
  assert.equal(sample(clip, 16, ctxOf(show)).color, '#FF0000');
  assert.equal(Math.round(hexHue(sample(clip, 14, ctxOf(show)).color)), 180);
});
