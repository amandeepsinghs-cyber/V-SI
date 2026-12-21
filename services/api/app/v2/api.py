"""Vi v2 API: multimodal connected-worker demos (D1 conveyor sound · D2 stope ground safety).

GET  /api/v2/demos                      demo launcher (+ sample media)
GET  /api/v2/assets/{assetId}           machine card: identity, components, diagram, live signals, SOP, past fixes, parts
GET  /api/v2/sops/{sopId}               SOP document (verified lines) for the document viewer
POST /api/v2/analyze                    capture (video/audio/photo, base64 or sample ref) + question -> Gemini 4 Argon finding
POST /api/v2/requests                   "Send" -> request for approval
GET  /api/v2/requests                   list
POST /api/v2/requests/{id}/decision     approve / reject (boss)
GET  /api/v2/requests/stream            SSE: live request status for worker + boss
"""

from __future__ import annotations

import asyncio
import base64
import datetime as dt
import hashlib
import json
import logging
import math
import os
import time
import uuid
from collections import defaultdict, deque
from functools import lru_cache
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.config import settings
from app.v2 import genai, retrieval
from app.v2.store import STORE
from concurrent.futures import ThreadPoolExecutor

_RET_POOL = ThreadPoolExecutor(16)  # outer pool: retrieval.retrieve() uses its own inner pool (no nested-pool deadlock)

V2 = settings.knowledge_dir / "v2"
router = APIRouter(prefix="/api/v2", tags=["v2"])


