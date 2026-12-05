import test from 'node:test';
import assert from 'node:assert/strict';
import { hexToRgb, rgbToHex, mixHex, scaleHex, resolveColor, pairChannels } from '../core/color.js';
import { newShow } from '../core/model.js';

test('hex and rgb round trip', () => {
  for (const hex of ['#000000', '#FFFFFF', '#FF6FB1', '#58B6FF', '#123ABC']) {
    assert.equal(rgbToHex(hexToRgb(hex)), hex);
  }
  assert.deepEqual(hexToRgb('#ff0080'), [255, 0, 128]);
  assert.deepEqual(hexToRgb('#f08'), [255, 0, 136]);
  assert.deepEqual(hexToRgb('nonsense'), [0, 0, 0]);
  assert.equal(rgbToHex([300, -5, 12.4]), '#FF000C');
});

test('mixHex mixes linearly and clamps k', () => {
  assert.equal(mixHex('#000000', '#FFFFFF', 0), '#000000');
  assert.equal(mixHex('#000000', '#FFFFFF', 1), '#FFFFFF');
  assert.equal(mixHex('#000000', '#FFFFFF', 0.5), '#808080');
  assert.equal(mixHex('#FF0000', '#0000FF', 0.5), '#800080');
  assert.equal(mixHex('#102030', '#FFFFFF', -3), '#102030');
  assert.equal(mixHex('#102030', '#FFFFFF', 7), '#FFFFFF');
});

test('scaleHex multiplies toward black', () => {
  assert.equal(scaleHex('#FF8040', 1), '#FF8040');
  assert.equal(scaleHex('#FF8040', 0), '#000000');
  assert.equal(scaleHex('#FF8040', 0.5), '#804020');
});

test('resolveColor handles $reveal', () => {
  const show = newShow();
  assert.equal(resolveColor('$reveal', show), show.reveal.rehearsalColor);
  assert.equal(resolveColor('$reveal', show, '#112233'), '#112233');
  assert.equal(resolveColor('#FF6FB1', show, '#112233'), '#FF6FB1');
});

test('pairChannels picks plug a, plug b, or both', () => {
  const show = newShow();
  assert.deepEqual(pairChannels(show.reveal.a.color, show), { a: true, b: false });
  assert.deepEqual(pairChannels('#FF70B0', show), { a: true, b: false });
  assert.deepEqual(pairChannels(show.reveal.b.color, show), { a: false, b: true });
  assert.deepEqual(pairChannels('#60B0F0', show), { a: false, b: true });
  assert.deepEqual(pairChannels('#00FF00', show), { a: true, b: true });
  assert.deepEqual(pairChannels('#FFFFFF', show), { a: true, b: true });
  assert.deepEqual(pairChannels('$reveal', show), { a: true, b: false });
});
