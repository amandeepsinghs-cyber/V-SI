#!/usr/bin/env python3
"""
validate_persona_dossier.py — Mechanical gatekeeper for Vedanta V-SI persona dossiers.

Usage:
    python3 persona_system/scripts/validate_persona_dossier.py <path.md> [...] [--strict-competitors]
    python3 persona_system/scripts/validate_persona_dossier.py --self-test
"""

from __future__ import annotations

import argparse
import importlib.util
import re
import sys
import tempfile
from collections import Counter
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
EXTRACTOR_PATH = SCRIPT_DIR / "extract_vedanta_personas.py"

COMPETITOR_DENY_LIST = [
    "Tata Steel", "JSW Steel", "JSW", "Hindalco", "NALCO", "NMDC",
    "Coal India", "Rio Tinto", "BHP", "Glencore", "Vale", "Freeport-McMoRan",
    "IOCL", "Indian Oil", "BPCL", "HPCL", "Reliance", "Nayara",
    "Aramco", "ADNOC", "Shell", "ExxonMobil", "Exxon", "Chevron", "TotalEnergies",
]
_SORTED_DENY = sorted(COMPETITOR_DENY_LIST, key=len, reverse=True)
_DENY_PATTERN = re.compile(r"(?<!\w)(" + "|".join(re.escape(t) for t in _SORTED_DENY) + r")(?!\w)")


def _load_extractor():
    spec = importlib.util.spec_from_file_location("extract_vedanta_personas", EXTRACTOR_PATH)
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules["extract_vedanta_personas"] = mod
    spec.loader.exec_module(mod)
    return mod


evp = _load_extractor()


