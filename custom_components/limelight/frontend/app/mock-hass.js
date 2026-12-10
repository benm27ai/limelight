// Demo adapter: same interface as hass-api.js, with pretend lights and a pretend engine.
// Shows live in localStorage (memory if that is not available). See SPEC.md section 6.1.

import { demoShow } from './demo-data.js';

const SHOWS_KEY = 'limelight-demo-shows';
const KEEPER_KEY = 'limelight-demo-keeper';
const HISTORY_KEY = 'limelight-demo-history';
const HISTORY_MAX = 40;
const HISTORY_SPACING_MS = 5 * 60 * 1000;
const DELETED_KEEP_MS = 30 * 24 * 3600 * 1000;

function showSummary(show) {
  return {
    songs: (show.segments || []).length,
    lights: (show.fixtures || []).length,
    clips: (show.tracks || []).reduce((n, t) => n + (t.clips || []).length, 0),
    markers: (show.markers || []).length,
  };
}

function storage(key) {
  let mem = null;
  return {
    load() {
      try {
        const raw = window.localStorage.getItem(key);
        if (raw) return JSON.parse(raw);
      } catch { /* fall through to memory */ }
      return mem ? JSON.parse(mem) : null;
    },
    save(obj) {
      const text = JSON.stringify(obj);
      mem = text;
      try { window.localStorage.setItem(key, text); } catch { /* memory only */ }
    },
  };
}

const clone = (v) => JSON.parse(JSON.stringify(v));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const COLOR_MODES = new Set(['rgb', 'rgbw', 'rgbww', 'hs', 'xy']);

// Pretend scenes: what each one does to the pretend lights.
const FAKE_SCENES = {
  'scene.tree_pink_sparkle': { name: 'Tree pink sparkle', lights: { 'light.christmas_tree': { rgb_color: [255, 111, 177], effect: 'Pink sparkle' } } },
  'scene.tree_blue_sparkle': { name: 'Tree blue sparkle', lights: { 'light.christmas_tree': { rgb_color: [88, 182, 255], effect: 'Blue sparkle' } } },
  'scene.tree_gold': { name: 'Tree gold', lights: { 'light.christmas_tree': { rgb_color: [255, 198, 74] } } },
  'scene.living_room_bright': {
    name: 'Living room bright',
    lights: { 'light.floor_lamp': { rgb_color: [255, 236, 210] }, 'light.side_lamp': { rgb_color: [255, 236, 210] }, 'light.reading_lamp': { rgb_color: [255, 236, 210] } },
  },
};

function fakeEntities() {
  const light = (id, name, modes, on = false, extra = {}) => ({
    entity_id: id,
    state: on ? 'on' : 'off',
    attributes: {
      friendly_name: name, supported_color_modes: modes,
      brightness: on ? 180 : null, color_mode: on ? modes[0] : null,
      rgb_color: on && modes.some((m) => COLOR_MODES.has(m)) ? [255, 200, 140] : null,
      ...extra,
    },
  });
  const plug = (id, name, on = false) => ({ entity_id: id, state: on ? 'on' : 'off', attributes: { friendly_name: name } });
  const list = [
    light('light.christmas_tree', 'Christmas tree', ['rgb'], true, { effect_list: ['off', 'Rainbow', 'Pink sparkle', 'Blue sparkle', 'Night sky'], effect: null }),
    light('light.hue_lightstrip_outdoor_1', 'TV strip', ['xy'], true),
    light('light.floor_lamp', 'Floor lamp', ['xy'], true),
    light('light.side_lamp', 'Side lamp', ['hs'], false),
    light('light.reading_lamp', 'Reading lamp', ['xy'], false),
    light('light.ceiling_fan', 'Ceiling fan', ['brightness'], true),
    light('light.kitchen_pendant', 'Kitchen pendant', ['color_temp'], true),
    light('light.hallway', 'Hallway', ['brightness'], false),
    light('light.bedroom_lamp', 'Bedroom lamp', ['hs'], false),
    light('light.porch', 'Porch light', ['onoff'], false),
    plug('switch.tree_plug_pink', 'Tree plug pink'),
    plug('switch.tree_plug_blue', 'Tree plug blue'),
    ...Object.entries(FAKE_SCENES).map(([id, sc]) => ({
      entity_id: id, state: 'unknown', attributes: { friendly_name: sc.name, entity_id: Object.keys(sc.lights) },
    })),
    { entity_id: 'script.confetti_cannon', state: 'off', attributes: { friendly_name: 'Confetti cannon' } },
    { entity_id: 'media_player.living_room_tv', state: 'off', attributes: { friendly_name: 'Living Room TV (cast)' } },
    { entity_id: 'automation.party_mode', state: 'on', attributes: { friendly_name: 'Party mode' } },
    {
      entity_id: 'media_player.living_room', state: 'idle',
      attributes: {
        friendly_name: 'Living Room', device_class: 'speaker', volume_level: 0.3,
        media_position: 0, source_list: [], supported_features: 0,
      },
    },
  ];
  const out = {};
  for (const e of list) out[e.entity_id] = e;
  return out;
}

