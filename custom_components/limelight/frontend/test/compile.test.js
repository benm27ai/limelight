import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../core/compile.js';
import { newShow, newSegment, newClip, showDuration, SPEEDS } from '../core/model.js';
import {
  baseShow, addFixture, addGroup, addTrack, rng,
} from './fixtures.js';

const hold = (id, start, dur, extra = {}) => ({ id, start, dur, effect: 'hold', color: '#FF0000', brightness: 0.8, ...extra });
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const VALID = new Set(['light.turn_on', 'light.turn_off', 'switch.turn_on', 'switch.turn_off']);

test('empty show', () => {
  const c = compile(newShow());
  assert.equal(c.schema, 1);
  assert.equal(c.duration, 0);
  assert.deepEqual(c.segments, []);
  assert.deepEqual(c.lights, []);
  assert.deepEqual(c.health, { perSecond: [], peak: 0, peakAt: 0, warnings: [] });
  const c2 = compile(baseShow());
  assert.equal(c2.segments.length, 1);
  assert.equal(c2.segments[0].cues.length, 0);
  assert.equal(c2.segments[0].dur, 60);
  assert.equal(c2.health.perSecond.length, 60);
});

test('document header copies the show', () => {
  const show = baseShow();
  show.volume = 0.4;
  show.musicOffsetMs = 120;
  const c = compile(show);
  assert.equal(c.showId, show.id);
  assert.equal(c.speaker, 'media_player.test');
  assert.equal(c.volume, 0.4);
  assert.equal(c.musicOffsetMs, 120);
  assert.deepEqual(c.reveal, { a: { color: '#FF6FB1' }, b: { color: '#58B6FF' }, rehearsalColor: '#FFC64A' });
  assert.deepEqual(c.segments[0], { id: 'sg1', uri: 'spotify:track:1', in: 0, out: 60, showStart: 0, dur: 60, gapLook: 'blackout', cues: [] });
});

test('one fixture, one clip', () => {
  const show = baseShow();
  const f = addFixture(show, { leadMs: 0 });
  addTrack(show, { type: 'fixture', id: f.id }, [hold('c', 0, 10, { color: '#FF8000', brightness: 0.8 })]);
  const c = compile(show);
  assert.deepEqual(c.lights, [f.entity]);
  const cues = c.segments[0].cues;
  assert.equal(cues.length, 2); // on, then off because a gap follows
  assert.deepEqual(cues[0], {
    t: 0, service: 'light.turn_on', entity_ids: [f.entity], data: { rgb_color: [255, 128, 0], brightness: 204, transition: 0.2 },
  });
  assert.deepEqual(cues[1], { t: 10, service: 'light.turn_off', entity_ids: [f.entity], data: { transition: 0.3 } });
});

test('no off cue when the clip runs to the end or the next clip follows', () => {
  const show = baseShow({ out: 20 });
  const f = addFixture(show, { leadMs: 0 });
  addTrack(show, { type: 'fixture', id: f.id }, [hold('a', 0, 10), hold('b', 10, 10, { color: '#00FF00' })]);
  const cues = compile(show).segments[0].cues;
  assert.equal(cues.length, 2);
  assert.ok(cues.every((q) => q.service === 'light.turn_on'));
  assert.equal(cues[1].t, 10);
});

test('an off cue is written when a gap follows a clip', () => {
  const show = baseShow({ out: 30 });
  const f = addFixture(show, { leadMs: 0 });
  addTrack(show, { type: 'fixture', id: f.id }, [hold('a', 0, 5), hold('b', 12, 5)]);
  const cues = compile(show).segments[0].cues;
  assert.deepEqual(cues.map((q) => [q.t, q.service]), [
    [0, 'light.turn_on'], [5, 'light.turn_off'], [12, 'light.turn_on'], [17, 'light.turn_off'],
  ]);
});

test('identical cues across fixtures merge into one cue', () => {
  const show = baseShow({ out: 10 });
  const fs = [addFixture(show, { leadMs: 80 }), addFixture(show, { leadMs: 80 }), addFixture(show, { leadMs: 80 })];
  const g = addGroup(show, fs);
  addTrack(show, { type: 'group', id: g.id }, [hold('c', 1, 9)]);
  const cues = compile(show).segments[0].cues;
  assert.equal(cues.length, 1);
  assert.deepEqual(cues[0].entity_ids, fs.map((f) => f.entity));
  near(cues[0].t, 0.92);
});

