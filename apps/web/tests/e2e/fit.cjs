// Fit test: on first load every mobile screen must fit the screen — no page scroll, no scrolling container, key controls
// fully visible. Pixel 8 portrait + landscape (real-phone mode) and the laptop phone frame.
// Usage: VSI_BASE=http://127.0.0.1:8080 node tests/e2e/fit.cjs <screenshot dir>   (VSI_BEARER optional, for IAP)
const { chromium } = require('playwright-core');

const BASE = process.env.VSI_BASE || 'http://127.0.0.1:8080';
const OUT = process.argv[2] || '.';
const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
const SCREENS = [
  ['home', '/'], ['open', '/?demo=OPEN'], ['d1', '/?demo=D1'], ['d2', '/?demo=D2'], ['d3', '/?demo=D3'], ['d4', '/?demo=D4'],
  ['d5', '/?demo=D5'], ['approvals', '/?screen=approvals'], ['personas', '/?screen=personas'], ['journey', '/?journey=J-P07'],
];
const MUST_SEE = { home: ['.home2-live', '.talkbar', '.v2-tabs'], approvals: ['.v2-tabs'], personas: ['.v2-tabs', '.pj-start'] };
const SESSION_MUST = ['.talkbar .tb-btn.mic', '.cap-video', '.cap-sound', '.cap-photo', '.talkbar', '.v2-tabs', '.m-ctx-chip'];

(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const fails = [];
  const check = async (page, tag, name, frameSel) => {
    const r = await page.evaluate(([must, frameSel]) => {
      const root = frameSel ? document.querySelector(frameSel) : null;
      const bound = root ? root.getBoundingClientRect() : { top: 0, left: 0, bottom: innerHeight, right: innerWidth };
      const doc = document.documentElement;
      const scrollers = [];
      for (const el of document.querySelectorAll('*')) {
        const cs = getComputedStyle(el);
        if (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 2 && el.offsetParent !== null) {
          scrollers.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} ${el.clientHeight}/${el.scrollHeight}`);
        }
      }
      const hidden = must.filter((sel) => {
        const el = document.querySelector(sel);
        if (!el) return true;
        const rc = el.getBoundingClientRect();
        return rc.top < bound.top - 1 || rc.bottom > bound.bottom + 1 || rc.left < bound.left - 1 || rc.right > bound.right + 1 || rc.height === 0;
      });
      // horizontal clipping: any control or panel extending past the screen edge (found 2026-11-29: 360 px phone)
      const clipped = [];
      for (const el of document.querySelectorAll('button, input, select, .stage-frame, .talkbar, .m-ctx-chip, .bub')) {
        if (el.offsetParent === null) continue;
        const rc = el.getBoundingClientRect();
        if (rc.width > 0 && (rc.right > bound.right + 1 || rc.left < bound.left - 1)) clipped.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} ${Math.round(rc.right - bound.right)}px`);
      }
      // D31: primary action labels must be readable (no ellipsis / cut-off text)
      for (const el of document.querySelectorAll('.stage-controls .cap-btn .cl, .home2-capture .hc-btn')) {
        if (el.offsetParent !== null && el.scrollWidth > el.clientWidth + 1) clipped.push(`label "${el.textContent.trim()}" truncated`);
      }
      return { pageOverflow: doc.scrollHeight > innerHeight + 1 || doc.scrollWidth > innerWidth + 1, scrollers, hidden, clipped: clipped.slice(0, 6) };
    }, [name === 'home' ? MUST_SEE.home : name === 'approvals' ? MUST_SEE.approvals : name === 'personas' ? MUST_SEE.personas : SESSION_MUST, frameSel]);
    await page.screenshot({ path: `${OUT}/fit_${tag}_${name}.png` });
    const ok = !r.pageOverflow && r.scrollers.length === 0 && r.hidden.length === 0 && r.clipped.length === 0;
    if (!ok) fails.push({ tag, name, ...r });
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${tag}/${name}${ok ? '' : ' ' + JSON.stringify(r)}`);
  };
  const run = async (tag, ctxOpts, query, frameSel) => {
    const ctx = await b.newContext({ ...ctxOpts, ...AUTH });
    const p = await ctx.newPage();
    for (const [name, path] of SCREENS) {
      const sep = path.includes('?') ? '&' : '?';
      await p.goto(`${BASE}${path}${query ? sep + query : ''}`);
      await p.waitForSelector(name === 'home' ? '.home2' : name === 'approvals' ? '.appr' : name === 'personas' ? '.pj-card' : name === 'journey' ? '.pj-bar' : '.sess', { timeout: 20000 });
      await p.waitForTimeout(900);
      await check(p, tag, name, frameSel);
    }
    await ctx.close();
  };
  const phone = { isMobile: true, hasTouch: true, deviceScaleFactor: 2.625 };
  await run('pixel_portrait', { viewport: { width: 412, height: 915 }, ...phone }, '');
  await run('pixel_landscape', { viewport: { width: 915, height: 412 }, ...phone }, '');
  await run('small_phone', { viewport: { width: 360, height: 740 }, ...phone }, '');
  await run('laptop_frame', { viewport: { width: 1440, height: 900 } }, 'view=mobile', '.device-screen, .framed');
  await b.close();
  console.log(JSON.stringify({ fit_failures: fails.length }));
  process.exit(fails.length ? 1 : 0);
})();
