import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../core/model.js';
import * as T from '../core/time.js';
import * as A from '../core/analyze.js';
import * as R from '../core/roughcut.js';
import { compile } from '../core/compile.js';

const EPS = 1e-6;

function song({ dur = 100, inn = 0, out = dur, bpm = 120, off = 0.25, sections = true, seed = 1, title = '' } = {}) {
  const trackDuration = dur;
  const peaks = A.synthPeaks(trackDuration, bpm, seed);
  return M.newSegment({
    trackDuration, in: inn, out, bpm, beatOffset: off, peaks, peaksPerSec: 10, title,
    sections: sections ? A.findSections(peaks, 10, bpm, off) : [],
  });
}

function fixtures() {
  return [
    M.newFixture({ id: 'f_lamp', name: 'Lamp', entity: 'light.lamp', speed: 'slow' }),
    M.newFixture({ id: 'f_tree', name: 'Christmas Tree', entity: 'light.tree', speed: 'fast' }),
    M.newFixture({ id: 'f_strip', name: 'Strip', entity: 'light.strip', speed: 'steady' }),
    M.newFixture({ id: 'f_fast', name: 'Spot', entity: 'light.spot', speed: 'fast' }),
    M.newFixture({ id: 'f_pair', name: 'Plugs', kind: 'pair', entityA: 'switch.a', entityB: 'switch.b', speed: 'steady' }),
  ];
}

function makeShow({ songs = [song()], fx = fixtures(), allGroup = true, extraGroup = true } = {}) {
  const s = M.newShow('T');
  s.segments = songs;
  s.fixtures = fx;
  if (allGroup) s.groups.push(M.newGroup({ id: 'g_all', name: 'Everything', fixtureIds: fx.map((f) => f.id) }));
  if (extraGroup && fx.length > 1) s.groups.push(M.newGroup({ id: 'g_some', name: 'Some', fixtureIds: fx.slice(0, 2).map((f) => f.id) }));
  s.palette = ['#FF6FB1', '#58B6FF', '#FFE3B3', '#FFC64A'];
  return s;
}

const SCENARIOS = {
  'one song': () => makeShow(),
  'one song, no all-fixtures group': () => makeShow({ allGroup: false }),
  'three songs with jumps': () => makeShow({
    songs: [
      song({ dur: 80, inn: 0, out: 60, bpm: 120, off: 0.25, title: 'A' }),
      song({ dur: 150, inn: 13.3, out: 83.3, bpm: 128, off: 0.5, seed: 2, title: 'B' }),
      song({ dur: 120, inn: 0, out: 70, bpm: 96, off: 0.1, seed: 3, title: 'C' }),
    ],
  }),
  'three songs, no group': () => makeShow({
    songs: [song({ dur: 60 }), song({ dur: 70, bpm: 140, seed: 4 }), song({ dur: 90, bpm: 100, seed: 5 })],
    allGroup: false,
  }),
  'no sections, one song': () => makeShow({ songs: [song({ sections: false })] }),
  'no sections, three songs': () => makeShow({
    songs: [song({ dur: 40, sections: false }), song({ dur: 45, bpm: 130, sections: false }), song({ dur: 50, bpm: 90, sections: false })],
  }),
  'no peaks': () => {
    const s = makeShow({ songs: [song({ dur: 90 })] });
    s.segments[0].peaks = [];
    return s;
  },
  'all slow': () => makeShow({ fx: fixtures().map((f) => ({ ...f, speed: 'slow' })) }),
  'all steady': () => makeShow({ fx: fixtures().map((f) => ({ ...f, speed: 'steady' })) }),
  'one light': () => makeShow({ fx: [fixtures()[2]] }),
  'short song': () => makeShow({ songs: [song({ dur: 20 })] }),
};

function segEdges(show) {
  return [0, ...T.jumpTimes(show), M.showDuration(show)];
}

const onBarOrEdge = (show, t) =>
  segEdges(show).some((e) => Math.abs(e - t) < EPS) || Math.abs(T.snapTime(show, t, 'bar') - t) < EPS;

