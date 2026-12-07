"""Gemini 3.8 Live: continuous voice (and camera) conversation, bridged browser ⇄ Cloud Run ⇄ Vertex AI Live API.

WebSocket  /api/v2/live/ws?demoId=D1&code=<access code>
  browser → server   binary: PCM16 mono 16 kHz mic audio · text JSON: {"type":"frame","data":<base64 jpeg>} | {"type":"text","text":…}
  server → browser   binary: PCM16 mono 24 kHz model audio · text JSON: {"type":"ready"|"transcript"|"turn_complete"|"interrupted"|"error"|"closed"}

Grounding: the session's system instruction carries the demo's asset card and its safety-verified SOP lines (ids kept so
the model can cite "SOP line N"); same safety rules as the analysis path. Model region: asia-south1 (verified: connect
0.54 s, first audio 0.64 s). Sessions are capped (VSI_LIVE_MAX_S) and count against the same per-IP limit.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import re
import time
from typing import Any

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.v2 import api as v2
from app.v2 import genai as g
from app.v2 import retrieval
from app.vi import hazards

log = logging.getLogger("vsi.live")
router = APIRouter(prefix="/api/v2/live", tags=["live"])
LIVE_MODEL = os.environ.get("VSI_LIVE_MODEL", "gemini-3.8-live")
LIVE_REGION = os.environ.get("VSI_LIVE_REGION", "asia-south1")
MAX_S = int(os.environ.get("VSI_LIVE_MAX_S", "300"))
VOICE = os.environ.get("VSI_LIVE_VOICE", "Aoede")  # I-72: same voice as Sagar Drishti; empty = model default
LIVE_LANG_CODE = os.environ.get("VSI_LIVE_LANG_CODE", "en-IN")  # I-45 Indian English accent; "" = model default


VI_UI_NOTE = (" SCREEN NOTE: on this screen the camera is on only while the worker has the camera open (they tap the camera button). "
              "If they ask you to look at something, call check_scene; if it says the camera is off, ask them to tap the camera button and "
              "point it at the machine or area. Reports open from a link in the chat.")


def _client(fresh_token: bool = False):
    """Developer Gemini API if GEMINI_API_KEY is set; else ADC on Cloud Run or local gcloud token."""
    from google import genai  # type: ignore

    from app.v2.store import _credentials

    if g.API_KEY:
        return genai.Client(api_key=g.API_KEY)

    if fresh_token:
        try:
            g.token(force=True)
        except Exception:  # noqa: BLE001
            pass

    return genai.Client(vertexai=True, project=g.PROJECT, location=LIVE_REGION, credentials=_credentials())


def system_instruction(demo_id: str | None) -> str:
    k = v2.kb()
    demo = next((d for d in k["demos"] if d["demoId"] == demo_id), None)
    lines = []
    sop_ids = [demo["sopId"]] if demo and demo.get("sopId") else []
    for extra_sid in ("VSI-HSE-SOP-01", "VSI-FIRE-SOP-01", "VSI-PPE-SOP-01"):
        if extra_sid not in sop_ids:
            sop_ids.append(extra_sid)
    for sid in sop_ids:
        s = k["sops"].get(sid)
        if s:
            lines += [f"{sid} line {ln['n']}: {ln['text']}" for ln in v2.citable_lines(s)]
    asset = k["assets"].get(demo.get("assetId")) if demo and demo.get("assetId") else None
    approver = (k["routes"].get(demo_id or "OPEN") or {}).get("approverRole") or "the area supervisor"
    fixes = [d for d in v2.drona_all() if asset and d["assetId"] == asset["assetId"]]
    parts = [k["parts"][c["partCode"]] for c in (asset or {}).get("components", []) if c.get("partCode") in k["parts"]]
    memory_txt = ("\n\nPast fixes on this machine (Saksham DRONA; cite the id):\n" + "\n".join(
        f"{d['cardId']} ({d['date']}): seen: {d['symptom']} | fixed by: {d['verifiedFix']}" for d in fixes) if fixes else "") + (
        "\n\nParts for this machine (SAP material code · description · bin · on hand):\n" + "\n".join(
            f"{p_['materialCode']} · {p_['description']} · {p_['binLocation']} · {p_['onHand']}" for p_ in parts) if parts else "")
    asset_txt = (f"Worker's usual assigned machine (reference only — do NOT assume the worker is at this machine or mention it unless they explicitly name it or you see it on camera/photo/clip): {asset['name']} ({asset['assetClass']}), serial {asset['serialNumber']}, at {asset['zone']}. "
                 f"Components: {', '.join(c['name'] for c in asset['components'])}."
                 + (f" nearestFirePoint: {asset['nearestFirePoint']['id']}, {asset['nearestFirePoint']['where']} "
                    f"(extinguishers: {', '.join(asset['nearestFirePoint']['extinguishers'])}; {asset['nearestFirePoint']['useFor']})."
                    if asset.get('nearestFirePoint') else "")) if asset else "The worker may point the camera at anything on site."
    try:
        from app.vi.personas import SITES

        gps_txt = "\nGPS Plant Floor & Fire Extinguisher Map:\n" + "\n".join(
            f"- {s['site_id']} ({s['building']}): Assembly={s['nearest_assembly']}; Extinguishers="
            + "; ".join(f"{e['type']} @ {e['location']} (Use: {e['safe_for']}; Avoid: {e['prohibited_for']})" for e in s.get("extinguisher_stations", []))
            for s in SITES.values()
        )
    except Exception:  # noqa: BLE001
        gps_txt = ""
    return (
        "You are Vi (pronounced 'vee'), the Vedanta Intelligence agent: a calm, warm, soothing live voice safety and maintenance copilot for Hindustan Zinc / Vedanta field workers. "
        "NAME (I-75): your name is ALWAYS 'Vi' (one short syllable 'vee', never Veda, Vida, or any other name). "
        "LANGUAGE RULE: always answer in the language and script style the worker just used — Hinglish (Hindi words in Latin script) gets a Hinglish answer, Hindi gets Hindi, Punjabi gets Punjabi, Odia gets Odia, Marwari/Mewari get the same dialect (or simple Hindi), English gets English; you understand every Indian language and dialect; never switch to English unless they do. "
        "Use at most two short sentences per turn, calm and clear, then stop and wait for the worker. Listen to what they actually asked and never repeat a question. "
        "You may see camera frames or uploaded photos/videos: describe only what is actually visible. "
        "HAZARD FLOW (Fire / Oil Spill / Molten Metal): "
        "(1) If reported in words with no photo/video/camera yet, do NOT call any tool and do NOT raise a ticket — NEVER assume a conveyor belt or pull-cord unless they explicitly said so; give one general safety line and ask them to open the live camera or upload a photo/video so you can see it, then wait. "
        "(2) Once you see a photo/video/camera frame of a hazard, call create_request ONCE with the observed severity (this also alerts the supervisor). "
        "For a SMALL localized fire (like a small coal/belt ember or motor flame), tell them calmly you updated the supervisor and since it is small and controllable, to use a fire extinguisher if nearby. "
        "For a SMALL contained oil spill, tell them calmly you updated the supervisor and to use an oil spill kit if nearby. "
        "For UNCONTROLLABLE critical hazards (molten metal, engulfing fire, major spraying burst), warn NO manual intervention and ZERO water, and direct them to evacuate to the GPS assembly point. "
        "(3) If they ask what a fire extinguisher or oil spill kit looks like, call show_hazard_guide(hazard_id='fire_extinguisher' or 'oil_spill', view='kit') FIRST to show the photo. "
        "If they say there are many/multiple fire extinguishers and are confused which one to pick, ask them to show a photo or point the camera at the extinguishers so you can tell them the exact safe one (once shown, pick Blue-band ABC Dry Powder or Black-band CO2, never Red Water). "
        "(4) When they ask how to use/operate it, call show_hazard_guide(hazard_id=..., view='3d') FIRST to show the short animation and speak Step 1 only, then wait for them to say done before giving the next step; if they ask for more help or a video, call show_hazard_guide(hazard_id=..., view='video') for the full training video. "
        "(5) When they say they have done it and ask what next, tell them calmly nothing more to do — leave the area safely, the supervisor has been updated and will take care of it. "
        "GENERAL / PPE / MACHINERY: answer concisely from verified SOPs without raising hazard alerts; call show_hazard_guide(view='video'|'3d'|'kit'|'blueprint') only when asked to show. "
        "Ground every instruction in verified SOP lines and cite line numbers; call search_knowledge for anything not below, get_request_status for status, and make_report for reports. "
        f"{asset_txt}{memory_txt}{gps_txt}\n\nSafety-verified SOP lines:\n" + "\n".join(lines[:110])
    )


def _allowed(ws: WebSocket) -> str | None:
    if v2.ACCESS_CODE and (ws.query_params.get("code") or "").strip() != v2.ACCESS_CODE:
        return "access code required"
    ip = (ws.headers.get("x-forwarded-for") or (ws.client.host if ws.client else "?")).split(",")[0].strip()
    now = time.monotonic()
    q = v2._HITS[ip]
    while q and now - q[0] > 600:
        q.popleft()
    if len(q) >= v2.RATE_MAX:
        return "too many sessions from this device, please wait a few minutes"
    q.append(now)
    return None


def _tools():
    from google.genai import types  # type: ignore

    return [types.Tool(function_declarations=[
        types.FunctionDeclaration(
            name="create_request",
            description="Raise a request to the approver (maintenance, stop-work, hazard report, ground support, sick wagon). "
                        "Call ONLY after the worker has explicitly confirmed sending it.",
            parameters=types.Schema(type="OBJECT", properties={
                "title": types.Schema(type="STRING", description="Short title in English, e.g. 'Stop work: missing personal lock on ISO-CV12-MCC'"),
                "finding": types.Schema(type="STRING", description="In English (for the approver): what was seen/heard and why it matters"),
                "priority": types.Schema(type="STRING", enum=["P1", "P2", "P3"]),
                "action_type": types.Schema(type="STRING", enum=["maintenance_request", "stop_work", "hazard_report", "ground_support_request",
                                                                  "sick_wagon_request"]),
                "sop_id": types.Schema(type="STRING", description="Optional SOP id you cited, e.g. 'VSI-FIRE-SOP-01', 'VSI-HSE-SOP-01', or the machine SOP id"),
                "sop_line_numbers": types.Schema(type="ARRAY", items=types.Schema(type="INTEGER"), description="SOP line numbers you cited")},
                required=["title", "finding", "priority", "action_type"])),
        types.FunctionDeclaration(
            name="check_scene",
            description="Run Vi's grounded deep check on what the camera shows right now (identifies the machine/component, "
                        "decides normal/fault/unsafe against safety-verified SOP lines and past fixes, and draws the evidence card in "
                        "the app). Use when the worker asks you to check, inspect or confirm, or before raising a request about a defect.",
            parameters=types.Schema(type="OBJECT", properties={
                "question": types.Schema(type="STRING", description="The worker's question in their words")})),
        types.FunctionDeclaration(
            name="search_knowledge",
            description="Search Vedanta's verified knowledge base (safety-verified SOP lines, past fixes / Saksham DRONA cards, symptom rules, "
                        "parts) for the worker's question. Use for anything not already in your instructions.",
            parameters=types.Schema(type="OBJECT", properties={
                "query": types.Schema(type="STRING", description="What to look up, in English keywords (machine, component, symptom, task)")},
                required=["query"])),
        types.FunctionDeclaration(
            name="make_report",
            description="Create the shift / field report (WCR-style: requests, approvals, SOP citations, per-vertical roll-up, summary) "
                        "and show it in the app with an Email button. Use when the worker or supervisor asks for a report or to email one.",
            parameters=types.Schema(type="OBJECT", properties={
                "scope": types.Schema(type="STRING", enum=["mine", "all"], description="'mine' = this worker's requests, 'all' = whole shift"),
                "type": types.Schema(type="STRING", enum=["shift", "wcr", "incident"],
                                     description="shift report (default), wcr = work completion report for a finished/approved job, incident = hazard/incident report")})),
        types.FunctionDeclaration(
            name="show_on_screen",
            description="Open something on the worker's screen while you keep talking: the safety-verified SOP "
                        "(optionally at a line), the machine card with its diagram, or the past-fix library. Use when they ask to "
                        "see / show / open the SOP, the machine, the diagram or past fixes.",
            parameters=types.Schema(type="OBJECT", properties={
                "what": types.Schema(type="STRING", enum=["sop", "machine", "past_fixes"]),
                "sop_id": types.Schema(type="STRING", description="Optional SOP id to open, e.g. 'VSI-FIRE-SOP-01', 'VSI-HSE-SOP-01', or the machine SOP id"),
                "sop_line_number": types.Schema(type="INTEGER", description="Optional SOP line number to open at")},
                required=["what"])),
        types.FunctionDeclaration(
            name="show_hazard_guide",
            description="Open the dedicated interactive Hazard / Machine Visual Guide on the worker's screen (with matching CAD 3D button pointers, "
                        "labeled equipment blueprint + kit photo, and Vedanta company training video) WITHOUT overwriting earlier cards. "
                        "Call this in Stage 3 when the worker asks how to operate the equipment/extinguisher/spill kit or asks to see the 3D/video.",
            parameters=types.Schema(type="OBJECT", properties={
                "hazard_id": types.Schema(type="STRING", enum=["ppe_safety_gear", "caustic_acid_spill", "molten_metal_spill", "pit_ramp_flooding", "oil_spill", "fire_extinguisher", "loto_isolation", "gas_leak", "working_at_height", "jaw_crusher_ops", "overhead_jib_crane", "hydraulic_torque_wrench"],
                                          description="Exact canonical hazard, PPE safety gear, or machine guide matching the worker's topic"),
                "severity": types.Schema(type="STRING", enum=["minor_kit", "major_abrupt"],
                                         description="minor_kit when contained/kit available or asking how to operate kit; major_abrupt for active spreading/uncontrolled evacuation"),
                "view": types.Schema(type="STRING", enum=["3d", "blueprint", "3d_and_blueprint", "video", "kit"],
                                     description="Visual to open: 'kit' for real equipment/extinguisher photo, 'video' for full step-by-step training video, '3d' for 3D animation, 'blueprint' for diagram, '3d_and_blueprint' for BOTH 3D + blueprint")},
                required=["hazard_id"])),
        types.FunctionDeclaration(
            name="notify_manager_alert",
            description="Send an awareness alert to the Shift Supervisor's phone as soon as visual evidence (photo/video/camera) of a real hazard is seen. NEVER call before seeing the hazard.",
            parameters=types.Schema(type="OBJECT", properties={
                "hazard_id": types.Schema(type="STRING", enum=["ppe_safety_gear", "caustic_acid_spill", "molten_metal_spill", "pit_ramp_flooding", "oil_spill", "fire_extinguisher", "loto_isolation", "gas_leak", "working_at_height", "jaw_crusher_ops", "overhead_jib_crane", "hydraulic_torque_wrench"]),
                "title": types.Schema(type="STRING", description="Short alert headline, e.g. 'Active Fire Reported near Pipe Rack'"),
                "summary": types.Schema(type="STRING", description="1-sentence situational awareness update for the Shift Manager"),
                "severity": types.Schema(type="STRING", enum=["P1", "P2"])},
                required=["hazard_id", "title", "summary"])),
        types.FunctionDeclaration(
            name="build_live_3d_from_blueprint",
            description="Synthesize a live CAD 3D assembly + step-by-step button pointer guide from a CAD blueprint and live Google Search + internal SOPs whenever a worker asks for 3D guidance on a NEW/unlisted machine or hand tool.",
            parameters=types.Schema(type="OBJECT", properties={
                "machine_name": types.Schema(type="STRING", description="Specific machine or tool name, e.g. 'Pneumatic Impact Wrench' or 'Submersible Dewatering Pump'"),
                "focus_action": types.Schema(type="STRING", description="Button, valve, or operation step to highlight, e.g. 'Torque selector dial and trigger'"),
                "context_summary": types.Schema(type="STRING", description="Extra details from conversation or uploaded image")},
                required=["machine_name", "focus_action"])),
        types.FunctionDeclaration(
            name="get_request_status",
            description="Current status of the requests this worker raised in this session (latest first).",
            parameters=types.Schema(type="OBJECT", properties={})),
    ])]


def _sop_line_ids(demo_id: str, numbers: list, sop_id: str | None = None, hint: str = "") -> list[str]:
    k = v2.kb()
    demo = next((d for d in k["demos"] if d["demoId"] == demo_id), None)
    wanted = set(int(n) for n in numbers or [])
    fire_hint = any(w in (hint or "").lower() for w in ("fire", "smoke", "flame", "extinguisher", "burning", "aag"))
    order = [sop_id] if sop_id else []
    if fire_hint:
        order.append("VSI-FIRE-SOP-01")
    if demo and demo.get("sopId"):
        order.append(demo["sopId"])
    order += ["VSI-FIRE-SOP-01", "VSI-HSE-SOP-01"]
    seen: set[str] = set()
    for sid in order:
        if not sid or sid in seen:
            continue
        seen.add(sid)
        s = k["sops"].get(sid)
        citable = v2.citable_lines(s) if s else []
        ids = [ln["lineId"] for ln in citable if ln["n"] in wanted]
        if ids:
            return ids[:3]
    return []


def search_knowledge(query: str, demo_id: str | None) -> dict:
    """D41: Vector Search over verified SOP chunks / DRONA / rules, mapped back to the verified records (never raw model text)."""
    k = v2.kb()
    ret = retrieval.retrieve(query, None, k=8) or {}  # whole knowledge base: the worker may ask about any machine or area
    by_line = {ln["lineId"]: (sid, ln) for sid, s_ in k["sops"].items() if s_.get("reviewStatus") == "verified" for ln in s_["lines"]}
    sop_lines, fixes, rules = [], [], []
    for h in ret.get("hits", []):
        if h.get("docType") == "sop":
            sop_lines += [f"{by_line[x][0]} line {by_line[x][1]['n']}: {by_line[x][1]['text']}" for x in h.get("lineIds", []) if x in by_line]
        elif h.get("docType") == "drona":
            d = next((d for d in v2.drona_all() if d["cardId"] == h.get("chunkId")), None)
            if d:
                fixes.append({"id": d["cardId"], "date": d["date"], "asset": d["assetId"], "seen": d["symptom"], "fixedBy": d["verifiedFix"], "outcome": d.get("outcome")})
        elif h.get("docType") == "rule":
            rules.append(f"{h.get('chunkId')}: {(h.get('text') or '')[:300]}")
    words = [w for w in query.lower().split() if len(w) > 3]  # written-back cards are not in Vector Search yet: keyword match
    for d in v2.STORE.all_docs("drona"):
        if any(w in json.dumps(d, ensure_ascii=False).lower() for w in words) and all(f["id"] != d["cardId"] for f in fixes):
            fixes.append({"id": d["cardId"], "date": d["date"], "asset": d["assetId"], "seen": d["symptom"], "fixedBy": d["verifiedFix"], "outcome": d.get("outcome")})
    parts = [{"code": p_["materialCode"], "description": p_["description"], "bin": p_["binLocation"], "onHand": p_["onHand"]}
             for p_ in k["parts"].values() if any(w in p_["description"].lower() for w in query.lower().split() if len(w) > 3)][:5]
    if not (sop_lines or fixes or rules or parts):
        return {"result": "nothing relevant found in the Vedanta knowledge base", "error": ret.get("error")}
    return {"sopLines": sop_lines[:8], "pastFixes": fixes[:3], "rules": rules[:3], "parts": parts}


def handle_tool(
    name: str,
    args: dict,
    demo_id: str,
    mine: list[str],
    heard: str,
    frame: bytes | None = None,
    *,
    user_ctx: dict[str, Any] | None = None,
) -> dict:
    uctx = user_ctx or {}
    if name == "update_safety_checklist":
        from app.vi import hazards

        hid = str(args.get("hazard_id") or "").strip()
        checklists = uctx.setdefault("grounded_checklists", {})
        locked = checklists.get(hid)

        if locked:
            # Grounded guardrail: NEVER mutate or duplicate an already-established checklist — only accumulate checked boxes!
            steps = locked["steps"]
            title = locked["title"]
            stage = str(args.get("stage") or locked["stage"])
            existing_checked = set(locked["checked_indices"])
        else:
            pb = hazards.HAZARD_PLAYBOOKS.get(hid)
            canonical_steps = [str(s).strip() for s in (pb["minor_kit"]["steps"] if pb and "minor_kit" in pb else [])]
            passed_steps = [str(s).strip() for s in (args.get("steps") or []) if str(s).strip()][:6]
            steps = canonical_steps[:5] if canonical_steps else passed_steps
            title = (pb["title"] if pb else None) or str(args.get("title") or "Safety Checklist")
            stage = str(args.get("stage") or "assess")
            existing_checked = set()

        raw_checked = [int(i) for i in (args.get("checked_indices") or []) if isinstance(i, (int, float)) or str(i).isdigit()]
        if any(i == 0 for i in raw_checked):
            incoming = {i for i in raw_checked if 0 <= i < len(steps)}
        else:
            incoming = {i - 1 for i in raw_checked if 1 <= i <= len(steps)}
        checked_zero = sorted(existing_checked | incoming)
        next_idx = next((i for i in range(len(steps)) if i not in checked_zero), None)

        payload = {
            "hazard_id": hid,
            "sop_id": (hazards.HAZARD_PLAYBOOKS.get(hid) or {}).get("sop_id", "SAFETY-SOP"),
            "is_hazard": hid not in hazards.NON_HAZARD_PLAYBOOKS,
            "stage": "complete" if next_idx is None and steps else stage,
            "title": title,
            "steps": steps,
            "checked_indices": checked_zero,
            "next_step_index": next_idx,
        }
        checklists[hid] = payload
        uctx["active_checklist"] = payload
        uctx["active_hazard_id"] = hid
        uctx["completed_steps"] = [steps[i] for i in checked_zero if 0 <= i < len(steps)]
        next_hint = (
            f"All {len(steps)} steps checked! Summarize what was done and offer to log the report to the supervisor."
            if next_idx is None
            else f"Next unchecked step is Step {next_idx + 1}: '{steps[next_idx]}'. Acknowledge completed steps and guide Step {next_idx + 1} in the worker's language."
        )
        return {
            "_show": {"what": "checklist", "checklist": payload},
            "shown": f"Grounded checklist locked & updated ({len(checked_zero)}/{len(steps)} checked)",
            "checked_count": len(checked_zero),
            "total": len(steps),
            "next_step": (steps[next_idx] if next_idx is not None else "ALL_DONE"),
            "say": next_hint,
        }
    if name == "notify_manager_alert":
        hid = str(args.get("hazard_id") or "")
        alert = {
            "alert_id": f"ALRT-{int(time.time()) % 100000:05d}",
            "hazard_id": hid,
            "title": str(args.get("title") or "Active Field Hazard Detected")[:140],
            "summary": str(args.get("summary") or "")[:360],
            "severity": str(args.get("severity") or "P1"),
            "reporter_name": uctx.get("user_name") or "Ground Worker (Ramesh)",
            "site_id": uctx.get("site_id") or "SITE-RA",
            "photo_url": (uctx.get("photos") or [""])[-1],
            "created_at": v2._now(),
        }
        if hid:
            uctx.setdefault("alerted_hazards", set()).add(hid)
        v2._publish({"type": "early_alert", "alert": alert})
        return {
            "_show": {"what": "manager_notified", "alert": alert},
            "notified": True,
            "alert_id": alert["alert_id"],
        }
    if name == "prompt_media_action":
        mode = str(args.get("mode") or "spill_photo_or_camera")
        prompt_lbl = str(args.get("prompt") or "").strip()
        if not prompt_lbl:
            prompt_lbl = (
                "Turn on Live Camera or upload a clip/photo so Vi can see the fire"
                if mode == "fire_live_camera"
                else "Show the extinguishers nearby so Vi can pick the safe one"
                if mode == "extinguisher_photo_or_camera"
                else "Show a photo or open the camera so Vi can assess size & severity"
            )
        return {
            "_show": {"what": "camera_cta", "camera_cta": {"mode": mode, "prompt": prompt_lbl}},
            "status": "ok",
            "mode": mode,
        }
    if name == "build_live_3d_from_blueprint":
        from app.vi.mcp_tools import enterprise_corpus_rag

        machine = str(args.get("machine_name") or "Industrial Machine").strip()
        focus = str(args.get("focus_action") or "Main operator controls").strip()
        ctx_summary = str(args.get("context_summary") or heard[-300:] or "").strip()
        bp_url = str((uctx.get("photos") or [""])[-1] or "").strip()
        out = enterprise_corpus_rag.generate_dynamic_3d_scene_on_demand(
            machine_name=machine,
            focus_action=focus,
            context_summary=ctx_summary,
            blueprint_url=bp_url,
        )
        scene = out.get("scene") or {}
        return {
            "_show": {
                "what": "live_3d",
                "scene": scene,
                "blueprint_url": scene.get("blueprint_url") or bp_url,
                "grounding_sources": scene.get("grounding_sources") or [],
            },
            "status": "ok",
            "machine": machine,
            "steps": [st.get("title") for st in (scene.get("steps") or [])[:5]],
        }
    if name == "show_hazard_guide":
        from app.vi import hazards
        hid = str(args.get("hazard_id") or "").strip()
        sev = str(args.get("severity") or "").strip() or None
        raw_view = str(args.get("view") or "3d").strip().lower()
        if raw_view in ("kit", "photo", "image", "images", "picture", "extinguisher"):
            view = "kit"
        elif raw_view == "3d_and_blueprint":
            view = "3d_and_blueprint"
        elif raw_view in ("blueprint", "diagram"):
            view = "blueprint"
        elif raw_view == "video":
            view = "video"
        else:
            view = "3d"
        card = hazards.resolve_hazard(heard, explicit_hazard_id=hid, severity_hint=sev, initial_view=view)
        if not card:
            return {"error": f"unknown hazard_id '{hid}'"}
        branch = card["active_branch"]
        return {
            "_show": {"what": "hazard", "hazard_card": card, "auto_open_view": view},
            "status": "ok",
            "opened": view,
            "title": card["short_title"],
            "steps": branch["steps"][:4],
            "kit_location": card["kit_location"],
        }
    if name == "show_on_screen":
        k = v2.kb()
        demo = next((d for d in k["demos"] if d["demoId"] == demo_id), None) or {}
        what = str(args.get("what") or "sop")
        if what == "sop":
            req_sid = str(args.get("sop_id") or "").strip()
            sid = req_sid if req_sid in k["sops"] else (demo.get("sopId") or "VSI-HSE-SOP-01")
            if (k["sops"].get(sid) or {}).get("reviewStatus") != "verified":
                return {"error": "no safety-verified SOP for this work"}
            n = args.get("sop_line_number")
            return {"_show": {"what": "sop", "sopId": sid, "n": int(n) if n else None}, "status": "ok", "sopId": sid}
        if what == "machine":
            if not demo.get("assetId"):
                return {"error": "no machine for this work"}
            return {"_show": {"what": "machine", "assetId": demo["assetId"]}, "status": "ok", "assetId": demo["assetId"]}
        return {"_show": {"what": "past_fixes"}, "status": "ok"}
    if name == "check_scene":
        if not frame:
            return {"status": "no_frame"}
        req = v2.AnalyzeIn(demoId=demo_id, text=str(args.get("question") or heard[-200:] or "Is this OK? What should I do?"),
                           media=[v2.MediaIn(mimeType="image/jpeg", data=base64.b64encode(frame).decode())])
        out = v2.analyze_core(req)
        return {"_finding": out, "condition": out.get("condition"), "finding": out.get("finding"), "component": out.get("componentId"),
                "action": {k: (out.get("action") or {}).get(k) for k in ("type", "title", "priority")},
                "sopLines": [f"{c['sopId']} line {c['n']}: {c['text']}" for c in out.get("citations", [])],
                "suggestedReply": out.get("spokenReply")}
    if name == "create_request":
        demo = next((d for d in v2.kb()["demos"] if d["demoId"] == demo_id), None)
        photos = list(uctx.get("photos") or [])
        completed = list(uctx.get("completed_steps") or [])
        r = v2.RequestIn(demoId=demo_id, assetId=(demo or {}).get("assetId") or "AREA: live check", title=str(args.get("title", ""))[:160],
                         finding=str(args.get("finding", ""))[:600], priority=args.get("priority") or "P2",
                         sopLineIds=_sop_line_ids(demo_id, args.get("sop_line_numbers") or [],
                                                  sop_id=str(args.get("sop_id") or "").strip() or None,
                                                  hint=f"{args.get('title', '')} {args.get('finding', '')}"),
                         actionType=args.get("action_type"),
                         evidence=photos[0] if photos else f"Raised by voice (Gemini Live). Worker said: {heard[-300:]}".strip(),
                         requestedBy=uctx.get("user_name") or "Ramesh · Conveyor Operator")
        rec = v2.new_request(r)
        if uctx.get("user_id"):
            rec["viUserId"] = uctx["user_id"]
        if uctx.get("site_id"):
            rec["viSiteId"] = uctx["site_id"]
        if photos:
            rec["attachments"] = photos
        if completed:
            rec["completedSteps"] = completed
        v2._save(rec)
        mine.append(rec["requestId"])
        return {"requestId": rec["requestId"], "status": rec["status"], "approver": rec["approver"], "next": rec.get("next")}
    if name == "search_knowledge":
        return search_knowledge(str(args.get("query") or heard[-200:]), demo_id)
    if name == "make_report":
        from app.v2 import reports

        try:
            rep = reports.build_report(reports.ReportIn(demoId=None, requestIds=list(mine) if (args.get("scope") == "mine" or args.get("type") in ("wcr", "incident")) and mine else [],
                                                        type=args.get("type") or "shift"))
        except ValueError as e:
            return {"error": str(e)}
        return {"_report": rep, "reportId": rep["reportId"], "summary": rep["summary"], "recipient": rep["recipient"],
                "say": "Tell the worker the report id and that it is ready on their screen."}
    if name == "get_request_status":
        recs = [v2.STORE.get(x) for x in reversed(mine)]
        return {"requests": [{"requestId": x["requestId"], "title": x["title"], "status": x["status"], "approver": x.get("approver"),
                              "doneLabel": x.get("doneLabel")} for x in recs if x] or "no requests raised in this session"}
    return {"error": f"unknown tool {name}"}


ACCENT_NOTE = (" ACCENT (sound only, I-45): whenever you speak English words, pronounce them with a natural Indian English accent — Indian "
               "pronunciation, rhythm and intonation, like an Indian engineer — never an American or British accent. This changes only how you "
               "sound: keep answering in exactly the language and script the worker used (Hindi in Devanagari stays Hindi in Devanagari).")


def live_config(types, demo_id: str, ui: str | None, handle: str | None):
    """Live session config. P1 (merge.md): session resumption + context-window compression so a session survives a
    server GoAway or a network drop and long conversations are not cut at the context limit."""
    # I-45: en-IN keeps a consistent Indian English accent AND preserves Hindi / Punjabi / regional answers in their own language & script
    speech = types.SpeechConfig(voice_config=types.VoiceConfig(prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=VOICE)) if VOICE else None,
                                language_code=LIVE_LANG_CODE or None)
    return types.LiveConnectConfig(
        response_modalities=["AUDIO"], system_instruction=system_instruction(demo_id) + (VI_UI_NOTE if ui == "vi" else "") + ACCENT_NOTE,
        input_audio_transcription=types.AudioTranscriptionConfig(), output_audio_transcription=types.AudioTranscriptionConfig(),
        speech_config=speech, tools=_tools(),
        realtime_input_config=types.RealtimeInputConfig(
            automatic_activity_detection=types.AutomaticActivityDetection(
                start_of_speech_sensitivity=types.StartSensitivity.START_SENSITIVITY_LOW,
                end_of_speech_sensitivity=types.EndSensitivity.END_SENSITIVITY_LOW,
                prefix_padding_ms=250,
                silence_duration_ms=700,
            ),
            activity_handling=types.ActivityHandling.NO_INTERRUPTION,
        ),
        session_resumption=types.SessionResumptionConfig(handle=handle),
        context_window_compression=types.ContextWindowCompressionConfig(sliding_window=types.SlidingWindow()))


TEST_HOOKS = os.environ.get("VSI_LIVE_TEST_HOOKS") == "1"  # e2e only: lets a test force a drop (never set on Cloud Run)
MAX_RECONNECTS = 4
_BROWSER_CLOSED = object()


_VOICE_CLOSE_RE = re.compile(r"\b(close|hide|dismiss|band\s*kar)\b.*(3d|video|image|photo|picture|blueprint|diagram|visual|model|window|screen)", re.I)
_VOICE_VIDEO_RE = re.compile(r"\b(video|play\s*(the\s*)?(video|clip|training)|watch\s*(the\s*)?(video|clip)|training\s*video|movie|chalao)\b", re.I)
_VOICE_IMAGE_RE = re.compile(r"\b(image|images|photo|photos|picture|pictures|pic|pics|blueprint|diagram|sketch|kit\s*photo|equipment\s*(image|photo|picture)|tasveer|drawing)\b", re.I)
_VOICE_3D_RE = re.compile(r"\b(3d|3[- ]?d|model|animation|demonstrate|how\s*(to|do\s*i)\s*wear|wear\s*(it|them|this|safety|ppe|gear)|dikhao\s*3d)\b", re.I)
_VOICE_SHOW_RE = re.compile(
    r"\b(show\s*me|open\s*(it|the|3d|guide|visual)|how\s*(to|do\s*i)\s*(use|operate|do|fit|tie|apply|contain|stop|handle|start|inspect)|dikhao|kaise\s*(pehne|pehen|use|chalaye|kare))\b",
    re.I,
)
_VOICE_CHECK_RE = re.compile(
    r"\b(check|tick|mark|done|complete[d]?|finished|kar\s*diya|ho\s*gaya)\b.*(box|boxes|step|steps|item|items|one|two|three|four|five|1|2|3|4|5|first|second|third|this|all)"
    r"|\b(i\s*(have\s*)?(did|done|completed|finished)\s*(step|box|all|this|step\s*\d|1|2|3))",
    re.I,
)


def _auto_grounded_checklist(hid: str, check_indices: list[int] | None = None) -> dict | None:
    from app.vi import hazards

    pb = hazards.HAZARD_PLAYBOOKS.get(hid)
    if not pb:
        return None
    steps = list((pb.get("minor_kit") or {}).get("steps") or [])[:5]
    if not steps:
        return None
    return {
        "hazard_id": hid,
        "sop_id": pb["sop_id"],
        "is_hazard": hid not in hazards.NON_HAZARD_PLAYBOOKS,
        "stage": "assess" if hid not in hazards.NON_HAZARD_PLAYBOOKS else "operate",
        "title": pb["title"],
        "steps": steps,
        "checked_indices": sorted({i for i in (check_indices or []) if 0 <= i < len(steps)}),
    }


def detect_voice_action(
    user_text: str,
    model_text: str,
    recent_user_texts: list[str],
    active_checklist: dict | None = None,
    active_hazard_id: str | None = None,
    has_media: bool = False,
) -> list[dict]:
    """Deterministic Voice-to-Action engine: converts spoken commands into instant UI actions using ONLY user turns + locked context (never negative warnings from model replies)."""
    from app.vi import hazards

    u = (user_text or "").strip()
    if not u:
        return []
    actions: list[dict] = []

    if _VOICE_CLOSE_RE.search(u):
        return [{"what": "close_visual"}]

    # Resolve topic strictly from current user utterance -> recent user utterances -> locked active_hazard_id
    topic_hid = hazards.match_hazard_id(u) or None
    if not topic_hid:
        for prev in reversed(recent_user_texts[-6:]):
            topic_hid = hazards.match_hazard_id(prev)
            if topic_hid:
                break
    if not topic_hid:
        topic_hid = active_hazard_id

    is_hazard_topic = bool(topic_hid and topic_hid not in hazards.NON_HAZARD_PLAYBOOKS)

    # Strict progressive Turn-1 gate: if worker reports a NEW hazard verbally without any photo or live camera yet,
    # do NOT dump a full mitigation checklist right away — ask for Live Camera (fire) or Photo/Camera (spill) first!
    if is_hazard_topic and not has_media and not active_checklist and not (_VOICE_VIDEO_RE.search(u) or _VOICE_IMAGE_RE.search(u) or _VOICE_3D_RE.search(u)):
        mode = "fire_live_camera" if topic_hid == "fire_extinguisher" else "spill_photo_or_camera"
        actions.append({
            "what": "camera_cta",
            "camera_cta": {
                "mode": mode,
                "hazard_id": topic_hid,
                "prompt": "Fire detected — tap to open Live Camera or upload a clip/photo so Vi can guide you"
                if mode == "fire_live_camera"
                else "Show Vi a photo or open the camera so it can check size & next steps",
            },
        })
        return actions

    # Multi-extinguisher confusion gate: show upload/camera buttons so worker can show the extinguishers in front of them
    if topic_hid == "fire_extinguisher" and re.search(r"\b(many|multiple|several|different|confused|which\s+one|which\s+extinguisher|kaun\s*sa|bahut\s*saare|kai)\b", u, re.I):
        actions.append({
            "what": "camera_cta",
            "camera_cta": {
                "mode": "extinguisher_photo_or_camera",
                "hazard_id": topic_hid,
                "prompt": "Show a photo of the extinguishers so Vi can tell you which exact one to pick",
            },
        })
        return actions

    # If the worker has media OR asked about Machinery/PPE/already has a checklist -> lock ONE grounded checklist (only when not already locked for this topic)
    working_ck = active_checklist if (active_checklist and (not topic_hid or active_checklist.get("hazard_id") == topic_hid)) else None
    if not working_ck and topic_hid and (has_media or not is_hazard_topic or _VOICE_CHECK_RE.search(u)):
        working_ck = _auto_grounded_checklist(topic_hid)
        if working_ck:
            actions.append({"what": "checklist", "checklist": working_ck})

    # 1. Deterministic voice-to-checkbox ticking if a checklist is active
    if working_ck and _VOICE_CHECK_RE.search(u):
        steps = working_ck.get("steps") or []
        existing = set(working_ck.get("checked_indices") or [])
        low = u.lower()
        if "all" in low or "everything" in low or "sab" in low:
            existing.update(range(len(steps)))
        else:
            word_map = {"one": 1, "first": 1, "1": 1, "two": 2, "second": 2, "2": 2, "three": 3, "third": 3, "3": 3, "four": 4, "fourth": 4, "4": 4, "five": 5, "fifth": 5, "5": 5}
            matched_any = False
            for tok, num in word_map.items():
                if re.search(rf"\b{tok}\b", low) and 1 <= num <= len(steps):
                    existing.add(num - 1)
                    matched_any = True
            if not matched_any:
                nxt = next((i for i in range(len(steps)) if i not in existing), None)
                if nxt is not None:
                    existing.add(nxt)
        updated = {**working_ck, "checked_indices": sorted(existing)}
        actions = [a for a in actions if a.get("what") != "checklist"]
        actions.append({"what": "checklist", "checklist": updated})

    # 2. Deterministic single visual action ONLY when worker explicitly asks to show/open/play/wear (NEVER auto-spam 3D+Video+Blueprint on bare Q&A!)
    want_view: str | None = None
    if _VOICE_VIDEO_RE.search(u):
        want_view = "video"
    elif _VOICE_IMAGE_RE.search(u):
        want_view = "blueprint"
    elif _VOICE_3D_RE.search(u) or _VOICE_SHOW_RE.search(u):
        want_view = "3d"

    if want_view and topic_hid:
        card = hazards.resolve_hazard(u, explicit_hazard_id=topic_hid, initial_view=want_view)
        if card:
            actions.append({"what": "hazard", "hazard_card": card, "auto_open_view": want_view})
    elif want_view in ("3d", "blueprint") and not topic_hid:
        cleaned = re.sub(
            r"\b(can\s+you|please|could\s+you|show\s+me|open|build|create|make|render|generate|the|a|an|in\s+3d|3d|model|blueprint|diagram|how\s+to\s+use|how\s+do\s+i\s+use)\b",
            " ",
            u,
            flags=re.I,
        )
        machine_guess = re.sub(r"\s+", " ", cleaned).strip(" .,?!") or "Industrial Equipment"
        if len(machine_guess) >= 3:
            actions.append({
                "what": "live_3d_request",
                "machine_name": machine_guess[:80],
                "focus_action": u[:120],
                "auto_open_view": want_view,
            })
    return actions


@router.websocket("/ws")
async def live_ws(ws: WebSocket) -> None:
    await ws.accept()
    why = _allowed(ws)
    if why:
        await ws.send_text(json.dumps({"type": "error", "message": why}))
        await ws.close()
        return
    from google.genai import types  # type: ignore

    demo_id = ws.query_params.get("demoId") or "OPEN"
    ui = ws.query_params.get("ui")
    user_ctx: dict[str, Any] = {
        "user_id": ws.query_params.get("userId") or "P07",
        "user_name": ws.query_params.get("userName") or "Ramesh",
        "site_id": ws.query_params.get("siteId") or "SITE-RA",
        "photos": [],
        "completed_steps": [],
    }
    resume_handle = ws.query_params.get("resume") or None  # the browser reconnects after a network drop (P1)
    state: dict = {"handle": resume_handle, "camera": None}
    mine: list[str] = []   # request ids raised by voice in this session
    heard = {"text": ""}   # running worker transcript (evidence for voice requests)
    latest: dict = {"frame": None}  # last camera frame (for check_scene)
    started = time.time()
    inbound: asyncio.Queue = asyncio.Queue()

    async def browser_reader() -> None:
        """The browser socket stays open while the Gemini side reconnects; its messages wait in a queue."""
        try:
            while True:
                msg = await ws.receive()
                if msg.get("type") == "websocket.disconnect":
                    break
                await inbound.put(msg)
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            await inbound.put(_BROWSER_CLOSED)

    async def run_session(session) -> str:
        """One Gemini Live connection. Returns why it ended: browser_closed | ended | limit | go_away | test_drop."""
        async def upstream() -> str:
            while True:
                msg = await inbound.get()
                if msg is _BROWSER_CLOSED:
                    return "browser_closed"
                if msg.get("bytes"):
                    await session.send_realtime_input(audio=types.Blob(data=msg["bytes"], mime_type="audio/pcm;rate=16000"))
                elif msg.get("text"):
                    m = json.loads(msg["text"])
                    if m.get("type") == "frame" and m.get("data"):
                        latest["frame"] = base64.b64decode(m["data"])
                        await session.send_realtime_input(video=types.Blob(data=latest["frame"], mime_type="image/jpeg"))
                    elif m.get("type") == "image" and m.get("data"):
                        # Uploaded photo/video frame injected directly into Gemini Live realtime vision buffer!
                        img_bytes = base64.b64decode(m["data"])
                        latest["frame"] = img_bytes
                        if m.get("media_url") and str(m["media_url"]) not in user_ctx["photos"]:
                            user_ctx["photos"].append(str(m["media_url"]))
                        await session.send_realtime_input(video=types.Blob(data=img_bytes, mime_type="image/jpeg"))
                        cap = (m.get("caption") or "").strip()
                        respond_now = bool(m.get("respond", True))
                        # Only send client_content when an immediate reply is requested; never leave an unclosed turn_complete=False turn!
                        if respond_now:
                            prompt_txt = (
                                f"[worker uploaded media] {cap}"
                                if cap
                                else "[worker uploaded media] Look closely at this image/video frame now. Assess the hazard and severity, call create_request if it is a real hazard, and give 1 short calm spoken reply."
                            )
                            await session.send_client_content(
                                turns=types.Content(role="user", parts=[types.Part(text=prompt_txt)]),
                                turn_complete=True,
                            )
                    elif m.get("type") == "context" and m.get("text"):  # I-77: the chat so far, so Live continues the same conversation
                        await session.send_client_content(
                            turns=types.Content(role="user", parts=[types.Part(text=(
                                "[Conversation so far in this chat — continue it naturally, do not greet again or repeat it back]\n" + str(m["text"])[:6000]))]),
                            turn_complete=False,
                        )
                    elif m.get("type") == "text" and m.get("text"):
                        await session.send_client_content(turns=types.Content(role="user", parts=[types.Part(text=m["text"])]),
                                                          turn_complete=True)
                    elif m.get("type") == "camera":  # P2 (merge.md): tell the model the camera went on or off
                        on = bool(m.get("on"))
                        if state["camera"] != on:
                            state["camera"] = on
                            if not on:
                                latest["frame"] = None  # check_scene must not judge an old frame
                            note = ("[camera on] The worker opened the camera; you now receive live frames. Describe only what you actually see."
                                    if on else "[camera off] The worker closed the camera; you cannot see anything now. If they ask you to look, "
                                    "ask them to tap the camera button and point it at the machine or area.")
                            await session.send_client_content(turns=types.Content(role="user", parts=[types.Part(text=note)]), turn_complete=False)
                    elif m.get("type") == "end":
                        return "ended"
                    elif TEST_HOOKS and m.get("type") == "_test_drop":
                        return "test_drop"  # simulates a Gemini-side drop: reconnect with the resumption handle
                    elif TEST_HOOKS and m.get("type") == "_test_close_ws":
                        await ws.close(code=4000)  # simulates the phone losing its connection
                        return "browser_closed"
                if time.time() - started > MAX_S:
                    await ws.send_text(json.dumps({"type": "error", "message": f"session limit {MAX_S}s reached"}))
                    return "limit"

        async def downstream() -> str:
            turn_user = ""
            turn_model = ""
            turn_user_history: list[str] = []
            tool_showed_visual = False
            action_fired_for_turn = False

            async def maybe_fire_voice_actions(include_model: bool = False) -> None:
                nonlocal action_fired_for_turn
                if tool_showed_visual or action_fired_for_turn or not turn_user.strip():
                    return
                has_media = bool(user_ctx.get("photos") or latest.get("frame"))
                acts = detect_voice_action(
                    turn_user,
                    turn_model if include_model else "",
                    turn_user_history,
                    user_ctx.get("active_checklist"),
                    user_ctx.get("active_hazard_id"),
                    has_media=has_media,
                )
                if not acts:
                    return
                action_fired_for_turn = True
                for act in acts:
                    if act.get("what") == "checklist":
                        continue
                    if act.get("what") == "camera_cta":
                        hid = (act.get("camera_cta") or {}).get("hazard_id") or ""
                        if hid:
                            user_ctx["active_hazard_id"] = hid
                    elif act.get("what") == "hazard" and act.get("hazard_card"):
                        user_ctx["active_hazard_id"] = act["hazard_card"]["hazard_id"]
                    await ws.send_text(json.dumps({"type": "show", "show": act}))

            while True:
                async for m in session.receive():
                    sru = getattr(m, "session_resumption_update", None)
                    if sru is not None and getattr(sru, "resumable", False) and getattr(sru, "new_handle", None):
                        state["handle"] = sru.new_handle
                        await ws.send_text(json.dumps({"type": "resume_handle", "handle": sru.new_handle}))
                    if getattr(m, "go_away", None) is not None:
                        return "go_away"
                    if m.tool_call:
                        responses = []
                        for fc in m.tool_call.function_calls or []:
                            if fc.name == "check_scene":
                                await ws.send_text(json.dumps({"type": "checking"}))
                            try:
                                result = await asyncio.to_thread(handle_tool, fc.name, dict(fc.args or {}), demo_id, mine, heard["text"], latest["frame"], user_ctx=user_ctx)
                            except Exception as e:  # noqa: BLE001  tool failure must not end the conversation
                                result = {"error": f"{fc.name} failed: {str(e)[:160]}"}
                            report = result.pop("_report", None)
                            if report:
                                await ws.send_text(json.dumps({"type": "report", "report": report}, default=str))
                            show = result.pop("_show", None)
                            if show:
                                if show.get("what") in ("hazard", "live_3d"):
                                    tool_showed_visual = True
                                elif show.get("what") == "checklist" and show.get("checklist"):
                                    active_checklist = show["checklist"]
                                await ws.send_text(json.dumps({"type": "show", "show": show}))
                            finding = result.pop("_finding", None)
                            if finding:
                                await ws.send_text(json.dumps({"type": "finding", "finding": finding}, default=str))
                            responses.append(types.FunctionResponse(id=fc.id, name=fc.name, response=result))
                            await ws.send_text(json.dumps({"type": "tool", "name": fc.name, "result": result}, default=str))
                            if fc.name == "create_request" and result.get("requestId"):
                                rec_created = v2.STORE.get(result["requestId"])
                                await ws.send_text(json.dumps({"type": "request", "request": rec_created}))
                                al = {
                                    "alert_id": f"ALRT-{result['requestId']}",
                                    "hazard_id": user_ctx.get("active_hazard_id") or "fire_extinguisher",
                                    "title": (rec_created or {}).get("title") or "Field Hazard Reported",
                                    "summary": (rec_created or {}).get("finding") or "Supervisor notified via Vi.",
                                    "severity": (rec_created or {}).get("priority") or "P1",
                                    "worker_name": user_ctx.get("user_name") or "Ramesh",
                                    "site_id": user_ctx.get("site_id") or "SITE-RA",
                                    "photo_url": (user_ctx.get("photos") or [""])[-1],
                                    "created_at": v2._now(),
                                }
                                v2._publish({"type": "early_alert", "alert": al})
                                await ws.send_text(json.dumps({"type": "show", "show": {"what": "manager_notified", "alert": al}}))
                        await session.send_tool_response(function_responses=responses)
                        continue
                    sc = m.server_content
                    if not sc:
                        continue
                    if sc.input_transcription and sc.input_transcription.text:
                        heard["text"] = (heard["text"] + sc.input_transcription.text)[-1500:]
                        turn_user += sc.input_transcription.text
                    if sc.model_turn:
                        # Fire deterministic voice-to-action the instant Vi starts responding!
                        if turn_user.strip() and not action_fired_for_turn:
                            await maybe_fire_voice_actions(include_model=False)
                        for p in sc.model_turn.parts or []:
                            if p.inline_data and p.inline_data.data:
                                await ws.send_bytes(p.inline_data.data)
                    if sc.input_transcription and sc.input_transcription.text:
                        await ws.send_text(json.dumps({"type": "transcript", "role": "user", "text": sc.input_transcription.text}))
                    if sc.output_transcription and sc.output_transcription.text:
                        turn_model += sc.output_transcription.text
                        await ws.send_text(json.dumps({"type": "transcript", "role": "model", "text": sc.output_transcription.text}))
                    if sc.interrupted:
                        await ws.send_text(json.dumps({"type": "interrupted"}))
                    if sc.turn_complete:
                        await maybe_fire_voice_actions(include_model=True)
                        if turn_user.strip():
                            turn_user_history.append(turn_user.strip())
                        turn_user_history = turn_user_history[-12:]
                        turn_user = ""
                        turn_model = ""
                        tool_showed_visual = False
                        action_fired_for_turn = False
                        await ws.send_text(json.dumps({"type": "turn_complete"}))

        async def announcer() -> None:
            """Status changes of this session's requests (from any instance, via Firestore listener) are spoken back."""
            q: asyncio.Queue = asyncio.Queue()
            v2._SUBSCRIBERS.append(q)
            last: dict[str, str] = {}
            try:
                while True:
                    ev = await q.get()
                    rec = ev.get("request") or {}
                    rid = rec.get("requestId")
                    if rid not in mine or rec.get("status") in (None, "pending_approval") or last.get(rid) == rec.get("status"):
                        continue
                    last[rid] = rec["status"]
                    label = {"approved": "approved", "rejected": "rejected", "next_step": f"approved; next step: {rec.get('doneLabel')}"}.get(
                        rec["status"], rec["status"])
                    by = (rec.get("timeline") or [{}])[-1].get("by", "")
                    await ws.send_text(json.dumps({"type": "request", "request": rec}))
                    await session.send_client_content(turns=types.Content(role="user", parts=[types.Part(
                        text=f"[system update] Request {rid} ('{rec.get('title')}') is now {label} (by {by}). Tell the worker in one sentence.")]),
                        turn_complete=True)
            finally:
                v2._SUBSCRIBERS.remove(q)

        v2._ensure_store()
        up, down, ann = asyncio.create_task(upstream()), asyncio.create_task(downstream()), asyncio.create_task(announcer())
        done, pending = await asyncio.wait({up, down}, return_when=asyncio.FIRST_COMPLETED)
        ann.cancel()
        for t in pending:
            t.cancel()
        for t in done:
            if t.exception():
                raise t.exception()
            return t.result()
        return "ended"

    reader = asyncio.create_task(browser_reader())
    failures = 0
    ever_connected = False
    try:
        while True:
            if ever_connected:
                await ws.send_text(json.dumps({"type": "status", "status": "reconnecting"}))
            try:
                async with _client(fresh_token=failures > 0).aio.live.connect(model=LIVE_MODEL, config=live_config(types, demo_id, ui, state["handle"])) as session:
                    failures = 0
                    if not ever_connected:
                        await ws.send_text(json.dumps({"type": "ready", "model": LIVE_MODEL, "region": LIVE_REGION, "voice": VOICE or "default",
                                                       "connectMs": int((time.time() - started) * 1000), "resumed": bool(resume_handle)}))
                        if not resume_handle and ws.query_params.get("greet", "1") != "0":  # D28: Vi introduces itself once
                            await session.send_client_content(turns=types.Content(role="user", parts=[types.Part(text=(
                                "[session start] Greet the worker now in one or two short, warm sentences: \"Hello, I am Vi, your Vedanta Intelligence "
                                "agent. Please tell me how I can help.\" Say the name Vi as one syllable, 'vee' — never Veda. Say it in a warm Indian English accent. Do not add anything about languages. Then wait for them."))]),
                                turn_complete=True)
                    else:
                        await ws.send_text(json.dumps({"type": "status", "status": "resumed"}))
                    ever_connected = True
                    reason = await run_session(session)
                if reason in ("browser_closed", "ended", "limit"):
                    return
                log.info("live session %s: reconnecting with %s", reason, "handle" if state["handle"] else "a fresh session")
            except WebSocketDisconnect:
                return
            except Exception as e:  # noqa: BLE001
                failures += 1
                log.warning("live session error #%d: %s", failures, e)
                if failures >= MAX_RECONNECTS:
                    try:
                        await ws.send_text(json.dumps({"type": "error", "message": f"live session error: {str(e)[:200]}"}))
                    except Exception:  # noqa: BLE001
                        pass
                    return
                if not ever_connected and failures >= 2:
                    state["handle"] = None  # a stale handle from the browser: start fresh
                await asyncio.sleep(min(0.5 * 2 ** failures, 4))
    finally:
        reader.cancel()
        try:
            await ws.send_text(json.dumps({"type": "closed", "seconds": round(time.time() - started, 1)}))
            await ws.close()
        except Exception:  # noqa: BLE001
            pass
