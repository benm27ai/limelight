// Limelight data model. Pure module: no DOM, no globals. See SPEC.md section 3.
// Every other module imports the shapes and helpers from here. Do not change
// field names without updating SPEC.md.

export const SCHEMA = 1;

/** Effects a clip can use. Order is the order shown in the inspector. */
export const EFFECTS = [
  { id: 'hold', name: 'Hold' },
  { id: 'fade', name: 'Fade' },
  { id: 'pulse', name: 'Pulse' },
  { id: 'twinkle', name: 'Twinkle' },
  { id: 'chase', name: 'Chase' },
  { id: 'rainbow', name: 'Rainbow' },
  { id: 'blackout', name: 'Blackout' },
  { id: 'reveal', name: 'Reveal' },
];

/** Speed classes. minInterval is the shortest gap (s) between two commands to one fixture. */
export const SPEEDS = {
  fast: { label: 'Fast', minInterval: 0.1, defaultLeadMs: 80 },
  steady: { label: 'Steady', minInterval: 0.4, defaultLeadMs: 150 },
  slow: { label: 'Slow', minInterval: 1.5, defaultLeadMs: 450 },
};

export const FIXTURE_KINDS = [
  { id: 'rgb', name: 'Color light' },
  { id: 'white', name: 'White light' },
  { id: 'switch', name: 'On/off plug' },
  { id: 'pair', name: 'Two plugs (one per reveal color)' },
];

export const REVEAL = '$reveal';

export const DEFAULT_PALETTE = ['#FF6FB1', '#58B6FF', '#FFE3B3', '#FFC64A'];

let _uidCounter = 0;
/** Short unique id, e.g. uid('cl') -> "cl_k3f9x2". */
export function uid(prefix) {
  _uidCounter = (_uidCounter + 1) % 1296;
  const rand = Math.floor(Math.random() * 46656).toString(36).padStart(3, '0');
  const stamp = (Date.now() % 46656).toString(36).padStart(3, '0');
  return `${prefix}_${stamp}${rand}${_uidCounter.toString(36)}`;
}

export function defaultLooks() {
  return [
    { id: 'lk_candle', name: 'Candlelight', effect: 'hold', color: '#FFE3B3', color2: '#FFE3B3', brightness: 0.25, brightness2: 0.25, every: 1 },
    { id: 'lk_a', name: 'Pink', effect: 'hold', color: '#FF6FB1', color2: '#FF6FB1', brightness: 0.9, brightness2: 0.9, every: 1 },
    { id: 'lk_b', name: 'Blue', effect: 'hold', color: '#58B6FF', color2: '#58B6FF', brightness: 0.9, brightness2: 0.9, every: 1 },
    { id: 'lk_fade', name: 'Pink to blue', effect: 'fade', color: '#FF6FB1', color2: '#58B6FF', brightness: 0.8, brightness2: 0.8, every: 1 },
    { id: 'lk_pulse', name: 'Pulse', effect: 'pulse', color: '#FF6FB1', color2: '#FF6FB1', brightness: 1, brightness2: 0.15, every: 1 },
    { id: 'lk_twinkle', name: 'Twinkle', effect: 'twinkle', color: '#FFE3B3', color2: '#FFE3B3', brightness: 0.8, brightness2: 0.3, every: 1 },
    { id: 'lk_black', name: 'Blackout', effect: 'blackout', color: '#000000', color2: '#000000', brightness: 0, brightness2: 0, every: 1 },
  ];
}

export function newShow(name = 'New show') {
  return {
    schema: SCHEMA,
    id: uid('sh'),
    name,
    rev: 0,
    updatedAt: new Date().toISOString(),
    speaker: null,
    volume: null,
    musicOffsetMs: 0,
    palette: DEFAULT_PALETTE.slice(),
    reveal: {
      a: { name: 'Pink', color: '#FF6FB1' },
      b: { name: 'Blue', color: '#58B6FF' },
      rehearsalColor: '#FFC64A',
    },
    stage: { photo: null },
    fixtures: [],
    groups: [],
    segments: [],
    tracks: [],
    markers: [],
    screen: newScreen(),
    looks: defaultLooks(),
  };
}

/**
 * The TV part of a show. player: the TV's cast media player. videos: [{key, label, duration}]
 * stored on Home Assistant. waiting: video to loop before the show; intro: video played once
 * when Start is pressed, before the song; dark: black screen during the show.
 */
export function newScreen(partial = {}) {
  return { player: null, videos: [], waiting: null, intro: null, dark: true, ...partial };
}

/** Prefix of a compiled song address that points at a file stored on Home Assistant. */
export const FILE_URI_PREFIX = 'limelight-file:';

/** What the speaker is asked to play for a song: the stored file or the Spotify link. */
export function segmentUri(seg) {
  return seg.playFile && seg.fileKey ? FILE_URI_PREFIX + seg.fileKey : (seg.uri || '');
}

