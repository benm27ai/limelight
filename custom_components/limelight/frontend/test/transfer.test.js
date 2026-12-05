import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showFile, showFileName, readShowFile, FILE_FORMAT } from '../core/transfer.js';
import { newShow, newMarker } from '../core/model.js';

const meta = { appVersion: '0.4.0', exportedAt: '2026-12-05T03:00:00.000Z' };

test('a show survives a round trip through a file, as a new show', () => {
  const show = newShow('Baby reveal');
  show.rev = 17;
  show.markers = [newMarker({ t: 3, kind: 'reveal', a: { entity: 'scene.pink' } })];
  const text = JSON.stringify(showFile(show, meta));
  const back = readShowFile(text, { newId: 'sh_new' });
  assert.equal(back.id, 'sh_new');
  assert.equal(back.rev, 0);
  assert.equal(back.name, 'Baby reveal (imported)');
  assert.deepEqual(back.markers[0].a, { entity: 'scene.pink' });
  assert.deepEqual(back.reveal, show.reveal);
});

test('the file says what it is and never holds a sealed answer', () => {
  const file = showFile(newShow('X'), meta);
  assert.equal(file.format, FILE_FORMAT);
  assert.equal(file.appVersion, '0.4.0');
  assert.ok(!/choice|sealed/i.test(JSON.stringify(file)));
});

test('a bare show document can be imported too', () => {
  const show = newShow('Bare');
  assert.equal(readShowFile(JSON.stringify(show), { newId: 'n' }).name, 'Bare (imported)');
});

test('anything else is refused with a plain message', () => {
  assert.throws(() => readShowFile('not json', { newId: 'n' }), /not a Limelight show/);
  assert.throws(() => readShowFile('{"hello":1}', { newId: 'n' }), /not a Limelight show/);
  const future = JSON.stringify({ format: FILE_FORMAT, formatVersion: 99, show: newShow('F') });
  assert.throws(() => readShowFile(future, { newId: 'n' }), /newer Limelight/);
});

test('file names are safe and dated', () => {
  assert.equal(showFileName({ name: 'Baby: reveal / v2' }, '2026-12-05T03:00:00Z'), 'Baby reveal v2 2026-12-05.limelight.json');
  assert.equal(showFileName({ name: '' }), 'Show.limelight.json');
});
