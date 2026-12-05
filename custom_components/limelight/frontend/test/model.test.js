import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../core/model.js';

function twoSongShow() {
  const s = M.newShow('Two');
  s.segments = [
    M.newSegment({ trackDuration: 200, in: 0, out: 10, uri: 'spotify:track:a' }),
    M.newSegment({ trackDuration: 200, in: 20, out: 35, uri: 'spotify:track:b' }),
  ];
  return s;
}

function lightsShow() {
  const s = M.newShow('Lights');
  s.fixtures = [
    M.newFixture({ id: 'f1', name: 'Tree', entity: 'light.tree' }),
    M.newFixture({ id: 'f2', name: 'Lamp', entity: 'light.lamp' }),
    M.newFixture({ id: 'f3', name: 'Plugs', kind: 'pair', entityA: 'switch.a', entityB: 'switch.b' }),
  ];
  s.groups = [
    M.newGroup({ id: 'g_all', name: 'All', fixtureIds: ['f1', 'f2', 'f3'] }),
    M.newGroup({ id: 'g_two', name: 'Two', fixtureIds: ['f1', 'f2', 'gone'] }),
    M.newGroup({ id: 'g_empty', name: 'Empty', fixtureIds: [] }),
  ];
  return s;
}

test('showDuration and segmentStarts add up the played part of each song', () => {
  const s = twoSongShow();
  assert.equal(M.showDuration(s), 25);
  assert.deepEqual(M.segmentStarts(s), [0, 10]);
  assert.equal(M.showDuration(M.newShow()), 0);
  assert.deepEqual(M.segmentStarts(M.newShow()), []);
});

test('segmentDur never goes negative', () => {
  assert.equal(M.segmentDur({ in: 30, out: 10 }), 0);
  assert.equal(M.segmentDur({ in: 5, out: 12.5 }), 7.5);
});

test('locate finds the song, local time and track time', () => {
  const s = twoSongShow();
  let l = M.locate(s, 4);
  assert.equal(l.index, 0);
  assert.equal(l.showStart, 0);
  assert.equal(l.local, 4);
  assert.equal(l.trackTime, 4);
  l = M.locate(s, 12);
  assert.equal(l.index, 1);
  assert.equal(l.showStart, 10);
  assert.equal(l.local, 2);
  assert.equal(l.trackTime, 22);
  assert.equal(l.segment, s.segments[1]);
});

test('locate: a jump time belongs to the next song', () => {
  const l = M.locate(twoSongShow(), 10);
  assert.equal(l.index, 1);
  assert.equal(l.local, 0);
  assert.equal(l.trackTime, 20);
});

test('locate clamps before the start and after the end', () => {
  const s = twoSongShow();
  let l = M.locate(s, -5);
  assert.equal(l.index, 0);
  assert.equal(l.local, 0);
  l = M.locate(s, 999);
  assert.equal(l.index, 1);
  assert.equal(l.local, 15);
  assert.equal(l.trackTime, 35);
});

test('locate on an empty show', () => {
  const l = M.locate(M.newShow(), 3);
  assert.equal(l.index, -1);
  assert.equal(l.segment, null);
});

test('targetFixtureIds drops unknown ids and unknown targets', () => {
  const s = lightsShow();
  assert.deepEqual(M.targetFixtureIds(s, { type: 'fixture', id: 'f2' }), ['f2']);
  assert.deepEqual(M.targetFixtureIds(s, { type: 'fixture', id: 'nope' }), []);
  assert.deepEqual(M.targetFixtureIds(s, { type: 'group', id: 'g_two' }), ['f1', 'f2']);
  assert.deepEqual(M.targetFixtureIds(s, { type: 'group', id: 'nope' }), []);
  assert.deepEqual(M.targetFixtureIds(s, null), []);
});

