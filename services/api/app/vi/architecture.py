"""Architecture the app shows (I-52/I-53): the TARGET architecture with an honest status on every box, and the AS-BUILT
technical detail read from the code (so the picture cannot drift from what runs).

Status: "live" = built and tested (runs on the preview today) · "next" = in the target, not built · "simulated" = shown in the
demo with stand-in data. Never mark something "live" unless it is in this repository and covered by a test.
"""
from __future__ import annotations

from typing import Any

LIVE, NEXT, SIM = "live", "next", "simulated"

TARGET: list[dict[str, Any]] = [
    {"id": "channels", "title": "Channels", "subtitle": "Where workers and supervisors meet Vi", "items": [
        {"name": "Phone app (installable, works offline)", "status": LIVE, "icon": "web_mobile", "detail": "Saved offline, sent on reconnect; field pack of verified SOPs on the phone"},
        {"name": "Live voice + camera (Gemini Live)", "status": LIVE, "icon": "vertex_ai", "detail": "Any Indian language; reconnects after a drop; Vi watches the camera on request"},
        {"name": "Supervisor web screen", "status": LIVE, "icon": "web_mobile", "detail": "Requests decided live; urgent red alert + acknowledge"},
        {"name": "Wearables / control-room displays", "status": NEXT, "icon": "web_mobile", "detail": "Same Vi on rugged phones, smart helmets and control-room screens"},
    ]},
    {"id": "orchestrator", "title": "Vi orchestrator", "subtitle": "One brain, specialist agents", "items": [
        {"name": "Vi brain on Cloud Run (today)", "status": LIVE, "icon": "cloud_run", "detail": "Chat + analysis pipeline, Live bridge, guardrails (verified SOP only, off-topic, no-photo rule)"},
        {"name": "ADK multi-agent on Vertex AI Agent Engine", "status": NEXT, "icon": "agents", "detail": "Vi orchestrator with Safety, Maintenance, Commercial and Supervisor agents"},
        {"name": "Safety checks", "status": LIVE, "icon": "agents", "detail": "Hazards judged against verified HSE lines, stop-work first. Today inside the Vi brain; its own agent in the target"},
        {"name": "Maintenance checks", "status": LIVE, "icon": "agents", "detail": "Machine + component identified, past fixes, parts. Today inside the Vi brain; its own agent in the target"},
        {"name": "Commercial checks", "status": LIVE, "icon": "agents", "detail": "Invoice 3-way match vs PO / service entry + statutory checks. Today inside the Vi brain; its own agent in the target"},
        {"name": "Supervisor agent", "status": NEXT, "icon": "agents", "detail": "Shift brief, approvals triage, crew allocation suggestions"},
    ]},
    {"id": "connectors", "title": "Connectors", "subtitle": "Vedanta systems Vi reads and writes", "items": [
        {"name": "Request & approval log", "status": LIVE, "icon": "firestore", "detail": "Firestore: raise, approve, reject, acknowledge, close; past fix written back"},
        {"name": "SAP PM / MM / FI (MCP)", "status": NEXT, "icon": "integration", "detail": "Work orders, spares, invoices — today synthetic records stand in"},
        {"name": "SCADA / historian (MCP)", "status": NEXT, "icon": "integration", "detail": "Live machine signals — today synthetic telemetry stands in"},
        {"name": "e-PTW / LOTO (MCP)", "status": NEXT, "icon": "integration", "detail": "Permits and isolations — today synthetic permits stand in"},
        {"name": "HR & training records", "status": NEXT, "icon": "integration", "detail": "Skills, certifications, inductions per worker"},
        {"name": "Demo stand-ins for SAP / SCADA / e-PTW", "status": SIM, "icon": "databases", "detail": "Synthetic, provenance-tagged records used in the demo"},
    ]},
    {"id": "knowledge", "title": "Knowledge & data", "subtitle": "What Vi is grounded in", "items": [
        {"name": "Safety-verified SOP library", "status": LIVE, "icon": "vertex_ai", "detail": "Only reviewed lines are cited (Gemini 4 Carbon review); 72 checked translations"},
        {"name": "HSE review workflow for new SOPs", "status": NEXT, "icon": "vertex_ai", "detail": "Upload → AI draft review → HSE sign-off → citable"},
        {"name": "Vector Search 2.0 (vsi-knowledge)", "status": LIVE, "icon": "vertex_ai", "detail": "gemini-embedding-2; SOP lines, past fixes, rules"},
        {"name": "Past fixes (Saksham DRONA)", "status": LIVE, "icon": "firestore", "detail": "Closed jobs write back a fix (marked not yet verified)"},
        {"name": "BigQuery lakehouse (bronze · silver · gold)", "status": LIVE, "icon": "bigquery", "detail": "Incl. the 1.2 M-row partner lake; marts for skills, anomalies, hazards, PPE"},
        {"name": "Cloud Storage landing + state", "status": LIVE, "icon": "cloud_storage", "detail": "Immutable landing zone; uploads + chat snapshot survive restarts"},
        {"name": "Sample clips & photos", "status": SIM, "icon": "cloud_storage", "detail": "AI-generated, labelled; real site footage when available"},
    ]},
    {"id": "trust", "title": "Trust & operations", "subtitle": "Security, safety and running it", "items": [
        {"name": "Google sign-in (IAP)", "status": LIVE, "icon": "identity-aware_proxy", "detail": "Only signed-in staff reach the app"},
        {"name": "Preview / live split + smoke checks", "status": LIVE, "icon": "cloud_build", "detail": "0 % preview revisions, separate database, full test matrix + smoke check after every deploy"},
        {"name": "Model Armor", "status": NEXT, "icon": "identity_and_access_management", "detail": "Prompt-injection and content safety filters"},
        {"name": "Audit log & Dataplex lineage", "status": NEXT, "icon": "dataplex", "detail": "Who saw what, data quality, lineage across the lake"},
        {"name": "Cloud Logging & Monitoring", "status": LIVE, "icon": "cloud_monitoring", "detail": "Service logs, latency, errors"},
        {"name": "Chats in Firestore (scale-out)", "status": NEXT, "icon": "firestore", "detail": "Many instances; today one instance + snapshot (deferred L1)"},
    ]},
]


