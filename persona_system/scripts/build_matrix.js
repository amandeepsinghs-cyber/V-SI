#!/usr/bin/env node
/* ─────────────────────────────────────────────────────────────────────────
   build_matrix.js — Compiles Vedanta V-SI dossiers + registry + value_model
   into persona_system/data/matrix.js (window.ENTERPRISE_MATRIX_DATA & META).

   Strict invariants preserved from O&G_slidedeck_agentic_transformation:
   1. Zero hardcoded persona/cell/agent counts.
   2. Ownership strictly gates priority colour: ONLY B1 ("agentic") cells can
      receive `first` (prio-red), `next` (prio-yellow), or `routine` rails.
      B2 ("system") and B3 ("human") cells NEVER carry a priority rail (`prio: ""`).
   3. Exact 4-Lever calculation via window.VSI_VALUE_ENGINE (zero drift vs dossier.html).
   4. Enriches every row with Vedanta-specific metadata: `cadre`, `isThirdParty`,
      `connectivityZone`, `languages`, `vsiModalities`, and `informationAsymmetry`.
   ───────────────────────────────────────────────────────────────────────── */

"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

global.window = global;
require(path.join(ROOT, "data/value_model.js"));
require(path.join(ROOT, "data/personas/index.js"));

const INDEX  = global.PERSONA_INDEX || [];
const ENGINE = global.VSI_VALUE_ENGINE;

INDEX.forEach(p => require(path.join(ROOT, "data/personas/" + p.id + ".js")));
const DETAIL = global.PERSONA_DETAIL || {};

const REGISTRY = JSON.parse(fs.readFileSync(path.join(ROOT, "persona_registry.json"), "utf8"));

const FRICTION_CLASS = {
  judgment:     "critical",
  traceability: "critical",
  integrity:    "critical",

  consistency:  "friction",
  calculation:  "friction",
  computation:  "friction",
  synthesis:    "friction",

  assembly:     "baseline",
  physical:     "baseline",
  volume:       "baseline",
  recall:       "baseline",
  waiting:      "baseline",
  execution:    "baseline"
};

const OWNER_OF   = { B1: "agentic", B2: "system", B3: "human" };
const OWNER_RANK = { agentic: 0, system: 1, human: 2 };
const OWNER_LABEL = {
  agentic: "V-SI Agent prepares, human decides",
  system:  "Incumbent Vedanta system runs it",
  human:   "Statutory / physical human authority"
};

const PRIO_OF = { critical: "first", friction: "next", baseline: "routine" };
const PRIO_LABEL = {
  first:   "Build first (High Risk / High Asymmetry)",
  next:    "Build next (Core Shift Friction)",
  routine: "Routine automation",
  "":      "Not a build target (System / Human)"
};

const cr = n => Math.round((n / 1e7) * 10) / 10;
const slug = s => String(s || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const shortAction = s => String(s || "").replace(/\s+/g, " ").trim();

function coverageFor(p, act) {
  const byN = n => (p.agents || []).find(a => a.n === Number(n)) || null;
  let hit = act.agentRef ? byN(act.agentRef) : null;

  if (!hit && act.agentLabel) {
    const m = /^[^A-Za-z]*Agent\s+(\d+)/i.exec(act.agentLabel);
    if (m) hit = byN(m[1]);
  }

  const note = String(act.agentNote || "").trim();
  const refused = /^\s*(\u274C|\u2717|\u2718)?\s*No[.,\s]/i.test(note) || /^[\u274C\u2717\u2718]/.test(String(act.agentLabel || ""));

  if (!hit && !refused) {
    const m = /Agent\s+(\d+)/i.exec(note);
    if (m) hit = byN(m[1]);
  }
  if (!hit && !refused && act.agentLabel) {
    const label = String(act.agentLabel);
    if (!/[\u274C\u2717\u2718]/.test(label) && !/^\s*No[.,\s]/i.test(label)) {
      const m = /Agent\s+(\d+)/i.exec(label);
      if (m) hit = byN(m[1]);
    }
  }

  if (act.bucket !== "B1" || refused) {
    let reason = note.replace(/^\s*(\u274C|\u2717|\u2718)?\s*No[.,]?\s*/i, "").trim();
    if (!reason && act.agentLabel) {
      reason = String(act.agentLabel).replace(/^[\u274C\u2717\u2718\s()]+|[\s)]+$/g, "");
    }
    return { coverage: "human", agent: null, agentN: null, plug: "", because: reason };
  }
  if (hit) {
    return { coverage: "agent", agent: hit.name, agentN: hit.n, plug: hit.oneLine || "", because: "" };
  }
  return { coverage: "open", agent: null, agentN: null, plug: "", because: "" };
}

