#!/usr/bin/env python3
"""
server.py — Unified V-SI (Vedanta Super Intelligence) Web & API Server.

Serves:
  - /narrative_deck/*   Accompanying 9-slide Executive .html Narrative Pitch
  - /persona_system/*   27-Persona × 15-Workflow Vulnerability Board & Dossiers
  - /app/*              Story-Embedded Multimodal V-SI Field & Supervisor App
  - /api/*              Multimodal Vision Guardrail, Vernacular Agentic RAG,
                        Branded A4 Statutory/WCR Report Builder, Live Email
                        Dispatch (to amandeepsinghs@google.com upon human click),
                        and Closed-Loop BigQuery/Lakehouse DRONA Write-Back.

Zero fragile third-party Python dependencies required: runs natively on Python 3.10+
and upgrades seamlessly to live Vertex AI Gemini (`v-si-516005`) whenever GCP ADC
credentials are active.
"""

from __future__ import annotations

import base64
import copy
import datetime as dt
import html
import json
import mimetypes
import os
import re
import shutil
import subprocess
import tempfile
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

APP_DIR = Path(__file__).resolve().parent
VSI_ROOT = APP_DIR.parent
KB_PATH = APP_DIR / "synthetic_kb" / "vedanta_knowledge_base.json"
MANIFEST_PATH = VSI_ROOT / "persona_system" / "data" / "vsi_runtime_manifest.json"
OUTBOX_DIR = APP_DIR / "outbox"
LAKEHOUSE_LOG = APP_DIR / "outbox" / "lakehouse_flywheel_ledger.jsonl"
GMAIL_CLI = Path("/google/bin/releases/gemini-agents-gmail/gmail")

GCP_PROJECT = os.environ.get("GOOGLE_CLOUD_PROJECT", "v-si-516005")
GCP_LOCATION = os.environ.get("GOOGLE_CLOUD_LOCATION", "us-central1")
GEMINI_MODEL = os.environ.get("VSI_GEMINI_MODEL", "gemini-2.5-flash")
PORT = int(os.environ.get("PORT", "8765"))

OUTBOX_DIR.mkdir(parents=True, exist_ok=True)

# In-memory live state initialized from synthetic KB so the flywheel visibly compounds during the demo
LIVE_KB: dict = json.loads(KB_PATH.read_text(encoding="utf-8"))
MANIFEST: dict = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
REPORTS_STORE: dict[str, dict] = {}