test('trackSpecificity: fixture beats small group beats big group', () => {
  const s = lightsShow();
  const fx = M.newTrack({ type: 'fixture', id: 'f1' });
  const two = M.newTrack({ type: 'group', id: 'g_two' });
  const all = M.newTrack({ type: 'group', id: 'g_all' });
  assert.equal(M.trackSpecificity(s, fx), 0);
  assert.equal(M.trackSpecificity(s, two), 2);
  assert.equal(M.trackSpecificity(s, all), 3);
  assert.ok(M.trackSpecificity(s, fx) < M.trackSpecificity(s, two));
  assert.ok(M.trackSpecificity(s, two) < M.trackSpecificity(s, all));
});

test('trackSpecificity: an empty or missing group is still above a fixture', () => {
  const s = lightsShow();
  assert.equal(M.trackSpecificity(s, M.newTrack({ type: 'group', id: 'g_empty' })), 1);
  assert.equal(M.trackSpecificity(s, M.newTrack({ type: 'group', id: 'nope' })), 1);
});

test('entitiesOf and showEntities', () => {
  const s = lightsShow();
  assert.deepEqual(M.entitiesOf(s.fixtures[2]), ['switch.a', 'switch.b']);
  assert.deepEqual(M.entitiesOf(s.fixtures[0]), ['light.tree']);
  assert.deepEqual(M.entitiesOf(M.newFixture()), []);
  s.fixtures.push(M.newFixture({ entity: 'light.tree' }));
  assert.deepEqual(M.showEntities(s).sort(), ['light.lamp', 'light.tree', 'switch.a', 'switch.b']);
});

test('hasReveal sees reveal clips and $reveal colors', () => {
  const s = lightsShow();
  const tr = M.newTrack({ type: 'fixture', id: 'f1' });
  s.tracks.push(tr);
  assert.equal(M.hasReveal(s), false);
  tr.clips.push(M.newClip({ color: '$reveal' }));
  assert.equal(M.hasReveal(s), true);
  tr.clips[0] = M.newClip({ effect: 'reveal' });
  assert.equal(M.hasReveal(s), true);
  tr.clips[0] = M.newClip({ color2: '$reveal' });
  assert.equal(M.hasReveal(s), true);
});

test('findClip returns the track and clip', () => {
  const s = lightsShow();
  const tr = M.newTrack({ type: 'fixture', id: 'f1' });
  const c = M.newClip();
  tr.clips.push(c);
  s.tracks.push(tr);
  const hit = M.findClip(s, c.id);
  assert.equal(hit.track, tr);
  assert.equal(hit.clip, c);
  assert.equal(M.findClip(s, 'nope'), null);
});

test('validateShow: an empty show lists what is missing', () => {
  const msgs = M.validateShow(M.newShow()).map((p) => p.message);
  assert.ok(msgs.includes('Pick the speaker that plays the music.'));
  assert.ok(msgs.includes('Add at least one song.'));
  assert.ok(msgs.includes('Add at least one light.'));
  assert.ok(M.validateShow(M.newShow()).every((p) => p.level === 'error' || p.level === 'warn'));
});

test('validateShow: a ready show has no errors', () => {
  const s = lightsShow();
  s.speaker = 'media_player.sonos';
  s.segments = [M.newSegment({ uri: 'spotify:track:a', in: 0, out: 30 })];
  const tr = M.newTrack({ type: 'fixture', id: 'f1' });
  tr.clips.push(M.newClip());
  s.tracks.push(tr);
  assert.deepEqual(M.validateShow(s), []);
});

test('validateShow: song and light problems', () => {
  const s = lightsShow();
  s.speaker = 'media_player.sonos';
  s.segments = [M.newSegment({ uri: '', in: 10, out: 10 })];
  s.fixtures.push(M.newFixture({ name: 'Orphan' }));
  s.fixtures.push(M.newFixture({ name: 'Half', kind: 'pair', entityA: 'switch.x' }));
  const out = M.validateShow(s);
  const text = out.map((p) => `${p.level}:${p.message}`);
  assert.ok(text.includes('error:Song 1 has no Spotify link.'));
  assert.ok(text.includes('error:Song 1 has no length. Check its start and end.'));
  assert.ok(text.includes('error:Orphan is not linked to a Home Assistant device.'));
  assert.ok(text.includes('warn:Half needs two plugs, one for each reveal color.'));
  assert.ok(text.includes('warn:The timeline is empty.'));
});

