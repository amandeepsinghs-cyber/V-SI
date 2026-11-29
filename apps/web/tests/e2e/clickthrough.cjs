// V-SI Stage A end-to-end click-through (F-96).
// Uses the system Chrome via playwright-core, so no browser download is needed.
// Usage: VSI_BASE=http://127.0.0.1:8092 node tests/e2e/clickthrough.cjs <screenshot-dir>
const { chromium } = require('playwright-core');
const fs = require('fs');

const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const OUT = process.argv[2] ?? 'e2e-shots';
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const errors = [];
async function step(name, fn) {
  try {
    await fn();
    results.push({ step: name, ok: true });
  } catch (e) {
    results.push({ step: name, ok: false, error: e.message.split('\n')[0] });
  }
}

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
  const watch = (page, tag) => {
    page.on('pageerror', (e) => errors.push(`${tag}: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`${tag} console: ${m.text()}`));
  };
  const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });

  // ---------- Web view (supervisor) ----------
  const d = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  watch(d, 'web');
  await step('web: splash then control-room home', async () => {
    await d.goto(`${BASE}/?view=desktop`);
    await d.waitForSelector('.scene-card', { timeout: 10000 });
    await shot(d, '01_web_home_deep_ore');
  });
  await step('web: lens scan → STOP verdict with citation', async () => {
    await d.click('.scene-card');
    await d.click('text=Analyse scene');
    await d.waitForTimeout(600);
    await shot(d, '02_web_lens_scanning');
    await d.waitForSelector('.verdict-stop', { timeout: 8000 });
    await d.waitForSelector('.desk-evidence .cite');
    await d.waitForTimeout(500);
    await shot(d, '03_web_lens_verdict');
  });
  await step('web: CCTV / T-Pulse source shows HUD', async () => {
    await d.click('.segmented button:has-text("Plant CCTV")');
    await d.waitForSelector('.cctv-hud');
    await d.mouse.wheel(0, -2000);
    await shot(d, '04_web_lens_cctv');
    await d.click('.segmented button:has-text("Worker camera")');
  });
  await step('web: generate report → A4 paper', async () => {
    await d.click('text=/Generate .* report/');
    await d.waitForSelector('.paper');
    await shot(d, '05_web_report_a4');
  });
  await step('web: approve → flywheel moment', async () => {
    await d.click('text=Approve & send');
    await d.waitForSelector('.flywheel');
    await d.waitForTimeout(2200);
    await shot(d, '06_web_flywheel');
    await d.click('.flywheel-backdrop', { position: { x: 10, y: 10 } });
  });
  await step('web: ask returns cited answer', async () => {
    await d.click('.desk-nav-item:has-text("Ask")');
    await d.fill('.ask-bar input', 'Rail joint gap is more than 9 mm, what is the SOP?');
    await d.click('.ask-bar button[type=submit]');
    await d.waitForSelector('.bubble-vsi .cite', { timeout: 8000 });
    await shot(d, '07_web_ask');
  });
  await step('web: daylight theme', async () => {
    await d.keyboard.press('t');
    await d.click('.desk-nav-item:has-text("Home")');
    await d.waitForTimeout(300);
    await shot(d, '08_web_home_daylight');
    await d.keyboard.press('t');
  });

  // ---------- Mobile view in phone frame ----------
  await step('frame: M toggles to phone frame', async () => {
    await d.keyboard.press('m');
    await d.waitForSelector('.device-bezel');
    await d.click('.mob-tab:has-text("Home")');
    await d.waitForTimeout(300);
    await shot(d, '09_frame_home');
  });
  await step('frame: lens preset → verdict, mic does not overlap content', async () => {
    await d.click('.mob-tab:has-text("Lens")');
    await d.click('text=Scan preset');
    await d.waitForSelector('.device-screen .verdict', { timeout: 8000 });
    const overlap = await d.evaluate(() => {
      const mic = document.querySelector('.mob-mic').getBoundingClientRect();
      const main = document.querySelector('.mob-main').getBoundingClientRect();
      return mic.top < main.bottom - 30; // mic may only overhang the tab bar edge
    });
    if (overlap) throw new Error('centre mic overlaps the content area');
    await shot(d, '10_frame_lens_verdict');
  });
  await step('frame: ask (Hindi suggestion) returns cited answer', async () => {
    await d.click('.mob-mic');
    // Session is shared across views, so the chat already has history (no suggestion chips); type instead.
    await d.fill('.device-screen .ask-bar input', 'तेल फैल गया है, अब क्या करूं?');
    await d.click('.device-screen .ask-bar button[type=submit]');
    await d.waitForFunction(() => document.querySelectorAll('.device-screen .bubble-vsi .cite').length >= 2, null, { timeout: 8000 });
    await shot(d, '11_frame_ask');
  });
  await step('frame: offline toggle shows strip', async () => {
    await d.click('.mob-offline');
    await d.waitForSelector('.offline-strip');
    await shot(d, '12_frame_offline');
    await d.click('.mob-offline');
  });

  // ---------- Real phone viewport + deep link + Hindi chrome ----------
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  watch(p, 'phone');
  await step('phone: auto → mobile, toggle hidden', async () => {
    await p.goto(`${BASE}/`);
    await p.waitForSelector('.mob-tabs', { timeout: 10000 });
    if (await p.isVisible('.mob-toggle')) throw new Error('toggle visible on a real phone');
    await shot(p, '13_phone_home');
  });
  await step('phone: Hindi UI chrome', async () => {
    await p.selectOption('.hero-card >> xpath=preceding::select[1]', 'hi');
    await p.waitForSelector('text=हर हाथ में इंटेलिजेंस');
    await shot(p, '14_phone_home_hindi');
  });
  await step('phone: deep link ?scene=P06-hazard&tab=lens', async () => {
    await p.goto(`${BASE}/?scene=P06-hazard&tab=lens`);
    await p.waitForSelector('img[src*="P06-hazard"]', { timeout: 10000 });
    await shot(p, '15_phone_deeplink_P06');
  });
  await step('phone: daylight theme', async () => {
    await p.evaluate(() => localStorage.setItem('vsi.theme', 'daylight'));
    await p.goto(`${BASE}/`);
    await p.waitForSelector('.mob-tabs', { timeout: 10000 });
    await shot(p, '16_phone_home_daylight');
    await p.evaluate(() => localStorage.removeItem('vsi.theme'));
  });

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  console.log(JSON.stringify({ passed: results.length - failed.length, failed: failed.length, results, errors }, null, 2));
  process.exit(failed.length || errors.length ? 1 : 0);
})().catch((e) => {
  console.error('E2E crashed:', e.message);
  process.exit(2);
});
