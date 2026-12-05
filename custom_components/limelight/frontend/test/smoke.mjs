// Browser smoke test: serves frontend/, opens the demo, clicks every tab, takes screenshots.
// Run from the repo root: node custom_components/limelight/frontend/test/smoke.mjs
import { createRequire } from 'node:module';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire('/opt/npm-tools/node_modules/');
const { chromium } = require('playwright');

const here = path.dirname(fileURLToPath(import.meta.url));
const frontend = path.resolve(here, '..');
const repo = path.resolve(frontend, '../../..');
const shotsDir = process.env.SCREENS_DIR ? path.resolve(process.env.SCREENS_DIR) : path.join(repo, '.screens');
fs.mkdirSync(shotsDir, { recursive: true });

const MIME = {
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(frontend, path.normalize(rel));
  if (!file.startsWith(frontend)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  });
});

const TABS = [
  { label: 'Song', id: 'song' },
  { label: 'Stage', id: 'lights' },
  { label: 'Rough cut', id: 'roughcut' },
  { label: 'Edit', id: 'studio' },
  { label: 'Finale', id: 'finale' },
  { label: 'Rehearse', id: 'rehearse' },
  { label: 'Remote', id: 'remote' },
];

const problems = [];
const fail = (msg) => { problems.push(msg); console.error('FAIL:', msg); };