const rows = [];
const GROUP_LABEL = {};
const tally = { critical: 0, friction: 0, baseline: 0 };
const prios = { first: 0, next: 0, routine: 0, "": 0 };
const cover = { agent: 0, human: 0, open: 0 };
const owners = { agentic: 0, system: 0, human: 0 };
const unmapped = new Set();
let cellCount = 0;
let totalAgents = 0;

INDEX.forEach(meta => {
  const p = DETAIL[meta.id];
  if (!p) throw new Error(`Missing detail record for ${meta.id}`);

  const vmTotal = (p.valueModel && p.valueModel.total) || {};
  const v = ENGINE.computePersonaValue(meta.id, meta.cadre, vmTotal.beforeHours, vmTotal.afterHours);

  const regGroups = meta.groups || {};
  const grpLabel = regGroups[meta.primaryDomain] || "Cross-Cutting";
  const grp = slug(grpLabel);
  GROUP_LABEL[grp] = grpLabel;

  const mix = { critical: 0, friction: 0, baseline: 0 };
  const cmix = { agent: 0, human: 0, open: 0 };
  const pmix = { first: 0, next: 0, routine: 0, "": 0 };

  const actions = (p.actions || []).map(act => {
    const fr = String(act.friction || "").toLowerCase().trim();
    const status = FRICTION_CLASS[fr] || (unmapped.add(fr), "baseline");
    mix[status]++; tally[status]++; cellCount++;

    const c = coverageFor(p, act);
    cmix[c.coverage]++; cover[c.coverage]++;

    const own = OWNER_OF[act.bucket] || "human";
    // HARD INVARIANT: B2 and B3 cells NEVER receive a priority rail.
    const prio = own === "agentic" ? PRIO_OF[status] : "";
    pmix[prio]++; prios[prio]++;

    return {
      code:     act.code || "",
      name:     shortAction(act.action),
      status:   status,
      prio:     prio,
      friction: fr,
      scope:    act.scope || "",
      own:      own,
      coverage: c.coverage,
      bucket:   act.bucket || "",
      freq:     act.freq || "",
      time:     act.time || "",
      today:    act.today || "",
      vuln:     act.failureMode || "",
      plug:     c.plug,
      agent:    c.agent || "",
      agentN:   c.agentN,
      because:  c.because,
      source:   act.source || ""
    };
  });

  actions.sort((x, y) => (OWNER_RANK[x.own] - OWNER_RANK[y.own]));
  const omix = { agentic: 0, system: 0, human: 0 };
  actions.forEach(a => { omix[a.own]++; owners[a.own]++; });

  const agentCnt = (p.agents || []).length;
  totalAgents += agentCnt;

  rows.push({
    id:                   meta.id,
    num:                  meta.id.replace(/^P/, ""),
    name:                 meta.title,
    person:               meta.person || "",
    cadre:                meta.cadre || "",
    isThirdParty:         Boolean(meta.isThirdParty),
    qualification:        meta.qualification || p.qualification || "",
    connectivityZone:     meta.connectivityZone || p.connectivityZone || "",
    languages:            meta.languages || p.languages || [],
    vsiModalities:        meta.vsiModalities || p.vsiModalities || [],
    informationAsymmetry: p.informationAsymmetry || meta.informationAsymmetry || "",
    aliases:              (meta.aliases || []).slice(0, 3),
    segment:              p.segment || meta.segment || "",
    group:                grp,
    groupLabel:           GROUP_LABEL[grp],
    domains:              meta.domains || [],
    primaryDomain:        meta.primaryDomain || "",
    crossCutting:         Boolean(meta.crossCutting),
    groups:               regGroups,
    valueSplit:           meta.valueSplit || {},
    tier:                 meta.tier || "Core",
    core20:               true,
    monolith:             (p.vendorGaps && p.vendorGaps[0] && p.vendorGaps[0].product) || "SAP S/4HANA PM / Surakshya Neeti",
    thumb:                meta.thumb || `avatars/thumbs/${meta.id}_thumb.jpg`,
    avatar:               meta.avatar || `avatars/${meta.id}_persona.jpg`,
    agentCount:           agentCnt,
    unit:                 vmTotal.unit || "",
    beforeHours:          vmTotal.beforeHours || null,
    afterHours:           vmTotal.afterHours || null,
    savedHours:           vmTotal.savedHours || null,
    value: v ? {
      total:     cr(v.total),
      human:     cr(v.human),
      asset:     cr(v.asset),
      risk:      cr(v.risk),
      recov:     cr(v.recov),
      rawTotal:  v.total,
      rawHuman:  v.human,
      rawAsset:  v.asset,
      rawRisk:   v.risk,
      rawRecov:  v.recov,
      qty:       Math.round(v.qty * 100) / 100,
      qtyUnit:   v.qtyUnit || "",
      kt:        Math.round(v.kt * 100) / 100,
      bbl:       Math.round(v.bbl),
      seats:     v.seats,
      rate:      v.rate,
      reduction: Math.round(v.reduction * 100)
    } : null,
    mix:     mix,
    cmix:    cmix,
    pmix:    pmix,
    omix:    omix,
    actions: actions
  });
});

