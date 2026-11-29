// V-SI v2 end-to-end: Google-like home → session → real AI analysis (Gemini 4 Argon) → Send → approve (live) → mobile toggle.
// Usage: VSI_BASE=http://127.0.0.1:8092 node tests/e2e/v2_flow.cjs <screenshot-dir>
const { chromium } = require('playwright-core');
const fs = require('fs');

const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const OUT = process.argv[2] ?? 'e2e-v2';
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
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const shot = (p, n) => p.screenshot({ path: `${OUT}/${n}.png` });
  // Private Cloud Run: VSI_BEARER=<identity token> lets the test use the tester's own credential.
  const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['camera', 'microphone'], ...AUTH });
  const w = await ctx.newPage();
  w.on('pageerror', (e) => errors.push(`web: ${e.message}`));

  await step('web: Google-like home with talk bar + demo launcher', async () => {
    await w.goto(`${BASE}/?view=desktop`);
    await w.waitForSelector('.home2-hero .talkbar', { timeout: 15000 });
    await w.waitForSelector('.demo-card');
    await shot(w, 'v2_01_home');
  });

  for (const demo of ['D1', 'D2', 'D3', 'D4']) {
    await step(`${demo}: open demo → machine card + diagram`, async () => {
      await w.evaluate(() => window.speechSynthesis && (window.speechSynthesis.speak = () => {}));
      await w.click('.top2-nav button:has-text("Home")');
      await w.click(`.demo-card:has-text("${demo}")`);
      await w.waitForSelector('.ctx-card .ctx-title', { timeout: 10000 });
      await w.waitForSelector('.diagram svg');
      await shot(w, `v2_${demo}_02_session`);
    });
    await step(`${demo}: sample fault clip → real Gemini analysis → finding card`, async () => {
      const fault = await w.$('.samples .chip:has-text("⚠")');
      await (fault ?? (await w.$('.samples .chip'))).click();
      await w.click('text=Ask V-SI about this clip');
      await w.waitForSelector('.finding', { timeout: 180000 });
      await w.waitForTimeout(800);
      await shot(w, `v2_${demo}_03_finding`);
    });
    await step(`${demo}: Send request → tracker`, async () => {
      const btn = await w.$('.finding .send-btn');
      if (!btn) throw new Error('no action offered (condition may be normal/uncertain)');
      await btn.click();
      await w.waitForSelector('.tracker .trk', { timeout: 10000 });
      await shot(w, `v2_${demo}_04_sent`);
    });
  }

  await step('Live: 🎙 Talk live connects (fake mic + camera) and stops cleanly', async () => {
    await w.click('.top2-nav button:has-text("Home")');
    await w.click('.home2-live');
    await w.waitForSelector('.live-btn.on', { timeout: 15000 });
    await w.waitForFunction(() => !/connecting|error/.test(document.querySelector('.live-btn')?.textContent || ''), null, { timeout: 15000 });
    await shot(w, 'v2_live_01_connected');
    await w.click('.live-btn.on');
    await w.waitForSelector('.live-btn:not(.on)', { timeout: 10000 });
  });

  await step('D5: open invoice demo → sample invoices', async () => {
    await w.click('.top2-nav button:has-text("Home")');
    await w.click('.demo-card:has-text("D5")');
    await w.waitForSelector('.ctx-card .ctx-title', { timeout: 10000 });
    await w.click('.samples .chip:has-text("0401")');
    await w.waitForSelector('.stage-frame img.doc-img');
    await shot(w, 'v2_D5_02_session');
  });
  await step('D5: invoice → Gemini reads it → rules check flags the rate → hold offered', async () => {
    await w.click('text=Check this invoice');
    await w.waitForSelector('.finding .inv-checks', { timeout: 180000 });
    if (!(await w.$('.finding .inv-checks tr.bad'))) throw new Error('expected a failed check on INV-001 (rate)');
    await w.waitForTimeout(600);
    await shot(w, 'v2_D5_03_finding');
  });
  await step('D5: Send hold → tracker', async () => {
    await w.click('.finding .send-btn');
    await w.waitForSelector('.tracker .trk', { timeout: 10000 });
    await shot(w, 'v2_D5_04_sent');
  });

  await step('approvals: boss approves → worker tracker updates live', async () => {
    const boss = await ctx.newPage();
    boss.on('pageerror', (e) => errors.push(`boss: ${e.message}`));
    await boss.goto(`${BASE}/?view=desktop&screen=approvals`);
    await boss.waitForSelector('.appr-item .send-btn', { timeout: 15000 });
    await shot(boss, 'v2_05_approvals');
    await boss.click('.appr-item .send-btn');
    await w.waitForSelector('.trk-steps li.done:nth-child(2)', { timeout: 10000 });
    await w.waitForSelector('.trk-steps li.done:nth-child(3)', { timeout: 10000 });
    await shot(w, 'v2_06_worker_approved');
    await boss.close();
  });

  await step('doc viewer opens at cited line', async () => {
    const c = await w.$('.finding .cite-line');
    if (!c) throw new Error('no citation');
    await c.click();
    await w.waitForSelector('.doc .dl.hl', { timeout: 10000 });
    await shot(w, 'v2_07_doc');
    await w.click('.doc .ghost-btn');
  });

  await step('toggle → mobile (phone frame) session', async () => {
    await w.keyboard.press('m');
    await w.waitForSelector('.device-bezel .v2.m', { timeout: 5000 });
    await w.waitForTimeout(400);
    const box = await w.$eval('.device-bezel .sess-scroll', (el) => el.getBoundingClientRect().width);
    if (box < 250) throw new Error(`mobile session content too narrow (${box}px)`);
    await shot(w, 'v2_08_mobile_session');
    await w.click('.v2-tabs button:has-text("Home")');
    await w.waitForTimeout(300);
    await shot(w, 'v2_09_mobile_home');
  });

  await step('Pixel 412×915: auto mobile, no toggle', async () => {
    const p = await browser.newPage({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2.625, ...AUTH }); // Pixel 8
    await p.goto(`${BASE}/`);
    await p.waitForSelector('.v2.m', { timeout: 15000 });
    if (await p.$('.toggle2')) throw new Error('toggle visible on phone');
    await shot(p, 'v2_10_phone_home');
    await p.close();
  });

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length, results, errors }, null, 2));
  process.exit(failed.length || errors.length ? 1 : 0);
})().catch((e) => {
  console.error('E2E crashed:', e.message);
  process.exit(2);
});
