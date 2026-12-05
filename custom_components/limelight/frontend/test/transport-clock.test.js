// The preview playhead against an <audio> element whose clock only updates a few times a second,
// like Safari's. The playhead must glide (no freezes, never backwards) and stay with the sound.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../app/store.js';
import { baseShow } from './fixtures.js';

const FRAME = 1000 / 60;
const STEP = 0.25; // seconds between clock updates of the fake audio element

function setup({ startLatency = 0.3 } = {}) {
  let nowMs = 1000;
  let frames = [];
  const audio = {
    playing: false, startPos: 0, startedAt: 0, stalledFor: 0, stallAt: Infinity,
    // true position of the sound, in seconds of the song
    truePos() {
      if (!this.playing) return this.startPos;
      const ran = (nowMs - this.startedAt) / 1000 - startLatency;
      if (ran <= 0) return this.startPos;
      const stall = ran > this.stallAt ? Math.min(ran - this.stallAt, this.stalledFor) : 0;
      return this.startPos + ran - stall;
    },
  };
  class FakeAudio {
    constructor() { this.paused = true; this.seeking = false; this.ended = false; this.readyState = 4; this.preload = ''; }
    set src(v) { this._src = v; }
    get src() { return this._src; }
    addEventListener(type, fn) { if (type === 'loadedmetadata') fn(); }
    get currentTime() {
      const p = audio.truePos();
      return p === audio.startPos ? p : audio.startPos + Math.floor((p - audio.startPos) / STEP) * STEP;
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
  return { audio, tick, now: () => nowMs };
}

async function playFrom(env, t) {
  const show = baseShow();
  const store = createStore({ show });
  const { createTransport } = await import(`../app/audio.js?${Math.random()}`);
  const transport = createTransport(store);
  await transport.loadFile(show.segments[0].id, { arrayBuffer: async () => new ArrayBuffer(8) });
  transport.seek(t);
  transport.play();
  return { store, transport, show };
}

test('the playhead holds until the sound starts, then glides with it', async () => {
  const env = setup({ startLatency: 0.3 });
  const { store, transport } = await playFrom(env, 10);
  const log = [];
  for (let i = 0; i < 60 * 5; i++) {
    env.tick();
    log.push({ t: store.get().t, sound: 0 + env.audio.truePos() });
  }
  transport.destroy();
  // Held at the start while the song was still starting.
  assert.equal(log[5].t, 10);
  const moving = log.findIndex((x) => x.t > 10);
  assert.ok(moving > 0.3 * 60 - 2, `started moving after ${moving} frames`);
  for (let i = moving + 1; i < log.length; i++) {
    const step = log[i].t - log[i - 1].t;
    assert.ok(step > 0, `frame ${i} froze or went back (${step})`);
    assert.ok(step < 2 * FRAME / 1000 + 0.26, `frame ${i} jumped ${step}`);
  }
  // Once settled, every frame moves at real speed and the playhead stays with the sound.
  for (let i = moving + 60; i < log.length; i++) {
    const step = log[i].t - log[i - 1].t;
    assert.ok(Math.abs(step - FRAME / 1000) < 1e-6, `frame ${i} moved ${step}`);
    const lag = log[i].sound - log[i].t;
    assert.ok(lag > -0.001 && lag < STEP + 0.001, `frame ${i} is ${lag}s off the sound`);
  }
});

test('after the sound stalls, the playhead jumps back to it', async () => {
  const env = setup({ startLatency: 0 });
  env.audio.stallAt = 2;
  env.audio.stalledFor = 1;
  const { store, transport } = await playFrom(env, 5);
  for (let i = 0; i < 60 * 6; i++) env.tick();
  const off = env.audio.truePos() - store.get().t;
  transport.destroy();
  assert.ok(off > -0.001 && off < STEP + 0.001, `playhead is ${off}s off the sound after a stall`);
});
