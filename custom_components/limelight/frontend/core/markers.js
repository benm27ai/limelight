// Home Assistant markers: points on the timeline that run a scene, script, automation or light
// effect the user made. Pure module. See SPEC.md section 3.2 (markers) and model.newMarker.

import { REVEAL, entitiesOf, showDuration } from './model.js';
import { resolveTimeline } from './render.js';

/** Entity domains a pick can use, in the order the picker lists them. */
export const PICK_DOMAINS = ['scene', 'script', 'automation', 'light'];

const GROUP_NAMES = { scene: 'Scenes', script: 'Scripts', automation: 'Automations', light: 'Light effects' };
const NOT_EFFECTS = new Set(['off', 'none', '']);

const domainOf = (entity) => String(entity || '').split('.', 1)[0];

/**
 * The Home Assistant call a pick makes, or null if the pick is empty or incomplete.
 * @param {{entity:string, effect?:string}|null} pick
 * @returns {{service:string, entity_ids:string[], data:object}|null}
 */
export function pickCall(pick) {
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
  if (!pick || !pick.entity) return '';
  return pick.effect ? `${pick.entity}|${pick.effect}` : pick.entity;
}

/** Inverse of pickValue. An empty value gives null. */
export function parsePickValue(value) {
  const v = String(value || '');
  if (!v) return null;
  const bar = v.indexOf('|');
  if (bar < 0) return { entity: v };
  return { entity: v.slice(0, bar), effect: v.slice(bar + 1) };
}

const nameOf = (states, entity) => states?.[entity]?.attributes?.friendly_name || entity;

/** Plain label for a pick, e.g. "Christmas Tree: Night Sky" or "Living Room Bright". */
export function pickLabel(pick, states) {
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
export function pickOptions(states) {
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
  return PICK_DOMAINS
    .map((d) => ({ label: GROUP_NAMES[d], options: groups[d].sort((x, y) => x.label.localeCompare(y.label)) }))
    .filter((g) => g.options.length);
}

/** The picks a marker uses, with what each is for. */
export function markerPicks(marker) {
  if (marker.kind === 'reveal') {
    return [['a', marker.a], ['b', marker.b], ['rehearsal', marker.rehearsal]].filter(([, p]) => p && p.entity);
  }
  return marker.run && marker.run.entity ? [['run', marker.run]] : [];
}

/** Display name of a marker. */
export function markerName(marker, states) {
  if (marker.name) return marker.name;
  if (marker.kind === 'reveal') return 'Reveal';
  return marker.run && marker.run.entity ? pickLabel(marker.run, states) : 'Marker';
}

/**
 * Light entities a pick changes, as far as Home Assistant tells us: the light itself for an
 * effect, the scene's members for a scene. Scripts and automations are unknown (empty).
 */
export function pickTouches(pick, states) {
  if (!pick || !pick.entity) return [];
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
    const name = markerName(m, states);
    const add = (level, message) => out.push({ level, fixtureId: null, markerId: m.id, t: Math.min(Math.max(m.t, 0), total), message });
    if (m.t > total + 0.01) add('warn', `${name} is after the end of the show, so it will not run.`);
    if (m.kind === 'reveal') {
      if (!pickCall(m.a) || !pickCall(m.b)) add('warn', `${name} needs something to run for both answers.`);
    } else if (!pickCall(m.run)) {
      add('warn', `${name} has nothing to run yet.`);
    }

    const touched = new Set();
    for (const [, pick] of markerPicks(m)) {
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
