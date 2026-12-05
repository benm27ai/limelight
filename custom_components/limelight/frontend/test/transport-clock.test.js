// The preview playhead against <audio> clocks that misbehave the way browsers do: updating only a
// few times a second, guessing ahead and then correcting (Safari), or drifting. The playhead must
// never jump or go backwards while playing, and must stay with the song.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../app/store.js';
import { baseShow } from './fixtures.js';

const FRAME = 1000 / 60;
const DT = FRAME / 1000;
const SLEW = 0.06; // must match app/audio.js
const SLEW_FAST = 0.25;

/**
 * @param {object} o
 * @param {number} o.startLatency  seconds between play() and the sound starting
 * @param {(pos:number, elapsed:number)=>number} o.reading  what currentTime says, given the true
 *   position and the seconds since the sound started
 */
function setup({ startLatency = 0.3, reading = (pos) => pos, stallAt = Infinity, stalledFor = 0 } = {}) {
  let nowMs = 1000;
  let frames = [];
  const audio = {
    playing: false, startPos: 0, startedAt: 0,
    elapsed() { return this.playing ? (nowMs - this.startedAt) / 1000 - startLatency : 0; },
    truePos() {
      const ran = this.elapsed();
      if (ran <= 0) return this.startPos;
      const stall = ran > stallAt ? Math.min(ran - stallAt, stalledFor) : 0;
      return this.startPos + ran - stall;
    },
  };
  class FakeAudio {
    constructor() { this.paused = true; this.seeking = false; this.ended = false; this.readyState = 4; this.preload = ''; }
    set src(v) { this._src = v; }
    get src() { return this._src; }
    addEventListener(type, fn) { if (type === 'loadedmetadata') fn(); }
    get currentTime() {
      const ran = audio.elapsed();
      return ran <= 0 ? audio.startPos : audio.startPos + reading(audio.truePos() - audio.startPos, ran);
    }
    set currentTime(v) { audio.startPos = v; audio.startedAt = nowMs; }
    play() { this.paused = false; audio.playing = true; audio.startedAt = nowMs; return Promise.resolve(); }
    pause() { this.paused = true; audio.playing = false; }
    removeAttribute() {}
    load() {}
  }
  globalThis.window = {
    addEventListener() {}, removeEventListener() {},
    OfflineAudioContext: class {
      decodeAudioData(_b, ok) { ok({ length: 1, numberOfChannels: 1, sampleRate: 8000, duration: 60, getChannelData: () => new Float32Array(1) }); }
    },
  };
  globalThis.Audio = FakeAudio;
  globalThis.URL.createObjectURL = () => 'blob:song';
  globalThis.URL.revokeObjectURL = () => {};
  globalThis.performance = { now: () => nowMs };
  globalThis.requestAnimationFrame = (cb) => { frames.push(cb); return frames.length; };
  globalThis.cancelAnimationFrame = () => {};
  const tick = () => { nowMs += FRAME; const due = frames; frames = []; for (const cb of due) cb(nowMs); };
  return { audio, tick };
}

async function run(env, from, seconds) {
  const show = baseShow();
  const store = createStore({ show });
  const { createTransport } = await import(`../app/audio.js?${Math.random()}`);
  const transport = createTransport(store);
  await transport.loadFile(show.segments[0].id, { arrayBuffer: async () => new ArrayBuffer(8) });
  transport.seek(from);
  transport.play();
  const log = [];
  for (let i = 0; i < 60 * seconds; i++) {
    env.tick();
    log.push({ t: store.get().t, sound: env.audio.truePos() });
  }
  transport.destroy();
  return log;
}

/** Every frame moves forward at between (1 - slew) and (1 + slew) of real speed. */
function assertGlides(log, from, to = log.length, slew = SLEW) {
  for (let i = from; i < to; i++) {
    const step = log[i].t - log[i - 1].t;
    assert.ok(step >= DT * (1 - slew) - 1e-9 && step <= DT * (1 + slew) + 1e-9,
      `frame ${i} moved ${step.toFixed(4)} s (a ${step < 0 ? 'backward step' : step === 0 ? 'freeze' : 'jump'})`);
  }
}

function assertWithSound(log, from, within) {
  for (let i = from; i < log.length; i++) {
    const off = log[i].t - log[i].sound;
    assert.ok(Math.abs(off) <= within, `frame ${i}: playhead ${off.toFixed(3)} s off the sound`);
  }
}

const firstMove = (log) => log.findIndex((x, i) => i > 0 && x.t > log[0].t);

test('holds until the sound starts, then glides with a clock that updates 4 times a second', async () => {
  const env = setup({ startLatency: 0.3, reading: (pos) => Math.floor(pos / 0.25) * 0.25 });
  const log = await run(env, 10, 8);
  assert.equal(log[5].t, 10);
  const start = firstMove(log);
  assert.ok(start >= 0.3 * 60 - 2, `started after ${start} frames`);
  assertGlides(log, start + 1);
  assertWithSound(log, start + 60 * 4, 0.2);
});

test('a clock that guesses ahead and corrects itself (Safari) never makes the playhead step back', async () => {
  // runs up to 0.2 s ahead over each half second, then corrects to 0.05 s behind; and every
  // 1.7 s one reading is 0.4 s ahead
  const wobble = (pos, el) => pos + ((el % 0.5) / 0.5) * 0.25 - 0.05 + ((el % 1.7) < 0.02 ? 0.4 : 0);
  const env = setup({ startLatency: 0.1, reading: wobble });
  const log = await run(env, 30, 10);
  const start = firstMove(log);
  // its very first reading is one of the spikes, so it may catch up briskly at first
  assertGlides(log, start + 1, start + 60 * 3, SLEW_FAST);
  assertGlides(log, start + 60 * 3);
  assertWithSound(log, start + 60 * 4, 0.2);
});

test('a clock that drifts a little slow is followed smoothly', async () => {
  const env = setup({ startLatency: 0.05, reading: (pos) => pos * 0.98 });
  const log = await run(env, 0, 10);
  const start = firstMove(log);
  assertGlides(log, start + 1);
  // it follows what the song's clock says, which is 2% behind the real sound
  for (let i = start + 60 * 3; i < log.length; i++) {
    assert.ok(Math.abs(log[i].t - log[i].sound * 0.98) < 0.1, `frame ${i} lost the song's clock`);
  }
});

test('after a long stall the playhead jumps back to the sound', async () => {
  const env = setup({ startLatency: 0, stallAt: 2, stalledFor: 1.5 });
  const log = await run(env, 5, 7);
  assertWithSound(log, log.length - 60, 0.15);
});

test('after a short stall the playhead glides back without jumping', async () => {
  const env = setup({ startLatency: 0, stallAt: 2, stalledFor: 0.6 });
  const log = await run(env, 5, 8);
  assertGlides(log, firstMove(log) + 1, log.length, SLEW_FAST);
  assertWithSound(log, log.length - 60, 0.15);
});
