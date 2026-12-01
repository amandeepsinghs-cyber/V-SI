// merge.md P5 gate: urgent request alert for approvers (simulated phone notification), Acknowledge records "seen" only.
// Run: VSI_BASE=http://127.0.0.1:8080 node red_alert_flow.cjs   Optional: VSI_BEARER, CHROME_PATH, VI_SHOTS.
const path = require('path');
const os = require('os');
const SHOTS = (process.env.VI_SHOTS || path.join(os.tmpdir(), 'vi_shots')) + '/';
require('fs').mkdirSync(SHOTS, { recursive: true });
let pw;
try { pw = require('playwright-core'); } catch { pw = require(path.join(__dirname, '../../../web/node_modules/playwright-core')); }
const { chromium, request: pwRequest } = pw;
const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const BEARER = process.env.VSI_BEARER ? { Authorization: `Bearer ${process.env.VSI_BEARER}` } : {};
const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: BEARER } : {};
const fails = []; const ok = (n, c, i = '') => { console.log(c ? 'PASS' : 'FAIL', n, String(i).slice(0, 220)); if (!c) fails.push(n); };

(async () => {
  const api = await pwRequest.newContext({ baseURL: BASE, extraHTTPHeaders: BEARER });
  // a worker raises an urgent (HIGH → P1) request
  const title = `Oil on walkway near tail end ${Date.now() % 100000}`;
  const r = await api.post('/api/tickets/confirm', { headers: { 'X-Vi-Persona': 'P07', 'Content-Type': 'application/json' },
    data: { session_id: `SESS-P07-RA-${Date.now()}`, title, summary: 'Slippery oil patch on the walkway; area barricaded.', severity: 'HIGH', ticket_type: 'hazard_report' } });
  const tid = (await r.json()).ticket?.ticket_id;
  ok('worker raised a HIGH request', r.ok() && !!tid, tid);

  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, ...AUTH });
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
  await p.goto(BASE + '/?view=web&persona=APPROVER');
  const alert = p.locator('.vi-urgent-alert');
  let seen = false; let txt = '';
  for (let i = 0; i < 20 && !seen; i++) { await p.waitForTimeout(1000); if (await alert.count()) { txt = await alert.first().innerText(); seen = txt.includes(tid); } }
  ok('approver sees the urgent alert within 20 s', seen, txt.replace(/\n/g, ' | '));
  ok('alert is labelled as a simulated phone notification', /Simulated phone notification/i.test(txt));
  ok('alert claims nothing was dispatched / sent to SAP', !/dispatched(?! from)|\bSAP\b/i.test(txt.replace('nothing is dispatched from here', '')), txt);
  await p.screenshot({ path: SHOTS + 'red_alert_1.png' });

  // a worker cannot acknowledge
  const w = await api.post(`/api/tickets/${tid}/ack`, { headers: { 'X-Vi-Persona': 'P07' } });
  ok('worker cannot acknowledge (403)', w.status() === 403, String(w.status()));

  // the approver acknowledges → alert goes, timeline records it, status unchanged
  await alert.locator('.vi-urgent-ack').click();
  await p.waitForTimeout(2500);
  const still = (await alert.count()) ? await alert.first().innerText() : '';
  ok('alert clears after Acknowledge', !still.includes(tid), still);
  const list = await (await api.get('/api/tickets', { headers: { 'X-Vi-Persona': 'APPROVER' } })).json();
  const t = (list.tickets || []).find((x) => x.ticket_id === tid) || {};
  ok('timeline records "acknowledged" by the approver', !!t.acknowledged_by && (t.timeline || []).some((e) => e.status === 'acknowledged'), `${t.acknowledged_by} · ${(t.timeline || []).map((e) => e.status).join('>')}`);
  ok('status is still waiting for approval (acknowledge ≠ approve)', t.raw_status === 'pending_approval', t.raw_status);
  await p.screenshot({ path: SHOTS + 'red_alert_2_acked.png' });

  // tidy: reject the test request so it does not linger on approver screens
  await api.post(`/api/tickets/${tid}/decision`, { headers: { 'X-Vi-Persona': 'APPROVER', 'Content-Type': 'application/json' }, data: { decision: 'reject', note: 'e2e test request' } });
  ok('no page errors', errs.length === 0, errs.join(' | '));
  console.log('RESULT', fails.length ? `FAILED ${fails.length}: ${fails.join(', ')}` : 'ALL PASS');
  await b.close(); await api.dispose();
  process.exit(fails.length ? 1 : 0);
})();
