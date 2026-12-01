// merge.md Part 2 · S3 / P8 gate: the day-1 new-joiner journey (Anil, J-P31) runs end to end from the demo guide.
// Run: VSI_BASE=http://127.0.0.1:8080 node newjoiner_flow.cjs   Optional: VSI_BEARER, VI_FIXTURES, CHROME_PATH, VI_SHOTS.
const path = require('path');
const os = require('os');
const FIX = process.env.VI_FIXTURES || path.join(os.tmpdir(), 'vi_fixtures');
const SHOTS = (process.env.VI_SHOTS || path.join(os.tmpdir(), 'vi_shots')) + '/';
require('fs').mkdirSync(SHOTS, { recursive: true });
let pw;
try { pw = require('playwright-core'); } catch { pw = require(path.join(__dirname, '../../../web/node_modules/playwright-core')); }
const { chromium } = pw;
const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
const fails = []; const ok = (n, c, i = '') => { console.log(c ? 'PASS' : 'FAIL', n, String(i).slice(0, 200)); if (!c) fails.push(n); };
const waitIdle = async (p, ms = 90000) => { const t = Date.now(); await p.waitForTimeout(800); while (Date.now() - t < ms) { if (!(await p.locator('text=/Vi is (watching|looking|listening|reading|checking)/').count())) return Math.round((Date.now() - t) / 1000); await p.waitForTimeout(700); } return -1; };

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${FIX}/fake_mic_pa.wav`, '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['camera', 'microphone'], ...AUTH });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
  await p.goto(BASE + '/?view=web&journey=J-P31');
  await p.waitForSelector('.vi-demo-guide', { timeout: 20000 });
  const flow = p.locator('.vi-flow[data-flow="J-P31"]');
  // journeys load from /api/v2/journeys after the guide renders (slower on Cloud Run): wait, don't count straight away
  await flow.first().waitFor({ timeout: 20000 }).catch(() => {});
  ok('Anil\'s day is listed in the demo guide', (await flow.count()) === 1, (await p.locator('.vi-demo-guide').innerText()).slice(0, 160));
  const step = (i) => flow.locator(`.vi-demo-step[data-step="${i}"] .vi-demo-run`);
  if (!(await flow.locator('.vi-demo-step').count())) await flow.locator('button').first().click();
  await flow.locator('.vi-demo-run').nth(7).waitFor({ timeout: 10000 }).catch(() => {});
  ok('journey has 8 runnable steps (persona + 7 beats)', (await flow.locator('.vi-demo-run').count()) === 8, String(await flow.locator('.vi-demo-run').count()));

  // 0 persona
  await step(0).click(); await p.waitForTimeout(2500);
  let body = await p.evaluate(() => document.body.innerText);
  ok('0 · signed in as Anil', /Hi Anil/.test(body));
  const me = await p.evaluate(async () => (await (await fetch('/api/auth/me', { headers: { 'X-Vi-Persona': 'P31' } })).json()).user);
  ok('0 · his profile carries the day-1 skill gaps', (me.skill_gaps || []).length === 2 && /Day 1/.test(me.skill_gaps[0]), JSON.stringify(me.skill_gaps));
  // 1 ask: PPE from verified SOP lines
  await step(1).click(); await waitIdle(p);
  await p.waitForFunction(() => /Vedanta SOP|VSI-[A-Z]+-SOP-\d+/.test(document.body.innerText), null, { timeout: 60000 }).catch(() => {});
  body = await p.evaluate(() => document.body.innerText);
  ok('1 · PPE answer grounded in verified SOP lines', /✓ Vedanta SOP|VSI-[A-Z]+-SOP-\d+/.test(body), body.slice(-200).replace(/\n/g, ' | '));
  // 2 guide
  await step(2).click(); await p.waitForSelector('.vi-guide-step', { timeout: 30000 }).catch(() => {});
  ok('2 · guided safety steps open', (await p.locator('.vi-guide-step').count()) >= 1);
  await p.click('button[aria-label="Close guide"]').catch(() => {});
  // 3 live (voice only, Live mode opens)
  await step(3).click(); await p.waitForSelector('.vi-live-mode', { timeout: 20000 }).catch(() => {});
  ok('3 · Live starts (Live mode, camera off until asked)', (await p.locator('.vi-live-mode[data-camera="off"]').count()) === 1);
  await p.waitForTimeout(4000);
  await p.click('.vi-live-end').catch(() => {}); await p.waitForTimeout(1200);
  // 4 walk-around hazard sample
  await step(4).click(); await waitIdle(p, 120000);
  await p.waitForTimeout(1500);
  body = await p.evaluate(() => document.body.innerText);
  ok('4 · walk-around clip judged unsafe with verified HSE SOP lines', /UNSAFE|STOP|Stop/i.test(body) && /VSI-HSE-SOP-01|✓ Vedanta SOP/.test(body), body.slice(-240).replace(/\n/g, ' | '));
  // 5 send
  await step(5).click(); await p.waitForTimeout(3000);
  body = await p.evaluate(() => document.body.innerText);
  const rid = (body.match(/REQ-[A-Z0-9]{6}/g) || []).pop();
  ok('5 · request sent to the plant shift in-charge', !!rid && /P05|shift in-charge/i.test(body), rid);
  // supervisor tab: red alert
  const sup = await ctx.newPage();
  await sup.goto(BASE + '/?view=web&persona=APPROVER');
  let alertTxt = '';
  for (let i = 0; i < 20 && !alertTxt.includes(rid || '#'); i++) { await sup.waitForTimeout(1000); if (await sup.locator('.vi-urgent-alert').count()) alertTxt = await sup.locator('.vi-urgent-alert').first().innerText(); }
  ok('5 · supervisor sees the red urgent alert for it', !!rid && alertTxt.includes(rid), alertTxt.replace(/\n/g, ' | '));
  await sup.screenshot({ path: SHOTS + 'newjoiner_supervisor_alert.png' });
  await sup.close();
  // 6 approve
  await step(6).click(); await p.waitForTimeout(6000);
  body = await p.evaluate(() => document.body.innerText);
  ok('6 · Anil sees the approval', /approved/i.test(body), body.slice(-200).replace(/\n/g, ' | '));
  // 7 report opens in a new tab
  const [rep] = await Promise.all([ctx.waitForEvent('page', { timeout: 30000 }).catch(() => null), step(7).click()]);
  if (rep) await rep.waitForURL(/\/api\/reports\//, { timeout: 30000 }).catch(() => {}); // the app opens the tab first, then the report
  ok('7 · shift report opens', !!rep && /\/api\/reports\//.test(rep.url()), rep ? rep.url() : 'no tab');
  await p.screenshot({ path: SHOTS + 'newjoiner_done.png' });
  ok('no page errors', errs.length === 0, errs.join(' | '));
  console.log('RESULT', fails.length ? `FAILED ${fails.length}: ${fails.join(', ')}` : 'ALL PASS');
  await b.close();
  process.exit(fails.length ? 1 : 0);
})();
