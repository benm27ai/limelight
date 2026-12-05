import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../core/model.js';
import * as T from '../core/time.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} is not within ${eps} of ${b}`);

/** Song 1: 0..10 at 120 bpm, downbeat at 0. Song 2: 5..15 of a 60 bpm song, downbeat at 1. Show is 20 s. */
function twoSongs() {
  const s = M.newShow('Two');
  s.segments = [
    M.newSegment({ trackDuration: 100, in: 0, out: 10, bpm: 120, beatOffset: 0, beatsPerBar: 4 }),
    M.newSegment({ trackDuration: 100, in: 5, out: 15, bpm: 60, beatOffset: 1, beatsPerBar: 4 }),
  ];
  return s;
}

function oneSong(extra = {}) {
  const s = M.newShow('One');
  s.segments = [M.newSegment({ trackDuration: 60, in: 0, out: 60, bpm: 120, beatOffset: 0.25, beatsPerBar: 4, ...extra })];
  return s;
}

test('beatDur', () => {
  assert.equal(T.beatDur({ bpm: 120 }), 0.5);
  assert.equal(T.beatDur({ bpm: 0 }), 0.5);
});

test('beatTimesInRange: every beat in one song', () => {
  const s = oneSong();
  const got = T.beatTimesInRange(s, 0, 2, 1);
  assert.deepEqual(got.map((x) => Math.round(x * 1000) / 1000), [0.25, 0.75, 1.25, 1.75]);
});

test('beatTimesInRange: range is half open', () => {
  const s = oneSong({ beatOffset: 0 });
  assert.deepEqual(T.beatTimesInRange(s, 0.5, 1.5, 1), [0.5, 1]);
  assert.deepEqual(T.beatTimesInRange(s, 1, 1, 1), []);
  assert.deepEqual(T.beatTimesInRange(s, 2, 1, 1), []);
});

test('beatTimesInRange: every 0.5 gives eighth notes', () => {
  const s = oneSong({ beatOffset: 0 });
  const got = T.beatTimesInRange(s, 0, 1, 0.5);
  assert.deepEqual(got, [0, 0.25, 0.5, 0.75]);
});

test('beatTimesInRange: every 2 lands on beats 1 and 3 of the bar', () => {
  const s = oneSong({ beatOffset: 0 });
  const got = T.beatTimesInRange(s, 0, 4, 2);
  assert.deepEqual(got, [0, 1, 2, 3]);
  // bar lines are every 2 s, so beats 1 and 3 are the bar line and 1 s after
  const bars = T.gridLines(s, 0, 4).filter((g) => g.kind === 'bar').map((g) => g.t);
  assert.deepEqual(bars, [0, 2]);
});

test('beatTimesInRange: every is anchored to the downbeat, not the range start', () => {
  const s = oneSong({ beatOffset: 0 });
  assert.deepEqual(T.beatTimesInRange(s, 0.6, 3.1, 2), [1, 2, 3]);
});

test('beatTimesInRange: two songs use each song grid in show time', () => {
  const s = twoSongs();
  const got = T.beatTimesInRange(s, 8, 13, 1);
  // song 1 beats every 0.5 s until 10; song 2 starts at show 10 at track 5, beats every 1 s
  assert.deepEqual(got, [8, 8.5, 9, 9.5, 10, 11, 12]);
});

test('beatTimesInRange: two songs with every 0.5 and 2', () => {
  const s = twoSongs();
  assert.deepEqual(T.beatTimesInRange(s, 9, 12, 0.5), [9, 9.25, 9.5, 9.75, 10, 10.5, 11, 11.5]);
  assert.deepEqual(T.beatTimesInRange(s, 9, 14, 2), [9, 10, 12]);
});

test('beatTimesInRange: song 2 beats start from its in point when the anchor is earlier', () => {
  const s = twoSongs();
  // beatOffset 1 is before in=5, so beats at track 5, 6, ... = show 10, 11, ...
  const got = T.beatTimesInRange(s, 10, 12.5, 1);
  assert.deepEqual(got, [10, 11, 12]);
});

test('beatTimesInRange: nothing outside the show', () => {
  const s = twoSongs();
  assert.deepEqual(T.beatTimesInRange(s, 20, 30, 1), []);
  assert.deepEqual(T.beatTimesInRange(s, -10, -1, 1), []);
  assert.deepEqual(T.beatTimesInRange(M.newShow(), 0, 10, 1), []);
});

