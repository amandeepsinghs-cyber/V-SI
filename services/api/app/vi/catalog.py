"""Catalogues the Vi front end shows: verified SOPs, machine schematics (from the asset register) and the systems map.

Only safety-verified SOP lines are listed. Systems that are simulated in this build are labelled so (D59).
"""
from __future__ import annotations

from typing import Any

from app.v2 import api as v2

_COLORS = ["#188038", "#1a73e8", "#fbbc04", "#d93025", "#9334e6", "#12b5cb", "#e37400", "#5f6368"]


def sop_catalog() -> list[dict[str, Any]]:
    k = v2.kb()
    asset_by_demo = {d["demoId"]: d.get("assetId") for d in k["demos"]}
    demo_by_sop = {d.get("sopId"): d["demoId"] for d in k["demos"] if d.get("sopId")}
    out = []
    for sid, s in k["sops"].items():
        if s.get("reviewStatus") != "verified":
            continue
        steps = [ln["text"] for ln in v2._sop_lines_for(s, True)][:8]
        out.append({"sop_id": sid, "title": s.get("title", sid), "category": "Safety-verified SOP",
                    "asset_id": asset_by_demo.get(demo_by_sop.get(sid, ""), "") or "", "default_action": "", "steps": steps})
    return out


def schematic_for(asset_id: str | None) -> dict[str, Any] | None:
    """A simple block schematic built from the asset register's component list (not an engineering drawing)."""
    k = v2.kb()
    asset = k["assets"].get(asset_id or "")
    if not asset:
        return None
    comps = asset.get("components", [])[:8]
    n = max(len(comps), 1)
    cols = 4 if n > 4 else n
    parts = []
    for i, c in enumerate(comps):
        row, col = divmod(i, cols)
        x = (col - (cols - 1) / 2) * 0.8
        y = 0.35 - row * 0.75
        parts.append({"id": c["id"], "label": c["name"], "action": c["id"], "color": _COLORS[i % len(_COLORS)],
                      "pos": [round(x, 2), round(y, 2), 0.56], "size": [0.5, 0.42, 0.2],
                      "instruction": f"{c['name']}" + (f" · part {c['partCode']}" if c.get("partCode") else "")})
    sop_id = next((d.get("sopId") for d in k["demos"] if d.get("assetId") == asset_id), "") or ""
    return {"asset_id": asset["assetId"], "name": asset["name"], "zone": asset.get("zone", ""), "sop_reference": sop_id, "parts": parts}


def schematics() -> dict[str, dict[str, Any]]:
    return {aid: s for aid in v2.kb()["assets"] if (s := schematic_for(aid))}


SYSTEMS: list[dict[str, Any]] = [
    {"mcp_id": "gemini_analyze", "system": "Gemini 4 Argon · Vertex AI", "sub_agent": "vi_agent",
     "tools": ["analyze_photo_video_sound", "answer_question"], "description": "Looks at the photo, video or sound and answers in the worker's language."},
    {"mcp_id": "gemini_live", "system": "Gemini 3.8 Live", "sub_agent": "live_agent",
     "tools": ["live_voice", "check_scene", "search_knowledge", "raise_request"], "description": "Real-time voice conversation in any Indian language."},
    {"mcp_id": "knowledge_base", "system": "Vector Search · vsi-knowledge", "sub_agent": "knowledge_agent",
     "tools": ["search_verified_sops", "search_past_fixes"], "description": "Safety-verified SOP lines and past fixes (Saksham DRONA)."},
    {"mcp_id": "asset_register", "system": "Asset register", "sub_agent": "knowledge_agent",
     "tools": ["identify_machine", "list_parts"], "description": "Machines, components and spare parts. Synthetic demo data."},
    {"mcp_id": "request_log", "system": "Firestore · vsi-ops", "sub_agent": "workflow_agent",
     "tools": ["raise_request", "approve_or_reject", "close_job"], "description": "Requests to the approver, decided live."},
    {"mcp_id": "reports", "system": "Reports", "sub_agent": "workflow_agent",
     "tools": ["work_completion_report", "incident_report", "shift_report"], "description": "Reports written from the request log."},
    {"mcp_id": "site_weather", "system": "GPS + Open-Meteo weather", "sub_agent": "context_agent",
     "tools": ["resolve_site", "current_weather"], "description": "Site from GPS or selection; weather from Open-Meteo, simulated if unreachable."},
    {"mcp_id": "visual_guides", "system": "Gemini 3.1 Flash Image · 3.8 Flash", "sub_agent": "visual_agent",
     "tools": ["3d_view", "illustration", "animated_guide"], "description": "AI-generated 3D view and illustration, grounded in the asset register. Not OEM drawings."},
    {"mcp_id": "sap_simulated", "system": "SAP / SCADA (simulated)", "sub_agent": "workflow_agent",
     "tools": [], "description": "Not connected in this build. Requests stay in the Vi request log."},
]
SUB_AGENTS = [
    {"id": "vi_agent", "label": "Vi agent", "mcps": ["gemini_analyze"]},
    {"id": "live_agent", "label": "Live voice", "mcps": ["gemini_live"]},
    {"id": "knowledge_agent", "label": "Knowledge", "mcps": ["knowledge_base", "asset_register"]},
    {"id": "workflow_agent", "label": "Requests and reports", "mcps": ["request_log", "reports", "sap_simulated"]},
    {"id": "context_agent", "label": "Site context", "mcps": ["site_weather"]},
    {"id": "visual_agent", "label": "Gemini 3.1 Flash Image · 3.8 Flash", "mcps": ["visual_guides"]},
]
AGENT_OF_SYSTEM = {x["system"]: x["sub_agent"] for x in SYSTEMS}
