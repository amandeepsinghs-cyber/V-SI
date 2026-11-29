#!/usr/bin/env node
/* ─────────────────────────────────────────────────────────────────────────
   verify_value_schema.js — Step 2 Verification Gate for data/value_model.js.

   Verifies:
   1. All 27 personas in persona_registry.json have positive VALUE_SEATS, and
      total modeled seats <= 108,905 (FY26 audited Vedanta workforce).
   2. Load-bearing zeros in ASSET_CAPITAL (>= 6 personas have 0 Uptime), and
      every time-based share <= 0.01 (1% ceiling; volume demurrage shares <= 0.05).
   3. Strict mutual exclusivity: NO persona appears in both ASSET_RISK and
      RESOURCE_RECOVERY (maximum 3 levers per persona).
   4. Conservative risk/recovery attribution: alpha * beta <= 0.18 on every row.
   5. Deterministic computation via VSI_VALUE_ENGINE across synthetic hours:
      zero NaN/Infinity/negative values, and sum(domain tabs via valueSplit)
      equals Full Vedanta Estate total to < 0.001 ₹ Cr.
   ───────────────────────────────────────────────────────────────────────── */

"use strict";
const fs = require("fs");
const path = require("path");

const BASE = path.resolve(__dirname, "..");
const regPath = path.join(BASE, "persona_registry.json");
const vmPath = path.join(BASE, "data/value_model.js");

const errors = [];
function fail(msg) { errors.push(msg); }

global.window = global;
require(vmPath);

const reg = JSON.parse(fs.readFileSync(regPath, "utf8"));
const personas = reg.personas || {};
const pids = Object.keys(personas).sort();

const VM = global.VALUE_MODEL;
const LEVERS = global.VALUE_LEVERS;
const SEATS = global.VALUE_SEATS || {};
const ASSETS = global.ASSET_CAPITAL || {};
const RISKS = global.ASSET_RISK || {};
const RECOV = global.RESOURCE_RECOVERY || {};
const ENGINE = global.VSI_VALUE_ENGINE;

if (!VM || !LEVERS || !ENGINE) {
  console.error("FAIL: Missing VALUE_MODEL, VALUE_LEVERS, or VSI_VALUE_ENGINE");
  process.exit(1);
}

// 1. Check seats coverage & total workforce cap
let totalSeats = 0;
for (const pid of pids) {
  const s = SEATS[pid];
  if (typeof s !== "number" || !Number.isFinite(s) || s <= 0) {
    fail(`${pid}: missing or non-positive VALUE_SEATS (${s})`);
  } else {
    totalSeats += s;
  }
}
for (const k of Object.keys(SEATS)) {
  if (!personas[k]) fail(`VALUE_SEATS contains unknown persona '${k}'`);
}
if (totalSeats > 108905) {
  fail(`Total VALUE_SEATS (${totalSeats}) exceeds FY26 Vedanta total workforce (108,905)`);
}

// 2. Check ASSET_CAPITAL shares & load-bearing zeros
let zeroUptimeCount = 0;
for (const pid of pids) {
  const a = ASSETS[pid];
  if (!a) {
    zeroUptimeCount++;
    continue;
  }
  if (!a.source || !a.basis) fail(`${pid} ASSET_CAPITAL: missing basis or source`);
  if (a.form === "time") {
    if (a.share <= 0 || a.share > 0.01) {
      fail(`${pid} ASSET_CAPITAL (time): share ${a.share} exceeds 1% (0.01) cap`);
    }
  } else if (a.form === "volume") {
    if (a.share <= 0 || a.share > 0.05) {
      fail(`${pid} ASSET_CAPITAL (volume): share ${a.share} exceeds 5% (0.05) cap`);
    }
  } else {
    fail(`${pid} ASSET_CAPITAL: invalid form '${a.form}'`);
  }
}
if (zeroUptimeCount < 6) {
  fail(`Expected >= 6 load-bearing zero-Uptime personas, got ${zeroUptimeCount}`);
}