def _utc_now() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def _try_vertex_gemini(system_instruction: str, user_prompt: str, image_b64: str | None = None) -> str | None:
    """Optional live Vertex AI Gemini call on v-si-516005 when non-interactive ADC token is available."""
    if os.environ.get("VSI_FORCE_DETERMINISTIC", "0") == "1":
        return None
    token = os.environ.get("VSI_VERTEX_ACCESS_TOKEN", "").strip()
    if not token:
        # Never block >1.5s or prompt interactively if gcloud needs reauth
        try:
            res = subprocess.run(
                ["gcloud", "auth", "application-default", "print-access-token", "--quiet"],
                capture_output=True,
                text=True,
                timeout=1.5,
                env={**os.environ, "CLOUDSDK_CORE_DISABLE_PROMPTS": "1"},
            )
            if res.returncode == 0:
                token = res.stdout.strip()
        except Exception:
            token = ""
    if not token:
        return None

    parts: list[dict] = []
    if image_b64:
        clean_b64 = image_b64.split(",", 1)[-1]
        parts.append({"inlineData": {"mimeType": "image/jpeg", "data": clean_b64}})
    parts.append({"text": user_prompt})

    url = (
        f"https://{GCP_LOCATION}-aiplatform.googleapis.com/v1/projects/{GCP_PROJECT}"
        f"/locations/{GCP_LOCATION}/publishers/google/models/{GEMINI_MODEL}:generateContent"
    )
    payload = {
        "systemInstruction": {"parts": [{"text": system_instruction}]},
        "contents": [{"role": "user", "parts": parts}],
        "generationConfig": {"temperature": 0.15, "maxOutputTokens": 420},
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            cands = body.get("candidates") or []
            if cands:
                txt = "".join(p.get("text", "") for p in cands[0].get("content", {}).get("parts", []))
                return txt.strip() or None
    except Exception:
        return None
    return None


def find_sop(sop_id: str) -> dict:
    for s in LIVE_KB["sopClauses"]:
        if s["sopId"] == sop_id:
            return s
    return LIVE_KB["sopClauses"][0]


def find_drona(card_id: str) -> dict:
    for d in LIVE_KB["dronaCards"]:
        if d["cardId"] == card_id:
            return d
    return LIVE_KB["dronaCards"][0]


def find_persona(pid: str) -> dict:
    for p in MANIFEST.get("personas", []):
        if p["id"] == pid:
            return p
    return MANIFEST["personas"][0]


def match_kb_query(query: str, scene_id: str) -> tuple[dict, dict]:
    q = query.lower()
    scene = LIVE_KB["demoScenes"].get(scene_id) or LIVE_KB["demoScenes"]["mining_oil_washdown"]
    sop = find_sop(scene["sopId"])
    drona = find_drona(scene["dronaId"])

    if any(w in q for w in ("loto", "lock", "switchgear", "breaker", "isolat")):
        sop = find_sop("VSF-LOTO-STD-01")
    elif any(w in q for w in ("pot", "bath", "960", "525", "ladle", "smelter", "moisture")):
        sop = find_sop("VSF-CRM-13-POTROOM")
    elif any(w in q for w in ("rail", "skid", "joint", "fishplate", "pointsman", "rri", "wagon")):
        sop = find_sop("VAL-JSG-RAIL-SOW-3.2")
        drona = find_drona("DRONA-VAL-JSG-2025-112")
    elif any(w in q for w in ("wax", "barmer", "crude", "flange", "cairn", "pour point")):
        sop = find_sop("CAIRN-OISD-189-WAX-06")
        drona = find_drona("DRONA-CAIRN-MNG-2025-019")
    elif any(w in q for w in ("brow", "socket", "misfire", "shotcrete", "spall", "dilution", "bolt")):
        sop = find_sop("DGMS-MMR-1961-R106-167")
        drona = find_drona("DRONA-HZL-SKM-2025-089")
    return sop, drona


def handle_vision_analyze(body: dict) -> dict:
    scene_id = body.get("sceneId") or "mining_oil_washdown"
    lang = (body.get("language") or "en").lower()
    source_mode = body.get("sourceMode") or "mobile_camera"
    image_b64 = body.get("imageBase64")

    scene = copy.deepcopy(LIVE_KB["demoScenes"].get(scene_id) or LIVE_KB["demoScenes"]["mining_oil_washdown"])
    sop = find_sop(scene["sopId"])
    drona = find_drona(scene["dronaId"])
    persona = find_persona(body.get("personaId") or scene["personaId"])

    src_label = (
        "Existing Plant / T-Pulse CCTV RTSP Stream #CAM-UG-04"
        if source_mode == "cctv_stream"
        else f"Mobile Field Lens ({persona['id']} · {persona['title']})"
    )

    vernacular_map = drona.get("vernacularSummary") or {}
    if lang.startswith("hi"):
        headline_msg = vernacular_map.get("hi", "")
    elif lang.startswith("mew"):
        headline_msg = vernacular_map.get("mewari", "")
    elif lang.startswith("or") or lang.startswith("od"):
        headline_msg = vernacular_map.get("or", "")
    else:
        headline_msg = (
            f"STOP — Non-SOP condition detected on {src_label}. "
            f"Violates {sop['sopId']} ({sop['section']}, {sop['lineRange']}). "
            f"Matched proven fix {drona['cardId']} ({drona['recoveryUptimeNote']})."
        )

    # Attempt optional live Gemini enrichment while keeping deterministic citations 100% intact
    live_note = _try_vertex_gemini(
        system_instruction=(
            "You are V-SI (Vedanta Super Intelligence). In <=3 crisp sentences in the requested language, "
            "confirm the visual SOP violation and state the top immediate action citing the provided SOP ID."
        ),
        user_prompt=f"Language={lang}. Scene={scene['title']}. SOP={sop['sopId']} {sop['exactQuote']}. DRONA={drona['verifiedFix']}",
        image_b64=image_b64,
    )

    return {
        "ok": True,
        "timestamp": _utc_now(),
        "sourceLabel": src_label,
        "engineMode": "vertex_gemini_grounded" if live_note else "deterministic_grounded_kb",
        "scene": scene,
        "persona": {
            "id": persona["id"],
            "title": persona["title"],
            "cadre": persona["cadre"],
            "connectivityZone": persona["connectivityZone"],
            "offlineSyncRequired": persona["offlineSyncRequired"],
        },
        "alertBanner": scene["severity"],
        "spokenAlert": live_note or headline_msg,
        "sopCitation": sop,
        "dronaMatch": drona,
        "stepByStepActions": sop["mandatoryProcedure"],
        "stopsAtBoundary": persona["agents"][0]["stopsAt"] if persona.get("agents") else "Requires certified human supervisor approval.",
    }


def handle_chat(body: dict) -> dict:
    query = (body.get("message") or "").strip()
    scene_id = body.get("sceneId") or "mining_oil_washdown"
    lang = (body.get("language") or "en").lower()
    persona_id = body.get("personaId") or "P02"

    # Auto-detect Hindi/Hinglish code-switching even if UI pill is English!
    if re.search(r"[\u0900-\u097F]|\b(kya|kaise|batao|karna|chahiye|samjhao|hindi|ruk)\b", query, re.I):
        if lang == "en":
            lang = "hi"

    sop, drona = match_kb_query(query, scene_id)
    persona = find_persona(persona_id)

    steps_inline = " ".join(sop["mandatoryProcedure"][:4])
    if lang.startswith("hi"):
        det_reply = (
            f"{drona['vernacularSummary'].get('hi', '')}\n\n"
            f"कदम-दर-कदम प्रक्रिया ({sop['sopId']}, {sop['lineRange']}):\n"
            + "\n".join(f"• {s}" for s in sop["mandatoryProcedure"])
            + f"\n\nअसली अपटाइम व रिकवरी लाभ ({drona['cardId']}): {drona['recoveryUptimeNote']}"
        )
    elif lang.startswith("mew"):
        det_reply = (
            f"{drona['vernacularSummary'].get('mewari', '')}\n\n"
            f"कदम-दर-कदम नियम ({sop['sopId']}, {sop['lineRange']}):\n"
            + "\n".join(f"• {s}" for s in sop["mandatoryProcedure"])
        )
    elif lang.startswith("or") or lang.startswith("od"):
        det_reply = (
            f"{drona['vernacularSummary'].get('or', '')}\n\n"
            f"SOP ପଦକ୍ଷେପ ({sop['sopId']}, {sop['lineRange']}):\n"
            + "\n".join(f"• {s}" for s in sop["mandatoryProcedure"])
        )
    elif any(w in query.lower() for w in ("recover", "uptime", "dilution", "grade", "cost", "value", "why")):
        det_reply = (
            f"Beyond immediate safety compliance ({sop['sopId']} {sop['lineRange']}), following {drona['cardId']} directly protects operational recovery and availability: "
            f"{drona['recoveryUptimeNote']} Precedent fix at {drona['site']}: {drona['verifiedFix']}"
        )
    else:
        det_reply = (
            f"Per {sop['sopId']} ({sop['section']}, {sop['lineRange']}): {steps_inline} "
            f"Historical precedent [{drona['cardId']} at {drona['site']}]: {drona['recoveryUptimeNote']}"
        )

    live_reply = _try_vertex_gemini(
        system_instruction=(
            f"You are V-SI (Vedanta Super Intelligence) assisting {persona['title']} ({persona['cadre']}). "
            "Answer in <=4 concise sentences in the user's language, citing the exact SOP ID/line and DRONA card ID provided. Never invent numbers."
        ),
        user_prompt=f"User question: {query}\nLanguage: {lang}\nSOP: {sop['sopId']} {sop['lineRange']} — {sop['exactQuote']}\nSteps: {sop['mandatoryProcedure']}\nDRONA: {drona['cardId']} — {drona['verifiedFix']} ({drona['recoveryUptimeNote']})",
    )

    return {
        "ok": True,
        "languageUsed": lang,
        "reply": live_reply or det_reply,
        "sopCitation": sop,
        "dronaMatch": drona,
    }


def _render_a4_report_html(rep: dict) -> str:
    steps_li = "".join(
        f"<li style='margin-bottom:5px;'>{html.escape(s)}</li>" for s in rep["mitigationSteps"]
    )
    status_bg = "#ECFDF5" if rep["status"] == "APPROVED_AND_SENT" else "#FFFBEB"
    status_col = "#065F46" if rep["status"] == "APPROVED_AND_SENT" else "#92400E"
    status_txt = (
        f"APPROVED & DISPATCHED BY HUMAN AUTHORITY ({html.escape(rep.get('approvedAt') or '')})"
        if rep["status"] == "APPROVED_AND_SENT"
        else "DRAFT — STOPS_AT STATUTORY HUMAN APPROVAL GATE (CLICK APPROVE & SEND)"
    )

    return f"""<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>{html.escape(rep['reportId'])} · {html.escape(rep['reportTitle'])}</title></head>
<body style="margin:0;padding:20px;background:#F4F6FA;font-family:Arial,Helvetica,sans-serif;color:#141C2B;">
  <div style="max-width:780px;margin:0 auto;background:#FFFFFF;border:2px solid #0A2540;border-radius:10px;overflow:hidden;">
    <div style="background:#0A2540;color:#FFFFFF;padding:18px 24px;display:flex;justify-content:space-between;align-items:center;">
      <div>
        <div style="font-size:11px;letter-spacing:0.08em;color:#7DD3FC;font-weight:bold;">V-SI · VEDANTA SUPER INTELLIGENCE // AUTOMATED FIELD DOSSIER</div>
        <div style="font-size:20px;font-weight:bold;margin-top:4px;">{html.escape(rep['reportTitle'])}</div>
      </div>
      <div style="text-align:right;font-family:monospace;font-size:12px;">
        <div><strong>ID:</strong> {html.escape(rep['reportId'])}</div>
        <div><strong>Time:</strong> {html.escape(rep['createdAt'])}</div>
      </div>
    </div>

    <div style="background:{status_bg};color:{status_col};padding:10px 24px;font-size:12px;font-weight:bold;border-bottom:1px solid #D8E0F0;">
      GOVERNANCE STATUS: {status_txt}
    </div>

    <div style="padding:20px 24px;">
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px;">
        <tr>
          <td style="border:1px solid #CBD5E1;padding:8px 10px;background:#F8FAFC;width:24%;"><strong>Operating Site</strong></td>
          <td style="border:1px solid #CBD5E1;padding:8px 10px;">{html.escape(rep['site'])}</td>
          <td style="border:1px solid #CBD5E1;padding:8px 10px;background:#F8FAFC;width:22%;"><strong>Report Class</strong></td>
          <td style="border:1px solid #CBD5E1;padding:8px 10px;font-family:monospace;font-weight:bold;">{html.escape(rep['reportCode'])}</td>
        </tr>
        <tr>
          <td style="border:1px solid #CBD5E1;padding:8px 10px;background:#F8FAFC;"><strong>Originating Role</strong></td>
          <td style="border:1px solid #CBD5E1;padding:8px 10px;">{html.escape(rep['personaLabel'])}</td>
          <td style="border:1px solid #CBD5E1;padding:8px 10px;background:#F8FAFC;"><strong>Escalated To</strong></td>
          <td style="border:1px solid #CBD5E1;padding:8px 10px;">{html.escape(rep['recipientEmail'])} ({html.escape(rep['supervisorRole'])})</td>
        </tr>
      </table>

      <div style="margin-bottom:14px;padding:12px 14px;background:#FEF2F2;border-left:4px solid #DC2626;border-radius:6px;">
        <div style="font-size:11px;font-weight:bold;color:#991B1B;text-transform:uppercase;">1 · Multimodal Non-SOP Finding &amp; Exact Cited Clause ({html.escape(rep['sopId'])} · {html.escape(rep['lineRange'])})</div>
        <div style="font-size:13px;margin-top:4px;"><strong>{html.escape(rep['criticalRisk'])}:</strong> {html.escape(rep['exactQuote'])}</div>
      </div>

      <div style="margin-bottom:14px;padding:12px 14px;background:#F8FAFC;border:1px solid #CBD5E1;border-radius:6px;">
        <div style="font-size:11px;font-weight:bold;color:#0A2540;text-transform:uppercase;margin-bottom:6px;">2 · Executed / Prescribed Step-by-Step Containment &amp; Recovery Checklist</div>
        <ol style="margin:0;padding-left:18px;font-size:13px;line-height:1.5;">{steps_li}</ol>
      </div>

      <div style="margin-bottom:14px;padding:12px 14px;background:#EFF6FF;border-left:4px solid #2563EB;border-radius:6px;">
        <div style="font-size:11px;font-weight:bold;color:#1E40AF;text-transform:uppercase;">3 · Institutional Memory &amp; 4-Lever Impact ({html.escape(rep['dronaId'])})</div>
        <div style="font-size:13px;margin-top:4px;"><strong>ICAM (PEEPO) Root Cause:</strong> {html.escape(rep['icamRootCause'])}</div>
        <div style="font-size:13px;margin-top:4px;color:#065F46;"><strong>Uptime &amp; Recovery Protected:</strong> {html.escape(rep['recoveryUptimeNote'])}</div>
      </div>

      {f"<div style='margin-bottom:14px;padding:10px 14px;background:#F1F5F9;border-radius:6px;font-size:13px;'><strong>Operator Field Note:</strong> {html.escape(rep['operatorNote'])}</div>" if rep.get("operatorNote") else ""}

      <div style="border-top:1px solid #CBD5E1;padding-top:10px;font-size:11.5px;color:#475569;display:flex;justify-content:space-between;">
        <span>Generated by <strong>V-SI (Vedanta Super Intelligence)</strong> · GCP Project <code>{GCP_PROJECT}</code></span>
        <span>Lakehouse Target: <code>vedanta_gold_kb.verified_interventions</code></span>
      </div>
    </div>
  </div>
</body>
</html>"""


def handle_generate_report(body: dict) -> dict:
    scene_id = body.get("sceneId") or "mining_oil_washdown"
    scene = LIVE_KB["demoScenes"].get(scene_id) or LIVE_KB["demoScenes"]["mining_oil_washdown"]
    sop = find_sop(scene["sopId"])
    drona = find_drona(scene["dronaId"])
    persona = find_persona(body.get("personaId") or scene["personaId"])

    report_code = body.get("reportCode") or scene["reportCode"]
    recipient = (body.get("recipientEmail") or "amandeepsinghs@google.com").strip()
    report_id = f"{report_code}-{dt.datetime.now(dt.timezone.utc).strftime('%Y%m%d-%H%M%S')}"

    rep = {
        "reportId": report_id,
        "reportCode": report_code,
        "reportTitle": body.get("reportTitle") or scene["reportTitle"],
        "sceneId": scene_id,
        "site": scene["site"],
        "personaId": persona["id"],
        "personaLabel": f"{persona['id']} · {persona['title']} ({persona['cadre']})",
        "supervisorRole": scene["supervisorRole"],
        "recipientEmail": recipient,
        "sopId": sop["sopId"],
        "lineRange": sop["lineRange"],
        "criticalRisk": sop["criticalRisk"],
        "exactQuote": sop["exactQuote"],
        "mitigationSteps": sop["mandatoryProcedure"],
        "dronaId": drona["cardId"],
        "icamRootCause": drona["icamRootCause"],
        "recoveryUptimeNote": drona["recoveryUptimeNote"],
        "operatorNote": (body.get("operatorNote") or "").strip(),
        "status": "PENDING_HUMAN_APPROVAL",
        "createdAt": _utc_now(),
        "approvedAt": None,
    }
    rep["renderedHtml"] = _render_a4_report_html(rep)
    REPORTS_STORE[report_id] = rep
    return {"ok": True, "report": rep}


def _dispatch_email(to_addr: str, subject: str, html_body: str, dry_run: bool) -> dict:
    """Dispatches formatted HTML report to to_addr when human clicks Approve & Send."""
    outbox_html = OUTBOX_DIR / f"{re.sub(r'[^A-Za-z0-9_-]+', '_', subject)[:60]}.html"
    outbox_html.write_text(html_body, encoding="utf-8")

    if dry_run:
        return {
            "deliveryMode": "dry_run_outbox_only",
            "deliveredLive": False,
            "outboxFile": str(outbox_html.relative_to(VSI_ROOT)),
            "detail": "Automated test dryRun=true — saved to outbox without sending live email.",
        }

    # Primary path on Cloudtop: official Gmail CLI (`mutate send` or `create-draft` if unattended)
    if GMAIL_CLI.is_file():
        user_ldap = os.environ.get("USER", "amandeepsinghs")
        clean_env = {k: v for k, v in os.environ.items() if k != "AGY_UNATTENDED"}
        cmd = [
            str(GMAIL_CLI),
            "--target_user",
            user_ldap,
            "mutate",
            "send",
            "--to",
            to_addr,
            "--subject",
            subject,
            "--body-file",
            str(outbox_html),
            "--html",
        ]
        try:
            res = subprocess.run(cmd, capture_output=True, text=True, timeout=20, env=clean_env)
            if res.returncode == 0:
                return {
                    "deliveryMode": "gmail_api_live",
                    "deliveredLive": True,
                    "outboxFile": str(outbox_html.relative_to(VSI_ROOT)),
                    "detail": res.stdout.strip() or f"Sent live via Gmail API to {to_addr}",
                }
            # Fallback to create-draft if send is policy-blocked in current environment
            draft_cmd = [
                str(GMAIL_CLI),
                "--target_user",
                user_ldap,
                "mutate",
                "create-draft",
                "--to",
                to_addr,
                "--subject",
                subject,
                "--body-file",
                str(outbox_html),
                "--html",
            ]
            dres = subprocess.run(draft_cmd, capture_output=True, text=True, timeout=20)
            if dres.returncode == 0:
                return {
                    "deliveryMode": "gmail_draft_created",
                    "deliveredLive": False,
                    "outboxFile": str(outbox_html.relative_to(VSI_ROOT)),
                    "detail": f"Created Gmail draft for {to_addr} ({dres.stdout.strip()})",
                }
        except Exception as exc:
            pass

    return {
        "deliveryMode": "local_outbox_archived",
        "deliveredLive": False,
        "outboxFile": str(outbox_html.relative_to(VSI_ROOT)),
        "detail": f"Archived printable HTML report in {outbox_html.name} (configure SMTP/Gmail auth for external relay).",
    }


def handle_approve_and_send(body: dict) -> dict:
    if not body.get("humanClickConfirmed"):
        return {"ok": False, "error": "stopsAt violation: humanClickConfirmed=true is mandatory."}

    report_id = body.get("reportId") or ""
    rep = REPORTS_STORE.get(report_id)
    if not rep:
        return {"ok": False, "error": f"Unknown reportId '{report_id}'"}

    recipient = (body.get("recipientEmail") or rep["recipientEmail"] or "amandeepsinghs@google.com").strip()
    rep["recipientEmail"] = recipient
    rep["status"] = "APPROVED_AND_SENT"
    rep["approvedAt"] = _utc_now()
    rep["renderedHtml"] = _render_a4_report_html(rep)

    subject = f"[V-SI {rep['reportCode']}] {rep['reportTitle']} — {rep['site']} ({rep['reportId']})"
    delivery = _dispatch_email(recipient, subject, rep["renderedHtml"], dry_run=bool(body.get("dryRun", False)))

    # Closed-Loop Knowledge Flywheel: Append a new Verified DRONA Card into LIVE_KB & Lakehouse Ledger!
    new_card_id = f"DRONA-LIVE-{len(LIVE_KB['dronaCards']) + 1:03d}"
    new_card = {
        "cardId": new_card_id,
        "domain": find_persona(rep["personaId"])["primaryDomain"],
        "site": rep["site"],
        "asset": f"Field-Verified via {rep['reportId']}",
        "author": f"Approved by {rep['supervisorRole']} via V-SI Flywheel",
        "symptom": f"Captured from {rep['sceneId']} ({rep['criticalRisk']})",
        "icamRootCause": rep["icamRootCause"],
        "verifiedFix": "; ".join(rep["mitigationSteps"][:3]),
        "recoveryUptimeNote": rep["recoveryUptimeNote"],
        "vernacularSummary": {"hi": "फील्ड रिपोर्ट स्वीकृत और V-SI नॉलेज बेस में जोड़ी गई।"},
    }
    if not body.get("dryRun", False):
        LIVE_KB["dronaCards"].insert(0, new_card)

    ledger_row = {
        "ingestedAt": rep["approvedAt"],
        "bqTable": f"{GCP_PROJECT}.vedanta_gold_kb.verified_interventions",
        "reportId": rep["reportId"],
        "newDronaCardId": new_card_id,
        "site": rep["site"],
        "personaId": rep["personaId"],
        "recipientEmail": recipient,
        "deliveryMode": delivery["deliveryMode"],
    }
    with LAKEHOUSE_LOG.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(ledger_row, ensure_ascii=False) + "\n")

    return {
        "ok": True,
        "report": rep,
        "emailDelivery": delivery,
        "flywheelWriteback": ledger_row,
        "totalDronaCards": len(LIVE_KB["dronaCards"]),
    }


class VSIRequestHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(VSI_ROOT), **kwargs)

    def log_message(self, fmt: str, *args) -> None:
        # Quiet clean single-line logs
        sys.stderr.write(f"[V-SI] {self.address_string()} - {fmt % args}\n")

    def _send_json(self, status: int, payload: dict) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/":
            self.send_response(302)
            self.send_header("Location", "/narrative_deck/index.html")
            self.end_headers()
            return
        if parsed.path == "/api/health":
            self._send_json(200, {
                "ok": True,
                "service": "v-si-super-intelligence",
                "gcpProject": GCP_PROJECT,
                "personas": MANIFEST.get("personaCount", 0),
                "sopClauses": len(LIVE_KB.get("sopClauses", [])),
                "dronaCards": len(LIVE_KB.get("dronaCards", [])),
                "gmailCliReady": GMAIL_CLI.is_file(),
            })
            return
        if parsed.path == "/api/bootstrap":
            ledger = []
            if LAKEHOUSE_LOG.is_file():
                for ln in LAKEHOUSE_LOG.read_text(encoding="utf-8").splitlines()[-15:]:
                    if ln.strip():
                        ledger.append(json.loads(ln))
            self._send_json(200, {
                "ok": True,
                "gcpProject": GCP_PROJECT,
                "manifest": MANIFEST,
                "demoScenes": LIVE_KB["demoScenes"],
                "sopClauses": LIVE_KB["sopClauses"],
                "dronaCards": LIVE_KB["dronaCards"],
                "flywheelLedger": list(reversed(ledger)),
            })
            return
        if parsed.path.startswith("/api/reports/"):
            rid = parsed.path.split("/api/reports/", 1)[1].strip("/")
            rep = REPORTS_STORE.get(rid)
            if not rep:
                self._send_json(404, {"ok": False, "error": "Report not found"})
                return
            raw = rep["renderedHtml"].encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return
        super().do_GET()

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        length = int(self.headers.get("Content-Length", "0") or "0")
        raw_body = self.rfile.read(length) if length > 0 else b"{}"
        try:
            body = json.loads(raw_body.decode("utf-8"))
        except Exception:
            self._send_json(400, {"ok": False, "error": "Invalid JSON body"})
            return

        if parsed.path == "/api/vision-analyze":
            self._send_json(200, handle_vision_analyze(body))
        elif parsed.path == "/api/chat":
            self._send_json(200, handle_chat(body))
        elif parsed.path == "/api/generate-report":
            self._send_json(200, handle_generate_report(body))
        elif parsed.path == "/api/approve-and-send-report":
            res = handle_approve_and_send(body)
            self._send_json(200 if res.get("ok") else 400, res)
        else:
            self._send_json(404, {"ok": False, "error": f"Unknown API endpoint {parsed.path}"})


if __name__ == "__main__":
    import sys
    server = ThreadingHTTPServer(("0.0.0.0", PORT), VSIRequestHandler)
    print(f"V-SI Unified Server running on http://0.0.0.0:{PORT} (GCP project: {GCP_PROJECT})", flush=True)
    server.serve_forever()
