// Adapter between the app and a real Home Assistant. See SPEC.md section 6.1.

/**
 * @returns the api object plus setHass(hass), which the panel calls whenever Home Assistant
 * hands it a new hass object.
 */
export function createHaApi() {
  let hass = null;
  const stateListeners = new Set();
  const statusListeners = new Set();
  let lastStatesRef = null;
  let emitTimer = null;
  let lastEmit = 0;
  let lastStatus = null;
  let subscription = null; // Promise<unsubscribe> | null

  function need() {
    if (!hass) throw new Error('Home Assistant is not connected yet.');
    return hass;
  }

  // ---- states, throttled to 2 per second
  function scheduleStatesEmit() {
    if (emitTimer) return;
    const wait = Math.max(0, 500 - (Date.now() - lastEmit));
    emitTimer = setTimeout(() => {
      emitTimer = null;
      lastEmit = Date.now();
      const states = api.getStates();
      for (const cb of [...stateListeners]) {
        try { cb(states); } catch (e) { console.error(e); }
      }
    }, wait);
  }

  // ---- engine status subscription, shared by all listeners
  function ensureSubscription() {
    if (subscription || !hass || !statusListeners.size) return;
    const conn = hass.connection;
    if (!conn || !conn.subscribeMessage) return;
    subscription = conn.subscribeMessage((status) => {
      lastStatus = status;
      for (const cb of [...statusListeners]) {
        try { cb(status); } catch (e) { console.error(e); }
      }
    }, { type: 'limelight/engine/subscribe' }).catch((e) => {
      subscription = null;
      console.warn('Limelight: could not subscribe to engine status', e);
      return null;
    });
  }

  function dropSubscription() {
    if (!subscription) return;
    const pending = subscription;
    subscription = null;
    pending.then((unsub) => { if (typeof unsub === 'function') unsub(); }).catch(() => {});
  }

  const api = {
    mode: 'ha',

    setHass(next) {
      hass = next;
      if (next && next.states !== lastStatesRef) {
        lastStatesRef = next.states;
        if (stateListeners.size) scheduleStatesEmit();
      }
      if (statusListeners.size) ensureSubscription();
    },

    getStates() {
      return (hass && hass.states) || {};
    },

    onStates(cb) {
      stateListeners.add(cb);
      return () => stateListeners.delete(cb);
    },

    callService(domain, service, data = {}) {
      const { entity_id, ...rest } = data || {};
      return need().callService(domain, service, rest, entity_id ? { entity_id } : undefined);
    },

    listShows: () => need().callWS({ type: 'limelight/shows/list' }),
    getShow: (id) => need().callWS({ type: 'limelight/shows/get', show_id: id }),
    // baseRev: the rev this window last loaded or saved (omit for a brand-new show).
    // keepVersion: keep the version being replaced in the history (used by restore).
    saveShow: (show, compiled, baseRev, { keepVersion = false } = {}) => need().callWS({
      type: 'limelight/shows/save', show, compiled: compiled ?? null,
      ...(Number.isInteger(baseRev) ? { base_rev: baseRev } : {}),
      ...(keepVersion ? { keep_version: true } : {}),
    }),
    deleteShow: (id) => need().callWS({ type: 'limelight/shows/delete', show_id: id }),
    historyList: (id) => need().callWS({ type: 'limelight/history/list', show_id: id }),
    historyGet: (id, rev) => need().callWS({ type: 'limelight/history/get', show_id: id, rev }),
    historyDeleted: () => need().callWS({ type: 'limelight/history/deleted' }),

    engineStart({ showId, rehearsal = false, fromT } = {}) {
      const msg = { type: 'limelight/engine/start', show_id: showId, rehearsal: !!rehearsal };
      if (Number.isFinite(fromT)) msg.from_t = fromT;
      return need().callWS(msg);
    },
    engineStop({ houseLights = true } = {}) {
      return need().callWS({ type: 'limelight/engine/stop', house_lights: !!houseLights });
    },
    engineRevealNow: () => need().callWS({ type: 'limelight/engine/reveal_now' }),
    engineNudge: (deltaMs) => need().callWS({ type: 'limelight/engine/nudge', delta_ms: deltaMs }),
    engineStatus: () => need().callWS({ type: 'limelight/engine/status' }),

    onEngineStatus(cb) {
      statusListeners.add(cb);
      if (lastStatus) { try { cb(lastStatus); } catch (e) { console.error(e); } }
      ensureSubscription();
      return () => {
        statusListeners.delete(cb);
        if (!statusListeners.size) dropSubscription();
      };
    },

    async keeperCreate(showId) {
      const h = need();
      const res = await h.callWS({ type: 'limelight/keeper/create', show_id: showId });
      const base = String((h.config && h.config.external_url) || location.origin).replace(/\/+$/, '');
      const path = String(res.path || '');
      return { url: base + (path.startsWith('/') ? path : '/' + path) };
    },
    keeperStatus: (showId) => need().callWS({ type: 'limelight/keeper/status', show_id: showId }),
    keeperSet: (showId, choice) => need().callWS({ type: 'limelight/keeper/set', show_id: showId, choice }),
    keeperClear: (showId) => need().callWS({ type: 'limelight/keeper/clear', show_id: showId }),

    /** Send a song file to Home Assistant so the speaker can play it. Resolves {key}. */
    async uploadAudio(file, { name, replace } = {}) {
      const h = need();
      const q = new URLSearchParams({ name: name || file.name || 'song.mp3' });
      if (replace) q.set('replace', replace);
      const res = await h.fetchWithAuth(`/api/limelight/audio?${q}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: file,
      });
      if (!res.ok) {
        let message = '';
        try { message = (await res.json()).message || ''; } catch { /* no details */ }
        throw new Error(message || `Home Assistant refused the file (${res.status}).`);
      }
      return res.json();
    },
    /** The link the speaker uses to play a stored song file. Resolves {url}. */
    audioUrl: (key) => need().callWS({ type: 'limelight/audio/url', key }),
  };

  return api;
}
