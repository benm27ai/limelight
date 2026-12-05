import test from 'node:test';
import assert from 'node:assert/strict';
import { callsForState } from '../core/live.js';

const show = {
  reveal: { a: { name: 'Pink', color: '#FF6FB1' }, b: { name: 'Blue', color: '#58B6FF' }, rehearsalColor: '#FFC64A' },
  fixtures: [
    { id: 'r', kind: 'rgb', entity: 'light.r' },
    { id: 'w', kind: 'white', entity: 'light.w' },
    { id: 's', kind: 'switch', entity: 'switch.s' },
    { id: 'sl', kind: 'switch', entity: 'light.sl' },
    { id: 'p', kind: 'pair', entityA: 'switch.pa', entityB: 'switch.pb' },
    { id: 'none', kind: 'rgb', entity: null },
  ],
};

test('on states', () => {
  const states = new Map([
    ['r', { on: true, color: '#FF0000', brightness: 0.5 }],
    ['w', { on: true, color: '#FFFFFF', brightness: 1 }],
    ['s', { on: true, color: '#FFFFFF', brightness: 0.8 }],
    ['sl', { on: true, color: '#FFFFFF', brightness: 0.01 }],
    ['p', { on: true, color: '#FF6FB1', brightness: 1 }],
  ]);
  const calls = callsForState(show, states);
  assert.deepEqual(calls[0], { domain: 'light', service: 'turn_on', data: { entity_id: 'light.r', brightness: 128, transition: 0.2, rgb_color: [255, 0, 0] } });
  assert.equal(calls[1].data.rgb_color, undefined);
  assert.equal(calls[1].data.brightness, 255);
  assert.deepEqual(calls[2], { domain: 'switch', service: 'turn_on', data: { entity_id: 'switch.s' } });
  assert.deepEqual(calls[3], { domain: 'light', service: 'turn_off', data: { entity_id: 'light.sl' } });
  assert.deepEqual(calls[4], { domain: 'switch', service: 'turn_on', data: { entity_id: 'switch.pa' } });
  assert.deepEqual(calls[5], { domain: 'switch', service: 'turn_off', data: { entity_id: 'switch.pb' } });
  assert.equal(calls.length, 6);
});

test('missing or off states turn lights off', () => {
  const calls = callsForState(show, new Map([['r', { on: false, color: '#000000', brightness: 0 }]]));
  assert.equal(calls[0].service, 'turn_off');
  assert.equal(calls[1].service, 'turn_off');
  assert.equal(calls[4].service, 'turn_off');
  assert.equal(calls[5].service, 'turn_off');
});
