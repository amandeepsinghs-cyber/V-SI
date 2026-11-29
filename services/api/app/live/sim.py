"""Deterministic telemetry simulator shared by the DB5 history generator and the live stream API.

value(asset, signal, t) is a pure function of time: normal operating band + daily cycle + seeded noise,
plus scripted anomalies (historical incidents and the persona's live demo anomaly when triggered).
No LLM involvement, so numbers are physically bounded and repeatable.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import math
from dataclasses import dataclass, field
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
SPECS = ROOT / "knowledge" / "specs"


@dataclass
class Signal:
    name: str
    unit: str
    lo: float
    hi: float
    normal: float


@dataclass
class AssetModel:
    assetId: str
    personaId: str
    siteId: str
    signals: list[Signal]
    anomalies: list[dict] = field(default_factory=list)  # {signal, start, minutes, target}


def _noise(key: str, t: int) -> float:
    h = hashlib.blake2b(f"{key}:{t}".encode(), digest_size=4).digest()
    return (int.from_bytes(h, "big") / 0xFFFFFFFF) * 2 - 1  # [-1, 1]


def _bool_signal(sig: Signal) -> bool:
    return sig.unit == "bool"


def load_models() -> dict[str, AssetModel]:
    models: dict[str, AssetModel] = {}
    for p in sorted(SPECS.glob("P*.json")):
        s = json.loads(p.read_text(encoding="utf-8"))
        a = s["assets"]
        sigs = [Signal(x["signal"], x["unit"], x["min"], x["max"], x["normal"]) for x in a["signals"]]
        for i in range(1, a["count"] + 1):
            aid = f"{a['prefix']}{i}" if not a["prefix"].endswith("4") else f"{a['prefix']}{10 + i}"
            models[aid] = AssetModel(aid, s["personaId"], s["siteId"], sigs)
    return models


def target_for(spec_anomaly: dict, sig: Signal) -> float:
    """Anomaly peak value derived from the persona spec's behaviour text (numbers in it), clamped to range."""
    nums = [float(x) for x in __import__("re").findall(r"(\d+(?:\.\d+)?)", spec_anomaly.get("behavior", ""))]
    if sig.unit == "bool":
        return 1.0
    if len(nums) >= 2:
        return max(sig.lo, min(sig.hi, nums[1]))
    if nums:
        return max(sig.lo, min(sig.hi, nums[0]))
    return sig.hi * 0.9


def value(m: AssetModel, sig: Signal, t: dt.datetime, live_trigger: dt.datetime | None = None,
          live_anomaly: dict | None = None) -> float:
    ts = int(t.timestamp() // 60)
    span = sig.hi - sig.lo
    day = math.sin(2 * math.pi * ((t.hour * 60 + t.minute) / 1440.0))
    if _bool_signal(sig):
        v = sig.normal
    else:
        v = sig.normal + 0.03 * span * day + 0.02 * span * _noise(f"{m.assetId}:{sig.name}", ts)
    anomalies = list(m.anomalies)
    if live_trigger and live_anomaly and live_anomaly.get("asset") == m.assetId:
        anomalies.append({"signal": live_anomaly["signal"], "start": live_trigger, "minutes": 6,
                          "target": target_for(live_anomaly, sig) if live_anomaly["signal"] == sig.name else None})
    for an in anomalies:
        if an["signal"] != sig.name or an.get("target") is None:
            continue
        start = an["start"]
        mins = (t - start).total_seconds() / 60
        if 0 <= mins <= an["minutes"]:
            ramp = min(1.0, mins / max(1.0, an["minutes"] * 0.6))
            v = v + (an["target"] - v) * ramp
    return round(max(sig.lo, min(sig.hi, v)), 3)


def spec_for(persona_id: str) -> dict:
    return json.loads((SPECS / f"{persona_id}.json").read_text(encoding="utf-8"))
