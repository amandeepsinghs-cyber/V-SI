"""DB10: knowledge-base adapter over knowledge/ (generated draft tier). Falls back to app/seed.py if knowledge/ is absent.

Stage A/DB10 answers are retrieval-only (no LLM at runtime): keyword retrieval over SOP lines + DRONA cards with
line-level citations. Stage B replaces retrieval/answer composition with ADK + Gemini behind the same contracts.
"""

from __future__ import annotations

import datetime as dt
import json
import re
import uuid
from functools import lru_cache
from pathlib import Path

from app.config import settings
from app.contracts import DronaCard, GuideStep, Report, ReportSection, SceneSummary, SopCitation

K: Path = settings.knowledge_dir
SOURCE = "generated"
REPORT_CODE = {"P10": "PMC-RPT", "P06": "HEMM-DEF-RPT", "P24": "LOTO-PACK", "P02": "FHM-RPT", "P07": "FHM-RPT",
               "P01": "SSH-RPT", "P14": "FHM-RPT"}
REPORT_TITLE = {"PMC-RPT": "Potline Moisture & Bath-Contact Clearance Report", "HEMM-DEF-RPT": "HEMM Pre-Shift Defect & Hazard Report",
                "LOTO-PACK": "e-PTW / One Man One Lock Isolation Clearance Pack", "FHM-RPT": "Field Hazard & SOP Mitigation Report",
                "SSH-RPT": "Stope Shift Handover & Strata Hazard Report"}
SEED_DETECTIONS = {  # boxes for the two reused seed photos (from the legacy prototype)
    "P02-hazard": [("Pressurized water hose aimed at oil slick", "violation", (54, 36, 38, 44)),
                   ("Hydraulic oil approaching dewatering sump", "hazard", (16, 56, 46, 34)),
                   ("Unused oleophilic sorbent pads", "control", (8, 26, 26, 24))],
}
_TOKEN = re.compile(r"[a-z0-9\u0900-\u0dff]+")


def available() -> bool:
    return (K / "sops" / "sop_lines.jsonl").exists() and (K / "scenes" / "scenes.jsonl").exists()


def _jl(p: Path) -> list[dict]:
    if not p.exists():
        return []
    out = []
    for line in p.read_text(encoding="utf-8").splitlines():
        if line.strip():
            row = json.loads(line)
            for k, v in list(row.items()):
                if isinstance(v, str) and v[:1] in "[{":
                    try:
                        row[k] = json.loads(v)
                    except json.JSONDecodeError:
                        pass
            out.append(row)
    return out


@lru_cache
def data() -> dict:
    docs = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted((K / "sops").glob("V*.json"))}
    specs = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted((K / "specs").glob("P*.json"))}
    return {
        "docs": docs,
        # Only safety-verified SOPs are citable; needs_human docs are quarantined.
        "lines": [ln for ln in _jl(K / "sops" / "sop_lines.jsonl") if ln.get("reviewStatus") == "verified"],
        "drona": _jl(K / "memory" / "drona_cards.jsonl"),
        "incidents": _jl(K / "memory" / "incidents.jsonl"),
        "scenes": _jl(K / "scenes" / "scenes.jsonl"),
        "specs": specs,
        "assets": _jl(K / "master" / "assets.jsonl"),
    }


def _tokens(text: str) -> set[str]:
    return {t for t in _TOKEN.findall(text.lower()) if len(t) > 2}


def personas_focus() -> list[str]:
    return sorted(data()["specs"])


def scene_summary(row: dict) -> SceneSummary:
    spec = data()["specs"][row["personaId"]]
    tag = "SOP-compliant" if row["expectedVerdict"] == "COMPLIANT" else "Hazard"
    desc = row["description"].replace("Compliant version of: ", "")
    return SceneSummary(sceneId=row["sceneId"], title=f"{row['personaId']} {tag} · {desc[:90]}",
                        site=f"{spec['site']['name']} · {spec['zone']}", domain=spec["business"], personaId=row["personaId"],
                        photoUrl=f"/kb/scenes/{row['file']}", reportCode=REPORT_CODE.get(row["personaId"], "FHM-RPT"))


