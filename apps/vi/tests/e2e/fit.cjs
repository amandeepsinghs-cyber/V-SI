// Vi merged front end · e2e gate (build.md §W25). Run against a server: VSI_BASE=http://127.0.0.1:8080 node <file>
// Optional: VSI_BEARER (IAP token for the preview), VI_FIXTURES (folder with fake_cam_conveyor.y4m, fake_mic_pa.wav, guard_cake.jpg),
// CHROME_PATH (default /usr/bin/google-chrome). Screenshots go to $VI_SHOTS (default: OS temp folder).
const path = require('path');
const os = require('os');
const FIX = process.env.VI_FIXTURES || path.join(os.tmpdir(), 'vi_fixtures');
const SHOTS = (process.env.VI_SHOTS || path.join(os.tmpdir(), 'vi_shots')) + '/';
require('fs').mkdirSync(SHOTS, { recursive: true });
let pw;
try { pw = require('playwright-core'); } catch { pw = require(path.join(__dirname, '../../../web/node_modules/playwright-core')); }
const { chromium } = pw;
// Fit gate for the merged UI: phone sizes show the picker and home without clipping; desktop top bar does not wrap.
const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
const fails = []; const ok = (n, c, i = '') => { console.log(c ? 'PASS' : 'FAIL', n, String(i).slice(0, 200)); if (!c) fails.push(n); };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  for (const [w, h] of [[360, 640], [390, 844], [412, 915]]) {
    const ctx = await b.newContext({ viewport: { width: w, height: h }, ...AUTH }); const p = await ctx.newPage();
    await p.goto(BASE + '/'); await p.waitForSelector('button:has-text("Operations head")', { timeout: 15000 });
    const pick = await p.evaluate(() => {
      const bs = [...document.querySelectorAll('button')].filter((x) => /Worker|Approver|Head/.test(x.innerText));
      const last = bs[bs.length - 1].getBoundingClientRect(); const first = bs[0].getBoundingClientRect();
      const sc = document.scrollingElement; const hx = document.documentElement.scrollWidth > window.innerWidth + 1;
      const cut = bs.filter((x) => [...x.querySelectorAll('div,span')].some((e) => e.scrollWidth > e.clientWidth + 1)).length;
      return { n: bs.length, lastBottom: Math.round(last.bottom), firstTop: Math.round(first.top), hx, cut, vh: window.innerHeight };
    });
    // 8 personas since I-51 (Anil, day-1 new joiner); every one must fit with nothing cut
    ok(`${w}x${h} picker: 8 personas, none cut, no sideways scroll`, pick.n === 8 && pick.cut === 0 && !pick.hx && pick.lastBottom <= pick.vh, JSON.stringify(pick));
    ok(`${w}x${h} picker: all reachable (on screen or scrollable)`, pick.lastBottom <= pick.vh || await p.evaluate(() => { const c = document.querySelector('.overflow-y-auto'); return !!c && c.scrollHeight > c.clientHeight; }), pick.lastBottom);
    await p.locator('button:has-text("Mill & conveyor operator"):has-text("Worker")').first().click(); await p.waitForSelector('input[placeholder^="Ask Vi"]', { timeout: 15000 }); await p.waitForTimeout(800);
    const home = await p.evaluate(() => {
      const hx = document.documentElement.scrollWidth > window.innerWidth + 1;
      const vy = document.documentElement.scrollHeight > window.innerHeight + 1;
      const inp = document.querySelector('input[placeholder^="Ask Vi"]').getBoundingClientRect();
      const txt = document.body.innerText;
      return { hx, vy, inputBottom: Math.round(inp.bottom), vh: window.innerHeight, anyLang: /Speak in any Indian language/.test(txt), list: /हिंदी • ଓଡ଼ିଆ/.test(txt) };
    });
    ok(`${w}x${h} home: one screen, input visible, no page scroll`, !home.hx && !home.vy && home.inputBottom <= home.vh, JSON.stringify(home));
    ok(`${w}x${h} home: no fixed language list`, home.anyLang && !home.list);
    ok(`${w}x${h} phone: no Deck button on the worker screen (I-61)`, !(await p.locator('.vi-deck-link').isVisible().catch(() => false)));
    await ctx.close();
  }
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, ...AUTH }); const p = await ctx.newPage();
  await p.goto(BASE + '/'); await p.waitForSelector('nav'); await p.waitForTimeout(500);
  const nav = await p.evaluate(() => ({ h: Math.round(document.querySelector('header').getBoundingClientRect().height), hx: document.documentElement.scrollWidth > window.innerWidth + 1, navH: Math.round(document.querySelector('nav').getBoundingClientRect().height) }));
  ok('desktop top bar: one line, no sideways scroll', nav.navH <= 44 && !nav.hx, JSON.stringify(nav));
  await p.screenshot({ path: SHOTS + 'desktop_topbar.png' });
  // I-61: a visible way back to the deck from the app (new tab), at 1440 and 1280, without wrapping the top bar
  for (const [w, h] of [[1440, 900], [1280, 800]]) {
    await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(300);
    const d = await p.evaluate(() => { const a = document.querySelector('.vi-deck-link'); if (!a) return null; const r = a.getBoundingClientRect();
      return { href: a.getAttribute('href'), target: a.getAttribute('target'), vis: r.width > 0 && r.right <= innerWidth && r.top >= 0, navH: Math.round(document.querySelector('nav').getBoundingClientRect().height), hx: document.documentElement.scrollWidth > innerWidth + 1 }; });
    ok(`${w}x${h} top bar: "Deck ↗" visible, opens /deck/ in a new tab, bar still one line`, !!d && d.vis && d.href === '/deck/' && d.target === '_blank' && d.navH <= 44 && !d.hx, JSON.stringify(d));
  }
  const deckRes = await ctx.request.get(BASE + '/deck/');
  ok('deck link target loads', deckRes.status() === 200 && /Vedanta/.test(await deckRes.text()), deckRes.status());
  await b.close(); console.log('RESULT', fails.length ? fails : 'ALL PASS');
})().catch((e) => { console.log('CRASH', String(e).slice(0, 300)); process.exit(1); });
