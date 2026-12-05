// Audio analysis for Limelight: wave peaks, tempo, beat grid and song sections.
// Pure module: no DOM, no Web Audio, no Math.random. See SPEC.md section 4.

const MIN_BPM = 70;
const MAX_BPM = 160;

function clamp(x, lo, hi) {
  return Math.min(hi, Math.max(lo, x));
}

/** Small seeded PRNG (mulberry32). Returns a function giving floats in [0, 1). */
function prng(seed) {
  let a = (Number(seed) || 0) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function foldBpm(bpm) {
  if (!(bpm > 0)) return 120;
  let b = bpm;
  while (b < MIN_BPM) b *= 2;
  while (b > MAX_BPM) b /= 2;
  return b;
}

/**
 * Loudness per slice (RMS), normalised so the loudest slice is 1.
 * @returns {number[]} one value per 1/peaksPerSec seconds
 */
export function peaksFromSamples(samples, sampleRate, peaksPerSec = 10) {
  const n = samples.length;
  if (!n || !(sampleRate > 0)) return [];
  const slice = Math.max(1, Math.floor(sampleRate / peaksPerSec));
  const count = Math.ceil(n / slice);
  const out = new Array(count);
  let max = 0;
  for (let i = 0; i < count; i++) {
    const a = i * slice;
    const b = Math.min(n, a + slice);
    let sum = 0;
    for (let j = a; j < b; j++) sum += samples[j] * samples[j];
    const v = Math.sqrt(sum / (b - a));
    out[i] = v;
    if (v > max) max = v;
  }
  if (max > 0) for (let i = 0; i < count; i++) out[i] /= max;
  return out;
}

/**
 * Onset strength per frame: rise in frame loudness, lightly smoothed.
 * @returns {Float32Array} envRate values per second
 */
export function onsetEnvelope(samples, sampleRate, envRate = 100) {
  const n = samples.length;
  const hop = sampleRate / envRate;
  const frames = Math.floor(n / hop);
  if (frames < 2) return new Float32Array(Math.max(frames, 0));
  const rms = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const a = Math.floor(i * hop);
    const b = Math.min(n, Math.floor((i + 1) * hop));
    let sum = 0;
    for (let j = a; j < b; j++) sum += samples[j] * samples[j];
    rms[i] = b > a ? Math.sqrt(sum / (b - a)) : 0;
  }
  const rise = new Float32Array(frames);
  for (let i = 1; i < frames; i++) rise[i] = Math.max(0, rms[i] - rms[i - 1]);
  const env = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const p = i > 0 ? rise[i - 1] : 0;
    const q = i + 1 < frames ? rise[i + 1] : 0;
    env[i] = 0.25 * p + 0.5 * rise[i] + 0.25 * q;
  }
  return env;
}

/**
 * Tempo and first-beat phase from an onset envelope.
 * @returns {{bpm:number, beatOffset:number, confidence:number}}
 */
