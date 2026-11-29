"""Seed placeholder adapter.

Maps the legacy prototype KB (app/synthetic_kb/vedanta_knowledge_base.json) onto the typed contracts so the
UI is realistic before the demo flow is locked. NOT generated data, and replaced in Stage B (see build.md).
"""

from __future__ import annotations

import datetime as dt
import json
import uuid
from functools import lru_cache

from app.config import settings
from app.contracts import (
    DronaCard,
    GuideStep,
    LanguageOption,
    PersonaSummary,
    Report,
    ReportSection,
    SceneSummary,
    SopCitation,
)

SOURCE = "seed-placeholder"

# Any language is allowed. "auto" detects from speech/text. The listed ones are the Indian languages
# Gemini Live speaks natively (verified: ai.google.dev/gemini-api/docs/live-guide). Dialects without native
# Live voice (Mewari, Marwari, Chhattisgarhi, ...) work as text and use a Hindi-voice approximation.
LANGUAGES = [
    LanguageOption(code="auto", label="Auto-detect · any language"),
    LanguageOption(code="en", label="English"),
    LanguageOption(code="hi", label="हिन्दी · Hindi"),
    LanguageOption(code="bn", label="বাংলা · Bengali"),
    LanguageOption(code="mr", label="मराठी · Marathi"),
    LanguageOption(code="te", label="తెలుగు · Telugu"),
    LanguageOption(code="ta", label="தமிழ் · Tamil"),
    LanguageOption(code="gu", label="ગુજરાતી · Gujarati"),
    LanguageOption(code="kn", label="ಕನ್ನಡ · Kannada"),
    LanguageOption(code="ml", label="മലയാളം · Malayalam"),
    LanguageOption(code="or", label="ଓଡ଼ିଆ · Odia"),
    LanguageOption(code="pa", label="ਪੰਜਾਬੀ · Punjabi"),
    LanguageOption(code="as", label="অসমীয়া · Assamese"),
    LanguageOption(code="ur", label="اردو · Urdu"),
    LanguageOption(code="ne", label="नेपाली · Nepali"),
    LanguageOption(code="sd", label="سنڌي · Sindhi"),
    LanguageOption(code="mewari", label="मेवाड़ी · Mewari (text; Hindi voice)", liveVoice=False),
    LanguageOption(code="marwari", label="मारवाड़ी · Marwari (text; Hindi voice)", liveVoice=False),
    LanguageOption(code="hne", label="छत्तीसगढ़ी · Chhattisgarhi (text; Hindi voice)", liveVoice=False),
]

_KIND_BY_PREFIX = {"NON-SOP": "violation", "HAZARD": "hazard", "AVAILABLE CONTROL": "control"}


@lru_cache
def _kb() -> dict:
    return json.loads(settings.seed_kb.read_text(encoding="utf-8"))


@lru_cache
def personas() -> list[PersonaSummary]:
    path = settings.persona_manifest
    if not path.exists():
        return []
    data = json.loads(path.read_text(encoding="utf-8"))
    items = data.get("personas", data) if isinstance(data, dict) else data
    if isinstance(items, dict):
        items = list(items.values())
    out = []
    for p in items:
        if isinstance(p, dict) and p.get("id") and p.get("title"):
            out.append(
                PersonaSummary(
                    id=p["id"],
                    title=p["title"],
                    segment=p.get("segment") or _domain_label(p),
                    languages=p.get("languages") or p.get("supportedLanguages") or [],
                    connectivityZone=p.get("connectivityZone"),
                    vsiModalities=p.get("vsiModalities") or [],
                )
            )
    return out


def _domain_label(p: dict) -> str | None:
    dom = p.get("primaryDomain")
    if isinstance(dom, dict):
        return dom.get("label") or dom.get("name")
    return str(dom).replace("_", " ").title() if dom else None


def _raw_scenes() -> dict[str, dict]:
    return _kb()["demoScenes"]


def _sop(sop_id: str) -> dict:
    return next(s for s in _kb()["sopClauses"] if s["sopId"] == sop_id)


def _drona_raw(card_id: str) -> dict:
    return next(c for c in _kb()["dronaCards"] if c["cardId"] == card_id)


def scene_summary(scene_id: str) -> SceneSummary:
    s = _raw_scenes()[scene_id]
    photo = s.get("photoUrl", "").rsplit("/", 1)[-1]
    return SceneSummary(
        sceneId=s["sceneId"],
        title=s["title"],
        site=s["site"],
        domain=_sop(s["sopId"]).get("domain", "mining"),
        personaId=s.get("personaId", "P02"),
        photoUrl=f"/demo_photos/{photo}",
        reportCode=s.get("reportCode", "FHM-RPT"),
    )