test('different data does not merge; close times (within 5 ms) do', () => {
  const show = baseShow({ out: 10 });
  const a = addFixture(show, { leadMs: 100 });
  const b = addFixture(show, { leadMs: 103 });
  const c = addFixture(show, { leadMs: 150 });
  const g = addGroup(show, [a, b, c]);
  addTrack(show, { type: 'group', id: g.id }, [hold('h', 2, 8)]);
  const cues = compile(show).segments[0].cues;
  assert.equal(cues.length, 2);
  assert.deepEqual(cues[0].entity_ids, [c.entity]);
  assert.deepEqual(cues[1].entity_ids, [b.entity, a.entity]); // earliest first
});

test('lead subtraction and clamping at zero', () => {
  const show = baseShow({ out: 30 });
  const f = addFixture(show, { leadMs: 450, speed: 'slow' });
  const g = addFixture(show, { leadMs: 0 });
  addTrack(show, { type: 'fixture', id: f.id }, [hold('a', 0.2, 5), hold('b', 10, 5)]);
  addTrack(show, { type: 'fixture', id: g.id }, [hold('c', 0.2, 5)]);
  const cues = compile(show).segments[0].cues;
  const mine = cues.filter((q) => q.entity_ids.includes(f.entity));
  assert.equal(mine[0].t, 0); // 0.2 - 0.45 clamped
  near(mine[1].t, 4.75); // off at 5.2
  near(mine[2].t, 9.55);
  assert.ok(cues.every((q) => q.t >= 0));
  const theirs = cues.find((q) => q.entity_ids.includes(g.entity));
  assert.equal(theirs.t, 0.2);
});

test('cues are sorted by t', () => {
  const show = baseShow({ out: 20 });
  const a = addFixture(show, { leadMs: 300 });
  const b = addFixture(show, { leadMs: 0 });
  addTrack(show, { type: 'fixture', id: a.id }, [hold('a', 5, 2)]);
  addTrack(show, { type: 'fixture', id: b.id }, [hold('b', 5.1, 1), hold('c', 1, 1)]);
  const cues = compile(show).segments[0].cues;
  for (let i = 1; i < cues.length; i++) assert.ok(cues[i].t >= cues[i - 1].t);
});

test('two segments: a clip crossing the jump is cut and the state is re-sent', () => {
  const show = baseShow({ out: 20 });
  show.segments.push(newSegment({ id: 'sg2', uri: 'spotify:track:2', trackDuration: 100, in: 30, out: 50, bpm: 120, beatOffset: 0 }));
  const f = addFixture(show, { leadMs: 0 });
  addTrack(show, { type: 'fixture', id: f.id }, [{
    id: 'fd', start: 10, dur: 20, effect: 'fade', color: '#000000', color2: '#FFFFFF', brightness: 0, brightness2: 1,
  }]);
  const c = compile(show);
  assert.equal(showDuration(show), 40);
  assert.equal(c.segments[1].showStart, 20);
  const s1 = c.segments[0].cues;
  const s2 = c.segments[1].cues;
  // first segment: the fade starts at 10 and stops at the jump
  assert.equal(s1[0].t, 10);
  assert.equal(s1[0].service, 'light.turn_off'); // the fade starts from black
  assert.ok(s1.every((q) => q.t < 20));
  // second segment: starts at 0 with the state halfway through the fade
  assert.equal(s2[0].t, 0);
  assert.deepEqual(s2[0].data.rgb_color, [128, 128, 128]);
  assert.equal(s2[0].data.brightness, 128);
  assert.equal(s2[0].data.transition, 0);
  assert.ok(s2.every((q) => q.t < 20));
  // the fade finishes inside the second segment
  const last = s2.filter((q) => q.service === 'light.turn_on').pop();
  assert.equal(last.data.brightness, 255);
  near(last.t + last.data.transition, 10);
  // lights are listed once
  assert.deepEqual(c.lights, [f.entity]);
});

test('an off cue at a jump goes to the segment that starts there', () => {
  const show = baseShow({ out: 10 });
  show.segments.push(newSegment({ id: 'sg2', uri: 'u', trackDuration: 100, in: 0, out: 10 }));
  const f = addFixture(show, { leadMs: 0 });
  addTrack(show, { type: 'fixture', id: f.id }, [hold('a', 0, 10), hold('b', 15, 3)]);
  const c = compile(show);
  assert.deepEqual(c.segments[0].cues.map((q) => q.service), ['light.turn_on']);
  assert.deepEqual(c.segments[1].cues.map((q) => [q.t, q.service]), [[0, 'light.turn_off'], [5, 'light.turn_on'], [8, 'light.turn_off']]);
});

