// merge.md P3 gate: echo gate logic (pure, no browser). Run: node echo_gate_test.cjs
// Builds src/platform/echoGate.ts with the esbuild that ships with Vite, then checks the behaviour.
const path = require('path');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const root = path.join(__dirname, '../../');
const out = path.join(os.tmpdir(), 'vi_echo_gate_test.cjs');
execFileSync(path.join(root, 'node_modules/.bin/esbuild'), [path.join(root, 'src/platform/echoGate.ts'), '--bundle', '--platform=node', '--format=cjs', `--outfile=${out}`], { stdio: 'pipe' });
const { createEchoGate, rmsOf } = require(out);
const fails = []; const ok = (n, c, i = '') => { console.log(c ? 'PASS' : 'FAIL', n, i); if (!c) fails.push(n); };
const chunk = (amp) => { const a = new Int16Array(1600); for (let i = 0; i < a.length; i++) a[i] = Math.round(Math.sin(i / 8) * amp * 0x7fff); return a; };
const quiet = chunk(0.02), loud = chunk(0.3);
ok('rms of quiet echo is low', rmsOf(quiet) < 0.06, rmsOf(quiet).toFixed(3));
ok('rms of speech is high', rmsOf(loud) > 0.06, rmsOf(loud).toFixed(3));
let g = createEchoGate();
ok('Vi silent: quiet chunk passes', g(quiet, false) === true);
ok('Vi silent: loud chunk passes', g(loud, false) === true);
g = createEchoGate();
ok('Vi speaking: quiet echo dropped', g(quiet, true) === false && g(quiet, true) === false);
g = createEchoGate();
ok('Vi speaking: first loud chunk held (could be an echo spike)', g(loud, true) === false);
ok('Vi speaking: second loud chunk passes (worker interrupts)', g(loud, true) === true);
ok('Vi speaking: back to quiet → dropped again', g(quiet, true) === false);
g = createEchoGate();
ok('Vi speaking: a single spike between quiet chunks never passes', [quiet, loud, quiet, loud, quiet].map((c) => g(c, true)).every((x) => x === false));
fs.unlinkSync(out);
console.log('RESULT', fails.length ? `FAILED ${fails.length}: ${fails.join(', ')}` : 'ALL PASS');
process.exit(fails.length ? 1 : 0);
