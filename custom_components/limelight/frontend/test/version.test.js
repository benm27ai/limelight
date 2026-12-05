import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VERSION, ENGINE_VERSION, compareVersions, versionNote } from '../app/version.js';

const build = (version, engine) => ({ version, engine });

test('VERSION and ENGINE_VERSION look like dotted versions, engine not ahead', () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
  assert.match(ENGINE_VERSION, /^\d+\.\d+\.\d+$/);
  assert.ok(compareVersions(ENGINE_VERSION, VERSION) <= 0);
});

test('compareVersions orders by number, not text', () => {
  assert.equal(compareVersions('0.2.1', '0.2.1'), 0);
  assert.equal(compareVersions('0.2.0', '0.2.1'), -1);
  assert.equal(compareVersions('0.10.0', '0.9.9'), 1);
  assert.equal(compareVersions('1.0', '1.0.0'), 0);
});

test('everything matches, or the demo: plain note', () => {
  for (const server of ['0.2.1', null, '']) {
    const n = versionNote(build('0.2.1', '0.2.1'), server, build('0.2.1', '0.2.1'));
    assert.equal(n.text, 'v0.2.1');
    assert.equal(n.extra, '');
    assert.equal(n.warn, false);
  }
});

test('editor-only update without a restart: no warning', () => {
  const n = versionNote(build('0.2.2', '0.2.1'), '0.2.1', build('0.2.2', '0.2.1'));
  assert.equal(n.warn, false);
  assert.equal(n.extra, '');
  assert.match(n.title, /no restart is needed/);
});

test('engine changed since Home Assistant started: restart', () => {
  const n = versionNote(build('0.2.3', '0.2.3'), '0.2.2', null);
  assert.equal(n.extra, 'restart Home Assistant');
  assert.equal(n.warn, true);
  assert.match(n.title, /still running 0\.2\.2/);
});

test('installed files newer than the page: refresh', () => {
  const n = versionNote(build('0.2.2', '0.2.1'), '0.2.1', build('0.2.3', '0.2.1'));
  assert.equal(n.text, 'v0.2.2');
  assert.equal(n.extra, 'refresh page');
  assert.equal(n.warn, true);
  assert.match(n.title, /0\.2\.3 is installed/);
});

test('installed engine change beats a stale page: restart first', () => {
  const n = versionNote(build('0.2.2', '0.2.1'), '0.2.1', build('0.2.3', '0.2.3'));
  assert.equal(n.extra, 'restart Home Assistant');
  assert.match(n.title, /then reload this page/);
});

test('page older than Home Assistant, installed check unavailable: refresh', () => {
  const n = versionNote(build('0.2.0', '0.2.0'), '0.2.1', null);
  assert.equal(n.extra, 'refresh page');
  assert.match(n.title, /0\.2\.1 is installed/);
});
