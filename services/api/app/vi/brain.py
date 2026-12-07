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
from app.vi import catalog, hazards, personas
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
    hist = _history(user["user_id"], session_id)
    req = v2assist.AssistIn(demoId=_demo(user), text=message, history=hist,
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
    hcard = hazards.resolve_hazard(
        f"{said} {photo_label}".strip(),
        recent_texts=[t.text for t in hist if getattr(t, "role", "user") == "user"],
        sop_id=sop_ref or None,
    )
    proposed = (
        _proposal(user, title=rq["title"], summary=rq.get("finding") or rq["title"], asset_id=asset_id,
                  priority=rq.get("priority") or "P2", action_type=rq.get("actionType"),
                  line_ids=[c["lineId"] for c in cites], part_codes=[], component_id=None, sop_ref=sop_ref)
        if rq else None
    )
    sop_block = _sop_block(cites, lang)
    explicit_ticket_ask = bool(
        re.search(
            r"\b(raise|send|submit|create|file|dispatch|log)\b.*(ticket|request|report|alert|supervisor|manager)"
            r"|\b(abrupt|gushing|burst|evacuat|fire\s*is\s*out|extinguished|spill\s*contained|all\s*steps?\s*(done|checked))\b",
            said or "",
            re.I,
        )
    )
    if hcard:
        branch = hcard["active_branch"]
        can_local = bool(branch.get("can_handle_locally", True))
        if not can_local:
            v2._ensure_store()
            geo_now = await asyncio.to_thread(geo_weather_connector.resolve_geo_and_weather, site_id=user["site_id"])
            tk_rec = await asyncio.to_thread(
                _dispatch_critical_ticket_sync,
                user=user,
                session_id=session_id,
                hcard=hcard,
                meta={"asset_id": asset_id, "finding": branch["summary"], "finding_en": branch["summary"]},
                media_url=photo_url,
                geo=geo_now,
            )
            proposed = None
            meta_dispatched_text_tk = tk_rec
        else:
            meta_dispatched_text_tk = None
        # Progressive safety rule: NEVER shove a ticket approval card on Turn 1 while the worker is still saving themselves,
        # unless it is non-actionable (dispatched immediately above) or worker explicitly asks / major_abrupt.
        if can_local and not proposed and (explicit_ticket_ask or hcard.get("severity") == "major_abrupt"):
            tk = branch["ticket"]
            proposed = _proposal(
                user, title=tk["title"], summary=tk["finding"], asset_id=asset_id,
                priority=tk["priority"], action_type=tk["action_type"],
                line_ids=[ln["lineId"] for ln in hcard.get("verified_sop_lines", [])[:3]],
                part_codes=[], component_id=None, sop_ref=hcard["sop_id"],
            )
        if not sop_block:
            sop_block = {
                "sop_id": hcard["sop_id"],
                "title": hcard["title"],
                "category": hcard["category"],
                "steps": branch["steps"],
                "steps_en": branch["steps"],
                "line_ids": [ln["lineId"] for ln in hcard.get("verified_sop_lines", [])[:5]],
                "language": "English",
            }
    meta: dict[str, Any] = {
        "grounding": "sop" if (cites or hcard) else out.get("grounding"),
        "sources": _sources(cites, out.get("grounding")) or ([f"{hcard['sop_id']} · verified hazard playbook"] if hcard else []),
        "sop": sop_block,
        "hazard_card": hcard,
        "can_handle_locally": bool((hcard.get("active_branch") or {}).get("can_handle_locally", True)) if hcard else True,
        "past_fix": out.get("drona"), "assist_intent": out.get("intent"), "report_type": out.get("reportType"),
        "proposed_ticket": proposed,
        **({"ticket": meta_dispatched_text_tk, "dispatched_ticket": meta_dispatched_text_tk} if hcard and meta_dispatched_text_tk else {}),
        "visual_context": _visual_context(asset_id, None, sop_ref) if (cites or hcard) else {"show_visual_actions": False},
        "analysis_mode": out.get("model"), "total_latency_ms": int((time.perf_counter() - t0) * 1000),
    }
    meta["show_visual_actions"] = bool(hcard or meta["visual_context"]["show_visual_actions"])
    _mark_offline(meta, capture)
    if out.get("intent") == "report":
        v2._ensure_store()
        meta["ticket"] = await asyncio.to_thread(_report_link, user, out.get("reportType"))
    if out.get("intent") == "other" and out.get("grounding") == "none" and not hcard:
        meta["capabilities"] = v2.CAPABILITIES
    reply = out.get("reply") or ""
    append_chat_message(session_id, user["user_id"], "assistant", reply, language=lang, intent=out.get("intent") or "question", metadata=meta)
    await _trace(user, session_id, "answer_question", "Gemini 4 Argon · Vertex AI", out.get("latencyMs") or 0,
                 f"{lang} · {out.get('intent')} · grounding {meta['grounding']}" + (f" · hazard:{hcard['hazard_id']}" if hcard else ""))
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
                  sha256: str = "", geo: dict | None = None, t0: float | None = None,
                  message: str = "", sample_id: str | None = None) -> tuple[str, str, str, dict[str, Any]]:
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
    hcard = None if (out_of_scope or inv) else hazards.resolve_hazard(
        f"{message} {out.get('finding') or ''} {out.get('findingEn') or ''} {reply}".strip(),
        sop_id=sop_ref or None,
        sample_id=sample_id,
        severity_hint="major_abrupt" if cond == "unsafe" and any(w in f"{out.get('finding') or ''} {out.get('findingEn') or ''}".lower() for w in ("major", "molten", "spreading", "uncontrol", "evacuat")) else None,
    )
    identified_label = asset["name"] if asset else (hcard["title"] if hcard else (out.get("componentId") or "Field Observation"))
    if media_url and identified_label and identified_label.lower() not in reply[:70].lower() and not reply.lower().startswith("identified:"):
        reply = f"Identified: {identified_label}. {reply}".strip()
    can_handle_locally = bool((hcard.get("active_branch") or {}).get("can_handle_locally", True)) if hcard else True
    facility_note = (geo or {}).get("facility_summary") or ""
    if not out_of_scope and cond == "unsafe" and facility_note and not hcard_missing_geo(reply, geo):
        nearest_asm = (geo or {}).get("nearest_assembly") or ""
        if nearest_asm and nearest_asm.split("(")[0].strip().lower() not in reply.lower():
            reply = f"{reply} Location: {(geo or {}).get('building') or (geo or {}).get('name', '')}. Safe assembly: {nearest_asm}."
    meta: dict[str, Any] = {
        "scope": "out_of_scope" if out_of_scope else "work", "is_industrial_or_field_relevant": not out_of_scope,
        "capabilities": v2.CAPABILITIES if out_of_scope else None,
        "condition": cond, "confidence": out.get("confidence"),
        "severity": {"unsafe": "HIGH", "fault": "MEDIUM", "normal": "ADVISORY"}.get(cond or "", "ADVISORY"),
        "analysis_mode": out.get("model"), "input": out.get("input"), "detected_object": identified_label,
        "identified_label": identified_label, "can_handle_locally": can_handle_locally, "geo_guidance": facility_note,
        "asset_id": asset["assetId"] if asset else None, "component_id": out.get("componentId"), "hotspot": out.get("hotspot"),
        "identified_by": out.get("identifiedBy") or [], "finding": out.get("finding"), "finding_en": out.get("findingEn"),
        "seen": out.get("seen") or [], "heard": out.get("heard") or [], "steps": out.get("steps") or [],
        "evidence_sha256": sha256, "safety_gate_blocked": bool(cond == "unsafe" and cites),
        "grounding": "sop" if cites else ("none" if out_of_scope else "advisory"),
        "sources": _sources(cites), "sop": _sop_block(cites, lang), "hazard_card": hcard,
        "past_fix": out.get("drona"), "parts": out.get("parts") or [],
        "details_id": out.get("detailsId"), "media_url": media_url, "mime_type": mime_type, "geo": geo,
        "invoice": ({**inv, "rules_agree": out.get("rulesAgree")} if inv else None),
        "visual_context": _visual_context(asset["assetId"] if asset else None, out.get("componentId"), sop_ref),
        "proposed_ticket": None, "latency_ms": out.get("latencyMs"),
        "total_latency_ms": int((time.perf_counter() - t0) * 1000) if t0 else out.get("latencyMs"),
    }
    meta["show_visual_actions"] = bool(hcard or meta["visual_context"]["show_visual_actions"])
    # Critical non-actionable emergency (e.g. Molten Metal Spill, uncontrolled fire): dispatch teams IMMEDIATELY!
    explicit_escalate = bool(
        re.search(r"\b(ticket|escalat|dispatch|submit|send\s*(to|request)|evacuat|abrupt|gushing|burst|molten)\b", message or "", re.I)
    )
    if not out_of_scope and cond == "unsafe" and hcard:
        v2._publish({
            "type": "early_alert",
            "alert": {
                "alert_id": f"ALRT-{int(time.time()) % 100000:05d}",
                "hazard_id": hcard["hazard_id"],
                "title": f"Live Hazard Detected: {hcard['title']}",
                "summary": (out.get("findingEn") or out.get("finding") or hcard["active_branch"]["summary"])[:320],
                "severity": "P1",
                "reporter_name": user["full_name"],
                "site_id": user["site_id"],
                "building": (geo or {}).get("building") or "",
                "photo_url": media_url if mime_type.startswith("image/") else "",
                "created_at": v2._now(),
            },
        })
        meta["manager_early_alert"] = True
        if not can_handle_locally:
            meta["auto_dispatch_required"] = True
    if not out_of_scope and not meta.get("auto_dispatch_required") and action.get("type") and action["type"] != "none" and (explicit_escalate or not hcard):
        meta["proposed_ticket"] = _proposal(
            user, title=action.get("title") or "Request", summary=out.get("findingEn") or out.get("finding") or "",
            asset_id=asset["assetId"] if asset else None, priority=action.get("priority") or "P2", action_type=action["type"],
            line_ids=[c["lineId"] for c in cites], part_codes=action.get("partCodes") or [], component_id=out.get("componentId"),
            sop_ref=sop_ref, photo_url=media_url if mime_type.startswith("image/") else "")
    if not out_of_scope:
        _LAST_FINDING[session_id] = {x: out.get(x) for x in ("assetId", "componentId", "condition", "finding", "findingEn", "sopLineIds", "action")}
    intent = "unrelated_media" if out_of_scope else ("hazard_mitigation" if cond == "unsafe" else "invoice_check" if inv else "equipment_check")
    return reply, lang, intent, meta


