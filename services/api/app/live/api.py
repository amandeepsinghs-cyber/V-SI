"""Live telemetry stream (Server-Sent Events) driven by the deterministic simulator (app/live/sim.py).

GET  /api/live/{personaId}          SSE: one JSON frame per second with the persona's asset readings
POST /api/live/{personaId}/trigger  Inject the persona's scripted demo anomaly (from knowledge/specs) starting now
GET  /api/live/{personaId}/snapshot Latest readings (no stream), for tools / tests
Production path: the same frames fed from Pub/Sub (OSIsoft PI / Machine Max / PREACT).
"""

from __future__ import annotations

import asyncio
import datetime as dt
import json

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from app.live.sim import load_models, spec_for, value

router = APIRouter(prefix="/api/live", tags=["live"])
_MODELS = None
_TRIGGERS: dict[str, dt.datetime] = {}


def models():
    global _MODELS
    if _MODELS is None:
        _MODELS = load_models()
    return _MODELS


def frame(persona_id: str) -> dict:
    ms = [m for m in models().values() if m.personaId == persona_id]
    if not ms:
        raise HTTPException(404, f"no live assets for {persona_id}")
    spec = spec_for(persona_id)
    an = spec["anomaly"]
    now = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
    trig = _TRIGGERS.get(persona_id)
    active = bool(trig and 0 <= (now - trig).total_seconds() <= 6 * 60)
    readings = []
    for m in ms:
        for s in m.signals:
            readings.append({"assetId": m.assetId, "signal": s.name, "unit": s.unit,
                             "value": value(m, s, now, trig if active else None, an if active else None),
                             "normal": s.normal, "min": s.lo, "max": s.hi})
    alert = None
    if active:
        r = next(x for x in readings if x["assetId"] == an["asset"] and x["signal"] == an["signal"])
        if abs(r["value"] - r["normal"]) > 0.15 * (r["max"] - r["min"]):
            alert = {"assetId": an["asset"], "signal": an["signal"], "label": an["label"], "value": r["value"], "unit": r["unit"]}
    return {"personaId": persona_id, "ts": now.isoformat(), "readings": readings, "alert": alert, "anomalyArmed": active}


@router.get("/{persona_id}/snapshot")
def snapshot(persona_id: str) -> dict:
    return frame(persona_id)


@router.post("/{persona_id}/trigger")
def trigger(persona_id: str) -> dict:
    frame(persona_id)  # validates persona
    _TRIGGERS[persona_id] = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
    return {"personaId": persona_id, "triggeredAt": _TRIGGERS[persona_id].isoformat(), "anomaly": spec_for(persona_id)["anomaly"]}


@router.get("/{persona_id}")
async def stream(persona_id: str) -> StreamingResponse:
    frame(persona_id)

    async def gen():
        while True:
            yield f"data: {json.dumps(frame(persona_id))}\n\n"
            await asyncio.sleep(1)

    return StreamingResponse(gen(), media_type="text/event-stream", headers={"Cache-Control": "no-cache"})
