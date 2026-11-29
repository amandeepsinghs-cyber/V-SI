"""Gemini 3.8 Live: continuous voice (and camera) conversation, bridged browser ⇄ Cloud Run ⇄ Vertex AI Live API.

WebSocket  /api/v2/live/ws?demoId=D1&code=<access code>
  browser → server   binary: PCM16 mono 16 kHz mic audio · text JSON: {"type":"frame","data":<base64 jpeg>} | {"type":"text","text":…}
  server → browser   binary: PCM16 mono 24 kHz model audio · text JSON: {"type":"ready"|"transcript"|"turn_complete"|"interrupted"|"error"|"closed"}

Grounding: the session's system instruction carries the demo's asset card and its safety-verified SOP lines (ids kept so
the model can cite "SOP line N"); same safety rules as the analysis path. Model region: asia-south1 (verified: connect
0.54 s, first audio 0.64 s). Sessions are capped (VSI_LIVE_MAX_S) and count against the same per-IP limit.
"""

from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import time

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.v2 import api as v2
from app.v2 import genai as g

log = logging.getLogger("vsi.live")
router = APIRouter(prefix="/api/v2/live", tags=["live"])
LIVE_MODEL = os.environ.get("VSI_LIVE_MODEL", "gemini-3.8-live")
LIVE_REGION = os.environ.get("VSI_LIVE_REGION", "asia-south1")
MAX_S = int(os.environ.get("VSI_LIVE_MAX_S", "300"))
VOICE = os.environ.get("VSI_LIVE_VOICE", "")


def _client():
    """ADC on Cloud Run (refresh is tested up front); locally falls back to the user's gcloud token."""
    from google import genai  # type: ignore

    from app.v2.store import _credentials

    return genai.Client(vertexai=True, project=g.PROJECT, location=LIVE_REGION, credentials=_credentials())


def system_instruction(demo_id: str | None) -> str:
    k = v2.kb()
    demo = next((d for d in k["demos"] if d["demoId"] == demo_id), None)
    lines = []
    sop_ids = [demo["sopId"]] if demo and demo.get("sopId") else []
    if "VSI-HSE-SOP-01" not in sop_ids:
        sop_ids.append("VSI-HSE-SOP-01")
    for sid in sop_ids:
        s = k["sops"].get(sid)
        if s:
            lines += [f"{sid} line {ln['n']}: {ln['text']}" for ln in v2.citable_lines(s)]
    asset = k["assets"].get(demo.get("assetId")) if demo and demo.get("assetId") else None
    asset_txt = (f"Machine in front of the worker: {asset['name']} ({asset['assetClass']}), serial {asset['serialNumber']}, at {asset['zone']}. "
                 f"Components: {', '.join(c['name'] for c in asset['components'])}.") if asset else "The worker may point the camera at anything on site."
    return (
        "You are V-SI (Vedanta Super Intelligence), a live voice safety and maintenance copilot for Hindustan Zinc / Vedanta field workers. "
        "LANGUAGE RULE: always answer in the language and script style the worker just used — Hinglish (Hindi words in Latin script) gets a Hinglish answer, Hindi gets Hindi, Odia gets Odia, English gets English; never switch to English unless they do. Use at most two short sentences per turn, "
        "calm and clear. You may see camera frames: describe only what is actually visible; if unsure, ask for a closer or steadier view. "
        "Safety first: never tell anyone to touch moving parts, remove guards, bypass isolation or enter unsupported ground; when there is danger, "
        "say stop first. Ground every instruction in the verified SOP lines below and mention the line number (e.g. 'SOP line 12'); never invent "
        "SOP clauses, part numbers or approvals. To raise a maintenance or hazard request the worker taps 'Send request' in the app after a check; "
        f"you can remind them. {asset_txt}\n\nSafety-verified SOP lines:\n" + "\n".join(lines[:140])
    )


