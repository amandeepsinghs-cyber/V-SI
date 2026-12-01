// Vi merged front end · e2e gate (build.md §W25). Run against a server: VSI_BASE=http://127.0.0.1:8080 node <file>
// Optional: VSI_BEARER (IAP token for the preview), VI_FIXTURES (folder with fake_cam_conveyor.y4m, fake_mic_pa.wav, guard_cake.jpg),
// CHROME_PATH (default /usr/bin/google-chrome). Screenshots go to $VI_SHOTS (default: OS temp folder).
const path = require('path');
const os = require('os');
const FIX = process.env.VI_FIXTURES || path.join(os.tmpdir(), 'vi_fixtures');
const SHOTS = (process.env.VI_SHOTS || path.join(os.tmpdir(), 'vi_shots')) + '/';
require('fs').mkdirSync(SHOTS, { recursive: true });
let pw;
try { pw = require('playwright-core'); } catch { pw = require(path.join(__dirname, '../../../web/node_modules/playwright-core')); }
const { chromium } = pw;
// Merged UI gate: Mobile/Web toggle, typed chat through the screen, Gemini Live through the mic (fake Punjabi mic audio).
const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const OUT = SHOTS;
const fails = [];
const ok = (n, c, i = '') => { console.log(c ? 'PASS' : 'FAIL', n, String(i).slice(0, 220)); if (!c) fails.push(n); };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${FIX}/fake_mic_pa.wav`, '--autoplay-policy=no-user-gesture-required'] });
  const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone', 'camera'], ...AUTH });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE + '/');
  await p.locator('button:has-text("Mill & conveyor operator"):has-text("Worker")').first().click();
  await p.waitForSelector('text=Hi Ramesh', { timeout: 15000 });
  // 1 toggle
  ok('phone view by default', await p.locator('.vi-web-view').count() === 0);
  await p.click('.vi-view-toggle'); await p.waitForSelector('.vi-web-view', { timeout: 5000 });
  const w = await p.locator('.vi-web-view > div').first().evaluate((e) => e.getBoundingClientRect().width);
  ok('Web view is full-width, no phone', w > 900, w);
  await p.screenshot({ path: OUT + 'web_1_home.png' });
  await p.click('.vi-view-toggle'); await p.waitForTimeout(400);
  ok('toggle back to phone view', await p.locator('.vi-web-view').count() === 0);
  await p.click('.vi-view-toggle'); await p.waitForSelector('.vi-web-view');
  // 2 typed chat through the screen
  const input = p.locator('input[placeholder^="Ask Vi"]').first();
  await input.click(); await p.keyboard.type('hello world', { delay: 60 });
  ok('typing stays in order', (await input.inputValue()) === 'hello world', await input.inputValue());
  await input.fill('कन्वेयर के पास कौन सा सुरक्षा सामान पहनना चाहिए?'); await p.keyboard.press('Enter');
  await p.waitForFunction(() => /VSI-[A-Z]+-SOP-\d+/.test(document.body.innerText), null, { timeout: 60000 }).catch(() => {});
  const body = await p.evaluate(() => document.body.innerText);
  ok('typed Hindi question answered with verified SOP on screen', /VSI-[A-Z]+-SOP-\d+/.test(body) && /[\u0900-\u097F]{4,}/.test(body), body.slice(-260).replace(/\n/g, ' | '));
  await p.waitForTimeout(800); await p.screenshot({ path: OUT + 'web_2_chat.png' });
  // 3 Gemini Live through the mic
  await p.locator('button[title="Tap to speak"]').last().click();
  await p.waitForSelector('button[title="End live voice"]', { timeout: 15000 });
  const before = (await p.evaluate(() => document.body.innerText)).length;
  let live = '';
  for (let i = 0; i < 45; i++) { await p.waitForTimeout(1000); live = await p.evaluate(() => document.body.innerText); if (/· Live/.test(live) && /Hello, I am Vi|[\u0A00-\u0A7F]{4,}|Sat Sri Akal/i.test(live)) break; }
  ok('Live: spoken exchange appears in the chat', /· Live/.test(live), live.slice(-300).replace(/\n/g, ' | '));
  await p.waitForTimeout(12000);
  live = await p.evaluate(() => document.body.innerText);
  ok('Live: Punjabi speech heard and answered', /[\u0A00-\u0A7F]{4,}|Sat Sri Akal|\bji\b/i.test(live), live.slice(-300).replace(/\n/g, ' | '));
  await p.screenshot({ path: OUT + 'web_3_live.png' });
  // P7: Live opens full-screen Live mode; its End button ends Live
  if (await p.locator('.vi-live-end').count()) await p.click('.vi-live-end');
  else await p.locator('button[title="End live voice"]').last().click({ force: true });
  await p.waitForTimeout(600);
  ok('Live ends on tap', await p.locator('button[title="End live voice"]').count() === 0);
  ok('no page errors', errs.length === 0, JSON.stringify(errs));
  await b.close();
  console.log('RESULT', fails.length ? fails : 'ALL PASS');
})();
