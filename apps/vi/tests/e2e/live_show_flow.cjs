// merge.md Part 2 · S4 gate (browser): during Live, asking to see the SOP / machine opens our sheet above Live mode while Live keeps running.
// Run: VSI_BASE=http://127.0.0.1:8080 node live_show_flow.cjs   (uses the vi_test_hooks text channel to "say" the request)
const path = require('path');
const os = require('os');
const FIX = process.env.VI_FIXTURES || path.join(os.tmpdir(), 'vi_fixtures');
const SHOTS = (process.env.VI_SHOTS || path.join(os.tmpdir(), 'vi_shots')) + '/';
require('fs').mkdirSync(SHOTS, { recursive: true });
let pw;
try { pw = require('playwright-core'); } catch { pw = require(path.join(__dirname, '../../../web/node_modules/playwright-core')); }
const { chromium } = pw;
const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
const fails = []; const ok = (n, c, i = '') => { console.log(c ? 'PASS' : 'FAIL', n, String(i).slice(0, 200)); if (!c) fails.push(n); };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, permissions: ['microphone', 'camera'], ...AUTH });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
  await p.goto(BASE + '/?persona=P07');
  await p.evaluate(() => localStorage.setItem('vi_test_hooks', '1'));
  await p.reload();
  await p.waitForSelector('input[placeholder^="Ask Vi"]', { timeout: 20000 });
  await p.locator('button[title="Tap to speak"]').last().click();
  await p.waitForSelector('.vi-live-mode', { timeout: 15000 });
  await p.waitForFunction(() => !!window.__viLiveTest, null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(5000);
  await p.evaluate(() => window.__viLiveTest.send({ type: 'text', text: 'Mujhe is conveyor ka SOP screen pe dikhao.' }));
  await p.waitForSelector('.vi-sop-sheet', { timeout: 40000 }).catch(() => {});
  ok('SOP sheet opens during Live', (await p.locator('.vi-sop-sheet').count()) === 1, (await p.locator('.vi-sop-sheet').innerText().catch(() => '')).slice(0, 100));
  ok('Live keeps running underneath', (await p.locator('.vi-live-mode').count()) === 1);
  await p.screenshot({ path: SHOTS + 'live_show_sop.png' });
  await p.locator('.vi-sop-sheet').click({ position: { x: 10, y: 10 } }).catch(() => {}); // tap outside closes
  await p.waitForTimeout(800);
  await p.evaluate(() => window.__viLiveTest.send({ type: 'text', text: 'Ab machine ka diagram dikhao.' }));
  await p.waitForSelector('.vi-machine-sheet', { timeout: 40000 }).catch(() => {});
  ok('machine sheet opens during Live', (await p.locator('.vi-machine-sheet').count()) === 1);
  await p.screenshot({ path: SHOTS + 'live_show_machine.png' });
  await p.click('.vi-live-end').catch(() => {});
  ok('no page errors', errs.length === 0, errs.join(' | '));
  console.log('RESULT', fails.length ? `FAILED ${fails.length}: ${fails.join(', ')}` : 'ALL PASS');
  await b.close();
  process.exit(fails.length ? 1 : 0);
})();
