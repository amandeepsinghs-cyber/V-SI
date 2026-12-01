// Vi merged front end · typing gate for Indian scripts (deferred.md F22, I-40). Run against a server:
//   VSI_BASE=http://127.0.0.1:8080 node typing_flow.cjs     Optional: VSI_BEARER, CHROME_PATH.
// Types Hindi (Devanagari), Punjabi (Gurmukhi), Odia and Hinglish text character by character, the way an on-screen
// keyboard does, into the main "Ask Vi" box (phone and web view) and checks that nothing is reordered, dropped or
// duplicated, including after a pause and a caret move. No model call is made (nothing is sent).
const path = require('path');
let pw;
try { pw = require('playwright-core'); } catch { pw = require(path.join(__dirname, '../../../web/node_modules/playwright-core')); }
const { chromium } = pw;
const BASE = process.env.VSI_BASE ?? 'http://127.0.0.1:8080';
const AUTH = process.env.VSI_BEARER ? { extraHTTPHeaders: { Authorization: `Bearer ${process.env.VSI_BEARER}` } } : {};
const fails = []; const ok = (n, c, i = '') => { console.log(c ? 'PASS' : 'FAIL', n, String(i).slice(0, 200)); if (!c) fails.push(n); };
const SAMPLES = [
  ['Hindi', 'इस मशीन से अजीब आवाज़ आ रही है, क्या करूँ?'],
  ['Punjabi', 'ਪਹਿਲਾਂ ਇਹ ਖ਼ਰਾਬੀ ਆਈ ਸੀ ਤਾਂ ਕਿਵੇਂ ਠੀਕ ਕੀਤੀ ਸੀ?'],
  ['Odia', 'ଏହି ରେକ୍ ଛାଡିବା ପୂର୍ବରୁ ସବୁ ଠିକ୍ ଅଛି କି?'],
  ['Hinglish', 'Belt se awaaz aa rahi hai, kya karun?'],
];

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  for (const view of ['web', 'mobile']) {
    const ctx = await b.newContext({ viewport: view === 'web' ? { width: 1440, height: 900 } : { width: 412, height: 915 }, ...AUTH });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 160)));
    await p.goto(BASE + (view === 'web' ? '/?view=web' : '/?persona=P07'));
    if (view === 'web') await p.locator('button:has-text("Mill & conveyor operator"):has-text("Worker")').first().click();
    const box = p.locator('input[placeholder^="Ask Vi"]').first();
    await box.waitFor({ timeout: 20000 });
    for (const [lang, text] of SAMPLES) {
      await box.fill('');
      await box.click();
      for (const ch of Array.from(text)) await p.keyboard.insertText(ch); // grapheme pieces arrive one by one, like an IME
      await p.waitForTimeout(400); // a pause (React re-render) must not reorder anything
      const v1 = await box.inputValue();
      ok(`${view} ${lang}: typed text kept in order`, v1 === text, v1);
      // caret move + insert in the middle (common correction on a phone keyboard)
      await p.keyboard.press('Home');
      await p.keyboard.insertText('» ');
      await p.waitForTimeout(200);
      const v2 = await box.inputValue();
      ok(`${view} ${lang}: insert at start keeps the rest`, v2 === '» ' + text, v2);
    }
    await box.fill('');
    ok(`${view}: no page errors`, errs.length === 0, errs.join(' | '));
    await ctx.close();
  }
  console.log('RESULT', fails.length ? `FAILED ${fails.length}: ${fails.join(', ')}` : 'ALL PASS');
  await b.close();
  process.exit(fails.length ? 1 : 0);
})();
