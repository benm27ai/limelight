// Records the exact WebSocket messages the editor's Home Assistant adapter sends,
// so tests/test_contract.py can replay them against the real integration.
// Regenerate with: node tests/fixtures/record_ws_messages.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
globalThis.location ??= { origin: 'http://homeassistant.local:8123' };
const { createHaApi } = await import(path.join(here, '../../custom_components/limelight/frontend/app/hass-api.js'));
const { show, compiled } = JSON.parse(readFileSync(path.join(here, 'compiled_short.json'), 'utf8'));

const sent = [];
const canned = (msg) => {
  if (msg.type === 'limelight/keeper/create') return { path: '/api/limelight/keeper/token' };
  if (msg.type === 'limelight/shows/save') return { rev: 1 };
  if (msg.type === 'limelight/shows/list') return [];
  if (msg.type === 'limelight/engine/start') return { ok: true };
  return {};
};
const hass = {
  states: {},
  config: {},
  callWS: async (msg) => { sent.push(msg); return canned(msg); },
  callService: async () => {},
  connection: { subscribeMessage: async (_cb, msg) => { sent.push(msg); return () => {} } },
};
const api = createHaApi();
api.setHass(hass);

const off = api.onEngineStatus(() => {});
await new Promise((r) => setTimeout(r, 20));
await api.saveShow(show, compiled); // a new show: no rev yet
await api.saveShow(show, null, 1); // later saves send the rev they last saw
await api.listShows();
await api.historyList(show.id);
await api.historyGet(show.id, 1);
await api.historyDeleted();
await api.getShow(show.id);
await api.engineStatus();
await api.keeperCreate(show.id);
await api.keeperStatus(show.id);
await api.keeperSet(show.id, 'a');
await api.keeperClear(show.id);
await api.engineStart({ showId: show.id, rehearsal: true, fromT: 0 });
await api.engineNudge(25);
await api.engineRevealNow();
await api.engineStop({ houseLights: false });
await api.deleteShow(show.id);
if (typeof off === 'function') off();

writeFileSync(path.join(here, 'ws_messages.json'), JSON.stringify(sent, null, 1));
console.log(sent.map((m) => m.type + ' ' + Object.keys(m).filter((k) => k !== 'type' && k !== 'show' && k !== 'compiled').map((k) => `${k}=${JSON.stringify(m[k])}`).join(' ')).join('\n'));
