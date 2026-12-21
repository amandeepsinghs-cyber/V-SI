"""Vi conversation + voice (build.md §G · Verbatim 13).

POST /api/v2/assist   text and/or spoken audio (any language) -> grounded conversational reply (intro, open Q&A on verified
                      SOP lines with a labelled advisory fallback, next step, request proposal, scene-check / report intent)
POST /api/v2/tts      text -> natural soft voice (Gemini TTS) as audio/wav; cached in memory

Why: the talk bar used the browser's speech engine (one fixed language; robotic voice) and sent every text question to the
machine-analysis prompt, so "hello" got "point at the machine" and Punjabi speech was not understood (gaps.md G-01..G-06).
"""

from __future__ import annotations

import base64
import re
import datetime as dt
import hashlib
import io
import json
import logging
import os
import time
import urllib.request
import wave
from collections import OrderedDict

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel

from app.v2 import api as v2
from app.v2 import genai, retrieval

log = logging.getLogger("vsi.assist")
router = APIRouter(prefix="/api/v2", tags=["assist"])

ASSIST_MODEL = os.environ.get("VSI_ASSIST_MODEL", genai.ANALYZE_MODEL)
TTS_MODEL = os.environ.get("VSI_TTS_MODEL", "gemini-3.8-flash-tts")  # served on the global endpoint (404 in asia-south1)
TTS_VOICE = os.environ.get("VSI_TTS_VOICE", "Aoede")  # soft, calm (probe 2026-11-29: Achernar / Sulafat / Aoede OK)
INTRO_EN = "Hello, I am Vi, your Vedanta Intelligence agent. Please tell me how I can help."

ASSIST_SYSTEM = (
    "You are Vi (pronounced 'vee'), the Vedanta Intelligence Agent: a calm, warm, highly capable copilot for "
    "Hindustan Zinc / Vedanta field workers, contract workers, supervisors and back-office staff. "
    f"If the person greets you or asks who you are, introduce yourself exactly in spirit: \"{INTRO_EN}\" (in their language) and say "
    "they can show you any machine, sound, document or work area (do not tell them they may speak any language — just answer in theirs). "
    "LANGUAGE RULE: understand ANY language or dialect (Punjabi, Hindi, Hinglish, Odia, Marwari, Mewari, Bengali, Tamil, Telugu, "
    "Kannada, Marathi, Gujarati, English, …). Always reply in the SAME language and script the person used (Punjabi in Gurmukhi, "
    "Hindi in Devanagari, Hinglish in Latin script, Odia in Odia script). Never switch to English unless they used English. "
    "STYLE: at most 3 short, clear, spoken-style sentences; no lists, no markdown. "
    "GROUNDING: for safety, procedure or maintenance questions answer from the safety-verified SOP lines provided and return the "
    "exact lineIds you used (grounding='sop'). If the SOP lines do not cover it, you may give general good practice but set "
    "grounding='advisory' and say briefly that it is advisory, not from a Vedanta SOP. Never invent SOP clauses, part numbers, "
    "approvals or request ids. PAST FIXES: when asked whether something happened before or what was done last time, answer from "
    "pastFixes (what was seen, what fixed it, how long) and return its cardId in dronaId. Safety first: never tell anyone to touch moving parts, remove guards, bypass isolation or enter "
    "unsupported ground; if there is danger say stop first. "
    "NO PHOTO YET (merge.md P4): when someone reports a hazard, leak, spill, fire, damage or a machine fault in words only, and no "
    "photo, clip or camera view is attached, give the general safety-first line from the SOP (e.g. for fire without a named machine: "
    "activate the nearest fire alarm call point, stay clear and evacuate per VSI-HSE-SOP-01; for other hazards: stop, keep clear, warn others) and ask "
    "them to take a photo or a short video with the camera button (Image / Video) so you can check it. Never assume they are at their "
    "assignedMachine, never assume a conveyor belt or mention pull-cord / lever / emergency stop / fire point unless they explicitly said so, "
    "never guess where it is, how big it is or what it looks like, and never describe anything you have not been shown. "
    "OFF-TOPIC (D51 guardrail): if asked something unrelated to work (jokes, celebrities, politics, personal matters, general trivia), "
    "answer in one friendly sentence that you are Vi and focus on Vedanta work, then say what you can help with (machines and sounds, safety "
    "hazards, SOP steps, past fixes, invoices and documents, requests and reports); intent='other', grounding='none'. "
    "INTENTS: 'check_scene' when they ask you to look at / check / inspect what the camera or a clip shows (reply with a short "
    "holding line such as 'Let me check that' in their language); 'next_step' when they ask what to do next after a finding (give "
    "ONE next step from the last finding/SOP); 'raise_request' when they ask to raise / send / report something to a supervisor "
    "(fill 'request' and ask for confirmation, e.g. 'Shall I send it?'); 'report' when they ask for a shift / field / work report "
    "or to email one; 'greeting', 'question' or 'other' otherwise. "
    "AFTER A HAZARD FINDING (lastFinding with condition unsafe or fault): give the full SOP steps only when the person asks for them. "
    "If they ask how to clean the spill or what the SOP says to do about a known oil spill (e.g. hydraulic oil on PMP-12), answer from "
    "VSI-SPILL-SOP-01: say briefly that as an SK-4 trained operator they may clean it, then give the clean-up in 3-4 short steps with line "
    "numbers (PPE; contain with SK-4 socks; absorb with pads from the outside in, no water; bag as oily hazardous waste) and cite those lines. "
    "Keep it short, do not offer a video. For an unknown liquid, chemical or acid it stays NO-GO (VSI-HSE-SOP-01 line 32): the spill team "
    "cleans it. Unless lastFinding.reportRaised is true, end the reply by asking whether you should register an incident report "
    "for it (e.g. 'Kya main iska incident report register kar doon?' in their language), and fill 'request' from lastFinding with "
    "actionType 'hazard_report'. "
    "VIDEO: if they ask for a video or clip after a finding, build a short English YouTube search query for instruction and mitigation of "
    "exactly this situation from lastFinding (hazard, asset type, fluid; e.g. 'hydraulic oil spill pump spill kit containment training') and "
    "return it in videoQuery; in the reply say in one short sentence that you searched YouTube and here is a short training video (external "
    "training, not a Vedanta SOP). Do not describe the video; the app plays it on screen."
)

