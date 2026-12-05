import test from 'node:test';
import assert from 'node:assert/strict';
import { sample, commands, degraded } from '../core/effects.js';
import { SPEEDS, newClip } from '../core/model.js';
import { baseShow, addFixture, ctxFor } from './fixtures.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

function setup(speed = 'fast') {
  const show = baseShow();
  const f = addFixture(show, { speed });
  return { show, f, ctx: ctxFor(show, f) };
}

test('hold samples constant and sends one command', () => {
  const { ctx } = setup();
  const clip = newClip({ id: 'c', start: 2, dur: 4, effect: 'hold', color: '#FF6FB1', brightness: 0.6 });
  for (const t of [2, 4, 5.99]) {
    assert.deepEqual(sample(clip, t, ctx), { on: true, color: '#FF6FB1', brightness: 0.6 });
  }
  const cmds = commands(clip, 2, 6, ctx);
  assert.equal(cmds.length, 1);
  assert.deepEqual(cmds[0], { t: 2, on: true, color: '#FF6FB1', brightness: 0.6, transition: 0.2, reveal: false });
});

test('fade samples start, middle and end values', () => {
  const { ctx } = setup();
  const clip = newClip({
    id: 'c', start: 0, dur: 4, effect: 'fade', color: '#000000', color2: '#FFFFFF', brightness: 0, brightness2: 1,
  });
  assert.equal(sample(clip, 0, ctx).brightness, 0);
  assert.equal(sample(clip, 0, ctx).on, false);
  near(sample(clip, 2, ctx).brightness, 0.5);
  assert.equal(sample(clip, 2, ctx).color, '#808080');
  near(sample(clip, 3.999, ctx).brightness, 1, 0.01);
});

test('fade commands: start state then end state with remaining time', () => {
  const { ctx } = setup('fast');
  const clip = newClip({
    id: 'c', start: 0, dur: 4, effect: 'fade', color: '#FF0000', color2: '#0000FF', brightness: 0.2, brightness2: 0.8,
  });
  const cmds = commands(clip, 0, 4, ctx);
  assert.equal(cmds.length, 2);
  assert.equal(cmds[0].t, 0);
  assert.equal(cmds[0].transition, 0);
  assert.equal(cmds[0].color, '#FF0000');
  near(cmds[1].t, 0.1);
  assert.equal(cmds[1].color, '#0000FF');
  near(cmds[1].brightness, 0.8);
  near(cmds[1].transition, 3.9);
});

test('fade on a slow light or a very short fade is one command', () => {
  const slow = setup('slow');
  const clip = newClip({ id: 'c', start: 0, dur: 6, effect: 'fade', color: '#FF0000', color2: '#0000FF', brightness: 0.2, brightness2: 0.8 });
  const cmds = commands(clip, 0, 6, slow.ctx);
  assert.equal(cmds.length, 1);
  assert.equal(cmds[0].color, '#0000FF');
  assert.equal(cmds[0].transition, 6);
  const fast = setup('fast');
  const short = newClip({ id: 'c2', start: 0, dur: 0.15, effect: 'fade', color: '#FF0000', color2: '#0000FF' });
  assert.equal(commands(short, 0, 0.15, fast.ctx).length, 1);
});

test('pulse samples jump at the beat and decay over 80 percent of the interval', () => {
  const { ctx } = setup();
  const clip = newClip({ id: 'c', start: 0, dur: 8, effect: 'pulse', color: '#FF6FB1', brightness: 1, brightness2: 0.2, every: 1 });
  near(sample(clip, 0, ctx).brightness, 1);
  near(sample(clip, 0.2, ctx).brightness, 0.6);
  near(sample(clip, 0.4, ctx).brightness, 0.2);
  near(sample(clip, 0.49, ctx).brightness, 0.2);
  near(sample(clip, 0.5, ctx).brightness, 1);
});

