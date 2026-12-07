// merge.md P7 gate: full-screen Live mode. Run: VSI_BASE=http://127.0.0.1:8080 node live_mode_flow.cjs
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
const fails = []; const ok = (n, c, i = '') => { console.log(c ? 'PASS' : 'FAIL', n, String(i).slice(0, 200)); if (!c) fails.push(n); };

async function run(b, label, viewport, url) {
  const ctx = await b.newContext({ viewport, permissions: ['microphone', 'camera'], ...AUTH });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
  const sent = [];
  p.on('websocket', (ws) => { if (/\/api\/v2\/live\/ws/.test(ws.url())) ws.on('framesent', (f) => { if (typeof f.payload === 'string') sent.push(f.payload.slice(0, 700)); }); });
  await p.goto(BASE + url);
  if (/view=web/.test(url)) await p.locator('button:has-text("Mill & conveyor operator"):has-text("Worker")').first().click();
  await p.waitForSelector('input[placeholder^="Ask Vi"]', { timeout: 20000 });
  await p.locator('button[title="Tap to speak"]').last().click();
  const mode = p.locator('.vi-live-mode');
  await mode.waitFor({ timeout: 15000 }).catch(() => {});
  ok(`${label}: Live mode opens when Live starts`, (await mode.count()) === 1);
  // I-48: the mic is voice only — no camera until the worker asks for it
  await p.waitForTimeout(2500);
  ok(`${label}: mic starts Live with the camera OFF`, (await mode.getAttribute('data-camera')) === 'off' && (await p.locator('.vi-live-preview').count()) === 0);
  ok(`${label}: no frames sent while the camera is off`, !sent.some((s) => s.startsWith('{"type":"frame"')));
  // I-49: orb in Vedanta colours (blue → green gradient)
  const orbBg = await p.evaluate(() => getComputedStyle(document.querySelector('.vi-live-orb')).backgroundImage);
  ok(`${label}: orb uses the Vedanta blue/green gradient`, /rgb\(0, 102, 179\)/.test(orbBg) && /rgb\(0, 138, 67\)|rgb\(34, 197, 94\)/.test(orbBg), orbBg.slice(0, 120));
  // I-49: both sides as text — what the worker said (fake Punjabi mic) and what Vi says
  let you = '', vi = '';
  for (let i = 0; i < 40 && !(you && vi); i++) {
    await p.waitForTimeout(1000);
    you = (await p.locator('.vi-live-you').count()) ? await p.locator('.vi-live-you').first().innerText() : you;
    vi = (await p.locator('.vi-live-vi').count()) ? await p.locator('.vi-live-vi').first().innerText() : vi;
  }
  ok(`${label}: worker's words shown as text`, you.replace(/^\S+\s*/, '').trim().length > 2, you.replace(/\n/g, ' '));
  ok(`${label}: Vi's words shown as text`, vi.replace(/^Vi\s*/, '').trim().length > 2, vi.replace(/\n/g, ' '));
  await p.screenshot({ path: SHOTS + `live_mode_${label}_0_voice.png` });
  // I-74: the camera button offers Photo · Video · Upload · Live camera (a photo first; Live camera only on purpose)
  await p.click('.vi-live-cam'); await p.waitForTimeout(300);
  const picks = await p.evaluate(() => ['photo', 'video', 'upload', 'live'].map((k) => !!document.querySelector(`.vi-live-pick-${k}`)));
  ok(`${label}: camera button offers Photo, Video, Upload and Live camera`, picks.every(Boolean), JSON.stringify(picks));
  ok(`${label}: the camera does not turn on by itself`, (await mode.getAttribute('data-camera')) === 'off');
  await p.click('.vi-live-pick-live');
  await p.waitForFunction(() => { const v = document.querySelector('.vi-live-preview'); return v && v.videoWidth > 0; }, null, { timeout: 15000 }).catch(() => {});
  ok(`${label}: camera preview shows video`, await p.evaluate(() => (document.querySelector('.vi-live-preview') || {}).videoWidth > 0));
  await p.waitForTimeout(4500);
  const frames = sent.filter((s) => s.startsWith('{"type":"frame"')).length;
  ok(`${label}: frames flow to Live while the camera is on`, frames >= 2, `${frames} frames`);
  ok(`${label}: Vi is told the camera is on`, sent.some((s) => s.startsWith('{"type":"camera","on":true')));
  // fit: every control visible and inside the viewport
  const boxes = await p.evaluate(() => ['.vi-live-cam', '.vi-live-flip', '.vi-live-min', '.vi-live-end'].map((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? [r.left, r.top, r.right, r.bottom] : null; }));
  const vw = viewport.width, vh = viewport.height;
  ok(`${label}: all 4 controls fit on screen`, boxes.every((r) => r && r[0] >= 0 && r[1] >= 0 && r[2] <= vw && r[3] <= vh), JSON.stringify(boxes));
  ok(`${label}: no horizontal scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await p.screenshot({ path: SHOTS + `live_mode_${label}_1_camera.png` });
  // flip
  const before = await mode.getAttribute('data-facing');
  await p.click('.vi-live-flip'); await p.waitForTimeout(800);
  ok(`${label}: flip switches the camera`, (await mode.getAttribute('data-facing')) !== before);
  // camera off → told + frames stop
  await p.click('.vi-live-cam'); await p.waitForTimeout(3500);
  ok(`${label}: Vi is told the camera is off`, sent.some((s) => s.startsWith('{"type":"camera","on":false')));
  const n1 = sent.filter((s) => s.startsWith('{"type":"frame"')).length; await p.waitForTimeout(2500);
  const n2 = sent.filter((s) => s.startsWith('{"type":"frame"')).length;
  ok(`${label}: no frames while the camera is off`, n2 === n1, `${n1} → ${n2}`);
  ok(`${label}: light screen with the camera off (no video element)`, (await p.locator('.vi-live-preview').count()) === 0 && (await mode.getAttribute('data-camera')) === 'off');
  await p.screenshot({ path: SHOTS + `live_mode_${label}_2_nocamera.png` });
  // I-74: "Take a photo" from Live mode opens the normal photo camera; Live keeps running in the background
  await p.click('.vi-live-cam'); await p.waitForTimeout(300);
  await p.click('.vi-live-pick-photo');
  await p.waitForSelector('.vi-cam-shutter', { timeout: 10000 }).catch(() => {});
  ok(`${label}: Take a photo opens the photo camera (shutter shown)`, (await p.locator('.vi-cam-shutter').count()) === 1);
  ok(`${label}: Live keeps running while the photo is taken (pill shown)`, (await mode.count()) === 0 && (await p.locator('.vi-live-pill').count()) === 1);
  await p.screenshot({ path: SHOTS + `live_mode_${label}_3_photo_from_live.png` });
  if (label === 'phone') {
    // send the photo: Vi checks it, and Live is told the result so the conversation carries on
    const camReady = await p.waitForFunction(() => { const v = document.querySelector('.vi-viewfinder'); const b = document.querySelector('.vi-cam-shutter'); return v && v.videoWidth > 0 && b && !b.disabled; }, null, { timeout: 15000 }).then(() => true).catch(() => false);
    ok(`${label}: photo camera ready while Live is running`, camReady);
    await p.click('.vi-cam-shutter'); await p.waitForSelector('img.vi-draft', { timeout: 8000 }).catch(() => {});
    ok(`${label}: photo taken (preview with Send)`, (await p.locator('.vi-cam-send').count()) === 1);
    await p.click('.vi-cam-send', { timeout: 10000 });
    const t0 = Date.now(); while (Date.now() - t0 < 120000 && !sent.some((x) => x.includes('[The worker just'))) await p.waitForTimeout(1000);
    const note = sent.find((x) => x.includes('[The worker just')) || '';
    const answers = await p.evaluate(() => [...document.querySelectorAll('[class*="vi-msg"], .vi-answer, .vi-bubble')].map((e) => e.innerText).join(' '));
    ok(`${label}: after the photo is checked, Live is told the photo's result`, /sent a photo/.test(note) && note.length > 80, `${Math.round((Date.now() - t0) / 1000)}s · ${note.slice(23, 200)}`);
  } else {
    await p.click('.vi-cam-close'); await p.waitForTimeout(500);
  }
  await p.click('.vi-live-pill'); await p.waitForTimeout(600);
  // minimise → Live still on → pill reopens
  await p.click('.vi-live-min'); await p.waitForTimeout(600);
  ok(`${label}: Chat minimises Live mode`, (await mode.count()) === 0);
  ok(`${label}: Live keeps running (pill shown)`, (await p.locator('.vi-live-pill').count()) === 1);
  await p.click('.vi-live-pill'); await p.waitForTimeout(600);
  ok(`${label}: pill reopens Live mode`, (await mode.count()) === 1);
  // end
  await p.click('.vi-live-end'); await p.waitForTimeout(1200);
  ok(`${label}: End closes Live`, (await mode.count()) === 0 && (await p.locator('.vi-live-pill').count()) === 0);
  ok(`${label}: no page errors`, errs.length === 0, errs.join(' | '));
  await ctx.close();
}

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${FIX}/fake_mic_pa.wav`, `--use-file-for-fake-video-capture=${FIX}/fake_cam_conveyor.y4m`, '--autoplay-policy=no-user-gesture-required'] });
  await run(b, 'phone', { width: 412, height: 915 }, '/?persona=P07');
  await run(b, 'web', { width: 1440, height: 900 }, '/?view=web');
  console.log('RESULT', fails.length ? `FAILED ${fails.length}: ${fails.join(', ')}` : 'ALL PASS');
  await b.close();
  process.exit(fails.length ? 1 : 0);
})();