function idleStatus() {
  return {
    state: 'idle', show_id: null, rehearsal: false, segment_index: 0, t: 0, ts: Date.now() / 1000,
    lock: { quality: 'none', width_ms: 0 }, nudge_ms: 0, message: '',
  };
}

export function createMockApi() {
  const showStore = storage(SHOWS_KEY);
  const keeperStore = storage(KEEPER_KEY);

  // ---------------------------------------------------------------- shows
  let db = showStore.load();
  if (!db || typeof db !== 'object' || !db.shows) {
    db = { seeded: true, shows: {} };
    const demo = demoShow();
    db.shows[demo.id] = { show: demo, compiled: null };
    showStore.save(db);
  }
  const keeperDb = keeperStore.load() || {};
  const historyStore = storage(HISTORY_KEY);
  const historyDb = historyStore.load() || {}; // {id: {name, deletedAt, versions:[{rev, savedAt, name, show}]}}
  const persistHistory = () => historyStore.save(historyDb);
  for (const [id, e] of Object.entries(historyDb)) {
    if (e.deletedAt && Date.now() - Date.parse(e.deletedAt) > DELETED_KEEP_MS) delete historyDb[id];
  }

  /** Keep a version about to be replaced (one per 5 minutes unless forced), like the real one. */
  function captureVersion(show, force) {
    const e = historyDb[show.id] || (historyDb[show.id] = { name: '', deletedAt: null, versions: [] });
    e.name = show.name || e.name;
    const last = e.versions[e.versions.length - 1];
    if (last && last.rev === show.rev) return;
    const savedAt = show.updatedAt || new Date().toISOString();
    if (!force && last && Date.parse(savedAt) - Date.parse(last.savedAt) < HISTORY_SPACING_MS) return;
    e.versions.push({ rev: show.rev || 0, savedAt, name: show.name || '', show: clone(show) });
    e.versions.splice(0, Math.max(0, e.versions.length - HISTORY_MAX));
    persistHistory();
  }
  const persistKeeper = () => keeperStore.save(keeperDb);
  const summary = (s) => ({ id: s.id, name: s.name, rev: s.rev || 0, updatedAt: s.updatedAt });

  // --------------------------------------------------------------- entities
  let states = fakeEntities();
  const stateListeners = new Set();
  let emitTimer = null;
  let lastEmit = 0;

  function scheduleStatesEmit() {
    if (emitTimer || !stateListeners.size) return;
    const wait = Math.max(0, 500 - (Date.now() - lastEmit));
    emitTimer = setTimeout(() => {
      emitTimer = null;
      lastEmit = Date.now();
      const snap = { ...states };
      for (const cb of [...stateListeners]) {
        try { cb(snap); } catch (e) { console.error(e); }
      }
    }, wait);
  }

  function setEntity(id, patch) {
    const e = states[id];
    if (!e) return;
    states = { ...states, [id]: { ...e, ...patch, attributes: { ...e.attributes, ...(patch.attributes || {}) } } };
    scheduleStatesEmit();
  }

  function asList(v) {
    if (!v) return [];
    return Array.isArray(v) ? v : String(v).split(',').map((s) => s.trim());
  }

  function applyService(domain, service, data = {}) {
    const ids = asList(data.entity_id);
    if (domain === 'light' || domain === 'switch') {
      for (const id of ids) {
        const e = states[id];
        if (!e || !id.startsWith(domain + '.')) continue;
        const turnOn = service === 'turn_on' || (service === 'toggle' && e.state !== 'on');
        if (!turnOn) {
          setEntity(id, { state: 'off', attributes: { brightness: null, color_mode: null } });
          continue;
        }
        const attrs = {};
        if (domain === 'light') {
          const modes = e.attributes.supported_color_modes || [];
          const dimmable = !(modes.length === 1 && modes[0] === 'onoff');
          const colorable = modes.some((m) => COLOR_MODES.has(m));
          if (dimmable) {
            if (data.brightness != null) attrs.brightness = clamp(Math.round(data.brightness), 1, 255);
            else if (data.brightness_pct != null) attrs.brightness = clamp(Math.round(data.brightness_pct * 2.55), 1, 255);
            else if (e.attributes.brightness == null) attrs.brightness = 255;
          }
          if (data.effect != null && Array.isArray(e.attributes.effect_list)) attrs.effect = String(data.effect);
          else if (Array.isArray(data.rgb_color) && e.attributes.effect) attrs.effect = null;
          if (colorable && Array.isArray(data.rgb_color)) {
            attrs.rgb_color = data.rgb_color.map((n) => clamp(Math.round(n), 0, 255));
            attrs.color_mode = modes.find((m) => COLOR_MODES.has(m));
          } else if (colorable && e.attributes.rgb_color == null) {
            attrs.rgb_color = [255, 200, 140];
            attrs.color_mode = modes.find((m) => COLOR_MODES.has(m));
          }
        }
        setEntity(id, { state: 'on', attributes: attrs });
      }
      return;
    }
    if (domain === 'limelight' && service === 'screen') {
      // the pretend TV just shows what it was asked to
      for (const id of ids) {
        if (!states[id]) continue;
        if (data.video === 'off') setEntity(id, { state: 'off', attributes: { media_title: null } });
        else setEntity(id, { state: 'playing', attributes: { media_title: data.video === 'black' ? 'Black screen' : `Video ${data.video}` } });
      }
      return;
    }
    if (domain === 'scene' && service === 'turn_on') {
      for (const id of ids) {
        const sc = FAKE_SCENES[id];
        if (!sc) continue;
        for (const [light, attrs] of Object.entries(sc.lights)) {
          applyService('light', 'turn_on', { entity_id: light, brightness: 230, ...attrs });
        }
        setEntity(id, { state: new Date().toISOString() });
      }
      return;
    }
    if (domain === 'media_player') {
      for (const id of ids) {
        if (!states[id]) continue;
        if (service === 'volume_set' && data.volume_level != null) setEntity(id, { attributes: { volume_level: data.volume_level } });
        else if (service === 'media_pause') setEntity(id, { state: 'paused' });
        else if (service === 'media_play' || service === 'play_media') setEntity(id, { state: 'playing' });
        else if (service === 'media_stop') setEntity(id, { state: 'idle' });
      }
    }
  }

  // ----------------------------------------------------------------- engine
  const statusListeners = new Set();
  let status = idleStatus();
  let run = null; // the running show, or null
  let tickTimer = null;
  let compilePromise = null;

  function emitStatus() {
    status = { ...status, ts: Date.now() / 1000 };
    for (const cb of [...statusListeners]) {
      try { cb(status); } catch (e) { console.error(e); }
    }
  }

  function loadCompile() {
    compilePromise ??= import('../core/compile.js').then((m) => m.compile || null).catch(() => null);
    return compilePromise;
  }

  function sealedChoice(showId) {
    const k = keeperDb[showId];
    return k && k.sealed ? k.choice : null;
  }

  /** Apply one cue to the fake lights. */
  function fireCue(cue, seg) {
    if (cue.reveal && cue.reveal.kind === 'pick') {
      const choice = run.rehearsal ? null : sealedChoice(run.show.id);
      if (run.rehearsal) status.message = 'Rehearsal: the reveal marker used its rehearsal choice.';
      else if (!choice) status.message = 'Nothing is sealed, so the reveal marker used its rehearsal choice.';
      const call = choice ? cue.reveal[choice] : cue.reveal.rehearsal;
      if (call && call.service) {
        const [d, sv] = call.service.split('.');
        applyService(d, sv, { ...(call.data || {}), entity_id: call.entity_ids });
      }
      return; // runs once: never re-sent
    }
    const [domain, service] = cue.service.split('.');
    if (!cue.reveal) {
      applyService(domain, service, { ...(cue.data || {}), entity_id: cue.entity_ids });
      return;
    }
    const show = run.show;
    const choice = run.rehearsal ? null : sealedChoice(show.id);
    const colorOf = (c) => (c === 'a' ? show.reveal.a.color : c === 'b' ? show.reveal.b.color : show.reveal.rehearsalColor);
    if (!choice && !run.rehearsal) status.message = 'Nothing is sealed, so the lights used the rehearsal color.';
    else if (run.rehearsal) status.message = 'Rehearsal: the lights used the rehearsal color.';
    if (cue.reveal.kind === 'rgb') {
      const hex = colorOf(choice);
      const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      applyService(domain, 'turn_on', { ...(cue.data || {}), rgb_color: rgb, entity_id: cue.entity_ids });
    } else {
      const { a, b } = cue.reveal;
      const onIds = !choice ? [a, b] : choice === 'a' ? [a] : [b];
      const offIds = [a, b].filter((x) => !onIds.includes(x));
      for (const id of onIds) applyService(id.split('.')[0], 'turn_on', { entity_id: id });
      for (const id of offIds) applyService(id.split('.')[0], 'turn_off', { entity_id: id });
    }
    if (!run.revealStartedAt) run.revealStartedAt = performance.now();
    if (seg) run.revealCues.push({ cue, seg });
  }

  function flatCues(compiled) {
    const out = [];
    compiled.segments.forEach((seg, i) => {
      for (const cue of seg.cues || []) out.push({ at: seg.showStart + cue.t, cue, seg, i });
    });
    out.sort((a, b) => a.at - b.at);
    return out;
  }

  function finish(state = 'finished') {
    clearInterval(tickTimer);
    tickTimer = null;
    if (run) {
      status = { ...status, state, t: run.duration };
      run.ended = true;
      // keep resending reveal cues for a moment, like the real engine
      if (run.revealCues.length && state === 'finished') startResend();
    }
    emitStatus();
  }

  let resendTimer = null;
  function startResend() {
    const mine = run;
    const until = performance.now() + 10000;
    clearInterval(resendTimer);
    resendTimer = setInterval(() => {
      if (run !== mine || performance.now() > until) { clearInterval(resendTimer); return; }
      for (const { cue } of mine.revealCues) fireCue(cue, null);
    }, 2000);
  }

  function tick() {
    if (!run) return;
    const nowMs = performance.now();
    if (run.introUntil) {
      // the intro video plays first (a few seconds in the demo); the show clock waits
      if (nowMs < run.introUntil) {
        if (nowMs - run.lastEmit >= 250) { run.lastEmit = nowMs; emitStatus(); }
        return;
      }
      run.introUntil = 0;
      run.startedAt = nowMs;
      status = { ...status, state: 'starting' };
      const sc = run.compiled.screen;
      if (sc && sc.dark) applyService('limelight', 'screen', { entity_id: sc.player, video: 'black' });
    }
    const offsetS = ((run.show.musicOffsetMs || 0) + status.nudge_ms) / 1000;
    const t = run.fromT + (nowMs - run.startedAt) / 1000;
    run.t = t;
    // segment index and jump handling
    const segs = run.compiled.segments;
    let idx = 0;
    for (let i = 0; i < segs.length; i++) if (t >= segs[i].showStart) idx = i;
    if (idx !== status.segment_index && status.state !== 'starting') {
      status = { ...status, segment_index: idx };
      if (idx > 0) {
        if (segs[idx].gapLook === 'blackout') applyService('light', 'turn_off', { entity_id: run.compiled.lights });
        status = { ...status, state: 'jumping' };
        run.jumpUntil = nowMs + 700;
      }
    }
    if (status.state === 'starting' && nowMs - run.startedAt > 600) {
      status = { ...status, state: 'running', lock: { quality: 'coarse', width_ms: 300 } };
      run.lockedAt = nowMs;
    }
    if (status.state === 'jumping' && nowMs > run.jumpUntil) status = { ...status, state: 'running' };
    if (status.state === 'running' && run.lockedAt && nowMs - run.lockedAt > 2500 && status.lock.quality !== 'tight') {
      status = { ...status, lock: { quality: 'tight', width_ms: 45 } };
    }
    // fire due cues
    while (run.cursor < run.cues.length && run.cues[run.cursor].at + offsetS <= t) {
      const item = run.cues[run.cursor++];
      fireCue(item.cue, item.seg);
    }
    if (t >= run.duration) {
      applyService('media_player', 'media_pause', { entity_id: run.show.speaker });
      finish('finished');
      return;
    }
    if (nowMs - run.lastEmit >= 250) {
      run.lastEmit = nowMs;
      status = { ...status, t };
      emitStatus();
      setEntity('media_player.living_room', { attributes: { media_position: Math.floor(t) } });
    }
  }

  function cleanupRun() {
    clearInterval(tickTimer);
    clearInterval(resendTimer);
    tickTimer = null;
    resendTimer = null;
  }

  // ------------------------------------------------------------------- api
  const api = {
    mode: 'demo',

    getStates() { return { ...states }; },
    onStates(cb) {
      stateListeners.add(cb);
      return () => stateListeners.delete(cb);
    },
    async callService(domain, service, data = {}) {
      applyService(domain, service, data);
    },

    async listShows() {
      return Object.values(db.shows).map((r) => summary(r.show));
    },
    async getShow(id) {
      const rec = db.shows[id];
      if (!rec) throw new Error('Show not found');
      return clone(rec.show);
    },
    async saveShow(show, compiled, baseRev, { keepVersion = false } = {}) {
      const prev = db.shows[show.id];
      if (prev && !Number.isInteger(baseRev)) throw Object.assign(new Error('This Limelight page is out of date.'), { code: 'outdated_editor' });
      if (prev && baseRev !== (prev.show.rev || 0)) throw Object.assign(new Error('This show was saved from another window.'), { code: 'conflict' });
      if (prev) captureVersion(prev.show, keepVersion);
      if (historyDb[show.id]?.deletedAt) { historyDb[show.id].deletedAt = null; persistHistory(); }
      const rev = (prev ? prev.show.rev || 0 : 0) + 1;
      const saved = { ...clone(show), rev, updatedAt: new Date().toISOString() };
      db.shows[show.id] = { show: saved, compiled: compiled ? clone(compiled) : null };
      showStore.save(db);
      return { rev };
    },
    async deleteShow(id) {
      const prev = db.shows[id];
      if (prev) {
        captureVersion(prev.show, true);
        historyDb[id].deletedAt = new Date().toISOString();
        persistHistory();
      }
      delete db.shows[id]; // its sealed answer stays, so bringing the show back keeps it
      showStore.save(db);
    },

    async historyList(id) {
      return [...(historyDb[id]?.versions || [])].reverse()
        .map((v) => ({ rev: v.rev, savedAt: v.savedAt, name: v.name, ...showSummary(v.show) }));
    },
    async historyGet(id, rev) {
      const v = (historyDb[id]?.versions || []).find((x) => x.rev === rev);
      if (!v) throw Object.assign(new Error('That version is no longer kept.'), { code: 'not_found' });
      return clone(v.show);
    },
    async historyDeleted() {
      return Object.entries(historyDb)
        .filter(([id, e]) => e.deletedAt && e.versions.length && !db.shows[id])
        .map(([id, e]) => ({ id, name: e.name, deletedAt: e.deletedAt, versions: e.versions.length }))
        .sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
    },

    async engineStart({ showId, rehearsal = false, fromT = 0 } = {}) {
      const rec = db.shows[showId];
      if (!rec) throw new Error('Show not found');
      if (run) await api.engineStop({ houseLights: false });
      let compiled = rec.compiled;
      if (!compiled) {
        const compile = await loadCompile();
        if (compile) {
          compiled = compile(rec.show);
          rec.compiled = compiled;
          showStore.save(db);
        }
      }
      if (!compiled) throw new Error('This show has not been compiled yet. Make a change so it saves, then try again.');
      const show = clone(rec.show);
      const cues = flatCues(compiled);
      const start = Math.max(0, Number.isFinite(fromT) ? fromT : 0);
      const snapshot = {};
      for (const id of compiled.lights || []) if (states[id]) snapshot[id] = clone(states[id]);
      if (show.volume != null && show.speaker) applyService('media_player', 'volume_set', { entity_id: show.speaker, volume_level: show.volume });
      if (show.speaker) applyService('media_player', 'play_media', { entity_id: show.speaker });

      run = {
        show, compiled, cues, rehearsal: !!rehearsal, fromT: start, startedAt: performance.now(),
        duration: compiled.duration, cursor: 0, snapshot, revealCues: [], lastEmit: 0, t: start, ended: false,
      };
      // jump into the middle: most recent cue per entity before the start time fires at once
      const last = new Map();
      while (run.cursor < cues.length && cues[run.cursor].at < start) {
        const item = cues[run.cursor++];
        if (item.cue.reveal || item.cue.marker) continue; // markers before the start are skipped
        for (const id of item.cue.entity_ids) last.set(id, item);
      }
      for (const item of new Set(last.values())) fireCue(item.cue, null);
      const segs = compiled.segments;
      let idx = 0;
      for (let i = 0; i < segs.length; i++) if (start >= segs[i].showStart) idx = i;
      status = {
        state: 'starting', show_id: showId, rehearsal: !!rehearsal, segment_index: idx, t: start, ts: Date.now() / 1000,
        lock: { quality: 'none', width_ms: 0 }, nudge_ms: 0,
        message: rehearsal ? 'Rehearsal: the reveal shows the rehearsal color.' : (sealedChoice(showId) ? '' : 'Nothing is sealed yet, so the reveal will use the rehearsal color.'),
      };
      const sc = compiled.screen;
      if (sc && sc.player && sc.intro && start === 0) {
        run.introUntil = performance.now() + Math.min(Number(sc.introSecs) || 4, 6) * 1000;
        status = { ...status, state: 'intro' };
        applyService('limelight', 'screen', { entity_id: sc.player, video: sc.intro.replace(/^limelight-file:/, ''), loop: false });
      } else if (sc && sc.player && sc.dark) {
        applyService('limelight', 'screen', { entity_id: sc.player, video: 'black' });
      }
      emitStatus();
      clearInterval(tickTimer);
      tickTimer = setInterval(tick, 50);
      return { ok: true, ...(!rehearsal && !sealedChoice(showId) && show.tracks.length ? { warning: 'Nothing is sealed yet, so the reveal will use the rehearsal color.' } : {}) };
    },

    async engineStop({ houseLights = true } = {}) {
      if (!run) { status = idleStatus(); emitStatus(); return; }
      const mine = run;
      cleanupRun();
      run = null;
      if (mine.show.speaker) applyService('media_player', 'media_pause', { entity_id: mine.show.speaker });
      if (houseLights) {
        for (const [id, snap] of Object.entries(mine.snapshot)) {
          states = { ...states, [id]: clone(snap) };
        }
        scheduleStatesEmit();
      }
      status = idleStatus();
      emitStatus();
    },

    async engineRevealNow() {
      if (!run) throw new Error('No show is running.');
      for (const item of run.cues) if (item.cue.reveal) fireCue(item.cue, item.seg);
      clearInterval(tickTimer);
      tickTimer = null;
      status = { ...status, state: 'finished', message: status.message || 'Reveal fired now.' };
      run.ended = true;
      startResend();
      emitStatus();
    },

    async engineNudge(deltaMs) {
      const next = clamp((status.nudge_ms || 0) + Number(deltaMs || 0), -2000, 2000);
      status = { ...status, nudge_ms: next };
      emitStatus();
      return { nudge_ms: next };
    },

    async engineStatus() { return { ...status, ts: Date.now() / 1000 }; },

    onEngineStatus(cb) {
      statusListeners.add(cb);
      return () => statusListeners.delete(cb);
    },

    async keeperCreate(showId) {
      const token = Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12);
      keeperDb[showId] = { ...(keeperDb[showId] || {}), hasLink: true };
      persistKeeper();
      return { url: `https://demo.limelight.invalid/api/limelight/keeper/${token}` };
    },
    async uploadAudio(file, { name } = {}) {
      const ext = (/\.([a-z0-9]+)$/i.exec(name || file.name || '') || [, 'mp3'])[1].toLowerCase();
      await new Promise((r) => setTimeout(r, 400));
      return { key: `demo${Math.random().toString(36).slice(2, 12)}${Math.random().toString(36).slice(2, 12)}.${ext}`, size: file.size || 0 };
    },
    async audioUrl(key) {
      return { url: `http://homeassistant.local:8123/api/limelight/audio/${key}` };
    },
    async keeperStatus(showId) {
      const k = keeperDb[showId] || {};
      return { sealed: !!k.sealed, sealedAt: k.sealedAt || null, hasLink: !!k.hasLink };
    },
    async keeperSet(showId, choice) {
      if (choice !== 'a' && choice !== 'b') throw new Error('Choose a or b.');
      keeperDb[showId] = { ...(keeperDb[showId] || {}), sealed: true, choice, sealedAt: new Date().toISOString() };
      persistKeeper();
    },
    async keeperClear(showId) {
      const k = keeperDb[showId] || {};
      keeperDb[showId] = { hasLink: !!k.hasLink, sealed: false, choice: null, sealedAt: null };
      persistKeeper();
    },
  };

  return api;
}