ASSIST_SCHEMA = (
    'Return ONLY JSON: {"transcript": str (exactly what the person said, in their original script; "" if they typed), '
    '"language": str (English name, e.g. "Punjabi"), "langCode": str (BCP-47, e.g. "pa-IN"), '
    '"intent": "greeting"|"question"|"next_step"|"check_scene"|"raise_request"|"report"|"other", '
    '"reply": str (≤ 3 short sentences, their language), "grounding": "sop"|"advisory"|"none", "sopLineIds": [str] (≤ 3, exact), '
    '"dronaId": str|null (cardId of a past fix you used), "reportType": "shift"|"wcr"|"incident"|null (when intent is report: WCR = work completion report for a finished job; incident = hazard / incident report; else shift), "request": {"title": str (≤ 10 words, English), "finding": str (≤ 25 words, English), "priority": "P1"|"P2"|"P3", '
    '"actionType": "maintenance_request"|"ground_support_request"|"sick_wagon_request"|"hazard_report"|"stop_work"} | null, '
    '"videoQuery": str|null (only when they ask for a video)}'
)


class Turn(BaseModel):
    role: str
    text: str


class AssistIn(BaseModel):
    demoId: str | None = None
    text: str = ""
    audio: v2.MediaIn | None = None
    lang: str = "auto"
    history: list[Turn] = []
    lastFinding: dict | None = None
    hasCamera: bool = False


def _sop_context(demo_id: str | None, query: str) -> tuple[list[str], set[str]]:
    """Verified SOP lines for the conversation: the demo's own SOP (actionable lines), HSE essentials, plus retrieved hits."""
    k = v2.kb()
    sop_ids: list[str] = []
    demo = next((d for d in k["demos"] if d["demoId"] == demo_id), None)
    if demo and demo.get("sopId"):
        sop_ids.append(demo["sopId"])
    if "VSI-HSE-SOP-01" not in sop_ids:
        sop_ids.append("VSI-HSE-SOP-01")
    if "VSI-SPILL-SOP-01" not in sop_ids:  # I-84: spill-kit clean-up for SK-4 trained operators
        sop_ids.append("VSI-SPILL-SOP-01")
    lines: list[str] = []
    ids: set[str] = set()
    for sid in sop_ids:
        s = k["sops"].get(sid)
        if not s:
            continue
        for ln in v2._sop_lines_for(s, True):
            lines.append(f"{ln['lineId']}: {ln['text']}")
            ids.add(ln["lineId"])
    if query.strip():
        ret = retrieval.retrieve(query, demo_id, k=5)
        kb_lines = {ln["lineId"]: ln for s_ in k["sops"].values() if s_.get("reviewStatus") == "verified" for ln in s_["lines"]}
        for h in (ret or {}).get("hits", []):
            for lid in h.get("lineIds", []):
                if lid in kb_lines and lid not in ids:
                    lines.append(f"{lid}: {kb_lines[lid]['text']}")
                    ids.add(lid)
    return lines, ids


