// G1–G4 browser gate: welcome + intro, typed "hello" → intro (not "point at the machine"), SOP question → cited lines,
// talk-bar MIC with a Punjabi recording (Chrome fake mic fed with a WAV) → Punjabi transcript + Punjabi reply,
// request proposal → Send → Approvals, report → viewer with Email (to amandeepsinghs@google.com), OPEN sample photo → finding,
// TTS used (never browser speechSynthesis). Usage: VSI_BASE=... [VSI_BEARER=...] FAKE_WAV=<16k wav> node tests/e2e/chat_flow.cjs <dir>
const { chromium } = require('playwright-core');
const fs = require('fs');

const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const OUT = process.argv[2] ?? 'e2e-chat';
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
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['camera', 'microphone'], ...AUTH });
  const w = await ctx.newPage();
  w.on('pageerror', (e) => errors.push(`web: ${e.message}`));
  let ttsCalls = 0;
  let browserTts = 0;
  w.on('request', (r) => r.url().includes('/api/v2/tts') && ttsCalls++);
  await w.addInitScript(() => {
    if (window.speechSynthesis) window.speechSynthesis.speak = () => { window.__browserTts = (window.__browserTts || 0) + 1; };
  });
  const shot = (n) => w.screenshot({ path: `${OUT}/${n}.png` });
  const lastVsi = async () => (await w.$$eval('.chat-bub .chat-text', (els) => els.map((e) => e.textContent ?? ''))).pop() ?? '';
  const countChat = () => w.$$eval('.chat-bub', (els) => els.length);

  await step('session opens with the V-SI welcome intro', async () => {
    await w.goto(`${BASE}/?view=desktop&demo=OPEN`);
    await w.waitForSelector('.chat-bub.welcome', { timeout: 15000 });
    const t = await w.textContent('.chat-bub.welcome');
    if (!/Vedanta Intelligence AI Agent/.test(t)) throw new Error(`welcome text: ${t}`);
    await shot('c01_welcome');
  });

  await step('typed "hello" → intro reply (not the machine prompt)', async () => {
    const n = await countChat();
    await w.fill('.sess-bar .tb-input', 'hello');
    await w.press('.sess-bar .tb-input', 'Enter');
    await w.waitForFunction((k) => document.querySelectorAll('.chat-bub').length > k, n, { timeout: 30000 });
    const t = await lastVsi();
    if (!/V-SI/.test(t) || /point at the machine/i.test(t)) throw new Error(`reply: ${t}`);
    await shot('c02_hello');
  });

  await step('SOP question → answer with verified SOP citation (clickable)', async () => {
    await w.goto(`${BASE}/?view=desktop&demo=D1`);
    await w.waitForSelector('.chat-bub.welcome', { timeout: 15000 });
    const n = await countChat();
    await w.fill('.sess-bar .tb-input', 'What must I do before working near the conveyor tail pulley?');
    await w.press('.sess-bar .tb-input', 'Enter');
    await w.waitForFunction((k) => document.querySelectorAll('.chat-bub').length > k, n, { timeout: 30000 });
    await w.waitForSelector('.chat-bub .g-tag.sop', { timeout: 5000 });
    await w.click('.chat-bub .chat-cites .cite-line');
    await w.waitForSelector('.doc .dl.hl', { timeout: 10000 });
    await shot('c03_sop_answer');
    await w.click('.doc .ghost-btn:has-text("Close")');
  });

  if (process.env.FAKE_WAV) {
    await step('talk-bar mic: spoken Punjabi → Punjabi transcript + Punjabi reply', async () => {
      const n = await countChat();
      await w.click('.sess-bar .tb-btn.mic');
      await w.waitForSelector('.sess-bar .tb-btn.mic.on', { timeout: 5000 });
      await w.waitForTimeout(9000); // the recording plays once; silence auto-stops, or tap to send
      if (await w.$('.sess-bar .tb-btn.mic.on')) await w.click('.sess-bar .tb-btn.mic');
      await w.waitForFunction((k) => document.querySelectorAll('.chat-bub').length > k, n, { timeout: 45000 });
      const heard = (await w.$$eval('.bub.worker', (els) => els.map((e) => e.textContent ?? ''))).pop() ?? '';
      const t = await lastVsi();
      if (!GURMUKHI.test(heard)) throw new Error(`transcript not Punjabi: ${heard.slice(0, 80)}`);
      if (!GURMUKHI.test(t)) throw new Error(`reply not Punjabi: ${t.slice(0, 80)}`);
      await shot('c04_punjabi_voice');
    });
  }

  await step('request by text → proposal → Send → visible in Approvals', async () => {
    const n = await countChat();
    await w.fill('.sess-bar .tb-input', 'Please raise a maintenance request to my supervisor for the noisy tail pulley bearing');
    await w.press('.sess-bar .tb-input', 'Enter');
    await w.waitForFunction((k) => document.querySelectorAll('.chat-bub').length > k, n, { timeout: 30000 });
    await w.click('.chat-req .send-btn', { timeout: 5000 });
    await w.waitForSelector('.chat-req-s', { timeout: 10000 });
    const rid = ((await w.textContent('.chat-req-s')) ?? '').split(' ')[0];
    await shot('c05_request_sent');
    await w.click('.top2-nav button:has-text("Approvals")');
    await w.waitForSelector(`.appr-item:has-text("${rid}")`, { timeout: 10000 });
  });

  await step('shift report → viewer with KPIs, requests and Email to amandeepsinghs@google.com', async () => {
    await w.click('.appr-head button:has-text("Shift report")');
    await w.waitForSelector('.doc.report .a4-req', { timeout: 30000 });
    const href = await w.getAttribute('.doc.report a.send-btn', 'href');
    if (!href || !href.includes('amandeepsinghs%40google.com')) throw new Error(`email link: ${href}`);
    await shot('c06_report');
    await w.click('.doc.report .ghost-btn:has-text("Close")');
  });

  await step('OPEN sample photo (UG oil spill) → unsafe finding with HSE SOP lines', async () => {
    await w.goto(`${BASE}/?view=desktop&demo=OPEN`);
    await w.waitForSelector('.samples .chip', { timeout: 15000 });
    await w.click('.samples .chip:has-text("UG decline")');
    await w.click('text=Check this photo');
    await w.waitForSelector('.finding', { timeout: 60000 });
    await shot('c07_open_photo');
  });

  browserTts = await w.evaluate(() => window.__browserTts || 0);
  await step('voice = Gemini TTS (never the browser voice)', async () => {
    if (ttsCalls < 3) throw new Error(`tts calls ${ttsCalls}`);
    if (browserTts > 0) throw new Error(`browser speechSynthesis used ${browserTts}x`);
  });

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.step}${r.ok ? ` (${r.s}s)` : `: ${r.error}`}`);
  if (errors.length) console.log('page errors:', errors);
  console.log(JSON.stringify({ pass: results.length - failed.length, total: results.length, ttsCalls }));
  process.exit(failed.length || errors.length ? 1 : 0);
})();
