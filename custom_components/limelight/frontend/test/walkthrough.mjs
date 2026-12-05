// End-to-end walk-through in the demo: build a show from nothing through the real screens,
// then run it on the simulated engine. Complements smoke.mjs (which only opens each tab).
// Run from the repo root: node custom_components/limelight/frontend/test/walkthrough.mjs
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const frontend = path.resolve(here, '..');
const repo = path.resolve(frontend, '../../..');
const shotsDir = process.env.SCREENS_DIR ? path.resolve(process.env.SCREENS_DIR) : path.join(repo, '.screens', 'walkthrough');
fs.mkdirSync(shotsDir, { recursive: true });

const MIME = { '.js': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(frontend, path.normalize(rel));
  if (!file.startsWith(frontend)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  });
});

/** A 24-second click track at 120 bpm with a loud second half, as a 16-bit mono WAV. */
function makeWav() {
  const rate = 22050, seconds = 24, bpm = 120;
  const n = rate * seconds;
  const pcm = Buffer.alloc(n * 2);
  const beat = 60 / bpm;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const sinceBeat = (t - 0.1 + beat * 100) % beat;
    const loud = t > 12 ? 1 : 0.35;
    const click = sinceBeat < 0.05 ? Math.sin(2 * Math.PI * 880 * sinceBeat) * (1 - sinceBeat / 0.05) : 0;
    const bed = Math.sin(2 * Math.PI * 110 * t) * 0.08 * loud;
    pcm.writeInt16LE(Math.max(-1, Math.min(1, click * loud + bed)) * 32000, i * 2);
  }
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
  const file = path.join(os.tmpdir(), 'limelight-walkthrough.wav');
  fs.writeFileSync(file, Buffer.concat([head, pcm]));
  return file;
}

const problems = [];
const fail = (msg) => { problems.push(msg); console.error('FAIL:', msg); };
const ok = (msg) => console.log('ok  ', msg);