test('cue kinds: rgb, white, switch (switch. and light. ids)', () => {
  const show = baseShow({ out: 20 });
  const rgb = addFixture(show, { kind: 'rgb', entity: 'light.rgb', leadMs: 0 });
  const white = addFixture(show, { kind: 'white', entity: 'light.white', leadMs: 0 });
  const sw = addFixture(show, { kind: 'switch', entity: 'switch.plug', leadMs: 0 });
  const swl = addFixture(show, { kind: 'switch', entity: 'light.dumb', leadMs: 0 });
  const dim = addFixture(show, { kind: 'switch', entity: 'switch.dim', leadMs: 0 });
  const g = addGroup(show, [rgb, white, sw, swl]);
  addTrack(show, { type: 'group', id: g.id }, [hold('h', 0, 10, { color: '#102030', brightness: 0.5 })]);
  addTrack(show, { type: 'fixture', id: dim.id }, [hold('d', 0, 10, { brightness: 0.04 })]);
  const cues = compile(show).segments[0].cues;
  const by = (e) => cues.filter((q) => q.entity_ids.includes(e));
  assert.deepEqual(by('light.rgb')[0].data, { rgb_color: [16, 32, 48], brightness: 128, transition: 0.2 });
  assert.deepEqual(by('light.white')[0].data, { brightness: 128, transition: 0.2 });
  assert.equal(by('light.white')[0].service, 'light.turn_on');
  assert.deepEqual(by('switch.plug')[0], { t: 0, service: 'switch.turn_on', entity_ids: ['switch.plug'], data: {} });
  assert.deepEqual(by('light.dumb')[0], { t: 0, service: 'light.turn_on', entity_ids: ['light.dumb'], data: {} });
  assert.equal(by('switch.dim')[0].service, 'switch.turn_off'); // below 0.05
  // off cues use the matching service
  const offs = cues.filter((q) => q.t === 10);
  assert.ok(offs.some((q) => q.service === 'switch.turn_off' && q.entity_ids.includes('switch.plug')));
  assert.ok(offs.some((q) => q.service === 'light.turn_off' && q.entity_ids.includes('light.dumb')));
  assert.deepEqual(by('light.rgb').find((q) => q.t === 10).data, { transition: 0.3 });
  assert.deepEqual(by('light.dumb').find((q) => q.t === 10).data, {});
});

test('pair fixture: one cue per plug, chosen by color', () => {
  const show = baseShow({ out: 10 });
  const p = addFixture(show, { kind: 'pair', entity: null, entityA: 'switch.pink', entityB: 'light.blue', leadMs: 0 });
  addTrack(show, { type: 'fixture', id: p.id }, [
    hold('a', 0, 3, { color: show.reveal.a.color }),
    hold('b', 3, 3, { color: show.reveal.b.color }),
    hold('w', 6, 4, { color: '#FFFFFF' }),
  ]);
  const cues = compile(show).segments[0].cues;
  const pick = (t) => cues.filter((q) => q.t === t).map((q) => `${q.service} ${q.entity_ids.join()}`).sort();
  assert.deepEqual(pick(0), ['light.turn_off light.blue', 'switch.turn_on switch.pink']);
  assert.deepEqual(pick(3), ['light.turn_on light.blue', 'switch.turn_off switch.pink']);
  // blue is already on from t=3, so only the pink plug needs a cue
  assert.deepEqual(pick(6), ['switch.turn_on switch.pink']);
  assert.deepEqual(compile(show).lights.sort(), ['light.blue', 'switch.pink']);
});

test('reveal cues for an rgb light carry reveal and no color', () => {
  const show = baseShow({ out: 20 });
  const f = addFixture(show, { leadMs: 100 });
  addTrack(show, { type: 'fixture', id: f.id }, [{ id: 'r', start: 10, dur: 10, effect: 'reveal', brightness: 1 }]);
  const cues = compile(show).segments[0].cues;
  assert.equal(cues.length, 1);
  assert.deepEqual(cues[0], {
    t: 9.9, service: 'light.turn_on', entity_ids: [f.entity], data: { brightness: 255, transition: 0 }, reveal: { kind: 'rgb' },
  });
});

