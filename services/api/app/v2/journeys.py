"""Persona journeys + guided SOP mode (build.md §J · Verbatim 16).

GET /api/v2/journeys            5 persona day-in-the-life journeys (beats grounded in verified data) + avatar URLs
GET /api/v2/guide/{sop_id}      guided step-by-step SOP: NO-GO lines first, then steps (verified only), translated to the
                                worker's language (?lang=Hindi), lineIds preserved; cached per (SOP, language)
"""

from __future__ import annotations

import json
import threading
from concurrent.futures import ThreadPoolExecutor

from fastapi import APIRouter, HTTPException

from app.v2 import api as v2
from app.v2 import genai

router = APIRouter(prefix="/api/v2", tags=["journeys"])
JOURNEYS = v2.V2 / "journeys" / "journeys.json"
_GUIDE_CACHE: dict[tuple[str, str], dict] = {}
_LOCK = threading.Lock()
# Pre-translated guides for the journey (SOP, language) pairs ship with the app → the guided mode opens instantly.
GUIDE_FILE = v2.V2 / "journeys" / "guide_cache.json"
try:
    for _k, _v in (json.loads(GUIDE_FILE.read_text(encoding="utf-8")) if GUIDE_FILE.exists() else {}).items():
        _sid, _lg = _k.split("|", 1)
        _GUIDE_CACHE[(_sid, _lg)] = _v
except Exception:  # noqa: BLE001
    pass
_POOL = ThreadPoolExecutor(8)


def _translate_chunk(chunk: dict[str, str], lang: str) -> dict[str, str]:
    out = genai.generate_json(
        [{"text": f"Translate each SOP line into {lang} for a frontline worker: simple, spoken style, same meaning, keep numbers, "
                  "units and tags exactly, keep 'NO-GO' as a clear warning word. Return ONLY JSON {\"lines\": {lineId: translatedText}}.\n"
                  + json.dumps(chunk, ensure_ascii=False)}],
        "You are a precise safety-document translator for Indian industrial workers. Never add or drop instructions.",
        model=genai.ANALYZE_MODEL)
    return out.get("lines") or {}


def journeys_data() -> list[dict]:
    d = json.loads(JOURNEYS.read_text(encoding="utf-8")) if JOURNEYS.exists() else {"journeys": []}
    out = []
    for j in d["journeys"]:
        av = j.get("avatar")
        out.append({**j, "avatarUrl": f"/kb2/personas/avatars/{av}.jpg" if av and (v2.V2 / "personas" / "avatars" / f"{av}.jpg").exists() else None})
    return out


@router.get("/journeys")
def journeys() -> dict:
    return {"journeys": journeys_data()}


def guide_steps(sop_id: str, lang: str = "English") -> dict:
    sop = v2.kb()["sops"].get(sop_id)
    if not sop:
        raise HTTPException(404, "unknown SOP")
    lines = [ln for ln in v2.citable_lines(sop) if ln.get("kind") in ("nogo", "step")]
    if not lines:
        raise HTTPException(409, "SOP is not safety-verified; guided mode only uses verified SOPs")
    lines = [ln for ln in lines if ln["kind"] == "nogo"] + [ln for ln in lines if ln["kind"] == "step"]  # safety rules first
    lang = (lang or "English").strip() or "English"
    key = (sop_id, lang.lower())
    with _LOCK:
        if key in _GUIDE_CACHE:
            return _GUIDE_CACHE[key]
    texts = {ln["lineId"]: ln["text"] for ln in lines}
    translated = dict(texts)
    if lang.lower() not in ("english", "en"):
        try:  # 6 lines per call, all calls in parallel: output length dominates latency
            items = list(texts.items())
            chunks = [dict(items[i:i + 6]) for i in range(0, len(items), 6)]
            tr: dict[str, str] = {}
            for part in _POOL.map(lambda c: _translate_chunk(c, lang), chunks):
                tr.update(part)
            translated = {k: (tr.get(k) or v) for k, v in texts.items()}
        except Exception:  # noqa: BLE001  fall back to the verified English text (never invent)
            lang = "English"
    res = {"sopId": sop_id, "title": v2._clean_title(sop["title"]), "lang": lang,
           "steps": [{"lineId": ln["lineId"], "n": ln["n"], "kind": ln["kind"], "text": translated[ln["lineId"]], "original": ln["text"]} for ln in lines]}
    with _LOCK:
        _GUIDE_CACHE[key] = res
    return res


@router.get("/guide/{sop_id}")
def guide(sop_id: str, lang: str = "English") -> dict:
    return guide_steps(sop_id, lang)