export function estimateTempo(envelope, envRate) {
  const n = envelope.length;
  const none = { bpm: 120, beatOffset: 0, confidence: 0 };
  const minLag = Math.max(2, Math.floor((envRate * 60) / MAX_BPM));
  const maxLag = Math.ceil((envRate * 60) / MIN_BPM);
  if (n < maxLag * 3) return none;

  let mean = 0;
  for (let i = 0; i < n; i++) mean += envelope[i];
  mean /= n;
  const x = new Float32Array(n);
  let ac0 = 0;
  for (let i = 0; i < n; i++) {
    x[i] = envelope[i] - mean;
    ac0 += x[i] * x[i];
  }
  if (!(ac0 > 1e-12)) return none;

  const acAt = (lag) => {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += x[i] * x[i + lag];
    return s;
  };

  const ac = new Float64Array(maxLag + 2);
  for (let l = minLag - 1; l <= maxLag + 1; l++) ac[l] = acAt(l);

  // pick the lag, with a mild preference for tempos near 110 bpm
  let best = minLag;
  let bestScore = -Infinity;
  for (let l = minLag; l <= maxLag; l++) {
    const bpm = (envRate * 60) / l;
    const oct = Math.log2(bpm / 110);
    const score = ac[l] * Math.exp(-0.5 * oct * oct);
    if (score > bestScore) {
      bestScore = score;
      best = l;
    }
  }

  const parabolic = (get, l) => {
    const a = get(l - 1);
    const b = get(l);
    const c = get(l + 1);
    const d = a - 2 * b + c;
    if (d >= 0) return l;
    return l + clamp((0.5 * (a - c)) / d, -1, 1);
  };

  let lag = parabolic((l) => ac[l], best);

  // refine using longer multiples of the beat, where a small error shows up less
  for (const m of [2, 4, 8, 16]) {
    const target = lag * m;
    const win = Math.ceil(m * 0.5) + 1;
    const lo = Math.round(target) - win;
    const hi = Math.round(target) + win;
    if (hi + 1 >= n / 2) break;
    const cache = new Map();
    const get = (l) => {
      if (!cache.has(l)) cache.set(l, acAt(l));
      return cache.get(l);
    };
    let pk = lo;
    for (let l = lo; l <= hi; l++) if (get(l) > get(pk)) pk = l;
    if (pk === lo || pk === hi) break;
    lag = parabolic(get, pk) / m;
  }

  const bpm = foldBpm((envRate * 60) / lag);

  // confidence: how far the best lag stands above the typical lag
  const rs = [];
  for (let l = minLag; l <= maxLag; l++) rs.push(ac[l] / ac0);
  rs.sort((p, q) => p - q);
  const median = rs[Math.floor(rs.length / 2)];
  const r = ac[best] / ac0;
  const confidence = clamp(2 * (r - median), 0, 1);

  // phase: where on the beat grid onset energy is greatest
  const period = (envRate * 60) / bpm;
  const at = (pos) => {
    const i = Math.floor(pos);
    if (i < 0 || i + 1 >= n) return 0;
    const f = pos - i;
    return envelope[i] * (1 - f) + envelope[i + 1] * f;
  };
  let bestPhase = 0;
  let bestSum = -Infinity;
  for (let ph = 0; ph < period; ph += 0.25) {
    let sum = 0;
    for (let pos = ph; pos < n - 1; pos += period) sum += at(pos);
    if (sum > bestSum + 1e-12) {
      bestSum = sum;
      bestPhase = ph;
    }
  }
  return { bpm, beatOffset: bestPhase / envRate, confidence };
}

/** Mean loudness (0..1) of the peaks between t0 and t1 seconds. */
export function energyAt(peaks, peaksPerSec, t0, t1) {
  const n = peaks.length;
  if (!n || !(peaksPerSec > 0)) return 0;
  let a = Math.floor(t0 * peaksPerSec + 1e-9);
  let b = Math.ceil(t1 * peaksPerSec - 1e-9);
  a = clamp(a, 0, n - 1);
  b = clamp(b, a + 1, n);
  let sum = 0;
  for (let i = a; i < b; i++) sum += peaks[i];
  return sum / (b - a);
}

/**
 * Split a song into 4 to 9 sections on bar lines, named from energy.
 * @returns {{t:number, name:string}[]}
 */
export function findSections(peaks, peaksPerSec, bpm, beatOffset) {
  const MIN_BARS = 4;
  const MAX_SECTIONS = 9;
  const dur = peaks.length / peaksPerSec;
  const bar = (4 * 60) / (bpm > 0 ? bpm : 120);
  if (!peaks.length) return [{ t: 0, name: 'Verse' }];
  const t0 = (((beatOffset || 0) % bar) + bar) % bar;
  const nBars = Math.floor((dur - t0) / bar + 1e-9);

  // prefix sums of per-bar energy
  const e = [];
  for (let b = 0; b < nBars; b++) e.push(energyAt(peaks, peaksPerSec, t0 + b * bar, t0 + (b + 1) * bar));
  const pre = [0];
  for (let b = 0; b < nBars; b++) pre.push(pre[b] + e[b]);
  const mean = (a, b) => (pre[b] - pre[a]) / (b - a);

  const cands = [];
  for (let b = MIN_BARS; b <= nBars - MIN_BARS; b++) {
    const w = Math.min(4, b, nBars - b);
    cands.push({ b, nov: Math.abs(mean(b, b + w) - mean(b - w, b)) });
  }
  cands.sort((p, q) => q.nov - p.nov || p.b - q.b);
  const maxNov = cands.length ? cands[0].nov : 0;
  const thr = Math.max(0.05, 0.2 * maxNov);
  const picked = [];
  for (const c of cands) {
    if (picked.length >= MAX_SECTIONS - 1) break;
    if (picked.length >= 3 && c.nov < thr) break;
    if (picked.some((p) => Math.abs(p - c.b) < MIN_BARS)) continue;
    picked.push(c.b);
  }
  picked.sort((p, q) => p - q);

  const starts = [0, ...picked.map((b) => t0 + b * bar)];
  const E = starts.map((s, i) => energyAt(peaks, peaksPerSec, s, i + 1 < starts.length ? starts[i + 1] : dur));
  const maxE = Math.max(...E, 1e-9);
  const names = [];
  const last = starts.length - 1;
  for (let i = 0; i <= last; i++) {
    let name;
    if (i === 0) {
      name = E[0] < 0.75 * maxE ? 'Intro' : 'Verse';
    } else if (i === last) {
      if (E[i] < 0.8 * maxE || E[i] < 0.95 * E[i - 1]) name = 'Outro';
      else name = E[i] >= 0.9 * maxE ? 'Drop' : 'Verse';
    } else if (E[i] >= 0.85 * maxE) {
      name = 'Drop';
    } else if (names[i - 1] === 'Drop' && E[i] < 0.8 * E[i - 1]) {
      name = 'Breakdown';
    } else if (E[i + 1] > 1.15 * E[i]) {
      name = 'Build';
    } else {
      name = 'Verse';
    }
    names.push(name);
  }
  return starts.map((t, i) => ({ t, name: names[i] }));
}