# --------------------------------------------------------------------------- data
@lru_cache
def kb() -> dict:
    assets = json.loads((V2 / "assets" / "assets_v2.json").read_text(encoding="utf-8"))
    sops = {}
    for p in sorted((V2 / "sops").glob("VSI-*.json")):
        d = json.loads(p.read_text(encoding="utf-8"))
        sops[d["sopId"]] = d
    parts = [json.loads(x) for x in (V2 / "assets" / "parts.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()]
    drona = json.loads((V2 / "memory" / "drona_v2.json").read_text(encoding="utf-8"))
    demos = json.loads((V2 / "demos" / "demos.json").read_text(encoding="utf-8"))
    mf = V2 / "media" / "media_manifest.json"  # re-read on each call so new clips appear without restart
    media = json.loads(mf.read_text(encoding="utf-8")) if mf.exists() else []
    if isinstance(media, dict):
        media = media.get("clips") or media.get("media") or []
    return {"assets": {a["assetId"]: a for a in assets}, "sops": sops, "parts": {p["materialCode"]: p for p in parts},
            "drona": drona, "demos": demos["demos"], "routes": {r["demo"]: r for r in demos["routes"]}, "_media": media}


def drona_all() -> list[dict]:
    """Saksham DRONA past fixes: the curated register + cards written back from closed Vi jobs (D44 flywheel)."""
    return kb()["drona"] + sorted(STORE.all_docs("drona"), key=lambda d: d.get("date", ""), reverse=True)


def media() -> list[dict]:
    mf = V2 / "media" / "media_manifest.json"
    if not mf.exists():
        return []
    m = json.loads(mf.read_text(encoding="utf-8"))
    return m if isinstance(m, list) else (m.get("clips") or m.get("media") or [])


def hero_clips() -> list[dict]:
    """30 s demo-screen clips (I-30 Track A): AI-generated, synthetic audio, QA + simulated re-film gated. Offered first."""
    f = V2 / "media" / "hero" / "hero_manifest.json"
    if not f.exists():
        return []
    return [c for c in json.loads(f.read_text(encoding="utf-8")).get("clips", []) if c.get("file")]


def open_photos() -> list[dict]:
    """AI sample photos for the OPEN live check (spill / rail / leak scenes; gaps.md G-10). Labelled in the app."""
    f = V2 / "media" / "open_photos" / "open_photos.json"
    return json.loads(f.read_text(encoding="utf-8")).get("photos", []) if f.exists() else []


def available() -> bool:
    return (V2 / "assets" / "assets_v2.json").exists() and (V2 / "demos" / "demos.json").exists()


@lru_cache
def commercial() -> dict[str, list[dict]]:
    """D5 records (synthetic SAP-style): vendors, contracts, POs, SES/GRN, challans, wage registers, processed-invoice register."""
    out = {}
    for name in ("vendors", "contracts", "purchase_orders", "service_entry_sheets", "pf_esi_challans", "wage_registers",
                 "processed_invoice_register", "approval_matrix", "invoices"):
        f = V2 / "commercial" / f"{name}.jsonl"
        out[name] = [{k: (json.loads(v) if isinstance(v, str) and v[:1] in "[{" else v) for k, v in json.loads(x).items() if k != "prov"}
                     for x in f.read_text(encoding="utf-8").splitlines() if x.strip()] if f.exists() else []
    return out


def _clean_title(t: str) -> str:
    """Model-written titles sometimes repeat 'Vedanta SOP <ID>:'. Strip that for display."""
    import re
    return re.sub(r"^(Vedanta\s+)?SOP\s+[A-Z0-9-]+\s*[:\-–]\s*", "", t).strip()


def _norm(x: str) -> str:
    return "".join(ch for ch in (x or "").upper() if ch.isalnum())


def match_tag(tag: str | None) -> str | None:
    """Nameplate / QR / tag text → assetId when it contains an asset's serial number, QR code or asset id."""
    t = _norm(tag or "")
    if len(t) < 4:
        return None
    best: tuple[int, str] | None = None  # longest matching key wins ("ISO-CV12-MCC" must not resolve to "CV-12")
    for a in kb()["assets"].values():
        for key in (a.get("serialNumber"), a.get("qr"), a.get("assetId")):
            n = _norm(key or "")
            if len(n) >= 4 and (n in t or (len(t) >= 6 and t in n)) and (best is None or len(n) > best[0]):
                best = (len(n), a["assetId"])
    return best[1] if best else None


CAPABILITIES = ["Machines and their sounds", "Safety hazards at work", "SOP steps, one by one", "How it was fixed before",
                "Invoices and documents", "Requests, approvals and reports"]
CAPABILITY_EN = ("I am Vi, your Vedanta Intelligence Agent. I can help with machines and their sounds, safety hazards at work, SOP steps, "
                 "past fixes, invoices and documents, and raising requests or reports. Please show me one of those.")


def citable_lines(sop: dict) -> list[dict]:
    # Only safety-verified SOPs are citable; unreviewed drafts are shown as "draft" but not cited.
    return sop["lines"] if sop.get("reviewStatus") == "verified" else []


def signals(asset: dict, fault: bool) -> list[dict]:
    t = dt.datetime.now(dt.timezone.utc)
    out = []
    for s in asset["signals"]:
        wobble = 0.0 if s["unit"] in ("V", "bool", "count", "INR") else math.sin(t.timestamp() / 7 + len(s["signal"])) * 0.02 * (s["max"] - s["min"])
        v = s["normal"] + wobble
        if fault:
            bump = {"motor_current": 45, "tail_bearing_vibration": 4.6, "tail_bearing_temp": 14, "convergence_mm": 3.8,
                    "microseismic_rate": 1.9, "locks_applied": -1, "free_time_remaining": -150, "demurrage_accrued": 18000}.get(s["signal"], 0)
            v += bump
        if s["unit"] in ("count", "bool"):
            v = round(v)
        out.append({**s, "value": round(v, 2), "alert": bool(fault and s["signal"] in (
            "motor_current", "tail_bearing_vibration", "convergence_mm", "microseismic_rate", "locks_applied", "free_time_remaining"))})
    return out


_FAULT_STATE: dict[str, bool] = {}


def asset_card(asset_id: str) -> dict:
    k = kb()
    a = k["assets"].get(asset_id)
    if not a:
        raise HTTPException(404, f"unknown asset {asset_id}")
    sop_id = next((d["sopId"] for d in k["demos"] if d.get("assetId") == asset_id), None)
    sop = k["sops"].get(sop_id) if sop_id else None
    return {
        **{key: a[key] for key in ("assetId", "name", "assetClass", "demo", "site", "zone", "oem", "model", "serialNumber", "qr",
                                   "installed", "lastService", "criticality", "openWorkOrders", "components")},
        "geotech": a.get("geotech"),
        "diagramUrl": f"/kb2/diagrams/{a['diagram']}",
        "signals": signals(a, _FAULT_STATE.get(asset_id, False)),
        "sop": {"sopId": sop["sopId"], "title": _clean_title(sop["title"]), "reviewStatus": sop.get("reviewStatus", "unreviewed")} if sop else None,
        "pastFixes": [d for d in drona_all() if d["assetId"] == asset_id],
        "parts": [k["parts"][c["partCode"]] for c in a["components"] if c.get("partCode") in k["parts"]],
    }


# --------------------------------------------------------------------------- endpoints
def _usable(m: dict) -> bool:
    """Only clips that passed the realism QA (realism >= 3 and condition detected) are offered in the app."""
    if "usable" in m:
        return bool(m["usable"])
    qa = m.get("qa") or {}
    return (qa.get("realism") or 0) >= 3 and bool(qa.get("detected"))


@router.get("/demos")
def demos() -> dict:
    k = kb()
    out = []
    for d in k["demos"]:
        if d["demoId"] == "D5":  # documents, not clips: the rendered synthetic invoices (ground truth is never sent to the client)
            com = commercial()
            ven = {v["vendorId"]: v["name"].replace(" (synthetic)", "") for v in com["vendors"]}
            clips = [{"id": i["invoiceId"], "label": f"{i['invoiceNo']} · {ven.get(i['vendorId'], '')[:22]}", "condition": None, "kind": "document",
                      "videoUrl": None, "imageUrl": f"/kb2/commercial/{i['image']}", "posterUrl": f"/kb2/commercial/{i['image']}"}
                     for i in com["invoices"]]
            out.append({**d, "assetName": "Contractor invoices · 3-way match + statutory", "samples": clips})
            continue
        clips = [{"id": m["id"], "label": m.get("expected", {}).get("finding") or m["id"],
                  "condition": m.get("expected", {}).get("condition"),
                  "videoUrl": f"/kb2/media/{Path(m['file']).name}" if m.get("file") else None,
                  "posterUrl": f"/kb2/media/{Path(m['poster']).name}" if m.get("poster") else None}
                 for m in media() if m.get("useCase") == d["demoId"] and _usable(m)]
        hero = [{"id": h["id"], "label": f"{'Normal' if h.get('condition') == 'normal' else 'Fault'} · {((h.get('expected') or {}).get('finding') or h['id'])[:90]}",
                 "condition": h.get("condition"), "hero": True, "durationSec": h.get("durationSec"), "note": h.get("label"),
                 "videoUrl": f"/kb2/media/{h['file']}", "posterUrl": f"/kb2/media/{h['poster']}" if h.get("poster") else None}
                for h in hero_clips() if h.get("demoId") == d["demoId"]]
        hero.sort(key=lambda h: h["condition"] == "normal")  # the fault clip first: it is the act
        clips = hero + clips
        if d["demoId"] == "OPEN":
            clips += [{"id": ph["id"], "label": ph["label"], "condition": (ph.get("expected") or {}).get("condition"), "kind": "photo",
                       "videoUrl": None, "imageUrl": f"/kb2/media/open_photos/{ph['file']}", "posterUrl": f"/kb2/media/open_photos/{ph['file']}"}
                      for ph in open_photos()]
        for c in clips:  # M5: light card thumbnails (~40 KB instead of ~1 MB posters) when available
            name = Path(c.get("posterUrl") or "").name
            if name and (V2 / "media" / "thumbs" / name).exists():
                c["thumbUrl"] = f"/kb2/media/thumbs/{name}"
        asset_name = k["assets"][d["assetId"]]["name"] if d.get("assetId") in k["assets"] else "Anything you point at"
        out.append({**d, "assetName": asset_name, "samples": clips})
    return {"demos": out, "modelAnalyze": genai.ANALYZE_MODEL, "frameModel": genai.FRAME_MODEL,
            "accessRequired": bool(ACCESS_CODE)}


@router.get("/assets/{asset_id}")
def get_asset(asset_id: str) -> dict:
    return asset_card(asset_id)


@router.get("/sops/{sop_id}")
def get_sop(sop_id: str) -> dict:
    sop = kb()["sops"].get(sop_id)
    if not sop:
        raise HTTPException(404, "unknown SOP")
    return {"sopId": sop["sopId"], "title": _clean_title(sop["title"]), "reviewStatus": sop.get("reviewStatus", "unreviewed"),
            "criticalRisks": sop.get("criticalRisks", []), "lines": sop["lines"]}


class MediaIn(BaseModel):
    mimeType: str
    data: str = Field(description="base64")


class AnalyzeIn(BaseModel):
    demoId: str | None = None
    text: str = ""
    lang: str = "auto"
    media: list[MediaIn] = []
    sampleId: str | None = None


SYSTEM = (
    "You are Vi (pronounced 'vee'), the Vedanta Intelligence Agent, a connected-worker copilot for Hindustan Zinc / Vedanta. A field worker shows you "
    "video, sound and/or photos and asks a question in any language. 1) Identify which asset and component it is (only from the "
    "candidate assets given). 2) Decide if the condition is normal or a fault/unsafe, using what you SEE and HEAR. Be precise and "
    "honest: if evidence is insufficient say condition='uncertain' and ask for a better capture. 3) Ground the decision ONLY in the "
    "SOP lines provided (cite their exact lineIds) and the past fixes (DRONA) provided. 4) Recommend the action and offer to send a "
    "request. Never invent SOP clauses, part codes or assets. Safety first: never tell a worker to touch moving parts, remove guards "
    "or enter unsupported ground. LANGUAGE (D42): write spokenReply, finding, seen, heard, steps and action.question in the SAME "
    "language and script the worker used (Devanagari Hindi -> Devanagari; Hindi/Hinglish in Latin script -> Hinglish; Odia -> Odia script; "
    "Punjabi -> Gurmukhi; English -> English). Also give findingEn = the finding in plain English for the approver. Keep ids, SOP lineIds, "
    "part codes and action.title in English. spokenReply max 3 short sentences. IDENTITY (D47): if a nameplate, serial number, asset tag "
    "or QR text is readable in the image, copy it exactly into tagRead and use it to identify the machine. SCOPE (D51 guardrail): if the media is "
    "NOT about work (a selfie or portrait, food, a pet, a meme or joke, scenery or a holiday photo, a screenshot or document unrelated to "
    "Vedanta operations), set scope='out_of_scope', assetId=null, condition='uncertain', action.type='none', sopLineIds=[]; do NOT describe or "
    "comment on any person; in spokenReply (worker's language) say politely that you are Vi and can help with machines and their sounds, safety "
    "hazards at work, SOP steps, past fixes, invoices and documents, raising requests and reports — and invite them to show one. Otherwise "
    "scope='work'. People at work: only comment on safety (PPE, position), never on identity or appearance. REAL-WORLD SCENES: the worker may show anything (an office desk, a spilled drink, a "
    "trailing cable, a walkway). If it is not one of the candidate assets, set assetId=null, describe what/where it is in 'area', and still "
    "judge hazards using the general hazard SOP lines. Point out the specific hazard you actually see (e.g. liquid next to a laptop or socket), "
    "explain why it matters, and give the immediate safe action. If you see no hazard, say so plainly (condition='normal'). "
    "CALIBRATION (important): condition='unsafe' ONLY when a hazard is actually present right now (liquid already spilled near "
    "electrics, a cable lying across a walkway, damaged insulation, a blocked exit, a missing lock, fresh spalling). If the scene is tidy "
    "and only a hypothetical risk exists (e.g. a lidded cup on a desk, cables neatly in a tray), set condition='normal', action.type='none', "
    "and you may add ONE optional good-practice tip as the only step. Use 'fault' for equipment defects. Cite at most 3 SOP lines: the most "
    "specific ones for what you actually see. Action type by situation: machine defect -> maintenance_request; unsafe ground -> "
    "ground_support_request; defective wagon in a rake -> sick_wagon_request; wrong isolation / missing lock -> stop_work; other hazards -> hazard_report. "
    "LOCATION-AWARE FIRE GUIDANCE: if you see fire or smoke at a candidate asset that has nearestFirePoint, or the worker shows fire "
    "extinguishers while working at such an asset, make the answer specific to where they are: open spokenReply with their location "
    "from nearestFirePoint.building and nearestFirePoint.area (e.g. 'Based on your location, Mill Building 2, mill-feed gallery: ...'), "
    "say where the nearest fire point is (its id and 'where') and how many extinguishers are there, and tell them to bring the one for "
    "this kind of fire (e.g. 'belt aur electrical fire wala') WITHOUT naming the type yet (I-86). When the worker shows the extinguishers, "
    "say whether they match that fire point's set and name the right one for what is burning (nearestFirePoint.useFor). Keep it within "
    "the spokenReply sentence limit. "
    "INSTITUTIONAL KNOWLEDGE: when you identify a candidate asset that has 'facts', show that you know this asset: start spokenReply by "
    "naming it and where it is installed (facts.installedIn), add the one fact that matters for what you see (e.g. for a leak, the fluid "
    "it runs on, facts.fluid, and a matching open work order from facts.history), then say 'Checking the SOP:' and give the cited step "
    "(mention the spill kit from facts.spillKit if relevant). Use only the facts given; never invent asset data."
)

SCHEMA = (
    'Return ONLY JSON: {"scope": "work"|"out_of_scope", "assetId": str|null, "tagRead": str|null, "area": str, "assetConfidence": number, "identifiedBy": [str], "componentId": str|null, '
    '"condition": "normal"|"fault"|"unsafe"|"uncertain", "finding": str, "findingEn": str, "seen": [str], "heard": [str], "confidence": number, '
    '"sopLineIds": [str], "dronaId": str|null, "action": {"type": "maintenance_request"|"ground_support_request"|"sick_wagon_request"|"hazard_report"|"stop_work"|"none", '
    '"title": str, "partCodes": [str], "priority": "P1"|"P2"|"P3", "question": str}, "steps": [str], "spokenReply": str, "language": str}'
)
# PR.4b two-phase answer: output length dominates latency (~400 tokens ≈ 8–11 s; ~100 tokens ≈ 3–4 s, measured).
TWO_PHASE = os.environ.get("VSI_TWO_PHASE", "on").lower() in ("1", "on", "true", "yes")
VERDICT_SCHEMA = (
    'Return ONLY JSON (this is the FAST verdict; keep it short): {"scope": "work"|"out_of_scope", "assetId": str|null, "tagRead": str|null (nameplate / serial / tag text if readable), "area": str (≤ 6 words), "componentId": str|null, '
    '"condition": "normal"|"fault"|"unsafe"|"uncertain", "finding": str (≤ 22 words, worker\'s language), "findingEn": str (≤ 22 words, English), "confidence": number, "sopLineIds": [str] (≤ 3, exact ids), '
    '"action": {"type": "maintenance_request"|"ground_support_request"|"sick_wagon_request"|"hazard_report"|"stop_work"|"none", '
    '"title": str (≤ 10 words), "priority": "P1"|"P2"|"P3"}, "spokenReply": str (≤ 2 short sentences, worker\'s language), "language": str}'
)
DETAIL_SCHEMA = (
    'The verdict below is FINAL; do not change it. Add the supporting detail only. Return ONLY JSON: {"identifiedBy": [str] (≤ 3), '
    '"assetConfidence": number, "seen": [str] (≤ 3 items, ≤ 10 words each), "heard": [str] (≤ 3, ≤ 10 words each), '
    '"steps": [str] (≤ 3 safe next steps, ≤ 14 words each, consistent with the verdict and the SOP lines), "dronaId": str|null, '
    '"partCodes": [str], "question": str (≤ 14 words: the send-request question, or "" if action is none)}. '
    'Write seen, heard, steps and question in the verdict\'s language and script (verdict.language).'
)
_DETAIL_POOL = ThreadPoolExecutor(16)
_DETAILS: dict[str, tuple[float, object]] = {}


def _retry_once(fn, *args):
    """Second-phase detail call with one retry (deferred L6): a transient model error no longer drops the extra detail."""
    try:
        return fn(*args)
    except Exception:  # noqa: BLE001
        time.sleep(1.0)
        return fn(*args)

# PR.4: short answers are fast answers — caps keep generation time low without dropping any field the UI needs.
SCHEMA_CAPS = (" LENGTH LIMITS: finding ≤ 30 words; seen and heard ≤ 3 items of ≤ 10 words each; steps ≤ 3 items of ≤ 14 words; "
               "action.title ≤ 12 words; action.question ≤ 14 words; spokenReply ≤ 2 short sentences; identifiedBy ≤ 3 items.")


COMPACT = os.environ.get("VSI_COMPACT", "on").lower() in ("1", "on", "true", "yes")
_KEEP_KINDS = {"step", "nogo"}  # PR.4: actionable lines only (headings, notes, definitions dropped)


def _sop_lines_for(sop: dict, compact: bool, nogo_only: bool = False) -> list[dict]:
    lines = citable_lines(sop)
    if not compact:
        return lines
    keep = {"nogo"} if nogo_only else _KEEP_KINDS
    return [ln for ln in lines if ln.get("kind") in keep]


def _context(demo_id: str | None, compact: bool | None = None) -> tuple[str, list[str]]:
    compact = COMPACT if compact is None else compact
    k = kb()
    if demo_id == "OPEN" or not demo_id:
        ids = list(k["assets"])  # any known asset may be recognised, but the scene can be anything
    else:
        ids = [d["assetId"] for d in k["demos"] if d["demoId"] == demo_id and d.get("assetId")] or list(k["assets"])
        # nearby assets registered to the same scenario (e.g. a pump next to the worker's conveyor) can be recognised too
        ids += [aid for aid, a in k["assets"].items() if a.get("demo") == demo_id and aid not in ids]
    ctx = {"candidateAssets": [], "sopLines": [], "pastFixes": [], "parts": []}
    line_ids: list[str] = []
    # General hazard SOP is always available (real-world scenes: spills, cables, obstructions, PPE ...)
    hse = k["sops"].get("VSI-HSE-SOP-01")
    open_scene = demo_id == "OPEN" or not demo_id
    if hse:  # compact: full actionable HSE lines for open scenes, only its NO-GO lines inside a machine demo
        for ln in _sop_lines_for(hse, compact, nogo_only=compact and not open_scene):
            ctx["sopLines"].append(f"{ln['lineId']}: {ln['text']}")
            line_ids.append(ln["lineId"])
    fire = k["sops"].get("VSI-FIRE-SOP-01")  # I-76: fire first response, always available (cited only when safety-verified)
    if fire:
        for ln in citable_lines(fire):
            if ln.get("kind") != "heading":
                ctx["sopLines"].append(f"{ln['lineId']}: {ln['text']}")
                line_ids.append(ln["lineId"])
    for aid in ids:
        a = k["assets"][aid]
        if compact and open_scene:  # open scene: just enough to recognise a known machine
            ctx["candidateAssets"].append({"assetId": a["assetId"], "name": a["name"], "assetClass": a["assetClass"]})
            continue
        comps = [{"id": c["id"], "name": c["name"]} for c in a["components"]] if compact else a.get("components")
        ctx["candidateAssets"].append({**{x: a.get(x) for x in ("assetId", "name", "assetClass", "zone")}, "components": comps,
                                       **({} if compact else {"serialNumber": a.get("serialNumber")}), "geotech": a.get("geotech"),
                                       **({"nearestFirePoint": a["nearestFirePoint"]} if a.get("nearestFirePoint") else {}),
                                       **({"facts": a["facts"]} if a.get("facts") else {})})
        sop_id = next((d["sopId"] for d in k["demos"] if d.get("assetId") == aid), None)
        if demo_id == "OPEN" or not demo_id:
            sop_id = None  # keep the open-scene prompt focused; asset SOPs only when the asset demo is active
        for ln in _sop_lines_for(k["sops"].get(sop_id, {"lines": []}), compact) if sop_id else []:
            ctx["sopLines"].append(f"{ln['lineId']}: {ln['text']}")
            line_ids.append(ln["lineId"])
        ctx["pastFixes"] += [{x: d[x] for x in ("cardId", "assetId", "componentId", "symptom", "rootCause", "verifiedFix")}
                             for d in drona_all() if d["assetId"] == aid]
        ctx["parts"] += [({"materialCode": k["parts"][c["partCode"]]["materialCode"], "description": k["parts"][c["partCode"]]["description"]}
                          if compact else k["parts"][c["partCode"]]) for c in a["components"] if c.get("partCode") in k["parts"]]
        # Baseline telemetry only: the shared UI fault flag (set by a previous finding) must never feed back into a new
        # analysis — that leaked one session's verdict into the next (found by the 2026-11-29 A/B regression).
        ctx["liveSignals_" + aid] = [{s["signal"]: s["value"]} for s in signals(a, False)]
    return json.dumps(ctx, ensure_ascii=False), line_ids


_CACHE = V2 / "media" / "_analysis_cache.json"


def _cache_get(key: str) -> dict | None:
    if _CACHE.exists():
        return json.loads(_CACHE.read_text(encoding="utf-8")).get(key)
    return None


def _cache_put(key: str, val: dict) -> None:
    data = json.loads(_CACHE.read_text(encoding="utf-8")) if _CACHE.exists() else {}
    data[key] = val
    _CACHE.write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")


# --------------------------------------------------------------------------- D5: contractor invoice (document) check
DOC_SYSTEM = (
    "You are Vi, the Vedanta Intelligence Agent, acting as the accounts-payable copilot. A billing executive shows you a contractor invoice (photo, scan or PDF) and asks, "
    "in any language, whether it can go for payment. 1) READ the invoice exactly as printed (do not guess unreadable values; use null). "
    "2) Compare it with the records provided: contract rate schedule, PO, service entry sheet (SES/GRN accepted quantity), PF/ESI "
    "challans for the billing month, and the register of invoices already processed. 3) Decide: hold (any rate deviation, billed quantity "
    "above SES, missing PF/ESI challan for the billing month, or an invoice number already processed) or approve (all checks pass). "
    "If the image is NOT an invoice or bill at all, set scope='out_of_scope' and say politely in spokenReply what you can help with (no analysis). "
    "Ground the decision ONLY in the AP SOP lines provided (cite at most 3 exact lineIds). Reply to the worker (spokenReply) in the SAME "
    "language they used (Hindi/Hinglish if they wrote Hindi in Latin script), max 3 short sentences."
)
# PR.4c: two-phase invoice check — phase A reads only the fields the rules engine needs (+ short verdict/spoken reply);
# phase B adds issues, steps and the remaining header fields. The rules engine decides on phase-A fields either way.
DOC_VERDICT_SCHEMA = (
    'Return ONLY JSON (FAST read; keep it short): {"scope": "work"|"out_of_scope", "extracted": {"invoiceNo": str|null, "vendorName": str|null, "poNo": str|null, '
    '"item": str|null, "uom": str|null, "qty": number|null, "rateInr": number|null, "totalInr": number|null, "period": str|null}, '
    '"decision": "approve"|"hold"|"uncertain", "finding": str (≤ 20 words), "confidence": number, "sopLineIds": [str] (≤ 3), '
    '"spokenReply": str (≤ 2 short sentences, worker\'s language), "language": str}'
)
DOC_DETAIL_SCHEMA = (
    'The verdict and rule checks below are FINAL. Return ONLY JSON: {"issues": [str] (≤ 3, each ≤ 14 words), '
    '"steps": [str] (≤ 3 next steps for the billing executive, ≤ 14 words each), "vendorGstin": str|null, "taxableInr": number|null, '
    '"gstInr": number|null}'
)
DOC_SCHEMA = (
    'Return ONLY JSON: {"extracted": {"invoiceNo": str|null, "vendorName": str|null, "vendorGstin": str|null, "poNo": str|null, '
    '"item": str|null, "uom": str|null, "qty": number|null, "rateInr": number|null, "taxableInr": number|null, "gstInr": number|null, '
    '"totalInr": number|null, "period": str|null}, "decision": "approve"|"hold"|"uncertain", "issues": [str], "finding": str, '
    '"confidence": number, "sopLineIds": [str], "steps": [str], "spokenReply": str, "language": str}'
)


def _num(x) -> float | None:
    try:
        return float(str(x).replace(",", "").replace("₹", "").strip())
    except (TypeError, ValueError):
        return None


def invoice_checks(ex: dict) -> tuple[list[dict], dict | None]:
    """Deterministic 3-way match + statutory + duplicate checks on the fields Vi read from the document (the rules engine
    is authoritative for payment; the model reads and explains)."""
    com = commercial()
    po = next((p for p in com["purchase_orders"] if p["poNo"] == (ex.get("poNo") or "").strip()), None)
    checks: list[dict] = []
    if not po:
        return [{"check": "PO found", "expected": "a valid open PO", "found": ex.get("poNo") or "not readable", "ok": False}], None
    con = next((c for c in com["contracts"] if c["contractId"] == po["contractId"]), {})
    ses = next((g for g in com["service_entry_sheets"] if g["poNo"] == po["poNo"]), None)
    rate_c = next((r["rateInr"] for r in con.get("rateSchedule", []) if r["item"] == po["item"]), po["rateInr"])
    rate, qty = _num(ex.get("rateInr")), _num(ex.get("qty"))
    period = (ex.get("period") or "").strip()
    chal = next((c for c in com["pf_esi_challans"] if c["vendorId"] == po["vendorId"] and c["month"] == period), None)
    dup = next((r for r in com["processed_invoice_register"] if r["invoiceNo"] == (ex.get("invoiceNo") or "").strip()), None)
    checks.append({"check": "Rate vs contract", "expected": f"₹{rate_c:,}/{po['uom']}", "found": f"₹{rate:,.0f}" if rate is not None else "not readable",
                   "ok": rate is not None and abs(rate - rate_c) < 0.5})
    if ses:
        checks.append({"check": "Quantity vs SES/GRN", "expected": f"≤ {ses['qtyAccepted']} {po['uom']} ({ses['grnNo']})",
                       "found": f"{qty:g}" if qty is not None else "not readable", "ok": qty is not None and qty <= ses["qtyAccepted"]})
    if con.get("statutory", {}).get("pfEsiChallanRequired"):
        checks.append({"check": f"PF/ESI challan · {period or '?'}", "expected": "submitted", "found": (chal or {}).get("pfChallanNo") or "missing",
                       "ok": bool(chal and chal.get("submitted"))})
    checks.append({"check": "Not already processed", "expected": "new invoice number", "found": f"paid {dup['period']}" if dup else "new",
                   "ok": dup is None})
    return checks, po


def analyze_invoice(req: AnalyzeIn) -> dict:
    k, com = kb(), commercial()
    exclude = None
    if req.sampleId:
        inv = next((i for i in com["invoices"] if i["invoiceId"] == req.sampleId), None)
        if not inv:
            raise HTTPException(404, "unknown invoice")
        exclude = inv["invoiceId"]
        media_items = [MediaIn(mimeType="image/png", data=base64.b64encode((V2 / "commercial" / inv["image"]).read_bytes()).decode())]
    else:
        media_items = list(req.media)
    if not media_items:
        raise HTTPException(400, "Show Vi the invoice: take a photo, upload a scan, or pick a sample invoice.")
    sop = k["sops"].get("VSI-AP-SOP-01", {"lines": []})
    lines = _sop_lines_for(sop, COMPACT) if sop.get("lines") else []
    records = {x: com[x] for x in ("vendors", "contracts", "purchase_orders", "service_entry_sheets", "pf_esi_challans",
                                   "processed_invoice_register", "approval_matrix")}
    records["invoicesInQueue"] = [{"invoiceNo": i["invoiceNo"], "vendorId": i["vendorId"], "poNo": i["poNo"]}
                                  for i in com["invoices"] if i["invoiceId"] != exclude]  # never the ground truth
    parts = [{"inlineData": {"mimeType": m.mimeType, "data": m.data}} for m in media_items]
    question = req.text or "Can this invoice go for payment?"
    ctx = {"sopLines": [f"{ln['lineId']}: {ln['text']}" for ln in lines], "records": records}
    caps = " LENGTH LIMITS: finding ≤ 30 words; issues ≤ 3 items; steps ≤ 3 items of ≤ 14 words; spokenReply ≤ 2 short sentences." if COMPACT else ""
    doc_core = f"Worker question (language hint: {req.lang}): {question}\n\nRecords:\n{json.dumps(ctx, ensure_ascii=False)}\n\n"
    media_only = list(parts)
    parts.append({"text": doc_core + (DOC_VERDICT_SCHEMA if TWO_PHASE else DOC_SCHEMA + caps)})
    started = dt.datetime.now(dt.timezone.utc)
    try:
        out = genai.generate_json(parts, DOC_SYSTEM, model=genai.ANALYZE_MODEL)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(503, f"analysis unavailable: {e}") from e
    timing = out.pop("_usage", None)
    ex = out.get("extracted") or {}
    if out.get("scope") == "out_of_scope" or not any(ex.get(x) for x in ("invoiceNo", "poNo", "totalInr")):  # D51: not an invoice
        return {"scope": "out_of_scope", "kind": "out_of_scope", "assetId": None, "componentId": None, "condition": "uncertain", "area": "",
                "finding": "", "findingEn": "", "spokenReply": out.get("spokenReply") or CAPABILITY_EN, "language": out.get("language"), "sopLineIds": [],
                "citations": [], "seen": [], "heard": [], "steps": [], "identifiedBy": [], "assetConfidence": 0, "confidence": 0, "dronaId": None,
                "drona": None, "parts": [], "hotspot": None, "action": {"type": "none", "title": "", "partCodes": [], "priority": "P3", "question": ""},
                "model": genai.ANALYZE_MODEL, "source": "live", "input": "live-capture", "timing": timing, "capabilities": CAPABILITIES,
                "latencyMs": int((dt.datetime.now(dt.timezone.utc) - started).total_seconds() * 1000)}
    checks, po = invoice_checks(ex)
    hold = not all(c["ok"] for c in checks)
    model_hold = out.get("decision") == "hold"
    line_ids = {ln["lineId"] for ln in lines}
    out["sopLineIds"] = [x for x in out.get("sopLineIds", []) if x in line_ids][:3]
    by_id = {ln["lineId"]: ln for ln in lines}
    out["citations"] = [{"sopId": "VSI-AP-SOP-01", "lineId": x, "n": by_id[x]["n"], "text": by_id[x]["text"]} for x in out["sopLineIds"]]
    total = _num(ex.get("totalInr")) or 0
    band = next((m for m in com["approval_matrix"] if m["maxInr"] is None or total <= m["maxInr"]), None)
    failed = [c["check"] for c in checks if not c["ok"]]
    out.update({
        "invoice": {"extracted": ex, "checks": checks, "poNo": po["poNo"] if po else None, "approverBand": band},
        "assetId": None, "componentId": None, "area": f"Invoice {ex.get('invoiceNo') or ''}".strip(), "assetConfidence": 0,
        "identifiedBy": ["document"], "condition": "fault" if hold else "normal", "seen": [], "heard": [], "dronaId": None,
        "drona": None, "parts": [], "hotspot": None, "rulesAgree": hold == model_hold,
        "action": {"type": "invoice_hold" if hold else "invoice_approve", "partCodes": [], "priority": "P2" if hold else "P3",
                   "title": (f"Hold invoice {ex.get('invoiceNo') or ''}: {', '.join(failed)}" if hold else f"Approve invoice {ex.get('invoiceNo') or ''} for payment").strip(),
                   "question": "Put this invoice on hold and notify AP?" if hold else f"Send for payment approval{(' to ' + band['approver']) if band else ''}?"},
    })
    if out["rulesAgree"] is False:  # be transparent: the rules engine decides, the model's narrative is replaced
        out["finding"] = ("Rules check failed: " + "; ".join(failed)) if hold else "All rule checks passed (rate, quantity, PF/ESI, duplicate)."
        out["spokenReply"] = out["finding"]
    out["steps"] = (out.get("steps") or [])[:5]
    out["model"], out["source"], out["timing"] = genai.ANALYZE_MODEL, "live", timing
    if TWO_PHASE:
        verdict = {"extracted": ex, "decision": "hold" if hold else "approve", "checks": checks, "finding": out.get("finding")}
        did = uuid.uuid4().hex[:12]
        _DETAILS[did] = (time.time(), _DETAIL_POOL.submit(
            _retry_once, genai.generate_json, media_only + [{"text": doc_core + f"Verdict: {json.dumps(verdict, ensure_ascii=False)}\n\n" + DOC_DETAIL_SCHEMA}],
            DOC_SYSTEM, genai.ANALYZE_MODEL))
        out["detailsId"] = did
    STORE.log_timing({"at": _now(), "demo_id": "D5", "input": "sample-document" if req.sampleId else "live-capture", "model": genai.ANALYZE_MODEL,
                      "latency_ms": int((dt.datetime.now(dt.timezone.utc) - started).total_seconds() * 1000),
                      "model_ms": (timing or {}).get("modelMs"), "prompt_tokens": (timing or {}).get("promptTokens"),
                      "output_tokens": (timing or {}).get("outputTokens"), "retrieval_ms": None, "hedged": (timing or {}).get("hedged"),
                      "two_phase": False, "condition": out.get("condition")})
    out["input"] = "sample-document" if req.sampleId else "live-capture"
    out["latencyMs"] = int((dt.datetime.now(dt.timezone.utc) - started).total_seconds() * 1000)
    return out


# --------------------------------------------------------------------------- public-link safeguards (EX.6)
ACCESS_CODE = os.environ.get("VSI_ACCESS_CODE", "").strip()
RATE_MAX = int(os.environ.get("VSI_RATE_PER_10MIN", "30"))
_HITS: dict[str, deque] = defaultdict(deque)


def _guard(request: Request) -> None:
    """Optional shared access code + simple per-IP sliding-window rate limit on the paid model call."""
    if ACCESS_CODE and request.headers.get("x-vsi-code", "").strip() != ACCESS_CODE:
        raise HTTPException(401, "access code required")
    ip = (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "?")).split(",")[0].strip()
    now = time.monotonic()
    q = _HITS[ip]
    while q and now - q[0] > 600:
        q.popleft()
    if len(q) >= RATE_MAX:
        raise HTTPException(429, "Too many checks from this device. Please wait a few minutes.")
    q.append(now)


@router.post("/analyze")
def analyze(req: AnalyzeIn, request: Request) -> dict:
    _guard(request)
    return analyze_core(req)


def analyze_core(req: AnalyzeIn) -> dict:
    """Grounded deep check (shared by the REST route and the Live `check_scene` tool)."""
    if req.demoId == "D5":
        return analyze_invoice(req)
    started = dt.datetime.now(dt.timezone.utc)  # end-to-end latency (retrieval included)
    k = kb()
    # PR.1: start retrieval immediately (parallel to media decoding); skip it for single live-check frames, where the
    # general hazard SOP is already in context and every second counts.
    photo = next((ph for ph in open_photos() if ph["id"] == req.sampleId), None) if req.sampleId else None
    frame_only = req.demoId == "OPEN" and (bool(photo) or (bool(req.media) and all(m.mimeType.startswith("image/") for m in req.media)))
    _q = (req.text or "What is this and is it OK? What should I do?")
    ret_future = None if frame_only else _RET_POOL.submit(retrieval.retrieve, _q if req.text else f"{_q} {req.demoId or ''}", req.demoId)
    parts: list[dict] = []
    media_items = list(req.media)
    cache_key = None
    if photo:
        media_items = [MediaIn(mimeType="image/jpeg", data=base64.b64encode((V2 / "media" / "open_photos" / photo["file"]).read_bytes()).decode())]
        cache_key = hashlib.sha1(f"{req.sampleId}|{req.text}|{req.lang}".encode()).hexdigest()
    elif req.sampleId:
        m = next((x for x in [*hero_clips(), *media()] if x["id"] == req.sampleId), None)
        if not m:
            raise HTTPException(404, "unknown sample")
        path = V2 / "media" / m["file"]  # hero clips live in media/hero/ (file = "hero/<id>.mp4")
        media_items = [MediaIn(mimeType="video/mp4", data=base64.b64encode(path.read_bytes()).decode())]
        cache_key = hashlib.sha1(f"{req.sampleId}|{req.text}|{req.lang}".encode()).hexdigest()
    for mi in media_items:
        parts.append({"inlineData": {"mimeType": mi.mimeType, "data": mi.data}})
    question = req.text or "What is this and is it OK? What should I do?"
    ctx, line_ids = _context(req.demoId)
    ret = ret_future.result() if ret_future else None  # started at request entry, in parallel with media prep (PR.1)
    kb_lines = {ln["lineId"] for s_ in k["sops"].values() if s_.get("reviewStatus") == "verified" for ln in s_["lines"]}
    evidence = []
    for h in (ret or {}).get("hits", []):
        cite = [x for x in h["lineIds"] if x in kb_lines]
        line_ids += [x for x in cite if x not in line_ids]
        evidence.append({"chunkId": h["chunkId"], "type": h["docType"], "title": h["title"], "section": h["section"], "citableLineIds": cite,
                         "text": h["text"][:500] if COMPACT else h["text"]})
    ev_txt = (f"\n\nRetrieved evidence (Vector Search, verified only; cite lineIds exactly, DRONA cardIds as dronaId):\n"
              f"{json.dumps(evidence, ensure_ascii=False)}") if evidence else ""
    prompt_core = f"Worker question (language hint: {req.lang}): {question}\n\nVi knowledge context:\n{ctx}{ev_txt}\n\n"
    media_parts = list(parts)
    schema = VERDICT_SCHEMA if TWO_PHASE else SCHEMA + (SCHEMA_CAPS if COMPACT else "")
    parts.append({"text": prompt_core + schema})

    source = "live"
    model = genai.ANALYZE_MODEL
    try:
        only_images = media_items and all(m.mimeType.startswith("image/") for m in media_items)
        model = genai.FRAME_MODEL if (req.demoId == "OPEN" and only_images) else genai.ANALYZE_MODEL
        out = genai.generate_json(parts, SYSTEM, model=model)
        if cache_key:
            _cache_put(cache_key, out)
    except Exception as e:  # noqa: BLE001
        logging.getLogger("vsi.analyze").warning("analyze failed (%s, demo=%s): %s", model, req.demoId, str(e)[:400])
        cached = _cache_get(cache_key) if cache_key else None
        if not cached:
            raise HTTPException(503, f"analysis unavailable: {e}") from e
        out, source = cached, "cached-sample"

    # D51 guardrail: unrelated media gets a polite capability answer — no finding, no SOP lines, no request, no details call
    if out.get("scope") == "out_of_scope":
        return {"scope": "out_of_scope", "kind": "out_of_scope", "assetId": None, "componentId": None, "condition": "uncertain", "area": "",
                "finding": out.get("finding") or "", "findingEn": "", "spokenReply": out.get("spokenReply") or CAPABILITY_EN, "language": out.get("language"),
                "sopLineIds": [], "citations": [], "seen": [], "heard": [], "steps": [], "identifiedBy": [], "assetConfidence": 0, "confidence": 0,
                "dronaId": None, "drona": None, "parts": [], "hotspot": None, "action": {"type": "none", "title": "", "partCodes": [], "priority": "P3", "question": ""},
                "model": model, "source": source, "input": "ai-sample" if req.sampleId else ("live-capture" if req.media else "text"),
                "latencyMs": int((dt.datetime.now(dt.timezone.utc) - started).total_seconds() * 1000), "timing": out.get("_usage"), "retrieval": None,
                "capabilities": CAPABILITIES}
    # D47: a readable nameplate / serial / QR / asset tag is matched against the asset register (stronger than appearance)
    tag = match_tag(out.get("tagRead"))
    if tag:
        out["assetId"], out["identifiedBy"] = tag, ["nameplate / tag: " + str(out.get("tagRead"))[:60]] + [x for x in (out.get("identifiedBy") or []) if "nameplate" not in x][:2]
        out["assetConfidence"] = max(out.get("assetConfidence") or 0, 0.97)
    # Validate & enrich: only real assets, components, verified SOP lines, known parts.
    asset = k["assets"].get(out.get("assetId") or "")
    comp_ids = {c["id"] for c in asset["components"]} if asset else set()
    out["componentId"] = out.get("componentId") if out.get("componentId") in comp_ids else None
    out["sopLineIds"] = [x for x in out.get("sopLineIds", []) if x in line_ids][:3]
    action = out.get("action") or {}
    action["partCodes"] = [p for p in action.get("partCodes", []) if p in k["parts"]]
    out["action"] = action
    lines_by_id = {ln["lineId"]: (sid, ln) for sid, s in k["sops"].items() for ln in s["lines"]}
    out["citations"] = [{"sopId": lines_by_id[x][0], "lineId": x, "n": lines_by_id[x][1]["n"], "text": lines_by_id[x][1]["text"]}
                        for x in out["sopLineIds"]]
    out["drona"] = next((d for d in drona_all() if d["cardId"] == out.get("dronaId")), None)
    out["parts"] = [k["parts"][p] for p in action["partCodes"]]
    if asset:
        component = next((c for c in asset["components"] if c["id"] == out["componentId"]), None)
        out["hotspot"] = component["hotspot"] if component else None
        _FAULT_STATE[asset["assetId"]] = out.get("condition") in ("fault", "unsafe")
    out["model"] = model if source == "live" else genai.ANALYZE_MODEL
    out["source"] = source
    out["input"] = "ai-sample" if req.sampleId else ("live-capture" if req.media else "text")
    if TWO_PHASE and source == "live":
        verdict = {x: out.get(x) for x in ("assetId", "componentId", "condition", "finding", "sopLineIds", "action", "spokenReply", "language")}
        out.setdefault("findingEn", out.get("finding"))
        detail_parts = media_parts + [{"text": prompt_core + f"Verdict: {json.dumps(verdict, ensure_ascii=False)}\n\n" + DETAIL_SCHEMA}]
        did = uuid.uuid4().hex[:12]
        _DETAILS[did] = (time.time(), _DETAIL_POOL.submit(_retry_once, genai.generate_json, detail_parts, SYSTEM, model))
        for old in [x for x, (t, _) in _DETAILS.items() if time.time() - t > 600]:
            _DETAILS.pop(old, None)
        out["detailsId"] = did
        out.setdefault("seen", [])
        out.setdefault("heard", [])
        out.setdefault("steps", [])
        out.setdefault("identifiedBy", [])
        out["action"].setdefault("question", "")
    out["latencyMs"] = int((dt.datetime.now(dt.timezone.utc) - started).total_seconds() * 1000)
    out["timing"] = out.pop("_usage", None)
    tm = out.get("timing") or {}
    STORE.log_timing({"at": _now(), "demo_id": req.demoId, "input": out["input"], "model": out["model"], "latency_ms": out["latencyMs"],
                      "model_ms": tm.get("modelMs"), "prompt_tokens": tm.get("promptTokens"), "output_tokens": tm.get("outputTokens"),
                      "retrieval_ms": (ret or {}).get("totalMs"), "hedged": tm.get("hedged"), "two_phase": TWO_PHASE,
                      "condition": out.get("condition")})
    out["retrieval"] = None if ret is None else {"used": bool(evidence), "hits": [{"chunkId": e["chunkId"], "type": e["type"], "title": e["title"]} for e in evidence],
                                                 "embedMs": ret.get("embedMs"), "searchMs": ret.get("searchMs"), "totalMs": ret.get("totalMs"),
                                                 "error": ret.get("error"), "region": ret.get("region")}
    return out


@router.post("/admin/reset")
async def admin_reset(request: Request) -> dict:
    """Clear all requests/approvals before a demo. Disabled unless VSI_ADMIN_CODE is set; header x-vsi-admin must match."""
    code = os.environ.get("VSI_ADMIN_CODE", "").strip()
    if not code:
        raise HTTPException(404, "not found")
    if request.headers.get("x-vsi-admin", "").strip() != code:
        raise HTTPException(403, "admin code required")
    _ensure_store()
    n = STORE.clear()
    fixes = STORE.clear_docs("drona")      # written-back past fixes (the curated register is untouched)
    reps = STORE.clear_docs("reports")
    _publish({"type": "hello", "requests": []})
    return {"cleared": n, "writtenBackFixesCleared": fixes, "reportsCleared": reps}


@router.get("/analyze/details/{did}")
async def analyze_details(did: str) -> dict:
    """Phase B of a two-phase analysis: supporting detail (seen/heard/steps/past fix/parts/request question)."""
    item = _DETAILS.get(did)
    if not item:
        raise HTTPException(404, "details expired or served by another instance")
    try:
        d = await asyncio.wait_for(asyncio.wrap_future(item[1]), timeout=60)  # room for one retry (L6)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(503, f"details unavailable: {e}") from e
    k = kb()
    codes = [p for p in d.get("partCodes", []) if p in k["parts"]]
    drona = next((x for x in drona_all() if x["cardId"] == d.get("dronaId")), None)
    return {"seen": (d.get("seen") or [])[:3], "heard": (d.get("heard") or [])[:3], "steps": (d.get("steps") or [])[:3],
            "identifiedBy": (d.get("identifiedBy") or [])[:3], "assetConfidence": d.get("assetConfidence"),
            "dronaId": drona["cardId"] if drona else None, "drona": drona, "partCodes": codes, "parts": [k["parts"][p] for p in codes],
            "question": d.get("question") or "", "timing": d.get("_usage"),
            **({"issues": (d.get("issues") or [])[:3], "extractedExtra": {x: d.get(x) for x in ("vendorGstin", "taxableInr", "gstInr")}}
               if "issues" in d else {})}


# --------------------------------------------------------------------------- requests & approvals (real time)
_SUBSCRIBERS: list[asyncio.Queue] = []  # SSE clients on this instance; Firestore listener fans out changes from all instances


class RequestIn(BaseModel):
    demoId: str
    assetId: str
    componentId: str | None = None
    title: str
    finding: str
    priority: str = "P2"
    partCodes: list[str] = []
    sopLineIds: list[str] = []
    actionType: str | None = None
    evidence: str | None = None
    requestedBy: str = ""


class DecisionIn(BaseModel):
    decision: str = Field(pattern="^(approve|reject)$")
    by: str = "Supervisor"
    note: str = ""
    role: str = ""  # D45: the approver role the decision is made as ("" = demo console, any role)


def _now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def _publish(event: dict) -> None:
    for q in list(_SUBSCRIBERS):
        q.put_nowait(event)


def _ensure_store() -> None:
    STORE.start(asyncio.get_running_loop(), lambda rec: _publish({"type": "hello", "requests": STORE.all()}) if rec.get("_removed")
                else _publish({"type": "request", "request": rec}))


def _save(rec: dict) -> None:
    STORE.put(json.loads(json.dumps(rec)))  # snapshot copy (Firestore-safe)
    _publish({"type": "request", "request": rec})


@router.post("/requests")
async def create_request(r: RequestIn) -> dict:
    _ensure_store()
    return new_request(r)


def new_request(r: RequestIn) -> dict:
    """Shared by the button (POST /requests) and the Live voice tool, so both produce identical requests."""
    route = kb()["routes"].get(r.demoId, {})
    # I-85: the button and the voice "haan, bhej do" can both fire for the same finding within a second; one request only.
    cutoff = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(seconds=90)).isoformat(timespec="seconds")
    _voice = lambda x: str(x or "").startswith("Raised by voice")  # noqa: E731
    for prev in STORE.all():
        if (prev.get("demoId") == r.demoId and prev.get("status") == "pending_approval" and str(prev.get("createdAt") or "") >= cutoff
                and _voice(prev.get("evidence")) != _voice(r.evidence)):
            return prev
    rid = f"REQ-{uuid.uuid4().hex[:6].upper()}"
    done = (route.get("doneLabelByAction") or {}).get(r.actionType or "") or route.get("doneLabel") or "next step started"
    persona = next((f"{d['personaId']} · {d['persona']}" for d in kb()["demos"] if d["demoId"] == r.demoId), "Field worker")
    by = r.requestedBy or persona
    rec = {**r.model_dump(), "requestedBy": by, "requestId": rid, "status": "pending_approval", "approver": route.get("approverRole"),
           "next": route.get("next"), "doneLabel": done, "createdAt": _now(), "timeline": [{"at": _now(), "status": "pending_approval", "by": by}]}
    _save(rec)
    return rec


