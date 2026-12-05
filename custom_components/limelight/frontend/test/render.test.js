import test from 'node:test';
import assert from 'node:assert/strict';
import { activeClipsAt, stateAt, resolveTimeline } from '../core/render.js';
import { baseShow, addFixture, addGroup, addTrack } from './fixtures.js';

const hold = (id, start, dur, color = '#FF0000', extra = {}) => ({ id, start, dur, effect: 'hold', color, brightness: 0.8, ...extra });

test('fixture track beats group track', () => {
  const show = baseShow();
  const a = addFixture(show);
  const b = addFixture(show);
  const g = addGroup(show, [a, b]);
  addTrack(show, { type: 'fixture', id: a.id }, [hold('own', 0, 10, '#00FF00')]);
  addTrack(show, { type: 'group', id: g.id }, [hold('grp', 0, 10, '#0000FF')]);
  const act = activeClipsAt(show, 5);
  assert.equal(act.get(a.id).clip.id, 'own');
  assert.equal(act.get(b.id).clip.id, 'grp');
  // order of tracks does not matter against a fixture track
  show.tracks.reverse();
  assert.equal(activeClipsAt(show, 5).get(a.id).clip.id, 'own');
});

test('smaller group beats bigger group; tie goes to the later track', () => {
  const show = baseShow();
  const [a, b, c] = [addFixture(show), addFixture(show), addFixture(show)];
  const big = addGroup(show, [a, b, c], 'big');
  const small = addGroup(show, [a, b], 'small');
  const small2 = addGroup(show, [a, c], 'small2');
  addTrack(show, { type: 'group', id: small.id }, [hold('s1', 0, 10)]);
  addTrack(show, { type: 'group', id: big.id }, [hold('big', 0, 10)]);
  let act = activeClipsAt(show, 1);
  assert.equal(act.get(a.id).clip.id, 's1');
  assert.equal(act.get(b.id).clip.id, 's1');
  assert.equal(act.get(c.id).clip.id, 'big');
  addTrack(show, { type: 'group', id: small2.id }, [hold('s2', 0, 10)]);
  act = activeClipsAt(show, 1);
  assert.equal(act.get(a.id).clip.id, 's2'); // tie: later track
  assert.equal(act.get(b.id).clip.id, 's1');
  assert.equal(act.get(c.id).clip.id, 's2');
});

test('gaps are off and clip end is exclusive', () => {
  const show = baseShow();
  const a = addFixture(show);
  addTrack(show, { type: 'fixture', id: a.id }, [hold('c', 2, 3)]);
  const off = { on: false, color: '#000000', brightness: 0 };
  assert.deepEqual(stateAt(show, 1).get(a.id), off);
  assert.equal(stateAt(show, 2).get(a.id).on, true);
  assert.equal(stateAt(show, 4.99).get(a.id).on, true);
  assert.deepEqual(stateAt(show, 5).get(a.id), off);
  assert.equal(activeClipsAt(show, 5).has(a.id), false);
});

test('stateAt gives every fixture an entry and honours revealColor', () => {
  const show = baseShow();
  const a = addFixture(show);
  const b = addFixture(show);
  addTrack(show, { type: 'fixture', id: a.id }, [{ id: 'r', start: 0, dur: 5, effect: 'reveal', brightness: 1 }]);
  const st = stateAt(show, 1);
  assert.equal(st.size, 2);
  assert.equal(st.get(a.id).color, show.reveal.rehearsalColor);
  assert.equal(stateAt(show, 1, { revealColor: '#123456' }).get(a.id).color, '#123456');
  assert.equal(st.get(b.id).on, false);
});

test('resolveTimeline: ordered, non-overlapping, and cut by winners', () => {
  const show = baseShow();
  const a = addFixture(show);
  const b = addFixture(show);
  const g = addGroup(show, [a, b]);
  addTrack(show, { type: 'group', id: g.id }, [hold('g1', 0, 10), hold('g2', 12, 4)]);
  addTrack(show, { type: 'fixture', id: a.id }, [hold('f1', 3, 2), hold('f2', 9, 5)]);
  const tl = resolveTimeline(show, a.id);
  assert.deepEqual(tl.map((i) => [i.clip.id, i.t0, i.t1]), [
    ['g1', 0, 3], ['f1', 3, 5], ['g1', 5, 9], ['f2', 9, 14], ['g2', 14, 16],
  ]);
  for (let i = 1; i < tl.length; i++) assert.ok(tl[i].t0 >= tl[i - 1].t1);
  const tb = resolveTimeline(show, b.id);
  assert.deepEqual(tb.map((i) => [i.clip.id, i.t0, i.t1]), [['g1', 0, 10], ['g2', 12, 16]]);
  assert.deepEqual(resolveTimeline(show, 'nope'), []);
});

test('chase fixtureIndex and fixtureCount follow the group order', () => {
  const show = baseShow();
  const [a, b, c] = [addFixture(show), addFixture(show), addFixture(show)];
  const g = addGroup(show, [c, a, b]);
  addTrack(show, { type: 'group', id: g.id }, [{ id: 'ch', start: 0, dur: 8, effect: 'chase', color: '#FF0000', color2: '#000000', brightness: 1, brightness2: 0, every: 1 }]);
  const act = activeClipsAt(show, 0.2);
  assert.equal(act.get(c.id).fixtureIndex, 0);
  assert.equal(act.get(a.id).fixtureIndex, 1);
  assert.equal(act.get(b.id).fixtureIndex, 2);
  for (const id of [a.id, b.id, c.id]) assert.equal(act.get(id).fixtureCount, 3);
  // step 0 lights the first fixture of the group only
  let st = stateAt(show, 0.2);
  assert.equal(st.get(c.id).brightness, 1);
  assert.equal(st.get(a.id).brightness, 0);
  // step 1 lights the second
  st = stateAt(show, 0.7);
  assert.equal(st.get(a.id).brightness, 1);
  assert.equal(st.get(c.id).brightness, 0);
  assert.equal(resolveTimeline(show, b.id)[0].fixtureIndex, 2);
  assert.equal(resolveTimeline(show, b.id)[0].fixtureCount, 3);
});

test('unknown targets and empty tracks are ignored', () => {
  const show = baseShow();
  const a = addFixture(show);
  addTrack(show, { type: 'group', id: 'missing' }, [hold('x', 0, 5)]);
  addTrack(show, { type: 'fixture', id: a.id }, []);
  assert.equal(activeClipsAt(show, 1).size, 0);
  assert.deepEqual(resolveTimeline(show, a.id), []);
});
