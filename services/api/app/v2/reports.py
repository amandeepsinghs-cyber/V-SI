"""Vi field / shift report (WCR-style), V05 · build.md §G4 · gaps.md G-07/G-08/G-18.

POST /api/v2/reports        build a report from the live request log (+ the session's findings): KPIs, per-vertical roll-up,
                            every request with its approval timeline and verified SOP citations, and a short executive
                            summary written by Gemini ONLY from those records (deterministic fallback if the model fails).
GET  /api/v2/reports/{id}   the stored report (Firestore on Cloud Run, so any instance can serve the share link)

Email: the web app opens a prefilled message to the recipient (mail client or Gmail compose). Automatic server-side sending
needs a sanctioned mail credential (Gmail API with Workspace domain-wide delegation granted by an org admin); until then the
report says so plainly (`email.mode = "compose"`).
"""

from __future__ import annotations

import asyncio
import datetime as dt
import json
import os
import uuid

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.v2 import api as v2
from app.v2 import genai

router = APIRouter(prefix="/api/v2", tags=["reports"])
RECIPIENT = os.environ.get("VSI_REPORT_TO", "amandeepsinghs@google.com")
SITE = "Hindustan Zinc · Rampura Agucha (demo data)"
IST = dt.timezone(dt.timedelta(hours=5, minutes=30))

STATUS = {"pending_approval": "Waiting for approval", "approved": "Approved", "rejected": "Rejected", "next_step": "Approved · next step started"}


class ReportIn(BaseModel):
    demoId: str | None = None        # None / "all" = every vertical
    findings: list[dict] = []        # compact findings from this session (client)
    requestedBy: str = ""
    requestIds: list[str] = []       # optional: only these requests (e.g. this worker's)
    type: str = "shift"              # D46: shift | wcr (work-completion report for one approved job) | incident
    requestId: str | None = None     # wcr / incident: the job (default: latest matching request)


def _shift(now: dt.datetime) -> str:
    h = now.astimezone(IST).hour
    return "A (06:00–14:00)" if 6 <= h < 14 else "B (14:00–22:00)" if 14 <= h < 22 else "C (22:00–06:00)"


def _parse(ts: str | None) -> dt.datetime | None:
    try:
        return dt.datetime.fromisoformat(ts) if ts else None
    except ValueError:
        return None