if (unmapped.size) {
  console.error("UNMAPPED friction tags:", [...unmapped].join(", "));
  process.exit(1);
}

const estateRaw = rows.reduce((s, r) => s + (r.value ? r.value.rawTotal : 0), 0);
const humanRaw  = rows.reduce((s, r) => s + (r.value ? r.value.rawHuman : 0), 0);
const assetRaw  = rows.reduce((s, r) => s + (r.value ? r.value.rawAsset : 0), 0);
const riskRaw   = rows.reduce((s, r) => s + (r.value ? r.value.rawRisk  : 0), 0);
const recovRaw  = rows.reduce((s, r) => s + (r.value ? r.value.rawRecov : 0), 0);
const totalKt   = rows.reduce((s, r) => s + (r.value ? r.value.kt       : 0), 0);
const totalBbl  = rows.reduce((s, r) => s + (r.value ? r.value.bbl      : 0), 0);
const tpCount   = rows.filter(r => r.isThirdParty).length;

const metaObj = {
  built:        new Date().toISOString(),
  personas:     rows.length,
  thirdPartyPersonas: tpCount,
  internalPersonas:   rows.length - tpCount,
  cells:        cellCount,
  agents:       totalAgents,
  status:       tally,
  prios:        prios,
  prioLabel:    PRIO_LABEL,
  owners:       owners,
  ownerLabel:   OWNER_LABEL,
  coverage:     cover,
  estateCr:     cr(estateRaw),
  leversCr: {
    productivity: cr(humanRaw),
    uptime:       cr(assetRaw),
    integrity:    cr(riskRaw),
    recovery:     cr(recovRaw)
  },
  recoveryPhysical: {
    ktMetal: Math.round(totalKt * 100) / 100,
    bblCrude: Math.round(totalBbl)
  },
  groups:        GROUP_LABEL,
  domains:       REGISTRY.domains || {},
  domainOrder:   REGISTRY.domainOrder || [],
  groupOrder:    REGISTRY.groupOrder || {},
  frictionClass: FRICTION_CLASS
};

const banner = `/* ─────────────────────────────────────────────────────────────────────────
   matrix.js — GENERATED BY persona_system/scripts/build_matrix.js. DO NOT HAND-EDIT.
   Personas: ${rows.length} (${tpCount} 3rd-Party / ${rows.length - tpCount} Internal) · Cells: ${cellCount} · Agents: ${totalAgents}
   Estate Value: ₹${metaObj.estateCr} Cr/yr (+${metaObj.recoveryPhysical.ktMetal} kt metals & +${metaObj.recoveryPhysical.bblCrude.toLocaleString()} bbl crude)
   ───────────────────────────────────────────────────────────────────────── */\n\n`;

const out = banner +
  "window.ENTERPRISE_MATRIX_DATA = " + JSON.stringify(rows, null, 2) + ";\n\n" +
  "window.ENTERPRISE_MATRIX_META = " + JSON.stringify(metaObj, null, 2) + ";\n";

const dest = path.join(ROOT, "data/matrix.js");
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, out, "utf8");

console.log(`build_matrix.js ALL GREEN:`);
console.log(`  Personas     : ${rows.length} (${tpCount} 3rd-Party / ${rows.length - tpCount} Internal)`);
console.log(`  Cells        : ${cellCount} (B1 agentic=${owners.agentic}, B2 system=${owners.system}, B3 human=${owners.human})`);
console.log(`  Agents       : ${totalAgents}`);
console.log(`  Build Queue  : first=${prios.first} · next=${prios.next} · routine=${prios.routine} · non-target=${prios[""]}`);
console.log(`  Estate Value : ₹${metaObj.estateCr} Cr/yr (Prod ₹${metaObj.leversCr.productivity} · Uptime ₹${metaObj.leversCr.uptime} · Integrity ₹${metaObj.leversCr.integrity} · Recovery ₹${metaObj.leversCr.recovery} Cr)`);
console.log(`  Physical Rec : +${metaObj.recoveryPhysical.ktMetal} kt/yr metals & +${metaObj.recoveryPhysical.bblCrude.toLocaleString()} bbl/yr crude`);
console.log(`  Wrote        : ${dest} (${(out.length / 1024).toFixed(1)} KB)`);