test('reveal on a pair fixture is a single cue with empty entity_ids', () => {
  const show = baseShow({ out: 20 });
  const p = addFixture(show, { kind: 'pair', entity: null, entityA: 'switch.a', entityB: 'switch.b', leadMs: 0 });
  addTrack(show, { type: 'fixture', id: p.id }, [{ id: 'r', start: 10, dur: 10, effect: 'reveal', brightness: 1 }]);
  const cues = compile(show).segments[0].cues;
  assert.equal(cues.length, 1);
  assert.deepEqual(cues[0], {
    t: 10, service: 'switch.turn_on', entity_ids: [], data: {}, reveal: { kind: 'pair', a: 'switch.a', b: 'switch.b' },
  });
});

test('a hold in $reveal also becomes a reveal cue; white and switch get plain on cues', () => {
  const show = baseShow({ out: 10 });
  const w = addFixture(show, { kind: 'white', entity: 'light.w', leadMs: 0 });
  const s = addFixture(show, { kind: 'switch', entity: 'switch.s', leadMs: 0 });
  const g = addGroup(show, [w, s]);
  addTrack(show, { type: 'group', id: g.id }, [{ id: 'r', start: 0, dur: 10, effect: 'hold', color: '$reveal', brightness: 1 }]);
  const cues = compile(show).segments[0].cues;
  assert.ok(cues.every((q) => !q.reveal));
  assert.equal(cues.length, 2);
});

test('health: perSecond counts entities, peak, and warnings', () => {
  const show = baseShow({ out: 10 });
  const fs = [];
  for (let i = 0; i < 12; i++) fs.push(addFixture(show, { leadMs: 0, entity: `light.m${i}` }));
  const g = addGroup(show, fs);
  addTrack(show, { type: 'group', id: g.id }, [hold('a', 2, 1), hold('b', 5.2, 1, { color: '#00FF00' })]);
  const h = compile(show).health;
  assert.equal(h.perSecond.length, 10);
  assert.equal(h.perSecond[2], 12);
  assert.equal(h.perSecond[3], 12); // off at 3
  assert.equal(h.perSecond[5], 12);
  assert.equal(h.perSecond[0], 0);
  assert.equal(h.peak, 12);
  assert.equal(h.peakAt, 2);
  const busy = h.warnings.filter((w) => w.level === 'warn');
  assert.equal(busy.length, 4);
  assert.equal(busy[0].t, 2);
  assert.match(busy[0].message, /12 commands/);
});

test('health: degraded effects and unlinked lights give warnings', () => {
  const show = baseShow({ out: 20 });
  const slow = addFixture(show, { speed: 'slow', name: 'Tree' });
  const bad = addFixture(show, { entity: null, name: 'Ghost' });
  addTrack(show, { type: 'fixture', id: slow.id }, [{ id: 'p', start: 0, dur: 10, effect: 'pulse', color: '#FF0000', brightness: 1, brightness2: 0.2, every: 1 }]);
  addTrack(show, { type: 'fixture', id: bad.id }, [hold('x', 0, 5)]);
  const c = compile(show);
  const w = c.health.warnings;
  assert.ok(w.some((x) => x.level === 'warn' && x.fixtureId === slow.id && /too fast for a slow light/.test(x.message)));
  assert.ok(w.some((x) => x.level === 'error' && x.fixtureId === bad.id && /Ghost/.test(x.message)));
  assert.deepEqual(c.lights, [slow.entity]);
  assert.equal(w.filter((x) => x.fixtureId === slow.id).length, 1);
});

test('compile is deterministic and does not mutate the show', () => {
  const show = baseShow({ out: 30 });
  const f = addFixture(show, { speed: 'fast' });
  addTrack(show, { type: 'fixture', id: f.id }, [
    { id: 'tw', start: 0, dur: 10, effect: 'twinkle', color: '#FFE3B3', brightness: 0.9, brightness2: 0.3, every: 1 },
    { id: 'pl', start: 10, dur: 10, effect: 'pulse', color: '#FF0000', brightness: 1, brightness2: 0.2, every: 1 },
  ]);
  const before = JSON.stringify(show);
  const a = compile(show);
  const b = compile(show);
  assert.deepEqual(a, b);
  assert.equal(JSON.stringify(show), before);
});

// ------------------------------------------------------------------- fuzz