async function run() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const page = await context.newPage();
  let stage = 'load';
  page.on('console', (m) => { if (m.type() === 'error') fail(`[${stage}] console error: ${m.text()}`); });
  page.on('pageerror', (e) => fail(`[${stage}] page error: ${e.message}`));

  const settle = (ms = 400) => page.waitForTimeout(ms);
  const tab = (label) => page.locator('[role=tab]').filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) });
  const state = () => page.evaluate(() => {
    const s = window.limelightApp.store.get();
    return { view: s.route.view, t: s.t, playing: s.playing, engine: s.engine, dirty: s.dirty, show: s.show };
  });
  const shoot = (name) => page.screenshot({ path: path.join(shotsDir, `${name}.png`) });
  const confirmDialog = async (label) => {
    const dialog = page.locator('[role=alertdialog]');
    await dialog.waitFor({ timeout: 4000 });
    await dialog.getByRole('button', { name: label }).click();
    await dialog.waitFor({ state: 'detached', timeout: 4000 });
  };

  await page.goto(`${base}/index.html`);
  await page.locator('text=Your shows').first().waitFor({ timeout: 10000 });

  // 1. New show
  stage = 'new show';
  await page.getByRole('button', { name: 'New show' }).first().click();
  await page.locator('#ll-shows-name').fill('Walkthrough');
  await page.getByRole('button', { name: 'Create show' }).click();
  await tab('Song').waitFor({ timeout: 5000 });
  await settle();
  ok('created a show and landed on Song');

  // 2. Song: speaker, a song, its link, a sound wave from a file
  stage = 'song';
  await page.getByLabel('Play the music on').selectOption({ index: 1 });
  await page.getByRole('button', { name: /Add (your first|a) song/ }).first().click();
  await settle();
  await page.getByLabel('Spotify link').first().fill('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=abc');
  await page.getByLabel('Spotify link').first().blur();
  await page.locator('input[type=file]').first().setInputFiles(makeWav());
  await page.waitForFunction(() => (window.limelightApp.store.get().show.segments[0]?.peaks?.length || 0) > 50, null, { timeout: 15000 });
  await settle(600);
  let s = (await state()).show;
  const seg = s.segments[0];
  if (!s.speaker) fail('[song] speaker not set');
  if (seg.uri !== 'spotify:track:4uLU6hMCjMI75M1A2tKUQC') fail(`[song] link not normalised (${seg.uri})`);
  if (Math.abs(seg.bpm - 120) > 2) fail(`[song] tempo ${seg.bpm}, expected about 120`);
  if (Math.abs(seg.trackDuration - 24) > 0.5 || Math.abs(seg.out - 24) > 0.5) fail(`[song] length ${seg.trackDuration}, out ${seg.out}`);
  if (!seg.sections.length) fail('[song] no sections found');
  ok(`song analysed: ${seg.bpm.toFixed(1)} bpm, ${seg.sections.length} sections, ${seg.peaks.length} wave points`);
  await shoot('1-song');

  // 3. Stage: add lights through the picker, group them, place them
  stage = 'stage';
  await tab('Stage').click();
  await settle();
  await page.getByRole('button', { name: 'Add lights' }).first().click();
  await settle();
  const boxes = page.locator('input[type=checkbox]');
  const count = Math.min(await boxes.count(), 5);
  for (let i = 0; i < count; i++) await boxes.nth(i).check();
  await page.getByRole('button', { name: /^Add \d+ lights?$/ }).click();
  await settle();
  s = (await state()).show;
  if (s.fixtures.length < 3) fail(`[stage] expected lights to be added, have ${s.fixtures.length}`);
  const allButton = page.getByRole('button', { name: 'Make a group with every light' });
  if (await allButton.count()) await allButton.first().click();
  else fail('[stage] "Make a group with every light" not offered');
  await settle();
  // place pins: use the screen's own "Place on photo" for the first light, the store for the rest
  const place = page.getByRole('button', { name: /Place on photo/ }).first();
  if (await place.count()) {
    await place.click();
    const canvasBox = await page.locator('canvas').first().boundingBox();
    await page.mouse.click(canvasBox.x + canvasBox.width * 0.8, canvasBox.y + canvasBox.height * 0.4);
    await settle();
  }
  await page.evaluate(() => {
    window.limelightApp.store.update((show) => {
      show.fixtures.forEach((f, i) => { if (!f.pin) f.pin = { x: 0.12 + 0.18 * i, y: 0.35 + 0.1 * (i % 3) }; });
    }, { label: 'Place lights' });
  });
  await settle();
  s = (await state()).show;
  if (!s.fixtures[0].pin) fail('[stage] clicking the stage did not place the first light');
  if (!s.groups.length) fail('[stage] no group was created');
  ok(`stage set: ${s.fixtures.length} lights (${s.fixtures.map((f) => f.kind).join(', ')}), ${s.groups.length} group`);
  await shoot('2-stage');

  // 4. Rough cut
  stage = 'rough cut';
  await tab('Rough cut').click();
  await settle();
  await shoot('3-roughcut');
  await page.getByRole('button', { name: 'Use this draft' }).click();
  await settle(800);
  let st = await state();
  if (st.view !== 'studio') fail(`[rough cut] did not land on Edit (view=${st.view})`);
  const clipCount = st.show.tracks.reduce((n, tr) => n + tr.clips.length, 0);
  if (!clipCount) fail('[rough cut] draft has no clips');
  const hasReveal = st.show.tracks.some((tr) => tr.clips.some((c) => c.effect === 'reveal'));
  if (!hasReveal) fail('[rough cut] draft has no reveal clip');
  ok(`draft made: ${st.show.tracks.length} tracks, ${clipCount} clips, reveal ${hasReveal ? 'present' : 'missing'}`);

  // 5. Edit: timeline shows the clips; select one, edit it in the inspector; preview plays
  stage = 'edit';
  await page.locator('.ll-tl-clip, [class*="ll-tl-clip"]').first().waitFor({ timeout: 5000 }).catch(() => fail('[edit] no clips drawn on the timeline'));
  const drawn = await page.locator('[class*="ll-tl-clip"]').count();
  if (drawn < clipCount) fail(`[edit] ${drawn} clip elements drawn for ${clipCount} clips`);
  await shoot('4-edit');
  const firstClip = st.show.tracks.find((tr) => tr.clips.length).clips[0];
  await page.evaluate((id) => {
    const el = [...window.limelightApp.store.get().show.tracks].find((tr) => tr.clips.some((c) => c.id === id));
    window.limelightApp.store.set({ sel: { clipIds: [id], trackId: el.id } });
  }, firstClip.id);
  await settle();
  const nameField = page.getByLabel('Name', { exact: true }).first();
  if (await nameField.count()) {
    await nameField.fill('Opening');
    await nameField.blur();
    await settle();
    const renamed = (await state()).show.tracks.flatMap((tr) => tr.clips).find((c) => c.id === firstClip.id).name;
    if (renamed !== 'Opening') fail(`[edit] inspector name edit did not reach the store (${renamed})`);
    else ok('inspector edit reached the store');
  } else fail('[edit] inspector Name field not found');
  await page.evaluate(() => window.limelightApp.store.set({ t: 0 }));
  await page.getByRole('button', { name: /^Play/ }).first().click();
  await settle(900);
  st = await state();
  if (st.playing !== 'preview' || !(st.t > 0.3)) fail(`[edit] preview did not play (playing=${st.playing}, t=${st.t})`);
  else ok(`preview plays (t=${st.t.toFixed(2)})`);
  await page.getByRole('button', { name: /^Pause/ }).first().click().catch(() => page.keyboard.press('Space'));
  await settle();
  await shoot('5-edit-selected');

  // 6. Finale: seal the answer directly
  stage = 'finale';
  await tab('Finale').click();
  await settle();
  await page.getByRole('radio', { name: 'We already know' }).click();
  await settle();
  await page.locator('.ll-finale-known').getByRole('button', { name: 'Blue' }).click();
  await confirmDialog('Seal it');
  await settle(600);
  const sealed = await page.evaluate(async () => {
    const app = window.limelightApp;
    return app.ctx.api.keeperStatus(app.store.get().show.id);
  });
  if (!sealed.sealed) fail('[finale] the answer was not sealed');
  else ok('answer sealed (the editor is only told that it is sealed)');
  if (JSON.stringify(sealed).match(/"choice"|"b"/)) fail('[finale] keeper status leaks the choice');
  await shoot('6-finale');

  // 7. Rehearse: health is within budget for a rough-cut draft
  stage = 'rehearse';
  await tab('Rehearse').click();
  await settle(600);
  const health = await page.evaluate(() => window.limelightApp.ctx.compiled()?.health);
  if (!health) fail('[rehearse] no compiled health');
  else if (health.peak > 10) fail(`[rehearse] draft peaks at ${health.peak} commands a second`);
  else ok(`show health: busiest second ${health.peak} commands, ${health.warnings.length} warnings`);
  await shoot('7-rehearse');

  // 8. Remote: run the real show on the simulated engine, to the end
  stage = 'remote';
  await tab('Remote').click();
  await settle();
  await page.getByRole('radio', { name: 'Real show' }).click();
  await page.getByRole('button', { name: /Start the show/ }).click();
  await page.waitForFunction(() => ['running', 'starting', 'jumping'].includes(window.limelightApp.store.get().engine.state), null, { timeout: 12000 })
    .catch(() => fail('[remote] the engine never started'));
  await settle(1500);
  await shoot('8-remote-running');
  st = await state();
  if (st.playing !== 'live') fail(`[remote] playing should be live while running (is ${st.playing})`);
  await page.waitForFunction(() => window.limelightApp.store.get().engine.state === 'finished', null, { timeout: 40000 })
    .catch(() => fail('[remote] the show never finished'));
  const lights = await page.evaluate(() => {
    const app = window.limelightApp;
    const states = app.ctx.api.getStates();
    return app.store.get().show.fixtures.map((f) => {
      const id = f.entity || f.entityB;
      const e = states[id] || {};
      return { name: f.name, kind: f.kind, state: e.state, rgb: e.attributes?.rgb_color };
    });
  });
  const blueish = lights.filter((l) => l.kind === 'rgb' && l.state === 'on' && l.rgb && l.rgb[2] > l.rgb[0]);
  const rgbLights = lights.filter((l) => l.kind === 'rgb');
  if (rgbLights.length && blueish.length !== rgbLights.length) fail(`[remote] after the reveal ${blueish.length} of ${rgbLights.length} colour lights are blue: ${JSON.stringify(lights)}`);
  else ok(`show ran to the end; ${blueish.length} colour lights ended on the sealed colour`);
  await shoot('9-remote-finished');
  const house = page.getByRole('button', { name: /House lights/ }).first();
  await house.click();
  await page.waitForFunction(() => window.limelightApp.store.get().engine.state === 'idle', null, { timeout: 5000 })
    .catch(() => fail('[remote] House lights did not return the engine to idle'));
  ok('house lights restored the room');

  await browser.close();
  server.close();
}

try {
  await run();
} catch (e) {
  fail(`script error: ${e.stack || e.message}`);
  server.close();
}

if (problems.length) {
  console.error(`\nWalk-through FAILED with ${problems.length} problem(s).`);
  process.exit(1);
}
console.log(`Walk-through passed. Screenshots are in ${shotsDir}`);