const REVEAL_OK_EFFECTS_SLOW = new Set(['hold', 'fade', 'blackout', 'reveal']);

function allowedColors(show) {
  return new Set([show.reveal.a.color, show.reveal.b.color, ...show.palette, '#000000', '$reveal', ...mixesOf(show)]);
}
function mixesOf() {
  return [];
}

/** Checks that apply to every template. Returns nothing; throws on failure. */
function checkCommon(show, tracks, templateId, label) {
  const total = M.showDuration(show);
  const jumps = T.jumpTimes(show);
  assert.ok(Array.isArray(tracks), label);
  const ids = new Set();
  for (const tr of tracks) {
    assert.ok(tr.id && !ids.has(tr.id), `${label}: track id`);
    ids.add(tr.id);
    assert.ok(['fixture', 'group'].includes(tr.target.type), label);
    const targets = M.targetFixtureIds(show, tr.target);
    assert.ok(targets.length > 0, `${label}: target ${JSON.stringify(tr.target)} is not a real fixture or group`);
    let prevEnd = -Infinity;
    const sorted = tr.clips.slice().sort((a, b) => a.start - b.start);
    assert.deepEqual(sorted.map((c) => c.id), tr.clips.map((c) => c.id), `${label}: clips out of order`);
    for (const c of tr.clips) {
      assert.ok(!ids.has(c.id), `${label}: duplicate clip id`);
      ids.add(c.id);
      const end = c.start + c.dur;
      assert.ok(c.dur > 0, `${label}: dur`);
      assert.ok(c.start >= -EPS && end <= total + EPS, `${label}: clip ${c.start}..${end} outside show 0..${total}`);
      assert.ok(c.start >= prevEnd - EPS, `${label}: overlap at ${c.start} (previous ended ${prevEnd})`);
      prevEnd = end;
      assert.ok(onBarOrEdge(show, c.start), `${label}: start ${c.start} is not on a bar line`);
      assert.ok(onBarOrEdge(show, end), `${label}: end ${end} is not on a bar line`);
      for (const j of jumps) assert.ok(!(c.start < j - EPS && end > j + EPS), `${label}: clip ${c.start}..${end} crosses jump ${j}`);
      assert.ok(M.EFFECTS.some((e) => e.id === c.effect), `${label}: effect ${c.effect}`);
      assert.ok(c.brightness >= 0 && c.brightness <= 1 && c.brightness2 >= 0 && c.brightness2 <= 1, `${label}: brightness`);
      assert.ok(c.every >= 0.5, `${label}: every`);
      for (const fid of targets) {
        const fx = M.fixtureById(show, fid);
        if (fx.speed === 'slow') assert.ok(REVEAL_OK_EFFECTS_SLOW.has(c.effect), `${label}: ${c.effect} on slow light ${fx.name}`);
        if (fx.speed === 'steady') assert.ok(c.every >= 1, `${label}: every ${c.every} on steady light ${fx.name}`);
      }
      if (templateId !== 'reveal') {
        assert.ok(c.effect !== 'reveal' && c.color !== '$reveal' && c.color2 !== '$reveal', `${label}: reveal in ${templateId}`);
      } else if (c.effect !== 'reveal') {
        assert.ok(c.color !== '$reveal' && c.color2 !== '$reveal', `${label}: $reveal outside the final section`);
      }
      for (const col of [c.color, c.color2]) assert.match(col, /^(#[0-9A-Fa-f]{6}|\$reveal)$/);
    }
  }
}

function clipsCovering(show, tracks, fixtureId) {
  const out = [];
  for (const tr of tracks) if (M.targetFixtureIds(show, tr.target).includes(fixtureId)) out.push(...tr.clips.map((c) => ({ c, tr })));
  return out;
}

for (const templateId of ['reveal', 'party', 'slowbuild', 'blank']) {
  for (const [name, make] of Object.entries(SCENARIOS)) {
    test(`${templateId}: ${name}`, () => {
      const show = make();
      const before = structuredClone(show);
      const tracks = R.generate(show, templateId);
      assert.deepEqual(show, before, 'show was mutated');
      assert.deepEqual(R.generate(show, templateId), tracks, 'not deterministic');
      checkCommon(show, tracks, templateId, `${templateId}/${name}`);
      if (templateId === 'blank') {
        assert.equal(tracks.length, show.fixtures.length);
        assert.ok(tracks.every((t) => t.target.type === 'fixture' && t.clips.length === 0));
      } else {
        for (const f of show.fixtures) {
          assert.ok(clipsCovering(show, tracks, f.id).length > 0, `${f.name} has nothing to do`);
        }
      }
      const rows = R.describe(show, templateId);
      assert.ok(rows.length > 0);
      for (const r of rows) {
        assert.ok(r.t1 > r.t0);
        assert.ok(r.energy >= 0 && r.energy <= 1);
        assert.ok(Array.isArray(r.colors));
        assert.match(r.text, /^[A-Z].*[.!]$/);
        assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(r.text));
      }
      assert.equal(rows[0].t0, 0);
      assert.ok(Math.abs(rows[rows.length - 1].t1 - M.showDuration(show)) < EPS);
      for (let i = 1; i < rows.length; i++) assert.ok(Math.abs(rows[i].t0 - rows[i - 1].t1) < EPS);
    });
  }
}

test('empty cases return []', () => {
  const noFixtures = makeShow({ fx: [] });
  const noSongs = makeShow({ songs: [] });
  const zero = makeShow({ songs: [song({ dur: 50, inn: 10, out: 10 })] });
  for (const t of ['reveal', 'party', 'slowbuild', 'blank']) {
    assert.deepEqual(R.generate(noFixtures, t), []);
    assert.deepEqual(R.generate(noSongs, t), []);
    assert.deepEqual(R.generate(zero, t), []);
    assert.deepEqual(R.describe(noFixtures, t), []);
    assert.deepEqual(R.describe(noSongs, t), []);
  }
  assert.deepEqual(R.generate(makeShow(), 'nonsense'), []);
});

test('TEMPLATES lists the four stories', () => {
  assert.deepEqual(R.TEMPLATES.map((t) => t.id), ['reveal', 'party', 'slowbuild', 'blank']);
  for (const t of R.TEMPLATES) assert.ok(t.name && t.blurb);
});

// ---------------------------------------------------------------- reveal

function finaleOf(show) {
  const secs = R.describe(show, 'reveal');
  return secs[secs.length - 1];
}

for (const [name, make] of Object.entries(SCENARIOS)) {
  test(`reveal moments: ${name}`, () => {
    const show = make();
    if (name === 'short song') return;
    const tracks = R.generate(show, 'reveal');
    const fin = finaleOf(show);
    const F = fin.t0;
    const probe = F > EPS ? F - 1e-4 : F;
    const loc = M.locate(show, probe);
    const bar = T.beatDur(loc.segment) * (loc.segment.beatsPerBar || 4);
    const segF = M.locate(show, F).segment;
    const barF = T.beatDur(segF) * (segF.beatsPerBar || 4);
    const dStart = Math.max(loc.showStart, F - 4 * bar);
    const tree = show.fixtures.find((f) => /tree/i.test(f.name)) || show.fixtures[0];

    for (const f of show.fixtures) {
      const covering = clipsCovering(show, tracks, f.id);
      // dark: every clip overlapping the 4 bars before the finale is a blackout
      for (const { c } of covering) {
        const end = c.start + c.dur;
        if (end > dStart + 0.01 && c.start < F - 0.01) {
          assert.equal(c.effect, 'blackout', `${f.name}: ${c.effect} at ${c.start}..${end} inside the dark stretch ${dStart}..${F}`);
        }
      }
      // and the dark stretch really is covered by blackout (or nothing), with no reveal early
      const reveals = covering.filter(({ c }) => c.effect === 'reveal');
      assert.equal(reveals.length, 1, `${f.name}: one reveal clip`);
      const rc = reveals[0].c;
      if (f.id === tree.id) {
        assert.ok(Math.abs(rc.start - F) < EPS, `tree reveal at ${rc.start}, finale at ${F}`);
      } else if (fin.t1 - F > 2.5 * barF) {
        assert.ok(Math.abs(rc.start - (F + 2 * barF)) < (Math.abs(T.snapTime(show, F, 'bar') - F) < EPS ? 1e-4 : 0.5 * barF + EPS), `${f.name} reveal at ${rc.start}, expected ${F + 2 * barF}`);
      } else {
        assert.ok(rc.start >= F - EPS);
      }
      assert.ok(Math.abs(rc.start + rc.dur - fin.t1) < EPS, 'reveal runs to the end');
      assert.equal(rc.color, '$reveal');
      assert.ok(rc.brightness > 0);
    }
    // the tree's reveal clip is on the tree's own track
    const own = tracks.find((t) => t.target.type === 'fixture' && t.target.id === tree.id);
    assert.ok(own.clips.some((c) => c.effect === 'reveal'));
  });
}

test('reveal: the tree is the fixture named tree, else the first fixture', () => {
  const show = makeShow({ fx: fixtures().map((f) => ({ ...f, name: f.name === 'Christmas Tree' ? 'Lamp 2' : f.name })) });
  const tracks = R.generate(show, 'reveal');
  const F = finaleOf(show).t0;
  const first = tracks.find((t) => t.target.id === show.fixtures[0].id);
  assert.ok(Math.abs(first.clips.find((c) => c.effect === 'reveal').start - F) < EPS);
  const other = tracks.find((t) => t.target.id === 'f_strip');
  assert.ok(other.clips.find((c) => c.effect === 'reveal').start > F);
});

test('reveal: dark stretch is four bars on a normal one-song show', () => {
  const show = makeShow({ songs: [song({ dur: 100, bpm: 120, off: 0.25 })] });
  const tracks = R.generate(show, 'reveal');
  const F = finaleOf(show).t0;
  const room = tracks.find((t) => t.target.id === 'g_all');
  const dark = room.clips.find((c) => c.effect === 'blackout');
  assert.ok(Math.abs(dark.start - (F - 8)) < EPS, `dark starts ${dark.start}, finale ${F}`);
  assert.ok(Math.abs(dark.start + dark.dur - (F + 4)) < EPS, 'dark lasts until the other lights reveal');
});

test('reveal: uses the all-fixtures group for the opening and the dark, and per-light tracks without it', () => {
  const withGroup = R.generate(makeShow(), 'reveal');
  const room = withGroup.find((t) => t.target.type === 'group');
  assert.ok(room && room.target.id === 'g_all');
  assert.ok(withGroup.filter((t) => t.target.type === 'group').length === 1);
  assert.equal(room.clips[0].name, 'Candlelight');
  assert.equal(room.clips[0].start, 0);
  assert.ok(room.clips.every((c) => c.effect === 'hold' || c.effect === 'blackout'));

  const without = R.generate(makeShow({ allGroup: false }), 'reveal');
  assert.ok(without.every((t) => t.target.type === 'fixture'));
  for (const tr of without) {
    assert.equal(tr.clips[0].start, 0);
    assert.ok(tr.clips.some((c) => c.effect === 'blackout'));
  }
});

test('reveal: a group that misses a fixture is not used as the whole room', () => {
  const show = makeShow({ allGroup: false });
  const tracks = R.generate(show, 'reveal');
  assert.ok(!tracks.some((t) => t.target.id === 'g_some'));
});

test('reveal: warm and dim at the start, bolder later', () => {
  const show = makeShow({ allGroup: false });
  const tracks = R.generate(show, 'reveal');
  const t = tracks.find((x) => x.target.id === 'f_tree');
  assert.equal(t.clips[0].effect, 'hold');
  assert.ok(t.clips[0].brightness <= 0.3);
  assert.ok(Math.max(...t.clips.map((c) => c.brightness)) > 0.8);
});

test('reveal: loud sections get pulses or chases, quiet ones holds and fades', () => {
  const show = makeShow({ allGroup: false });
  const tracks = R.generate(show, 'reveal');
  const t = tracks.find((x) => x.target.id === 'f_tree');
  assert.ok(t.clips.some((c) => c.effect === 'chase' || c.effect === 'pulse'));
  assert.ok(t.clips.some((c) => c.effect === 'hold' || c.effect === 'fade'));
  const lamp = tracks.find((x) => x.target.id === 'f_lamp');
  assert.ok(lamp.clips.every((c) => REVEAL_OK_EFFECTS_SLOW.has(c.effect)));
});

test('reveal: tease colors are the two reveal colors on different lights', () => {
  const show = makeShow({ allGroup: false });
  const tracks = R.generate(show, 'reveal');
  const used = new Set();
  for (const tr of tracks) for (const c of tr.clips) if (c.effect !== 'reveal') used.add(c.color).add(c.color2);
  assert.ok(used.has(show.reveal.a.color));
  assert.ok(used.has(show.reveal.b.color));
  const colorsOf = (id) => new Set(tracks.find((x) => x.target.id === id).clips.map((c) => c.color2));
  assert.ok(colorsOf('f_tree').has(show.reveal.a.color) || colorsOf('f_tree').has(show.reveal.b.color));
});

test('reveal: every color comes from the show', () => {
  const show = makeShow({ allGroup: false });
  const ok = allowedColors(show);
  for (const tr of R.generate(show, 'reveal')) for (const c of tr.clips) {
    assert.ok(ok.has(c.color) && ok.has(c.color2), `${c.color} ${c.color2}`);
  }
});

test('reveal: describe has the plain candlelight line and a final reveal row', () => {
  const rows = R.describe(makeShow(), 'reveal');
  assert.equal(rows[0].text, 'Candlelight. The room starts nearly dark, so the show has somewhere to go.');
  assert.deepEqual(rows[rows.length - 1].colors, ['$reveal']);
  assert.ok(rows.slice(0, -1).every((r) => !r.colors.includes('$reveal')));
  const secs = T.sectionsInShowTime(makeShow());
  assert.equal(rows.length, secs.length);
  assert.deepEqual(rows.map((r) => r.name), secs.map((s) => s.name));
});

test('reveal: rows follow the show sections', () => {
  const show = SCENARIOS['three songs with jumps']();
  const rows = R.describe(show, 'reveal');
  const secs = T.sectionsInShowTime(show);
  assert.equal(rows.length, secs.length);
  for (const r of rows) assert.ok(secs.some((s) => Math.abs(s.t0 - r.t0) < 0.5 || r.t0 > s.t0));
});

// ----------------------------------------------------------------- party

test('party: bold colors on loud sections, alternating across lights', () => {
  const show = makeShow({ allGroup: false });
  const tracks = R.generate(show, 'party');
  const rows = R.describe(show, 'party');
  const high = rows.filter((r) => r.energy >= 0.75 || r.name === 'Drop');
  assert.ok(high.length > 0);
  const firstHigh = high[0];
  const cols = tracks.map((tr) => {
    const c = tr.clips.find((x) => x.start >= firstHigh.t0 - EPS && x.start < firstHigh.t1 - EPS);
    assert.ok(c, 'a clip in the loud section');
    return c.color;
  });
  assert.ok(new Set(cols).size >= 3, `colors ${cols}`);
  assert.ok(cols.includes(show.reveal.a.color) && cols.includes(show.reveal.b.color));
  const motion = tracks.flatMap((t) => t.clips).filter((c) => c.effect === 'pulse' || c.effect === 'chase');
  assert.ok(motion.length > 0);
});

test('party: quiet sections are soft and warm', () => {
  const show = makeShow({ allGroup: false });
  const tracks = R.generate(show, 'party');
  const first = tracks[0].clips[0];
  assert.equal(first.effect, 'hold');
  assert.ok(first.brightness <= 0.4);
});

// ------------------------------------------------------------- slow build

test('slowbuild: one long climb from dim warm to full color with fades', () => {
  const show = makeShow({ songs: [song({ dur: 120 })], allGroup: false });
  const tracks = R.generate(show, 'slowbuild');
  assert.equal(tracks.length, show.fixtures.length);
  for (const tr of tracks) {
    assert.equal(tr.clips.length, 1);
    const c = tr.clips[0];
    assert.equal(c.effect, 'fade');
    assert.equal(c.start, 0);
    assert.equal(c.dur, 120);
    assert.ok(c.brightness <= 0.2);
    assert.equal(c.brightness2, 1);
  }
});

test('slowbuild: across songs the climb is continuous and stops at each jump', () => {
  const show = SCENARIOS['three songs with jumps']();
  const tracks = R.generate(show, 'slowbuild');
  const total = M.showDuration(show);
  for (const tr of tracks) {
    assert.equal(tr.clips.length, 3);
    for (let i = 1; i < tr.clips.length; i++) {
      const prev = tr.clips[i - 1];
      const c = tr.clips[i];
      assert.ok(Math.abs(prev.start + prev.dur - c.start) < EPS);
      assert.ok(Math.abs(prev.brightness2 - c.brightness) < 1e-9, 'levels match at the jump');
      assert.equal(prev.color2, c.color);
    }
    assert.equal(tr.clips[2].brightness2, 1);
    assert.ok(Math.abs(tr.clips[2].start + tr.clips[2].dur - total) < EPS);
  }
});

// ----------------------------------------------------------------- blank

test('blank: one empty track per light, in order', () => {
  const show = makeShow();
  const tracks = R.generate(show, 'blank');
  assert.deepEqual(tracks.map((t) => t.target.id), show.fixtures.map((f) => f.id));
});

test('generate returns fresh objects each call', () => {
  const show = makeShow();
  const a = R.generate(show, 'reveal');
  const b = R.generate(show, 'reveal');
  assert.notEqual(a[0], b[0]);
  assert.notEqual(a[0].clips[0], b[0].clips[0]);
});

// ---------------------------------------------------------------- budget

function sixLights() {
  const sp = ['fast', 'fast', 'fast', 'fast', 'steady', 'slow'];
  return sp.map((speed, i) => M.newFixture({ id: `s${i}`, name: i === 0 ? 'Tree' : `Light ${i}`, entity: `light.s${i}`, speed }));
}

const BUDGET_SCENARIOS = {
  ...SCENARIOS,
  'three songs, six lights': () => makeShow({
    fx: sixLights(),
    songs: [song({ dur: 80, bpm: 120 }), song({ dur: 90, bpm: 128, seed: 2 }), song({ dur: 70, bpm: 100, seed: 3 })],
  }),
  'ten fast lights': () => makeShow({
    fx: Array.from({ length: 10 }, (_, i) => M.newFixture({ id: `q${i}`, name: `Q${i}`, entity: `light.q${i}`, speed: 'fast' })),
    songs: [song({ dur: 100, bpm: 150 })],
  }),
};

for (const templateId of ['reveal', 'party', 'slowbuild', 'blank']) {
  for (const [name, make] of Object.entries(BUDGET_SCENARIOS)) {
    test(`budget: ${templateId}, ${name}`, () => {
      const show = make();
      const before = structuredClone(show);
      const tracks = R.generate(show, templateId);
      assert.deepEqual(show, before);
      checkCommon(show, tracks, templateId, `${templateId}/${name}`);
      const peak = compile({ ...show, tracks }).health.peak;
      assert.ok(peak <= 10, `peak ${peak}`);
    });
  }
}

for (const templateId of ['reveal', 'party']) {
  for (const name of ['one song, no all-fixtures group', 'three songs, six lights', 'ten fast lights']) {
    test(`budget: loud sections still move, ${templateId}, ${name}`, () => {
      const show = BUDGET_SCENARIOS[name]();
      const tracks = R.generate(show, templateId);
      const rows = R.describe(show, templateId);
      const top = rows.slice(0, templateId === 'reveal' ? -1 : rows.length).sort((a, b) => b.energy - a.energy)[0];
      const moving = tracks.flatMap((t) => t.clips).filter((c) =>
        (c.effect === 'pulse' || c.effect === 'chase') && c.start < top.t1 - EPS && c.start + c.dur > top.t0 + EPS);
      assert.ok(moving.length > 0, `no pulse or chase in ${top.name} ${top.t0}..${top.t1}`);
    });
  }
}
