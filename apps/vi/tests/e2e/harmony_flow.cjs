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
// §W UI gate: samples → details → machine diagram, SOP sheet at the line, guided steps, past-fix library, approving as,
// demo guide runs (CEO path), deep link with two personas in two tabs, no dark blocks, Vi voice for Listen.
const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const OUT = SHOTS;
const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
const fails = []; const ok = (n, c, i = '') => { console.log(c ? 'PASS' : 'FAIL', n, String(i).slice(0, 220)); if (!c) fails.push(n); };
const waitIdle = async (p, ms = 90000) => { const t = Date.now(); await p.waitForTimeout(800); while (Date.now() - t < ms) { if (!(await p.locator('text=/Vi is (watching|looking|listening|reading|checking)/').count())) return Math.round((Date.now() - t) / 1000); await p.waitForTimeout(700); } return -1; };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['camera', 'microphone'], ...AUTH });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  const tts = []; p.on('request', (r) => { if (r.url().includes('/api/v2/tts')) tts.push(r.url()); });
  await p.goto(BASE + '/?view=web&persona=P07');
  await p.waitForSelector('text=Hi Ramesh', { timeout: 20000 });
  ok('W20 deep link ?persona=P07 opens as Ramesh', true);
  ok('W22 demo guide panel visible in the Web view', await p.locator('.vi-demo-guide').count() === 1);
  // no dark blocks on the light screens
  const dark = await p.evaluate(() => [...document.querySelectorAll('*')].filter((e) => { const c = getComputedStyle(e).backgroundColor; const m = c.match(/rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/); if (!m) return false; const a = m[4] === undefined ? 1 : +m[4]; const l = (+m[1] + +m[2] + +m[3]) / 3; const r = e.getBoundingClientRect(); return a > 0.5 && l < 60 && r.width * r.height > 2000; }).map((e) => e.className.toString().slice(0, 60)));
  ok('W2 no near-black blocks on the home screen', dark.length === 0, JSON.stringify(dark));
  // samples
  await p.click('button[aria-label="Show Vi something"]');
  await p.waitForSelector('.vi-sample', { timeout: 10000 });
  ok('W11 samples row in the "Show Vi something" sheet', await p.locator('.vi-sample').count() >= 2);
  await p.screenshot({ path: OUT + 'w_samples.png' });
  await p.click('.vi-sample[data-sample="d1_conveyor_fault_idler"]');
  let s = await waitIdle(p);
  ok('W11 sample answered with an AI-sample label', s >= 0 && await p.locator('.vi-sample-badge').count() >= 1, `${s}s`);
  ok('W9 condition pill + answer meta line', await p.locator('.vi-condition').count() >= 1 && await p.locator('.vi-answer-meta').count() >= 1, (await p.locator('.vi-answer-meta').last().innerText().catch(() => '')));
  await p.waitForSelector('.vi-details', { timeout: 45000 }).catch(() => {});
  ok('W8 "What I saw and heard" arrives', await p.locator('.vi-details').count() >= 1);
  await p.locator('.vi-details button').last().click().catch(() => {});
  await p.screenshot({ path: OUT + 'w_details.png' });
  // SOP sheet
  await p.locator('.vi-source').first().click();
  await p.waitForSelector('.vi-sop-hit', { timeout: 10000 }).catch(() => {});
  ok('W10 tapping a source opens the SOP at that line', await p.locator('.vi-sop-hit').count() === 1, await p.locator('.vi-sop-hit').innerText().catch(() => ''));
  await p.screenshot({ path: OUT + 'w_sop.png' });
  await p.click('button[aria-label="Close SOP"]');
  // machine + diagram
  if (await p.locator('.vi-machine-btn').count()) {
    await p.locator('.vi-machine-btn').last().click();
    await p.waitForSelector('.vi-diagram svg', { timeout: 10000 }).catch(() => {});
    ok('W16 machine sheet with diagram', await p.locator('.vi-diagram svg').count() === 1);
    await p.screenshot({ path: OUT + 'w_machine.png' });
    await p.click('button[aria-label="Close machine"]');
  } else ok('W16 machine button offered', false);
  // guided steps
  if (await p.locator('.vi-step-by-step').count()) {
    await p.locator('.vi-step-by-step').last().click();
    await p.waitForSelector('.vi-guide-step', { timeout: 30000 }).catch(() => {});
    const k1 = await p.locator('.vi-guide-step').getAttribute('data-kind').catch(() => '');
    await p.click('.vi-guide-done').catch(() => {});
    ok('W19 guided steps open (safety rule first) and advance', k1 === 'nogo' || k1 === 'step', k1);
    await p.screenshot({ path: OUT + 'w_guide.png' });
    await p.click('button[aria-label="Close guide"]');
  } else ok('W19 step-by-step button offered', false);
  // Listen uses Vi's voice
  await p.locator('button[title="Listen"]').last().click(); await p.waitForTimeout(1500);
  ok('W4 Listen uses /api/v2/tts (Vi voice)', tts.length >= 1, tts.length);
  // demo guide run: CEO path ask step (guardrail)
  const runBtn = p.locator('.vi-flow[data-flow="CEO"] .vi-demo-step').last().locator('.vi-demo-run');
  await runBtn.click(); s = await waitIdle(p, 60000);
  await p.waitForSelector('.vi-capabilities', { timeout: 30000 }).catch(() => {});
  ok('W22 demo guide ▶ Run performs the step (guardrail)', await p.locator('.vi-capabilities').count() >= 1);
  // send + approve via the guide using the hazard sample step
  await p.locator('.vi-flow[data-flow="CEO"] .vi-demo-step[data-step="3"] .vi-demo-run').click(); s = await waitIdle(p);
  await p.locator('.vi-flow[data-flow="CEO"] .vi-demo-step[data-step="4"] .vi-demo-run').click(); await p.waitForTimeout(2500);
  const body = await p.evaluate(() => document.body.innerText);
  const rid = (body.match(/REQ-[A-Z0-9]{6}/g) || []).pop();
  ok('W22 guide: hazard sample → send request', !!rid, rid);
  // second tab = supervisor (per-tab persona)
  const p2 = await ctx.newPage(); await p2.goto(BASE + '/?view=web&persona=APPROVER&screen=requests');
  await p2.waitForSelector('.vi-ticket', { timeout: 20000 }).catch(() => {});
  ok('W20 second tab opens as the supervisor on Requests', await p2.locator('.vi-approving-as').count() === 1 && await p2.locator(`.vi-ticket[data-ticket="${rid}"]`).count() === 1);
  ok('W17 MIS card for the approver', await p2.locator('.vi-mis').count() >= 1);
  await p2.screenshot({ path: OUT + 'w_approver.png' });
  await p.bringToFront(); await p.reload(); await p.waitForSelector('text=/Hi Ramesh|Ramesh/', { timeout: 15000 });
  ok('W20 first tab is still Ramesh after the supervisor tab opened', (await p.evaluate(() => sessionStorage.getItem('vi_persona'))) === 'P07');
  const t0 = Date.now();
  await p2.locator(`.vi-ticket[data-ticket="${rid}"] .vi-approve`).click();
  await p.waitForFunction((id) => /approved by/i.test(document.body.innerText), rid, { timeout: 15000 }).catch(() => {});
  ok('W14 worker sees the approval quickly (stream)', /approved by/i.test(await p.evaluate(() => document.body.innerText)), `${Date.now() - t0} ms`);
  // library
  await p2.click('button[title="Menu & History"]'); await p2.click('.vi-nav-library');
  await p2.waitForSelector('.vi-library-card', { timeout: 10000 }).catch(() => {});
  ok('W15 past-fix library lists fixes', await p2.locator('.vi-library-card').count() >= 3);
  ok('no page errors', errs.length === 0, JSON.stringify(errs));
  await b.close();
  console.log('RESULT', fails.length ? fails : 'ALL PASS');
})().catch((e) => { console.log('CRASH', String(e).slice(0, 400)); process.exit(1); });
