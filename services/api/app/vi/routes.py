"""API the new Vi front end speaks (build.md §V). Same paths as the front end's original back end, answered by the Vi brain."""
from __future__ import annotations

import uuid
from typing import Any

import asyncio

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

from app.v2 import reports as v2reports
from app.vi import brain, catalog, offline, personas, report_html
from app.vi.agents.trace_bus import trace_bus
from app.vi.auth.router import get_current_user
from app.vi.config import SAMPLE_MEDIA_DIR, load_brand_config
from app.vi.db.store import (create_shift_handover, delete_chat_session, get_directory_profile, init_db, list_cached_assets,
                             list_chat_history_for_user, list_recent_traces, list_shift_handovers, reset_demo_state)
from app.vi.mcp_tools import enterprise_corpus_rag, geo_weather_connector
from app.vi.media.micro_gif import generate_dynamic_action_gif

from app.vi import state as vi_state  # noqa: E402
from app.vi.config import DB_PATH  # noqa: E402

vi_state.restore(DB_PATH)  # last snapshot from the state folder, if this instance starts empty (I-40)
init_db()
vi_state.start(DB_PATH)
router = APIRouter(tags=["vi"])


class InteractRequest(BaseModel):
    session_id: str
    message: str
    photo_label: str = ""
    photo_url: str = ""
    asset_id: str = ""
    client_capture_id: str = ""  # set when the phone queued this offline (I-30); repeats return the first answer
    captured_at: str = ""
    offline: bool = False


@router.get("/api/config")
def get_config() -> dict[str, Any]:
    return {"brand": load_brand_config(), "sops": catalog.sop_catalog(), "schematics_3d": catalog.schematics(),
            "mcp_catalog": catalog.SYSTEMS, "sub_agents": catalog.SUB_AGENTS}