function randomShow(seed) {
  const r = rng(seed);
  const pick = (arr) => arr[Math.floor(r() * arr.length)];
  const show = baseShow();
  show.segments = [];
  const nSeg = Math.floor(r() * 3);
  for (let i = 0; i < nSeg; i++) {
    const inT = Math.floor(r() * 20);
    show.segments.push(newSegment({
      id: `sg${i}`, uri: `u${i}`, trackDuration: 120, in: inT, out: inT + 5 + Math.floor(r() * 40),
      bpm: 60 + Math.floor(r() * 120), beatOffset: r() * 2, beatsPerBar: pick([3, 4]), gapLook: pick(['blackout', 'hold']),
    }));
  }
  const total = showDuration(show);
  const kinds = ['rgb', 'rgb', 'white', 'switch', 'pair'];
  const nFix = 1 + Math.floor(r() * 6);
  const fixtures = [];
  for (let i = 0; i < nFix; i++) {
    const kind = pick(kinds);
    const speed = pick(Object.keys(SPEEDS));
    const sw = r() < 0.5 ? 'switch' : 'light';
    fixtures.push(addFixture(show, {
      kind,
      speed,
      leadMs: Math.floor(r() * 600),
      entity: r() < 0.05 || kind === 'pair' ? null : `${kind === 'switch' ? sw : 'light'}.f${seed}_${i}`,
      entityA: kind === 'pair' ? `${sw}.a${seed}_${i}` : null,
      entityB: kind === 'pair' ? `light.b${seed}_${i}` : null,
    }));
  }
  if (fixtures.length > 1 && r() < 0.7) addGroup(show, fixtures.filter(() => r() < 0.7));
  const targets = [
    ...fixtures.map((f) => ({ type: 'fixture', id: f.id })),
    ...show.groups.map((g) => ({ type: 'group', id: g.id })),
  ];
  const effects = ['hold', 'fade', 'pulse', 'twinkle', 'chase', 'blackout', 'reveal'];
  const colors = ['#FF6FB1', '#58B6FF', '#FFE3B3', '#00FF00', '$reveal', '#000000'];
  for (const target of targets) {
    if (r() < 0.2) continue;
    const clips = [];
    let t = r() * 5;
    while (t < total + 5 && clips.length < 8) {
      const dur = 0.1 + r() * 12;
      clips.push({
        id: `c${seed}_${clips.length}_${target.id}`, start: t, dur, effect: pick(effects), color: pick(colors), color2: pick(colors),
        brightness: r(), brightness2: r(), every: pick([0.25, 0.5, 1, 2, 4]),
      });
      t += dur + (r() < 0.4 ? r() * 4 : 0);
    }
    addTrack(show, target, clips);
  }
  return show;
}

test('fuzz: 200 random shows compile cleanly', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const show = randomShow(seed);
    let c;
    assert.doesNotThrow(() => { c = compile(show); }, `seed ${seed}`);
    assert.equal(c.segments.length, show.segments.length);
    assert.equal(c.health.perSecond.length, Math.ceil(c.duration));
    for (const seg of c.segments) {
      let prevT = -1;
      const byEntity = new Map();
      for (const cue of seg.cues) {
        const where = `seed ${seed} seg ${seg.id} t=${cue.t}`;
        assert.ok(cue.t >= 0 && Number.isFinite(cue.t), where);
        assert.ok(cue.t <= seg.dur + 1e-6, `${where} beyond segment`);
        assert.ok(cue.t >= prevT, `${where} unsorted`);
        prevT = cue.t;
        assert.ok(VALID.has(cue.service), where);
        assert.ok(Array.isArray(cue.entity_ids), where);
        if (cue.reveal?.kind === 'pair') {
          assert.equal(cue.entity_ids.length, 0, where);
        } else {
          assert.ok(cue.entity_ids.length >= 1, where);
        }
        if (cue.service.endsWith('turn_on') && cue.data.brightness !== undefined) {
          assert.ok(Number.isInteger(cue.data.brightness) && cue.data.brightness >= 1 && cue.data.brightness <= 255, where);
        }
        if (cue.data.rgb_color) {
          assert.equal(cue.data.rgb_color.length, 3, where);
          assert.ok(cue.data.rgb_color.every((v) => Number.isInteger(v) && v >= 0 && v <= 255), where);
        }
        const ents = cue.reveal?.kind === 'pair' ? [cue.reveal.a, cue.reveal.b] : cue.entity_ids;
        for (const e of ents) {
          const list = byEntity.get(e) || [];
          for (const o of list) {
            if (JSON.stringify(o.data) !== JSON.stringify(cue.data) || o.service !== cue.service) {
              assert.ok(Math.abs(o.t - cue.t) * 1000 >= 5 - 1e-6, `${where} too close to ${o.t} on ${e}`);
            }
          }
          list.push(cue);
          byEntity.set(e, list);
        }
      }
    }
  }
});
