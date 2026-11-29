"""DB5 + DB6: telemetry history (7 days @ 1-min), CCTV/T-Pulse events, logistics events and weather.
Deterministic Python (no LLM). Run: cd services/api && PYTHONPATH=. uv run python ../../knowledge/generators/db5_db6_sim.py
Outputs:
  knowledge/telemetry/telemetry_history.csv.gz   (assetId, ts, signal, value, unit, quality)
  knowledge/telemetry/historical_anomalies.jsonl  (anomalies embedded in history, for DRONA/incident linking)
  knowledge/telemetry/camera_events.jsonl
  knowledge/logistics/logistics_events.jsonl
  knowledge/logistics/weather_hourly.jsonl
"""

from __future__ import annotations

import csv
import datetime as dt
import gzip
import json
import random
from pathlib import Path

from app.live.sim import load_models, spec_for, target_for, value

ROOT = Path(__file__).resolve().parents[2]
TEL = ROOT / "knowledge" / "telemetry"
LOG = ROOT / "knowledge" / "logistics"
END = dt.datetime(2026, 11, 28, 0, 0, tzinfo=dt.timezone.utc)
START = END - dt.timedelta(days=7)
rng = random.Random(516005)
PROV = {"dataSource": "generated", "generator": "db5_db6_sim.py@0.1", "createdAt": END.isoformat(), "draftTier": True}