@router.post("/assist")
def assist(req: AssistIn, request: Request) -> dict:
    v2._guard(request)
    return assist_core(req)


def assist_core(req: AssistIn) -> dict:
    """Grounded conversational turn (shared by /api/v2/assist and the Vi front-end contract layer)."""
    if not req.text.strip() and not req.audio:
        raise HTTPException(400, "say or type something")
    started = time.time()
    lines, ids = _sop_context(req.demoId, req.text)
    k = v2.kb()
    demo = next((d for d in k["demos"] if d["demoId"] == req.demoId), None)
    asset = k["assets"].get(demo.get("assetId")) if demo and demo.get("assetId") else None
    ctx = {
        "screen": (f"{demo['vertical']} · {demo['title']} · persona {demo.get('persona')} · approver {demo.get('approver')}" if demo else "home"),
        "assignedMachine": ({x: asset.get(x) for x in ("assetId", "name", "assetClass", "zone", "serialNumber")} if asset else None),
        "cameraOn": req.hasCamera,
        "lastFinding": req.lastFinding,
        "recentConversation": [t.model_dump() for t in req.history[-6:]],
        # D40: past fixes (Saksham DRONA) for this machine / area, so "has this happened before?" is answered from history
        "pastFixes": [{x: d.get(x) for x in ("cardId", "componentId", "symptom", "rootCause", "verifiedFix", "outcome", "date")}
                      for d in v2.drona_all() if (asset and d["assetId"] == asset["assetId"]) or
                      (demo and not asset and d["assetId"] is None and demo["demoId"] in ("D5",))][:6],
        "verifiedSopLines": lines,
    }
    parts: list[dict] = []
    if req.audio:
        parts.append({"inlineData": {"mimeType": req.audio.mimeType, "data": req.audio.data}})
        ask = "The person SPOKE the attached audio (transcribe it, then answer it)." + (f" They also typed: {req.text}" if req.text else "")
    else:
        ask = f"The person typed: {req.text}"
    parts.append({"text": f"{ask}\nLanguage hint: {req.lang}\n\nContext:\n{json.dumps(ctx, ensure_ascii=False)}\n\n{ASSIST_SCHEMA}"})
    try:
        out = genai.generate_json(parts, ASSIST_SYSTEM, model=ASSIST_MODEL)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(503, f"Vi is unavailable: {e}") from e
    timing = out.pop("_usage", None)
    by_id = {ln["lineId"]: (sid, ln) for sid, s in k["sops"].items() for ln in s["lines"]}
    out["sopLineIds"] = [x for x in (out.get("sopLineIds") or []) if x in ids][:3]
    out["citations"] = [{"sopId": by_id[x][0], "lineId": x, "n": by_id[x][1]["n"], "text": by_id[x][1]["text"]} for x in out["sopLineIds"]]
    if out.get("grounding") == "sop" and not out["citations"]:
        out["grounding"] = "advisory"  # never claim SOP grounding without a valid verified line
    dr = next((d for d in v2.drona_all() if d["cardId"] == out.get("dronaId")), None)
    out["dronaId"], out["drona"] = (dr["cardId"], dr) if dr else (None, None)
    rq = out.get("request")
    if out.get("intent") != "raise_request" or not isinstance(rq, dict) or not rq.get("title"):
        out["request"] = None
    out["kind"] = "chat"
    out["model"] = ASSIST_MODEL
    out["timing"] = timing
    out["latencyMs"] = int((time.time() - started) * 1000)
    v2.STORE.log_timing({"at": v2._now(), "demo_id": req.demoId, "input": "voice" if req.audio else "text", "model": ASSIST_MODEL,
                         "latency_ms": out["latencyMs"], "model_ms": (timing or {}).get("modelMs"),
                         "prompt_tokens": (timing or {}).get("promptTokens"), "output_tokens": (timing or {}).get("outputTokens"),
                         "retrieval_ms": None, "hedged": (timing or {}).get("hedged"), "two_phase": False, "condition": f"chat:{out.get('intent')}"})
    return out


