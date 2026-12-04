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
// Merged UI gate 2: photo on screen -> request -> boss approves live -> job done -> report; past fix; guardrail card; visuals; handover; greeting.
const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const KB = path.join(__dirname, '../../../../knowledge/v2/media/open_photos/');
const OUT = SHOTS;
const fails = [];
const ok = (n, c, i = '') => { console.log(c ? 'PASS' : 'FAIL', n, String(i).slice(0, 200)); if (!c) fails.push(n); };
const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
const open = async (b, persona, vp = { width: 1440, height: 900 }) => {
  const ctx = await b.newContext({ viewport: vp, permissions: ['microphone', 'camera'], ...AUTH });
  const p = await ctx.newPage();
  p.errs = []; p.on('pageerror', (e) => p.errs.push(String(e).slice(0, 160)));
  await p.goto(BASE + '/?view=web');
  await p.locator(`button:has-text("${persona}"):has-text("${persona.startsWith('Supervisor') ? 'Approver' : 'Worker'}")`).first().click();
  await p.waitForSelector('input[placeholder^="Ask Vi"]', { timeout: 15000 });
  return p;
};
const ask = async (p, text) => { const i = p.locator('input[placeholder^="Ask Vi"]').first(); await i.fill(text); await p.keyboard.press('Enter'); };
const tickets = async (p) => { await p.click('button[title="Menu & History"]'); await p.click('.vi-nav-tickets'); await p.waitForTimeout(600); };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const w = await open(b, 'Ramesh');
  // photo through the screen
  await w.locator('.vi-gallery-input').setInputFiles(KB + 'pipeline_leak_washdown.jpg');
  await w.waitForSelector('button:has-text("Send for approval")', { timeout: 90000 }).catch(() => {});
  let body = await w.evaluate(() => document.body.innerText);
  ok('photo on screen -> finding with verified SOP + request card', /VSI-[A-Z]+-SOP-\d+/.test(body) && /Send for approval/.test(body), body.slice(-200).replace(/\n/g, ' | '));
  await w.screenshot({ path: OUT + 'ops_1_finding.png' });
  await w.locator('button:has-text("Send for approval")').first().click();
  await w.waitForFunction(() => /REQ-[A-Z0-9]{6}/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {});
  body = await w.evaluate(() => document.body.innerText);
  const id = (body.match(/REQ-[A-Z0-9]{6}/) || [])[0];
  ok('request sent, no SAP or email claim', !!id && !/SAP|Emailed/i.test(body), id);
  await tickets(w);
  ok('worker sees it waiting for approval', await w.locator(`.vi-ticket[data-ticket="${id}"][data-status="pending_approval"]`).count() === 1);
  // boss approves live
  const a = await open(b, 'Supervisor on duty');
  await tickets(a);
  await a.waitForSelector(`.vi-ticket[data-ticket="${id}"] .vi-approve`, { timeout: 10000 });
  ok('approver sees KPIs', await a.locator('.vi-kpis').count() === 1);
  await a.screenshot({ path: OUT + 'ops_2_approver.png' });
  await a.locator(`.vi-ticket[data-ticket="${id}"] .vi-approve`).click();
  const t0 = Date.now();
  await w.waitForSelector(`.vi-ticket[data-ticket="${id}"]:is([data-status="approved"],[data-status="next_step"])`, { timeout: 15000 }).catch(() => {});
  ok('worker sees approval live', await w.locator(`.vi-ticket[data-ticket="${id}"]:is([data-status="approved"],[data-status="next_step"])`).count() === 1, `${Date.now() - t0} ms`);
  body = await w.evaluate(() => document.body.innerText);
  ok('worker gets an approval notice', /approved by Supervisor on duty/i.test(body), (body.match(/Request REQ[^\n]*/) || [''])[0]);
  // job done -> past fix saved -> completion report
  await w.locator(`.vi-ticket[data-ticket="${id}"] .vi-fix-input`).fill('Stopped the wash-down, barricaded the bund and cleaned the spill with absorbent pads');
  await w.locator(`.vi-ticket[data-ticket="${id}"] .vi-close`).click();
  await w.waitForSelector(`.vi-ticket[data-ticket="${id}"][data-status="closed"]`, { timeout: 15000 }).catch(() => {});
  ok('job closed with the fix', await w.locator(`.vi-ticket[data-ticket="${id}"][data-status="closed"]`).count() === 1);
  const [rep] = await Promise.all([w.context().waitForEvent('page', { timeout: 60000 }), w.locator(`.vi-ticket[data-ticket="${id}"] .vi-wcr`).click()]);
  await rep.waitForFunction(() => /(RPT|WCR|INC)-[A-Z0-9]{4,}/.test(document.body.innerText), null, { timeout: 60000 }).catch(() => {});
  const rtxt = await rep.evaluate(() => document.body.innerText);
  ok('completion report opens', /(RPT|WCR|INC)-[A-Z0-9]{4,}/.test(rtxt) && rtxt.includes(id) && /Vi does not send email/.test(rtxt), rtxt.slice(0, 120).replace(/\n/g, ' | '));
  await rep.screenshot({ path: OUT + 'ops_3_report.png' }); await rep.close();
  const [srep] = await Promise.all([a.context().waitForEvent('page', { timeout: 60000 }), a.locator('.vi-shift-report').click()]);
  await srep.waitForFunction(() => /(RPT|WCR|INC)-[A-Z0-9]{4,}/.test(document.body.innerText), null, { timeout: 60000 }).catch(() => {});
  ok('shift report opens for the approver', /Shift/i.test(await srep.evaluate(() => document.body.innerText))); await srep.close();
  // chat cards
  await w.click('button[title^="New conversation"]');
  await ask(w, 'Did this lagging wear on the tail pulley happen before? What fixed it last time?');
  await w.waitForSelector('.vi-past-fix', { timeout: 45000 }).catch(() => {});
  ok('past-fix card shown', await w.locator('.vi-past-fix').count() >= 1, (await w.locator('.vi-past-fix').first().innerText().catch(() => '')).replace(/\n/g, ' | '));
  await w.screenshot({ path: OUT + 'ops_4_pastfix.png' });
  await ask(w, 'Tell me a joke about cricket');
  await w.waitForSelector('.vi-capabilities', { timeout: 45000 }).catch(() => {});
  ok('guardrail card for an off-topic question', await w.locator('.vi-capabilities').count() >= 1);
  // visuals
  await ask(w, 'What must I check before I start the conveyor?');
  await w.waitForSelector('button:has-text("Illustration")', { timeout: 45000 }).catch(() => {});
  const bp = w.locator('button:has-text("Illustration")').last();
  if (await bp.count()) {
    await bp.click();
    await w.waitForSelector('img[alt*="illustration"]', { timeout: 60000 }).catch(() => {});
    ok('illustration generated and labelled AI-generated', await w.locator('img[alt*="illustration"]').count() >= 1);
    await w.waitForTimeout(1500); await w.screenshot({ path: OUT + 'ops_5_illustration.png' });
  } else ok('illustration button offered', false);
  // handover
  await w.click('button[title="Menu & History"]'); await w.locator('button:has-text("Handover")').first().click().catch(() => {});
  const ta = w.locator('textarea').first();
  if (await ta.count()) { await ta.fill('CV-12 area: spill cleaned, bund barricaded.'); await w.locator('button:has-text("Save")').first().click(); await w.waitForTimeout(1500); }
  ok('shift handover saved', (await w.evaluate(() => document.body.innerText)).includes('spill cleaned, bund barricaded'));
  ok('no page errors', w.errs.length + a.errs.length === 0, JSON.stringify([...w.errs, ...a.errs]));
  // greeting with a quiet mic
  const g = await open(b, 'Kishan');
  await g.locator('button[title="Tap to speak"]').last().click();
  let live = '';
  for (let i = 0; i < 25; i++) { await g.waitForTimeout(1000); live = await g.evaluate(() => document.body.innerText); if (/I am Vi/.test(live)) break; }
  ok('Live greeting appears on screen', /I am Vi/.test(live), (live.match(/[^\n]*I am Vi[^\n]*/) || [live.slice(-160)])[0]);
  await b.close();
  console.log('RESULT', fails.length ? fails : 'ALL PASS');
})().catch((e) => { console.log('CRASH', String(e).slice(0, 400)); process.exit(1); });
