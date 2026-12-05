import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../app/store.js';

const showDoc = () => ({ id: 's1', name: 'One', tracks: [], fixtures: [] });

test('set merges and notifies with changed keys', () => {
  const store = createStore();
  const calls = [];
  store.subscribe((s, keys) => calls.push([s.t, [...keys].sort()]));
  store.set({ t: 3, zoom: 10 });
  assert.equal(store.get().t, 3);
  assert.equal(store.get().zoom, 10);
  assert.equal(store.get().snap, 'beat');
  assert.deepEqual(calls, [[3, ['t', 'zoom']]]);
  store.set({ t: 3 }); // unchanged primitive: no call
  assert.equal(calls.length, 1);
});

test('subscribe key filter and unsubscribe', () => {
  const store = createStore();
  let tCalls = 0, allCalls = 0;
  const offT = store.subscribe(() => tCalls++, ['t']);
  store.subscribe(() => allCalls++);
  store.set({ zoom: 8 });
  assert.equal(tCalls, 0);
  assert.equal(allCalls, 1);
  store.set({ t: 1, zoom: 9 });
  assert.equal(tCalls, 1);
  offT();
  store.set({ t: 2 });
  assert.equal(tCalls, 1);
  assert.equal(allCalls, 3);
});

test('changed keys is a Set', () => {
  const store = createStore();
  let seen;
  store.subscribe((_s, keys) => { seen = keys; });
  store.set({ playing: 'preview' });
  assert.ok(seen instanceof Set);
  assert.ok(seen.has('playing'));
});

test('update mutates a copy, sets dirty, and undo/redo walk the history', () => {
  const store = createStore({ show: showDoc() });
  const original = store.get().show;
  const keysSeen = [];
  store.subscribe((_s, keys) => keysSeen.push([...keys].sort()));
  assert.equal(store.canUndo(), false);
  store.update((s) => { s.name = 'Two'; }, { label: 'Rename' });
  assert.equal(original.name, 'One', 'original is untouched');
  assert.equal(store.get().show.name, 'Two');
  assert.equal(store.get().dirty, true);
  assert.deepEqual(keysSeen[0], ['dirty', 'show']);
  store.update((s) => { s.name = 'Three'; });
  assert.deepEqual(keysSeen[1], ['show'], 'dirty did not change the second time');
  assert.equal(store.canUndo(), true);
  assert.equal(store.undo(), '');
  assert.equal(store.get().show.name, 'Two');
  assert.equal(store.canRedo(), true);
  assert.equal(store.undo(), 'Rename');
  assert.equal(store.get().show.name, 'One');
  assert.equal(store.canUndo(), false);
  assert.equal(store.undo(), null);
  store.redo();
  assert.equal(store.get().show.name, 'Two');
  store.redo();
  assert.equal(store.get().show.name, 'Three');
  assert.equal(store.canRedo(), false);
});

test('a new update clears the redo stack', () => {
  const store = createStore({ show: showDoc() });
  store.update((s) => { s.name = 'A'; });
  store.undo();
  assert.equal(store.canRedo(), true);
  store.update((s) => { s.name = 'B'; });
  assert.equal(store.canRedo(), false);
});

test('update with undo:false adds no history step', () => {
  const store = createStore({ show: showDoc() });
  store.update((s) => { s.name = 'Drag'; }, { undo: false });
  assert.equal(store.canUndo(), false);
  assert.equal(store.get().show.name, 'Drag');
  assert.equal(store.get().dirty, true);
});

test('update does nothing without a show', () => {
  const store = createStore();
  let called = false;
  assert.equal(store.update(() => { called = true; }), false);
  assert.equal(called, false);
});

test('history is capped at 100 snapshots', () => {
  const store = createStore({ show: { id: 's', n: 0 } });
  for (let i = 1; i <= 130; i++) store.update((s) => { s.n = i; });
  assert.equal(store.history().undo, 100);
  let steps = 0;
  while (store.canUndo()) { store.undo(); steps++; }
  assert.equal(steps, 100);
  assert.equal(store.get().show.n, 30);
});

test('snapshots are independent of later edits', () => {
  const store = createStore({ show: { id: 's', tracks: [{ clips: [1] }] } });
  store.update((s) => { s.tracks[0].clips.push(2); });
  store.update((s) => { s.tracks[0].clips.push(3); });
  store.undo();
  assert.deepEqual(store.get().show.tracks[0].clips, [1, 2]);
  store.undo();
  assert.deepEqual(store.get().show.tracks[0].clips, [1]);
});

test('resetHistory clears both stacks', () => {
  const store = createStore({ show: showDoc() });
  store.update((s) => { s.name = 'x'; });
  store.undo();
  store.resetHistory();
  assert.equal(store.canUndo(), false);
  assert.equal(store.canRedo(), false);
});
