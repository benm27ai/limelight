import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../core/compile.js';
import { newSegment, segmentUri, validateShow, FILE_URI_PREFIX } from '../core/model.js';
import { baseShow, addFixture } from './fixtures.js';

const KEY = 'abcdefghijklmnopqrstuvwxyz012345.mp3';

test('a new song plays from Spotify by default', () => {
  const seg = newSegment({ uri: 'spotify:track:abc' });
  assert.equal(seg.playFile, false);
  assert.equal(seg.fileKey, '');
  assert.equal(segmentUri(seg), 'spotify:track:abc');
});

test('segmentUri picks the stored file only when both the switch and the file are there', () => {
  const base = { uri: 'spotify:track:abc' };
  assert.equal(segmentUri({ ...base, playFile: true, fileKey: KEY }), FILE_URI_PREFIX + KEY);
  assert.equal(segmentUri({ ...base, playFile: false, fileKey: KEY }), 'spotify:track:abc');
  assert.equal(segmentUri({ ...base, playFile: true, fileKey: '' }), 'spotify:track:abc');
  assert.equal(segmentUri({ playFile: false }), ''); // shows saved before this feature
});

test('compile sends the file address to the engine', () => {
  const show = baseShow();
  show.segments[0].uri = 'spotify:track:abc';
  assert.equal(compile(show).segments[0].uri, 'spotify:track:abc');
  show.segments[0].playFile = true;
  show.segments[0].fileKey = KEY;
  assert.equal(compile(show).segments[0].uri, `limelight-file:${KEY}`);
});

test('validateShow: a file song needs no Spotify link, but needs the file on Home Assistant', () => {
  const show = baseShow();
  show.speaker = 'media_player.living_room';
  addFixture(show);
  const seg = show.segments[0];
  seg.uri = '';
  const about = (s) => validateShow(s).filter((p) => /Song 1/.test(p.message)).map((p) => p.message);
  assert.match(about(show)[0], /no Spotify link/);
  seg.playFile = true;
  assert.match(about(show)[0], /not on Home Assistant yet/);
  seg.fileKey = KEY;
  assert.deepEqual(about(show), []);
});