async function run() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  // Fonts come from Google; keep the test offline-safe.
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const page = await context.newPage();
  let stage = 'load';
  page.on('console', (m) => { if (m.type() === 'error') fail(`[${stage}] console error: ${m.text()}`); });
  page.on('pageerror', (e) => fail(`[${stage}] page error: ${e.message}`));
  page.on('requestfailed', (r) => fail(`[${stage}] request failed: ${r.url()}`));

  const settle = (ms = 350) => page.waitForTimeout(ms);
  const tab = (label) => page.locator('[role=tab]').filter({ hasText: new RegExp(`^\\s*${label}\\s*$`) });
  const checkOverflow = async (name) => {
    const over = await page.evaluate(() => {
      const de = document.documentElement;
      const host = document.getElementById('host');
      return { doc: de.scrollWidth - de.clientWidth, host: host.scrollWidth - host.clientWidth };
    });
    if (over.doc > 1 || over.host > 1) fail(`[${name}] sideways page scroll (${JSON.stringify(over)})`);
  };
  const shoot = async (name, suffix = '') => {
    await page.screenshot({ path: path.join(shotsDir, `${name}${suffix}.png`) });
  };

  await page.goto(`${base}/index.html`);
  await page.locator('text=Your shows').first().waitFor({ timeout: 10000 });
  await page.locator('article', { hasText: 'Baby reveal' }).waitFor({ timeout: 5000 });
  await settle(600);

  const sizes = [
    { w: 1440, h: 900, suffix: '' },
    { w: 390, h: 844, suffix: '-phone' },
  ];

  for (const size of sizes) {
    stage = `shows${size.suffix}`;
    await page.setViewportSize({ width: size.w, height: size.h });
    await settle();
    await checkOverflow(stage);
    await shoot('shows', size.suffix);
  }

  // open the demo show
  stage = 'open';
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.locator('article', { hasText: 'Baby reveal' }).getByRole('button', { name: 'Open', exact: true }).click();
  await tab('Song').waitFor({ timeout: 5000 });
  await settle();

  for (const size of sizes) {
    await page.setViewportSize({ width: size.w, height: size.h });
    for (const t of TABS) {
      stage = `${t.id}${size.suffix}`;
      const el = tab(t.label);
      if (!(await el.count())) { fail(`[${stage}] tab "${t.label}" not found`); continue; }
      await el.click();
      await settle(500);
      const selected = await el.getAttribute('aria-selected');
      if (selected !== 'true') fail(`[${stage}] tab "${t.label}" is not selected after click`);
      if (await page.locator('text=/could not be loaded|hit a problem/').count()) fail(`[${stage}] view shows a load warning`);
      await checkOverflow(stage);
      await shoot(t.id, size.suffix);
    }
  }

  // keyboard: space toggles preview, undo works, rename works
  stage = 'interactions';
  await page.setViewportSize({ width: 1440, height: 900 });
  await tab('Song').click();
  await page.locator('.ll-name').click();
  await page.locator('.ll-name-input').fill('Baby reveal 2');
  await page.keyboard.press('Enter');
  await page.locator('.ll-name', { hasText: 'Baby reveal 2' }).waitFor({ timeout: 3000 });
  await page.locator('button[aria-label="Undo"]').click();
  await page.locator('.ll-name', { hasText: /^Baby reveal$/ }).waitFor({ timeout: 3000 });
  await page.locator('.ll-save', { hasText: 'Saved' }).waitFor({ timeout: 5000 });
  await page.locator('.ll-brand').click(); // move focus off any button
  await page.keyboard.press('Space');
  await settle(600);
  const playing = await page.evaluate(() => window.limelightApp.store.get().playing);
  if (playing !== 'preview') fail(`[${stage}] Space did not start preview (playing=${playing})`);
  const t1 = await page.evaluate(() => window.limelightApp.store.get().t);
  await settle(400);
  const t2 = await page.evaluate(() => window.limelightApp.store.get().t);
  if (!(t2 > t1)) fail(`[${stage}] playhead did not advance (${t1} -> ${t2})`);
  await page.keyboard.press('Space');
  await settle(200);
  const stopped = await page.evaluate(() => window.limelightApp.store.get().playing);
  if (stopped !== 'stopped') fail(`[${stage}] Space did not pause preview (playing=${stopped})`);

  // back to shows, create, duplicate, delete
  stage = 'shows flow';
  await page.locator('button[aria-label="Back to your shows"]').click();
  await page.locator('text=Your shows').first().waitFor();
  await page.getByRole('button', { name: 'New show' }).first().click();
  await page.locator('#ll-shows-name').fill('Smoke test show');
  await page.getByRole('button', { name: 'Create show' }).click();
  await tab('Song').waitFor({ timeout: 5000 });
  const created = await page.evaluate(() => window.limelightApp.store.get().show.name);
  if (created !== 'Smoke test show') fail(`[${stage}] new show not opened (name=${created})`);
  await page.locator('button[aria-label="Back to your shows"]').click();
  await page.locator('article', { hasText: 'Smoke test show' }).waitFor();
  await page.locator('article', { hasText: 'Smoke test show' }).getByRole('button', { name: /^Delete/ }).click();
  const dialog = page.locator('[role=alertdialog]');
  await dialog.waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  if (!(await page.locator('article', { hasText: 'Smoke test show' }).count())) fail(`[${stage}] Escape deleted the show`);
  await page.locator('article', { hasText: 'Smoke test show' }).getByRole('button', { name: /^Delete/ }).click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await page.locator('article', { hasText: 'Smoke test show' }).waitFor({ state: 'detached', timeout: 5000 });

  // mock engine
  stage = 'engine';
  const eng = await page.evaluate(async () => {
    const { createMockApi } = await import('./app/mock-hass.js');
    const api = createMockApi();
    const seen = [];
    const off = api.onEngineStatus((s) => seen.push(s));
    const id = 'sh_demo_baby';
    await api.engineStart({ showId: id, rehearsal: true, fromT: 150 });
    await new Promise((r) => setTimeout(r, 1500));
    const running = seen.filter((s) => s.state === 'running');
    const treeBefore = api.getStates()['light.christmas_tree'].state;
    await api.engineRevealNow();
    const tree = api.getStates()['light.christmas_tree'];
    const finished = (await api.engineStatus()).state;
    await api.engineStop({ houseLights: true });
    off();
    return { advanced: running.length >= 2 && running[running.length - 1].t > running[0].t, treeBefore, tree, finished, idle: (await api.engineStatus()).state };
  });
  if (!eng.advanced) fail(`[${stage}] statuses did not advance`);
  if (eng.treeBefore !== 'off') fail(`[${stage}] tree should be dark at 2:30 (was ${eng.treeBefore})`);
  if (eng.tree.state !== 'on') fail(`[${stage}] reveal_now did not turn the tree on`);
  if (eng.finished !== 'finished') fail(`[${stage}] state after reveal_now was ${eng.finished}`);
  if (eng.idle !== 'idle') fail(`[${stage}] stop did not return to idle (${eng.idle})`);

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
  console.error(`\nSmoke test FAILED with ${problems.length} problem(s).`);
  process.exit(1);
}
console.log(`Smoke test passed. Screenshots are in ${shotsDir}`);
