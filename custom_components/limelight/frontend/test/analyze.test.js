import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../core/analyze.js';

function beatErr(got, want, bpm) {
  const beat = 60 / bpm;
  let d = (((got - want) % beat) + beat) % beat;
  if (d > beat / 2) d -= beat;
  return Math.abs(d);
}

test('estimateTempo finds tempo and beat phase on click tracks', () => {
  for (const bpm of [80, 96, 120, 128, 150]) {
    for (const offset of [0.25, 0.1, 0.6]) {
      const samples = A.synthSamples(60, bpm, offset, 1);
      const env = A.onsetEnvelope(samples, 8000, 100);
      const r = A.estimateTempo(env, 100);
      assert.ok(Math.abs(r.bpm - bpm) < 1, `bpm ${bpm}: got ${r.bpm}`);
      assert.ok(beatErr(r.beatOffset, offset, bpm) < 0.04, `offset ${offset} at ${bpm}: got ${r.beatOffset}`);
      assert.ok(r.confidence > 0.5 && r.confidence <= 1, `confidence ${r.confidence}`);
    }
  }
});

test('estimateTempo works at 44.1 kHz and for different seeds', () => {
  const r = A.estimateTempo(A.onsetEnvelope(A.synthSamples(30, 128, 0.25, 7, 44100), 44100, 100), 100);
  assert.ok(Math.abs(r.bpm - 128) < 1);
  assert.ok(beatErr(r.beatOffset, 0.25, 128) < 0.04);
});

test('estimateTempo folds into 70..160 and copes with silence and short input', () => {
  const r = A.estimateTempo(A.onsetEnvelope(A.synthSamples(60, 75, 0, 3), 8000, 100), 100);
  assert.ok(r.bpm >= 70 && r.bpm <= 160);
  const silent = A.estimateTempo(new Float32Array(6000), 100);
  assert.equal(silent.confidence, 0);
  assert.ok(silent.bpm >= 70 && silent.bpm <= 160);
  const tiny = A.estimateTempo(new Float32Array(10), 100);
  assert.equal(tiny.confidence, 0);
});

test('noise has low confidence', () => {
  const noise = new Float32Array(8000 * 30);
  let a = 12345;
  for (let i = 0; i < noise.length; i++) {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    noise[i] = (a / 4294967296 - 0.5) * 0.5;
  }
  const r = A.estimateTempo(A.onsetEnvelope(noise, 8000, 100), 100);
  assert.ok(r.confidence < 0.5, `confidence ${r.confidence}`);
});

test('peaksFromSamples is normalised and has the right length', () => {
  const s = new Float32Array(8000);
  for (let i = 0; i < s.length; i++) s[i] = Math.sin(i / 10) * (i < 4000 ? 0.2 : 0.8);
  const p = A.peaksFromSamples(s, 8000, 10);
  assert.equal(p.length, 10);
  assert.equal(Math.max(...p), 1);
  assert.ok(p[0] < p[9]);
  assert.ok(p.every((v) => v >= 0 && v <= 1));
  assert.deepEqual(A.peaksFromSamples(new Float32Array(0), 8000), []);
  assert.deepEqual(A.peaksFromSamples(new Float32Array(100), 8000, 10).every((v) => v === 0), true);
});

test('onsetEnvelope length and non-negative values', () => {
  const env = A.onsetEnvelope(A.synthSamples(10, 120, 0, 1), 8000, 100);
  assert.equal(env.length, 1000);
  assert.ok(env.every((v) => v >= 0));
  assert.equal(A.onsetEnvelope(new Float32Array(5), 8000, 100).length, 0);
});

test('energyAt is a mean over the window', () => {
  const peaks = [0, 0, 1, 1, 0.5, 0.5, 0, 0, 0, 0];
  assert.equal(A.energyAt(peaks, 10, 0.2, 0.4), 1);
  assert.equal(A.energyAt(peaks, 10, 0.4, 0.6), 0.5);
  assert.ok(Math.abs(A.energyAt(peaks, 10, 0, 1) - 0.3) < 1e-9);
  assert.equal(A.energyAt([], 10, 0, 1), 0);
  assert.equal(A.energyAt(peaks, 10, 5, 6), 0);
  assert.equal(A.energyAt(peaks, 10, 0.2, 0.2), 1);
});

test('tapTempo', () => {
  const taps = [1, 1.5, 2, 2.5, 3];
  const r = A.tapTempo(taps);
  assert.equal(Math.round(r.bpm), 120);
  assert.equal(r.beatOffset, 1);
  assert.equal(A.tapTempo([1, 1.5, 2]), null);
  assert.equal(A.tapTempo([]), null);
  assert.equal(A.tapTempo(undefined), null);
});

test('tapTempo uses the median so one slip does not matter', () => {
  const r = A.tapTempo([0, 0.5, 1.0, 1.9, 2.4, 2.9, 3.4]);
  assert.ok(Math.abs(r.bpm - 120) < 0.01);
  assert.equal(r.beatOffset, 0);
});

test('tapTempo sorts the taps', () => {
  const r = A.tapTempo([2, 0.5, 1.5, 1]);
  assert.equal(Math.round(r.bpm), 120);
  assert.equal(r.beatOffset, 0.5);
});