def build_job_report(req: ReportIn) -> dict:
    """WCR (as in Urvi/Drishti) or incident report for ONE job, from the request record + verified knowledge."""
    k = v2.kb()
    recs = v2.STORE.all()
    rec = v2.STORE.get(req.requestId) if req.requestId else None
    if not rec:
        pool = [r for r in recs if (req.type == "wcr" and r.get("status") in ("approved", "next_step", "closed")) or
                (req.type == "incident" and r.get("actionType") in ("hazard_report", "stop_work", "ground_support_request", "sick_wagon_request"))]
        pool = [r for r in pool if not req.requestIds or r["requestId"] in set(req.requestIds)] or pool
        rec = pool[0] if pool else None
    if not rec:
        raise ValueError("no approved job to report on yet" if req.type == "wcr" else "no incident / hazard request yet")
    lines_by_id = {ln["lineId"]: (sid, ln) for sid, s_ in k["sops"].items() if s_.get("reviewStatus") == "verified" for ln in s_["lines"]}
    cites = [{"sopId": lines_by_id[x][0], "lineId": x, "n": lines_by_id[x][1]["n"], "text": lines_by_id[x][1]["text"]}
             for x in (rec.get("sopLineIds") or []) if x in lines_by_id]
    asset = k["assets"].get(rec.get("assetId") or "")
    parts = [k["parts"][p_] for p_ in rec.get("partCodes") or [] if p_ in k["parts"]]
    drona = next((d for d in v2.drona_all() if d["cardId"] == (rec.get("closure") or {}).get("dronaId")), None) or next(
        (d for d in v2.drona_all() if asset and d["assetId"] == asset["assetId"] and d.get("componentId") == rec.get("componentId")), None)
    tl = rec.get("timeline") or []
    dec = next((t for t in tl if t.get("status") in ("approved", "rejected")), None)
    ev = rec.get("evidence") or ""
    atts: list[str] = list(dict.fromkeys(str(x) for x in (rec.get("attachments") or []) if str(x).strip()))
    if (ev.startswith("/") or ev.startswith("http")) and ev not in atts:
        atts.insert(0, ev)
    photos = list(dict.fromkeys(a for a in atts if not a.lower().endswith((".mp4", ".webm", ".mov"))))
    videos = list(dict.fromkeys(a for a in atts if a.lower().endswith((".mp4", ".webm", ".mov"))))
    if videos and not photos:
        try:
            import subprocess
            from pathlib import Path

            v0 = videos[0]
            if v0.startswith("/media/sample_media/uploads/"):
                up_dir = Path(__file__).resolve().parents[4] / "data" / "sample_media" / "uploads"
                vp = up_dir / Path(v0).name
                if vp.exists():
                    tp = vp.with_suffix(".jpg")
                    if not tp.exists():
                        subprocess.run(
                            ["ffmpeg", "-y", "-ss", "00:00:01", "-i", str(vp), "-frames:v", "1", "-q:v", "3", str(tp)],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=5, check=False,
                        )
                    if tp.exists():
                        photos.append(f"/media/sample_media/uploads/{tp.name}")
        except Exception:  # noqa: BLE001
            pass
    gps_zone = rec.get("geo")
    if not gps_zone:
        try:
            from app.vi.mcp_tools import geo_weather_connector

            gps_zone = geo_weather_connector.resolve_geo_and_weather(site_id=rec.get("viSiteId") or "SITE-RA")
        except Exception:  # noqa: BLE001
            gps_zone = None
    completed_steps = list(rec.get("completedSteps") or [])
    corrective_action = (rec.get("correctiveAction") or (dec.get("note") if dec else "") or "").strip()
    queue_name = rec.get("queueName") or rec.get("approver") or "Shift Operations & HSE Queue"

    facts = {
        "type": req.type,
        "request": {x: rec.get(x) for x in ("requestId", "title", "finding", "priority", "status", "approver", "requestedBy",
                                            "createdAt", "evidence", "closure", "actionType", "doneLabel")},
        "queueName": queue_name,
        "correctiveAction": corrective_action,
        "completedSteps": completed_steps,
        "machine": {x: asset.get(x) for x in ("assetId", "name", "serialNumber", "zone")} if asset else rec.get("assetId"),
        "location": {
            "site": (gps_zone or {}).get("name"),
            "building": (gps_zone or {}).get("building"),
            "nearestAssembly": (gps_zone or {}).get("nearest_assembly"),
            "extinguishers": [s.get("type") + " @ " + s.get("location", "") for s in ((gps_zone or {}).get("extinguisher_stations") or [])[:3]],
        },
        "sopLines": [f"{c['sopId']} line {c['n']}: {c['text']}" for c in cites],
        "parts": [p_["materialCode"] + " " + p_["description"] for p_ in parts],
        "pastFix": {x: drona.get(x) for x in ("cardId", "verifiedFix")} if drona else None,
        "timeline": tl,
    }
    kind = "Work Completion Report (WCR)" if req.type == "wcr" else "Incident & Dispatch Report"
    summary, incident_cause, immediate_actions, corrective_preventive, model = None, "", "", "", None
    try:
        out = genai.generate_json(
            [{"text": "Facts (the ONLY source):\n" + json.dumps(facts, ensure_ascii=False, default=str) + "\n\nReturn ONLY JSON: "
              + ('{"summary": str (3-4 factual sentences: what was found, what was repaired/approved, current status), '
                 '"incident_cause": str, "immediate_actions": str, "corrective_preventive": str}'
                 if req.type == "wcr" else
                 '{"summary": str (4 concise factual sentences covering what happened, exact hazard/location classification, immediate worker safety steps/evacuation, and emergency team dispatch/corrective action), '
                 '"incident_cause": str (observed hazard origin & conditions from facts), '
                 '"immediate_actions": str (containment/evacuation steps taken & SOP safeguards), '
                 '"corrective_preventive": str (supervisor dispatch, engineering repair & preventive safeguards)}')}],
            "You write thorough, strictly factual Vedanta HSE incident reports. Never invent facts, numbers, names or times.",
        )
        summary = out.get("summary")
        incident_cause = out.get("incident_cause") or ""
        immediate_actions = out.get("immediate_actions") or ""
        corrective_preventive = out.get("corrective_preventive") or ""
        model = genai.ANALYZE_MODEL
    except Exception:  # noqa: BLE001
        pass
    if not summary:
        summary = f"{rec['requestId']}: {rec.get('title')}. {rec.get('finding') or ''} Dispatched to {queue_name}. Status: {STATUS.get(rec.get('status'), rec.get('status'))}.".strip()
        incident_cause = incident_cause or (rec.get("finding") or "Field hazard or defect detected on site.")
        immediate_actions = immediate_actions or ("; ".join(completed_steps[:3]) if completed_steps else "Safety alert triggered & zone secured per SOP.")
        corrective_preventive = corrective_preventive or corrective_action or f"Assigned to {queue_name} for inspection, repair & verification."
        model = "rules"
    now = dt.datetime.now(dt.timezone.utc)
    rid = f"{'WCR' if req.type == 'wcr' else 'INC'}-{uuid.uuid4().hex[:6].upper()}"
    d = next((x for x in k["demos"] if x["demoId"] == rec.get("demoId")), {})
    row = {"requestId": rec["requestId"], "vertical": d.get("vertical", rec.get("demoId")), "demoId": rec.get("demoId"), "title": rec.get("title"),
           "finding": rec.get("finding"), "priority": rec.get("priority"), "status": rec.get("status"),
           "statusLabel": STATUS.get(rec.get("status"), rec.get("status")) if rec.get("status") != "next_step" else f"Approved · {rec.get('doneLabel')}",
           "approver": rec.get("approver"), "queueName": queue_name, "requestedBy": rec.get("requestedBy"), "assetId": rec.get("assetId"), "createdAt": rec.get("createdAt"),
           "decidedAt": dec.get("at") if dec else None, "decidedBy": dec.get("by") if dec else None, "minutesToDecision": None,
           "correctiveAction": corrective_action, "doneLabel": rec.get("doneLabel"),
           "evidence": rec.get("evidence"), "attachments": atts, "photos": photos, "videos": videos, "citations": cites}
    rep_ = {"reportId": rid, "title": f"Vedanta · {kind}", "kind": kind, "type": req.type, "site": (gps_zone or {}).get("name") or SITE, "shift": _shift(now),
            "date": now.astimezone(IST).strftime("%d %b %Y"), "createdAt": now.isoformat(timespec="seconds"), "scope": d.get("vertical") or "Job",
            "preparedBy": "Vi · Vedanta Intelligence Agent", "requestedBy": req.requestedBy or rec.get("requestedBy") or "Worker",
            "summary": summary, "incidentCause": incident_cause, "immediateActions": immediate_actions, "correctivePreventive": corrective_preventive,
            "summaryModel": model, "gpsZone": gps_zone, "photos": photos, "videos": videos, "attachments": atts,
            "completedSteps": completed_steps, "queueName": queue_name, "correctiveAction": corrective_action,
            "canHandleLocally": rec.get("canHandleLocally", True), "hazardId": rec.get("hazardId") or "",
            "continuousLearningId": rec.get("continuousLearningId") or "",
            "kpis": {"requests": 1, "approved": int(rec.get("status") in ("approved", "next_step", "closed")),
                     "pending": int(rec.get("status") == "pending_approval"), "rejected": int(rec.get("status") == "rejected"),
                     "p1": int(rec.get("priority") == "P1"), "avgMinutesToDecision": None, "findings": 0, "unsafeOrFault": 0},
            "byVertical": [], "requests": [row], "findings": req.findings[:5],
            "job": {"machine": facts["machine"], "parts": parts, "pastFix": drona, "closure": rec.get("closure"), "timeline": tl},
            "recipient": RECIPIENT, "link": f"/?report={rid}",
            "email": {"mode": "compose", "to": RECIPIENT, "subject": f"Vi {kind} {rid} · {rec['requestId']} · {rec.get('title')}"[:180],
                      "note": "Opens a prefilled email. Automatic sending needs Gmail API delegation from an org admin."},
            "dataNote": "Demo data (synthetic Vedanta-style records). SOP lines shown are safety-verified."}
    v2.STORE.put_doc("reports", rid, json.loads(json.dumps(rep_, default=str)))
    return rep_