def scenes() -> list[SceneSummary]:
    return [scene_summary(k) for k in _raw_scenes()]


def has_scene(scene_id: str | None) -> bool:
    return bool(scene_id) and scene_id in _raw_scenes()


def citation(scene_id: str) -> SopCitation:
    s = _sop(_raw_scenes()[scene_id]["sopId"])
    return SopCitation(
        sopId=s["sopId"],
        title=s["title"],
        section=s["section"],
        lineRange=s["lineRange"],
        quote=s["exactQuote"],
        criticalRisk=s.get("criticalRisk"),
    )


def drona(scene_id: str) -> DronaCard:
    c = _drona_raw(_raw_scenes()[scene_id]["dronaId"])
    return DronaCard(
        cardId=c["cardId"],
        site=c["site"],
        asset=c["asset"],
        author=c["author"],
        symptom=c["symptom"],
        rootCause=c["icamRootCause"],
        verifiedFix=c["verifiedFix"],
        outcome=c.get("recoveryUptimeNote", ""),
        vernacular=c.get("vernacularSummary") or {},
    )


def steps(scene_id: str) -> list[GuideStep]:
    s = _sop(_raw_scenes()[scene_id]["sopId"])
    ref = f"{s['sopId']} · {s['lineRange']}"
    out = []
    for i, text in enumerate(s.get("mandatoryProcedure", []), start=1):
        clean = text.split(". ", 1)[1] if text[:3].strip(". ").isdigit() and ". " in text else text
        out.append(GuideStep(n=i, text=clean, sopRef=ref))
    return out


def detections(scene_id: str) -> list[dict]:
    out = []
    for d in _raw_scenes()[scene_id].get("detections", []):
        label = d["label"]
        kind = next((v for k, v in _KIND_BY_PREFIX.items() if label.upper().startswith(k)), "hazard")
        text = label.split(":", 1)[1].strip() if ":" in label else label
        out.append({"label": text, "kind": kind, "box": tuple(d["box"])})
    return out


def severity(scene_id: str) -> str:
    return _raw_scenes()[scene_id].get("severity", "CRITICAL")


def match_scene(text: str, fallback: str | None) -> str:
    """Keyword router used by the chat stub until real retrieval exists (Stage B)."""
    t = text.lower()
    rules = [
        ("rail", "rail_joint_skids"),
        ("track", "rail_joint_skids"),
        ("skid", "rail_joint_skids"),
        ("wax", "cairn_waxy_spill"),
        ("crude", "cairn_waxy_spill"),
        ("well", "cairn_waxy_spill"),
        ("stope", "mining_stope_brow"),
        ("brow", "mining_stope_brow"),
        ("crack", "mining_stope_brow"),
        ("bolt", "mining_stope_brow"),
    ]
    for kw, sid in rules:
        if kw in t and sid in _raw_scenes():
            return sid
    if fallback and fallback in _raw_scenes():
        return fallback
    return next(iter(_raw_scenes()))


def build_report(scene_id: str, persona_id: str | None, code: str | None) -> Report:
    s = _raw_scenes()[scene_id]
    summ = scene_summary(scene_id)
    cit = citation(scene_id)
    card = drona(scene_id)
    return Report(
        dataSource=SOURCE,
        reportId=f"RPT-{uuid.uuid4().hex[:8].upper()}",
        code=code or summ.reportCode,
        title=s.get("reportTitle", "Field Hazard & SOP Mitigation Report"),
        sceneId=scene_id,
        site=summ.site,
        personaId=persona_id or summ.personaId,
        createdAt=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        status="pending_approval",
        recipient=settings.report_recipient,
        severity=severity(scene_id),
        photoUrl=summ.photoUrl,
        sections=[
            ReportSection(heading="1 · Observation", body=summ.title),
            ReportSection(heading="2 · AI visual findings", items=[d["label"] for d in detections(scene_id)]),
            ReportSection(
                heading="3 · Governing SOP clause",
                body=f"{cit.sopId} · {cit.section} · {cit.lineRange}\n{cit.quote}",
            ),
            ReportSection(heading="4 · Containment & mitigation steps", items=[st.text for st in steps(scene_id)]),
            ReportSection(heading="5 · Institutional memory (SAKSHAM DRONA)", body=f"{card.cardId}: {card.verifiedFix}"),
            ReportSection(heading="6 · Sign-off", body="Prepared by V-SI · Pending Shift Mine Captain approval"),
        ],
    )