@router.get("/requests")
async def list_requests_route() -> list[dict]:
    _ensure_store()  # fresh instance: load from Firestore before answering
    return STORE.all()


def list_requests() -> list[dict]:
    return STORE.all()


@router.post("/requests/{rid}/decision")
async def decide(rid: str, d: DecisionIn) -> dict:
    _ensure_store()
    rec = STORE.get(rid)
    if not rec:
        raise HTTPException(404, "unknown request")
    if d.role and d.role != rec.get("approver"):
        raise HTTPException(403, f"this request is for {rec.get('approver')}, not {d.role}")
    if rec.get("status") != "pending_approval":
        raise HTTPException(409, f"already {rec.get('status')}")
    rec["status"] = "approved" if d.decision == "approve" else "rejected"
    rec["timeline"].append({"at": _now(), "status": rec["status"], "by": d.by, "note": d.note})
    _save(rec)
    if rec["status"] == "approved":
        async def follow_up() -> None:  # next step in the chain (permit / crew) appears automatically
            await asyncio.sleep(3)
            nxt = "next_step"  # generic: label comes from the demo route (doneLabel), e.g. e-PTW issued / crew dispatched
            rec["status"] = nxt
            rec["timeline"].append({"at": _now(), "status": nxt, "by": rec.get("next") or "System"})
            _save(rec)
        asyncio.create_task(follow_up())
    return rec


