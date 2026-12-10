// Home Assistant markers: points on the timeline that run a scene, script, automation or light
// effect the user made. Pure module. See SPEC.md section 3.2 (markers) and model.newMarker.

import { REVEAL, entitiesOf, showDuration } from './model.js';
import { resolveTimeline } from './render.js';

/** Entity domains a pick can use, in the order the picker lists them. */
export const PICK_DOMAINS = ['scene', 'script', 'automation', 'light'];

const GROUP_NAMES = { scene: 'Scenes', script: 'Scripts', automation: 'Automations', light: 'Light effects' };
const NOT_EFFECTS = new Set(['off', 'none', '']);

const domainOf = (entity) => String(entity || '').split('.', 1)[0];

/** Videos a pick can show on the TV besides the show's own: black, and closing the cast player. */
export const TV_BUILTINS = { black: 'Black screen', off: 'Close the video on the TV' };

/** Label of a TV video: a built-in, or one of the show's videos (Screen tab). */
export function videoLabel(video, show) {
  if (TV_BUILTINS[video]) return TV_BUILTINS[video];
  const v = (show?.screen?.videos || []).find((x) => x.key === video);
  return v ? v.label : 'A video that is gone';
}

/**
 * The Home Assistant call a pick makes, or null if the pick is empty or incomplete.
 * A pick is {entity, effect?} or, for the TV, {video} (a video key, 'black' or 'off'),
 * which plays on the show's TV (show.screen.player) through limelight.screen.
 * @param {{entity?:string, effect?:string, video?:string}|null} pick
 * @param {object|null} show  needed for TV picks
 * @returns {{service:string, entity_ids:string[], data:object}|null}
 */
export function pickCall(pick, show = null) {
  if (pick && pick.video) {
    const player = show?.screen?.player;
    return player ? { service: 'limelight.screen', entity_ids: [player], data: { video: String(pick.video) } } : null;
  }
  if (!pick || !pick.entity) return null;
  const entity = String(pick.entity);
  switch (domainOf(entity)) {
    case 'scene': return { service: 'scene.turn_on', entity_ids: [entity], data: {} };
    case 'script': return { service: 'script.turn_on', entity_ids: [entity], data: {} };
    case 'automation': return { service: 'automation.trigger', entity_ids: [entity], data: {} };
    case 'light': return pick.effect ? { service: 'light.turn_on', entity_ids: [entity], data: { effect: String(pick.effect) } } : null;
    default: return null;
  }
}

/** Value of a pick in a <select>: the entity id, plus "|effect" for a light effect. */
export function pickValue(pick) {
  if (pick && pick.video) return `video:${pick.video}`;
  if (!pick || !pick.entity) return '';
  return pick.effect ? `${pick.entity}|${pick.effect}` : pick.entity;
}

/** Inverse of pickValue. An empty value gives null. */
export function parsePickValue(value) {
  const v = String(value || '');
  if (!v) return null;
  if (v.startsWith('video:')) return { video: v.slice(6) };
  const bar = v.indexOf('|');
  if (bar < 0) return { entity: v };
  return { entity: v.slice(0, bar), effect: v.slice(bar + 1) };
}

const nameOf = (states, entity) => states?.[entity]?.attributes?.friendly_name || entity;

/** Plain label for a pick, e.g. "Christmas Tree: Night Sky" or "Living Room Bright". */
export function pickLabel(pick, states, show = null) {
  if (pick && pick.video) return `TV: ${videoLabel(pick.video, show)}`;
  if (!pick || !pick.entity) return 'Nothing';
  const name = nameOf(states, pick.entity);
  return pick.effect ? `${name}: ${pick.effect}` : name;
}

/** Effects a light offers, without "off". */
export function lightEffects(entityState) {
  const list = entityState?.attributes?.effect_list;
  if (!Array.isArray(list)) return [];
  return list.map(String).filter((e) => !NOT_EFFECTS.has(e.trim().toLowerCase()));
}

/**
 * Everything a pick can choose from, grouped for a <select>.
 * @returns {{label:string, options:{value:string, label:string}[]}[]}  empty groups left out
 */
export function pickOptions(states, show = null) {
  const tv = [];
  if (show && show.screen) {
    for (const v of show.screen.videos || []) tv.push({ value: pickValue({ video: v.key }), label: `Play ${v.label}` });
    for (const [key, label] of Object.entries(TV_BUILTINS)) tv.push({ value: pickValue({ video: key }), label });
  }
  const groups = Object.fromEntries(PICK_DOMAINS.map((d) => [d, []]));
  for (const [entity, st] of Object.entries(states || {})) {
    const d = domainOf(entity);
    if (!groups[d]) continue;
    if (d === 'light') {
      for (const effect of lightEffects(st)) {
        groups.light.push({ value: pickValue({ entity, effect }), label: `${nameOf(states, entity)}: ${effect}` });
      }
    } else {
      groups[d].push({ value: entity, label: nameOf(states, entity) });
    }
  }
  return [
    { label: 'On the TV', options: tv },
    ...PICK_DOMAINS.map((d) => ({ label: GROUP_NAMES[d], options: groups[d].sort((x, y) => x.label.localeCompare(y.label)) })),
  ].filter((g) => g.options.length);
}

