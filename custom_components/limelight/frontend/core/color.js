// Color helpers. Pure module. See SPEC.md section 4.

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const byte = (v) => clamp(Math.round(Number.isFinite(v) ? v : 0), 0, 255);

/** '#RRGGBB' (or '#RGB') -> [r,g,b] ints 0..255. Anything unreadable gives black. */
export function hexToRgb(hex) {
  let s = String(hex ?? '').trim().replace(/^#/, '');
  if (s.length === 3) s = s.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return [0, 0, 0];
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}

/** [r,g,b] -> '#RRGGBB' (upper case). */
export function rgbToHex(rgb) {
  const [r, g, b] = rgb;
  return '#' + [r, g, b].map((v) => byte(v).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** Linear RGB mix of two hex colors. k=0 gives a, k=1 gives b. */
export function mixHex(a, b, k) {
  const kk = clamp(Number.isFinite(k) ? k : 0, 0, 1);
  const ra = hexToRgb(a);
  const rb = hexToRgb(b);
  return rgbToHex(ra.map((v, i) => v + (rb[i] - v) * kk));
}

/** Multiply toward black. k=1 keeps the color, k=0 gives black. */
export function scaleHex(hex, k) {
  const kk = clamp(Number.isFinite(k) ? k : 0, 0, 1);
  return rgbToHex(hexToRgb(hex).map((v) => v * kk));
}

/** '$reveal' becomes revealColor (or the show's rehearsal color); anything else is normalised. */
export function resolveColor(color, show, revealColor) {
  if (color === '$reveal') {
    return rgbToHex(hexToRgb(revealColor ?? show?.reveal?.rehearsalColor ?? '#FFC64A'));
  }
  return rgbToHex(hexToRgb(color));
}

function dist(p, q) {
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/**
 * For 'pair' fixtures: which plug(s) should be on to show this color.
 * Nearer to reveal color a -> a only; nearer to b -> b only; if neither is
 * within RGB distance 140, both are on.
 */
export function pairChannels(hex, show) {
  const rgb = hexToRgb(resolveColor(hex, show));
  const da = dist(rgb, hexToRgb(show.reveal.a.color));
  const db = dist(rgb, hexToRgb(show.reveal.b.color));
  if (da <= db && da <= 140) return { a: true, b: false };
  if (db < da && db <= 140) return { a: false, b: true };
  return { a: true, b: true };
}
