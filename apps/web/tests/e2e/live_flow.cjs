// §L browser gate (D34–D36): Gemini Live is the default experience.
// Tap 🎙 on Home → live session opens (camera on) → V-SI greets (live caption) → spoken Punjabi question (fake mic) →
// Punjabi live caption reply → typed text goes into Live → recorded clip's verdict is spoken by Live → tap ■ ends.
// Usage: VSI_BASE=... [VSI_BEARER=...] FAKE_WAV=<16k wav with speech + silence> node tests/e2e/live_flow.cjs <dir>
const { chromium } = require('playwright-core');
const fs = require('fs');

const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const OUT = process.argv[2] ?? 'e2e-live';
fs.mkdirSync(OUT, { recursive: true });
const results = [];
const errors = [];
async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    results.push({ step: name, ok: true, s: Math.round((Date.now() - t) / 100) / 10 });
  } catch (e) {
    results.push({ step: name, ok: false, error: e.message.split('\n')[0] });
  }
}
const GURMUKHI = /[\u0A00-\u0A7F]/;

(async () => {
  const args = ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
  if (process.env.FAKE_WAV) args.push(`--use-file-for-fake-audio-capture=${process.env.FAKE_WAV}`);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args });
  const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
    permissions: ['camera', 'microphone'], ...AUTH });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.png` });
  const vsiLive = () => p.$$eval('.bub.vsi.live-bub', (els) => els.map((e) => e.textContent || ''));
  const workerLive = () => p.$$eval('.bub.worker', (els) => els.map((e) => e.textContent || ''));
  let wsOpened = 0;
  p.on('websocket', (ws) => ws.url().includes('/api/v2/live/ws') && wsOpened++);

  await step('Home 🎙 starts Gemini Live (no separate Talk-live button) and V-SI greets', async () => {
    await p.goto(`${BASE}/`);
    await p.waitForSelector('.home2-bar .tb-btn.mic', { timeout: 15000 });
    if (await p.$('.live-btn')) throw new Error('old Talk-live button still present');
    await p.click('.home2-bar .tb-btn.mic');
    await p.waitForSelector('.sess-bar .tb-btn.mic.live-live, .sess-bar .tb-btn.mic.live-speaking', { timeout: 20000 });
    await p.waitForFunction(() => [...document.querySelectorAll('.bub.vsi.live-bub')].some((e) => /\bVi\b|Vedanta/i.test(e.textContent || '')), null, { timeout: 25000 });
    if (wsOpened !== 1) throw new Error(`live sockets opened: ${wsOpened}`);
    await shot('l01_live_greeting');
  });

  await step('Camera opens with Live (V-SI sees what the worker sees)', async () => {
    await p.waitForSelector('.stage-frame.live video', { timeout: 10000 });
    await p.waitForSelector('.live-pill', { timeout: 5000 });
  });

  if (process.env.FAKE_WAV) {
    await step('Spoken Punjabi (fake mic) → live Punjabi transcript + spoken Punjabi reply', async () => {
      await p.waitForFunction((re) => [...document.querySelectorAll('.bub.worker')].some((e) => new RegExp(re).test(e.textContent || '')), GURMUKHI.source, { timeout: 45000 });
      await p.waitForFunction((re) => [...document.querySelectorAll('.bub.vsi.live-bub')].slice(1).some((e) => new RegExp(re).test(e.textContent || '')), GURMUKHI.source, { timeout: 45000 });
      await shot('l02_live_punjabi');
    });
  }

  await step('Typed text during Live goes into the live conversation (voice reply caption)', async () => {
    const before = (await vsiLive()).length;
    await p.fill('.sess-bar .tb-input', 'Please answer in English: what PPE do I need near a conveyor?');
    await p.press('.sess-bar .tb-input', 'Enter');
    await p.waitForFunction(() => [...document.querySelectorAll('.bub.worker')].some((e) => (e.textContent || '').includes('⌨ to Live')), null, { timeout: 5000 });
    await p.waitForFunction((k) => document.querySelectorAll('.bub.vsi.live-bub').length > k, before, { timeout: 30000 });
    if (await p.$('.chat-bub:not(.welcome)')) throw new Error('typed text went to request/response instead of Live');
    await shot('l03_live_typed');
  });

  await step('Clip during Live: record sound → finding card → Live speaks about it', async () => {
    const before = (await vsiLive()).length;
    await p.click('.cap-sound');
    await p.waitForSelector('.cap-sound.recording', { timeout: 5000 });
    await p.waitForTimeout(4000);
    await p.click('.cap-sound');
    await p.waitForSelector('.draft-bar .send-btn', { timeout: 8000 });
    await p.click('.draft-bar .send-btn');
    await p.waitForSelector('.finding', { timeout: 120000 });
    await p.waitForFunction((k) => document.querySelectorAll('.bub.vsi.live-bub').length > k, before, { timeout: 40000 });
    await shot('l04_live_clip');
  });

  await step('Tap ■ ends Live cleanly', async () => {
    await p.click('.sess-bar .tb-btn.mic');
    await p.waitForSelector('.sess-bar .tb-btn.mic:not([class*="live-"])', { timeout: 10000 });
    if (await p.$('.live-pill')) throw new Error('live pill still shown');
  });

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.step}${r.ok ? ` (${r.s}s)` : `: ${r.error}`}`);
  if (errors.length) console.log('page errors:', errors);
  console.log(JSON.stringify({ pass: results.length - failed.length, total: results.length }));
  process.exit(failed.length || errors.length ? 1 : 0);
})();
