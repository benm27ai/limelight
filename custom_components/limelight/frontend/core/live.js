// Turn a show state (render.stateAt) into Home Assistant service calls. Pure module.
import { hexToRgb, pairChannels } from './color.js';

function domainOf(entity) {
  return String(entity).startsWith('switch.') ? 'switch' : 'light';
}

function plug(entity, on) {
  return { domain: domainOf(entity), service: on ? 'turn_on' : 'turn_off', data: { entity_id: entity } };
}

/**
 * @param {object} show
 * @param {Map<string,{on:boolean,color:string,brightness:number}>} states
 * @returns {{domain:string, service:string, data:object}[]} one call per light entity
 */
export function callsForState(show, states) {
  const calls = [];
  for (const f of show.fixtures || []) {
    const st = states.get(f.id) || { on: false, color: '#000000', brightness: 0 };
    if (f.kind === 'pair') {
      const ch = st.on ? pairChannels(st.color, show) : { a: false, b: false };
      if (f.entityA) calls.push(plug(f.entityA, ch.a));
      if (f.entityB) calls.push(plug(f.entityB, ch.b));
      continue;
    }
    if (!f.entity) continue;
    if (f.kind === 'switch') {
      calls.push(plug(f.entity, st.on && st.brightness >= 0.05));
      continue;
    }
    if (!st.on || st.brightness <= 0) {
      calls.push({ domain: 'light', service: 'turn_off', data: { entity_id: f.entity, transition: 0.2 } });
      continue;
    }
    const data = {
      entity_id: f.entity,
      brightness: Math.min(255, Math.max(1, Math.round(st.brightness * 255))),
      transition: 0.2,
    };
    if (f.kind === 'rgb') data.rgb_color = hexToRgb(st.color);
    calls.push({ domain: 'light', service: 'turn_on', data });
  }
  return calls;
}