def build_report(req: ReportIn) -> dict:
    if req.type in ("wcr", "incident"):
        return build_job_report(req)
    k = v2.kb()
    demos = {d["demoId"]: d for d in k["demos"]}
    lines_by_id = {ln["lineId"]: (sid, ln) for sid, s in k["sops"].items() if s.get("reviewStatus") == "verified" for ln in s["lines"]}
    recs = v2.STORE.all()
    if req.demoId and req.demoId != "all":
        recs = [r for r in recs if r.get("demoId") == req.demoId]
    if req.requestIds:
        recs = [r for r in recs if r["requestId"] in set(req.requestIds)]
    rows, mins = [], []
    for r in recs:
        tl = r.get("timeline") or []
        dec = next((t for t in tl if t.get("status") in ("approved", "rejected")), None)
        m = None
        if dec and _parse(dec.get("at")) and _parse(r.get("createdAt")):
            m = round((_parse(dec["at"]) - _parse(r["createdAt"])).total_seconds() / 60, 1)
            mins.append(m)
        d = demos.get(r.get("demoId"), {})
        rows.append({
            "requestId": r["requestId"], "vertical": d.get("vertical", r.get("demoId")), "demoId": r.get("demoId"), "title": r.get("title"),
            "finding": r.get("finding"), "priority": r.get("priority"), "status": r.get("status"),
            "statusLabel": (f"Approved · {r.get('doneLabel')}" if r.get("status") == "next_step" else STATUS.get(r.get("status"), r.get("status"))),
            "approver": r.get("approver"), "requestedBy": r.get("requestedBy"), "assetId": r.get("assetId"), "createdAt": r.get("createdAt"),
            "decidedAt": dec.get("at") if dec else None, "decidedBy": dec.get("by") if dec else None, "minutesToDecision": m,
            "evidence": r.get("evidence"),
            "citations": [{"sopId": lines_by_id[x][0], "lineId": x, "n": lines_by_id[x][1]["n"], "text": lines_by_id[x][1]["text"]}
                          for x in (r.get("sopLineIds") or []) if x in lines_by_id][:3],
        })
    by_vert: dict[str, dict] = {}
    for row in rows:
        v = by_vert.setdefault(row["vertical"], {"vertical": row["vertical"], "total": 0, "approved": 0, "pending": 0, "rejected": 0})
        v["total"] += 1
        v["pending" if row["status"] == "pending_approval" else "rejected" if row["status"] == "rejected" else "approved"] += 1
    kpis = {"requests": len(rows), "approved": sum(v["approved"] for v in by_vert.values()), "pending": sum(v["pending"] for v in by_vert.values()),
            "rejected": sum(v["rejected"] for v in by_vert.values()), "p1": sum(1 for r in rows if r["priority"] == "P1"),
            "avgMinutesToDecision": round(sum(mins) / len(mins), 1) if mins else None,
            "findings": len(req.findings), "unsafeOrFault": sum(1 for f in req.findings if f.get("condition") in ("unsafe", "fault"))}
    now = dt.datetime.now(dt.timezone.utc)
    scope = demos.get(req.demoId or "", {}).get("vertical") if req.demoId and req.demoId != "all" else "All verticals"
    facts = {"site": SITE, "shift": _shift(now), "scope": scope, "kpis": kpis, "byVertical": list(by_vert.values()),
             "requests": [{x: r[x] for x in ("requestId", "vertical", "title", "priority", "statusLabel", "minutesToDecision")} for r in rows[:25]],
             "findingsFromThisDeviceSessionOnly": [{x: f.get(x) for x in ("area", "assetId", "condition", "finding")} for f in req.findings[:15]]}
    summary, model = None, None
    try:
        out = genai.generate_json([{"text": "Facts (the ONLY source you may use):\n" + json.dumps(facts, ensure_ascii=False) + "\n\nReturn ONLY JSON: "
                                   '{"summary": str (3 short sentences for the plant head: what happened this shift, what is still open and needs '
                                   'attention, and the safety picture; use request ids; no numbers that are not in the facts; do not mention zero counts '
                                   'unless it matters; session findings are from one device only, never call them site-wide incidents)}'}],
                                  "You write concise, factual shift reports for Vedanta / Hindustan Zinc operations. Never invent facts.")
        summary, model = out.get("summary"), genai.ANALYZE_MODEL
    except Exception:  # noqa: BLE001  deterministic fallback
        pass
    if not summary:
        open_ids = ", ".join(r["requestId"] for r in rows if r["status"] == "pending_approval") or "none"
        summary = (f"{kpis['requests']} requests raised this shift ({kpis['p1']} P1); {kpis['approved']} approved, {kpis['pending']} waiting, "
                   f"{kpis['rejected']} rejected. Still open: {open_ids}. {kpis['unsafeOrFault']} unsafe or fault findings recorded in this session.")
        model = "rules"
    rid = f"RPT-{uuid.uuid4().hex[:6].upper()}"
    rep = {"reportId": rid, "title": "Vi Shift Field Report", "kind": "Shift report", "type": "shift", "site": SITE, "shift": _shift(now),
           "date": now.astimezone(IST).strftime("%d %b %Y"), "createdAt": now.isoformat(timespec="seconds"), "scope": scope,
           "preparedBy": "Vi · Vedanta Intelligence Agent", "requestedBy": req.requestedBy or "Supervisor", "summary": summary,
           "summaryModel": model, "kpis": kpis, "byVertical": list(by_vert.values()), "requests": rows, "findings": req.findings[:30],
           "recipient": RECIPIENT, "link": f"/?report={rid}",
           "email": {"mode": "compose", "to": RECIPIENT, "subject": f"Vi shift report {rid} · {scope} · {now.astimezone(IST).strftime('%d %b %Y')}",
                     "note": "Opens a prefilled email. Automatic sending needs Gmail API delegation from an org admin."},
           "dataNote": "Demo data (synthetic Vedanta-style records). SOP lines shown are safety-verified."}
    v2.STORE.put_doc("reports", rid, json.loads(json.dumps(rep, default=str)))
    return rep