def main() -> None:
    TEL.mkdir(parents=True, exist_ok=True)
    LOG.mkdir(parents=True, exist_ok=True)
    models = load_models()

    # Two historical occurrences of each persona's anomaly pattern (so "has this happened before?" has an answer).
    hist = []
    for m in models.values():
        spec = spec_for(m.personaId)
        an = spec["anomaly"]
        if m.assetId != an["asset"]:
            continue
        sig = next(s for s in m.signals if s.name == an["signal"])
        for k in (2, 5):
            start = START + dt.timedelta(days=k, hours=rng.randint(2, 20), minutes=rng.randint(0, 59))
            m.anomalies.append({"signal": sig.name, "start": start, "minutes": 8, "target": target_for(an, sig)})
            hist.append({"assetId": m.assetId, "personaId": m.personaId, "siteId": m.siteId, "signal": sig.name,
                         "start": start.isoformat(), "minutes": 8, "label": an["label"], "peak": target_for(an, sig)})

    rows = 0
    with gzip.open(TEL / "telemetry_history.csv.gz", "wt", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["assetId", "ts", "signal", "value", "unit", "quality"])
        t = START
        while t < END:
            iso = t.isoformat()
            for m in models.values():
                for s in m.signals:
                    w.writerow([m.assetId, iso, s.name, value(m, s, t), s.unit, "good"])
                    rows += 1
            t += dt.timedelta(minutes=1)
    with (TEL / "historical_anomalies.jsonl").open("w", encoding="utf-8") as f:
        for h in hist:
            f.write(json.dumps(h) + "\n")

    # CCTV / T-Pulse events: 10 per persona, including the camera hazard of the spec.
    cams = []
    for pid in sorted({m.personaId for m in models.values()}):
        spec = spec_for(pid)
        for i in range(10):
            ts = START + dt.timedelta(minutes=rng.randint(0, 7 * 1440 - 1))
            hazard = spec["cameraHazard"] if i < 3 else rng.choice(
                ["PPE: helmet not detected", "Person in exclusion zone", "Vehicle-pedestrian proximity", "Smoke / dust plume", "Unattended open panel"])
            cams.append({"eventId": f"CAM-{pid}-{i + 1:03d}", "cameraId": f"TP-{spec['siteId']}-{rng.randint(1, 40):02d}",
                         "siteId": spec["siteId"], "zone": spec["zone"], "ts": ts.isoformat(), "detection": hazard,
                         "confidence": round(rng.uniform(0.72, 0.98), 2), "frameRef": None, "personaIds": [pid]})
    with (TEL / "camera_events.jsonl").open("w", encoding="utf-8") as f:
        for c in sorted(cams, key=lambda c: c["ts"]):
            f.write(json.dumps(c, ensure_ascii=False) + "\n")

    # Logistics: ~50 events per persona over 7 days.
    payload_fn = {
        "alumina_feed_batch": lambda: {"tonnes": round(rng.uniform(18, 26), 1), "potline": "Potline-2"},
        "anode_stock_issue": lambda: {"anodes": rng.randint(20, 48), "stockAfter": rng.randint(300, 900)},
        "btap_rake_arrival": lambda: {"wagons": rng.choice([58, 59]), "tonnes": rng.randint(3600, 3900), "moistureCheck": rng.choice(["pass", "pass", "pass", "hold"])},
        "haul_cycle": lambda: {"dumper": f"DMP-0{rng.randint(1, 6)}", "cycleMin": round(rng.uniform(18, 34), 1), "payloadT": rng.randint(85, 100)},
        "crusher_queue": lambda: {"trucksWaiting": rng.randint(0, 7), "waitMin": rng.randint(0, 25)},
        "fuel_or_charge": lambda: {"dumper": f"DMP-0{rng.randint(1, 6)}", "kind": rng.choice(["diesel", "ev_charge"]), "amount": rng.randint(200, 900)},
        "permit_request": lambda: {"asset": f"ISO-0{rng.randint(1, 6)}", "kind": "loto", "waitMin": rng.randint(5, 60)},
        "lock_issue": lambda: {"locks": rng.randint(1, 4), "issuedTo": f"CW-P24-{rng.randint(1, 12):02d}"},
        "spare_issue": lambda: {"materialCode": f"SAP-{rng.randint(4008901, 4008968)}", "qty": rng.randint(1, 6)},
        "mucking_plan": lambda: {"stope": rng.choice(["S4", "S6", "N2"]), "plannedT": rng.randint(400, 900), "actualT": rng.randint(350, 900)},
        "ore_pass_status": lambda: {"orePass": rng.choice(["OP-1", "OP-2"]), "levelPct": rng.randint(20, 95)},
        "refuge_chamber_check": lambda: {"chamber": rng.choice(["RC-RAM-740-A", "RC-RAM-950-S4"]), "o2Cylinders": rng.randint(6, 10), "status": "ok"},
        "ore_feed_tonnage": lambda: {"tph": rng.randint(380, 520)},
        "reagent_stock": lambda: {"reagent": rng.choice(["MIBC frother", "SIPX collector", "CuSO4"]), "daysCover": round(rng.uniform(2, 14), 1)},
        "concentrate_dispatch": lambda: {"trucks": rng.randint(4, 12), "tonnes": rng.randint(120, 380)},
        "ring_sheet_plan": lambda: {"ring": f"R{rng.randint(10, 60)}", "holesPlanned": rng.randint(8, 14), "holesDone": rng.randint(0, 14)},
        "bit_rod_stock": lambda: {"bits89mm": rng.randint(4, 40), "rods": rng.randint(10, 60)},
        "water_supply": lambda: {"pressureBar": round(rng.uniform(6, 12), 1)},
        "coal_rake_receipt": lambda: {"wagons": rng.choice([58, 59]), "tonnes": rng.randint(3700, 4000), "gcv": rng.randint(3400, 4200)},
        "ash_dyke_level": lambda: {"levelPct": rng.randint(55, 85)},
    }
    events = []
    for pid in sorted({m.personaId for m in models.values()}):
        spec = spec_for(pid)
        for i in range(50):
            kind = spec["logistics"][i % len(spec["logistics"])]
            ts = START + dt.timedelta(minutes=rng.randint(0, 7 * 1440 - 1))
            events.append({"eventId": f"LOG-{pid}-{i + 1:03d}", "siteId": spec["siteId"], "kind": kind, "ts": ts.isoformat(),
                           "payload": payload_fn[kind](), "personaId": pid, "prov": PROV})
    with (LOG / "logistics_events.jsonl").open("w", encoding="utf-8") as f:
        for e in sorted(events, key=lambda e: e["ts"]):
            e = {**e, "payload": json.dumps(e["payload"])}
            f.write(json.dumps(e, ensure_ascii=False) + "\n")

    climate = {"JSG": (24, 6), "JMK": (24, 6), "RAM": (22, 8), "TSPL": (16, 7)}
    with (LOG / "weather_hourly.jsonl").open("w", encoding="utf-8") as f:
        t = START
        while t < END:
            for site, (base, amp) in climate.items():
                import math
                temp = base + amp * math.sin(2 * math.pi * (t.hour - 9) / 24) + rng.uniform(-1, 1)
                f.write(json.dumps({"siteId": site, "ts": t.isoformat(), "tempC": round(temp, 1),
                                    "windKmh": round(rng.uniform(2, 22), 1), "windDir": rng.choice(["N", "NE", "E", "SE", "S", "SW", "W", "NW"]),
                                    "rainMm": round(max(0.0, rng.gauss(-0.5, 0.8)), 1)}) + "\n")
            t += dt.timedelta(hours=1)

    print(json.dumps({"assets": len(models), "telemetryRows": rows, "historicalAnomalies": len(hist),
                      "cameraEvents": len(cams), "logisticsEvents": len(events)}))


if __name__ == "__main__":
    main()
