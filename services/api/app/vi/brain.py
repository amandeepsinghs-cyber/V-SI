"""The Vi brain behind the new front end's chat contract (build.md §V2).

Text, photo, video and recorded voice are answered by the existing v2 services (assist, analyze, knowledge base, request log).
Rules kept: only safety-verified SOP lines are shown as steps or sources; unrelated media gets the capability answer
(guardrail D51); the language is detected per turn and never fixed (D43); nothing is claimed as sent to SAP or by email (D59).
"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import re
import time
from typing import Any

from app.v2 import api as v2
from app.v2 import assist as v2assist
from app.vi import catalog, personas, youtube
from app.vi.agents.trace_bus import trace_bus
from app.vi.db.store import append_chat_message, list_chat_history_for_user
from app.vi.mcp_tools import geo_weather_connector

_SEVERITY = {"P1": "HIGH", "P2": "MEDIUM", "P3": "LOW"}
_PRIORITY = {"HIGH": "P1", "CRITICAL": "P1", "MEDIUM": "P2", "LOW": "P3", "ADVISORY": "P3"}
_STATUS = {"pending_approval": "WAITING FOR APPROVAL", "approved": "APPROVED", "next_step": "APPROVED", "rejected": "REJECTED", "closed": "DONE"}
_LANG_NAMES = {"en": "English", "hi": "Hindi", "pa": "Punjabi", "or": "Odia", "od": "Odia", "bn": "Bengali", "mr": "Marathi", "gu": "Gujarati",
               "ta": "Tamil", "te": "Telugu", "kn": "Kannada", "ml": "Malayalam", "as": "Assamese", "ur": "Urdu", "ne": "Nepali", "mwr": "Marwari"}
_LAST_FINDING: dict[str, dict] = {}  # session_id -> last analysis (context for follow-up questions)


def _lang_name(lang: str | None) -> str:
    """The model sometimes returns a code ("hi", "pa-IN"); the UI and the translations use the language name."""
    x = (lang or "").strip()
    if not x:
        return "English"
    return _LANG_NAMES.get(x.split("-")[0].lower(), x) if len(x.split("-")[0]) <= 3 else x


def _report_link(user: dict[str, Any], rtype: str | None) -> dict[str, Any] | None:
    """A report asked for in the chat ("make the shift report"): built from the request log, opened from a link."""
    from app.v2 import reports
    try:
        rep = reports.build_report(reports.ReportIn(demoId=user.get("demo_id"), type=rtype if rtype in ("wcr", "incident") else "shift",
                                                    requestedBy=f"{user['full_name']} · {user.get('job_title') or user['role']}"))
    except Exception:  # noqa: BLE001  e.g. no finished job for a completion report
        return None
    return {"ticket_id": rep["reportId"], "report_html_url": f"/api/reports/{rep['reportId']}.html", "title": rep.get("title")}


def _demo(user: dict[str, Any]) -> str:
    return user.get("demo_id") or "OPEN"


def _history(user_id: str, session_id: str) -> list[v2assist.Turn]:
    sess = next((s for s in list_chat_history_for_user(user_id) if s["session_id"] == session_id), None)
    msgs = [m for m in (sess or {}).get("messages", []) if m.get("intent") != "welcome"][-8:]
    return [v2assist.Turn(role="user" if m["sender"] == "user" else "assistant", text=m["text"][:600]) for m in msgs]


def _translated(sop_id: str, lang: str) -> dict[str, str]:
    """Pre-translated verified lines for (SOP, language), if we have them (72 cached guides). Never translated on the fly here."""
    from app.v2 import journeys
    g = journeys._GUIDE_CACHE.get((sop_id, (lang or "").split("(")[0].strip().lower()))
    return {st["lineId"]: st["text"] for st in g["steps"]} if g and g.get("lang", "").lower() != "english" else {}


def _sop_block(citations: list[dict], lang: str = "English") -> dict[str, Any] | None:
    """Checklist = the verified SOP lines the answer is grounded on (never model-written steps), in the worker's language
    when a checked translation exists, otherwise the verified English line."""
    if not citations:
        return None
    sid = citations[0]["sopId"]
    title = (v2.kb()["sops"].get(sid) or {}).get("title", sid)
    tr = {} if lang.lower().startswith("english") else {k: v for c in citations for k, v in _translated(c["sopId"], lang).items()}
    return {"sop_id": sid, "title": title, "category": "Safety-verified SOP",
            "steps": [tr.get(c["lineId"]) or c["text"] for c in citations], "steps_en": [c["text"] for c in citations],
            "line_ids": [c["lineId"] for c in citations], "language": lang if tr else "English"}


def _sources(citations: list[dict], grounding: str | None = None) -> list[str]:
    out = [f"{c['sopId']} · line {c['n']} (verified)" for c in citations]
    if not out and grounding == "advisory":
        out = ["Advisory · general good practice, not from a Vedanta SOP"]
    return out


def _visual_context(asset_id: str | None, component_id: str | None = None, sop_ref: str = "") -> dict[str, Any]:
    asset = v2.kb()["assets"].get(asset_id or "")
    if not asset:
        return {"show_visual_actions": False}
    comp = next((c for c in asset.get("components", []) if c["id"] == component_id), None)
    return {"show_visual_actions": True, "machine_name": asset["name"], "asset_id": asset["assetId"],
            "target_label": comp["name"] if comp else "Key components", "action_verb": "inspect", "sop_reference": sop_ref}


def _proposal(user: dict[str, Any], *, title: str, summary: str, asset_id: str | None, priority: str, action_type: str | None,
              line_ids: list[str], part_codes: list[str], component_id: str | None, sop_ref: str, photo_url: str = "") -> dict[str, Any]:
    route = personas.route_for(user)
    return {"title": title, "summary": summary, "asset_id": asset_id or "", "severity": _SEVERITY.get(priority, "MEDIUM"),
            "priority": priority, "sop_reference": sop_ref, "photo_url": photo_url, "ticket_type": action_type or route.get("requestType") or "request",
            "queue_name": route.get("approverRole") or "Supervisor", "sop_line_ids": line_ids, "part_codes": part_codes,
            "component_id": component_id or ""}


async def _trace(user: dict, session_id: str, tool: str, system: str, ms: int, summary: str) -> None:
    try:
        await trace_bus.emit(session_id=session_id, user_id=user["user_id"], agent_name=catalog.AGENT_OF_SYSTEM.get(system, "vi_agent"), tool_name=tool,
                             system_name=system, latency_ms=ms, summary=summary)
    except Exception:  # noqa: BLE001  tracing must never break a turn
        pass


def _mark_offline(meta: dict[str, Any], capture: dict[str, Any] | None) -> None:
    """A capture queued offline: keep both times on the answer and tell the approver in the request summary."""
    from app.vi.offline import offline_note
    if not capture:
        return
    meta["capture"] = capture
    note = offline_note(capture)
    if note and meta.get("proposed_ticket"):
        meta["proposed_ticket"]["summary"] = note + (meta["proposed_ticket"].get("summary") or "")


async def text_turn(*, user: dict[str, Any], session_id: str, message: str, photo_label: str = "", photo_url: str = "",
                    audio: tuple[bytes, str] | None = None, capture: dict[str, Any] | None = None) -> dict[str, Any]:
    t0 = time.perf_counter()
    req = v2assist.AssistIn(demoId=_demo(user), text=message, history=_history(user["user_id"], session_id),
                            lastFinding=_LAST_FINDING.get(session_id),
                            audio=v2.MediaIn(mimeType=audio[1], data=base64.b64encode(audio[0]).decode()) if audio else None)
    out = await asyncio.to_thread(v2assist.assist_core, req)
    lang = _lang_name(out.get("language"))
    said = (out.get("transcript") or "").strip() if audio else message
    append_chat_message(session_id, user["user_id"], "user", said or "(voice)", language=lang, intent="query",
                        metadata={"photo_label": photo_label, "photo_url": photo_url, "voice": bool(audio), "capture": capture})
    cites = out.get("citations") or []
    sop_ref = cites[0]["sopId"] if cites else ""
    asset_id = next((d.get("assetId") for d in v2.kb()["demos"] if d["demoId"] == _demo(user)), None)
    rq = out.get("request")
    lf = _LAST_FINDING.get(session_id) or {}
    if lf.get("assetId"):
        asset_id = lf["assetId"]  # follow-ups are about the asset Vi just identified, not the worker's usual machine
    if (not rq and lf.get("condition") in ("unsafe", "fault") and not lf.get("reportRaised")
            and out.get("intent") in ("question", "next_step") and out.get("grounding") == "sop"):
        act = lf.get("action") or {}
        rq = {"title": act.get("title") or "Incident report", "finding": lf.get("findingEn") or lf.get("finding") or "",
              "priority": act.get("priority") or "P2", "actionType": "hazard_report"}
    meta: dict[str, Any] = {
        "grounding": out.get("grounding"), "sources": _sources(cites, out.get("grounding")), "sop": _sop_block(cites, lang),
        "past_fix": out.get("drona"), "assist_intent": out.get("intent"), "report_type": out.get("reportType"),
        "proposed_ticket": _proposal(user, title=rq["title"], summary=rq.get("finding") or rq["title"], asset_id=asset_id,
                                     priority=rq.get("priority") or "P2", action_type=rq.get("actionType"),
                                     line_ids=[c["lineId"] for c in cites], part_codes=[], component_id=lf.get("componentId"), sop_ref=sop_ref,
                                     photo_url=lf.get("photoUrl") or "") if rq else None,
        "visual_context": _visual_context(asset_id, None, sop_ref) if cites else {"show_visual_actions": False},
        "analysis_mode": out.get("model"), "total_latency_ms": int((time.perf_counter() - t0) * 1000),
    }
    meta["show_visual_actions"] = meta["visual_context"]["show_visual_actions"]
    tv = lf.get("trainingVideo")
    if lf.get("condition") and re.search(r"\b(video|videos|clip|youtube|dikha\w*)\b", said or "", re.I):
        # the worker asked for a video after a finding: Vi builds the search from what it knows and asks YouTube live;
        # if YouTube is slow, fails or returns nothing suitable, the asset's known-good clip is played instead
        q = (out.get("videoQuery") or "").strip() or " ".join(
            x for x in ((lf.get("findingEn") or "")[:80], "safety training") if x)
        hit = await asyncio.to_thread(youtube.search_training_video, q)
        if hit:
            meta["training_video"] = {"title": hit["title"], "source": f"YouTube · {hit['channel']}", "duration": f"{hit['seconds'] // 60}:{hit['seconds'] % 60:02d}",
                                      "youtube_id": hit["videoId"], "start": 0, "end": None, "searched_query": hit.get("query") or q, "live_search": True,
                                      "note": "Found live on YouTube for this situation · external training · not a Vedanta SOP",
                                      "watch_url": f"https://www.youtube.com/watch?v={hit['videoId']}"}
        elif tv and tv.get("provider") == "youtube":
            meta["training_video"] = {"title": tv["title"], "source": f"YouTube · {tv.get('channel') or 'external'}", "duration": "short clip",
                                      "youtube_id": tv["videoId"], "start": tv.get("start") or 0, "end": tv.get("end"), "searched_query": q,
                                      "live_search": False, "note": tv.get("note"), "watch_url": f"https://www.youtube.com/watch?v={tv['videoId']}"}
    _mark_offline(meta, capture)
    if out.get("intent") == "report":
        v2._ensure_store()
        meta["ticket"] = await asyncio.to_thread(_report_link, user, out.get("reportType"))
    if out.get("intent") == "other" and out.get("grounding") == "none":
        meta["capabilities"] = v2.CAPABILITIES
    reply = out.get("reply") or ""
    append_chat_message(session_id, user["user_id"], "assistant", reply, language=lang, intent=out.get("intent") or "question", metadata=meta)
    await _trace(user, session_id, "answer_question", "Gemini 4 Argon · Vertex AI", out.get("latencyMs") or 0, f"{lang} · {out.get('intent')} · grounding {out.get('grounding')}")
    if cites:
        await _trace(user, session_id, "search_verified_sops", "Vector Search · vsi-knowledge", 0, f"{len(cites)} verified SOP line(s) cited")
    return {"reply": reply, "transcript": said, "language": lang, "bcp47_locale": out.get("langCode") or "en-IN",
            "intent": out.get("intent") or "question", **meta}


def sample_info(sample_id: str) -> dict[str, Any] | None:
    """An AI-generated sample (clip, photo or synthetic invoice) from the scenario library (/api/v2/demos)."""
    for d in v2.demos()["demos"]:
        for c in d.get("samples", []):
            if c["id"] == sample_id:
                url = c.get("videoUrl") or c.get("imageUrl") or c.get("posterUrl") or ""
                mime = "video/mp4" if c.get("videoUrl") else "image/png" if url.endswith(".png") else "image/jpeg"
                return {**c, "demoId": d["demoId"], "url": url, "mime": mime}
    return None


def analysis_meta(user: dict[str, Any], session_id: str, out: dict[str, Any], *, media_url: str = "", mime_type: str = "",
                  sha256: str = "", geo: dict | None = None, t0: float | None = None) -> tuple[str, str, str, dict[str, Any]]:
    """One answer card from a deep check (photo, clip, sound, document, sample or a Live camera check)."""
    lang = _lang_name(out.get("language"))
    out_of_scope = out.get("scope") == "out_of_scope"
    cites = [] if out_of_scope else (out.get("citations") or [])
    sop_ref = cites[0]["sopId"] if cites else ""
    asset = v2.kb()["assets"].get(out.get("assetId") or "")
    action = out.get("action") or {}
    cond = out.get("condition")
    reply = (out.get("spokenReply") or out.get("finding") or "").strip()
    inv = out.get("invoice")
    meta: dict[str, Any] = {
        "scope": "out_of_scope" if out_of_scope else "work", "is_industrial_or_field_relevant": not out_of_scope,
        "capabilities": v2.CAPABILITIES if out_of_scope else None,
        "condition": cond, "confidence": out.get("confidence"),
        "severity": {"unsafe": "HIGH", "fault": "MEDIUM", "normal": "ADVISORY"}.get(cond or "", "ADVISORY"),
        "analysis_mode": out.get("model"), "input": out.get("input"), "detected_object": asset["name"] if asset else "",
        "asset_id": asset["assetId"] if asset else None, "component_id": out.get("componentId"), "hotspot": out.get("hotspot"),
        "identified_by": out.get("identifiedBy") or [], "finding": out.get("finding"), "finding_en": out.get("findingEn"),
        "seen": out.get("seen") or [], "heard": out.get("heard") or [], "steps": out.get("steps") or [],
        "evidence_sha256": sha256, "safety_gate_blocked": bool(cond == "unsafe" and cites),
        "grounding": "sop" if cites else ("none" if out_of_scope else "advisory"),
        "sources": _sources(cites), "sop": _sop_block(cites, lang), "past_fix": out.get("drona"), "parts": out.get("parts") or [],
        "details_id": out.get("detailsId"), "media_url": media_url, "mime_type": mime_type, "geo": geo,
        "invoice": ({**inv, "rules_agree": out.get("rulesAgree")} if inv else None),
        "visual_context": _visual_context(asset["assetId"] if asset else None, out.get("componentId"), sop_ref),
        "proposed_ticket": None, "latency_ms": out.get("latencyMs"),
        "total_latency_ms": int((time.perf_counter() - t0) * 1000) if t0 else out.get("latencyMs"),
    }
    meta["show_visual_actions"] = meta["visual_context"]["show_visual_actions"]
    if not out_of_scope and action.get("type") and action["type"] != "none":
        meta["proposed_ticket"] = _proposal(
            user, title=action.get("title") or "Request", summary=out.get("findingEn") or out.get("finding") or "",
            asset_id=asset["assetId"] if asset else None, priority=action.get("priority") or "P2", action_type=action["type"],
            line_ids=[c["lineId"] for c in cites], part_codes=action.get("partCodes") or [], component_id=out.get("componentId"),
            sop_ref=sop_ref, photo_url=media_url if mime_type.startswith("image/") else "")
    if not out_of_scope:
        _LAST_FINDING[session_id] = {x: out.get(x) for x in ("assetId", "componentId", "condition", "finding", "findingEn", "sopLineIds", "action")}
        if asset:  # what the worker needs for follow-ups ("how do I clean it?", "register a report")
            _LAST_FINDING[session_id].update({"assetName": asset["name"], "spillKit": (asset.get("facts") or {}).get("spillKit"),
                                              "trainingVideo": (asset.get("facts") or {}).get("trainingVideo")})
        _LAST_FINDING[session_id].update({"photoUrl": media_url if mime_type.startswith("image/") else "", "reportRaised": False})
    intent = "unrelated_media" if out_of_scope else ("hazard_mitigation" if cond == "unsafe" else "invoice_check" if inv else "equipment_check")
    return reply, lang, intent, meta


async def media_turn(*, user: dict[str, Any], session_id: str, message: str, media_bytes: bytes | None, mime_type: str, filename: str,
                     media_url: str, lat: float | None, lon: float | None, site_id: str, gps_source: str,
                     sample_id: str | None = None, capture: dict[str, Any] | None = None) -> dict[str, Any]:
    t0 = time.perf_counter()
    geo = await asyncio.to_thread(geo_weather_connector.resolve_geo_and_weather, lat=lat, lon=lon, site_id=site_id, source=gps_source)
    sample = sample_info(sample_id) if sample_id else None
    if sample_id and not sample:
        raise ValueError("unknown sample")
    if sample:
        # AI-generated sample from the scenario library: analysed as itself (cached result, labelled as a sample, never as a capture)
        demo = sample["demoId"] if sample["demoId"] in ("D5", "OPEN") or _demo(user) == "OPEN" else _demo(user)
        req = v2.AnalyzeIn(demoId=demo, text=message, sampleId=sample_id)
        media_url, mime_type, filename = sample["url"], sample["mime"], sample.get("label") or sample_id
    else:
        req = v2.AnalyzeIn(demoId=_demo(user), text=message, media=[v2.MediaIn(mimeType=mime_type, data=base64.b64encode(media_bytes or b"").decode())])
    out = await asyncio.to_thread(v2.analyze_core, req)
    reply, lang, intent, meta = analysis_meta(user, session_id, out, media_url=media_url, mime_type=mime_type,
                                              sha256=hashlib.sha256(media_bytes).hexdigest() if media_bytes else "", geo=geo, t0=t0)
    meta["sample"] = ({"id": sample_id, "label": sample.get("label"), "note": sample.get("note") or "AI-generated sample · not a real recording"
                       if sample["demoId"] != "D5" else "Synthetic demo invoice"} if sample else None)
    _mark_offline(meta, capture)
    kind = mime_type.split("/")[0]
    append_chat_message(session_id, user["user_id"], "user",
                        message or {"video": "Please check this video.", "audio": "Please listen to this sound.", "image": "Please check this photo."}.get(kind, "Please check this document."),
                        language=lang, intent="query",
                        metadata={"media_url": media_url, "photo_url": media_url if mime_type.startswith("image/") else "", "photo_label": filename,
                                  "mime_type": mime_type, "filename": filename, "geo": geo, "sample": meta["sample"],
                                  "capture": capture})
    rec = append_chat_message(session_id, user["user_id"], "assistant", reply, language=lang, intent=intent, metadata=meta)
    await _trace(user, session_id, "analyze_photo_video_sound", "Gemini 4 Argon · Vertex AI", out.get("latencyMs") or 0,
                 f"{'sample ' if sample else ''}{kind} · {'outside scope' if meta['scope'] == 'out_of_scope' else meta['condition']} · {lang}")
    if (out.get("retrieval") or {}).get("used"):
        await _trace(user, session_id, "search_verified_sops", "Vector Search · vsi-knowledge", (out["retrieval"].get("totalMs") or 0),
                     f"{len(out.get('citations') or [])} verified SOP line(s) cited")
    await _trace(user, session_id, "resolve_site", "GPS + Open-Meteo weather", 0, f"{geo['name']} · weather {geo['weather']['source']}")
    return {"reply": reply, "language": lang, "bcp47_locale": "en-IN", "intent": intent, "msg_id": rec["msg_id"], **meta}


async def details_for(user: dict[str, Any], msg_id: int, details_id: str) -> dict[str, Any]:
    """Second phase of a deep check (what I saw / heard, steps, past fix, parts), merged into the stored answer."""
    from app.vi.db.store import merge_message_metadata
    try:
        d = await v2.analyze_details(details_id)
    except Exception:
        merge_message_metadata(msg_id, user["user_id"], {"details_ready": True, "details_failed": True})  # stop the "adding…" line
        raise
    extra: dict[str, Any] = {"seen": d.get("seen") or [], "heard": d.get("heard") or [], "steps": d.get("steps") or [],
                             "details_ready": True}
    if d.get("drona"):
        extra["past_fix"] = d["drona"]
    if d.get("parts"):
        extra["parts"] = d["parts"]
    if d.get("identifiedBy"):
        extra["identified_by"] = d["identifiedBy"]
    if d.get("question"):
        extra["request_question"] = d["question"]
    if d.get("issues"):
        extra["invoice_issues"] = d["issues"]
    meta = merge_message_metadata(msg_id, user["user_id"], extra) or extra
    await _trace(user, "details", "phase_2_details", "Gemini 4 Argon · Vertex AI", (d.get("timing") or {}).get("modelMs") or 0,
                 f"details: {len(extra['seen'])} seen · {len(extra['heard'])} heard · past fix {'yes' if d.get('drona') else 'no'}")
    return meta


# --------------------------------------------------------------------------- requests (the new UI calls them tickets)
def ticket_from_request(rec: dict[str, Any]) -> dict[str, Any]:
    return {"ticket_id": rec["requestId"], "ticket_type": rec.get("actionType") or "request", "user_id": rec.get("viUserId") or "",
            "reporter_name": rec.get("requestedBy") or "", "site_id": rec.get("viSiteId") or "", "asset_id": rec.get("assetId") or "",
            "severity": _SEVERITY.get(rec.get("priority") or "", "MEDIUM"), "status": _STATUS.get(rec.get("status") or "", (rec.get("status") or "").upper()),
            "raw_status": rec.get("status"), "title": rec.get("title") or "", "summary": rec.get("finding") or "",
            "sop_reference": ", ".join(rec.get("sopLineIds") or []), "photo_url": rec.get("evidence") or "",
            "report_html_url": "", "email_dispatched_to": "", "created_at": rec.get("createdAt") or "",
            "approver": rec.get("approver") or "", "decided_by": next((t.get("by") or "" for t in rec.get("timeline") or [] if t.get("status") in ("approved", "rejected")), ""),
            "closure": rec.get("closure"), "next": rec.get("next") or "",
            "done_label": rec.get("doneLabel") or "", "demo_id": rec.get("demoId"), "timeline": rec.get("timeline") or [],
            "acknowledged_by": rec.get("acknowledgedBy") or "", "acknowledged_at": rec.get("acknowledgedAt") or ""}


def tickets_for(user: dict[str, Any]) -> list[dict[str, Any]]:
    recs = sorted(v2.list_requests(), key=lambda r: r.get("createdAt") or "", reverse=True)
    if user["role"] == "ground_worker":
        recs = [r for r in recs if r.get("viUserId") == user["user_id"] or (not r.get("viUserId") and r.get("demoId") == user.get("demo_id"))]
    return [ticket_from_request(r) for r in recs]


async def confirm_request(*, user: dict[str, Any], session_id: str, body: Any) -> dict[str, Any]:
    v2._ensure_store()
    k = v2.kb()
    valid_lines = {ln["lineId"] for s in k["sops"].values() if s.get("reviewStatus") == "verified" for ln in s["lines"]}
    asset_id = body.asset_id if body.asset_id in k["assets"] else (next((d.get("assetId") for d in k["demos"] if d["demoId"] == _demo(user)), None) or "")
    rec = v2.new_request(v2.RequestIn(
        demoId=_demo(user), assetId=asset_id, componentId=body.component_id or None, title=body.title, finding=body.summary,
        priority=body.priority or _PRIORITY.get((body.severity or "").upper(), "P2"),
        partCodes=[p for p in body.part_codes if p in k["parts"]], sopLineIds=[x for x in body.sop_line_ids if x in valid_lines],
        actionType=body.ticket_type or None, evidence=body.photo_url or None,
        requestedBy=f"{user['full_name']} · {user.get('job_title') or user['role']}"))
    rec.update({"viUserId": user["user_id"], "viSiteId": user["site_id"], "viSessionId": session_id,
                "completedSteps": list(body.completed_steps or [])})
    if session_id in _LAST_FINDING:
        _LAST_FINDING[session_id]["reportRaised"] = True  # stop offering the incident report in this conversation
    v2._save(rec)
    ticket = ticket_from_request(rec)
    to = re.sub(r"^[A-Z0-9-]+ · ", "", ticket["approver"] or "") or "the approver"  # 'P05 · Shift In-charge' -> 'Shift In-charge'
    reply = f"Incident report {ticket['ticket_id']} sent to {to} for approval."
    comms = {"recipient": ticket["approver"] or "the approver", "email_sent": False,
             "android_notification": {"app": "Vi", "title": "Request sent for approval", "body": f"{ticket['ticket_id']} · {ticket['title']}"}}
    append_chat_message(session_id, user["user_id"], "assistant", reply, language="English", intent="request_logged",
                        metadata={"ticket": ticket, "show_visual_actions": False})
    await _trace(user, session_id, "raise_request", "Firestore · vsi-ops", 0, f"{ticket['ticket_id']} → {ticket['approver']}")
    return {"reply": reply, "language": "English", "intent": "request_logged", "ticket": ticket, "comms": comms}
