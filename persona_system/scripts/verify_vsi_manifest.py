#!/usr/bin/env python3
"""
verify_vsi_manifest.py — Step 8 Verification Gate for data/vsi_runtime_manifest.json & avatars.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
MANIFEST_PATH = BASE / "data" / "vsi_runtime_manifest.json"
REGISTRY_PATH = BASE / "persona_registry.json"


def main() -> int:
    if not MANIFEST_PATH.is_file():
        print(f"FAIL: Missing {MANIFEST_PATH}", file=sys.stderr)
        return 1

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    reg = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))["personas"]
    errors: list[str] = []

    if manifest.get("gcpProject") != "v-si-516005":
        errors.append(f"Expected gcpProject='v-si-516005', got {manifest.get('gcpProject')}")

    personas = manifest.get("personas") or []
    if len(personas) != len(reg):
        errors.append(f"Manifest persona count {len(personas)} != registry {len(reg)}")

    for p in personas:
        pid = p.get("id", "?")
        if not p.get("defaultLanguage"):
            errors.append(f"{pid}: missing defaultLanguage")
        if not p.get("informationAsymmetry"):
            errors.append(f"{pid}: missing informationAsymmetry")
        if len(p.get("b1Workflows") or []) < 6:
            errors.append(f"{pid}: expected >= 6 B1 workflows, got {len(p.get('b1Workflows') or [])}")
        for ag in p.get("agents") or []:
            if not ag.get("stopsAt"):
                errors.append(f"{pid} {ag.get('agentId')}: missing stopsAt safety boundary")
        av = BASE / p.get("avatar", "")
        th = BASE / p.get("thumb", "")
        if not av.is_file():
            errors.append(f"{pid}: missing avatar file {av}")
        if not th.is_file():
            errors.append(f"{pid}: missing thumbnail file {th}")

    if errors:
        print(f"MANIFEST VERIFICATION FAILED ({len(errors)} error(s)):", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1

    print(
        f"V-SI MANIFEST & AVATAR VERIFICATION ALL GREEN: "
        f"{len(personas)} personas · {manifest['totalB1Workflows']} B1 field workflows · "
        f"{manifest['totalAgents']} agents · 100% stopsAt & avatars verified."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