def scenes() -> list[SceneSummary]:
    rows = sorted(data()["scenes"], key=lambda r: (r["expectedVerdict"] != "STOP", r["personaId"]))
    return [scene_summary(r) for r in rows]


def scene_row(scene_id: str) -> dict | None:
    return next((r for r in data()["scenes"] if r["sceneId"] == scene_id), None)


def _line(line_id: str) -> dict | None:
    return next((ln for ln in data()["lines"] if ln["lineId"] == line_id), None)


def citation_for(line_ids: list[str]) -> SopCitation:
    lines = [ln for ln in (_line(x) for x in line_ids) if ln]
    first = lines[0]
    doc = data()["docs"][first["sopId"]]
    nums = [ln["n"] for ln in lines]
    rng = f"Line {nums[0]}" if len(nums) == 1 else f"Lines {min(nums)}–{max(nums)}"
    quote = " ".join(f"Line {ln['n']}: {ln['text']}" if i == 0 else ln["text"] for i, ln in enumerate(lines[:2]))
    heads = [ln for ln in doc["lines"] if ln["kind"] == "heading" and ln["n"] < first["n"]]
    section = heads[-1]["text"] if heads else next((s for s in doc.get("sections", []) if s), doc["title"])
    return SopCitation(sopId=doc["sopId"], title=doc["title"], section=section, lineRange=rng, quote=quote,
                       criticalRisk=", ".join(doc.get("criticalRisks", [])) or None)


def steps_for(sop_id: str, limit: int = 7) -> list[GuideStep]:
    doc = data()["docs"][sop_id]
    out = []
    for ln in doc["lines"]:
        if ln["kind"] == "step" and re.match(r"^\d+[.)]", ln["text"]):
            out.append(GuideStep(n=len(out) + 1, text=re.sub(r"^\d+[.)]\s*", "", ln["text"]), sopRef=f"{sop_id} · Line {ln['n']}"))
        if len(out) >= limit:
            break
    return out


def drona_for(persona_id: str, prefer_text: str = "") -> DronaCard | None:
    cards = [c for c in data()["drona"] if persona_id in c.get("personaIds", [])]
    if not cards:
        return None
    q = _tokens(prefer_text)
    card = max(cards, key=lambda c: len(q & _tokens(c["symptom"] + " " + c["verifiedFix"]))) if q else cards[0]
    peepo = card.get("rootCausePeepo") or {}
    return DronaCard(cardId=card["cardId"], site=card["siteId"], asset=card.get("assetId") or "", author=card["author"],
                     symptom=card["symptom"], rootCause="; ".join(f"{k}: {v}" for k, v in peepo.items()),
                     verifiedFix=card["verifiedFix"], outcome=card["outcome"], vernacular=card.get("vernacularSummary") or {})


def _fallback_refs(pid: str) -> list[str]:
    """First verified NO-GO line for the persona (any of its SOPs), else a verified cross-cutting standard line."""
    for prefix in (f"VSI-{pid}-SOP-", "VSF-STD-"):
        refs = [ln["lineId"] for ln in data()["lines"] if ln["sopId"].startswith(prefix) and ln["kind"] == "nogo"]
        if refs:
            return refs[:1]
    return [data()["lines"][0]["lineId"]]


def vision(scene_id: str) -> dict:
    row = scene_row(scene_id) or data()["scenes"][0]
    pid = row["personaId"]
    refs = row.get("sopRefs") or [ln["lineId"] for ln in data()["lines"] if ln["sopId"] == f"VSI-{pid}-SOP-01" and ln["kind"] == "nogo"][:1]
    refs = [r for r in refs if _line(r)]
    if not refs:  # SOP lines may have been revised or quarantined since the scene was linked
        refs = _fallback_refs(pid)
    cit = citation_for(refs)
    verdict = row["expectedVerdict"]
    dets = [{"label": a, "kind": b, "box": c} for a, b, c in SEED_DETECTIONS.get(row["sceneId"], [])]
    return {"scene": scene_summary(row), "verdict": verdict,
            "severity": "CRITICAL · STOP WORK · NON-SOP CONDITION" if verdict == "STOP" else "CONTROLS VERIFIED",
            "detections": dets, "citation": cit, "drona": drona_for(pid, row["description"]), "steps": steps_for(cit.sopId)}