@router.post("/api/interact")
async def interact(body: InteractRequest, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if not body.message.strip():
        raise HTTPException(400, "say or type something")
    cap = offline.capture_info(body.client_capture_id, body.captured_at, body.offline)
    return await offline.once(user["user_id"], body.client_capture_id, lambda: brain.text_turn(
        user=user, session_id=body.session_id, message=body.message, photo_label=body.photo_label, photo_url=body.photo_url, capture=cap))


@router.post("/api/interact/voice")
async def interact_voice(audio: UploadFile = File(...), session_id: str = Form(...), asset_id: str = Form(default=""),
                         client_capture_id: str = Form(default=""), captured_at: str = Form(default=""),
                         offline_capture: bool = Form(default=False, alias="offline"),
                         user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """Recorded voice note (fallback when Gemini Live is not available, or queued offline). Any language."""
    raw = await audio.read()
    cap = offline.capture_info(client_capture_id, captured_at, offline_capture)
    return await offline.once(user["user_id"], client_capture_id, lambda: brain.text_turn(
        user=user, session_id=session_id, message="", audio=(raw, (audio.content_type or "audio/webm").split(";")[0]), capture=cap))


@router.post("/api/interact/media")
async def interact_media(file: UploadFile | None = File(default=None), message: str = Form(default=""), session_id: str = Form(...),
                         asset_id: str = Form(default=""), site_id: str = Form(default=""), lat: float | None = Form(default=None),
                         lon: float | None = Form(default=None), gps_source: str = Form(default="site_selection"),
                         sample_id: str = Form(default=""), client_capture_id: str = Form(default=""), captured_at: str = Form(default=""),
                         offline_capture: bool = Form(default=False, alias="offline"),
                         user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """A photo, clip, sound or document the worker captured, or an AI-generated sample from the scenario library (sample_id).
    A capture queued offline carries client_capture_id + captured_at: it is analysed once, however often the phone retries."""
    cap = offline.capture_info(client_capture_id, captured_at, offline_capture)
    if sample_id:
        try:
            return await brain.media_turn(user=user, session_id=session_id, message=message, media_bytes=None, mime_type="", filename="",
                                          media_url="", lat=lat, lon=lon, site_id=site_id or user["site_id"], gps_source=gps_source,
                                          sample_id=sample_id)
        except ValueError as exc:
            raise HTTPException(404, str(exc)) from exc
    if file is None:
        raise HTTPException(400, "send a file or a sample_id")
    raw = await file.read()
    if len(raw) > 25 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Media file exceeds 25 MB (keep videos to about 30 seconds).")
    safe = "".join(ch if ch.isalnum() or ch in "._-" else "_" for ch in (file.filename or "capture.bin"))[-60:]

    async def run() -> dict[str, Any]:
        name = f"{uuid.uuid4().hex[:8]}_{safe}"
        (SAMPLE_MEDIA_DIR / "uploads" / name).write_bytes(raw)
        return await brain.media_turn(user=user, session_id=session_id, message=message, media_bytes=raw,
                                      mime_type=(file.content_type or "image/jpeg").split(";")[0], filename=file.filename or name,
                                      media_url=f"/media/sample_media/uploads/{name}", lat=lat, lon=lon,
                                      site_id=site_id or user["site_id"], gps_source=gps_source, capture=cap)
    return await offline.once(user["user_id"], client_capture_id, run)


@router.get("/api/architecture")
def get_architecture(request: Request) -> dict[str, Any]:
    """Target architecture with honest status (live / next / simulated) + as-built detail read from the code (I-53)."""
    from app.vi import architecture
    return architecture.architecture(request.app)


@router.get("/api/fieldpack")
def get_field_pack(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """The worker's offline field pack: verified SOPs, machine card, past fixes and approval route (cached on the phone)."""
    return offline.field_pack(user)


@router.get("/api/interact/details/{msg_id}")
async def interact_details(msg_id: int, details_id: str, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """Second phase of a deep check, merged into the stored answer (what I saw / heard, steps, past fix, parts)."""
    try:
        return {"metadata": await brain.details_for(user, msg_id, details_id)}
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(503, f"details unavailable: {exc}") from exc


@router.get("/api/samples")
def samples_for(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """AI-generated samples for the persona's scenario (plus the open hazard photos), labelled as samples."""
    demo = user.get("demo_id") or "OPEN"
    out = []
    for d in brain.v2.demos()["demos"]:
        if d["demoId"] in (demo, "OPEN"):
            for c in d.get("samples", []):
                out.append({**c, "demo_id": d["demoId"], "demo_title": d.get("title"), "is_document": d["demoId"] == "D5"})
    out.sort(key=lambda c: c["demo_id"] != demo)  # the worker's own act first (stable: hero clips stay first within it)
    return {"demo_id": demo, "samples": out}


class LiveTurn(BaseModel):
    session_id: str
    user_text: str = ""
    assistant_text: str = ""
    report_id: str = ""
    finding: dict | None = None  # a Live camera check (check_scene) result: shown as a full answer card


@router.post("/api/live/turn")
async def save_live_turn(body: LiveTurn, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """Stores one Gemini Live exchange in the chat history, so voice conversations appear like typed ones.
    The language is detected from what was said (never fixed in advance, D43)."""
    from app.v2.journeys import detect_language
    from app.vi.db.store import append_chat_message
    sample = (body.user_text or body.assistant_text).strip()
    lang = (await asyncio.to_thread(detect_language, sample)) if sample else ""
    lang = lang or "Voice"
    if body.user_text.strip():
        append_chat_message(body.session_id, user["user_id"], "user", body.user_text.strip(), language=lang, intent="query", metadata={"voice": True, "live": True})
    if body.finding:
        reply, flang, intent, meta = brain.analysis_meta(user, body.session_id, body.finding, mime_type="image/jpeg")
        meta.update({"live": True, "input": "live-camera"})
        append_chat_message(body.session_id, user["user_id"], "assistant", body.assistant_text.strip() or reply, language=flang or lang,
                            intent=intent, metadata=meta)
        await brain._trace(user, body.session_id, "check_scene", "Gemini 3.8 Live", body.finding.get("latencyMs") or 0, f"Live camera check · {meta['condition']}")
    elif body.assistant_text.strip():
        append_chat_message(body.session_id, user["user_id"], "assistant", body.assistant_text.strip(), language=lang, intent="live_voice",
                            metadata={"live": True, "show_visual_actions": False,
                                      **({"ticket": {"ticket_id": body.report_id, "report_html_url": f"/api/reports/{body.report_id}.html"}} if body.report_id else {})})
        await brain._trace(user, body.session_id, "live_voice", "Gemini 3.8 Live", 0, f"Live voice turn · {lang}")
    return {"saved": True, "language": lang}


@router.get("/api/geo/sites")
def geo_sites() -> dict[str, Any]:
    return {"sites": geo_weather_connector.list_mine_sites()}


@router.get("/api/geo/context")
def geo_context(lat: float | None = None, lon: float | None = None, site_id: str | None = None, source: str = "site_selection") -> dict[str, Any]:
    return geo_weather_connector.resolve_geo_and_weather(lat=lat, lon=lon, site_id=site_id, source=source)


class DynamicGifRequest(BaseModel):
    asset_id: str = ""
    target_label: str
    action_verb: str = "inspect"
    subtitle: str = "Follow the highlighted step safely"
    sop_reference: str = ""
    language: str = "English"


@router.post("/api/assets/generate")
def generate_live_gif(body: DynamicGifRequest, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return generate_dynamic_action_gif(asset_id=body.asset_id, target_label=body.target_label, action_verb=body.action_verb,
                                       subtitle=body.subtitle, sop_reference=body.sop_reference, language=body.language)


class Dynamic3DRequest(BaseModel):
    machine_name: str
    focus_action: str = "Inspect key components"
    context_summary: str = ""


def _register_context(machine_name: str, summary: str) -> str:
    """Grounds a generated visual in the asset register: the machine's real component list."""
    asset = next((a for a in brain.v2.kb()["assets"].values() if a["name"] == machine_name or a["assetId"] in machine_name), None)
    if not asset:
        return summary
    comps = "; ".join(c["name"] for c in asset.get("components", [])[:10])
    return f"{summary}\nAsset register: {asset['name']} ({asset.get('model', '')}). Components: {comps}."


async def _visual_trace(tool: str, out: dict[str, Any], label: str) -> None:
    try:
        await trace_bus.emit(session_id="visuals", user_id="", agent_name="visual_agent", tool_name=tool, system_name="Gemini 3.1 Flash Image · 3.8 Flash",
                             latency_ms=0, summary=f"{label} · {'reused' if out.get('reused_from_cache') else 'generated'}", cached=bool(out.get("reused_from_cache")))
    except Exception:  # noqa: BLE001
        pass


@router.post("/api/assets/generate-3d")
async def generate_live_3d(body: Dynamic3DRequest, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    out = await asyncio.to_thread(_gen_3d, body)
    await _visual_trace("3d_view", out, body.machine_name)
    return out


@router.post("/api/assets/generate-blueprint")
async def generate_live_blueprint(body: Dynamic3DRequest, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    out = await asyncio.to_thread(_gen_blueprint, body)
    await _visual_trace("illustration", out, body.machine_name)
    return out


def _gen_3d(body: Dynamic3DRequest) -> dict[str, Any]:
    return enterprise_corpus_rag.generate_dynamic_3d_scene_on_demand(machine_name=body.machine_name, focus_action=body.focus_action,
                                                                     context_summary=_register_context(body.machine_name, body.context_summary))


def _gen_blueprint(body: Dynamic3DRequest) -> dict[str, Any]:
    return enterprise_corpus_rag.generate_dynamic_blueprint_sketch_on_demand(machine_name=body.machine_name, focus_action=body.focus_action,
                                                                             context_summary=_register_context(body.machine_name, body.context_summary))


class ConfirmTicketRequest(BaseModel):
    session_id: str
    title: str
    summary: str
    asset_id: str = ""
    severity: str = "MEDIUM"
    priority: str = ""
    sop_reference: str = ""
    photo_url: str = ""
    ticket_type: str = ""
    queue_name: str = ""
    component_id: str = ""
    sop_line_ids: list[str] = []
    part_codes: list[str] = []
    completed_steps: list[str] = []


@router.post("/api/tickets/confirm")
async def confirm_ticket(body: ConfirmTicketRequest, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return await brain.confirm_request(user=user, session_id=body.session_id, body=body)


@router.get("/api/tickets")
async def get_tickets(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    brain.v2._ensure_store()
    tickets = brain.tickets_for(user)
    scope = "ALL_SITES" if user["role"] == "senior_manager" else "ALL_REQUESTS" if user["role"] == "shift_supervisor" else f"USER:{user['user_id']}"
    return {"rbac_scope": scope, "role": user["role"], "count": len(tickets), "tickets": tickets}


# ---- approvals, job closure and reports (build.md §V5): the Vi request log, shown in the new UI's Tickets view
class DecisionBody(BaseModel):
    decision: str
    note: str = ""
    role: str = ""  # D45: the approver role the decision is made as ("" = demo console, any role)


@router.post("/api/tickets/{ticket_id}/decision")
async def decide_ticket(ticket_id: str, body: DecisionBody, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if user["role"] == "ground_worker":
        raise HTTPException(403, "Only an approver can decide a request")
    if body.decision not in ("approve", "reject"):
        raise HTTPException(422, "decision must be approve or reject")
    rec = await brain.v2.decide(ticket_id, brain.v2.DecisionIn(decision=body.decision, by=user["full_name"] + (f" · {body.role}" if body.role else ""), note=body.note, role=body.role))
    await brain._trace(user, rec.get("viSessionId") or "approvals", "approve_or_reject", "Firestore · vsi-ops", 0, f"{ticket_id} {rec['status']} by {user['full_name']}")
    return {"ticket": brain.ticket_from_request(rec)}


@router.post("/api/tickets/{ticket_id}/ack")
async def ack_ticket(ticket_id: str, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """merge.md P5: an approver acknowledges an urgent request (recorded on the timeline; status unchanged; nothing dispatched)."""
    if user["role"] == "ground_worker":
        raise HTTPException(403, "Only an approver can acknowledge an urgent request")
    brain.v2._ensure_store()
    rec = brain.v2.acknowledge(ticket_id, f"{user['full_name']} · {user.get('job_title') or user['role']}")
    await brain._trace(user, rec.get("viSessionId") or "approvals", "acknowledge_urgent", "Firestore · vsi-ops", 0, f"{ticket_id} acknowledged by {user['full_name']}")
    return {"ticket": brain.ticket_from_request(rec)}


class CloseBody(BaseModel):
    fix: str
    minutes: int | None = None


@router.post("/api/tickets/{ticket_id}/close")
async def close_ticket(ticket_id: str, body: CloseBody, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    rec0 = brain.v2.STORE.get(ticket_id) or {}
    if user["role"] == "ground_worker" and rec0.get("viUserId") not in (None, user["user_id"]):
        raise HTTPException(403, "Only the worker who raised it, or an approver, can close this job")
    out = await brain.v2.close_job(ticket_id, brain.v2.CloseIn(fix=body.fix, minutes=body.minutes, by=user["full_name"]))
    await brain._trace(user, "approvals", "close_job", "Firestore · vsi-ops", 0, f"{ticket_id} closed · past fix {out['drona']['cardId']} saved")
    return {"ticket": brain.ticket_from_request(out["request"]), "past_fix": out["drona"]}


class ReportBody(BaseModel):
    type: str = "shift"  # shift | wcr | incident
    ticket_id: str | None = None


@router.post("/api/reports/new")
async def make_report(body: ReportBody, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    brain.v2._ensure_store()
    try:
        rep = await asyncio.to_thread(v2reports.build_report, v2reports.ReportIn(
            demoId=user.get("demo_id"), type=body.type, requestId=body.ticket_id, requestedBy=f"{user['full_name']} · {user.get('job_title') or user['role']}"))
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    await brain._trace(user, "reports", f"{body.type}_report", "Reports", 0, f"{rep['reportId']} · {rep.get('kind')}")
    return {"report_id": rep["reportId"], "title": rep["title"], "kind": rep.get("kind"), "summary": rep.get("summary"), "url": f"/api/reports/{rep['reportId']}.html"}


@router.get("/api/reports/{report_id}.html", response_class=HTMLResponse)
async def report_page(report_id: str) -> str:
    brain.v2._ensure_store()
    rep = await asyncio.to_thread(brain.v2.STORE.get_doc, "reports", report_id)
    if not rep:
        raise HTTPException(404, "report not found")
    return report_html.render(rep)


@router.get("/api/mis")
async def mis_view(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return await v2reports.mis()


@router.get("/api/chats")
def get_chats(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"sessions": list_chat_history_for_user(user["user_id"])}


@router.delete("/api/chats/{session_id}")
def delete_chat(session_id: str, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"deleted": delete_chat_session(session_id, user["user_id"]), "session_id": session_id}


@router.get("/api/directory/me")
def get_my_directory_profile(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"profile": get_directory_profile(user)}


@router.get("/api/skills")
def get_skills() -> dict[str, Any]:
    sops = catalog.sop_catalog()
    return {"count": len(sops), "skills": [{"skill_id": s["sop_id"], "title": s["title"], "source": "Safety-verified SOP"} for s in sops]}


class ShiftHandoverRequest(BaseModel):
    from_shift: str = "Shift A"
    to_shift: str = "Shift B"
    summary: str
    loto_tags: str = ""


@router.get("/api/shift-handover")
def get_shift_handovers(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    return {"handovers": list_shift_handovers(user["site_id"])}


@router.post("/api/shift-handover")
async def post_shift_handover(body: ShiftHandoverRequest, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    brain.v2._ensure_store()
    open_n = len([t for t in brain.tickets_for(user) if t["raw_status"] == "pending_approval"])
    rec = create_shift_handover(site_id=user["site_id"] if user["site_id"] != "ALL-SITES" else "SITE-RA", from_shift=body.from_shift,
                                to_shift=body.to_shift, author_name=user["full_name"], author_role=user["role"], summary=body.summary,
                                loto_tags=body.loto_tags or "None recorded", open_hazards_count=open_n)
    return {"handover": rec}


@router.get("/api/assets/cache")
def get_asset_cache() -> dict[str, Any]:
    assets = list_cached_assets()
    return {"count": len(assets), "assets": assets}


@router.get("/api/assets/guide/{asset_id}/{action_intent}")
def get_visual_guide(asset_id: str, action_intent: str, language: str = "English") -> dict[str, Any]:
    schematic = catalog.schematic_for(asset_id) or next(iter(catalog.schematics().values()))
    part = next((p for p in schematic["parts"] if p["id"] == action_intent), schematic["parts"][0])
    gif = generate_dynamic_action_gif(asset_id=schematic["asset_id"], target_label=part["label"], action_verb="inspect",
                                      subtitle=schematic["name"], sop_reference=schematic["sop_reference"], language=language)
    return {"micro_gif": gif, "schematic_3d": schematic}


@router.get("/api/traces")
def get_traces() -> dict[str, Any]:
    return {"traces": list_recent_traces(40), "call_counts": dict(trace_bus.call_counts), "last_latency_ms": dict(trace_bus.last_latency_ms)}


@router.post("/api/reset")
def reset_demo(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """Clears chat history, uploads, generated visuals and the trace log. Requests are kept (cleared only by the admin reset)."""
    reset_demo_state()
    offline.reset()
    trace_bus.reset()
    return {"status": "reset_complete"}


@router.websocket("/ws/trace")
async def ws_trace(ws: WebSocket) -> None:
    await trace_bus.connect(ws)
    try:
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        trace_bus.disconnect(ws)
