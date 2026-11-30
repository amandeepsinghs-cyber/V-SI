// D50 gate: typed text never reverses — plain keys and IME composition (Gboard / Hindi input style), on every screen,
// including during Gemini Live (frequent re-renders). Usage: VSI_BASE=... [VSI_BEARER=...] node tests/e2e/typing_flow.cjs
const { chromium } = require('playwright-core');
const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
  const fails = [];
  const cases = [['home', '/?view=desktop', false], ['session', '/?view=desktop&demo=D1', false], ['phone-frame', '/?view=mobile&demo=OPEN', false],
    ['journey', '/?journey=J-P07', false], ['live', '/?view=desktop&demo=OPEN', true], ['live-phone-frame', '/?view=mobile&demo=OPEN', true]];
  for (const [name, url, live] of cases) {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['camera', 'microphone'], ...AUTH });
    const p = await ctx.newPage();
    await p.goto(BASE + url);
    const sel = '.sess-bar .tb-input, .home2-bar .tb-input';
    await p.waitForSelector(sel, { timeout: 20000 });
    if (live) {
      await p.click('.sess-bar .tb-btn.mic');
      await p.waitForSelector('.sess-bar .tb-btn.mic.live-live, .sess-bar .tb-btn.mic.live-speaking', { timeout: 25000 });
    }
    await p.click(sel);
    await p.keyboard.type('hello world', { delay: 90 });
    const cdp = await ctx.newCDPSession(p);
    for (const w of [' नमस्ते', ' ਸਤਿ']) {
      for (let i = 1; i <= w.length; i++) { await cdp.send('Input.imeSetComposition', { text: w.slice(0, i), selectionStart: i, selectionEnd: i }); await p.waitForTimeout(120); }
      await cdp.send('Input.insertText', { text: w });
    }
    const v = await p.inputValue(sel);
    const ok = v === 'hello world नमस्ते ਸਤਿ';
    console.log(`${ok ? 'PASS' : 'FAIL'} ${name.padEnd(17)} ${JSON.stringify(v)}`);
    if (!ok) fails.push(name);
    await ctx.close();
  }
  await b.close();
  console.log(JSON.stringify({ pass: cases.length - fails.length, total: cases.length }));
  process.exit(fails.length ? 1 : 0);
})();
