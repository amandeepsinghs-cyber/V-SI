#!/usr/bin/env python3
"""
baseline_report.py — Generates VEDANTA_BASELINE.md and verifies count & financial reconciliation.

Modes:
  --verify-counts          Verifies index.json == sum of Pxx.json files (actions, agents, zero drift).
  --verify-reconciliation  Verifies matrix.js domain-tab sums == Full Vedanta Estate to < 0.01 ₹ Cr
                           and writes persona_system/VEDANTA_BASELINE.md.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
PERSONAS_DIR = BASE / "data" / "personas"
MATRIX_JS = BASE / "data" / "matrix.js"
REGISTRY_JSON = BASE / "persona_registry.json"
OUT_MD = BASE / "VEDANTA_BASELINE.md"


def load_matrix() -> tuple[list[dict], dict]:
    text = MATRIX_JS.read_text(encoding="utf-8")
    m_data = re.search(r"window\.ENTERPRISE_MATRIX_DATA\s*=\s*(\[.*?\]);\s*window\.ENTERPRISE_MATRIX_META", text, re.S)
    m_meta = re.search(r"window\.ENTERPRISE_MATRIX_META\s*=\s*(\{.*\});\s*$", text, re.S)
    if not m_data or not m_meta:
        raise ValueError(f"Could not parse {MATRIX_JS}")
    return json.loads(m_data.group(1)), json.loads(m_meta.group(1))


def verify_counts() -> list[str]:
    errors: list[str] = []
    idx_path = PERSONAS_DIR / "index.json"
    if not idx_path.is_file():
        return [f"Missing {idx_path}"]

    index = json.loads(idx_path.read_text(encoding="utf-8"))
    reg = json.loads(REGISTRY_JSON.read_text(encoding="utf-8"))["personas"]

    if len(index) != len(reg):
        errors.append(f"index.json count ({len(index)}) != persona_registry.json count ({len(reg)})")

    sum_idx_actions = sum(p.get("actionCount", 0) for p in index)
    sum_idx_agents = sum(p.get("agentCount", 0) for p in index)
    sum_detail_actions = 0
    sum_detail_agents = 0

    for entry in index:
        pid = entry["id"]
        pfile = PERSONAS_DIR / f"{pid}.json"
        if not pfile.is_file():
            errors.append(f"Missing detail file {pfile}")
            continue
        detail = json.loads(pfile.read_text(encoding="utf-8"))
        acts = detail.get("actions") or []
        agts = detail.get("agents") or []
        sum_detail_actions += len(acts)
        sum_detail_agents += len(agts)
        if len(acts) < 15:
            errors.append(f"{pid}: fewer than 15 actions ({len(acts)})")
        if not (5 <= len(agts) <= 8):
            errors.append(f"{pid}: agent count {len(agts)} outside 5..8")
        if not detail.get("informationAsymmetry"):
            errors.append(f"{pid}: missing informationAsymmetry in §0 Confidence Rollup")

    if sum_idx_actions != sum_detail_actions:
        errors.append(f"Action count mismatch: index={sum_idx_actions} vs details={sum_detail_actions}")
    if sum_idx_agents != sum_detail_agents:
        errors.append(f"Agent count mismatch: index={sum_idx_agents} vs details={sum_detail_agents}")

    if not errors:
        print(
            f"COUNT VERIFICATION ALL GREEN: {len(index)} personas · "
            f"{sum_detail_actions} actions · {sum_detail_agents} agents · 100% informationAsymmetry populated."
        )
    return errors


def verify_reconciliation_and_write() -> list[str]:
    errors = verify_counts()
    if not MATRIX_JS.is_file():
        errors.append(f"Missing {MATRIX_JS}")
        return errors

    rows, meta = load_matrix()
    reg = json.loads(REGISTRY_JSON.read_text(encoding="utf-8"))
    domains: dict[str, str] = reg["domains"]
    domain_order: list[str] = reg["domainOrder"]

    # Check B2/B3 rail invariant
    rail_leaks = [
        f"{r['id']}.{a['code']}"
        for r in rows
        for a in r["actions"]
        if a["own"] != "agentic" and a.get("prio")
    ]
    if rail_leaks:
        errors.append(f"Non-B1 cells carrying priority rails: {rail_leaks}")

    estate_raw = sum(r["value"]["rawTotal"] for r in rows)
    dom_stats = {
        d: {"personas": 0, "tp": 0, "internal": 0, "cells": 0, "b1": 0, "rawTotal": 0.0, "rawHuman": 0.0, "rawAsset": 0.0, "rawRisk": 0.0, "rawRecov": 0.0, "kt": 0.0, "bbl": 0.0}
        for d in domain_order
    }

    for r in rows:
        v = r["value"]
        for d, w in r["valueSplit"].items():
            st = dom_stats[d]
            st["personas"] += 1
            if r["isThirdParty"]:
                st["tp"] += 1
            else:
                st["internal"] += 1
            st["cells"] += len(r["actions"])
            st["b1"] += r["omix"]["agentic"]
            st["rawTotal"] += v["rawTotal"] * w
            st["rawHuman"] += v["rawHuman"] * w
            st["rawAsset"] += v["rawAsset"] * w
            st["rawRisk"] += v["rawRisk"] * w
            st["rawRecov"] += v["rawRecov"] * w
            st["kt"] += v["kt"] * w
            st["bbl"] += v["bbl"] * w

    sum_dom_raw = sum(st["rawTotal"] for st in dom_stats.values())
    drift_cr = abs(estate_raw - sum_dom_raw) / 1e7
    if drift_cr > 0.01:
        errors.append(f"Domain reconciliation drift ₹{drift_cr:.4f} Cr exceeds 0.01 Cr tolerance")

    tp_raw = sum(r["value"]["rawTotal"] for r in rows if r["isThirdParty"])
    int_raw = sum(r["value"]["rawTotal"] for r in rows if not r["isThirdParty"])

    def cr(val: float) -> str:
        return f"{val / 1e7:,.1f}"

    lines = [
        "# Vedanta Group Persona & Value Baseline (`VEDANTA_BASELINE.md`)",
        "",
        "> **Auto-generated by `persona_system/scripts/baseline_report.py` — Do not hand-edit.**",
        "",
        "## 1 · Estate Rollup",
        "",
        f"- **Canonical Personas:** `{meta['personas']}` (`{meta['thirdPartyPersonas']}` Third-Party Partner Roles [`{meta['thirdPartyPersonas']/meta['personas']:.1%}`] · `{meta['internalPersonas']}` Internal Supervisory / Engineering / `SAKSHAM DRONA` Roles [`{meta['internalPersonas']/meta['personas']:.1%}`])",
        f"- **Operational Workflow Cells:** `{meta['cells']}` (`B1` V-SI Agentic: `{meta['owners']['agentic']}` · `B2` Incumbent System: `{meta['owners']['system']}` · `B3` Statutory/Physical Human: `{meta['owners']['human']}`)",
        f"- **Candidate V-SI Agents:** `{meta['agents']}` (`0` priority-rail leaks onto `B2`/`B3` cells)",
        f"- **Full Vedanta Estate Value:** **₹ {cr(estate_raw)} Cr / yr** (`3rd-Party Execution Cohort`: ₹ {cr(tp_raw)} Cr · `Internal Cohort`: ₹ {cr(int_raw)} Cr)",
        f"- **Physical Resource Recovery:** **+{meta['recoveryPhysical']['ktMetal']} kt / yr** refined/hot metals + **+{meta['recoveryPhysical']['bblCrude']:,} bbl / yr** incremental crude",
        f"- **Cross-Domain Reconciliation Drift:** `₹ {drift_cr:.6f} Cr` (`PASS` <= `0.01` ₹ Cr)",
        "",
        "---",
        "",
        "## 2 · Reconciliation by Post-Demerger Domain Tab (`sum(tabs) == Full Estate`)",
        "",
        "| Domain Tab | Personas (`3P / Int`) | Workflow Cells (`B1`) | Productivity (₹ Cr) | Uptime (₹ Cr) | Integrity (₹ Cr) | Recovery (₹ Cr) | Physical Recovery | Total (₹ Cr) |",
        "| :--- | :---: | :---: | ---: | ---: | ---: | ---: | :--- | ---: |",
    ]

    for d in domain_order:
        st = dom_stats[d]
        phys = []
        if st["kt"] > 0.01:
            phys.append(f"+{st['kt']:.2f} kt")
        if st["bbl"] > 1:
            phys.append(f"+{round(st['bbl']):,} bbl")
        phys_str = ", ".join(phys) if phys else "—"
        lines.append(
            f"| **{domains[d]}** | `{st['personas']}` (`{st['tp']}`/`{st['internal']}`) | `{st['cells']}` (`{st['b1']}`) | "
            f"{cr(st['rawHuman'])} | {cr(st['rawAsset'])} | {cr(st['rawRisk'])} | {cr(st['rawRecov'])} | {phys_str} | **{cr(st['rawTotal'])}** |"
        )

    tot_h = sum(st["rawHuman"] for st in dom_stats.values())
    tot_a = sum(st["rawAsset"] for st in dom_stats.values())
    tot_r = sum(st["rawRisk"] for st in dom_stats.values())
    tot_v = sum(st["rawRecov"] for st in dom_stats.values())
    lines.append(
        f"| **Full Vedanta Estate (`all`)** | **`{meta['personas']}` (`{meta['thirdPartyPersonas']}`/`{meta['internalPersonas']}`)** | **`{meta['cells']}` (`{meta['owners']['agentic']}`)** | "
        f"**{cr(tot_h)}** | **{cr(tot_a)}** | **{cr(tot_r)}** | **{cr(tot_v)}** | **+{meta['recoveryPhysical']['ktMetal']} kt, +{meta['recoveryPhysical']['bblCrude']:,} bbl** | **₹ {cr(estate_raw)}** |"
    )

    lines.extend([
        "",
        "---",
        "",
        "## 3 · Per-Persona Breakdown (`P01..P27`)",
        "",
        "| ID | Persona | Cadre | Zone | Actions (`B1/B2/B3`) | Agents | Unit Hrs Saved | Prod (₹ Cr) | Uptime (₹ Cr) | Integrity (₹ Cr) | Recovery (₹ Cr) | Total (₹ Cr) |",
        "| :--- | :--- | :--- | :--- | :---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ])

    for r in rows:
        v = r["value"]
        om = r["omix"]
        lines.append(
            f"| `{r['id']}` | {r['name']} | `{r['cadre']}` | `{r['connectivityZone']}` | "
            f"`{om['agentic']}/{om['system']}/{om['human']}` | `{r['agentCount']}` | "
            f"`{r['savedHours']}h` (`-{v['reduction']}%`) | {v['human']:.1f} | {v['asset']:.1f} | {v['risk']:.1f} | {v['recov']:.1f} | **{v['total']:.1f}** |"
        )

    OUT_MD.write_text("\n".join(lines) + "\n", encoding="utf-8")
    if not errors:
        print(f"RECONCILIATION ALL GREEN: Wrote {OUT_MD} (Estate = ₹{cr(estate_raw)} Cr/yr, drift = ₹{drift_cr:.6f} Cr)")
    return errors


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--verify-counts", action="store_true")
    ap.add_argument("--verify-reconciliation", action="store_true")
    args = ap.parse_args()

    errs: list[str] = []
    if args.verify_reconciliation:
        errs = verify_reconciliation_and_write()
    elif args.verify_counts:
        errs = verify_counts()
    else:
        errs = verify_reconciliation_and_write()

    if errs:
        print(f"BASELINE VERIFICATION FAILED ({len(errs)} error(s)):", file=sys.stderr)
        for e in errs:
            print(f"  - {e}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
