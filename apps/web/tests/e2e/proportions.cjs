// Proportion check: Pixel portrait/landscape + laptop phone frame at two window sizes.
const { chromium } = require('playwright-core');
const OUT = process.argv[2];
const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const res = [];
  const pixel = { isMobile: true, hasTouch: true, deviceScaleFactor: 2.625, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' };
  for (const [name, vp, extra] of [['pixel_portrait', { width: 412, height: 915 }, pixel], ['pixel_landscape', { width: 915, height: 412 }, pixel],
    ['laptop_1440', { width: 1440, height: 900 }, {}], ['laptop_1280x720', { width: 1280, height: 720 }, {}]]) {
    const ctx = await b.newContext({ viewport: vp, ...extra, ...(process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {}) });
    const p = await ctx.newPage();
    const url = name.startsWith('laptop') ? `${BASE}/?view=mobile&demo=D2` : `${BASE}/?demo=D2`;
    await p.goto(url);
    await p.waitForSelector('.v2.m', { timeout: 15000 });
    // one-screen mobile layout (D25) uses a sample dropdown; desktop uses chips
    if (await p.$('.m-sample-select')) await p.selectOption('.m-sample-select', { index: 1 });
    else await p.click('.samples .chip');
    await p.waitForTimeout(800);
    const m = await p.evaluate(() => {
      const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; };
      return { screen: r('.device-screen') || { w: innerWidth, h: innerHeight }, stage: r('.stage-frame'), tabs: r('.v2-tabs'), bar: r('.sess-bar'), toggle: !!document.querySelector('.toggle2') };
    });
    m.screenRatio = +(m.screen.h / m.screen.w).toFixed(3);
    m.stageRatio = m.stage ? +(m.stage.w / m.stage.h).toFixed(3) : null;
    res.push({ name, ...m });
    await p.screenshot({ path: `${OUT}/prop_${name}_session.png` });
    await p.click('.v2-tabs button:has-text("Home")');
    await p.waitForTimeout(300);
    await p.screenshot({ path: `${OUT}/prop_${name}_home.png` });
    await ctx.close();
  }
  console.log(JSON.stringify(res, null, 1));
  await b.close();
})();
