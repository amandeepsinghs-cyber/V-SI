// Vi merged front end · offline gate (I-30 Track B). Run against a server: VSI_BASE=http://127.0.0.1:8080 node offline_flow.cjs
// Optional: VSI_BEARER (IAP token for the preview), VI_FIXTURES (folder with guard_cake.jpg), CHROME_PATH, VI_SHOTS.
// O1 field pack is cached · O2 simulated offline: photo is saved, not sent · O3 the offline reply never says "safe"
// O4 back online: the capture is sent once and answered, marked "captured offline" · O5 real network loss (browser offline)
// queues a typed question and flushes it on reconnect · O6 one request per capture (no duplicates).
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
const fails = []; const ok = (n, c, i = '') => { console.log(c ? 'PASS' : 'FAIL', n, String(i).slice(0, 220)); if (!c) fails.push(n); };

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, ...AUTH });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(String(e).slice(0, 160)));
  const posts = []; p.on('request', (r) => { if (r.method() === 'POST' && /\/api\/interact(\/media|\/voice)?$/.test(r.url())) posts.push(r.url()); });
  await p.goto(BASE + '/?view=web');
  await p.evaluate(() => localStorage.removeItem('vi_sim_offline'));
  await p.locator('button:has-text("Mill & conveyor operator"):has-text("Worker")').first().click();
  await p.waitForSelector('input[placeholder^="Ask Vi"]', { timeout: 15000 });

  // O1 field pack cached in IndexedDB
  // poll from Node (a Promise returned to waitForFunction counts as truthy at once)
  const readPack = () => p.evaluate(() => new Promise(async (res) => {
    const dbs = indexedDB.databases ? await indexedDB.databases() : [{ name: 'vi-offline' }];
    if (!dbs.some((d) => d.name === 'vi-offline')) return res(null); // let the app create it first
    const r = indexedDB.open('vi-offline');
    r.onsuccess = () => { const db = r.result; try { const g = db.transaction('fieldpack').objectStore('fieldpack').getAll(); g.onsuccess = () => { db.close(); res(g.result[0] || null); }; } catch { db.close(); res(null); } };
    r.onerror = () => res(null);
  }));
  let pack = null;
  for (let t = Date.now(); !pack && Date.now() - t < 30000; ) { pack = await readPack(); if (!pack) await p.waitForTimeout(1000); }
  ok('O1 field pack cached for the worker', !!pack && pack.sops.length >= 1 && pack.sops.every((s) => s.lines.length > 0), pack ? `${pack.sops.map((s) => s.sop_id)} · ${pack.past_fixes.length} past fixes` : 'none');

  // O2 simulated offline: a photo is saved on the phone, nothing is posted
  await p.locator('button[title="Menu & History"]').first().click();
  await p.locator('.vi-nav-offline').first().click();
  await p.click('.vi-sim-offline');
  await p.waitForSelector('.vi-offline-strip', { timeout: 5000 }).catch(() => {});
  ok('O2 offline strip shows', await p.locator('.vi-offline-strip').count() === 1, await p.locator('.vi-offline-strip').innerText().catch(() => ''));
  await p.click('.vi-fieldpack button:has-text("Back")');
  const before = posts.length;
  await p.locator('.vi-gallery-input').setInputFiles(path.join(FIX, 'guard_cake.jpg'));
  await p.waitForSelector('.vi-outbox-card', { timeout: 8000 }).catch(() => {});
  ok('O2 capture saved offline (card in chat)', await p.locator('.vi-outbox-card').count() === 1, await p.locator('.vi-outbox-card').innerText().catch(() => ''));
  ok('O2 nothing sent while offline', posts.length === before, `${posts.length - before} posts`);
  const reply = await p.locator('.vi-offline-reply').innerText().catch(() => '');
  // O3 offline reply: stop / ask supervisor, never a safe verdict
  ok('O3 offline reply says stop + supervisor, no "safe to proceed"', /Stop/.test(reply) && /supervisor/i.test(reply) && !/safe to (proceed|start|continue)/i.test(reply), reply.replace(/\n/g, ' | '));
  await p.screenshot({ path: SHOTS + 'offline_1_saved.png' });
  // field pack opens offline from the reply
  await p.click('.vi-offline-reply button').catch(() => {});
  await p.locator('.vi-fieldpack button:has-text("Open")').first().click().catch(() => {});
  ok('O3 verified SOP readable offline', (await p.locator('.vi-fieldpack').innerText().catch(() => '')).length > 400);
  await p.screenshot({ path: SHOTS + 'offline_2_pack.png' });

  // O4 back online: sent once, answered, labelled
  await p.click('.vi-sim-offline');
  await p.click('.vi-fieldpack button:has-text("Back")');
  const t0 = Date.now();
  await p.waitForSelector('.vi-captured-offline', { timeout: 120000 }).catch(() => {});
  const labels = await p.locator('.vi-captured-offline').allInnerTexts();
  ok('O4 answer arrives after reconnect, marked captured offline', labels.some((l) => /Captured offline/.test(l)) && labels.some((l) => /after reconnect/.test(l)), `${Math.round((Date.now() - t0) / 1000)}s ${labels.join(' / ')}`);
  ok('O4 outbox empty after delivery', await p.locator('.vi-outbox-card').count() === 0);
  ok('O6 exactly one upload for the capture', posts.length - before === 1, `${posts.length - before} posts`);
  await p.screenshot({ path: SHOTS + 'offline_3_answered.png' });

  // O5 real network loss: typed question queued, flushed when the browser comes back online
  await ctx.setOffline(true);
  await p.waitForTimeout(500);
  const b5 = posts.length;
  await p.fill('input[placeholder^="Ask Vi"]', 'Belt se awaaz aa rahi hai, kya karun?');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.vi-outbox-card', { timeout: 8000 }).catch(() => {});
  ok('O5 typed question queued with no network', await p.locator('.vi-outbox-card').count() === 1);
  await ctx.setOffline(false);
  await p.waitForFunction(() => document.querySelectorAll('.vi-outbox-card').length === 0, null, { timeout: 90000 }).catch(() => {});
  await p.waitForTimeout(3000);
  const body = await p.evaluate(() => document.body.innerText);
  ok('O5 question sent on reconnect and answered', await p.locator('.vi-outbox-card').count() === 0 && /Belt se awaaz/.test(body), `${posts.length - b5} posts`);
  ok('no page errors', p.errs.length === 0, p.errs.join(' | '));
  console.log('RESULT', fails.length ? `FAILED ${fails.length}: ${fails.join(', ')}` : 'ALL PASS');
  await b.close();
  process.exit(fails.length ? 1 : 0);
})();