def validate_file(
    path: Path,
    strict_competitors: bool = True,
    roster: dict | None = None,
    registry: dict | None = None,
) -> tuple[bool, list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []

    if not path.is_file():
        return False, [f"File not found: {path}"], []

    raw_text = path.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")
    repaired = evp.repair_source(raw_text)

    # 1. Competitor company deny-list check
    matches = _DENY_PATTERN.findall(raw_text)
    if matches:
        counts = Counter(matches)
        detail = ", ".join(f"{k}: {v}" for k, v in sorted(counts.items()))
        msg = f"Competitor deny-list hit(s) ({len(matches)}): {detail}"
        if strict_competitors:
            errors.append(msg)
        else:
            warnings.append(msg)

    # 2. Parse via extractor
    secs = evp.sections(repaired, 2)
    try:
        rec = evp.parse_dossier(path, roster=roster or {}, registry=registry or {})
    except Exception as exc:
        return False, [f"Extractor exception: {exc}"], warnings

    # 3. Vedanta Frontmatter invariants
    if rec.get("cadre") not in evp.VALID_CADRES:
        errors.append(
            f"Invalid or missing Workforce Cadre '{rec.get('cadre')}' "
            f"(expected one of {sorted(evp.VALID_CADRES)})"
        )
    if not rec.get("qualification"):
        errors.append("Missing Typical Qualification in frontmatter")
    if rec.get("connectivityZone") not in evp.VALID_CONNECTIVITY:
        errors.append(
            f"Invalid or missing Connectivity Zone '{rec.get('connectivityZone')}' "
            f"(expected one of {sorted(evp.VALID_CONNECTIVITY)})"
        )
    if not rec.get("languages"):
        errors.append("Missing Primary Languages in frontmatter")
    mods = set(rec.get("vsiModalities") or [])
    if not mods or not mods.issubset(evp.VALID_MODALITIES):
        errors.append(
            f"Invalid or missing V-SI Modalities {sorted(mods)} "
            f"(allowed: {sorted(evp.VALID_MODALITIES)})"
        )

    # 4. Required sections presence
    if not evp.section_like(secs, "Status") or not rec.get("headline"):
        errors.append("Missing '0 · Status' section or Headline Finding blockquote")
    if not evp.section_like(secs, "Role") or not rec.get("role", {}).get("oneLine"):
        errors.append("Missing '1 · The Role' section or '**One Line**'")
    if not rec.get("role", {}).get("notOwned"):
        errors.append("Missing 'They do NOT Own' boundary table in §1")
    if not rec.get("role", {}).get("whereTheWorkHappens"):
        errors.append("Missing 'Where the Work Happens' table in §1")

    if not evp.section_like(secs, "Sources") and not evp.section_like(secs, "Competency"):
        errors.append("Missing '2 · Sources & Competency Standards' section")
    elif len(rec.get("standards", [])) < 1:
        errors.append("Missing sponsoring competency standard in §2 (expected >= 1)")
    if len(rec.get("vendorGaps", [])) < 1:
        errors.append("Missing Incumbent Vendor Stack Audit table in §2 (expected >= 1 row)")

    # 5. Actions (>= 15, valid B1/B2/B3, failure modes >= 6)
    actions = rec.get("actions", [])
    if len(actions) < evp.MIN_ACTIONS:
        errors.append(f"Insufficient actions: found {len(actions)}, expected >= {evp.MIN_ACTIONS}")
    else:
        b1_count = 0
        for idx, act in enumerate(actions, 1):
            code = act.get("code") or f"row {idx}"
            if not act.get("action"):
                errors.append(f"Action {code}: missing description")
            if not act.get("source"):
                errors.append(f"Action {code}: missing source citation key")
            bucket = act.get("bucket", "")
            if bucket not in ("B1", "B2", "B3"):
                errors.append(f"Action {code}: invalid bucket '{bucket}' (expected B1, B2, or B3)")
            if bucket == "B1":
                b1_count += 1
            if not act.get("freq"):
                errors.append(f"Action {code}: missing frequency")
            if not act.get("time"):
                errors.append(f"Action {code}: missing time")
            if not act.get("friction"):
                errors.append(f"Action {code}: missing friction")
            if not act.get("today"):
                errors.append(f"Action {code}: missing '*Today*' line in Action Analysis")

        if b1_count < 5:
            errors.append(f"Too few B1 agentic actions: found {b1_count}, expected >= 5")

        fm_count = sum(1 for a in actions if a.get("failureMode"))
        if fm_count < 6:
            errors.append(f"Insufficient action failure modes: found {fm_count}, expected >= 6")

    # 6. Candidate Agents (5..8, all required subfields, undeclared ref check)
    agents = rec.get("agents", [])
    if not (5 <= len(agents) <= 8):
        errors.append(f"Agent count out of range: found {len(agents)}, expected 5..8")
    for a in agents:
        n = a.get("n", "?")
        for fld in ("name", "oneLine", "frictionSolved", "reads", "does", "returns", "stopsAt", "failureModes"):
            if not a.get(fld):
                errors.append(f"Agent {n}: missing '{fld}'")

    declared_nums = {a["n"] for a in agents}
    ref_nums = {a["agentRef"] for a in actions if a.get("agentRef") is not None}
    if ref_nums - declared_nums:
        errors.append(f"Actions reference undeclared Agent number(s): {sorted(ref_nums - declared_nums)}")

    # 7. Value Model (rows == len(agents), numeric beforeHours > afterHours >= 0, total present)
    vm = rec.get("valueModel", {})
    vm_rows = vm.get("rows", [])
    if len(vm_rows) != len(agents):
        errors.append(f"Value model rows ({len(vm_rows)}) != agent count ({len(agents)})")
    for r in vm_rows:
        nm = r.get("agent", "?")
        b, af, sv = r.get("beforeHours"), r.get("afterHours"), r.get("savedHours")
        if b is None or af is None or sv is None:
            errors.append(f"Value model row '{nm}': non-numeric hours (before={b}, after={af}, saved={sv})")
        elif not (b > af >= 0):
            errors.append(f"Value model row '{nm}': failed before > after >= 0 ({b} vs {af})")
        elif abs((b - af) - sv) > 0.06:
            errors.append(f"Value model row '{nm}': savedHours {sv} != before-after ({round(b - af, 2)})")
    if not vm.get("total"):
        errors.append("Value model: missing Total Squad Impact row")

    # 8. Citations & Negative Search
    cits = rec.get("citations", [])
    stds = rec.get("standards", [])
    if len(cits) < 4 or (len(cits) + len(stds)) < 5:
        errors.append(f"Insufficient citations/standards: {len(cits)} citations + {len(stds)} standards (need >=4 cits & >=5 combined)")
    neg = rec.get("negativeSearch", {})
    if not neg.get("searched") or not neg.get("result"):
        errors.append("Missing Negative Search Registry ('Searched' or 'Result')")

    # 9. Lines Worth Remembering
    if not rec.get("line"):
        errors.append("Missing '**The Line**' in §7")
    if len(rec.get("openQuestions", [])) < 2:
        errors.append("Expected >= 2 Open Questions for Practitioners in §7")

    # 10. Residual uncleaned markdown/LaTeX markup check
    def _walk_strs(o):
        if isinstance(o, dict):
            for v in o.values():
                yield from _walk_strs(v)
        elif isinstance(o, list):
            for v in o:
                yield from _walk_strs(v)
        elif isinstance(o, str):
            yield o

    residual = [s for s in _walk_strs(rec) if re.search(r"\*\*|\\[A-Za-z]+|[{}]", s)]
    if residual:
        errors.append(f"Residual raw markdown/LaTeX in parsed output: {residual[0][:80]!r}")

    return len(errors) == 0, errors, warnings


def run_self_test() -> int:
    print("Running validate_persona_dossier.py --self-test ...")
    action_rows = []
    analysis_rows = []
    for i in range(1, 16):
        code = f"A{i:02d}"
        if i <= 10:
            ag_num = ((i - 1) % 5) + 1
            action_rows.append(
                f"| **{code}** | Execute standard drill check {i} | `[SCMS-QP §{i}]` | stope | B1 | Shift | 0.5 hrs | assembly | `✔✔` (Agent {ag_num}: Drill Check {ag_num} Agent) |"
            )
            analysis_rows.append(
                f"* **{code} · Drill Check {i} (B1, `[SCMS-QP §{i}]`)**:\n"
                f"  * *Today*: Operator checks manual gauge on paper.\n"
                f"  * *Failure Mode*: Missed pressure drop stalls percussion boom.\n"
                f"  * *Agent Candidate*: **→ See §4 (Agent {ag_num}: Drill Check {ag_num} Agent)**."
            )
        elif i <= 13:
            action_rows.append(
                f"| **{code}** | Log fleet hours in telemetry hub {i} | `[SCMS-QP §{i}]` | site | B2 | Shift | 0.2 hrs | consistency | `❌` (Monolith: Machine Max) |"
            )
            analysis_rows.append(
                f"* **{code} · Telemetry Sync {i} (B2, `[SCMS-QP §{i}]`)**:\n"
                f"  * *Today*: Automatically streamed over mine Wi-Fi mesh by Machine Max.\n"
                f"  * *Agent Candidate*: `❌ No`. Solved by Machine Max IIoT module."
            )
        else:
            action_rows.append(
                f"| **{code}** | Apply physical padlock on isolator {i} | `[DGMS-MMR §{i}]` | stope | B3 | Event | 0.4 hrs | physical | `❌` (Human: Statutory LOTO) |"
            )
            analysis_rows.append(
                f"* **{code} · Physical LOTO {i} (B3, `[DGMS-MMR §{i}]`)**:\n"
                f"  * *Today*: Technician places physical One-Man-One-Lock padlock.\n"
                f"  * *Agent Candidate*: `❌ No`. Irreducibly human life-safety barrier."
            )

    agent_blocks = []
    vm_rows = []
    for n in range(1, 6):
        agent_blocks.append(
            f"### Agent {n}: Drill Check {n} Agent\n"
            f"* **In One Line**: Guides stope operator through check {n} with line-cited SOPs.\n"
            f"* **Friction Solved**: Removes manual paper lookup in 950m blackout stopes.\n"
            f"* **The Specification**:\n"
            f"  * **Reads**: Local SQLite SOP cache, gauge photo, and operator Mewari voice query.\n"
            f"  * **Does**: Matches gauge bar reading against hydraulic tolerance window.\n"
            f"  * **Returns**: 3-step vernacular checklist and exact SOP clause highlight.\n"
            f"  * **Stops At**: Physically turning hydraulic isolation valves.\n"
            f"* **Failure Modes & Safety Envelopes**: Works 100% offline; badges OEM fallback if unindexed.\n"
        )
        vm_rows.append(
            f"| **Agent {n}: Drill Check {n} Agent** | Per shift | 1.00 hours | 0.20 hours | **0.80 hours** | assembly |"
        )

    golden_md = f"""# Persona Research: Synthetic Test Driller

> **Template Version**: v3.1-Vedanta
> **Persona ID**: P99
> **Canonical Name**: Synthetic Test Driller
> **Industry Aliases**: Jumbo Operator, Boomer Operator
> **Value Chain Segment**: Mining — Underground Hard-Rock
> **Physical Operational Setting**: 950m deep underground stope
> **Workforce Cadre**: third_party_cat_a
> **Typical Qualification**: ITI Trade + HZMA Certification
> **Connectivity Zone**: blackout_underground
> **Primary Languages**: Rajasthani/Mewari, Hindi, English
> **V-SI Modalities**: voice, camera_vision, sop_line_cite, offline_sync

---

## 0 · Status

### Headline Finding
> **Synthetic golden test fixture verifying all 10 validator invariants cleanly.**

### Confidence Rollup

| Metric | Measurement |
|---|---|
| **Persona** | Synthetic Test Driller (`P99`) |
| **Competency Standard Used** | SCMS Qualification Pack MIN/Q0402 |

---

## 1 · The Role

**One Line**: Operates mechanized jumbo drills in underground stopes safely.

**Why Their Output Matters**: Controls blast-hole accuracy, uptime, and roof stability.

**They do NOT Own:**
| Not Theirs | Whose |
|---|---|
| Mine-wide ventilation network design | Ventilation Officer (`P06`) |

**Variants**:
* **Development Jumbo Operator**: Horizontal drift advancing.
* **Production SIMBA Operator**: Long-hole open stoping rings.

**Title Check**: Standard Indian underground title is Jumbo / SIMBA Drill Operator.

### Where the Work Happens

| Dimension | Reality |
|---|---|
| **Work Setting** | 950m underground stope, >40°C ambient heat |
| **What They Can Reach** | Intrinsically safe handheld device, cap lamp, self-rescuer |
| **Shift Pattern** | 8-hour 3-shift rotation |
| **Where the Record Lives** | Paper pre-start sheet and SAP PM notification |

---

## 2 · Sources & Competency Standards

### Sponsoring Competency Standards
1. **`[SCMS-QP]`**: Skill Council for Mining Sector, *Jumbo Drill Operator MIN/Q0402*, 2023.
2. **`[DGMS-MMR]`**: Directorate General of Mines Safety, *Metalliferous Mines Regulations*, 1961.

### Incumbent Vendor Stack Audit (Test 3)

| Product | Module | What It Already Solves | What Remains Stranded (The Gap) |
|---|---|---|---|
| **Machine Max** | Fleet Telemetry | Tracks engine idle and percussion hours centrally | Zero interactive vernacular guidance in blackout stopes |

---

## 3 · Operational Actions

| # | Action | Source | Scope | Bucket | Freq | Time | Friction | Agent? |
|---|---|---|---|---|---|---|---|:---:|
{chr(10).join(action_rows)}

### Action Analysis (Two-Liners)

{chr(10).join(analysis_rows)}

---

## 4 · Candidate Agent Deep-Dive

{chr(10).join(agent_blocks)}

---

## 5 · Per-Unit Before / After Value Model

> **Rule**: Quantify human review hours per unit only.

| Metric | Unit of Work | Baseline Drag (Before) | Review Drag (After) | Net Unit Time Saved | Primary Friction Removed |
|---|---|---|---|---|---|
{chr(10).join(vm_rows)}
| **Total Squad Impact** | **Per shift** | **5.00 hours** | **1.00 hours** | **4.00 hours** | **Compounded Shift Velocity** |

---

## 6 · Citations & Negative Search Registry

### Citations Table

| Key | Full Citation | Locator | Type | Supports |
|---|---|---|---|---|
| `[SCMS-QP]` | SCMS Jumbo Operator Qualification Pack | nqr.gov.in | standard | A01–A13 |
| `[DGMS-MMR]` | Metalliferous Mines Regulations 1961 | dgms.gov.in | regulatory | A14–A15 |
| `[VEDL-FY26]` | Vedanta Integrated Report FY26 | vedantalimited.com | disclosure | Workforce context |
| `[HZL-EOI]` | HZL Underground Mining Services EOI | hzlindia.com | eoi-spec | Contractor scope |

### Negative Search Registry
* **Searched**: Machine Max, Surakshya Neeti, and Epiroc Certiq documentation for offline Mewari multimodal SOP line-citation.
* **Result**: Confirmed no incumbent tool provides offline vernacular visual + line-cited troubleshooting at the stope face.

---

## 7 · Lines Worth Remembering
* **The Line**: *"At 950 meters depth, central control room dashboards might as well be on another planet unless intelligence lives offline in the operator's pocket."*
* **Open Questions for Practitioners**:
  * How frequently are refuge chamber Wi-Fi sync nodes visited mid-shift at SKM vs RAM?
  * Which SIMBA hydraulic fault codes cause the longest contractor wait time for OEM technicians?
"""

    broken_md = """# Persona Research: Broken Fixture

> **Persona ID**: P98
> **Workforce Cadre**: invalid_cadre
> **Connectivity Zone**: mars_orbit
> **V-SI Modalities**: telepathy

## 0 · Status
Benchmarked against Rio Tinto and Tata Steel operations.

## 3 · Operational Actions
| # | Action | Source | Scope | Bucket | Freq | Time | Friction | Agent? |
|---|---|---|---|---|---|---|---|:---:|
| **A01** | Only one action | `` | stope | B9 | Daily | 1 hr | magic | `✔` (Agent 9: Ghost) |

## 4 · Candidate Agent Deep-Dive
### Agent 1: Incomplete Agent
* **In One Line**: Missing reads/does/returns/stopsAt.

## 5 · Per-Unit Before / After Value Model
| Metric | Unit of Work | Baseline Drag (Before) | Review Drag (After) | Net Unit Time Saved | Primary Friction Removed |
|---|---|---|---|---|---|
| **Agent 1** | Shift | 0.50 hours | 1.50 hours | **1.00 hours** | magic |
"""

    with tempfile.TemporaryDirectory() as tmp:
        g_path = Path(tmp) / "P99_Synthetic_Test_Driller.md"
        b_path = Path(tmp) / "P98_Broken_Fixture.md"
        g_path.write_text(golden_md, encoding="utf-8")
        b_path.write_text(broken_md, encoding="utf-8")

        g_ok, g_errs, _ = validate_file(g_path, strict_competitors=True)
        if not g_ok:
            print(f"SELF-TEST FAIL: golden_valid.md failed with errors: {g_errs}", file=sys.stderr)
            return 1
        print("  [PASS] golden_valid.md passed all 10 invariants with 0 errors.")

        b_ok, b_errs, _ = validate_file(b_path, strict_competitors=True)
        if b_ok or len(b_errs) < 10:
            print(
                f"SELF-TEST FAIL: broken_9_ways.md expected >=10 errors, got ok={b_ok}, count={len(b_errs)}: {b_errs}",
                file=sys.stderr,
            )
            return 1
        print(f"  [PASS] broken_9_ways.md caught {len(b_errs)} distinct invariant violations as expected.")
    print("SELF-TEST ALL GREEN.")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("paths", nargs="*", type=Path)
    ap.add_argument("--strict-competitors", action="store_true", default=True)
    ap.add_argument("--self-test", action="store_true")
    args = ap.parse_args()

    if args.self_test:
        return run_self_test()
    if not args.paths:
        ap.error("Provide dossier file path(s) or --self-test")

    roster = evp.parse_roster()
    registry = evp.load_registry()
    any_failed = False
    for p in args.paths:
        ok, errs, warns = validate_file(p, strict_competitors=args.strict_competitors, roster=roster, registry=registry)
        if ok:
            w_str = f" ({len(warns)} warnings)" if warns else ""
            print(f"PASS: {p.name}{w_str}")
        else:
            any_failed = True
            print(f"FAIL: {p.name} ({len(errs)} error(s)):")
            for e in errs:
                print(f"  - {e}")
    return 1 if any_failed else 0


if __name__ == "__main__":
    sys.exit(main())