test('pulse commands: attack then decay for every beat on a fast light', () => {
  const { ctx } = setup('fast');
  const clip = newClip({ id: 'c', start: 0, dur: 2, effect: 'pulse', color: '#FF6FB1', brightness: 1, brightness2: 0.2, every: 1 });
  const cmds = commands(clip, 0, 2, ctx);
  assert.equal(cmds.length, 8);
  assert.deepEqual(cmds[0], { t: 0, on: true, color: '#FF6FB1', brightness: 1, transition: 0, reveal: false });
  assert.equal(cmds[1].brightness, 0.2);
  near(cmds[1].t, 0.1);
  near(cmds[1].transition, 0.3);
  near(cmds[2].t, 0.5);
});

test('pulse on a steady light skips to every 2nd beat and warns', () => {
  const { ctx } = setup('steady');
  const clip = newClip({ id: 'c', start: 0, dur: 4, effect: 'pulse', color: '#FF6FB1', brightness: 1, brightness2: 0.2, every: 1 });
  const cmds = commands(clip, 0, 4, ctx);
  const attacks = cmds.filter((c) => c.brightness === 1).map((c) => c.t);
  assert.deepEqual(attacks.map((t) => Math.round(t * 100) / 100), [0, 1, 2, 3]);
  assert.match(degraded(clip, ctx), /every 2nd beat/);
  // sample decays over the longer interval
  near(sample(clip, 0.4, ctx).brightness, 0.6);
});

test('pulse on a slow light degrades to a hold at the average brightness', () => {
  const { ctx } = setup('slow');
  const clip = newClip({ id: 'c', start: 0, dur: 8, effect: 'pulse', color: '#FF6FB1', brightness: 1, brightness2: 0.2, every: 1 });
  const cmds = commands(clip, 0, 8, ctx);
  assert.equal(cmds.length, 1);
  near(cmds[0].brightness, 0.6);
  assert.equal(degraded(clip, ctx), 'Pulse is too fast for a slow light. It will hold instead.');
  near(sample(clip, 3, ctx).brightness, 0.6);
});

test('degraded is null when nothing is lost', () => {
  const { ctx } = setup('fast');
  for (const effect of ['hold', 'fade', 'pulse', 'twinkle', 'chase', 'blackout', 'reveal']) {
    assert.equal(degraded(newClip({ id: 'c', start: 0, dur: 4, effect, every: 1 }), ctx), null, effect);
  }
});

test('twinkle samples stay between the two brightness values and differ per fixture', () => {
  const { show, f, ctx } = setup();
  const clip = newClip({ id: 'tw', start: 0, dur: 10, effect: 'twinkle', color: '#FFE3B3', brightness: 0.9, brightness2: 0.3, every: 1 });
  for (let t = 0; t < 10; t += 0.13) {
    const b = sample(clip, t, ctx).brightness;
    assert.ok(b >= 0.3 - 1e-9 && b <= 0.9 + 1e-9, String(b));
  }
  const other = { ...ctx, fixtureId: 'someone-else' };
  let differs = false;
  for (let t = 0.5; t < 10; t += 0.5) if (Math.abs(sample(clip, t, ctx).brightness - sample(clip, t, other).brightness) > 1e-6) differs = true;
  assert.ok(differs);
  // at a step time the value is the step's own target
  const cmds = commands(clip, 0, 10, ctx);
  assert.equal(cmds.length, 20);
  near(sample(clip, 1.0 - 1e-9, ctx).brightness, cmds[1].brightness, 1e-6);
  void show; void f;
});

test('twinkle commands: one per step, transition is the step length', () => {
  const { ctx } = setup('fast');
  const clip = newClip({ id: 'tw', start: 0, dur: 4, effect: 'twinkle', brightness: 0.9, brightness2: 0.3, every: 2 });
  const cmds = commands(clip, 0, 4, ctx);
  assert.equal(cmds.length, 4);
  for (const c of cmds) near(c.transition, 1);
});

test('twinkle on a slow light widens the step', () => {
  const { ctx } = setup('slow');
  const clip = newClip({ id: 'tw', start: 0, dur: 12, effect: 'twinkle', brightness: 0.9, brightness2: 0.3, every: 1 });
  const cmds = commands(clip, 0, 12, ctx);
  assert.ok(cmds.length <= 8 && cmds.length >= 4);
  assert.match(degraded(clip, ctx), /Twinkle is too fast for a slow light/);
});

