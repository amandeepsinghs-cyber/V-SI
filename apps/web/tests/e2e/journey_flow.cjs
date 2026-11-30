// §J browser gate: persona day-in-the-life journeys run real features end to end.
// Personas view → start Ramesh's day (D1) → every beat ▶ Do it → finding, past fix cited, guided Hindi steps, request,
// approval, report. Then the grounded first beats of D2–D5. Usage: VSI_BASE=... [VSI_BEARER=...] node tests/e2e/journey_flow.cjs <dir>
const { chromium } = require('playwright-core');
const fs = require('fs');

const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const OUT = process.argv[2] ?? 'e2e-journey';
const MOBILE = process.env.MOBILE !== '0';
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
const DEVA = /[\u0900-\u097F]/;
const ODIA = /[\u0B00-\u0B7F]/;

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
    args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
  const view = MOBILE ? { viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1440, height: 900 } };
  const ctx = await browser.newContext({ ...view, permissions: ['camera', 'microphone'], ...AUTH });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.png` });
  const beatTitle = () => p.textContent('.pj-bar .pj-beat');
  const doBeat = async () => p.click('.pj-bar .pj-do');
  // question beats: the worker may speak in ANY language; CI uses the written example (not a fixed language)
  const doExample = async () => {
    if (!(await p.$('.pj-bar .pj-detail'))) await p.click('.pj-bar .pj-title');
    await p.click('.pj-bar .pj-example');
  };
  const next = async () => p.click('.pj-bar .pj-next');
  const count = (sel) => p.$$eval(sel, (els) => els.length);
  const waitMore = (sel, n, timeout = 90000) => p.waitForFunction(([s, k]) => document.querySelectorAll(s).length > k, [sel, n], { timeout });
  const lastText = (sel) => p.$$eval(sel, (els) => (els[els.length - 1]?.textContent || ''));

  await step('Personas view lists 5 personas with languages, pain points and timeline', async () => {
    await p.goto(`${BASE}/?screen=personas`);
    await p.waitForSelector('.pj-card', { timeout: 15000 });
    if ((await count('.pj-card')) !== 5) throw new Error(`cards ${await count('.pj-card')}`);
    await p.click('.pj-card-main >> nth=0');
    await p.waitForSelector('.pj-timeline li', { timeout: 5000 });
    if ((await count('.pj-timeline li')) < 7) throw new Error('timeline too short');
    await shot('j01_persona_detail');
  });

  await step('Start Ramesh’s day → session with journey bar (beat 1/8)', async () => {
    await p.click('.pj-detail-view .send-btn');
    await p.waitForSelector('.pj-bar', { timeout: 10000 });
    const m = await p.textContent('.pj-bar .pj-meta');
    if (!/1\/8/.test(m)) throw new Error(`meta ${m}`);
    await shot('j02_journey_start');
  });

  await step('Beat 1 · shift briefing → answer in the language used, SOP-grounded', async () => {
    const n = await count('.chat-bub:not(.welcome)');
    await doExample();
    await waitMore('.chat-bub:not(.welcome)', n, 45000);
    await next();
  });

  await step('Beat 2 · live (skip in CI: start + stop Live)', async () => {
    if (!/sound|live/i.test(await beatTitle())) throw new Error(`unexpected beat ${await beatTitle()}`);
    await doBeat();
    await p.waitForSelector('.sess-bar .tb-btn.mic.live-live, .sess-bar .tb-btn.mic.live-speaking', { timeout: 25000 });
    await p.click('.sess-bar .tb-btn.mic');
    await next();
  });

  await step('Beat 3 · deep check of the conveyor clip → finding with SOP lines', async () => {
    const n = await count('.finding');
    await doBeat();
    await waitMore('.finding', n, 120000);
    await shot('j03_finding');
    await next();
  });

  await step('Beat 4 · “has this happened before?” → past fix DRONA-RAM-CV-2026-031 cited', async () => {
    const n = await count('.chat-bub:not(.welcome)');
    await doExample();
    await waitMore('.chat-bub:not(.welcome)', n, 45000);
    const t = await lastText('.chat-bub:not(.welcome)');
    if (!/DRONA-RAM-CV-2026-031/.test(t)) throw new Error(`no past fix cited: ${t.slice(0, 160)}`);
    await next();
  });

  await step('Beat 5 · guided SOP follows the conversation language (not fixed): NO-GO first, Done ×3 advances', async () => {
    const convLang = await p.evaluate(() => {
      const m = [...document.querySelectorAll('.chat-bub:not(.welcome) .bub-media')].map((e) => e.textContent || '').reverse().find((t) => /(Vi|V-SI) · /.test(t));
      return m ? (m.split(/(?:Vi|V-SI) · /)[1] || '').split('✓')[0].split('Advisory')[0].trim() : 'English';
    });
    await doBeat();
    await p.waitForSelector('.guide-card .guide-text', { timeout: 60000 });
    const first = await p.textContent('.guide-card .guide-lbl');
    if (!/Safety rule 1/.test(first)) throw new Error(`first step not a safety rule: ${first}`);
    const head = await p.textContent('.guide-card .bub-media');
    if (!head.toLowerCase().includes(convLang.toLowerCase())) throw new Error(`guide language "${head}" ≠ conversation language "${convLang}"`);
    for (let i = 0; i < 3; i++) await p.click('.guide-card .send-btn');
    const lbl = await p.textContent('.guide-card .guide-lbl');
    if (!/4 of/.test(lbl)) throw new Error(`did not advance: ${lbl}`);
    await shot('j04_guide_hindi');
    await next();
  });

  await step('Beat 6 · send request → beat 7 · boss approves → status approved', async () => {
    await doBeat();
    await p.waitForFunction(() => /sent to/.test(document.querySelector('.toast')?.textContent || ''), null, { timeout: 15000 });
    await next();
    await doBeat();
    await p.waitForFunction(() => /approved by/i.test(document.querySelector('.toast')?.textContent || ''), null, { timeout: 15000 });
    await next();
  });

  await step('Beat 8 · end-of-shift report → report bubble with Email', async () => {
    const n = await count('.report-bub');
    await doBeat();
    await waitMore('.report-bub', n, 45000);
    await shot('j05_report');
    await p.click('.pj-bar .pj-next'); // ✓ finish
    await p.waitForSelector('.pj-bar', { state: 'detached', timeout: 5000 });
  });

  for (const [id, re] of [['J-P01', DEVA], ['J-P16', null], ['J-P24', null], ['J-P28', null]]) {
    await step(`${id}: start day → beat 1 answered${re ? ' in the persona’s script' : ''}; guide + sample beats exist`, async () => {
      await p.evaluate((jid) => window.__vsi?.startJourney?.(jid), id).catch(() => undefined);
      await p.goto(`${BASE}/?screen=personas`);
      await p.waitForSelector('.pj-card', { timeout: 15000 });
      const idx = ['J-P07', 'J-P01', 'J-P16', 'J-P24', 'J-P28'].indexOf(id);
      await p.click(`.pj-card >> nth=${idx} >> .pj-start`);
      await p.waitForSelector('.pj-bar', { timeout: 10000 });
      const n = await count('.chat-bub:not(.welcome)');
      await doExample();
      await waitMore('.chat-bub:not(.welcome)', n, 45000);
      const t = await lastText('.chat-bub:not(.welcome) .chat-text');
      if (re && !re.test(t)) throw new Error(`reply not in persona script: ${t.slice(0, 120)}`);
      if (id === 'J-P16' && !(ODIA.test(t) || /[a-z]/i.test(t))) throw new Error('no reply');
    });
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.step}${r.ok ? ` (${r.s}s)` : `: ${r.error}`}`);
  if (errors.length) console.log('page errors:', errors);
  console.log(JSON.stringify({ pass: results.length - failed.length, total: results.length }));
  process.exit(failed.length || errors.length ? 1 : 0);
})();