/** The picks a marker uses, with what each is for. */
export function markerPicks(marker) {
  if (marker.kind === 'reveal') {
    return [['a', marker.a], ['b', marker.b], ['rehearsal', marker.rehearsal]].filter(([, p]) => p && (p.entity || p.video));
  }
  return marker.run && (marker.run.entity || marker.run.video) ? [['run', marker.run]] : [];
}

/** Display name of a marker. */
export function markerName(marker, states, show = null) {
  if (marker.name) return marker.name;
  if (marker.kind === 'reveal') return 'Reveal';
  return marker.run && (marker.run.entity || marker.run.video) ? pickLabel(marker.run, states, show) : 'Marker';
}

/**
 * Light entities a pick changes, as far as Home Assistant tells us: the light itself for an
 * effect, the scene's members for a scene. Scripts and automations are unknown (empty).
 */
export function pickTouches(pick, states) {
  if (!pick || !pick.entity) return []; // TV videos change no lights
  const d = domainOf(pick.entity);
  if (d === 'light') return [pick.entity];
  if (d === 'scene') {
    const members = states?.[pick.entity]?.attributes?.entity_id;
    return Array.isArray(members) ? members.map(String) : [];
  }
  return [];
}

const isRevealClip = (c) => c.effect === 'reveal' || c.color === REVEAL || c.color2 === REVEAL;

/**
 * Problems with the show's markers. Same shape as compile's health warnings, plus markerId.
 * @param {object} show
 * @param {object|null} states  Home Assistant states; null skips the checks that need them
 * @returns {{level:'warn'|'error', fixtureId:null, markerId:string, t:number, message:string}[]}
 */
export function markerWarnings(show, states = null) {
  const out = [];
  const markers = (show.markers || []).slice().sort((x, y) => x.t - y.t);
  if (!markers.length) return out;
  const total = showDuration(show);
  const timelines = new Map();
  const timelineOf = (fid) => {
    if (!timelines.has(fid)) timelines.set(fid, resolveTimeline(show, fid));
    return timelines.get(fid);
  };

  for (const m of markers) {
    const name = markerName(m, states, show);
    const add = (level, message) => out.push({ level, fixtureId: null, markerId: m.id, t: Math.min(Math.max(m.t, 0), total), message });
    if (m.t > total + 0.01) add('warn', `${name} is after the end of the show, so it will not run.`);
    const tvPicks = markerPicks(m).filter(([, p]) => p.video);
    const player = show.screen?.player;
    if (tvPicks.length && !player) add('error', `${name} plays on the TV. Pick your TV on the Screen tab first.`);
    else if (tvPicks.length && states && !states[player]) add('error', `${name}: Home Assistant has nothing called ${player}. Pick your TV again on the Screen tab.`);
    for (const [, p] of tvPicks) {
      if (!TV_BUILTINS[p.video] && !(show.screen?.videos || []).some((v) => v.key === p.video)) {
        add('error', `${name} plays a video that is no longer on the Screen tab. Pick it again.`);
      }
    }
    if (m.kind === 'reveal') {
      if ((!pickCall(m.a, show) && !(m.a && m.a.video)) || (!pickCall(m.b, show) && !(m.b && m.b.video))) {
        add('warn', `${name} needs something to run for both answers.`);
      }
    } else if (!pickCall(m.run, show) && !(m.run && m.run.video)) {
      add('warn', `${name} has nothing to run yet.`);
    }

    const touched = new Set();
    for (const [, pick] of markerPicks(m)) {
      if (pick.video) continue;
      if (states && !states[pick.entity]) {
        add('error', `${name}: Home Assistant has nothing called ${pick.entity}. Pick it again.`);
        continue;
      }
      for (const e of pickTouches(pick, states)) touched.add(e);
    }
    if (!touched.size) continue;
    for (const f of show.fixtures) {
      if (!entitiesOf(f).some((e) => touched.has(e))) continue;
      const ivs = timelineOf(f.id);
      // A clip that ends at the marker is fine: its closing "off" goes out `lead` earlier, and a
      // light cue at the same moment as a marker is sent first.
      const lead = Number.isFinite(f.leadMs) ? f.leadMs / 1000 : 0;
      if (ivs.some((iv) => iv.t1 - lead > m.t + 0.01 && iv.t0 < total)) {
        add('warn', `${f.name} has clips at or after ${name}. They will change it after ${name} runs, so end them before the marker.`);
      }
      if (m.kind === 'reveal' && ivs.some((iv) => isRevealClip(iv.clip))) {
        add('warn', `${f.name} also has a color reveal clip. Remove it, or it will fight ${name}.`);
      }
    }
  }
  return out;
}
