// Turns a show into the flat cue list the engine plays. Pure module.
// See SPEC.md section 4 (core/compile.js).

import {
  SPEEDS, FILE_URI_PREFIX, entitiesOf, segmentDur, segmentStarts, segmentUri, showDuration, showEntities,
} from './model.js';
import { hexToRgb, pairChannels } from './color.js';
import { commands, degraded, fadeOutSeconds } from './effects.js';
import { resolveTimeline } from './render.js';
import { pickCall } from './markers.js';

const GAP_JOIN = 0.05;
const MERGE_MS = 5;
const MAX_BUSY_WARNINGS = 50;

const round2 = (v) => Math.round((Number.isFinite(v) ? v : 0) * 100) / 100;
const round3 = (v) => Math.round(v * 1000) / 1000;
const toMs = (t) => Math.round(t * 1000);
const domainOf = (entity) => (String(entity).startsWith('switch.') ? 'switch' : 'light');
const briByte = (b) => Math.min(255, Math.max(1, Math.round((Number.isFinite(b) ? b : 0) * 255)));

/**
 * Turn one command into single-entity cue items for a fixture.
 * Item = { service, entity|null, entities:[], data, reveal?, kind:'on'|'off'|'reveal' }
 */
function itemsFromCommand(f, c, show) {
  const out = [];
  const on = c.on;
  if (f.kind === 'rgb' || f.kind === 'white') {
    if (!f.entity) return out;
    if (!on) {
      out.push({ service: 'light.turn_off', entity: f.entity, data: { transition: round2(c.transition) } });
      return out;
    }
    const data = {};
    if (f.kind === 'rgb' && !c.reveal) data.rgb_color = hexToRgb(c.color);
    data.brightness = briByte(c.brightness);
    data.transition = round2(c.transition);
    const item = { service: 'light.turn_on', entity: f.entity, data };
    if (f.kind === 'rgb' && c.reveal) item.reveal = { kind: 'rgb' };
    out.push(item);
    return out;
  }
  if (f.kind === 'switch') {
    if (!f.entity) return out;
    const isOn = on && c.brightness >= 0.05;
    out.push({ service: `${domainOf(f.entity)}.turn_${isOn ? 'on' : 'off'}`, entity: f.entity, data: {}, state: isOn ? 'on' : 'off' });
    return out;
  }
  if (f.kind === 'pair') {
    const isOn = on && c.brightness >= 0.05;
    if (c.reveal && isOn) {
      if (f.entityA && f.entityB) {
        out.push({
          service: `${domainOf(f.entityA)}.turn_on`,
          entity: null,
          data: {},
          reveal: { kind: 'pair', a: f.entityA, b: f.entityB },
          pair: [f.entityA, f.entityB],
        });
      } else {
        const only = f.entityA || f.entityB;
        if (only) out.push({ service: `${domainOf(only)}.turn_on`, entity: only, data: {}, state: 'on' });
      }
      return out;
    }
    const ch = isOn ? pairChannels(c.color, show) : { a: false, b: false };
    for (const [entity, want] of [[f.entityA, ch.a], [f.entityB, ch.b]]) {
      if (!entity) continue;
      out.push({ service: `${domainOf(entity)}.turn_${want ? 'on' : 'off'}`, entity, data: {}, state: want ? 'on' : 'off' });
    }
  }
  return out;
}

function pushUnique(arr, v) {
  if (!arr.includes(v)) arr.push(v);
}

/** What the engine needs about the TV: its player, the intro video and its length, and dark. */
function compileScreen(show) {
  const sc = show.screen;
  if (!sc || !sc.player) return null;
  const intro = sc.intro ? (sc.videos || []).find((v) => v.key === sc.intro) : null;
  return {
    player: sc.player,
    intro: intro ? FILE_URI_PREFIX + intro.key : null,
    introSecs: intro && Number.isFinite(intro.duration) ? Math.round(intro.duration * 10) / 10 : null,
    dark: !!sc.dark,
  };
}

