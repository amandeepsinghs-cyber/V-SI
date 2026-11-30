// §L5 gate (D36): if Gemini Live cannot connect, the app says so and 🎙 falls back to record-and-reply.
const { chromium } = require('playwright-core');
const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, permissions: ['camera', 'microphone'], ...AUTH });
  const p = await ctx.newPage();
  await p.routeWebSocket(/\/api\/v2\/live\/ws/, (ws) => ws.close()); // simulate Live being unreachable
  const res = [];
  try {
    await p.goto(`${BASE}/?demo=OPEN`);
    await p.waitForSelector('.sess-bar .tb-btn.mic', { timeout: 15000 });
    await p.click('.sess-bar .tb-btn.mic');
    await p.waitForFunction(() => /Live voice unavailable/.test(document.querySelector('.toast')?.textContent || ''), null, { timeout: 15000 });
    res.push('PASS live failure is announced');
    const ph = await p.getAttribute('.sess-bar .tb-input', 'placeholder');
    if (!/Live unavailable/.test(ph || '')) throw new Error(`placeholder: ${ph}`);
    await p.click('.sess-bar .tb-btn.mic');
    await p.waitForSelector('.sess-bar .tb-btn.mic.on', { timeout: 5000 });
    res.push('PASS 🎙 falls back to record-and-reply');
    await p.click('.sess-bar .tb-btn.mic');
  } catch (e) {
    res.push(`FAIL ${e.message.split('\n')[0]}`);
  }
  await browser.close();
  res.forEach((r) => console.log(r));
  process.exit(res.some((r) => r.startsWith('FAIL')) ? 1 : 0);
})();