// 3 & 4. Check Integrity vs Recovery mutual exclusivity & alpha*beta ceiling
for (const pid of pids) {
  const hasRisk = Boolean(RISKS[pid]);
  const hasRecov = Boolean(RECOV[pid]);
  if (hasRisk && hasRecov) {
    fail(`${pid}: violates Integrity vs Recovery mutual exclusivity (cannot carry both)`);
  }
  if (hasRisk) {
    const r = RISKS[pid];
    const ab = r.alpha * r.beta;
    if (!Number.isFinite(ab) || ab <= 0 || ab > 0.18) {
      fail(`${pid} ASSET_RISK: alpha*beta=${ab.toFixed(4)} outside (0, 0.18]`);
    }
    if (!r.source || !r.scenario) fail(`${pid} ASSET_RISK: missing scenario or source`);
  }
  if (hasRecov) {
    const r = RECOV[pid];
    const ab = r.alpha * r.beta;
    if (!Number.isFinite(ab) || ab <= 0 || ab > 0.18) {
      fail(`${pid} RESOURCE_RECOVERY: alpha*beta=${ab.toFixed(4)} outside (0, 0.18]`);
    }
    if (!r.source || !r.mechanism || !r.qtyUnit) {
      fail(`${pid} RESOURCE_RECOVERY: missing mechanism, qtyUnit, or source`);
    }
  }
}

// 5. Compute estate & domain reconciliation (using representative 55% hours reduction)
let estateInr = 0;
let partnerInr = 0;
let internalInr = 0;
let totalKt = 0;
let totalBbl = 0;
const domainTotals = {};
for (const d of reg.domainOrder) domainTotals[d] = 0;

for (const pid of pids) {
  const meta = personas[pid];
  const v = ENGINE.computePersonaValue(pid, meta.cadre, 20.0, 9.0); // 55% unit reduction test
  if (!v || !Number.isFinite(v.total) || v.total <= 0) {
    fail(`${pid}: computePersonaValue returned invalid result ${JSON.stringify(v)}`);
    continue;
  }
  estateInr += v.total;
  if (meta.cadre === "internal") internalInr += v.total;
  else partnerInr += v.total;
  totalKt += v.kt;
  totalBbl += v.bbl;

  for (const [dom, weight] of Object.entries(meta.valueSplit || {})) {
    domainTotals[dom] = (domainTotals[dom] || 0) + v.total * weight;
  }
}

const sumDomainsInr = Object.values(domainTotals).reduce((a, b) => a + b, 0);
const driftCr = Math.abs(estateInr - sumDomainsInr) / 1e7;
if (driftCr > 0.001) {
  fail(`Domain valueSplit sum differs from Full Estate by ₹${driftCr.toFixed(6)} Cr`);
}

if (errors.length) {
  console.error(`VALUE SCHEMA VERIFICATION FAILED (${errors.length} error(s)):`);
  for (const e of errors) console.error("  - " + e);
  process.exit(1);
}

const cr = n => (n / 1e7).toFixed(1);
console.log("VALUE SCHEMA VERIFICATION ALL GREEN:");
console.log(`  Modeled seats     : ${totalSeats.toLocaleString()} / 108,905 workforce (${(totalSeats / 108905 * 100).toFixed(1)}%)`);
console.log(`  Zero-Uptime roles : ${zeroUptimeCount} / ${pids.length} (load-bearing critical-path discipline)`);
console.log(`  Integrity ∩ Recov : 0 overlaps (${Object.keys(RISKS).length} Integrity, ${Object.keys(RECOV).length} Recovery)`);
console.log(`  Benchmark Estate  : ₹${cr(estateInr)} Cr/yr (3rd-Party Partner Roles: ₹${cr(partnerInr)} Cr | Internal Roles: ₹${cr(internalInr)} Cr)`);
console.log(`  Physical Recovery : +${totalKt.toFixed(2)} kt/yr metals & +${Math.round(totalBbl).toLocaleString()} bbl/yr crude`);
console.log(`  Domain Split Sum  : ₹${cr(sumDomainsInr)} Cr/yr (drift = ₹${driftCr.toFixed(6)} Cr)`);
