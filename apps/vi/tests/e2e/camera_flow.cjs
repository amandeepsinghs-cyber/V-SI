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
// §V9 camera gate (T1–T6): fake camera = 8 s of the CV-12 idler clip, fake mic = Punjabi question.
const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const K = path.join(__dirname, '../../../../knowledge/v2/');
const OUT = SHOTS;
const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
const fails = []; const ok = (n, c, i = '') => { console.log(c ? 'PASS' : 'FAIL', n, String(i).slice(0, 220)); if (!c) fails.push(n); };
const FAKE = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${FIX}/fake_cam_conveyor.y4m`, `--use-file-for-fake-audio-capture=${FIX}/fake_mic_pa.wav`, '--autoplay-policy=no-user-gesture-required'];
const login = async (ctx, view = 'web') => {
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(String(e).slice(0, 160)));
  await p.goto(BASE + `/?view=${view}`); await p.locator('button:has-text("Mill & conveyor operator"):has-text("Worker")').first().click();
  await p.waitForSelector('input[placeholder^="Ask Vi"]', { timeout: 15000 }); return p;
};
const replies = (p) => p.locator('.flow-card').count();
const waitAnswer = async (p, before, ms = 90000) => { const t = Date.now(); while (Date.now() - t < ms) { await p.waitForTimeout(1000); const busy = await p.locator('text=/Vi is (watching|looking|listening|reading|checking)/').count(); if (!busy && (await replies(p)) >= before + 2) return Math.round((Date.now() - t) / 1000); } return -1; };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox', ...FAKE] });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['camera', 'microphone'], ...AUTH });
  const p = await login(ctx);
  // C0
  ok('C0 home: no big camera button', await p.locator('text=Open Camera / 10s Video').count() === 0);
  ok('C0 home: hint points to the camera', await p.locator('.vi-home-hint').count() === 1);
  await p.click('button[aria-label="Show Vi something"]');
  ok('C0 camera menu = Live, Image, Video, Upload (I-48)', (await Promise.all(['live', 'photo', 'video', 'upload'].map((k) => p.locator(`.vi-capture-${k}`).count()))).every((n) => n === 1));
  ok('C0 no Sound option any more (I-48)', (await p.locator('.vi-capture-sound').count()) === 0);
  await p.screenshot({ path: OUT + 'cam_0_menu.png' });
  // T1 photo
  await p.click('.vi-capture-photo');
  await p.waitForFunction(() => { const v = document.querySelector('.vi-viewfinder'); return v && v.videoWidth > 0; }, null, { timeout: 15000 }).catch(() => {});
  ok('T1 live viewfinder shows the camera', await p.evaluate(() => (document.querySelector('.vi-viewfinder') || {}).videoWidth > 0));
  await p.screenshot({ path: OUT + 'cam_1_viewfinder.png' });
  await p.click('.vi-cam-shutter'); await p.waitForSelector('img.vi-draft', { timeout: 5000 }).catch(() => {});
  ok('T1 photo preview with Retake / Send', await p.locator('img.vi-draft').count() === 1 && await p.locator('.vi-cam-retake').count() === 1);
  await p.click('.vi-cam-retake'); await p.waitForTimeout(1500);
  ok('T1 retake reopens the viewfinder', await p.evaluate(() => (document.querySelector('.vi-viewfinder') || {}).videoWidth > 0));
  await p.click('.vi-cam-shutter'); await p.waitForSelector('img.vi-draft');
  await p.fill('.vi-cam-question', 'Is this conveyor OK?');
  let n0 = await replies(p); await p.click('.vi-cam-send');
  ok('T1 "Vi is looking at the photo…" shown', await p.locator('text=Vi is looking at the photo').count() === 1);
  let s = await waitAnswer(p, n0);
  let body = await p.evaluate(() => document.body.innerText);
  ok('T1 photo answered (with the question)', s >= 0 && /Is this conveyor OK\?/.test(body), `${s}s ` + body.slice(-180).replace(/\n/g, ' | '));
  ok('T1 photo shown in the worker bubble', await p.locator('.flow-card img[alt]').count() >= 1);
  // T2 video
  await p.click('button[aria-label="Show Vi something"]'); await p.click('.vi-capture-video');
  await p.waitForFunction(() => { const v = document.querySelector('.vi-viewfinder'); return v && v.videoWidth > 0; }, null, { timeout: 15000 });
  await p.click('.vi-cam-record'); await p.waitForTimeout(5200);
  const timer = await p.locator('text=/0:0[4-6] \\/ 0:30/').count();
  ok('T2 recording timer runs', timer >= 1);
  await p.click('.vi-cam-stop'); await p.waitForSelector('video.vi-draft', { timeout: 8000 }).catch(() => {});
  const dur = await p.evaluate(async () => { const v = document.querySelector('video.vi-draft'); if (!v) return 0; if (!isFinite(v.duration) || !v.duration) { v.currentTime = 1e6; await new Promise((r) => setTimeout(r, 800)); } return v.duration; });
  ok('T2 video preview plays back', await p.locator('video.vi-draft').count() === 1, `duration ${dur}`);
  n0 = await replies(p); await p.click('.vi-cam-send');
  ok('T2 "Vi is watching the video…" shown', await p.locator('text=Vi is watching the video').count() === 1);
  s = await waitAnswer(p, n0, 120000);
  body = await p.evaluate(() => document.body.innerText);
  ok('T2 video answered', s >= 0, `${s}s ` + body.slice(-200).replace(/\n/g, ' | '));
  ok('T2 video shown in the worker bubble', await p.locator('.vi-user-media video').count() >= 1);
  await p.screenshot({ path: OUT + 'cam_2_video_answer.png' });
  // T3 (I-48) camera → Live: starts Live with the camera on; ending Live returns to the chat
  await p.click('button[aria-label="Show Vi something"]'); await p.click('.vi-capture-live');
  await p.waitForSelector('.vi-live-mode', { timeout: 15000 }).catch(() => {});
  await p.waitForFunction(() => { const v = document.querySelector('.vi-live-preview'); return v && v.videoWidth > 0; }, null, { timeout: 15000 }).catch(() => {});
  ok('T3 camera → Live opens Live mode with the camera on', (await p.locator('.vi-live-mode[data-camera="on"]').count()) === 1 && await p.evaluate(() => (document.querySelector('.vi-live-preview') || {}).videoWidth > 0));
  await p.click('.vi-live-end'); await p.waitForTimeout(1200);
  ok('T3 End closes Live', (await p.locator('.vi-live-mode').count()) === 0);
  // C8 PDF upload
  n0 = await replies(p);
  await p.locator('.vi-gallery-input').setInputFiles(K + 'commercial/invoices/VSI-INV-003.pdf');
  s = await waitAnswer(p, n0);
  ok('C8 PDF upload answered', s >= 0 && await p.locator('.vi-user-media a').count() >= 1, `${s}s ` + (await p.evaluate(() => document.body.innerText)).slice(-160).replace(/\n/g, ' | '));
  ok('no page errors', p.errs.length === 0, JSON.stringify(p.errs));
  // T5 Live + recording: Live keeps running, mic paused only while recording, Live can see the camera
  await p.click('button[title^="New conversation"]');
  await p.locator('button[title="Tap to speak"]').last().click();
  await p.waitForSelector('button[title="End live voice"]', { timeout: 15000 });
  if (await p.locator('.vi-live-min').count()) { await p.click('.vi-live-min'); await p.waitForTimeout(600); } // P7: back to chat, Live keeps running
  await p.waitForTimeout(3000);
  await p.click('button[aria-label="Show Vi something"]', { force: true }); await p.click('.vi-capture-video');
  await p.waitForFunction(() => { const v = document.querySelector('.vi-viewfinder'); return v && v.videoWidth > 0; }, null, { timeout: 15000 });
  await p.click('.vi-cam-record'); await p.waitForTimeout(2500); await p.click('.vi-cam-stop'); await p.waitForSelector('video.vi-draft');
  await p.click('.vi-cam-close'); await p.waitForTimeout(800);
  ok('T5 Live still on after recording', await p.locator('button[title="End live voice"]').count() >= 1);
  ok('T5 camera released after close', await p.evaluate(() => !document.querySelector('.vi-viewfinder')));
  await p.locator('button[title="End live voice"]').last().click({ force: true });
  await ctx.close();
  // T4 permission refused -> clear message + fallback
  const b2 = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--deny-permission-prompts'] });
  const c2 = await b2.newContext({ viewport: { width: 390, height: 844 }, ...AUTH });
  const p2 = await login(c2, 'app');
  await p2.click('button[aria-label="Show Vi something"]'); await p2.click('.vi-capture-photo');
  await p2.waitForSelector('.vi-cam-fallback', { timeout: 10000 }).catch(() => {});
  ok('T4 permission refused -> message + phone-camera / file fallback', await p2.locator('.vi-cam-fallback').count() === 1, (await p2.locator('.vi-camera').innerText().catch(() => '')).replace(/\n/g, ' | '));
  await b2.close();
  // T6 fit of the camera screen on phones
  for (const [w, h] of [[360, 640], [390, 844], [412, 915]]) {
    const c = await b.newContext({ viewport: { width: w, height: h }, permissions: ['camera', 'microphone'], ...AUTH });
    const q = await login(c, 'app');
    await q.click('button[aria-label="Show Vi something"]'); await q.waitForTimeout(600); // let the slide-in animation finish
    const menu = await q.evaluate(() => { const m = document.querySelector('.vi-capture-menu').getBoundingClientRect(); return { top: Math.round(m.top), bottom: Math.round(m.bottom), vh: innerHeight }; });
    await q.click('.vi-capture-video'); await q.waitForSelector('.vi-cam-record', { timeout: 10000 });
    const cam = await q.evaluate(() => { const r = (s) => { const e = document.querySelector(s); return e ? e.getBoundingClientRect() : null; }; const rec = r('.vi-cam-record'), cl = r('.vi-cam-close'); return { rec: rec && Math.round(rec.bottom), close: cl && Math.round(cl.top), vh: innerHeight, hx: document.documentElement.scrollWidth > innerWidth + 1 }; });
    ok(`T6 ${w}x${h} capture menu and camera fit`, menu.top >= 0 && menu.bottom <= menu.vh && cam.rec <= cam.vh && cam.close >= 0 && !cam.hx, JSON.stringify({ menu, cam }));
    if (w === 390) await q.screenshot({ path: OUT + 'cam_3_phone_video.png' });
    await c.close();
  }
  await b.close();
  console.log('RESULT', fails.length ? fails : 'ALL PASS');
})().catch((e) => { console.log('CRASH', String(e).slice(0, 400)); process.exit(1); });
