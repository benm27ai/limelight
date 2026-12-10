import { test } from 'node:test';
import assert from 'node:assert/strict';
import { newShow, newMarker, migrate } from '../core/model.js';
import {
  pickCall, pickValue, parsePickValue, pickLabel, pickOptions, markerWarnings, videoLabel,
} from '../core/markers.js';
import { compile } from '../core/compile.js';
import { baseShow } from './fixtures.js';

const KEY = 'v'.repeat(32) + '.mp4';
const TV = 'media_player.tv_cast';

function showWithTv(over = {}) {
  const show = baseShow();
  show.screen = { ...show.screen, player: TV, videos: [{ key: KEY, label: "It's a girl", duration: 12.34 }], ...over };
  return show;
}

test('a new show has a Screen with a dark TV and no videos; older shows get one too', () => {
  assert.deepEqual(newShow('x').screen, { player: null, videos: [], waiting: null, intro: null, dark: true });
  const old = migrate({ name: 'Old' });
  assert.equal(old.screen.dark, true);
  assert.deepEqual(old.screen.videos, []);
  const kept = migrate({ screen: { player: TV, videos: [{ key: KEY, label: 'A' }, null], intro: KEY, dark: false } });
  assert.equal(kept.screen.player, TV);
  assert.equal(kept.screen.videos.length, 1);
  assert.equal(kept.screen.dark, false);
});

test('a TV pick plays through limelight.screen on the show\'s TV', () => {
  const show = showWithTv();
  assert.deepEqual(pickCall({ video: KEY }, show), { service: 'limelight.screen', entity_ids: [TV], data: { video: KEY } });
  assert.deepEqual(pickCall({ video: 'black' }, show).data, { video: 'black' });
  assert.equal(pickCall({ video: KEY }, baseShow()), null); // no TV picked yet
  assert.equal(pickCall({ video: KEY }), null);
});

test('TV picks round-trip through a select and read plainly', () => {
  const show = showWithTv();
  assert.deepEqual(parsePickValue(pickValue({ video: KEY })), { video: KEY });
  assert.equal(pickLabel({ video: KEY }, {}, show), "TV: It's a girl");
  assert.equal(pickLabel({ video: 'off' }, {}, show), 'TV: Close the video on the TV');
  assert.equal(videoLabel('gone.mp4', show), 'A video that is gone');
});

test('the picker offers the show\'s videos and the built-ins first', () => {
  const [tv] = pickOptions({ 'scene.x': { attributes: { friendly_name: 'X' } } }, showWithTv());
  assert.equal(tv.label, 'On the TV');
  assert.deepEqual(tv.options.map((o) => o.label), ["Play It's a girl", 'Black screen', 'Close the video on the TV']);
  assert.ok(!pickOptions({}, null).some((g) => g.label === 'On the TV'));
});

test('compile passes the TV, the intro and dark to the engine', () => {
  const show = showWithTv({ intro: KEY, dark: true });
  assert.deepEqual(compile(show).screen, { player: TV, intro: `limelight-file:${KEY}`, introSecs: 12.3, dark: true });
  assert.equal(compile(baseShow()).screen, null);
  show.screen.intro = 'missing.mp4';
  assert.equal(compile(show).screen.intro, null);
});

test('a reveal marker with TV videos compiles to a pick of limelight.screen calls', () => {
  const show = showWithTv();
  show.markers = [newMarker({ t: 10, kind: 'reveal', a: { video: KEY }, b: { video: 'black' } })];
  const cue = compile(show).segments[0].cues.find((q) => q.marker);
  assert.deepEqual(cue.reveal.a, { service: 'limelight.screen', entity_ids: [TV], data: { video: KEY } });
  assert.deepEqual(cue.reveal.b.data, { video: 'black' });
});

test('warnings: no TV picked, the TV missing, or a video removed', () => {
  const show = baseShow();
  show.markers = [newMarker({ id: 'm', t: 5, run: { video: KEY } })];
  assert.match(markerWarnings(show, {}).map((w) => w.message).join(' | '), /Pick your TV on the Screen tab first/);

  const withTv = showWithTv();
  withTv.markers = [newMarker({ id: 'm', t: 5, run: { video: 'gone' + KEY } })];
  const msgs = markerWarnings(withTv, {}).map((w) => w.message).join(' | ');
  assert.match(msgs, /nothing called media_player\.tv_cast/);
  assert.match(msgs, /no longer on the Screen tab/);

  withTv.markers = [newMarker({ id: 'm', t: 5, run: { video: KEY } })];
  assert.deepEqual(markerWarnings(withTv, { [TV]: { state: 'off', attributes: {} } }), []);
});