test('snapTime: modes', () => {
  const s = oneSong({ beatOffset: 0 });
  near(T.snapTime(s, 0.6, 'beat'), 0.5);
  near(T.snapTime(s, 0.8, 'beat'), 1);
  near(T.snapTime(s, 0.9, 'bar'), 0);
  near(T.snapTime(s, 1.1, 'bar'), 2);
  near(T.snapTime(s, 1.234, 'off'), 1.234);
  near(T.snapTime(s, -3, 'beat'), 0);
  near(T.snapTime(s, 9999, 'off'), 60);
});

test('snapTime: uses the beat offset', () => {
  const s = oneSong({ beatOffset: 0.25 });
  near(T.snapTime(s, 0.9, 'beat'), 0.75);
  near(T.snapTime(s, 2.2, 'bar'), 2.25);
});

test('snapTime never crosses a jump', () => {
  const s = twoSongs();
  // just before the jump at 10: the nearest beat of song 1 is at 10, never past it
  for (const t of [9.6, 9.9, 9.999]) {
    for (const mode of ['beat', 'bar']) {
      const r = T.snapTime(s, t, mode);
      assert.ok(r <= 10 + 1e-9, `${mode} ${t} -> ${r}`);
      assert.ok(r >= 0);
    }
  }
  // just after the jump, snapping stays in song 2
  for (const t of [10.001, 10.2, 10.4]) {
    for (const mode of ['beat', 'bar']) {
      const r = T.snapTime(s, t, mode);
      assert.ok(r >= 10 - 1e-9, `${mode} ${t} -> ${r}`);
    }
  }
  // song 2 bars are 4 s long and start at the in point
  near(T.snapTime(s, 13.5, 'bar'), 14);
});

test('snapTime: bar mode is idempotent', () => {
  const s = twoSongs();
  for (let t = 0; t < 20; t += 0.37) {
    const a = T.snapTime(s, t, 'bar');
    near(T.snapTime(s, a, 'bar'), a, 1e-9);
  }
});

test('barBeatAt counts from the beat offset', () => {
  const s = oneSong({ beatOffset: 0.25 });
  assert.deepEqual(T.barBeatAt(s, 0), { bar: 1, beat: 1 });
  assert.deepEqual(T.barBeatAt(s, 0.2), { bar: 1, beat: 1 });
  assert.deepEqual(T.barBeatAt(s, 0.25), { bar: 1, beat: 1 });
  assert.deepEqual(T.barBeatAt(s, 0.8), { bar: 1, beat: 2 });
  assert.deepEqual(T.barBeatAt(s, 1.8), { bar: 1, beat: 4 });
  assert.deepEqual(T.barBeatAt(s, 2.3), { bar: 2, beat: 1 });
  assert.deepEqual(T.barBeatAt(s, 4.3), { bar: 3, beat: 1 });
});

test('barBeatAt in a later song and on an empty show', () => {
  const s = twoSongs();
  // show 12.5 -> song 2 track 7.5; beats from offset 1 at 60 bpm: floor(6.5)=6 -> bar 2, beat 3
  assert.deepEqual(T.barBeatAt(s, 12.5), { bar: 2, beat: 3 });
  assert.deepEqual(T.barBeatAt(M.newShow(), 3), { bar: 1, beat: 1 });
});

test('fmtTime', () => {
  assert.equal(T.fmtTime(0), '0:00.0');
  assert.equal(T.fmtTime(76.04), '1:16.0');
  assert.equal(T.fmtTime(59.96), '1:00.0');
  assert.equal(T.fmtTime(5.25, 2), '0:05.25');
  assert.equal(T.fmtTime(125, 0), '2:05');
  assert.equal(T.fmtTime(-3), '0:00.0');
  assert.equal(T.fmtTime(NaN), '0:00.0');
});

test('fmtClock', () => {
  assert.equal(T.fmtClock(192), '3:12');
  assert.equal(T.fmtClock(59.9), '0:59');
  assert.equal(T.fmtClock(undefined), '0:00');
});

test('parseTime', () => {
  assert.equal(T.parseTime('1:16.5'), 76.5);
  assert.equal(T.parseTime('0:05'), 5);
  assert.equal(T.parseTime(' 90 '), 90);
  assert.equal(T.parseTime('12.5'), 12.5);
  assert.ok(Number.isNaN(T.parseTime('')));
  assert.ok(Number.isNaN(T.parseTime('abc')));
  assert.ok(Number.isNaN(T.parseTime('1:xx')));
});

test('fmtTime and parseTime round trip', () => {
  for (let tenths = 0; tenths <= 7300; tenths += 7) {
    const t = tenths / 10;
    const back = T.parseTime(T.fmtTime(t));
    near(back, t, 1e-9);
  }
  for (let hundredths = 0; hundredths <= 20000; hundredths += 13) {
    const t = hundredths / 100;
    near(T.parseTime(T.fmtTime(t, 2)), t, 1e-9);
  }
  for (const t of [0, 59.95, 59.99, 119.95, 3599.9]) {
    near(T.parseTime(T.fmtTime(t)), Math.round(t * 10) / 10, 1e-9);
  }
});