def acknowledge(rid: str, by: str) -> dict:
    """merge.md P5: the supervisor saw an urgent request. Recorded on the timeline; the status does not change
    (approve / reject still decide it). Nothing is dispatched or sent anywhere."""
    rec = STORE.get(rid)
    if not rec:
        raise HTTPException(404, "unknown request")
    if not rec.get("acknowledgedBy"):
        rec["acknowledgedBy"], rec["acknowledgedAt"] = by, _now()
        rec["timeline"].append({"at": rec["acknowledgedAt"], "status": "acknowledged", "by": by, "note": "Seen by the supervisor (urgent alert)"})
        _save(rec)
    return rec


class CloseIn(BaseModel):
    fix: str = Field(min_length=5, max_length=600)
    minutes: int | None = None
    by: str = ""


@router.post("/requests/{rid}/close")
async def close_job(rid: str, c: CloseIn) -> dict:
    """D44: close an approved job with what actually fixed it → a new Saksham DRONA card, verified by the approver, that every
    later answer (chat, Live, deep check) can use. Only approved jobs can be closed."""
    _ensure_store()
    rec = STORE.get(rid)
    if not rec:
        raise HTTPException(404, "unknown request")
    if rec.get("status") not in ("approved", "next_step"):
        raise HTTPException(409, "only an approved job can be closed")
    today = dt.datetime.now(dt.timezone.utc).date().isoformat()
    card = {"cardId": f"DRONA-VSI-{rid.split('-')[-1]}", "assetId": rec.get("assetId") if rec.get("assetId") in kb()["assets"] else None,
            "componentId": rec.get("componentId"), "symptom": rec.get("finding") or rec.get("title"), "rootCause": rec.get("title"),
            "verifiedFix": c.fix.strip() + (f" ({c.minutes} min)" if c.minutes else ""), "outcome": "Closed via Vi; fix reported by the worker, not yet verified",
            "date": today, "evidence": f"{rid} · {rec.get('evidence') or ''}"[:300], "verifiedBy": None, "reportedBy": c.by or rec.get("requestedBy"), "approvedBy": rec.get("approver"),
            "source": "vsi-closed-job", "demo": rec.get("demoId")}
    STORE.put_doc("drona", card["cardId"], card)
    rec["status"] = "closed"
    rec["closure"] = {"fix": c.fix.strip(), "minutes": c.minutes, "by": c.by or rec.get("requestedBy"), "dronaId": card["cardId"], "at": _now()}
    rec["timeline"].append({"at": _now(), "status": "closed", "by": c.by or rec.get("requestedBy"), "note": c.fix.strip()[:120]})
    _save(rec)
    return {"request": rec, "drona": card}