export function newSegment(partial = {}) {
  const trackDuration = partial.trackDuration ?? 180;
  return {
    id: uid('sg'),
    title: '',
    artist: '',
    uri: '',
    playFile: false, // true: the speaker plays the stored file instead of the Spotify link
    fileKey: '', // name of the song file stored on Home Assistant ('' if none)
    fileLabel: '', // the file's original name, for display
    trackDuration,
    in: 0,
    out: trackDuration,
    bpm: 120,
    beatOffset: 0,
    beatsPerBar: 4,
    sections: [],
    peaks: [],
    peaksPerSec: 10,
    gapLook: 'blackout',
    ...partial,
  };
}

export function newFixture(partial = {}) {
  const speed = partial.speed ?? 'fast';
  return {
    id: uid('fx'),
    name: 'Light',
    kind: 'rgb',
    entity: null,
    entityA: null,
    entityB: null,
    speed,
    leadMs: SPEEDS[speed].defaultLeadMs,
    pin: null,
    ...partial,
  };
}

export function newGroup(partial = {}) {
  return { id: uid('gr'), name: 'Group', fixtureIds: [], ...partial };
}

/** @param {{type:'fixture'|'group', id:string}} target */
export function newTrack(target) {
  return { id: uid('tr'), target: { type: target.type, id: target.id }, clips: [] };
}

export function newClip(partial = {}) {
  return {
    id: uid('cl'),
    start: 0,
    dur: 4,
    effect: 'hold',
    color: '#FFE3B3',
    color2: '#58B6FF',
    brightness: 0.8,
    brightness2: 0.15,
    every: 1,
    spread: false, // rainbow on a group: spread the colors across the lights
    fadeOut: 0, // beats. Blackout: fade to dark over this long. Others: fade out when the clip ends
    ...partial,
  };
}

/** Beats for one trip around the rainbow, unless the clip says otherwise. */
export const RAINBOW_EVERY = 16;

/**
 * A Home Assistant marker: a point on the timeline that runs something you made in Home Assistant.
 * kind 'run' runs `run`. kind 'reveal' runs `a` or `b`, whichever matches the sealed answer, or
 * `rehearsal` in rehearsals and when nothing is sealed. A pick is {entity, effect?}: a scene, script
 * or automation, or a light plus one of its effects. See core/markers.js.
 */
export function newMarker(partial = {}) {
  return {
    id: uid('mk'),
    t: 0,
    kind: 'run',
    name: '',
    run: null,
    a: null,
    b: null,
    rehearsal: null,
    ...partial,
  };
}

/** Build a clip from a saved look. */
export function clipFromLook(look, start, dur) {
  return newClip({
    start, dur, effect: look.effect, color: look.color, color2: look.color2,
    brightness: look.brightness, brightness2: look.brightness2, every: look.every, spread: !!look.spread,
    fadeOut: Number(look.fadeOut) || 0,
  });
}

// ---------------------------------------------------------------- time layout

export function segmentDur(seg) {
  return Math.max(0, (seg.out ?? 0) - (seg.in ?? 0));
}

/** Total show length in seconds (sum of the played part of every segment). */
export function showDuration(show) {
  let total = 0;
  for (const seg of show.segments) total += segmentDur(seg);
  return total;
}

/** Show time at which each segment starts. */
export function segmentStarts(show) {
  const out = [];
  let t = 0;
  for (const seg of show.segments) {
    out.push(t);
    t += segmentDur(seg);
  }
  return out;
}

/**
 * Find the segment that plays at show time t.
 * @returns {{index:number, segment:object|null, showStart:number, local:number, trackTime:number}}
 * local = seconds since the segment started; trackTime = position inside the song.
 * t is clamped to the show. With no segments, index is -1 and segment is null.
 */
export function locate(show, t) {
  const segs = show.segments;
  if (!segs.length) return { index: -1, segment: null, showStart: 0, local: 0, trackTime: 0 };
  const total = showDuration(show);
  const tt = Math.min(Math.max(t, 0), total);
  let start = 0;
  for (let i = 0; i < segs.length; i++) {
    const d = segmentDur(segs[i]);
    const last = i === segs.length - 1;
    if (tt < start + d || last) {
      const local = Math.min(Math.max(tt - start, 0), d);
      return { index: i, segment: segs[i], showStart: start, local, trackTime: segs[i].in + local };
    }
    start += d;
  }
  return { index: -1, segment: null, showStart: 0, local: 0, trackTime: 0 };
}

// ------------------------------------------------------------------- lookups

export function fixtureById(show, id) {
  return show.fixtures.find((f) => f.id === id) || null;
}

export function groupById(show, id) {
  return show.groups.find((g) => g.id === id) || null;
}

/** Fixture ids a track target covers. Unknown ids are dropped. */
export function targetFixtureIds(show, target) {
  if (!target) return [];
  if (target.type === 'fixture') return fixtureById(show, target.id) ? [target.id] : [];
  const g = groupById(show, target.id);
  if (!g) return [];
  return g.fixtureIds.filter((id) => fixtureById(show, id));
}