# I-54: the architecture that RUNS TODAY (as built), drawn as its own diagram. Only things in this repository, deployed and
# tested. Stand-in data is named as such. `tools` lists Live tool names that must exist in app/v2/live.py (checked by the test).
TODAY: list[dict[str, Any]] = [
    {"id": "people", "title": "People & devices", "subtitle": "Phone and screens", "items": [
        {"name": "Worker phone app", "icon": "web_mobile", "detail": "Installable web app; voice, camera, photo, video, upload; saves offline and sends on reconnect"},
        {"name": "Supervisor screen", "icon": "web_mobile", "detail": "Requests arrive live; urgent red alert + acknowledge; approve / reject"},
        {"name": "Demo screen", "icon": "web_mobile", "detail": "Guided journeys and sample clips (AI-generated, labelled)"},
    ]},
    {"id": "door", "title": "Front door", "subtitle": "Who gets in", "items": [
        {"name": "Identity-Aware Proxy", "icon": "identity-aware_proxy", "detail": "Google sign-in; organisation accounts only"},
    ]},
    {"id": "run", "title": "Vi on Cloud Run", "subtitle": "Service vsi · asia-south1 (Mumbai)", "items": [
        {"name": "Vi app + API", "icon": "cloud_run", "detail": "One service: phone app, supervisor screen, API; 1 instance, 60-min timeout"},
        {"name": "Live voice bridge", "icon": "cloud_run", "detail": "WebSocket to Gemini Live; resumes after a drop; echo gate; any language, Indian English accent"},
        {"name": "Deep check + guardrails", "icon": "cloud_run", "detail": "Two-phase analysis; verified SOP lines only; off-topic and no-photo rules"},
        {"name": "Requests, reports, offline sync", "icon": "cloud_run", "detail": "Raise / approve / acknowledge / close; shift report; de-duplicated offline uploads"},
    ]},
    {"id": "ai", "title": "Gemini on Vertex AI", "subtitle": "Models called by the service", "items": [
        {"name": "Gemini 3.8 Live", "icon": "vertex_ai", "detail": "Real-time voice + camera; calls Vi's tools", "tools": ["check_scene", "search_knowledge", "create_request", "get_request_status", "show_on_screen", "make_report"]},
        {"name": "Gemini 4 Argon", "icon": "vertex_ai", "detail": "Deep check of photo, video, sound, invoice; chat answers"},
        {"name": "Gemini TTS · image · 3D", "icon": "vertex_ai", "detail": "Vi's spoken answers; labelled illustrations and 3D views"},
    ]},
    {"id": "data", "title": "Data", "subtitle": "What answers are grounded in and where work is logged", "items": [
        {"name": "Vector Search 2.0 · vsi-knowledge", "icon": "vertex_ai", "detail": "Safety-verified SOP lines, past fixes, rules; returns the line id to cite"},
        {"name": "Firestore · vsi-ops", "icon": "firestore", "detail": "Requests, approvals, alerts, reports, written-back past fixes"},
        {"name": "BigQuery medallion", "icon": "bigquery", "detail": "Bronze · silver · gold incl. the 1.2 M-row partner lake; request events for MIS"},
        {"name": "Cloud Storage", "icon": "cloud_storage", "detail": "Landing zone, media, chat snapshot (vi-state)"},
        {"name": "Stand-ins for SAP / SCADA / e-PTW", "icon": "databases", "detail": "Synthetic, provenance-tagged records (simulated)", "simulated": True},
    ]},
]