test('sectionsInShowTime: lays sections out in show time', () => {
  const s = oneSong();
  s.segments[0].sections = [{ t: 0, name: 'Intro' }, { t: 20, name: 'Drop' }, { t: 40, name: 'Outro' }];
  const got = T.sectionsInShowTime(s);
  assert.deepEqual(got.map((x) => [x.t0, x.t1, x.name, x.segIndex]), [
    [0, 20, 'Intro', 0], [20, 40, 'Drop', 0], [40, 60, 'Outro', 0],
  ]);
});

test('sectionsInShowTime: clips to in and out and shifts into show time', () => {
  const s = twoSongs();
  s.segments[0].sections = [{ t: 0, name: 'A' }, { t: 4, name: 'B' }, { t: 30, name: 'C' }];
  s.segments[1].sections = [{ t: 0, name: 'X' }, { t: 8, name: 'Y' }, { t: 12, name: 'Z' }];
  const got = T.sectionsInShowTime(s).map((x) => [x.t0, x.t1, x.name]);
  assert.deepEqual(got, [[0, 4, 'A'], [4, 10, 'B'], [10, 13, 'X'], [13, 17, 'Y'], [17, 20, 'Z']]);
});

test('sectionsInShowTime: no markers gives one block per song, and a lead-in is named Intro', () => {
  const s = twoSongs();
  s.segments[0].title = 'First';
  const blocks = T.sectionsInShowTime(s);
  assert.deepEqual(blocks.map((b) => [b.t0, b.t1, b.name]), [[0, 10, 'First'], [10, 20, 'Song 2']]);
  s.segments[0].sections = [{ t: 4, name: 'Verse' }];
  const lead = T.sectionsInShowTime(s).filter((b) => b.segIndex === 0);
  assert.deepEqual(lead.map((b) => [b.t0, b.t1, b.name]), [[0, 4, 'Intro'], [4, 10, 'Verse']]);
  assert.deepEqual(T.sectionsInShowTime(M.newShow()), []);
});

test('sectionAt', () => {
  const s = oneSong();
  s.segments[0].sections = [{ t: 0, name: 'Intro' }, { t: 30, name: 'Drop' }];
  assert.equal(T.sectionAt(s, 10), 'Intro');
  assert.equal(T.sectionAt(s, 30), 'Drop');
  assert.equal(T.sectionAt(s, 100), '');
});

test('gridLines marks bars and beats with bar numbers', () => {
  const s = oneSong({ beatOffset: 0 });
  const g = T.gridLines(s, 0, 4.5);
  assert.deepEqual(g.map((x) => x.kind).join(''), ['bar', 'beat', 'beat', 'beat', 'bar', 'beat', 'beat', 'beat', 'bar'].join(''));
  assert.deepEqual(g.filter((x) => x.kind === 'bar').map((x) => [x.t, x.bar]), [[0, 1], [2, 2], [4, 3]]);
  assert.equal(g[1].bar, 1);
  assert.equal(g[5].bar, 2);
});

test('gridLines across two songs, each on its own grid', () => {
  const s = twoSongs();
  const g = T.gridLines(s, 8, 14);
  assert.deepEqual(g.map((x) => x.t), [8, 8.5, 9, 9.5, 10, 11, 12, 13]);
  const bars = g.filter((x) => x.kind === 'bar').map((x) => x.t);
  // song 1: bars every 2 s. song 2: grid anchored at track 1, bars every 4 s -> track 5 = show 10
  assert.deepEqual(bars, [8, 10, 14].filter((t) => t < 14));
});

test('gridLines before the beat offset uses earlier bar numbers', () => {
  const s = oneSong({ beatOffset: 1 });
  const g = T.gridLines(s, 0, 1.2);
  assert.deepEqual(g.map((x) => x.t), [0, 0.5, 1]);
  assert.equal(g[0].kind, 'beat');
  assert.equal(g[2].kind, 'bar');
});

test('gridLines and beatTimesInRange agree on beats', () => {
  const s = twoSongs();
  assert.deepEqual(T.gridLines(s, 0, 20).map((x) => x.t), T.beatTimesInRange(s, 0, 20, 1));
});

test('jumpTimes', () => {
  assert.deepEqual(T.jumpTimes(twoSongs()), [10]);
  assert.deepEqual(T.jumpTimes(oneSong()), []);
});