export function targetName(show, target) {
  if (!target) return '';
  if (target.type === 'fixture') return fixtureById(show, target.id)?.name ?? 'Missing light';
  return groupById(show, target.id)?.name ?? 'Missing group';
}

/**
 * How specific a track is. Lower wins when two tracks light the same fixture
 * at the same time: a single fixture (0) beats a small group beats a big group.
 */
export function trackSpecificity(show, track) {
  if (track.target.type === 'fixture') return 0;
  return Math.max(1, targetFixtureIds(show, track.target).length);
}

/** Home Assistant entity ids a fixture drives. */
export function entitiesOf(fixture) {
  const ids = fixture.kind === 'pair' ? [fixture.entityA, fixture.entityB] : [fixture.entity];
  return ids.filter(Boolean);
}

/** Every entity id used by the show, de-duplicated. */
export function showEntities(show) {
  const set = new Set();
  for (const f of show.fixtures) for (const e of entitiesOf(f)) set.add(e);
  return [...set];
}

export function findClip(show, clipId) {
  for (const track of show.tracks) {
    const clip = track.clips.find((c) => c.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
}

/** True if any clip uses the sealed reveal color, or the show has a reveal marker. */
export function hasReveal(show) {
  return show.tracks.some((tr) => tr.clips.some((c) => c.effect === 'reveal' || c.color === REVEAL || c.color2 === REVEAL))
    || (show.markers || []).some((m) => m.kind === 'reveal');
}

// ----------------------------------------------------------- checks, repair

/**
 * Problems that stop a show from running. Empty array means ready.
 * @returns {{level:'error'|'warn', message:string}[]}
 */
export function validateShow(show) {
  const out = [];
  if (!show.speaker) out.push({ level: 'error', message: 'Pick the speaker that plays the music.' });
  if (!show.segments.length) out.push({ level: 'error', message: 'Add at least one song.' });
  show.segments.forEach((seg, i) => {
    if (seg.playFile) {
      if (!seg.fileKey) out.push({ level: 'error', message: `Song ${i + 1} is set to play your file, but the file is not on Home Assistant yet. Open the Music page and choose My file again.` });
    } else if (!seg.uri) out.push({ level: 'error', message: `Song ${i + 1} has no Spotify link.` });
    if (segmentDur(seg) <= 0) out.push({ level: 'error', message: `Song ${i + 1} has no length. Check its start and end.` });
  });
  if (!show.fixtures.length) out.push({ level: 'error', message: 'Add at least one light.' });
  for (const f of show.fixtures) {
    if (!entitiesOf(f).length) out.push({ level: 'error', message: `${f.name} is not linked to a Home Assistant device.` });
    if (f.kind === 'pair' && (!f.entityA || !f.entityB)) out.push({ level: 'warn', message: `${f.name} needs two plugs, one for each reveal color.` });
  }
  if (!show.tracks.some((tr) => tr.clips.length)) out.push({ level: 'warn', message: 'The timeline is empty.' });
  return out;
}

/** Fill in anything missing so older or hand-edited documents load. Returns a new object. */
export function migrate(doc) {
  const base = newShow(doc?.name ?? 'Show');
  const show = { ...base, ...(doc || {}) };
  show.schema = SCHEMA;
  show.reveal = { ...base.reveal, ...(doc?.reveal || {}) };
  show.reveal.a = { ...base.reveal.a, ...(doc?.reveal?.a || {}) };
  show.reveal.b = { ...base.reveal.b, ...(doc?.reveal?.b || {}) };
  show.stage = { ...base.stage, ...(doc?.stage || {}) };
  show.palette = Array.isArray(doc?.palette) && doc.palette.length ? doc.palette.slice() : base.palette;
  show.fixtures = (doc?.fixtures || []).map((f) => ({ ...newFixture({ speed: f.speed }), ...f }));
  show.groups = (doc?.groups || []).map((g) => ({ ...newGroup(), ...g }));
  show.segments = (doc?.segments || []).map((s) => ({ ...newSegment({ trackDuration: s.trackDuration }), ...s }));
  show.tracks = (doc?.tracks || []).map((tr) => ({
    id: tr.id || uid('tr'),
    target: tr.target,
    clips: (tr.clips || []).map((c) => ({ ...newClip(), ...c })),
  }));
  show.markers = (Array.isArray(doc?.markers) ? doc.markers : []).map((m) => ({ ...newMarker(), ...m }));
  show.screen = newScreen(doc?.screen && typeof doc.screen === 'object' ? doc.screen : {});
  show.screen.videos = Array.isArray(show.screen.videos) ? show.screen.videos.filter((v) => v && v.key) : [];
  show.looks = Array.isArray(doc?.looks) && doc.looks.length ? doc.looks : base.looks;
  return show;
}

/** Keep clips ordered by start time inside every track. Mutates the show. */
export function sortClips(show) {
  for (const tr of show.tracks) tr.clips.sort((a, b) => a.start - b.start);
  return show;
}
