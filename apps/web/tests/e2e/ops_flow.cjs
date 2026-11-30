// §R browser gate: approver identity + MIS, close job → new past fix in the library, WCR report, diagram full screen,
// machine identity from a nameplate photo. Usage: VSI_BASE=... [VSI_BEARER=...] NAMEPLATE=<jpg> node tests/e2e/ops_flow.cjs <dir>
const { chromium } = require('playwright-core');
const fs = require('fs');

const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const OUT = process.argv[2] ?? 'e2e-ops';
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
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...AUTH });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  const shot = (n) => p.screenshot({ path: `${OUT}/${n}.png` });
  const tag = `OPS-${Date.now() % 100000}`;
  let rid = '';
  let approver = '';

  await step('setup: a worker request exists (D1, idler R3)', async () => {
    await p.goto(`${BASE}/?view=desktop&screen=approvals`);
    await p.waitForSelector('.appr', { timeout: 15000 });
    const r = await p.evaluate(async (t) => (await fetch('/api/v2/requests', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ demoId: 'D1', assetId: 'CV-12', componentId: 'CV12-RI-03', title: `${t} return idler R3 grinding`, finding: 'grinding knock, black dust', priority: 'P2', actionType: 'maintenance_request' }) })).json(), tag);
    rid = r.requestId;
    approver = r.approver;
    if (!rid) throw new Error('no request');
  });

  await step('approver identity: wrong role hides it, right role shows it → Approve', async () => {
    await p.reload();
    await p.waitForSelector('.appr-role', { timeout: 10000 });
    const opts = await p.$$eval('.appr-role option', (os) => os.map((o) => o.value).filter(Boolean));
    const other = opts.find((o) => o !== approver);
    if (other) {
      await p.selectOption('.appr-role', other);
      if (await p.$(`.appr-item:has-text("${rid}")`)) throw new Error('visible to the wrong approver role');
    }
    await p.selectOption('.appr-role', approver);
    await p.waitForSelector(`.appr-item:has-text("${rid}") .send-btn`, { timeout: 10000 });
    await p.click(`.appr-item:has-text("${rid}") .send-btn`);
    await p.waitForSelector(`.appr-item.muted:has-text("${rid}")`, { timeout: 10000 });
    await shot('o01_approved');
  });

  await step('close job with the fix → new past fix saved', async () => {
    await p.waitForSelector(`.appr-item.muted:has-text("${rid}") .close-job`, { timeout: 10000 });
    await p.click(`.appr-item.muted:has-text("${rid}") .close-job`);
    await p.fill(`.appr-item.muted:has-text("${rid}") .close-form .tb-input >> nth=0`, `${tag}: replaced R3 roller SAP-4012210, checked neighbours`);
    await p.fill(`.appr-item.muted:has-text("${rid}") .close-form .mins`, '25');
    await p.click(`.appr-item.muted:has-text("${rid}") .close-form .send-btn`);
    await p.waitForFunction(() => /Saved as past fix/.test(document.querySelector('.toast')?.textContent || ''), null, { timeout: 10000 });
  });

  await step('library: search finds the new card (verified by the approver)', async () => {
    await p.click('.top2-nav button:has-text("Past fixes")');
    await p.waitForSelector('.lib-card', { timeout: 10000 });
    await p.fill('.lib-search .tb-input', tag);
    await p.click('.lib-search .send-btn');
    await p.waitForSelector(`.lib-card.new:has-text("${tag}")`, { timeout: 15000 });
    await shot('o02_library');
  });

  await step('WCR report for the job (Work Completion Report)', async () => {
    await p.click('.top2-nav button:has-text("Approvals")');
    await p.waitForSelector(`.appr-item.muted:has-text("${rid}") button:has-text("WCR")`, { timeout: 10000 });
    await p.click(`.appr-item.muted:has-text("${rid}") button:has-text("WCR")`);
    await p.waitForSelector('.doc.report .a4', { timeout: 45000 });
    const t = await p.textContent('.doc.report .a4');
    if (!/Work Completion Report/.test(t) || !t.includes(rid)) throw new Error('not a WCR for the job');
    await shot('o03_wcr');
    await p.click('.doc.report .ghost-btn:has-text("Close")');
  });

  await step('MIS: per-vertical KPIs', async () => {
    await p.click('.appr-tools button:has-text("MIS")');
    await p.waitForSelector('.mis-t tbody tr', { timeout: 15000 });
    await shot('o04_mis');
    await p.click('.appr-tools button:has-text("Queue")');
  });

  await step('diagram opens full screen with components', async () => {
    await p.goto(`${BASE}/?view=desktop&demo=D1`);
    await p.waitForSelector('.diag-click', { timeout: 15000 });
    await p.click('.diag-click');
    await p.waitForSelector('.diag-modal .diag-comp', { timeout: 10000 });
    await shot('o05_diagram');
    await p.click('.diag-modal .ghost-btn:has-text("Close")');
  });

  if (process.env.NAMEPLATE) {
    await step('nameplate photo in the live check → machine identified as CV-12 (by nameplate)', async () => {
      await p.goto(`${BASE}/?view=desktop&demo=OPEN`);
      await p.waitForSelector('.sess-bar .tb-btn[aria-label="Attach"]', { timeout: 15000 });
      const [chooser] = await Promise.all([p.waitForEvent('filechooser'), p.click('.sess-bar .tb-btn[aria-label="Attach"]')]);
      await chooser.setFiles(process.env.NAMEPLATE);
      await p.waitForSelector('.draft-bar .send-btn', { timeout: 5000 });
      await p.fill('.sess-bar .tb-input', 'Which machine is this?');
      await p.click('.sess-bar .tb-send');
      await p.waitForSelector('.finding', { timeout: 90000 });
      await p.waitForFunction(() => /CV-12|Conveyor CV-12/.test(document.querySelector('.ctx-title')?.textContent || ''), null, { timeout: 15000 });
      await shot('o06_nameplate');
    });
  }

  await browser.close();
  const failed = results.filter((r) => !r.ok);
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.step}${r.ok ? ` (${r.s}s)` : `: ${r.error}`}`);
  if (errors.length) console.log('page errors:', errors);
  console.log(JSON.stringify({ pass: results.length - failed.length, total: results.length }));
  process.exit(failed.length || errors.length ? 1 : 0);
})();