def hcard_missing_geo(reply: str, geo: dict | None) -> bool:
    return not geo or not geo.get("building")


def _dispatch_critical_ticket_sync(*, user: dict[str, Any], session_id: str, hcard: dict[str, Any], meta: dict[str, Any],
                                  media_url: str, geo: dict[str, Any] | None) -> dict[str, Any]:
    """Immediately raises & dispatches an urgent P1 emergency ticket when manual containment is prohibited."""
    try:
        asyncio.get_running_loop()
        v2._ensure_store()
    except RuntimeError:
        pass
    branch = hcard.get("active_branch") or {}
    tk = branch.get("ticket") or {}
    queue_name = tk.get("approver") or "Emergency Response & Shift Supervisor"
    atts = [media_url] if media_url else []
    rec = v2.new_request(v2.RequestIn(
        demoId=_demo(user),
        assetId=meta.get("asset_id") or (f"ZONE: {(geo or {}).get('building') or user['site_id']}"),
        componentId=meta.get("component_id"),
        title=tk.get("title") or f"URGENT P1: {hcard['title']} — Immediate Dispatch",
        finding=(tk.get("finding") or meta.get("finding_en") or meta.get("finding") or hcard["title"])[:600],
        priority="P1",
        partCodes=[],
        sopLineIds=[ln["lineId"] for ln in hcard.get("verified_sop_lines", [])[:4]],
        actionType=tk.get("action_type") or "stop_work",
        evidence=media_url or None,
        requestedBy=f"{user['full_name']} · {user.get('job_title') or user['role']}",
    ))
    rec.update({
        "status": "approved",
        "viUserId": user["user_id"],
        "viSiteId": user["site_id"],
        "viSessionId": session_id,
        "queueName": queue_name,
        "hazardId": hcard["hazard_id"],
        "canHandleLocally": False,
        "geo": geo,
        "attachments": atts,
        "doneLabel": f"Immediate Team Dispatch → {queue_name}",
        "completedSteps": [f"Identified non-actionable critical hazard ({hcard['title']}) · evacuation active", *(branch.get("steps") or [])[:2]],
    })
    rec.setdefault("timeline", []).append({
        "at": v2._now(),
        "status": "auto_dispatched",
        "by": "Vi Emergency Dispatch Engine",
        "note": f"Non-actionable P1 hazard auto-dispatched immediately to {queue_name}",
    })
    v2._save(rec)
    try:
        from app.v2 import reports as v2reports
        rep = v2reports.build_report(
            v2reports.ReportIn(demoId=rec.get("demoId"), type="incident", requestId=rec["requestId"], requestedBy=user["full_name"]),
        )
        rec["reportId"] = rep["reportId"]
        rec["reportHtmlUrl"] = f"/api/reports/{rep['reportId']}.html"
        v2._save(rec)
    except Exception:  # noqa: BLE001
        pass
    v2._publish({"type": "request", "request": rec})
    return ticket_from_request(rec)


