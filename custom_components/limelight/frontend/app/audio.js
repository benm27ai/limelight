// Preview playback: the clock, the song audio and the metronome click. See SPEC.md section 6.4.

import { locate, showDuration } from '../core/model.js';
import { beatTimesInRange, barBeatAt } from '../core/time.js';

const DB_NAME = 'limelight-audio';
// The playhead runs on the wall clock and glides toward the song's own clock. Browsers update
// <audio>.currentTime coarsely, and Safari guesses ahead between updates and then corrects, so
// one reading is never trusted: the playhead aims at the median of the last second of readings
// and runs at most SLEW faster or slower to get there (SLEW_FAST when it is more than FAR_S
// off), so it never jumps or goes backwards. It only jumps when the sound is more than SNAP_S
// away (a long stall).
const READ_WINDOW_MS = 1000;
const SLEW = 0.06;
const SLEW_FAST = 0.25;
const FAR_S = 0.3;
const SNAP_S = 1.0;

function median(values) {
  const v = values.slice().sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
const DB_STORE = 'files';

// ------------------------------------------------------------------ IndexedDB
// Every call is wrapped so that a failure (private mode, quota, no IndexedDB) is silent.
function openDb() {
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPut(key, blob) {
  try {
    const db = await openDb();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
    db.close();
  } catch { /* silent */ }
}

async function idbGet(key) {
  try {
    const db = await openDb();
    if (!db) return null;
    const value = await new Promise((resolve) => {
      const req = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
    db.close();
    return value;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------- decoding
function decode(arrayBuffer) {
  // An offline context decodes without needing a user gesture (and without a console warning).
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new Offline(1, 1, 44100);
  return new Promise((resolve, reject) => {
    const p = ctx.decodeAudioData(arrayBuffer, resolve, reject);
    if (p && typeof p.catch === 'function') p.catch(reject);
  });
}

function toMono(buffer) {
  const n = buffer.length;
  const out = new Float32Array(n);
  const channels = buffer.numberOfChannels;
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < n; i++) out[i] += data[i];
  }
  if (channels > 1) for (let i = 0; i < n; i++) out[i] /= channels;
  return out;
}

/**
 * The song itself plays through one ordinary <audio> element (the most dependable route in
 * every browser, Safari included) and the playhead follows that element's clock, so what you
 * see lines up with what you hear. Web Audio is used only for the metronome click on songs
 * that have no file.
 *
 * @param {{get:Function,set:Function,subscribe:Function}} store
 */
export function createTransport(store) {
  /** @type {Map<string, string>} segment id -> object URL of the user's audio file */
  const urls = new Map();
  /** @type {Map<string, Blob>} segment id -> the file itself */
  const files = new Map();
  let player = null; // the one <audio> element, reused for every song
  let playerSeg = null; // segment id whose file is loaded in the player
  let audioCtx = null; // metronome only
  let master = null;
  let clickOn = true;

  let raf = 0;
  let wall0 = 0; // performance.now() when the clock was last anchored
  let t0 = 0; // show time at that moment
  let curIndex = -1; // segment the transport is currently playing
  let waitingSince = 0; // performance.now() when we asked the song to play and it has not sounded yet
  let clickedUpTo = 0; // show time up to which clicks are scheduled
  // Playhead clock (see READ_WINDOW_MS): offsets are show time minus wall time, in seconds.
  let readings = []; // {at, off} from the song's clock, newest last
  let dispOff = null; // the offset the playhead uses now
  let lastReading = NaN;
  let lastFrameAt = 0;

  function resetClock() {
    readings = [];
    dispOff = null;
    lastReading = NaN;
  }

  function setUrl(segmentId, blob) {
    const old = urls.get(segmentId);
    if (old) { try { URL.revokeObjectURL(old); } catch { /* ignore */ } }
    urls.set(segmentId, URL.createObjectURL(blob));
    files.set(segmentId, blob);
    if (playerSeg === segmentId) playerSeg = null;
  }

  function ensurePlayer() {
    if (!player) {
      player = new Audio();
      player.preload = 'auto';
    }
    return player;
  }

  function tryPlay() {
    try {
      const p = player.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch { /* blocked: the next click or key press retries */ }
  }

  // Browsers only let sound start from a click or key press. Every such event is a chance
  // to start anything that was held back.
  function wake() {
    if (audioCtx && audioCtx.state !== 'running' && audioCtx.state !== 'closed') {
      const p = audioCtx.resume();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
    if (raf && player && playerSeg && player.paused && !player.ended && curIndex >= 0) tryPlay();
  }

  function ensureCtx() {
    if (audioCtx) { wake(); return audioCtx; }
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctor();
      master = audioCtx.createGain();
      master.gain.value = 1;
      master.connect(audioCtx.destination);
      wake();
    } catch {
      audioCtx = null;
    }
    return audioCtx;
  }

  function stopSong() {
    if (player) { try { player.pause(); } catch { /* ignore */ } }
    curIndex = -1;
    waitingSince = 0;
  }

  /** Start (or silence) the audio for the song at this location. */
  function startSong(loc) {
    curIndex = loc.index;
    waitingSince = 0;
    resetClock();
    const id = loc.segment.id;
    const url = urls.get(id);
    if (!url) {
      if (player) { try { player.pause(); } catch { /* ignore */ } }
      return;
    }
    const el = ensurePlayer();
    const offset = Math.max(0, loc.trackTime);
    const seek = () => { try { el.currentTime = offset; } catch { /* not ready yet */ } };
    if (playerSeg !== id) {
      playerSeg = id;
      el.src = url;
      el.addEventListener('loadedmetadata', seek, { once: true });
    }
    seek();
    waitingSince = performance.now();
    tryPlay();
  }

  /** True when the song's file is actually sounding right now. */
  function songIsLive(seg) {
    return !!player && playerSeg === seg.id && urls.has(seg.id)
      && !player.paused && !player.seeking && !player.ended && player.readyState >= 3;
  }

  function blip(when, accent) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = accent ? 1568 : 1046;
    const peak = accent ? 0.32 : 0.2;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(peak, when + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    osc.connect(gain);
    gain.connect(master);
    osc.start(when);
    osc.stop(when + 0.07);
    osc.onended = () => { try { gain.disconnect(); } catch { /* ignore */ } };
  }

  function scheduleClicks(show, t) {
    if (!clickOn || !audioCtx) return;
    const horizon = t + 0.25;
    if (horizon <= clickedUpTo) return;
    const from = Math.max(clickedUpTo, t - 0.05);
    const beats = beatTimesInRange(show, from, horizon, 1);
    clickedUpTo = horizon;
    for (const bt of beats) {
      const loc = locate(show, bt + 1e-4);
      if (!loc.segment || urls.has(loc.segment.id)) continue;
      const accent = barBeatAt(show, bt + 1e-4).beat === 1;
      blip(audioCtx.currentTime + Math.max(0, bt - t), accent);
    }
  }

  function stopInternals() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    stopSong();
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    const st = store.get();
    if (st.playing !== 'preview' || !st.show) { stopInternals(); return; }
    const show = st.show;
    const total = showDuration(show);
    const now = performance.now();
    let t = t0 + (now - wall0) / 1000;
    let loc = locate(show, Math.min(t, total));

    if (loc.segment && loc.index === curIndex && urls.has(loc.segment.id)) {
      if (playerSeg !== loc.segment.id) {
        // The file became available after playback began (still loading after a refresh).
        startSong(loc);
      } else if (songIsLive(loc.segment)) {
        // Follow the audio: the playhead shows what is being heard.
        const reading = player.currentTime;
        const heard = loc.showStart + (reading - loc.segment.in);
        if (Number.isFinite(heard) && heard >= loc.showStart - 0.05
          && !(Math.abs(reading - lastReading) < 1e-4)) {
          // The first reading is only where we asked it to start; once the clock moves, the
          // sound has begun.
          const moving = Number.isFinite(lastReading);
          lastReading = reading;
          if (moving) {
            readings.push({ at: now, off: heard - now / 1000 });
            while (readings.length > 1 && now - readings[0].at > READ_WINDOW_MS) readings.shift();
          }
        }
        if (readings.length) {
          const latest = readings[readings.length - 1].off;
          if (dispOff === null) {
            dispOff = latest; // the sound has just started
          } else if (Math.abs(latest - dispOff) > SNAP_S) {
            dispOff = latest; // a long stall: jump to the sound
            readings = readings.slice(-1);
          } else {
            const gap = median(readings.map((r) => r.off)) - dispOff;
            const room = (Math.abs(gap) > FAR_S ? SLEW_FAST : SLEW) * Math.max(0, (now - lastFrameAt) / 1000);
            dispOff += Math.min(room, Math.max(-room, gap));
          }
          t = Math.max(0, now / 1000 + dispOff);
          waitingSince = 0;
        } else if (waitingSince && now - waitingSince < 2500) {
          t = t0; // until the song's clock moves, hold the playhead so they start together
        }
        t0 = t;
        wall0 = now;
      } else if (waitingSince && now - waitingSince < 2500) {
        // Asked to play but not sounding yet: hold the playhead so they start together.
        t = t0;
        wall0 = now;
      }
    }

    if (t >= total) {
      stopInternals();
      store.set({ t: total, playing: 'stopped' });
      return;
    }
    loc = locate(show, t);
    if (loc.index !== curIndex && loc.segment) {
      // Crossed into the next song.
      t0 = t;
      wall0 = now;
      startSong(loc);
    }
    scheduleClicks(show, t);
    lastFrameAt = now;
    store.set({ t });
  }

  function begin(t) {
    stopInternals();
    const show = store.get().show;
    const needsClick = clickOn && show && show.segments.some((seg) => !urls.has(seg.id));
    if (needsClick) ensureCtx();
    t0 = t;
    wall0 = performance.now();
    clickedUpTo = t;
    lastFrameAt = wall0;
    resetClock();
    // Start the song right here, inside the click or key press, so the browser allows it.
    const loc = show ? locate(show, t) : null;
    if (loc && loc.segment) startSong(loc);
    store.set({ t, playing: 'preview' });
    raf = requestAnimationFrame(frame);
  }

  const api = {
    play() {
      const st = store.get();
      if (!st.show || st.playing === 'live') return;
      const total = showDuration(st.show);
      if (!(total > 0)) return;
      begin(st.t >= total - 0.05 ? 0 : Math.max(0, st.t));
    },

    pause() {
      stopInternals();
      if (store.get().playing === 'preview') store.set({ playing: 'stopped' });
    },

    seek(t) {
      const st = store.get();
      const total = st.show ? showDuration(st.show) : 0;
      const clamped = Math.min(Math.max(Number(t) || 0, 0), total);
      if (st.playing === 'preview') begin(clamped);
      else store.set({ t: clamped });
    },

    toggle() {
      const st = store.get();
      if (st.playing === 'preview') api.pause();
      else if (st.playing === 'stopped') api.play();
    },

    /** Decode a file the user chose. Keeps the file for preview playback and for later visits. */
    async loadFile(segmentId, file) {
      const bytes = await file.arrayBuffer();
      const buffer = await decode(bytes.slice(0));
      setUrl(segmentId, file);
      const show = store.get().show;
      if (show) idbPut(`${show.id}:${segmentId}`, file);
      return { samples: toMono(buffer), sampleRate: buffer.sampleRate, duration: buffer.duration };
    },

    hasAudio(segmentId) {
      return urls.has(segmentId);
    },

    /** The audio file loaded for a song in this browser, or null. */
    getFile(segmentId) {
      return files.get(segmentId) || null;
    },

    /** Reload stored audio files for a show. Silent if there is nothing stored. */
    async restore(show) {
      if (!show) return;
      for (const seg of show.segments || []) {
        if (urls.has(seg.id)) continue;
        try {
          const blob = await idbGet(`${show.id}:${seg.id}`);
          if (blob) setUrl(seg.id, blob);
        } catch { /* a bad stored file is ignored */ }
      }
    },

    setClick(on) {
      clickOn = !!on;
    },

    destroy() {
      unsub();
      for (const type of GESTURES) window.removeEventListener(type, wake, true);
      stopInternals();
      if (store.get().playing === 'preview') store.set({ playing: 'stopped' });
      if (player) { try { player.removeAttribute('src'); player.load(); } catch { /* ignore */ } player = null; }
      for (const url of urls.values()) { try { URL.revokeObjectURL(url); } catch { /* ignore */ } }
      urls.clear();
      files.clear();
      if (audioCtx) { try { audioCtx.close(); } catch { /* ignore */ } audioCtx = null; }
    },
  };

  const GESTURES = ['pointerup', 'click', 'keydown', 'touchend'];
  for (const type of GESTURES) window.addEventListener(type, wake, true);

  // Stop if the show goes away or someone else takes over the playing flag.
  const unsub = store.subscribe((st) => {
    if (!raf) return;
    if (!st.show || st.playing !== 'preview') stopInternals();
  }, ['show', 'playing']);

  return api;
}