/**
 * Tempo from taps: median gap between taps. Needs at least 4 taps.
 * @returns {{bpm:number, beatOffset:number}|null}
 */
export function tapTempo(tapTimesSec) {
  const taps = (tapTimesSec || []).filter(Number.isFinite).sort((a, b) => a - b);
  if (taps.length < 4) return null;
  const gaps = [];
  for (let i = 1; i < taps.length; i++) gaps.push(taps[i] - taps[i - 1]);
  gaps.sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const median = gaps.length % 2 ? gaps[mid] : (gaps[mid - 1] + gaps[mid]) / 2;
  if (!(median > 0)) return null;
  return { bpm: 60 / median, beatOffset: taps[0] };
}

/**
 * The one call the UI makes after decoding a song.
 * @param {Float32Array} samples mono
 */
export function analyzeSamples(samples, sampleRate) {
  const peaksPerSec = 10;
  const duration = samples.length / sampleRate;
  const peaks = peaksFromSamples(samples, sampleRate, peaksPerSec);
  const envRate = 100;
  const env = onsetEnvelope(samples, sampleRate, envRate);
  const { bpm, beatOffset, confidence } = estimateTempo(env, envRate);
  const sections = findSections(peaks, peaksPerSec, bpm, beatOffset);
  return { duration, peaks, peaksPerSec, bpm, beatOffset, confidence, sections };
}

// ------------------------------------------------------------ fake songs

/** Loudness shape of a fake song, f = 0..1 through the song. */
function energyCurve(f) {
  if (f < 0.1) return 0.25;
  if (f < 0.28) return 0.5;
  if (f < 0.42) return 0.5 + 0.35 * ((f - 0.28) / 0.14);
  if (f < 0.62) return 1;
  if (f < 0.72) return 0.4;
  if (f < 0.9) return 1;
  return 0.45 - 0.2 * ((f - 0.9) / 0.1);
}

/** Fake peaks for demos and tests: intro, build, drop, breakdown, drop, outro. */
export function synthPeaks(durationSec, bpm, seed, peaksPerSec = 10) {
  const rand = prng(seed);
  const count = Math.max(0, Math.ceil(durationSec * peaksPerSec));
  const out = new Array(count);
  let max = 0;
  for (let i = 0; i < count; i++) {
    const t = i / peaksPerSec;
    const phase = ((t * bpm) / 60) % 1;
    const e = energyCurve(t / durationSec);
    const v = clamp(e * (0.85 + 0.15 * Math.exp(-phase * 4)) + (rand() - 0.5) * 0.06 * e, 0, 1);
    out[i] = v;
    if (v > max) max = v;
  }
  if (max > 0) for (let i = 0; i < count; i++) out[i] /= max;
  return out;
}

/** Fake audio: a click on every beat, louder in loud sections, accent on each bar. */
export function synthSamples(durationSec, bpm, beatOffset, seed, sampleRate = 8000) {
  const rand = prng(seed);
  const n = Math.max(0, Math.round(durationSec * sampleRate));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = (rand() - 0.5) * 0.02;
  const period = 60 / bpm;
  const burst = Math.round(0.05 * sampleRate);
  for (let k = 0; ; k++) {
    const tb = beatOffset + k * period;
    if (tb >= durationSec) break;
    const amp = 0.9 * energyCurve(tb / durationSec) * (k % 4 === 0 ? 1 : 0.7);
    const s0 = Math.round(tb * sampleRate);
    for (let j = 0; j < burst && s0 + j < n; j++) {
      out[s0 + j] += Math.sin((2 * Math.PI * 1000 * j) / sampleRate) * Math.exp(-j / (sampleRate * 0.008)) * amp;
    }
  }
  return out;
}