# Numbered to match the connectors in apps/vi/public/arch/today.svg and target.svg (services/api/scripts/build_architecture_svgs.py).
TODAY_FLOW = [
    "Worker speaks or shows the camera (voice, camera, photo); the phone keeps it offline and sends on reconnect",
    "Identity-Aware Proxy checks the Google sign-in and hands over to Cloud Run",
    "The Live voice bridge streams voice and camera frames to Gemini 3.8 Live; Live answers in voice and calls Vi's tools",
    "check_scene → Gemini 4 Argon runs the deep check (asia-southeast1, hedged to global)",
    "search_knowledge → Vector Search 2.0 returns only safety-verified SOP lines and past fixes, with the line to cite",
    "create_request writes the request to Firestore",
    "The supervisor screen gets it in about a second (red alert if urgent); the decision flows back the same way",
    "Request events land in BigQuery for MIS",
    "Uploads and the chat snapshot are kept in Cloud Storage, so they survive restarts",
]
TODAY_BATCH = "Before the demo (dashed): stand-in records and SOPs → Gemini 4 Carbon safety review → BigQuery lakehouse → gemini-embedding-2 → Vector Search 2.0"

TARGET_FLOW = [
    "Worker or supervisor on a phone, rugged device, smart helmet or control-room screen",
    "Google sign-in hands over to Cloud Run (runs today); next, Model Armor screens every prompt on the way",
    "Cloud Run passes each question to the Vi orchestrator on Vertex AI Agent Engine, with Gemini Live and Gemini 4 Argon",
    "The orchestrator (ADK) routes to the Safety, Maintenance, Commercial or Supervisor agent",
    "Agents call Vedanta systems through MCP connectors, with permissions and an audit trail",
    "MCP connectors read and write SAP PM / MM / FI, SCADA, e-PTW / LOTO and HR (today: synthetic stand-ins)",
    "Every answer stays grounded in HSE-reviewed SOP lines, past fixes and the lakehouse",
]


def _short(text: str, limit: int = 200) -> str:
    first = text.split(". ")[0]
    return first if len(first) <= limit else first[:limit].rsplit(" ", 1)[0] + " …"


def _live_tools() -> list[dict[str, Any]]:
    """The Gemini Live tools exactly as declared in app/v2/live.py."""
    from app.v2 import live
    out = []
    for t in live._tools():
        for fd in t.function_declarations or []:
            out.append({"name": fd.name, "description": _short(fd.description or ""), "where": "services/api/app/v2/live.py"})
    return out


def _routes(app) -> list[dict[str, str]]:
    keep = ("/api/interact", "/api/tickets", "/api/fieldpack", "/api/samples", "/api/reports", "/api/v2/live", "/api/v2/tts", "/api/live/turn")
    def walk(routes):  # newer FastAPI wraps include_router() in _IncludedRouter(original_router=...)
        for r in routes:
            sub = getattr(r, "original_router", None)
            if sub is not None:
                yield from walk(sub.routes)
            else:
                yield r

    out, seen = [], set()
    for r in walk(app.routes):
        path = getattr(r, "path", "")
        if (path, getattr(r, "name", "")) in seen:
            continue
        seen.add((path, getattr(r, "name", "")))
        if any(path.startswith(k) for k in keep):
            methods = ",".join(sorted(m for m in (getattr(r, "methods", None) or {"WS"}) if m not in ("HEAD", "OPTIONS")))
            out.append({"path": path, "methods": methods or "WS"})
    return sorted(out, key=lambda x: x["path"])


def architecture(app) -> dict[str, Any]:
    from app.v2 import assist, genai, live
    counts = {s: sum(1 for layer in TARGET for i in layer["items"] if i["status"] == s) for s in (LIVE, NEXT, SIM)}
    models = [
        {"model": genai.ANALYZE_MODEL, "use": "Deep check of photo / video / sound / document; chat answers"},
        {"model": live.LIVE_MODEL, "use": f"Live voice + camera ({live.LIVE_REGION}, voice {live.VOICE or 'default'}, {live.LIVE_LANG_CODE or 'auto'} accent)"},
        {"model": assist.TTS_MODEL, "use": "Vi's spoken answers (Listen); en-IN for English"},
        {"model": "gemini-embedding-2", "use": "Embeddings for Vector Search 2.0 (vsi-knowledge)"},
        {"model": "gemini-4-carbon", "use": "Offline safety review of SOPs (only verified lines are citable)"},
        {"model": "gemini-3.1-flash-image · gemini-3.8-flash", "use": "AI-generated illustration and 3D view (labelled)"},
    ]
    return {"target": TARGET, "counts": counts, "today": TODAY, "today_flow": TODAY_FLOW, "today_batch": TODAY_BATCH, "target_flow": TARGET_FLOW, "as_built": {"live_tools": _live_tools(), "routes": _routes(app), "models": models,
            "guardrails": ["Only safety-verified SOP lines are shown or cited", "Off-topic questions get the capability answer",
                           "Hazard in words with no photo → safety line + ask for a photo", "Never claims SAP / email was sent",
                           "Any language, never fixed in advance; English spoken with an Indian accent"]}}