test('migrate fills in a nearly empty document', () => {
  const m = M.migrate({ name: 'Old' });
  assert.equal(m.schema, M.SCHEMA);
  assert.equal(m.name, 'Old');
  assert.deepEqual(m.fixtures, []);
  assert.deepEqual(m.tracks, []);
  assert.ok(m.looks.length > 0);
  assert.ok(m.palette.length > 0);
  assert.equal(m.reveal.a.color, '#FF6FB1');
  assert.equal(m.stage.photo, null);
});

test('migrate keeps given values and fills missing fields on children', () => {
  const doc = {
    name: 'X',
    palette: ['#123456'],
    reveal: { a: { color: '#111111' } },
    fixtures: [{ id: 'f1', name: 'Tree', speed: 'slow' }],
    segments: [{ id: 's1', trackDuration: 100, out: 90 }],
    tracks: [{ target: { type: 'fixture', id: 'f1' }, clips: [{ id: 'c1', start: 5 }] }],
  };
  const m = M.migrate(doc);
  assert.deepEqual(m.palette, ['#123456']);
  assert.equal(m.reveal.a.color, '#111111');
  assert.equal(m.reveal.a.name, 'Pink');
  assert.equal(m.reveal.b.color, '#58B6FF');
  assert.equal(m.fixtures[0].speed, 'slow');
  assert.equal(m.fixtures[0].leadMs, M.SPEEDS.slow.defaultLeadMs);
  assert.equal(m.fixtures[0].kind, 'rgb');
  assert.equal(m.segments[0].out, 90);
  assert.equal(m.segments[0].bpm, 120);
  assert.equal(m.segments[0].beatsPerBar, 4);
  assert.ok(m.tracks[0].id);
  assert.equal(m.tracks[0].clips[0].start, 5);
  assert.equal(m.tracks[0].clips[0].effect, 'hold');
});

test('migrate does not mutate its input and survives null', () => {
  const doc = { name: 'X', fixtures: [{ id: 'f1' }], tracks: [{ target: { type: 'fixture', id: 'f1' }, clips: [{}] }] };
  const copy = structuredClone(doc);
  M.migrate(doc);
  assert.deepEqual(doc, copy);
  const m = M.migrate(null);
  assert.equal(m.schema, M.SCHEMA);
  assert.deepEqual(M.migrate(undefined).segments, []);
});

test('migrate gives a result that validates the same as a fresh show', () => {
  const m = M.migrate(JSON.parse(JSON.stringify(M.newShow('Round'))));
  assert.deepEqual(M.validateShow(m), M.validateShow(M.newShow('Round')));
});

test('newFixture lead time follows speed', () => {
  assert.equal(M.newFixture({ speed: 'slow' }).leadMs, 450);
  assert.equal(M.newFixture().speed, 'fast');
  assert.equal(M.newFixture({ leadMs: 10 }).leadMs, 10);
});

test('clipFromLook copies the look', () => {
  const look = M.defaultLooks().find((l) => l.id === 'lk_fade');
  const c = M.clipFromLook(look, 3, 8);
  assert.equal(c.start, 3);
  assert.equal(c.dur, 8);
  assert.equal(c.effect, 'fade');
  assert.equal(c.color2, look.color2);
});

test('sortClips orders clips in each track', () => {
  const s = lightsShow();
  const tr = M.newTrack({ type: 'fixture', id: 'f1' });
  tr.clips.push(M.newClip({ start: 9 }), M.newClip({ start: 1 }), M.newClip({ start: 5 }));
  s.tracks.push(tr);
  M.sortClips(s);
  assert.deepEqual(tr.clips.map((c) => c.start), [1, 5, 9]);
});

test('uid is unique across many calls', () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i++) seen.add(M.uid('x'));
  assert.equal(seen.size, 2000);
});