test('synthPeaks is deterministic, shaped and normalised', () => {
  const a = A.synthPeaks(120, 120, 5);
  const b = A.synthPeaks(120, 120, 5);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, A.synthPeaks(120, 120, 6));
  assert.equal(a.length, 1200);
  assert.ok(a.every((v) => v >= 0 && v <= 1));
  assert.ok(Math.max(...a) > 0.99);
  const intro = A.energyAt(a, 10, 0, 8);
  const drop = A.energyAt(a, 10, 60, 70);
  assert.ok(drop > intro * 2);
  assert.equal(A.synthPeaks(10, 120, 1, 20).length, 200);
});

test('synthSamples is deterministic and has the right length', () => {
  const a = A.synthSamples(5, 120, 0.25, 1);
  const b = A.synthSamples(5, 120, 0.25, 1);
  assert.equal(a.length, 40000);
  assert.ok(a instanceof Float32Array);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, A.synthSamples(5, 120, 0.25, 2));
  assert.equal(A.synthSamples(2, 120, 0, 1, 44100).length, 88200);
});

test('synthSamples gets louder in the loud part of the song', () => {
  const s = A.synthSamples(60, 120, 0.25, 1);
  const p = A.peaksFromSamples(s, 8000, 10);
  assert.ok(A.energyAt(p, 10, 0, 5) < A.energyAt(p, 10, 30, 35));
});

function checkSections(secs, bpm, offset, dur) {
  const bar = 240 / bpm;
  assert.equal(secs[0].t, 0);
  assert.ok(secs.length >= 4 && secs.length <= 9, `${secs.length} sections`);
  for (let i = 1; i < secs.length; i++) {
    assert.ok(secs[i].t > secs[i - 1].t);
    assert.ok(secs[i].t - secs[i - 1].t >= 4 * bar - 1e-6, 'section shorter than 4 bars');
    const bars = (secs[i].t - offset) / bar;
    assert.ok(Math.abs(bars - Math.round(bars)) < 1e-6, `section ${i} is not on a bar line`);
  }
  assert.ok(dur - secs[secs.length - 1].t >= 4 * bar - 1e-6, 'last section shorter than 4 bars');
  const allowed = ['Intro', 'Verse', 'Build', 'Drop', 'Breakdown', 'Outro'];
  assert.ok(secs.every((s) => allowed.includes(s.name)));
}

test('findSections on a synthetic song', () => {
  for (const [dur, bpm, off] of [[180, 120, 0], [200, 128, 0.3], [150, 100, 0.5], [240, 140, 0.1]]) {
    const peaks = A.synthPeaks(dur, bpm, 3);
    const secs = A.findSections(peaks, 10, bpm, off);
    checkSections(secs, bpm, off, dur);
    assert.equal(secs[0].name, 'Intro');
    assert.equal(secs[secs.length - 1].name, 'Outro');
    assert.ok(secs.some((s) => s.name === 'Drop'));
    const best = secs
      .map((s, i) => ({ name: s.name, e: A.energyAt(peaks, 10, s.t, i + 1 < secs.length ? secs[i + 1].t : dur) }))
      .sort((p, q) => q.e - p.e)[0];
    assert.equal(best.name, 'Drop');
  }
});

test('findSections handles odd input', () => {
  assert.deepEqual(A.findSections([], 10, 120, 0).map((s) => s.t), [0]);
  const flat = new Array(1800).fill(0.5);
  const secs = A.findSections(flat, 10, 120, 0);
  assert.equal(secs[0].t, 0);
  assert.ok(secs.length >= 4 && secs.length <= 9);
  const short = A.findSections(new Array(100).fill(0.5), 10, 120, 0);
  assert.equal(short[0].t, 0);
  assert.ok(short.length >= 1);
  assert.deepEqual(A.findSections(flat, 10, 120, 0), A.findSections(flat, 10, 120, 0));
});

test('analyzeSamples puts it all together fast enough', () => {
  const sr = 44100;
  const samples = A.synthSamples(240, 128, 0.3, 2, sr);
  const t = performance.now();
  const r = A.analyzeSamples(samples, sr);
  const ms = performance.now() - t;
  assert.ok(ms < 500, `${ms} ms`);
  assert.ok(Math.abs(r.duration - 240) < 0.01);
  assert.equal(r.peaksPerSec, 10);
  assert.equal(r.peaks.length, 2400);
  assert.ok(Math.abs(r.bpm - 128) < 1);
  assert.ok(beatErr(r.beatOffset, 0.3, 128) < 0.04);
  assert.ok(r.confidence > 0.5);
  assert.equal(r.sections[0].t, 0);
  assert.ok(r.sections.length >= 3);
});

test('analyzeSamples on a short, quiet or empty input does not throw', () => {
  assert.doesNotThrow(() => A.analyzeSamples(new Float32Array(0), 44100));
  const r = A.analyzeSamples(new Float32Array(44100 * 5), 44100);
  assert.equal(r.sections[0].t, 0);
});

test('analysis does not use Math.random', () => {
  const real = Math.random;
  Math.random = () => { throw new Error('Math.random called'); };
  try {
    const s = A.synthSamples(20, 120, 0.25, 1);
    A.analyzeSamples(s, 8000);
    A.synthPeaks(20, 120, 1);
  } finally {
    Math.random = real;
  }
});
