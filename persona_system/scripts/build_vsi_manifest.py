#!/usr/bin/env python3
"""
build_vsi_manifest.py — Step 8 exporter generating persona_system/data/vsi_runtime_manifest.json.

Packages all verified personas, Information Asymmetry profiles, vernacular language
settings, offline-sync flags, B1 field workflows, candidate agent specs, stopsAt
boundaries, and supervisor handoff targets into a clean runtime JSON contract for
both `V-SI/narrative_deck/` and `V-SI/app/`.
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
PERSONAS_DIR = BASE / "data" / "personas"
REGISTRY_JSON = BASE / "persona_registry.json"
OUT_MANIFEST = BASE / "data" / "vsi_runtime_manifest.json"

SUPERVISOR_HANDOFF = {
    "mining": "P05",
    "aluminium_power": "P11",
    "rail_logistics": "P18",
    "iron_steel": "P20",
    "oil_gas": "P23",
}


def main() -> int:
    idx_path = PERSONAS_DIR / "index.json"
    if not idx_path.is_file():
        print(f"FAIL: Missing {idx_path}", file=sys.stderr)
        return 1

    reg = json.loads(REGISTRY_JSON.read_text(encoding="utf-8"))
    index = json.loads(idx_path.read_text(encoding="utf-8"))

    manifest_personas = []
    for meta in index:
        pid = meta["id"]
        detail = json.loads((PERSONAS_DIR / f"{pid}.json").read_text(encoding="utf-8"))
        b1_actions = [
            {
                "code": a["code"],
                "action": a["action"],
                "scope": a["scope"],
                "freq": a["freq"],
                "friction": a["friction"],
                "today": a.get("today", ""),
                "failureMode": a.get("failureMode", ""),
                "source": a.get("source", ""),
                "agentRef": a.get("agentRef"),
            }
            for a in (detail.get("actions") or [])
            if a.get("bucket") == "B1"
        ]
        agents = [
            {
                "agentId": ag["agentId"],
                "n": ag["n"],
                "name": ag["name"],
                "oneLine": ag["oneLine"],
                "reads": ag["reads"],
                "does": ag["does"],
                "returns": ag["returns"],
                "stopsAt": ag["stopsAt"],
                "safetyEnvelope": ag.get("failureModes", ""),
            }
            for ag in (detail.get("agents") or [])
        ]
        pdom = detail.get("primaryDomain", "mining")
        handoff_id = "P26" if not detail.get("isThirdParty") else SUPERVISOR_HANDOFF.get(pdom, "P26")

        manifest_personas.append({
            "id": pid,
            "title": detail["title"],
            "illustrativeName": detail.get("person", ""),
            "cadre": detail["cadre"],
            "isThirdParty": detail["isThirdParty"],
            "qualification": detail.get("qualification", ""),
            "governingStandards": detail.get("governingStandards", ""),
            "primaryDomain": pdom,
            "domains": detail.get("domains", []),
            "valueSplit": detail.get("valueSplit", {}),
            "connectivityZone": detail["connectivityZone"],
            "offlineSyncRequired": detail["connectivityZone"] != "connected_plant",
            "defaultLanguage": (detail.get("languages") or ["Hindi"])[0],
            "supportedLanguages": detail.get("languages") or ["Hindi", "English"],
            "vsiModalities": detail.get("vsiModalities") or [],
            "informationAsymmetry": detail.get("informationAsymmetry", ""),
            "avatar": detail.get("avatar", f"avatars/{pid}_persona.jpg"),
            "thumb": detail.get("thumb", f"avatars/thumbs/{pid}_thumb.jpg"),
            "supervisorHandoffPersonaId": handoff_id,
            "dronaEscalationPersonaId": "P27",
            "b1Workflows": b1_actions,
            "agents": agents,
        })

    manifest = {
        "schemaVersion": "1.0.0",
        "application": "V-SI (Vedanta Super Intelligence)",
        "gcpProject": "v-si-516005",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "domains": reg["domains"],
        "domainOrder": reg["domainOrder"],
        "personaCount": len(manifest_personas),
        "thirdPartyCount": sum(1 for p in manifest_personas if p["isThirdParty"]),
        "internalCount": sum(1 for p in manifest_personas if not p["isThirdParty"]),
        "totalB1Workflows": sum(len(p["b1Workflows"]) for p in manifest_personas),
        "totalAgents": sum(len(p["agents"]) for p in manifest_personas),
        "personas": manifest_personas,
    }

    OUT_MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(
        f"Wrote {OUT_MANIFEST} ({manifest['personaCount']} personas, "
        f"{manifest['totalB1Workflows']} B1 workflows, {manifest['totalAgents']} agents)."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
