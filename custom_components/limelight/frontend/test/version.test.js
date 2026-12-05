import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VERSION, compareVersions, versionNote } from '../app/version.js';

test('VERSION looks like a dotted version', () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
});

test('compareVersions orders by number, not text', () => {
  assert.equal(compareVersions('0.2.1', '0.2.1'), 0);
  assert.equal(compareVersions('0.2.0', '0.2.1'), -1);
  assert.equal(compareVersions('0.10.0', '0.9.9'), 1);
  assert.equal(compareVersions('1.0', '1.0.0'), 0);
});

test('matching or unknown server version: plain note', () => {
  for (const server of ['0.2.1', null, '']) {
    const n = versionNote('0.2.1', server);
    assert.equal(n.text, 'v0.2.1');
    assert.equal(n.extra, '');
    assert.equal(n.warn, false);
  }
});

test('page older than Home Assistant: refresh', () => {
  const n = versionNote('0.2.0', '0.2.1');
  assert.equal(n.text, 'v0.2.0');
  assert.equal(n.extra, 'refresh page');
  assert.equal(n.warn, true);
  assert.match(n.title, /running Limelight 0\.2\.1/);
});

test('page newer than Home Assistant: restart', () => {
  const n = versionNote('0.2.1', '0.2.0');
  assert.equal(n.extra, 'restart Home Assistant');
  assert.equal(n.warn, true);
  assert.match(n.title, /still running 0\.2\.0/);
});
