"""V-SI field / shift report (WCR-style), V05 · build.md §G4 · gaps.md G-07/G-08/G-18.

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


def _shift(now: dt.datetime) -> str:
    h = now.astimezone(IST).hour
    return "A (06:00–14:00)" if 6 <= h < 14 else "B (14:00–22:00)" if 14 <= h < 22 else "C (22:00–06:00)"


def _parse(ts: str | None) -> dt.datetime | None:
    try:
        return dt.datetime.fromisoformat(ts) if ts else None
    except ValueError:
        return None


def build_report(req: ReportIn) -> dict:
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
    rep = {"reportId": rid, "title": "V-SI Shift Field Report", "kind": "WCR-style shift report", "site": SITE, "shift": _shift(now),
           "date": now.astimezone(IST).strftime("%d %b %Y"), "createdAt": now.isoformat(timespec="seconds"), "scope": scope,
           "preparedBy": "V-SI · Vedanta Intelligence AI Agent", "requestedBy": req.requestedBy or "Supervisor", "summary": summary,
           "summaryModel": model, "kpis": kpis, "byVertical": list(by_vert.values()), "requests": rows, "findings": req.findings[:30],
           "recipient": RECIPIENT, "link": f"/?report={rid}",
           "email": {"mode": "compose", "to": RECIPIENT, "subject": f"V-SI shift report {rid} · {scope} · {now.astimezone(IST).strftime('%d %b %Y')}",
                     "note": "Opens a prefilled email. Automatic sending needs Gmail API delegation from an org admin."},
           "dataNote": "Demo data (synthetic Vedanta-style records). SOP lines shown are safety-verified."}
    v2.STORE.put_doc("reports", rid, json.loads(json.dumps(rep, default=str)))
    return rep


@router.post("/reports")
async def create_report(req: ReportIn) -> dict:
    v2._ensure_store()
    return await asyncio.to_thread(build_report, req)


@router.get("/reports/{rid}")
async def get_report(rid: str) -> dict:
    v2._ensure_store()
    rep = await asyncio.to_thread(v2.STORE.get_doc, "reports", rid)
    if not rep:
        raise HTTPException(404, "report not found")
    return rep