async def media_turn(*, user: dict[str, Any], session_id: str, message: str, media_bytes: bytes | None, mime_type: str, filename: str,
                     media_url: str, lat: float | None, lon: float | None, site_id: str, gps_source: str,
                     zone_id: str | None = None, sample_id: str | None = None, capture: dict[str, Any] | None = None) -> dict[str, Any]:
    t0 = time.perf_counter()
    geo = await asyncio.to_thread(geo_weather_connector.resolve_geo_and_weather, lat=lat, lon=lon, site_id=site_id, zone_id=zone_id, source=gps_source)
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
                                              sha256=hashlib.sha256(media_bytes).hexdigest() if media_bytes else "", geo=geo, t0=t0,
                                              message=message, sample_id=sample_id)
    if meta.get("auto_dispatch_required") and meta.get("hazard_card"):
        v2._ensure_store()
        tk = await asyncio.to_thread(
            _dispatch_critical_ticket_sync,
            user=user,
            session_id=session_id,
            hcard=meta["hazard_card"],
            meta=meta,
            media_url=media_url,
            geo=geo,
        )
        meta["ticket"] = tk
        meta["dispatched_ticket"] = tk
        reply = f"{reply} 🚨 Dispatched immediately to {tk['queue_name']} ({tk['ticket_id']}). Evacuate & follow {meta['hazard_card']['sop_id']}."
        await _trace(user, session_id, "auto_dispatch_p1", "Emergency Dispatch Engine", 0, f"{tk['ticket_id']} → {tk['queue_name']}")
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
    ev = rec.get("evidence") or ""
    photo = ev if (ev.startswith("/") or ev.startswith("http")) else ""
    attachments = list(rec.get("attachments") or [])
    if photo and photo not in attachments:
        attachments.insert(0, photo)
    return {"ticket_id": rec["requestId"], "ticket_type": rec.get("actionType") or "request", "user_id": rec.get("viUserId") or "",
            "reporter_name": rec.get("requestedBy") or "", "site_id": rec.get("viSiteId") or "", "asset_id": rec.get("assetId") or "",
            "priority": rec.get("priority") or "P2",
            "severity": _SEVERITY.get(rec.get("priority") or "", "MEDIUM"), "status": _STATUS.get(rec.get("status") or "", (rec.get("status") or "").upper()),
            "raw_status": rec.get("status"), "title": rec.get("title") or "", "summary": rec.get("finding") or "",
            "sop_reference": ", ".join(rec.get("sopLineIds") or []), "photo_url": photo, "attachments": attachments,
            "completed_steps": list(rec.get("completedSteps") or []),
            "queue_name": rec.get("queueName") or rec.get("approver") or "Shift Operations & HSE Queue",
            "corrective_action": rec.get("correctiveAction") or "",
            "can_handle_locally": rec.get("canHandleLocally", True),
            "hazard_id": rec.get("hazardId") or "",
            "geo": rec.get("geo"),
            "report_id": rec.get("reportId") or "",
            "report_html_url": rec.get("reportHtmlUrl") or "",
            "continuous_learning_id": rec.get("continuousLearningId") or "",
            "email_dispatched_to": "", "created_at": rec.get("createdAt") or "",
            "approver": rec.get("approver") or "", "decided_by": next((t.get("by") or "" for t in rec.get("timeline") or [] if t.get("status") in ("approved", "rejected")), ""),
            "closure": rec.get("closure"), "next": rec.get("next") or "",
            "done_label": rec.get("doneLabel") or "", "demo_id": rec.get("demoId"), "timeline": rec.get("timeline") or [],
            "acknowledged_by": rec.get("acknowledgedBy") or "", "acknowledged_at": rec.get("acknowledgedAt") or ""}


