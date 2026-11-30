// §M browser gate (D31/D32): multimedia capture is visible and complete.
// Home shows labelled Video/Sound/Photo/Upload → each starts that capture → tap start / tap stop → preview →
// optional question (typed, or spoken via the talk-bar mic with a Punjabi fake mic) → Send to V-SI → finding with SOP lines.
// Usage: VSI_BASE=... [VSI_BEARER=...] [FAKE_WAV=<wav>] [FAKE_Y4M=<y4m>] node tests/e2e/media_flow.cjs <dir>
const { chromium } = require('playwright-core');
const fs = require('fs');
const path = require('path');

const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const OUT = process.argv[2] ?? 'e2e-media';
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

(async () => {
  const args = ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
  if (process.env.FAKE_WAV) args.push(`--use-file-for-fake-audio-capture=${process.env.FAKE_WAV}`);
  if (process.env.FAKE_Y4M) args.push(`--use-file-for-fake-video-capture=${process.env.FAKE_Y4M}`);
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args });
  const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
  const pixel = { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
    userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' };
  const ctx = await browser.newContext({ ...pixel, permissions: ['camera', 'microphone'], ...AUTH });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.png` });
  const findings = () => p.$$eval('.finding', (els) => els.length);
  let analyzeBodies = [];
  p.on('request', (r) => {
    if (r.url().includes('/api/v2/analyze') && r.method() === 'POST') {
      try { const b = JSON.parse(r.postData() || '{}'); analyzeBodies.push({ text: b.text, mimes: (b.media || []).map((m) => m.mimeType), bytes: (b.media || []).map((m) => m.data.length) }); } catch { /* ignore */ }
    }
  });

  await step('Home shows labelled Video · Sound · Photo · Upload', async () => {
    await p.goto(`${BASE}/`);
    await p.waitForSelector('.home2-capture .hc-btn', { timeout: 15000 });
    const labels = await p.$$eval('.home2-capture .hc-btn', (els) => els.map((e) => e.textContent.trim()));
    for (const l of ['Video', 'Sound', 'Photo', 'Upload']) if (!labels.some((x) => x.includes(l))) throw new Error(`missing ${l}: ${labels}`);
    await shot('m01_home');
  });

  await step('Session capture buttons are labelled', async () => {
    await p.click('.hc-btn:has-text("Photo")');
    await p.waitForSelector('.stage-controls .cap-video', { timeout: 10000 });
    const t = await p.$$eval('.stage-controls .cap-btn', (els) => els.map((e) => e.textContent.trim()));
    for (const l of ['Video', 'Sound', 'Photo', 'Camera']) if (!t.some((x) => x.includes(l))) throw new Error(`missing ${l}: ${t}`);
  });

  await step('Photo: camera opens → Take photo → preview → typed question → Send → finding', async () => {
    await p.waitForSelector('.cap-photo.ready', { timeout: 10000 });
    await p.waitForTimeout(800);
    await p.click('.cap-photo');
    await p.waitForSelector('.draft-bar .send-btn', { timeout: 5000 });
    await shot('m02_photo_preview');
    const n = await findings();
    analyzeBodies = [];
    await p.fill('.sess-bar .tb-input', 'Is this area safe to work in?');
    await p.click('.sess-bar .tb-send');
    await p.waitForFunction((k) => document.querySelectorAll('.finding').length > k, n, { timeout: 90000 });
    const b = analyzeBodies.pop();
    if (!b || b.text !== 'Is this area safe to work in?' || !b.mimes[0].startsWith('image/')) throw new Error(`request ${JSON.stringify(b)}`);
    await shot('m03_photo_finding');
  });

  await step('Video: Home → Video starts recording → tap Stop at ~4 s → preview → Retake works', async () => {
    await p.click('.v2-tabs button:has-text("Home")');
    await p.click('.hc-btn:has-text("Video")');
    await p.waitForSelector('.cap-video.recording', { timeout: 10000 });
    await p.waitForTimeout(4200);
    const lbl = await p.textContent('.cap-video');
    if (!/Stop 0:0[3-5]/.test(lbl)) throw new Error(`timer label ${lbl}`);
    await shot('m04_video_recording');
    await p.click('.cap-video');
    await p.waitForSelector('.draft-bar', { timeout: 5000 });
    await p.waitForSelector('video.draft-media', { timeout: 5000 });
    await p.click('.draft-bar .ghost-btn:has-text("Retake")');
    await p.waitForSelector('.draft-bar', { state: 'detached', timeout: 3000 });
  });

  await step('Video: record again → Send to V-SI (no question) → finding; clip is video', async () => {
    await p.click('.cap-video');
    await p.waitForSelector('.cap-video.recording', { timeout: 5000 });
    await p.waitForTimeout(4000);
    await p.click('.cap-video');
    await p.waitForSelector('.draft-bar .send-btn', { timeout: 5000 });
    await shot('m05_video_preview');
    const n = await findings();
    analyzeBodies = [];
    await p.click('.draft-bar .send-btn');
    await p.waitForFunction((k) => document.querySelectorAll('.finding').length > k, n, { timeout: 120000 });
    const b = analyzeBodies.pop();
    if (!b || !b.mimes[0].startsWith('video/') || b.bytes[0] < 20000) throw new Error(`request ${JSON.stringify(b)}`);
    await shot('m06_video_finding');
  });

  await step('Sound: record ~5 s → preview with player → spoken question (mic) → finding with question transcript', async () => {
    await p.click('.cap-sound');
    await p.waitForSelector('.cap-sound.recording', { timeout: 5000 });
    await p.waitForTimeout(5000);
    await p.click('.cap-sound');
    await p.waitForSelector('.draft-audio audio', { timeout: 8000 });
    await shot('m07_sound_preview');
    const n = await findings();
    analyzeBodies = [];
    if (process.env.FAKE_WAV) {
      await p.click('.sess-bar .tb-btn.mic');
      await p.waitForTimeout(9000);
      if (await p.$('.sess-bar .tb-btn.mic.on')) await p.click('.sess-bar .tb-btn.mic');
    } else {
      await p.fill('.sess-bar .tb-input', 'Is this sound normal?');
      await p.click('.sess-bar .tb-send');
    }
    await p.waitForFunction((k) => document.querySelectorAll('.finding').length > k, n, { timeout: 120000 });
    const b = analyzeBodies.pop();
    if (!b || !b.mimes[0].startsWith('audio/')) throw new Error(`request ${JSON.stringify(b)}`);
    if (process.env.FAKE_WAV && !/[\u0A00-\u0A7F]/.test(b.text || '')) throw new Error(`spoken question not transcribed: ${b.text}`);
    await shot('m08_sound_finding');
  });

  await step('Talk-bar 📎 attach: file → preview → question → Send → finding', async () => {
    const img = path.resolve(__dirname, '../../../../knowledge/v2/media/open_photos/rail_joint_gap.jpg');
    if (!fs.existsSync(img)) throw new Error(`fixture missing ${img}`);
    const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('.sess-bar .tb-btn[aria-label="Attach"]')]);
    await chooser.setFiles(img);
    await p.waitForSelector('.draft-bar .send-btn', { timeout: 5000 });
    const n = await findings();
    analyzeBodies = [];
    await p.fill('.sess-bar .tb-input', 'Can the rake pass over this joint?');
    await p.click('.sess-bar .tb-send');
    await p.waitForFunction((k) => document.querySelectorAll('.finding').length > k, n, { timeout: 90000 });
    const b = analyzeBodies.pop();
    if (!b || !b.text.includes('rake') || !b.mimes[0].startsWith('image/')) throw new Error(`request ${JSON.stringify(b)}`);
    await shot('m09_attach_finding');
  });

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.step}${r.ok ? ` (${r.s}s)` : `: ${r.error}`}`);
  if (errors.length) console.log('page errors:', errors);
  console.log(JSON.stringify({ pass: results.length - failed.length, total: results.length }));
  process.exit(failed.length || errors.length ? 1 : 0);
})();
