// merge.md P1 + P2 gate (browser): Live survives a dropped connection, and Vi is told when the camera opens / closes.
// Run against a server started with VSI_LIVE_TEST_HOOKS=1:  VSI_BASE=http://127.0.0.1:8080 node live_flow.cjs
// Optional: VSI_BEARER, VI_FIXTURES (fake_mic_pa.wav, fake_cam_conveyor.y4m), CHROME_PATH, VI_SHOTS.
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
const fails = []; const ok = (n, c, i = '') => { console.log(c ? 'PASS' : 'FAIL', n, String(i).slice(0, 220)); if (!c) fails.push(n); };

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${FIX}/fake_mic_pa.wav`, `--use-file-for-fake-video-capture=${FIX}/fake_cam_conveyor.y4m`, '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['microphone', 'camera'], ...AUTH });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
  const sent = []; const sockets = []; const got = [];
  p.on('websocket', (ws) => {
    if (!/\/api\/v2\/live\/ws/.test(ws.url())) return;
    sockets.push(ws.url());
    ws.on('framesent', (f) => { if (typeof f.payload === 'string' && f.payload.length < 300) sent.push(f.payload); });
    ws.on('framereceived', (f) => { if (typeof f.payload === 'string') { try { got.push(JSON.parse(f.payload).type); } catch { /* ignore */ } } });
  });
  await p.goto(BASE + '/?view=web');
  await p.evaluate(() => localStorage.setItem('vi_test_hooks', '1'));
  await p.reload();
  await p.locator('button:has-text("Mill & conveyor operator"):has-text("Worker")').first().click();
  await p.waitForSelector('input[placeholder^="Ask Vi"]', { timeout: 15000 });

  // start Live
  await p.locator('button[title="Tap to speak"]').last().click();
  await p.waitForSelector('button[title="End live voice"]', { timeout: 15000 });
  await p.waitForFunction(() => !!window.__viLiveTest, null, { timeout: 15000 }).catch(() => {});
  let body = '';
  for (let i = 0; i < 30; i++) { await p.waitForTimeout(1000); body = await p.evaluate(() => document.body.innerText); if (!/Connecting to Vi/.test(body)) break; }
  ok('P1: Live connected', !/Connecting to Vi/.test(body) && (await p.locator('button[title="End live voice"]').count()) > 0);
  for (let i = 0; i < 40 && !got.includes('resume_handle'); i++) await p.waitForTimeout(1000); // the handle comes after the first answer
  ok('P1: resumption handle reached the browser', got.includes('resume_handle'), [...new Set(got)].join(','));

  // P1: the phone loses its connection → the app reconnects with the handle and keeps the session
  await p.evaluate(() => window.__viLiveTest.send({ type: '_test_close_ws' }));
  let sawReconnecting = false, sawBack = false;
  for (let i = 0; i < 25; i++) {
    await p.waitForTimeout(500);
    body = await p.evaluate(() => document.body.innerText);
    if (/Reconnecting to Vi/.test(body)) sawReconnecting = true;
    if (/Live voice reconnected/.test(body)) { sawBack = true; break; }
  }
  console.log('  received types before/after drop:', [...new Set(got)].join(','));
  ok('P1: "Reconnecting…" shown after the drop', sawReconnecting);
  ok('P1: "Live voice reconnected" shown', sawBack, body.slice(-200).replace(/\n/g, ' | '));
  ok('P1: second socket opened with the resumption handle (no second greeting)', sockets.length >= 2 && /resume=/.test(sockets[sockets.length - 1]) && /greet=0/.test(sockets[sockets.length - 1]), sockets.map((u) => u.replace(/.*\?/, '?').slice(0, 80)).join(' , '));
  ok('P1: Live still on after reconnect', (await p.locator('button[title="End live voice"]').count()) > 0);
  await p.screenshot({ path: SHOTS + 'live_1_reconnected.png' });

  // P2: open the camera sheet during Live → camera on; close it → camera off (P7: minimise Live mode to reach the chat first)
  if (await p.locator('.vi-live-min').count()) await p.click('.vi-live-min');
  await p.waitForTimeout(3500); // Live mode's camera stops → after ~2 s Vi is told the camera is off
  sent.length = 0;
  await p.click('button[aria-label="Show Vi something"]');
  await p.click('.vi-capture-photo');
  await p.waitForFunction(() => { const v = document.querySelector('.vi-viewfinder'); return v && v.videoWidth > 0; }, null, { timeout: 15000 }).catch(() => {});
  await p.waitForTimeout(3000);
  ok('P2: "camera on" sent when the camera opens', sent.some((s) => /"type":"camera","on":true/.test(s)), sent.slice(-3).join(' '));
  await p.keyboard.press('Escape');
  const closeBtn = p.locator('button[aria-label="Close camera"], button[title="Close"], .vi-cam-close').first();
  if (await closeBtn.count()) await closeBtn.click().catch(() => {});
  await p.waitForTimeout(4000);
  ok('P2: "camera off" sent when the camera closes', sent.some((s) => /"type":"camera","on":false/.test(s)), sent.slice(-3).join(' '));

  await p.locator('button[title="End live voice"]').last().click({ force: true }).catch(() => {});
  ok('no page errors', errs.length === 0, errs.join(' | '));
  console.log('RESULT', fails.length ? `FAILED ${fails.length}: ${fails.join(', ')}` : 'ALL PASS');
  await b.close();
  process.exit(fails.length ? 1 : 0);
})();