def tickets_for(user: dict[str, Any]) -> list[dict[str, Any]]:
    recs = sorted(v2.list_requests(), key=lambda r: r.get("createdAt") or "", reverse=True)
    if user["role"] == "ground_worker":
        # Strict RBAC: each ground worker ONLY sees tickets they themselves raised; Managers & Operations Head see all tickets.
        recs = [r for r in recs if r.get("viUserId") == user["user_id"]]
    return [ticket_from_request(r) for r in recs]


async def confirm_request(*, user: dict[str, Any], session_id: str, body: Any) -> dict[str, Any]:
    v2._ensure_store()
    k = v2.kb()
    valid_lines = {ln["lineId"] for s in k["sops"].values() if s.get("reviewStatus") == "verified" for ln in s["lines"]}
    asset_id = body.asset_id if body.asset_id in k["assets"] else (next((d.get("assetId") for d in k["demos"] if d["demoId"] == _demo(user)), None) or "")
    atts = [str(a) for a in (getattr(body, "attachments", None) or []) if str(a).strip()]
    primary_photo = body.photo_url or (atts[0] if atts else "")
    if primary_photo and primary_photo not in atts:
        atts.insert(0, primary_photo)
    rec = v2.new_request(v2.RequestIn(
        demoId=_demo(user), assetId=asset_id, componentId=body.component_id or None, title=body.title, finding=body.summary,
        priority=body.priority or _PRIORITY.get((body.severity or "").upper(), "P2"),
        partCodes=[p for p in body.part_codes if p in k["parts"]], sopLineIds=[x for x in body.sop_line_ids if x in valid_lines],
        actionType=body.ticket_type or None, evidence=primary_photo or None,
        requestedBy=f"{user['full_name']} · {user.get('job_title') or user['role']}"))
    geo_now = getattr(body, "geo", None) or await asyncio.to_thread(geo_weather_connector.resolve_geo_and_weather, site_id=user["site_id"])
    rec.update({"viUserId": user["user_id"], "viSiteId": user["site_id"], "viSessionId": session_id,
                "completedSteps": list(body.completed_steps or []),
                "attachments": atts,
                "geo": geo_now,
                "hazardId": getattr(body, "hazard_id", "") or "",
                "canHandleLocally": getattr(body, "can_handle_locally", True),
                "correctiveAction": getattr(body, "corrective_action", "") or "",
                "queueName": body.queue_name or rec.get("approver") or "Shift Supervisor & HSE Queue"})
    v2._save(rec)
    ticket = ticket_from_request(rec)
    reply = f"Request {ticket['ticket_id']} sent to {ticket['approver'] or 'the approver'} for approval."
    comms = {"recipient": ticket["approver"] or "the approver", "email_sent": False,
             "android_notification": {"app": "Vi", "title": "Request sent for approval", "body": f"{ticket['ticket_id']} · {ticket['title']}"}}
    append_chat_message(session_id, user["user_id"], "assistant", reply, language="English", intent="request_logged",
                        metadata={"ticket": ticket, "show_visual_actions": False})
    await _trace(user, session_id, "raise_request", "Firestore · vsi-ops", 0, f"{ticket['ticket_id']} → {ticket['approver']}")
    return {"reply": reply, "language": "English", "intent": "request_logged", "ticket": ticket, "comms": comms}
