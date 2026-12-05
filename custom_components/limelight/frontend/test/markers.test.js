import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newMarker, newSegment, migrate, hasReveal } from '../core/model.js';
import {
  pickCall, pickValue, parsePickValue, pickLabel, pickOptions, markerWarnings, markerName,
} from '../core/markers.js';
import { compile } from '../core/compile.js';
import { baseShow, addFixture, addTrack } from './fixtures.js';

const STATES = {
  'scene.tree_pink': { state: 'unknown', attributes: { friendly_name: 'Tree pink', entity_id: ['light.tree'] } },
  'scene.room': { state: 'unknown', attributes: { friendly_name: 'Room bright', entity_id: ['light.lamp'] } },
  'script.confetti': { state: 'off', attributes: { friendly_name: 'Confetti' } },
  'automation.party': { state: 'on', attributes: { friendly_name: 'Party' } },
  'light.tree': { state: 'off', attributes: { friendly_name: 'Christmas Tree', effect_list: ['off', '0 Rainbow', '3 Night Sky'] } },
  'light.lamp': { state: 'off', attributes: { friendly_name: 'Lamp' } },
  'switch.plug': { state: 'off', attributes: { friendly_name: 'Plug' } },
};

test('pickCall maps each kind of pick to its Home Assistant call', () => {
  assert.deepEqual(pickCall({ entity: 'scene.room' }), { service: 'scene.turn_on', entity_ids: ['scene.room'], data: {} });
  assert.deepEqual(pickCall({ entity: 'script.confetti' }), { service: 'script.turn_on', entity_ids: ['script.confetti'], data: {} });
  assert.deepEqual(pickCall({ entity: 'automation.party' }), { service: 'automation.trigger', entity_ids: ['automation.party'], data: {} });
  assert.deepEqual(pickCall({ entity: 'light.tree', effect: '3 Night Sky' }),
    { service: 'light.turn_on', entity_ids: ['light.tree'], data: { effect: '3 Night Sky' } });
  assert.equal(pickCall({ entity: 'light.tree' }), null); // a light needs an effect
  assert.equal(pickCall({ entity: 'switch.plug' }), null);
  assert.equal(pickCall(null), null);
});

test('pick values round-trip through a select', () => {
  for (const pick of [{ entity: 'scene.room' }, { entity: 'light.tree', effect: 'A|B' }]) {
    assert.deepEqual(parsePickValue(pickValue(pick)), pick);
  }
  assert.equal(parsePickValue(''), null);
  assert.equal(pickValue(null), '');
});

test('pickOptions groups scenes, scripts, automations and light effects', () => {
  const groups = pickOptions(STATES);
  assert.deepEqual(groups.map((g) => g.label), ['Scenes', 'Scripts', 'Automations', 'Light effects']);
  assert.deepEqual(groups[0].options.map((o) => o.label), ['Room bright', 'Tree pink']);
  assert.deepEqual(groups[3].options, [
    { value: 'light.tree|0 Rainbow', label: 'Christmas Tree: 0 Rainbow' },
    { value: 'light.tree|3 Night Sky', label: 'Christmas Tree: 3 Night Sky' },
  ]);
  assert.equal(pickLabel({ entity: 'light.tree', effect: '0 Rainbow' }, STATES), 'Christmas Tree: 0 Rainbow');
});

test('markerName prefers the name, then the pick', () => {
  assert.equal(markerName(newMarker({ name: 'Finale' }), STATES), 'Finale');
  assert.equal(markerName(newMarker({ run: { entity: 'scene.room' } }), STATES), 'Room bright');
  assert.equal(markerName(newMarker({ kind: 'reveal' }), STATES), 'Reveal');
});

test('migrate gives older shows an empty marker list and fills marker fields', () => {
  assert.deepEqual(migrate({ name: 'Old' }).markers, []);
  const m = migrate({ markers: [{ id: 'mk1', t: 3, run: { entity: 'scene.room' } }] }).markers[0];
  assert.equal(m.kind, 'run');
  assert.equal(m.t, 3);
  assert.equal(m.a, null);
});

test('a reveal marker counts as a reveal', () => {
  const show = baseShow();
  assert.equal(hasReveal(show), false);
  show.markers = [newMarker({ kind: 'reveal' })];
  assert.equal(hasReveal(show), true);
});

test('compile puts run markers in the right song, with no lead', () => {
  const show = baseShow({ out: 10 });
  show.segments.push(newSegment({ id: 'sg2', uri: 'spotify:track:2', trackDuration: 30, in: 0, out: 10 }));
  addFixture(show, { leadMs: 200 });
  show.markers = [
    newMarker({ t: 2.5, run: { entity: 'scene.room' } }),
    newMarker({ t: 13, run: { entity: 'light.tree', effect: '0 Rainbow' } }),
    newMarker({ t: 20, run: { entity: 'script.confetti' } }), // exactly at the end: last song
    newMarker({ t: 25, run: { entity: 'scene.room' } }), // after the end: dropped
    newMarker({ t: 4, run: null }), // nothing picked: dropped
  ];
  const c = compile(show);
  const marks = c.segments.map((s) => s.cues.filter((q) => q.marker));
  assert.deepEqual(marks[0], [{ t: 2.5, service: 'scene.turn_on', entity_ids: ['scene.room'], data: {}, marker: true }]);
  assert.deepEqual(marks[1].map((q) => [q.t, q.service, q.data]), [
    [3, 'light.turn_on', { effect: '0 Rainbow' }],
    [10, 'script.turn_on', {}],
  ]);
  assert.deepEqual(c.lights, [show.fixtures[0].entity]); // scenes are not lights
});

