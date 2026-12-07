"""API the new Vi front end speaks (build.md §V). Same paths as the front end's original back end, answered by the Vi brain."""
from __future__ import annotations

import uuid
from pathlib import Path
from typing import Any

import asyncio
import time

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, HTMLResponse
from pydantic import BaseModel

from app.v2 import reports as v2reports
from app.vi import brain, catalog, hazards, offline, personas, report_html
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
                         audio: UploadFile | None = File(default=None),
                         asset_id: str = Form(default=""), site_id: str = Form(default=""), lat: float | None = Form(default=None),
                         lon: float | None = Form(default=None), gps_source: str = Form(default="site_selection"),
                         zone_id: str = Form(default=""), sample_id: str = Form(default=""),
                         client_capture_id: str = Form(default=""), captured_at: str = Form(default=""),
                         offline_capture: bool = Form(default=False, alias="offline"),
                         user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """A photo, clip, sound or document the worker captured, or an AI-generated sample from the scenario library (sample_id).
    A capture queued offline carries client_capture_id + captured_at: it is analysed once, however often the phone retries."""
    cap = offline.capture_info(client_capture_id, captured_at, offline_capture)
    spoken_msg = (message or "").strip()
    if audio is not None and not spoken_msg:
        audio_raw = await audio.read()
        if len(audio_raw) > 400:
            try:
                from app.v2 import assist as v2assist, genai as v2genai
                audio_mime = (audio.content_type or "audio/webm").split(";")[0]
                tr = await asyncio.to_thread(
                    v2genai.generate_json,
                    model=v2assist.ASSIST_MODEL,
                    parts=[(audio_mime, audio_raw), 'Transcribe exactly what the speaker said in their own language/script. Return JSON: {"transcript": str}'],
                    temperature=0.0,
                )
                spoken_msg = (tr.get("transcript") or "").strip()
            except Exception:  # noqa: BLE001
                spoken_msg = ""
    if sample_id:
        try:
            return await brain.media_turn(user=user, session_id=session_id, message=spoken_msg, media_bytes=None, mime_type="", filename="",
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
        res = await brain.media_turn(user=user, session_id=session_id, message=spoken_msg, media_bytes=raw,
                                     mime_type=(file.content_type or "image/jpeg").split(";")[0], filename=file.filename or name,
                                     media_url=f"/media/sample_media/uploads/{name}", lat=lat, lon=lon,
                                     site_id=site_id or user["site_id"], gps_source=gps_source, zone_id=zone_id or None, capture=cap)
        if spoken_msg:
            res["transcript"] = spoken_msg
        return res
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


@router.post("/api/uploads")
async def upload_media_fast(file: UploadFile = File(...), user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """Fast local media upload (~15ms) used when injecting a field photo directly into Gemini 3.8 Live for zero-latency voice chat."""
    raw = await file.read()
    if len(raw) > 25 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Media file exceeds 25 MB.")
    safe = "".join(ch if ch.isalnum() or ch in "._-" else "_" for ch in (file.filename or "photo.jpg"))[-60:]
    name = f"{uuid.uuid4().hex[:8]}_{safe}"
    (SAMPLE_MEDIA_DIR / "uploads" / name).write_bytes(raw)
    return {
        "media_url": f"/media/sample_media/uploads/{name}",
        "filename": file.filename or name,
        "mime_type": (file.content_type or "image/jpeg").split(";")[0],
    }


_DEMO_PHOTOS_MANIFEST = [
    ("06_ppe_safety_gear_bench.jpg", "sample_ppe_kit_check.jpg", "Act 1 · Mandatory Mining PPE Safety Gear Bench"),
    ("01_hydraulic_oil_pump_leak.jpg", "sample_hydraulic_oil_pump_leak.jpg", "Act 3 · Hydraulic Oil Pump Seal Leak (Controllable with Spill Kit)"),
    ("07_oil_spill_kit_boom.jpg", "kit_photo_oil_spill.jpg", "Act 3 · 240L Yellow Oil Spill Kit & Absorbent Boom"),
    ("04_conveyor_electrical_fire.jpg", "sample_conveyor_electrical_fire.jpg", "Act 4 · Small Electrical Motor Fire (First-Person POV Photo)"),
    ("04b_conveyor_fire_video.mp4", "sample_conveyor_fire_video.mp4", "Act 4 · Small Conveyor Belt Coal Fire (First-Person POV Video · MP4)"),
    ("05_fire_extinguishers_4_types.jpg", "sample_extinguishers_lineup.jpg", "Act 5 · Multi Fire Extinguishers Lineup (Water / Foam / CO2 / DCP / Class D)"),
    ("02_molten_metal_spill_casthouse.jpg", "sample_molten_metal_spill.jpg", "Act 6 · Molten Metal Casthouse Spill (NO WATER · Immediate Auto-Dispatch)"),
]


def _hazards_dir() -> Path:
    return Path(__file__).resolve().parents[4] / "knowledge" / "v2" / "media" / "hazards"


@router.get("/api/demo-photos/zip")
def download_demo_photos_zip() -> FileResponse:
    zp = _hazards_dir() / "vedanta-demo-images.zip"
    if not zp.exists():
        raise HTTPException(status_code=404, detail="Demo photos ZIP not found")
    return FileResponse(zp, media_type="application/zip", filename="vedanta-demo-images.zip")


@router.get("/api/demo-photos/file/{download_name}")
def download_demo_photo_file(download_name: str) -> FileResponse:
    match = next((src for dl, src, _ in _DEMO_PHOTOS_MANIFEST if dl == download_name), None)
    if not match:
        raise HTTPException(status_code=404, detail="Demo media not found")
    fp = _hazards_dir() / match
    if not fp.exists():
        raise HTTPException(status_code=404, detail="Demo media missing on disk")
    mime = "video/mp4" if download_name.lower().endswith(".mp4") else "image/jpeg"
    return FileResponse(fp, media_type=mime, filename=download_name)


@router.get("/demo-photos", response_class=HTMLResponse)
def demo_photos_page() -> HTMLResponse:
    cards = []
    for dl, src, title in _DEMO_PHOTOS_MANIFEST:
        is_vid = dl.lower().endswith(".mp4")
        preview = (
            f'<video src="/kb2/media/hazards/{src}#t=0.5" preload="metadata" controls muted playsinline style="width:100%;height:190px;object-fit:cover;display:block;background:#0f172a;"></video>'
            if is_vid
            else f'<img src="/kb2/media/hazards/{src}" alt="{title}" style="width:100%;height:190px;object-fit:cover;display:block;background:#f1f5f9;" />'
        )
        btn_lbl = "⬇ Download MP4 Video" if is_vid else "⬇ Download JPG"
        btn_bg = "#dc2626" if is_vid else "#005298"
        cards.append(
            f"""
            <div style="background:#fff;border:1px solid #e2e8f0;border-radius:18px;overflow:hidden;box-shadow:0 2px 8px rgba(15,23,42,.05);display:flex;flex-direction:column;">
              {preview}
              <div style="padding:14px;display:flex;flex-direction:column;gap:8px;flex:1;justify-content:space-between;">
                <div>
                  <div style="font-size:13px;font-weight:800;color:#0f172a;">{title}</div>
                  <div style="font-size:11px;font-family:monospace;color:#64748b;margin-top:2px;">{dl}</div>
                </div>
                <a href="/api/demo-photos/file/{dl}" download="{dl}"
                   style="display:inline-flex;align-items:center;justify-content:center;padding:8px 14px;border-radius:999px;background:{btn_bg};color:#fff;font-size:12px;font-weight:700;text-decoration:none;">
                  {btn_lbl}
                </a>
              </div>
            </div>
            """
        )
    html = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>Vedanta Vi · Download Demo Kit (Photos &amp; Fire Video)</title></head>
<body style="margin:0;font-family:Inter,system-ui,sans-serif;background:#f8fafc;color:#0f172a;">
  <div style="max-width:1120px;margin:0 auto;padding:28px 20px;">
    <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;margin-bottom:24px;">
      <div>
        <div style="font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#00A651;">Vedanta Intelligence · Customer Demo Kit</div>
        <h1 style="margin:4px 0 0;font-size:24px;font-weight:800;">Downloadable Demo Feed Media (Photos &amp; Fire Video)</h1>
        <p style="margin:6px 0 0;font-size:13px;color:#475569;">Download the full ZIP or individual JPGs / MP4 Fire Clip to upload directly into Vi via <strong>📷 → Gallery</strong> during your live demo.</p>
      </div>
      <div style="display:flex;gap:10px;align-items:center;">
        <a href="/api/demo-photos/zip" download="vedanta-demo-images.zip"
           style="padding:11px 20px;border-radius:999px;background:#00A651;color:#fff;font-size:13px;font-weight:800;text-decoration:none;box-shadow:0 4px 12px rgba(0,166,81,.25);">
          ⬇ Download Complete Kit (ZIP)
        </a>
        <a href="/" style="padding:10px 16px;border-radius:999px;background:#fff;border:1px solid #cbd5e1;color:#0f172a;font-size:12px;font-weight:700;text-decoration:none;">
          ← Back to Vi App
        </a>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:18px;">
      {''.join(cards)}
    </div>
  </div>
</body></html>"""
    return HTMLResponse(html)


@router.get("/api/samples")
def samples_for(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """AI-generated samples for the persona's scenario (plus open hazard & extinguisher-lineup photos), labelled as samples."""
    demo = user.get("demo_id") or "OPEN"
    out = [
        {
            "id": "PPE-KIT-CHECK",
            "label": "Mandatory Mining PPE Kit (Bench Check)",
            "imageUrl": "/kb2/media/hazards/sample_ppe_kit_check.jpg",
            "thumbUrl": "/kb2/media/hazards/sample_ppe_kit_check.jpg",
            "condition": "normal",
            "demo_id": demo,
            "demo_title": "Day-1 PPE Donning & Fit Check",
            "is_document": False,
        },
        {
            "id": "HYDRAULIC-OIL-LEAK",
            "label": "Hydraulic Oil Pump Seal Leak (Controllable)",
            "imageUrl": "/kb2/media/hazards/sample_hydraulic_oil_pump_leak.jpg",
            "thumbUrl": "/kb2/media/hazards/sample_hydraulic_oil_pump_leak.jpg",
            "condition": "unsafe",
            "demo_id": demo,
            "demo_title": "Hydraulic Oil Spill Containment",
            "is_document": False,
        },
        {
            "id": "MOLTEN-METAL-SPILL",
            "label": "Molten Metal Casthouse Spill (NO WATER)",
            "imageUrl": "/kb2/media/hazards/sample_molten_metal_spill.jpg",
            "thumbUrl": "/kb2/media/hazards/sample_molten_metal_spill.jpg",
            "condition": "unsafe",
            "demo_id": demo,
            "demo_title": "Casthouse Emergency + Furnace Repair",
            "is_document": False,
        },
        {
            "id": "CONVEYOR-ELECTRICAL-FIRE",
            "label": "Conveyor / Electrical Gallery Fire",
            "imageUrl": "/kb2/media/hazards/sample_conveyor_electrical_fire.jpg",
            "thumbUrl": "/kb2/media/hazards/sample_conveyor_electrical_fire.jpg",
            "condition": "unsafe",
            "demo_id": demo,
            "demo_title": "Emergency Response + Electrical/Fire Safety",
            "is_document": False,
        },
        {
            "id": "EXTINGUISHER-LINEUP",
            "label": "4 Fire Extinguishers (Water / Foam / CO2 / DCP)",
            "imageUrl": "/kb2/media/hazards/sample_extinguishers_lineup.jpg",
            "thumbUrl": "/kb2/media/hazards/sample_extinguishers_lineup.jpg",
            "condition": "normal",
            "demo_id": demo,
            "demo_title": "Equipment Selection Demo",
            "is_document": False,
        },
        {
            "id": "OIL-KIT-PHOTO",
            "label": "240L Yellow Oil Spill Kit & Boom Ring",
            "imageUrl": "/kb2/media/hazards/kit_photo_oil_spill.jpg",
            "thumbUrl": "/kb2/media/hazards/kit_photo_oil_spill.jpg",
            "condition": "unsafe",
            "demo_id": demo,
            "demo_title": "Oil Spill Kit Demo",
            "is_document": False,
        },
        {
            "id": "CONVEYOR-FIRE-VIDEO",
            "label": "Active Conveyor & Electrical Fire Video Clip (Act 4)",
            "videoUrl": "/kb2/media/hazards/sample_conveyor_fire_video.mp4",
            "thumbUrl": "/kb2/media/hazards/sample_conveyor_electrical_fire.jpg",
            "condition": "unsafe",
            "demo_id": demo,
            "demo_title": "Live/Recorded Fire Video Feed",
            "is_document": False,
        },
        {
            "id": "JIB-CRANE-PENDANT",
            "label": "Jib Hoist Crane JC-02 & 6-Button Pendant",
            "imageUrl": "/kb2/media/hazards/kit_photo_overhead_jib_crane.jpg",
            "thumbUrl": "/kb2/media/hazards/kit_photo_overhead_jib_crane.jpg",
            "condition": "normal",
            "demo_id": demo,
            "demo_title": "Workshop Crane & Pendant Ops",
            "is_document": False,
        },
        {
            "id": "TORQUE-WRENCH-TW85",
            "label": "Digital Hydraulic Torque Wrench TW-85 (850 Nm)",
            "imageUrl": "/kb2/media/hazards/kit_photo_hydraulic_torque_wrench.jpg",
            "thumbUrl": "/kb2/media/hazards/kit_photo_hydraulic_torque_wrench.jpg",
            "condition": "normal",
            "demo_id": demo,
            "demo_title": "Handheld Bolting Tool Ops",
            "is_document": False,
        },
    ]
    for d in brain.v2.demos()["demos"]:
        if d["demoId"] in (demo, "OPEN"):
            for c in d.get("samples", []):
                out.append({**c, "demo_id": d["demoId"], "demo_title": d.get("title"), "is_document": d["demoId"] == "D5"})
    out.sort(key=lambda c: c["demo_id"] != demo)  # the worker's own act first (stable: hero clips stay first within it)
    return {"demo_id": demo, "samples": out}


@router.get("/api/hazards")
def list_hazards_route() -> dict[str, Any]:
    """Deterministic 5-hazard industrial playbooks (strict 1:1 binding to 3D, blueprint, video, SOP, severity branches)."""
    return {"hazards": hazards.list_hazards()}


@router.get("/api/hazards/{hazard_id}")
def get_hazard_route(hazard_id: str, severity: str = "") -> dict[str, Any]:
    card = hazards.resolve_hazard("", explicit_hazard_id=hazard_id, severity_hint=severity or None)
    if not card:
        raise HTTPException(404, f"unknown hazard {hazard_id}")
    return {"hazard": card}


class LiveTurn(BaseModel):
    session_id: str
    user_text: str = ""
    assistant_text: str = ""
    report_id: str = ""
    finding: dict | None = None  # a Live camera check (check_scene) result: shown as a full answer card
    hazard_card: dict | None = None  # deterministic hazard guide opened during this Live turn
    checklist: dict | None = None  # interactive safety checkboxes updated during this Live turn
    photo_url: str = ""
    photo_label: str = ""
    ready_for_ticket: bool = False


@router.post("/api/live/turn")
async def save_live_turn(body: LiveTurn, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """Stores one Gemini Live exchange in the chat history, preserving uploaded photos, interactive checklists, and progressive hazard cards."""
    import re
    from app.v2.journeys import detect_language
    from app.vi.db.store import append_chat_message
    sample = (body.user_text or body.assistant_text).strip()
    lang = (await asyncio.to_thread(detect_language, sample)) if sample else ""
    lang = lang or "Voice"
    hist = brain._history(user["user_id"], body.session_id)
    if body.user_text.strip() or body.photo_url:
        umeta: dict[str, Any] = {"voice": True, "live": True}
        if body.photo_url:
            umeta["photo_url"] = body.photo_url
            umeta["photo_label"] = body.photo_label or "Field photo"
        append_chat_message(body.session_id, user["user_id"], "user", body.user_text.strip() or "Shared field photo", language=lang, intent="query", metadata=umeta)
    # Only match hazard from the WORKER's input or explicit checklist/card — NEVER scan assistant negative warnings (e.g. "oil" inside fire safety)!
    user_recent = [t.text for t in hist if getattr(t, "role", "user") == "user"][-6:]
    explicit_hid = (body.hazard_card or {}).get("hazard_id") or (body.checklist or {}).get("hazard_id")
    resolved_hazard = body.hazard_card or hazards.resolve_hazard(
        body.user_text.strip(),
        recent_texts=user_recent,
        explicit_hazard_id=explicit_hid,
    )
    wants_ticket = bool(
        body.ready_for_ticket
        or re.search(r"\b(send|submit|raise|dispatch|create|log)\b.*(ticket|request|report|incident|manager|supervisor)|\b(fire\s*is\s*out|extinguished|contained|evacuat)\b", body.user_text or "", re.I)
    )
    if body.finding:
        reply, flang, intent, meta = brain.analysis_meta(user, body.session_id, body.finding, mime_type="image/jpeg", media_url=body.photo_url or "", message=body.user_text or "")
        meta.update({"live": True, "input": "live-camera"})
        if resolved_hazard and not meta.get("hazard_card"):
            meta["hazard_card"] = resolved_hazard
        if meta.get("hazard_card"):
            meta["grounding"] = "sop"
            if not meta.get("sources"):
                meta["sources"] = [f"{meta['hazard_card']['sop_id']} · verified hazard playbook"]
        if meta.get("auto_dispatch_required") and meta.get("hazard_card") and not meta.get("dispatched_ticket"):
            brain.v2._ensure_store()
            geo_live = await asyncio.to_thread(geo_weather_connector.resolve_geo_and_weather, site_id=user.get("site_id"))
            tk = await asyncio.to_thread(
                brain._dispatch_critical_ticket_sync,
                user=user,
                session_id=body.session_id,
                hcard=meta["hazard_card"],
                meta=meta,
                media_url=body.photo_url or "",
                geo=geo_live,
            )
            meta["ticket"] = tk
            meta["dispatched_ticket"] = tk
        append_chat_message(body.session_id, user["user_id"], "assistant", body.assistant_text.strip() or reply, language=flang or lang,
                            intent=intent, metadata=meta)
        await brain._trace(user, body.session_id, "check_scene", "Gemini 3.8 Live", body.finding.get("latencyMs") or 0, f"Live camera check · {meta['condition']}")
    elif body.assistant_text.strip():
        meta: dict[str, Any] = {
            "live": True,
            "show_visual_actions": False,
            **({"ticket": {"ticket_id": body.report_id, "report_html_url": f"/api/reports/{body.report_id}.html"}} if body.report_id else {}),
            **({"checklist": body.checklist} if body.checklist else {}),
        }
        if resolved_hazard:
            branch = resolved_hazard["active_branch"]
            tk = branch["ticket"]
            # Store canonical hazard reference silently; ONLY surface formal Incident Report card at Stage 4 completion (never spam inline buttons/checklists on every turn!).
            meta["hazard_id"] = resolved_hazard["hazard_id"]
            if wants_ticket:
                meta["proposed_ticket"] = brain._proposal(
                    user, title=tk["title"], summary=tk["finding"], asset_id=None,
                    priority=tk["priority"], action_type=tk["action_type"],
                    line_ids=[ln["lineId"] for ln in resolved_hazard.get("verified_sop_lines", [])[:3]],
                    part_codes=[], component_id=None, sop_ref=resolved_hazard["sop_id"],
                    photo_url=body.photo_url,
                )
        append_chat_message(body.session_id, user["user_id"], "assistant", body.assistant_text.strip(), language=lang, intent="live_voice", metadata=meta)
        await brain._trace(user, body.session_id, "live_voice", "Gemini 3.8 Live", 0, f"Live voice turn · {lang}" + (f" · hazard:{resolved_hazard['hazard_id']}" if resolved_hazard else ""))
    return {"saved": True, "language": lang, "hazard_card": resolved_hazard}


@router.get("/api/geo/sites")
def geo_sites() -> dict[str, Any]:
    return {"sites": geo_weather_connector.list_mine_sites()}


@router.get("/api/geo/context")
def geo_context(lat: float | None = None, lon: float | None = None, site_id: str | None = None,
                zone_id: str | None = None, source: str = "site_selection") -> dict[str, Any]:
    return geo_weather_connector.resolve_geo_and_weather(lat=lat, lon=lon, site_id=site_id, zone_id=zone_id, source=source)


class ProactiveAlertBody(BaseModel):
    site_id: str = "SITE-RA-UG"
    zone_id: str = "ZONE-UG-310"
    hazard_id: str = "gas_leak"
    sensor_id: str = "CH4-S4-08"
    gas_type: str = "Methane (CH4)"
    reading_ppm: int = 14500
    title: str = "Proactive Telemetry Alert: Sector 4 CH4 Methane Spike (1.4% LEL)"
    summary: str = "Automated gas sensor + CCTV detected rising methane in Sector 4 Decline. Evacuate immediately upwind to Level -310m Fresh-Air Refuge Chamber."


@router.post("/api/alerts/proactive")
async def trigger_proactive_alert(body: ProactiveAlertBody, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """Act 8 (Demoflow Vedanta): unprompted proactive sensor/telemetry threat alert pushed to worker + supervisor."""
    geo = geo_weather_connector.resolve_geo_and_weather(site_id=body.site_id, zone_id=body.zone_id, source="sensor_telemetry")
    alert = {
        "alert_id": f"SENS-{int(time.time()) % 100000:05d}",
        "hazard_id": body.hazard_id,
        "sensor_id": body.sensor_id,
        "gas_type": body.gas_type,
        "reading_ppm": body.reading_ppm,
        "title": body.title,
        "summary": f"{body.summary} Building: {geo.get('building', geo.get('name'))}. Safe Assembly: {geo.get('nearest_assembly')}.",
        "severity": "P1",
        "reporter_name": f"Telemetry · {body.gas_type} ({body.reading_ppm} ppm)",
        "site_id": body.site_id,
        "building": geo.get("building") or "",
        "nearest_assembly": geo.get("nearest_assembly") or "",
        "created_at": brain.v2._now(),
    }
    brain.v2._publish({"type": "early_alert", "alert": alert})
    await brain._trace(user, "telemetry", "proactive_alert", "SCADA / Gas Sensor Telemetry", 0, alert["title"])
    return {"triggered": True, "alert": alert, "geo": geo}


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
    blueprint_url: str = ""


def _register_context(machine_name: str, summary: str) -> str:
    """Grounds a generated visual in the asset register: the machine's real component list."""
    asset = next((a for a in brain.v2.kb()["assets"].values() if a["name"] == machine_name or a["assetId"] in machine_name), None)
    if not asset:
        return summary
    comps = "; ".join(c["name"] for c in asset.get("components", [])[:10])
    return f"{summary}\nAsset register: {asset['name']} ({asset.get('model', '')}). Components: {comps}."


async def _visual_trace(tool: str, out: dict[str, Any], label: str) -> None:
    try:
        await trace_bus.emit(session_id="visuals", user_id="", agent_name="visual_agent", tool_name=tool, system_name="Gemini 4 Carbon · Search + Blueprint-to-3D",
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
    return enterprise_corpus_rag.generate_dynamic_3d_scene_on_demand(
        machine_name=body.machine_name,
        focus_action=body.focus_action,
        context_summary=_register_context(body.machine_name, body.context_summary),
        blueprint_url=body.blueprint_url,
    )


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
    attachments: list[str] = []
    ticket_type: str = ""
    queue_name: str = ""
    component_id: str = ""
    sop_line_ids: list[str] = []
    part_codes: list[str] = []
    completed_steps: list[str] = []
    corrective_action: str = ""
    can_handle_locally: bool = True
    hazard_id: str = ""
    geo: dict[str, Any] | None = None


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
    corrective_action: str = ""
    dispatched_team: str = ""
    role: str = ""  # D45: the approver role the decision is made as ("" = demo console, any role)


@router.post("/api/tickets/{ticket_id}/decision")
async def decide_ticket(ticket_id: str, body: DecisionBody, user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    if user["role"] == "ground_worker":
        raise HTTPException(403, "Only an approver can decide a request")
    if body.decision not in ("approve", "reject"):
        raise HTTPException(422, "decision must be approve or reject")
    decider = user["full_name"] + (f" · {body.role}" if body.role else "")
    combined_note = (body.corrective_action or body.note or "").strip()
    rec = await brain.v2.decide(ticket_id, brain.v2.DecisionIn(decision=body.decision, by=decider, note=combined_note, role=body.role))
    if combined_note:
        rec["correctiveAction"] = combined_note
    if body.dispatched_team.strip():
        rec["queueName"] = body.dispatched_team.strip()
    if body.decision == "approve":
        team = body.dispatched_team.strip() or rec.get("queueName") or rec.get("approver") or "Field Response Team"
        rec["doneLabel"] = f"Dispatched → {team}"
        brain.v2._save(rec)
        brain.v2._publish({"type": "request", "request": rec})

        async def _publish_report_and_learning() -> None:
            import datetime as _dt
            import logging

            try:
                rep = await asyncio.to_thread(
                    v2reports.build_report,
                    v2reports.ReportIn(demoId=rec.get("demoId"), type="incident", requestId=ticket_id, requestedBy=decider),
                )
                latest_rec = brain.v2.STORE.get(ticket_id) or rec
                latest_rec["reportId"] = rep["reportId"]
                latest_rec["reportHtmlUrl"] = f"/api/reports/{rep['reportId']}.html"
                completed = latest_rec.get("completedSteps") or []
                learned_fix = combined_note or ("; ".join(completed[:4]) if completed else (latest_rec.get("doneLabel") or latest_rec.get("title") or "Verified mitigation"))
                today = _dt.datetime.now(_dt.timezone.utc).date().isoformat()
                card = {
                    "cardId": f"LEARN-VSI-{ticket_id.split('-')[-1]}",
                    "assetId": latest_rec.get("assetId") if latest_rec.get("assetId") in brain.v2.kb()["assets"] else None,
                    "componentId": latest_rec.get("componentId"),
                    "symptom": latest_rec.get("title") or "Field hazard incident",
                    "rootCause": latest_rec.get("finding") or "Incident reviewed & approved by Supervisor",
                    "verifiedFix": f"Verified mitigation & corrective action: {learned_fix}",
                    "outcome": f"Approved by Supervisor · dispatched to {team}",
                    "date": today,
                    "evidence": f"{ticket_id} · {latest_rec.get('evidence') or ''}"[:300],
                    "verifiedBy": decider,
                    "reportedBy": latest_rec.get("requestedBy"),
                    "approvedBy": decider,
                    "source": "vsi-supervisor-approved-incident",
                    "demo": latest_rec.get("demoId"),
                }
                brain.v2.STORE.put_doc("drona", card["cardId"], card)
                latest_rec["continuousLearningId"] = card["cardId"]
                latest_rec.setdefault("timeline", []).append({
                    "at": brain.v2._now(),
                    "status": "dispatched_report",
                    "by": decider,
                    "note": f"Emergency/Maintenance team dispatched ({team}) · Formal Incident Report {rep['reportId']} generated" + (f" · Corrective action: {combined_note}" if combined_note else ""),
                })
                brain.v2._save(latest_rec)
                brain.v2._publish({"type": "request", "request": latest_rec})
                await brain._trace(
                    user,
                    latest_rec.get("viSessionId") or "approvals",
                    "continuous_learning",
                    "Saksham DRONA + Reports",
                    0,
                    f"{rep['reportId']} generated & {card['cardId']} archived quietly",
                )
            except Exception:  # noqa: BLE001
                logging.getLogger("vi.routes").exception("Report/learning publication failed on %s", ticket_id)

        asyncio.create_task(_publish_report_and_learning())
    else:
        brain.v2._save(rec)
        brain.v2._publish({"type": "request", "request": rec})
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
    rep_url = f"/api/reports/{rep['reportId']}.html"
    # Attach report URL & persist continuous-learning record onto the ticket so future shifts learn from it
    if body.ticket_id:
        rec = brain.v2.STORE.get(body.ticket_id)
        if rec:
            learn_id = rec.get("continuousLearningId") or f"LEARN-{body.ticket_id.replace('REQ-', 'VSI-')}"
            rec["reportId"] = rep["reportId"]
            rec["reportHtmlUrl"] = rep_url
            rec["continuousLearningId"] = learn_id
            brain.v2.STORE.put(rec)
            try:
                brain.v2.STORE.put_doc("drona", learn_id, {
                    "cardId": learn_id,
                    "assetId": rec.get("assetId") or "CV-12",
                    "componentId": rec.get("componentId") or "",
                    "date": rep.get("generatedAt", "")[:10],
                    "symptom": rec.get("title") or "Field Incident",
                    "rootCause": rec.get("finding") or "Incident reviewed & reported by Supervisor",
                    "verifiedFix": rec.get("correctiveAction") or rep.get("summary") or rec.get("finding") or "Incident resolved & reported.",
                    "reportId": rep["reportId"],
                })
            except Exception:  # noqa: BLE001
                pass
    await brain._trace(user, "reports", f"{body.type}_report", "Reports", 0, f"{rep['reportId']} · {rep.get('kind')}")
    return {"report_id": rep["reportId"], "title": rep["title"], "kind": rep.get("kind"), "summary": rep.get("summary"), "url": rep_url}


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