/** Build the compiled cue list for a show. Never throws on a valid show. */
export function compile(show) {
  const duration = showDuration(show);
  const starts = segmentStarts(show);
  const segs = show.segments.map((seg, i) => ({
    id: seg.id,
    uri: segmentUri(seg),
    in: seg.in,
    out: seg.out,
    showStart: starts[i],
    dur: segmentDur(seg),
    gapLook: seg.gapLook,
    cues: [],
  }));
  const raw = segs.map(() => []);
  const warnings = [];
  const warned = new Set();
  let seq = 0;

  const segIndexAt = (t) => {
    for (let i = 0; i < segs.length; i++) {
      if (segs[i].dur > 0 && t >= segs[i].showStart - 1e-9 && t < segs[i].showStart + segs[i].dur - 1e-9) return i;
    }
    return -1;
  };

  for (const f of show.fixtures) {
    if (!entitiesOf(f).length) {
      warnings.push({ level: 'error', fixtureId: f.id, t: 0, message: `${f.name} is not linked to a Home Assistant device.` });
      continue;
    }
    const speed = SPEEDS[f.speed] ? f.speed : 'fast';
    const lead = Number.isFinite(f.leadMs) ? f.leadMs / 1000 : 0;
    const intervals = resolveTimeline(show, f.id)
      .map((iv) => ({ ...iv, t0: Math.max(0, iv.t0), t1: Math.min(duration, iv.t1) }))
      .filter((iv) => iv.t1 - iv.t0 > 1e-9);
    if (!intervals.length) continue;

    // per segment last on/off state of plugs, so a repeated state is not re-sent
    const lastState = segs.map(() => new Map());

    const emit = (segIdx, cmdT, items) => {
      const local = Math.max(0, cmdT - segs[segIdx].showStart - lead);
      const t = round3(local);
      for (const it of items) {
        if (it.state && !it.reveal) {
          const m = lastState[segIdx];
          if (m.get(it.entity) === it.state) continue;
          m.set(it.entity, it.state);
        } else if (it.reveal) {
          for (const e of it.pair || [it.entity]) lastState[segIdx].delete(e);
        }
        raw[segIdx].push({ ...it, t, seq: seq++, entities: it.pair || [it.entity] });
      }
    };

    intervals.forEach((iv, n) => {
      const ctx = {
        show, fixtureId: f.id, fixtureIndex: iv.fixtureIndex, fixtureCount: iv.fixtureCount, speed,
      };
      const warnKey = `${f.id}|${iv.clip.id}`;
      if (!warned.has(warnKey)) {
        warned.add(warnKey);
        const msg = degraded(iv.clip, ctx);
        if (msg) warnings.push({ level: 'warn', fixtureId: f.id, t: Math.max(iv.t0, iv.clip.start), message: `${f.name}: ${msg}` });
        if (iv.clip.effect === 'rainbow' && (f.kind === 'white' || f.kind === 'switch')) {
          warnings.push({ level: 'warn', fixtureId: f.id, t: Math.max(iv.t0, iv.clip.start), message: `${f.name} cannot show colors, so the rainbow will just stay on.` });
        }
      }
      segs.forEach((seg, si) => {
        if (!(seg.dur > 0)) return;
        const a = Math.max(iv.t0, seg.showStart);
        const b = Math.min(iv.t1, seg.showStart + seg.dur);
        if (!(b - a > 1e-9)) return;
        for (const c of commands(iv.clip, a, b, ctx)) {
          emit(si, Math.min(Math.max(c.t, seg.showStart), seg.showStart + seg.dur), itemsFromCommand(f, c, show));
        }
      });
      // a gap follows: switch the light off
      const next = intervals[n + 1];
      const gapAfter = next ? next.t0 - iv.t1 > GAP_JOIN : duration - iv.t1 > GAP_JOIN;
      if (gapAfter) {
        let si = segIndexAt(iv.t1);
        if (si < 0) si = segs.length - 1;
        if (si >= 0) {
          // the clip's own fade-out, or a quick 0.3 s
          const fade = iv.clip.effect === 'blackout' ? 0 : fadeOutSeconds(iv.clip, show, iv.t1 - 1e-6);
          const off = { t: iv.t1, on: false, color: '#000000', brightness: 0, transition: round2(fade || 0.3), reveal: false };
          emit(si, iv.t1, itemsFromCommand(f, off, show));
        }
      }
    });
  }

  // Home Assistant markers go to the song playing at their time (the last song if exactly at the end)
  const markerCues = segs.map(() => []);
  for (const m of show.markers || []) {
    if (!Number.isFinite(m.t) || m.t < 0 || m.t > duration + 1e-6) continue;
    let si = segIndexAt(m.t);
    if (si < 0) si = segs.length - 1;
    if (si < 0) continue;
    const t = round3(Math.min(Math.max(m.t - segs[si].showStart, 0), segs[si].dur));
    if (m.kind === 'reveal') {
      const a = pickCall(m.a, show);
      const b = pickCall(m.b, show);
      const rehearsal = pickCall(m.rehearsal, show);
      if (!a && !b && !rehearsal) continue;
      markerCues[si].push({
        t, service: '', entity_ids: [], data: {}, marker: true, reveal: { kind: 'pick', a, b, rehearsal },
      });
    } else {
      const call = pickCall(m.run, show);
      if (call) markerCues[si].push({ t, ...call, marker: true });
    }
  }

  // finish each segment: resolve conflicts, sort, merge, write cues
  const perSecond = new Array(Math.max(0, Math.ceil(duration))).fill(0);
  segs.forEach((seg, si) => {
    const items = raw[si].slice().sort((x, y) => (x.t - y.t) || (x.seq - y.seq));
    // the same entity twice within 5 ms with different data: the later one wins
    const dropped = new Set();
    const lastByEntity = new Map();
    for (const it of items) {
      for (const e of it.entities) {
        const prev = lastByEntity.get(e);
        if (prev && toMs(it.t) - toMs(prev.t) < MERGE_MS) dropped.add(prev);
        lastByEntity.set(e, it);
      }
    }
    const merged = [];
    for (const it of items) {
      if (dropped.has(it)) continue;
      const key = `${it.service}|${JSON.stringify(it.data)}|${JSON.stringify(it.reveal || null)}`;
      let target = null;
      for (let j = merged.length - 1; j >= 0 && toMs(it.t) - toMs(merged[j].t) <= MERGE_MS; j--) {
        if (merged[j].key === key) {
          target = merged[j];
          break;
        }
      }
      if (target) {
        if (it.entity) pushUnique(target.entity_ids, it.entity);
      } else {
        merged.push({
          key, t: it.t, service: it.service, entity_ids: it.entity ? [it.entity] : [], data: it.data, reveal: it.reveal,
        });
      }
    }
    seg.cues = merged.map((m) => {
      const cue = { t: m.t, service: m.service, entity_ids: m.entity_ids, data: m.data };
      if (m.reveal) cue.reveal = m.reveal;
      return cue;
    });
    // Home Assistant markers: no lead, never merged with light cues, kept in time order
    seg.cues.push(...markerCues[si]);
    seg.cues.sort((x, y) => x.t - y.t);
    for (const cue of seg.cues) {
      if (!perSecond.length) break;
      const idx = Math.min(perSecond.length - 1, Math.max(0, Math.floor(seg.showStart + cue.t)));
      perSecond[idx] += cue.entity_ids.length || (cue.reveal?.kind === 'pair' ? 2 : 1);
    }
  });

  let peak = 0;
  let peakAt = 0;
  perSecond.forEach((n, i) => {
    if (n > peak) {
      peak = n;
      peakAt = i;
    }
  });
  let busy = 0;
  perSecond.forEach((n, i) => {
    if (n > 10 && busy++ < MAX_BUSY_WARNINGS) {
      warnings.push({
        level: 'warn', fixtureId: null, t: i,
        message: `${n} commands in one second is a lot. Some lights may lag or skip.`,
      });
    }
  });
  warnings.sort((a, b) => a.t - b.t);

  return {
    schema: 1,
    showId: show.id,
    rev: show.rev,
    duration,
    speaker: show.speaker,
    volume: show.volume,
    musicOffsetMs: show.musicOffsetMs,
    reveal: {
      a: { color: show.reveal.a.color },
      b: { color: show.reveal.b.color },
      rehearsalColor: show.reveal.rehearsalColor,
    },
    lights: showEntities(show),
    screen: compileScreen(show),
    segments: segs,
    health: { perSecond, peak, peakAt, warnings },
  };
}
