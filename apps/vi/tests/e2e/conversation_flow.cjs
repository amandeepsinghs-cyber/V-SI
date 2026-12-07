// I-77 gate: one continuous conversation across typing and voice.
// Type a question → answer → tap the mic: the chat stays on screen (Live runs as a bar), Live gets the conversation so far and does
// not greet again, the voice exchange is added to the same chat, and "New conversation" starts a fresh one while the old one is kept.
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
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${FIX}/fake_mic_pa.wav`, '--autoplay-policy=no-user-gesture-required'] });
  try {
    const ctx = await b.newContext({ viewport: { width: 412, height: 915 }, permissions: ['microphone', 'camera'], ...AUTH });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
    const sent = []; let wsUrl = '';
    p.on('websocket', (ws) => { if (/\/api\/v2\/live\/ws/.test(ws.url())) { wsUrl = ws.url(); ws.on('framesent', (f) => { if (typeof f.payload === 'string') sent.push(f.payload.slice(0, 300)); }); } });
    await p.goto(BASE + '/?persona=P07'); await p.waitForSelector('input[placeholder^="Ask Vi"]', { timeout: 20000 });
    await p.locator('input[placeholder^="Ask Vi"]').first().fill('Conveyor ke paas kaunsa PPE pehnu?'); await p.keyboard.press('Enter');
    await p.waitForFunction(() => /VSI-[A-Z]+-SOP-\d+/.test(document.body.innerText), null, { timeout: 90000 }).catch(() => {});
    ok('typed question answered', await p.evaluate(() => /VSI-[A-Z]+-SOP-\d+/.test(document.body.innerText)));
    await p.locator('button[title="Tap to speak"]').last().click();
    await p.waitForSelector('.vi-live-pill', { timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(3000);
    const state = await p.evaluate(() => ({ fullScreen: !!document.querySelector('.vi-live-mode'), pill: !!document.querySelector('.vi-live-pill'), question: /kaunsa PPE/.test(document.body.innerText), sop: /VSI-[A-Z]+-SOP-\d+/.test(document.body.innerText) }));
    ok('mic keeps the conversation on screen (no full-screen takeover)', !state.fullScreen && state.pill && state.question && state.sop, JSON.stringify(state));
    ok('Live does not greet again in a running conversation', /greet=0/.test(wsUrl), wsUrl.replace(/.*\?/, ''));
    ok('Live gets the conversation so far', sent.some((s) => s.startsWith('{"type":"context"') && /PPE/.test(s)), sent.find((s) => s.includes('context')) || 'none');
    await p.screenshot({ path: SHOTS + 'conversation_1_live_bar.png' });
    // the voice exchange (fake mic: a spoken question) is added to the same chat
    const n0 = await p.evaluate(() => document.body.innerText.length);
    await p.waitForFunction((n) => document.body.innerText.length > n + 40, n0, { timeout: 120000 }).catch(() => {});
    ok('the voice exchange is added to the same chat', await p.evaluate((n) => document.body.innerText.length > n + 40, n0) && await p.evaluate(() => /kaunsa PPE/.test(document.body.innerText)));
    // the pill opens Live mode on demand; ending Live leaves the chat as it was
    await p.click('.vi-live-pill'); await p.waitForTimeout(500);
    ok('the Live bar opens Live mode on demand', (await p.locator('.vi-live-mode').count()) === 1);
    await p.click('.vi-live-end'); await p.waitForTimeout(1500);
    ok('ending Live keeps the conversation', await p.evaluate(() => /kaunsa PPE/.test(document.body.innerText) && /VSI-[A-Z]+-SOP-\d+/.test(document.body.innerText)));
    // New conversation: fresh screen; the old one is kept in All Conversations
    await p.locator('button[title^="New conversation"]').first().click(); await p.waitForTimeout(1200);
    ok('New conversation starts a fresh chat', await p.evaluate(() => !/kaunsa PPE/.test(document.body.innerText)));
    await p.locator('button:has(svg.lucide-menu), button[aria-label*="menu" i]').first().click().catch(() => {});
    await p.locator('button:has-text("All Conversations")').first().click({ timeout: 5000 }).catch(() => {});
    await p.waitForTimeout(800);
    ok('the earlier conversation is kept in All Conversations', await p.evaluate(() => /PPE/i.test(document.body.innerText)));
    await p.screenshot({ path: SHOTS + 'conversation_2_history.png' });
    ok('no page errors', errs.length === 0, errs.join(' | '));
  } catch (e) { console.log('CRASH', String(e).slice(0, 300)); fails.push('crash'); }
  await b.close();
  console.log('RESULT', fails.length ? fails : 'ALL PASS');
})();