def retrieve(query: str, persona_id: str | None, k: int = 3) -> list[tuple[float, dict]]:
    q = _tokens(query)
    scored = []
    for ln in data()["lines"]:
        if ln["kind"] not in ("step", "nogo"):
            continue
        own = persona_id and ln["sopId"].startswith(f"VSI-{persona_id}-")
        if not (own or ln["sopId"].startswith("VSF-STD-") or ln["sopId"].startswith("VED-POL-") or not persona_id):
            continue
        overlap = len(q & _tokens(ln["text"] + " " + data()["docs"][ln["sopId"]]["title"]))
        if overlap:
            scored.append((overlap + (0.5 if own else 0), ln))
    scored.sort(key=lambda x: -x[0])
    return scored[:k]


def chat(message: str, persona_id: str | None, scene_id: str | None, lang: str) -> dict:
    pid = persona_id if persona_id in data()["specs"] else (scene_row(scene_id or "") or {}).get("personaId", personas_focus()[0])
    hits = retrieve(message, pid)
    if not hits or hits[0][0] < 3:
        cit = citation_for(_fallback_refs(pid))
        return {"answer": ("No Vedanta SOP in the draft knowledge base matches this question closely. Advisory: stop, make the area "
                           "safe, and call your supervisor. Showing the closest governing SOP for your role."),
                "grounding": "advisory", "citations": [cit], "drona": drona_for(pid, message), "steps": []}
    top = hits[0][1]
    cit = citation_for([top["lineId"]] + [h[1]["lineId"] for h in hits[1:] if h[1]["sopId"] == top["sopId"]][:1])
    card = drona_for(pid, message)
    vern = card.vernacular.get(lang) if card and lang not in ("auto", "en") else None
    answer = vern or (f"As per {cit.sopId} ({cit.lineRange}): {top['text']} Follow the steps below in order."
                      + (f" A similar case was solved before: DRONA {card.cardId}." if card else ""))
    return {"answer": answer, "grounding": "primary", "citations": [cit], "drona": card, "steps": steps_for(top["sopId"])}


def build_report(scene_id: str, persona_id: str | None) -> Report:
    v = vision(scene_id)
    s: SceneSummary = v["scene"]
    code = REPORT_CODE.get(s.personaId, "FHM-RPT")
    return Report(
        dataSource=SOURCE, reportId=f"RPT-{uuid.uuid4().hex[:8].upper()}", code=code, title=REPORT_TITLE[code], sceneId=scene_id,
        site=s.site, personaId=persona_id or s.personaId, createdAt=dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        status="pending_approval", recipient=settings.report_recipient, severity=v["severity"], photoUrl=s.photoUrl,
        sections=[
            ReportSection(heading="1 · Observation", body=s.title),
            ReportSection(heading="2 · AI visual findings", items=[d["label"] for d in v["detections"]] or [v["scene"].title]),
            ReportSection(heading="3 · Governing SOP clause", body=f"{v['citation'].sopId} · {v['citation'].lineRange}\n{v['citation'].quote}"),
            ReportSection(heading="4 · Containment & mitigation steps", items=[st.text for st in v["steps"]]),
            ReportSection(heading="5 · Institutional memory (SAKSHAM DRONA)",
                          body=f"{v['drona'].cardId}: {v['drona'].verifiedFix}" if v["drona"] else "No matching DRONA card"),
            ReportSection(heading="6 · Sign-off", body="Prepared by V-SI · Pending supervisor approval"),
        ])