test('compile turns a reveal marker into one pick cue with all three calls', () => {
  const show = baseShow();
  show.markers = [newMarker({
    t: 30, kind: 'reveal', a: { entity: 'scene.tree_pink' }, b: { entity: 'light.tree', effect: '3 Night Sky' }, rehearsal: null,
  })];
  const [cue] = compile(show).segments[0].cues;
  assert.deepEqual(cue, {
    t: 30, service: '', entity_ids: [], data: {}, marker: true,
    reveal: {
      kind: 'pick',
      a: { service: 'scene.turn_on', entity_ids: ['scene.tree_pink'], data: {} },
      b: { service: 'light.turn_on', entity_ids: ['light.tree'], data: { effect: '3 Night Sky' } },
      rehearsal: null,
    },
  });
  show.markers[0].a = null;
  show.markers[0].b = null;
  assert.equal(compile(show).segments[0].cues.length, 0); // nothing to run at all
});

test('marker cues sit in time order among light cues', () => {
  const show = baseShow({ out: 10 });
  const f = addFixture(show, { leadMs: 0 });
  addTrack(show, { type: 'fixture', id: f.id }, [{ start: 0, dur: 2, effect: 'hold' }, { start: 6, dur: 2, effect: 'hold' }]);
  show.markers = [newMarker({ t: 4, run: { entity: 'scene.room' } })];
  const ts = compile(show).segments[0].cues.map((q) => q.t);
  assert.deepEqual(ts, [...ts].sort((a, b) => a - b));
});

test('markerWarnings: empty picks, missing entities, after the end', () => {
  const show = baseShow({ out: 10 });
  show.markers = [
    newMarker({ id: 'm1', t: 2 }),
    newMarker({ id: 'm2', t: 3, kind: 'reveal', a: { entity: 'scene.tree_pink' } }),
    newMarker({ id: 'm3', t: 4, run: { entity: 'scene.gone' } }),
    newMarker({ id: 'm4', t: 12, run: { entity: 'scene.room' } }),
  ];
  const w = markerWarnings(show, STATES);
  const by = (id) => w.filter((x) => x.markerId === id).map((x) => x.message);
  assert.match(by('m1')[0], /nothing to run/);
  assert.match(by('m2')[0], /both answers/);
  assert.match(by('m3')[0], /nothing called scene\.gone/);
  assert.equal(w.find((x) => x.markerId === 'm3').level, 'error');
  assert.match(by('m4')[0], /after the end/);
  // without states, nothing is reported missing
  assert.equal(markerWarnings(show, null).filter((x) => x.markerId === 'm3').length, 0);
});

test('markerWarnings: a light the marker changes still has clips after it, or a color reveal', () => {
  const show = baseShow({ out: 20 });
  const tree = addFixture(show, { name: 'Tree', entity: 'light.tree' });
  const lamp = addFixture(show, { name: 'Lamp', entity: 'light.lamp' });
  addTrack(show, { type: 'fixture', id: tree.id }, [
    { start: 0, dur: 5, effect: 'hold' },
    { start: 6, dur: 2, effect: 'reveal' },
  ]);
  addTrack(show, { type: 'fixture', id: lamp.id }, [{ start: 0, dur: 4, effect: 'hold' }]);
  show.markers = [newMarker({
    id: 'r', t: 10, kind: 'reveal', a: { entity: 'scene.tree_pink' }, b: { entity: 'light.tree', effect: '0 Rainbow' },
  })];
  let msgs = markerWarnings(show, STATES).map((x) => x.message);
  assert.ok(msgs.some((m) => /Tree also has a color reveal clip/.test(m)));
  assert.ok(!msgs.some((m) => /clips at or after/.test(m)));
  assert.ok(!msgs.some((m) => /^Lamp/.test(m)));

  show.markers[0].t = 7; // the reveal clip now runs past the marker
  msgs = markerWarnings(show, STATES).map((x) => x.message);
  assert.ok(msgs.some((m) => /Tree has clips at or after Reveal/.test(m)));

  show.markers[0].t = 8; // a clip ending exactly at the marker is fine (the usual blackout before a reveal)
  msgs = markerWarnings(show, STATES).map((x) => x.message);
  assert.ok(!msgs.some((m) => /clips at or after/.test(m)));
});

test('a light cue at the same moment as a marker is sent before it', () => {
  const show = baseShow({ out: 10 });
  const f = addFixture(show, { leadMs: 0 });
  addTrack(show, { type: 'fixture', id: f.id }, [{ start: 0, dur: 4, effect: 'hold' }]);
  show.markers = [newMarker({ t: 4, run: { entity: 'scene.room' } })];
  const at4 = compile(show).segments[0].cues.filter((q) => q.t === 4);
  assert.deepEqual(at4.map((q) => q.service), ['light.turn_off', 'scene.turn_on']);
});
