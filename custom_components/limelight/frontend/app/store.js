// App state with undo/redo. No DOM: runs in Node for tests. See SPEC.md section 6.2.

const MAX_HISTORY = 100;

function clone(value) {
  return structuredClone(value);
}

export function defaultEngineStatus() {
  return {
    state: 'idle', show_id: null, rehearsal: false, segment_index: 0, t: 0, ts: 0,
    lock: { quality: 'none', width_ms: 0 }, nudge_ms: 0, message: '',
  };
}

/**
 * @param {object} [initial] overrides for the default state (used by tests)
 */
export function createStore(initial = {}) {
  let state = {
    route: { view: 'shows' },
    shows: [],
    show: null,
    dirty: false,
    saving: false,
    savedAt: null,
    sel: { clipIds: [], trackId: null, markerId: null },
    t: 0,
    playing: 'stopped',
    zoom: 6,
    snap: 'beat',
    revealPreview: 'sealed',
    engine: defaultEngineStatus(),
    ...initial,
  };
  /** @type {Set<{fn:Function, keys:Set<string>|null}>} */
  const subs = new Set();
  let undoStack = [];
  let redoStack = [];

  function notify(changed) {
    if (!changed.size) return;
    for (const sub of [...subs]) {
      if (!subs.has(sub)) continue;
      if (sub.keys) {
        let hit = false;
        for (const k of changed) if (sub.keys.has(k)) { hit = true; break; }
        if (!hit) continue;
      }
      sub.fn(state, changed);
    }
  }

  function get() {
    return state;
  }

  /** Shallow merge. Objects and arrays always count as changed; primitives only when different. */
  function set(patch) {
    const changed = new Set();
    const next = { ...state };
    for (const [k, v] of Object.entries(patch || {})) {
      const isObj = typeof v === 'object' && v !== null;
      if (isObj || !Object.is(state[k], v)) changed.add(k);
      next[k] = v;
    }
    state = next;
    notify(changed);
  }

  /**
   * Change the show. fn mutates a deep copy; the previous show becomes an undo step.
   * Pass {undo:false} for in-progress edits (a drag) that should not create a step.
   */
  function update(fn, { label = '', undo = true } = {}) {
    if (!state.show) return false;
    const draft = clone(state.show);
    fn(draft);
    // The old show object is no longer referenced by the state, so it can be the snapshot as is.
    if (undo) {
      undoStack.push({ show: state.show, label });
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = [];
    }
    const changed = new Set(['show']);
    if (!state.dirty) changed.add('dirty');
    state = { ...state, show: draft, dirty: true };
    notify(changed);
    return true;
  }

  function restore(from, to) {
    if (!from.length || !state.show) return null;
    const step = from.pop();
    to.push({ show: state.show, label: step.label });
    if (to.length > MAX_HISTORY) to.shift();
    const changed = new Set(['show']);
    if (!state.dirty) changed.add('dirty');
    state = { ...state, show: step.show, dirty: true };
    notify(changed);
    return step.label || '';
  }

  /** @returns {string|null} label of the undone step, or null if nothing to undo */
  function undo() {
    return restore(undoStack, redoStack);
  }
  function redo() {
    return restore(redoStack, undoStack);
  }

  function subscribe(fn, keys) {
    const sub = { fn, keys: keys && keys.length ? new Set(keys) : null };
    subs.add(sub);
    return () => subs.delete(sub);
  }

  /** Forget undo and redo steps. Call after loading a different show. */
  function resetHistory() {
    undoStack = [];
    redoStack = [];
  }

  return {
    get, set, update, undo, redo,
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
    subscribe, resetHistory,
    history: () => ({ undo: undoStack.length, redo: redoStack.length }),
  };
}