def _allowed(ws: WebSocket) -> str | None:
    if v2.ACCESS_CODE and (ws.query_params.get("code") or "").strip() != v2.ACCESS_CODE:
        return "access code required"
    ip = (ws.headers.get("x-forwarded-for") or (ws.client.host if ws.client else "?")).split(",")[0].strip()
    now = time.monotonic()
    q = v2._HITS[ip]
    while q and now - q[0] > 600:
        q.popleft()
    if len(q) >= v2.RATE_MAX:
        return "too many sessions from this device, please wait a few minutes"
    q.append(now)
    return None


@router.websocket("/ws")
async def live_ws(ws: WebSocket) -> None:
    await ws.accept()
    why = _allowed(ws)
    if why:
        await ws.send_text(json.dumps({"type": "error", "message": why}))
        await ws.close()
        return
    from google.genai import types  # type: ignore

    demo_id = ws.query_params.get("demoId") or "OPEN"
    speech = types.SpeechConfig(voice_config=types.VoiceConfig(prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=VOICE))) if VOICE else None
    cfg = types.LiveConnectConfig(response_modalities=["AUDIO"], system_instruction=system_instruction(demo_id),
                                  input_audio_transcription=types.AudioTranscriptionConfig(),
                                  output_audio_transcription=types.AudioTranscriptionConfig(), speech_config=speech)
    started = time.time()
    try:
        async with _client().aio.live.connect(model=LIVE_MODEL, config=cfg) as session:
            await ws.send_text(json.dumps({"type": "ready", "model": LIVE_MODEL, "region": LIVE_REGION, "connectMs": int((time.time() - started) * 1000)}))

            async def upstream() -> None:
                while True:
                    msg = await ws.receive()
                    if msg.get("type") == "websocket.disconnect":
                        return
                    if msg.get("bytes"):
                        await session.send_realtime_input(audio=types.Blob(data=msg["bytes"], mime_type="audio/pcm;rate=16000"))
                    elif msg.get("text"):
                        m = json.loads(msg["text"])
                        if m.get("type") == "frame" and m.get("data"):
                            await session.send_realtime_input(video=types.Blob(data=base64.b64decode(m["data"]), mime_type="image/jpeg"))
                        elif m.get("type") == "text" and m.get("text"):
                            await session.send_client_content(turns=types.Content(role="user", parts=[types.Part(text=m["text"])]),
                                                              turn_complete=True)
                        elif m.get("type") == "end":
                            return
                    if time.time() - started > MAX_S:
                        await ws.send_text(json.dumps({"type": "error", "message": f"session limit {MAX_S}s reached"}))
                        return

            async def downstream() -> None:
                while True:
                    async for m in session.receive():
                        sc = m.server_content
                        if not sc:
                            continue
                        if sc.model_turn:
                            for p in sc.model_turn.parts or []:
                                if p.inline_data and p.inline_data.data:
                                    await ws.send_bytes(p.inline_data.data)
                        if sc.input_transcription and sc.input_transcription.text:
                            await ws.send_text(json.dumps({"type": "transcript", "role": "user", "text": sc.input_transcription.text}))
                        if sc.output_transcription and sc.output_transcription.text:
                            await ws.send_text(json.dumps({"type": "transcript", "role": "model", "text": sc.output_transcription.text}))
                        if sc.interrupted:
                            await ws.send_text(json.dumps({"type": "interrupted"}))
                        if sc.turn_complete:
                            await ws.send_text(json.dumps({"type": "turn_complete"}))

            up, down = asyncio.create_task(upstream()), asyncio.create_task(downstream())
            done, pending = await asyncio.wait({up, down}, return_when=asyncio.FIRST_COMPLETED)
            for t in pending:
                t.cancel()
            for t in done:
                if t.exception() and not isinstance(t.exception(), WebSocketDisconnect):
                    raise t.exception()
    except WebSocketDisconnect:
        return
    except Exception as e:  # noqa: BLE001
        log.warning("live session error: %s", e)
        try:
            await ws.send_text(json.dumps({"type": "error", "message": f"live session error: {str(e)[:200]}"}))
        except Exception:  # noqa: BLE001
            pass
    finally:
        try:
            await ws.send_text(json.dumps({"type": "closed", "seconds": round(time.time() - started, 1)}))
            await ws.close()
        except Exception:  # noqa: BLE001
            pass