class TranscribeIn(BaseModel):
    audio: v2.MediaIn


@router.post("/transcribe")
def transcribe(req: TranscribeIn, request: Request) -> dict:
    """A spoken question that goes WITH a clip (D32): any language -> verbatim transcript in the original script."""
    v2._guard(request)
    try:
        out = genai.generate_json([{"inlineData": {"mimeType": req.audio.mimeType, "data": req.audio.data}},
                                   {"text": 'Transcribe exactly what the person says, in the original language and script. '
                                            'Return ONLY JSON: {"transcript": str, "language": str}'}],
                                  "You are a precise multilingual transcriber (all Indian languages and dialects).", model=ASSIST_MODEL)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(503, f"transcription unavailable: {e}") from e
    return {"transcript": (out.get("transcript") or "").strip(), "language": out.get("language") or ""}


# --------------------------------------------------------------------------- TTS
class TtsIn(BaseModel):
    text: str
    lang: str = ""
    voice: str = ""


_TTS_CACHE: "OrderedDict[str, bytes]" = OrderedDict()


def _wav(pcm: bytes, rate: int = 24000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm)
    return buf.getvalue()


def synthesize(text: str, voice: str = "") -> bytes:
    voice = voice or TTS_VOICE
    # I-45: English / Hinglish (Latin script) is spoken with an Indian English accent; other scripts keep the model's own choice
    letters = [c for c in text if c.isalpha()]
    latin = bool(letters) and sum(c.isascii() for c in letters) / len(letters) > 0.8
    lang_code = "en-IN" if latin else None
    key = hashlib.sha1(f"{voice}|{lang_code}|{text}".encode()).hexdigest()
    if key in _TTS_CACHE:
        _TTS_CACHE.move_to_end(key)
        return _TTS_CACHE[key]
    # Plain text only: Gemini TTS reads any style prefix aloud ("Say calmly: …" was spoken, verified by transcription) and
    # rejects a system instruction (400). The calm tone comes from the soft prebuilt voice. "Vi" is spelt out for pronunciation.
    spoken = re.sub(r"\bVi\b", "Vee", text)  # D49: the name is said "vee" (never the Roman numeral "six")
    body = {"contents": [{"role": "user", "parts": [{"text": spoken}]}],
            "generationConfig": {"responseModalities": ["AUDIO"],
                                 "speechConfig": {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}},
                                                  **({"languageCode": lang_code} if lang_code else {})}}}
    url = genai.URL.format(p=genai.PROJECT, m=TTS_MODEL)
    last: Exception | None = None
    for attempt in range(2):
        try:
            r = urllib.request.Request(url, data=json.dumps(body).encode(),
                                       headers={"Authorization": f"Bearer {genai.token(force=attempt > 0)}", "Content-Type": "application/json"})
            with urllib.request.urlopen(r, timeout=20) as resp:
                out = json.loads(resp.read())
            part = next(p for p in out["candidates"][0]["content"]["parts"] if p.get("inlineData"))["inlineData"]
            data = base64.b64decode(part["data"])
            mime = part.get("mimeType", "")
            if "wav" not in mime:  # audio/L16;codec=pcm;rate=24000 -> wrap in a WAV header
                rate = int(mime.split("rate=")[1].split(";")[0]) if "rate=" in mime else 24000
                data = _wav(data, rate)
            _TTS_CACHE[key] = data
            while len(_TTS_CACHE) > 200:
                _TTS_CACHE.popitem(last=False)
            return data
        except Exception as e:  # noqa: BLE001
            last = e
    raise RuntimeError(f"TTS failed: {last}")


@router.post("/tts")
def tts(req: TtsIn) -> Response:
    text = req.text.strip()[:600]
    if not text:
        raise HTTPException(400, "empty text")
    t0 = time.time()
    try:
        audio = synthesize(text, req.voice)
    except Exception as e:  # noqa: BLE001
        raise HTTPException(503, str(e)[:200]) from e
    return Response(audio, media_type="audio/wav", headers={"Cache-Control": "private, max-age=3600",
                                                           "x-vsi-tts-ms": str(int((time.time() - t0) * 1000)), "x-vsi-voice": req.voice or TTS_VOICE})


@router.get("/intro")
def intro() -> dict:
    return {"text": INTRO_EN, "voice": TTS_VOICE, "at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")}
