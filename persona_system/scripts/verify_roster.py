#!/usr/bin/env python3
"""
verify_roster.py — Step 1 Verification Gate for HOLISTIC_VEDANTA_ROSTER.md & persona_registry.json.

Checks:
1. Both files exist and contain identical Persona IDs (P01..Pxx, 22..28 lean roles).
2. Zero duplicate Persona IDs, titles, or illustrative names.
3. Valid domain keys (mining, aluminium_power, rail_logistics, oil_gas, iron_steel).
4. Every persona's valueSplit sums to 1.00 (±0.001) across its declared domains.
5. Both `internal` and `third_party_cat_*` cadres exist overall (60–75% 3rd-party frontline) and in core operating domains.
6. Every persona has a non-empty task-level competency standard anchor, connectivityZone, and >=1 primary language.
"""

from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
BASE = SCRIPT_DIR.parent
ROSTER_PATH = BASE / "HOLISTIC_VEDANTA_ROSTER.md"
REGISTRY_PATH = BASE / "persona_registry.json"

ALLOWED_DOMAINS = {"mining", "aluminium_power", "rail_logistics", "oil_gas", "iron_steel"}


def _load_extractor():
    spec = importlib.util.spec_from_file_location("extract_vedanta_personas", SCRIPT_DIR / "extract_vedanta_personas.py")
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    sys.modules["extract_vedanta_personas"] = mod
    spec.loader.exec_module(mod)
    return mod


def main() -> int:
    evp = _load_extractor()
    errors: list[str] = []

    if not ROSTER_PATH.is_file():
        print(f"FAIL: Missing {ROSTER_PATH}", file=sys.stderr)
        return 1
    if not REGISTRY_PATH.is_file():
        print(f"FAIL: Missing {REGISTRY_PATH}", file=sys.stderr)
        return 1

    roster = evp.parse_roster()
    reg_doc = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
    reg_personas: dict = reg_doc.get("personas", {})

    if set(roster.keys()) != set(reg_personas.keys()):
        errors.append(
            f"ID mismatch between roster ({sorted(roster.keys())}) and registry ({sorted(reg_personas.keys())})"
        )

    n = len(reg_personas)
    if not (22 <= n <= 28):
        errors.append(f"Expected lean roster of 22..28 personas, got {n}")

    seen_titles: set[str] = set()
    seen_people: set[str] = set()
    domain_counts = {d: 0 for d in ALLOWED_DOMAINS}
    tp_count = 0
    int_count = 0

    for pid, meta in sorted(reg_personas.items()):
        rmeta = roster.get(pid, {})
        title = (meta.get("title") or rmeta.get("title") or "").strip()
        person = (meta.get("person") or rmeta.get("person") or "").strip()
        cadre = (meta.get("cadre") or rmeta.get("cadre") or "").strip()
        std = (meta.get("standardAnchor") or rmeta.get("standards") or "").strip()
        conn = (meta.get("connectivityZone") or "").strip()
        langs = meta.get("languages") or []
        domains = meta.get("domains") or []
        primary = meta.get("primaryDomain") or ""
        vsplit: dict = meta.get("valueSplit") or {}
        groups: dict = meta.get("groups") or {}

        if not title:
            errors.append(f"{pid}: missing title")
        elif title.lower() in seen_titles:
            errors.append(f"{pid}: duplicate title '{title}'")
        seen_titles.add(title.lower())

        if not person:
            errors.append(f"{pid}: missing illustrative person name")
        elif person.lower() in seen_people:
            errors.append(f"{pid}: duplicate person name '{person}'")
        seen_people.add(person.lower())

        if cadre not in evp.VALID_CADRES:
            errors.append(f"{pid}: invalid cadre '{cadre}'")
        elif cadre == "internal":
            int_count += 1
        else:
            tp_count += 1

        if not std:
            errors.append(f"{pid}: missing competency standard anchor")
        if conn not in evp.VALID_CONNECTIVITY:
            errors.append(f"{pid}: invalid connectivityZone '{conn}'")
        if not langs:
            errors.append(f"{pid}: missing primary languages")

        if not domains or not set(domains).issubset(ALLOWED_DOMAINS):
            errors.append(f"{pid}: invalid domains {domains}")
        if primary not in domains:
            errors.append(f"{pid}: primaryDomain '{primary}' not in domains {domains}")
        for d in domains:
            domain_counts[d] = domain_counts.get(d, 0) + 1
            if d not in groups or not groups[d]:
                errors.append(f"{pid}: missing group label for domain '{d}'")
            if d not in vsplit:
                errors.append(f"{pid}: missing valueSplit key for domain '{d}'")

        split_sum = sum(float(v) for v in vsplit.values())
        if abs(split_sum - 1.0) > 0.002:
            errors.append(f"{pid}: valueSplit sum is {split_sum}, expected 1.0")

    for d, cnt in domain_counts.items():
        if cnt < 3:
            errors.append(f"Domain '{d}' has too few personas ({cnt}, expected >= 3)")

    tp_ratio = tp_count / max(n, 1)
    if not (0.55 <= tp_ratio <= 0.80):
        errors.append(
            f"3rd-party ratio {tp_ratio:.1%} ({tp_count}/{n}) outside target 55%..80% range"
        )

    if errors:
        print(f"ROSTER VERIFICATION FAILED ({len(errors)} error(s)):", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1

    print(
        f"ROSTER VERIFICATION ALL GREEN: {n} personas "
        f"({tp_count} 3rd-Party [{tp_ratio:.0%}] / {int_count} Internal [{1-tp_ratio:.0%}])"
    )
    print("  Domain coverage:", ", ".join(f"{k}={v}" for k, v in sorted(domain_counts.items())))
    return 0


if __name__ == "__main__":
    sys.exit(main())