@router.get("/drona")
def drona_library(q: str = "", assetId: str = "") -> dict:
    """Searchable past-fix library: Vector Search over the register + keyword match over written-back cards."""
    cards = drona_all()
    if assetId:
        cards = [d for d in cards if d.get("assetId") == assetId]
    if q.strip():
        ranked: list[str] = []
        ret = retrieval.retrieve(q, None, k=8) or {}
        ranked += [h["chunkId"] for h in ret.get("hits", []) if h.get("docType") == "drona"]
        words = [w for w in q.lower().split() if len(w) > 2]
        ranked += [d["cardId"] for d in cards if any(w in json.dumps(d, ensure_ascii=False).lower() for w in words)]
        order = {cid: i for i, cid in reversed(list(enumerate(ranked)))}
        cards = sorted([d for d in cards if d["cardId"] in order], key=lambda d: order[d["cardId"]])
    return {"cards": cards, "total": len(drona_all())}


@router.get("/requests/stream")
async def stream() -> StreamingResponse:
    _ensure_store()
    q: asyncio.Queue = asyncio.Queue()
    _SUBSCRIBERS.append(q)

    async def gen():
        try:
            yield f"data: {json.dumps({'type': 'hello', 'requests': list_requests()})}\n\n"
            while True:
                try:
                    ev = await asyncio.wait_for(q.get(), timeout=15)
                    yield f"data: {json.dumps(ev)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keep-alive\n\n"
        finally:
            _SUBSCRIBERS.remove(q)

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})