test('chase on a group lights fixture step % n', () => {
  const { show, f } = setup();
  const clip = newClip({
    id: 'ch', start: 0, dur: 8, effect: 'chase', color: '#FF0000', color2: '#000000', brightness: 1, brightness2: 0.1, every: 1,
  });
  const at = (idx, t) => sample(clip, t, ctxFor(show, f, { fixtureIndex: idx, fixtureCount: 3 }));
  assert.equal(at(0, 0.1).brightness, 1);
  assert.equal(at(1, 0.1).brightness, 0.1);
  assert.equal(at(1, 0.6).brightness, 1);
  assert.equal(at(2, 1.1).brightness, 1);
  assert.equal(at(0, 1.6).brightness, 1);
  assert.equal(at(0, 1.1).brightness, 0.1);
  const cmds = commands(clip, 0, 8, ctxFor(show, f, { fixtureIndex: 1, fixtureCount: 3 }));
  assert.equal(cmds.length, 16);
  for (const c of cmds) near(c.transition, 0.15);
  assert.equal(cmds[1].brightness, 1);
});

test('chase on a single fixture alternates', () => {
  const { ctx } = setup();
  const clip = newClip({ id: 'ch', start: 0, dur: 4, effect: 'chase', color: '#FF0000', color2: '#0000FF', brightness: 1, brightness2: 0.2, every: 1 });
  assert.equal(sample(clip, 0.1, ctx).color, '#FF0000');
  assert.equal(sample(clip, 0.6, ctx).color, '#0000FF');
  assert.equal(sample(clip, 1.1, ctx).color, '#FF0000');
});

test('blackout is off and reveal uses the sealed or rehearsal color', () => {
  const { show, ctx } = setup();
  const black = newClip({ id: 'b', start: 0, dur: 2, effect: 'blackout' });
  assert.deepEqual(sample(black, 1, ctx), { on: false, color: '#000000', brightness: 0 });
  const bc = commands(black, 0, 2, ctx);
  assert.deepEqual(bc, [{ t: 0, on: false, color: '#000000', brightness: 0, transition: 0, reveal: false }]);
  const rev = newClip({ id: 'r', start: 0, dur: 2, effect: 'reveal', brightness: 0.9 });
  assert.equal(sample(rev, 1, ctx).color, show.reveal.rehearsalColor);
  assert.equal(sample(rev, 1, { ...ctx, revealColor: '#112233' }).color, '#112233');
  const rc = commands(rev, 0, 2, ctx);
  assert.deepEqual(rc, [{ t: 0, on: true, color: '$reveal', brightness: 0.9, transition: 0, reveal: true }]);
});

test('any $reveal color in a command carries reveal: true', () => {
  const { ctx } = setup();
  for (const effect of ['hold', 'fade', 'pulse', 'twinkle', 'chase']) {
    const clip = newClip({ id: 'x', start: 0, dur: 6, effect, color: '$reveal', color2: '$reveal', brightness: 0.9, brightness2: 0.2 });
    for (const c of commands(clip, 0, 6, ctx)) {
      assert.equal(c.color, '$reveal', effect);
      assert.equal(c.reveal, true, effect);
    }
  }
});

test('commands never come closer than the speed minInterval', () => {
  const effects = ['hold', 'fade', 'pulse', 'twinkle', 'chase'];
  for (const speed of ['fast', 'steady', 'slow']) {
    for (const bpm of [70, 120, 160]) {
      for (const every of [0.5, 1, 2]) {
        for (const effect of effects) {
          const show = baseShow({ bpm });
          const f = addFixture(show, { speed });
          const clip = newClip({
            id: `c-${effect}`, start: 1.3, dur: 20, effect, color: '#FF0000', color2: '#00FF00', brightness: 1, brightness2: 0.2, every,
          });
          for (const [t0, t1] of [[1.3, 21.3], [4.37, 9.1], [8.2, 8.9]]) {
            const cmds = commands(clip, t0, t1, ctxFor(show, f, { fixtureIndex: 1, fixtureCount: 3 }));
            assert.ok(cmds.length >= 1, `${speed} ${bpm} ${every} ${effect}`);
            assert.equal(cmds[0].t, t0);
            for (let i = 1; i < cmds.length; i++) {
              assert.ok(cmds[i].t - cmds[i - 1].t >= SPEEDS[speed].minInterval, `${speed} ${bpm} ${every} ${effect}: ${cmds[i].t - cmds[i - 1].t}`);
            }
            for (const c of cmds) assert.ok(c.t >= t0 && c.t < t1, `${speed} ${bpm} ${every} ${effect} ${t0}-${t1}: ${c.t}`);
          }
        }
      }
    }
  }
});