@router.get("/mis")
async def mis() -> dict:
    """D48 MIS: per-vertical KPIs from the live request log + recent deep-check latency (this instance)."""
    v2._ensure_store()
    k = v2.kb()
    demos = {d["demoId"]: d for d in k["demos"]}
    now = dt.datetime.now(dt.timezone.utc)
    rows: dict[str, dict] = {}
    for r in v2.STORE.all():
        vert = demos.get(r.get("demoId"), {}).get("vertical", r.get("demoId") or "Other")
        v = rows.setdefault(vert, {"vertical": vert, "total": 0, "pending": 0, "approved": 0, "rejected": 0, "closed": 0, "p1Open": 0,
                                   "decisionMins": [], "oldestPendingMin": 0})
        v["total"] += 1
        st = r.get("status")
        key = "pending" if st == "pending_approval" else "rejected" if st == "rejected" else "closed" if st == "closed" else "approved"
        v[key] += 1
        if st == "pending_approval":
            v["p1Open"] += int(r.get("priority") == "P1")
            c = _parse(r.get("createdAt"))
            if c:
                v["oldestPendingMin"] = max(v["oldestPendingMin"], round((now - c).total_seconds() / 60))
        dec = next((t for t in r.get("timeline") or [] if t.get("status") in ("approved", "rejected")), None)
        if dec and _parse(dec.get("at")) and _parse(r.get("createdAt")):
            v["decisionMins"].append((_parse(dec["at"]) - _parse(r["createdAt"])).total_seconds() / 60)
    out = []
    for v in rows.values():
        m = sorted(v.pop("decisionMins"))
        v["medianDecisionMin"] = round(m[len(m) // 2], 1) if m else None
        out.append(v)
    lat = sorted(t["latency_ms"] for t in v2.STORE.timings if t.get("latency_ms"))
    q = lambda f: round(lat[min(len(lat) - 1, int(f * len(lat)))] / 1000, 1) if lat else None  # noqa: E731
    return {"verticals": sorted(out, key=lambda x: -x["total"]), "latency": {"n": len(lat), "p50s": q(0.5), "p90s": q(0.9)},
            "pastFixes": len(v2.drona_all()), "writtenBack": len(v2.STORE.all_docs("drona")), "at": now.isoformat(timespec="seconds")}


@router.post("/reports")
async def create_report(req: ReportIn) -> dict:
    v2._ensure_store()
    try:
        return await asyncio.to_thread(build_report, req)
    except ValueError as e:
        raise HTTPException(409, str(e)) from e


@router.get("/reports/{rid}")
async def get_report(rid: str) -> dict:
    v2._ensure_store()
    rep = await asyncio.to_thread(v2.STORE.get_doc, "reports", rid)
    if not rep:
        raise HTTPException(404, "report not found")
    return rep
