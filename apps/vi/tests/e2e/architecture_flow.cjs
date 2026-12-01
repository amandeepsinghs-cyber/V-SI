// Vi · Architecture tab gate (I-53). Run against a server: VSI_BASE=http://127.0.0.1:8080 [VSI_BEARER=...] node architecture_flow.cjs
// Two architectures (I-54): Today · as built and Target · Vedanta production. Checks that the pictures match the code: every Gemini Live tool declared in app/v2/live.py (served by /api/architecture)
// appears in the Technical view and nothing else does; "Live today" never claims MCP / ADK / Agent Engine; planned boxes say "Next";
// both views fit 1440x900 and 1920x1080 with no sideways scroll.
const path = require('path');
const os = require('os');
const SHOTS = (process.env.VI_SHOTS || path.join(os.tmpdir(), 'vi_shots')) + '/';
require('fs').mkdirSync(SHOTS, { recursive: true });
let pw;
try { pw = require('playwright-core'); } catch { pw = require(path.join(__dirname, '../../../web/node_modules/playwright-core')); }
const { chromium } = pw;
const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
const fails = []; const ok = (n, c, i = '') => { console.log(c ? 'PASS' : 'FAIL', n, String(i).slice(0, 240)); if (!c) fails.push(n); };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  try {
    for (const [w, h] of [[1440, 900], [1920, 1080]]) {
      const ctx = await b.newContext({ viewport: { width: w, height: h }, ...AUTH }); const p = await ctx.newPage();
      const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
      const api = await (await ctx.request.get(BASE + '/api/architecture')).json();
      const codeTools = api.as_built.live_tools.map((t) => t.name).sort();
      await p.goto(BASE + '/');
      await p.locator('button:has-text("Mill & conveyor operator"):has-text("Worker")').first().click();
      await p.waitForSelector('text=Hi Ramesh', { timeout: 15000 });
      await p.locator('nav button:has-text("Architecture")').first().click();
      // ── 1 · Today · as built (default) ──
      await p.waitForSelector('.vi-arch-today .vi-arch-node', { timeout: 15000 });
      // the real diagrams (I-55): images load, numbered connectors == numbered flow, Live tools drawn on the diagram == live.py
      const svgT = await (await ctx.request.get(BASE + '/arch/today.svg')).text();
      const svgG = await (await ctx.request.get(BASE + '/arch/target.svg')).text();
      const nums = (svg) => new Set([...svg.matchAll(/data-num="(\d+)"/g)].map((m) => m[1])).size;
      await p.waitForFunction(() => { const i = document.querySelector('.vi-arch-today-diagram img'); return !!i && i.complete && i.naturalWidth > 1000; }, null, { timeout: 8000 }).catch(() => {});
      const imgOk = await p.evaluate(() => { const i = document.querySelector('.vi-arch-today-diagram img'); return !!i && i.complete && i.naturalWidth > 1000; });
      ok(`${w}x${h} today: architecture diagram shown`, imgOk);
      ok(`${w}x${h} today diagram: ${api.today_flow.length} numbered connectors == numbered flow`, nums(svgT) === api.today_flow.length, nums(svgT));
      ok(`${w}x${h} today diagram: every Live tool from live.py is on it`, codeTools.every((t) => svgT.includes(t)), codeTools.filter((t) => !svgT.includes(t)).join(','));
      ok(`${w}x${h} today diagram: nothing from the target drawn`, !/Model Armor|Agent Engine|MCP/.test(svgT));
      ok(`${w}x${h} target diagram: ${api.target_flow.length} numbered connectors, NEXT and LIVE TODAY boxes`, nums(svgG) === api.target_flow.length && /data-status="next"/.test(svgG) && /data-status="live"/.test(svgG), nums(svgG));
      const today = await p.evaluate(() => {
        const sc = document.querySelector('.vi-arch');
        return { layers: document.querySelectorAll('.vi-arch-today .vi-arch-layer').length, nodes: [...document.querySelectorAll('.vi-arch-today .vi-arch-node')].map((e) => ({ sim: e.getAttribute('data-sim'), t: e.innerText })),
          nodeTools: [...document.querySelectorAll('.vi-arch-node-tool')].map((e) => e.getAttribute('data-tool')).sort(), steps: document.querySelectorAll('.vi-arch-today-flow .vi-arch-step').length,
          tools: [...document.querySelectorAll('.vi-arch-tool')].map((e) => e.getAttribute('data-tool')).sort(), models: document.querySelectorAll('.vi-arch-model').length,
          routes: [...document.querySelectorAll('.vi-arch-route')].map((e) => e.innerText), hx: document.documentElement.scrollWidth > innerWidth + 1 || sc.scrollWidth > sc.clientWidth + 1 };
      });
      const nToday = api.today.reduce((n, l) => n + l.items.length, 0);
      ok(`${w}x${h} today: ${api.today.length} layers, ${nToday} nodes, flow of ${api.today_flow.length} steps`, today.layers === api.today.length && today.nodes.length === nToday && today.steps === api.today_flow.length, `${today.layers}/${today.nodes.length}/${today.steps}`);
      const overToday = today.nodes.filter((n) => /\bMCP\b|\bADK\b|Agent Engine|Model Armor/.test(n.t));
      ok(`${w}x${h} today: nothing from the target (MCP / ADK / Agent Engine / Model Armor) drawn as running`, overToday.length === 0, JSON.stringify(overToday.map((o) => o.t.split('\n')[0])));
      ok(`${w}x${h} today: stand-ins marked simulated`, today.nodes.filter((n) => /Stand-ins/.test(n.t)).every((n) => n.sim === '1' && /Simulated/.test(n.t)));
      ok(`${w}x${h} today: tools on the Live node == tools in live.py (${codeTools.length})`, JSON.stringify(today.nodeTools) === JSON.stringify(codeTools), JSON.stringify(today.nodeTools));
      ok(`${w}x${h} today technical: Live tools table == tools in live.py`, JSON.stringify(today.tools) === JSON.stringify(codeTools) && codeTools.includes('show_on_screen'), JSON.stringify(today.tools));
      ok(`${w}x${h} today technical: models and Vi routes listed`, today.models >= 4 && today.routes.some((r) => /\/api\/interact/.test(r)) && today.routes.some((r) => /\/api\/v2\/live\/ws/.test(r)), `${today.models} models, ${today.routes.length} routes`);
      ok(`${w}x${h} today: no sideways scroll`, !today.hx);
      await p.waitForTimeout(300); await p.screenshot({ path: SHOTS + `arch_today_${w}.png` });
      // ── 2 · Target · Vedanta production ──
      await p.click('.vi-arch-toggle[data-view="target"]');
      await p.waitForSelector('.vi-arch-target .vi-arch-item', { timeout: 5000 });
      await p.waitForFunction(() => { const i = document.querySelector('.vi-arch-target-diagram img'); return !!i && i.complete && i.naturalWidth > 1000; }, null, { timeout: 8000 }).catch(() => {});
      ok(`${w}x${h} target: architecture diagram shown`, await p.evaluate(() => { const i = document.querySelector('.vi-arch-target-diagram img'); return !!i && i.complete && i.naturalWidth > 1000; }));
      const tgt = await p.evaluate(() => {
        const items = [...document.querySelectorAll('.vi-arch-target .vi-arch-item')].map((e) => ({ s: e.getAttribute('data-status'), t: e.innerText }));
        const sc = document.querySelector('.vi-arch');
        return { items, layers: document.querySelectorAll('.vi-arch-target .vi-arch-layer').length, steps: document.querySelectorAll('.vi-arch-target-flow .vi-arch-step').length, hx: document.documentElement.scrollWidth > innerWidth + 1 || sc.scrollWidth > sc.clientWidth + 1 };
      });
      const live = tgt.items.filter((i) => i.s === 'live'); const next = tgt.items.filter((i) => i.s === 'next');
      const total = api.counts.live + api.counts.next + api.counts.simulated;
      ok(`${w}x${h} target: 5 layers, ${total} boxes, all with a status, flow shown`, tgt.layers === 5 && tgt.items.length === total && tgt.items.every((i) => ['live', 'next', 'simulated'].includes(i.s)) && tgt.steps === api.target_flow.length, `${tgt.layers}/${tgt.items.length}/${tgt.steps}`);
      ok(`${w}x${h} target: counts match the API`, live.length === api.counts.live && next.length === api.counts.next, `${live.length}/${next.length}`);
      const over = live.filter((i) => /\bMCP\b|\bADK\b|Agent Engine/.test(i.t));
      ok(`${w}x${h} target: no MCP / ADK / Agent Engine claimed as Live today`, over.length === 0, JSON.stringify(over.map((o) => o.t.split('\n')[0])));
      ok(`${w}x${h} target: every planned box is badged Next`, next.every((i) => /\bNext\b/.test(i.t)) && live.every((i) => /Live today/.test(i.t)));
      ok(`${w}x${h} target: no sideways scroll`, !tgt.hx);
      ok(`${w}x${h} bill of materials below`, await p.locator('.vi-bom').count() === 1);
      await p.waitForTimeout(300); await p.screenshot({ path: SHOTS + `arch_target_${w}.png` });
      ok(`${w}x${h} no page errors`, errs.length === 0, JSON.stringify(errs));
      await ctx.close();
    }
  } catch (e) { console.log('CRASH', String(e).slice(0, 300)); fails.push('crash'); }
  await b.close();
  console.log('RESULT', fails.length ? fails : 'ALL PASS');
})();