test('a cut clip starts with the mid-clip state', () => {
  const { ctx } = setup('fast');
  const fade = newClip({ id: 'f', start: 0, dur: 10, effect: 'fade', color: '#000000', color2: '#FFFFFF', brightness: 0, brightness2: 1 });
  const fc = commands(fade, 5, 10, ctx);
  assert.equal(fc[0].t, 5);
  near(fc[0].brightness, 0.5);
  assert.equal(fc[0].color, '#808080');
  assert.equal(fc[0].transition, 0);
  near(fc[fc.length - 1].brightness, 1);
  near(fc[fc.length - 1].t + fc[fc.length - 1].transition, 10);

  const pulse = newClip({ id: 'p', start: 0, dur: 10, effect: 'pulse', color: '#FF0000', brightness: 1, brightness2: 0.2, every: 1 });
  const pc = commands(pulse, 5.2, 10, ctx);
  assert.equal(pc[0].t, 5.2);
  near(pc[0].brightness, sample(pulse, 5.2, ctx).brightness);
  assert.equal(pc[1].brightness, 0.2); // decay continues
  near(pc[1].t + pc[1].transition, 5.4);

  const hold = newClip({ id: 'h', start: 0, dur: 10, effect: 'hold', color: '#00FF00', brightness: 0.4 });
  const hc = commands(hold, 7, 10, ctx);
  assert.equal(hc.length, 1);
  assert.equal(hc[0].t, 7);

  const chase = newClip({ id: 'c', start: 0, dur: 10, effect: 'chase', color: '#FF0000', color2: '#0000FF', brightness: 1, brightness2: 0.2, every: 1 });
  const cc = commands(chase, 1.2, 4, ctxFor(setup().show, { id: 'z', speed: 'fast' }));
  assert.equal(cc[0].t, 1.2);
  assert.equal(cc[0].color, '#FF0000'); // step 2 of a lone fixture
});

test('commands outside the clip give nothing', () => {
  const { ctx } = setup();
  const clip = newClip({ id: 'c', start: 5, dur: 2 });
  assert.deepEqual(commands(clip, 0, 5, ctx), []);
  assert.deepEqual(commands(clip, 7, 9, ctx), []);
});

test('sample agrees with the last command state at step times', () => {
  const { ctx } = setup('fast');
  const clip = newClip({ id: 'ag', start: 0, dur: 8, effect: 'pulse', color: '#FF0000', brightness: 1, brightness2: 0.2, every: 1 });
  const cmds = commands(clip, 0, 8, ctx);
  for (const c of cmds.filter((x) => x.transition === 0)) near(sample(clip, c.t, ctx).brightness, c.brightness, 1e-6);
  // end of every decay command matches the sample
  for (const c of cmds.filter((x) => x.brightness === 0.2)) near(sample(clip, c.t + c.transition, ctx).brightness, 0.2, 1e-6);
});

test('determinism: same input gives same output', () => {
  const { ctx } = setup();
  const clip = newClip({ id: 'tw', start: 0, dur: 10, effect: 'twinkle', brightness: 0.9, brightness2: 0.3 });
  assert.deepEqual(commands(clip, 0, 10, ctx), commands(clip, 0, 10, ctx));
  assert.deepEqual(sample(clip, 3.3, ctx), sample(clip, 3.3, ctx));
  const clone = JSON.parse(JSON.stringify(clip));
  assert.deepEqual(commands(clone, 0, 10, ctx), commands(clip, 0, 10, ctx));
});
