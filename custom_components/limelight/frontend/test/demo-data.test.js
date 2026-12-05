import test from 'node:test';
import assert from 'node:assert/strict';
import { demoShow } from '../app/demo-data.js';
import { compile } from '../core/compile.js';
import { validateShow } from '../core/model.js';

test('demo show stays within the command limit with no warnings', () => {
  const c = compile(demoShow());
  assert.ok(c.health.peak <= 10, `peak was ${c.health.peak}`);
  assert.equal(c.health.warnings.length, 0, JSON.stringify(c.health.warnings.slice(0, 3)));
});

test('demo clips do not overlap within a track', () => {
  for (const tr of demoShow().tracks) {
    let end = -Infinity;
    for (const c of tr.clips) {
      assert.ok(c.start >= end - 1e-9, `overlap in ${tr.id} at ${c.start}`);
      end = c.start + c.dur;
    }
  }
});

test('demo show has no validation errors', () => {
  assert.deepEqual(validateShow(demoShow()).filter((p) => p.level === 'error'), []);
});

test('demo reveal: tree at 2:36, the rest later', () => {
  const show = demoShow();
  const reveal = (id) => show.tracks.find((t) => t.target.id === id).clips.find((c) => c.effect === 'reveal');
  assert.equal(reveal('fx_tree').start, 156);
  assert.ok(reveal('fx_tv').start >= 159);
});
