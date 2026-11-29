"""V2 data for ALL five demos (deterministic part, no LLM): D3 Logistics, D4 Safety, D5 Commercial + deeper D1/D2.

Writes into knowledge/v2/{assets,memory,demos,logistics,safety,commercial,telemetry,rules,diagrams}.
Every record carries provenance; integrity checks run at the end and fail loudly.
Run: python3 knowledge/generators/v2_data_all.py
"""

from __future__ import annotations

import datetime as dt
import json
import math
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
V2 = ROOT / "knowledge" / "v2"
NOW = dt.datetime(2026, 11, 29, 4, 30, tzinfo=dt.timezone.utc)
PROV = {"dataSource": "generated", "generator": "v2_data_all.py@0.1", "createdAt": NOW.isoformat(), "draftTier": True}
rng = random.Random(29112026)


def dump(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps({k: (json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else v) for k, v in r.items()},
                               ensure_ascii=False) + "\n")


def iso(t: dt.datetime) -> str:
    return t.isoformat(timespec="seconds")


# =============================================================================================== D3 LOGISTICS
WAGONS = [f"{rng.choice(['30', '31'])}{rng.randint(100000, 999999)}" for _ in range(58)]
END_WAGON = WAGONS[-1]
D3_ASSET = {
    "assetId": "RAKE-JSG-1128", "name": f"Rake JSG-1128 · 58 × BOXN · end wagon {END_WAGON}", "assetClass": "rake", "demo": "D3",
    "siteId": "JSG", "site": "Vedanta Aluminium · Jharsuguda in-plant railway siding", "zone": "MAVB yard · Line 3 (stabling, 1 in 400 gradient)",
    "oem": "Indian Railways (BOXN open wagons)", "model": "58 × BOXN, 22.9 t axle load, CBC couplers", "serialNumber": f"RAKE-JSG-1128 / end wagon {END_WAGON}",
    "qr": "VSI-ASSET:RAKE-JSG-1128", "installed": "Placed 2026-11-29 01:40 IST", "lastService": "Last GDR exam 2026-11-27 (Korba)", "criticality": "A",
    "diagram": "wagon_side.svg", "openWorkOrders": ["CW-JSG-0712 · Wagon 31xxxx door latch bent (open 1 day)"],
    "components": [
        {"id": "WAG-END-SKIDS", "name": "End-wagon stabling skids (4 × RDSO metallic)", "hotspot": "skids", "partCode": "SAP-4021101"},
        {"id": "WAG-BRAKE-BLOCK", "name": "Brake block (cast iron), wheel L2", "hotspot": "brake-block", "partCode": "SAP-4021110", "wearLimitMm": 15},
        {"id": "WAG-DOOR-LATCH", "name": "Side door latch & cotter", "hotspot": "door-latch"},
        {"id": "WAG-COUPLER", "name": "CBC coupler & knuckle", "hotspot": "coupler"},
    ],
    "signals": [
        {"signal": "free_time_remaining", "unit": "min", "normal": 210, "min": 0, "max": 420},
        {"signal": "demurrage_accrued", "unit": "INR", "normal": 0, "min": 0, "max": 400000},
        {"signal": "wagons_examined", "unit": "count", "normal": 41, "min": 0, "max": 58},
    ],
    "logistics": {"freeTimeHours": 7, "demurrageRateInrPerWagonHour": 150, "placementTime": "2026-11-29T01:40:00+05:30",
                  "note": "Demurrage rate is a synthetic placeholder for the demo, not a tariff quote"},
    "personaId": "P16", "approverPersonaId": "P18", "crewPersonaId": "P16-TXR",
}


def d3_rows() -> dict[str, list[dict]]:
    reg = []
    for i, w in enumerate(WAGONS, start=1):
        bb = round(rng.uniform(22, 48), 1)
        if w == END_WAGON:
            bb = 12.5  # worn block on the end wagon (matches the D3 clip)
        reg.append({"rakeId": "RAKE-JSG-1128", "position": i, "wagonNo": w, "type": "BOXN", "lastPOH": f"20{rng.randint(22, 25)}-{rng.randint(1, 12):02d}",
                    "brakeBlockMinMm": bb, "doorsLatched": not (i == 23), "status": "fit" if bb >= 15 and i != 23 else "check", "prov": PROV})
    sched, wb = [], []
    t0 = NOW - dt.timedelta(days=7)
    for k in range(14):
        placed = t0 + dt.timedelta(hours=k * 12 + rng.randint(0, 5))
        released = placed + dt.timedelta(hours=rng.uniform(4.5, 10.5))
        over = max(0.0, (released - placed).total_seconds() / 3600 - 7)
        sched.append({"rakeId": f"RAKE-JSG-{1100 + k}", "commodity": rng.choice(["Coal (CPP)", "Alumina (BTAP)", "Coal (CPP)"]), "wagons": 58,
                      "placedAt": iso(placed), "releasedAt": iso(released), "hoursOnSiding": round((released - placed).total_seconds() / 3600, 2),
                      "demurrageHours": round(over, 2), "demurrageInr": round(over * 58 * 150), "prov": PROV})
        for j in range(3):
            wb.append({"rakeId": f"RAKE-JSG-{1100 + k}", "wagonNo": rng.choice(WAGONS), "grossT": round(rng.uniform(85, 92), 2),
                       "tareT": round(rng.uniform(23, 24.5), 2), "at": iso(placed + dt.timedelta(minutes=30 + j * 7)), "prov": PROV})
    sched.append({"rakeId": "RAKE-JSG-1128", "commodity": "Coal (CPP)", "wagons": 58, "placedAt": "2026-11-29T01:40:00+05:30", "releasedAt": None,
                  "hoursOnSiding": None, "demurrageHours": None, "demurrageInr": None, "prov": PROV})
    return {"wagon_register": reg, "rake_schedule": sched, "weighbridge": wb}


# =============================================================================================== D4 SAFETY
D4_ASSET = {
    "assetId": "ISO-CV12-MCC", "name": "Isolator ISO-CV12 · CV-12 drive (MCC-3, panel 7)", "assetClass": "isolator", "demo": "D4",
    "siteId": "RAM", "site": "HZL Rampura Agucha · Concentrator", "zone": "MCC-3 room, panel 7 · feeds Conveyor CV-12 315 kW drive",
    "oem": "Synthetic LV switchgear", "model": "630 A load-break isolator with 6-hole lockout hasp", "serialNumber": "LBS-630-RAM-MCC3-07",
    "qr": "VSI-ASSET:ISO-CV12-MCC", "installed": "2019-03-14", "lastService": "Thermography 2026-10-11", "criticality": "A",
    "diagram": "isolator_hasp.svg", "openWorkOrders": ["PTW-RAM-9123 · CV-12 tail pulley re-lagging (active, 3 workers)"],
    "components": [
        {"id": "ISO-HANDLE", "name": "Isolator handle (OFF position)", "hotspot": "handle"},
        {"id": "ISO-HASP", "name": "Lockout hasp (6 holes)", "hotspot": "hasp", "partCode": "SAP-4031105"},
        {"id": "ISO-LOCKS", "name": "Personal padlocks + tags (one per worker)", "hotspot": "locks", "partCode": "SAP-4031101"},
        {"id": "ISO-VPI", "name": "Voltage presence indicator", "hotspot": "vpi"},
    ],
    "signals": [
        {"signal": "breaker_closed", "unit": "bool", "normal": 0, "min": 0, "max": 1},
        {"signal": "residual_voltage", "unit": "V", "normal": 0, "min": 0, "max": 440},
        {"signal": "locks_applied", "unit": "count", "normal": 3, "min": 0, "max": 6},
        {"signal": "workers_on_permit", "unit": "count", "normal": 3, "min": 0, "max": 6},
    ],
    "personaId": "P24", "approverPersonaId": "P26", "crewPersonaId": "P24",
}


def d4_rows() -> dict[str, list[dict]]:
    permit = {"permitId": "PTW-RAM-9123", "kind": "loto", "assetId": "ISO-CV12-MCC", "workAssetId": "CV-12", "siteId": "RAM",
              "description": "Re-lag CV-12 tail pulley", "issuedBy": "P26 · HSE/e-PTW authority", "authorisedElectricalPerson": "AEP-RAM-14",
              "workers": ["CW-P24-01", "CW-P24-02", "CW-P24-03"], "requestedAt": iso(NOW - dt.timedelta(hours=2)),
              "approvedAt": iso(NOW - dt.timedelta(hours=1, minutes=40)), "zeroEnergyVerifiedBy": "AEP-RAM-14", "status": "active", "prov": PROV}
    locks = [
        {"lockId": "LOCK-RAM-2214", "colour": "red", "assignedTo": "CW-P24-01", "permitId": "PTW-RAM-9123", "appliedAt": iso(NOW - dt.timedelta(hours=1, minutes=35)), "removedAt": None, "prov": PROV},
        {"lockId": "LOCK-RAM-2215", "colour": "red", "assignedTo": "CW-P24-02", "permitId": "PTW-RAM-9123", "appliedAt": iso(NOW - dt.timedelta(hours=1, minutes=34)), "removedAt": None, "prov": PROV},
        {"lockId": "LOCK-RAM-2231", "colour": "red", "assignedTo": "CW-P24-03", "permitId": "PTW-RAM-9123", "appliedAt": None, "removedAt": None,
         "note": "Tag hung but lock NOT applied (matches the D4 fault clip)", "prov": PROV},
    ]
    history = []
    for i in range(30):
        req = NOW - dt.timedelta(days=rng.uniform(1, 30))
        history.append({"permitId": f"PTW-RAM-{9000 + i}", "kind": rng.choice(["loto", "loto", "electrical", "hot_work"]),
                        "assetId": rng.choice(["ISO-CV12-MCC", "ISO-CRUSH-02", "ISO-SP2-MCC"]), "workers": rng.randint(1, 4),
                        "locksMatchedWorkers": rng.random() > 0.07, "approvalMinutes": rng.randint(6, 48), "requestedAt": iso(req), "prov": PROV})
    return {"permit_active": [permit], "lock_register": locks, "permit_history": history}


# =============================================================================================== D5 COMMERCIAL
VENDORS = [
    {"vendorId": "VEN-1001", "name": "Utkal Industrial Services Pvt Ltd (synthetic)", "gstin": "21AABCU1234F1Z5", "state": "Odisha", "category": "Manpower supply · Cat-B"},
    {"vendorId": "VEN-1002", "name": "Mewar Heavy Equipment Pvt Ltd (synthetic)", "gstin": "08AACCM5678K1Z2", "state": "Rajasthan", "category": "Equipment hire + operators · Cat-A"},
    {"vendorId": "VEN-1003", "name": "Shree Ganesh Mining Services (synthetic)", "gstin": "08ABCFS9012L1Z9", "state": "Rajasthan", "category": "UG development contractor · Cat-A"},
    {"vendorId": "VEN-1004", "name": "Kalinga Rail Logistics LLP (synthetic)", "gstin": "21AAKFK3456M1Z1", "state": "Odisha", "category": "Siding operations · Cat-B"},
    {"vendorId": "VEN-1005", "name": "Punjab Power O&M Services (synthetic)", "gstin": "03AAGFP7890N1Z7", "state": "Punjab", "category": "Plant O&M manpower · Cat-B"},
    {"vendorId": "VEN-1006", "name": "Rajputana Conveyor Care (synthetic)", "gstin": "08AAICR2345P1Z3", "state": "Rajasthan", "category": "Conveyor maintenance · Cat-C"},
]
RATE_ITEMS = {
    "VEN-1001": [("Skilled operator (8 h shift)", "manshift", 1180), ("Semi-skilled helper (8 h shift)", "manshift", 890), ("Supervisor (8 h shift)", "manshift", 1650)],
    "VEN-1002": [("Excavator 1.2 m³ with operator", "hour", 2450), ("100 t dumper with operator", "hour", 3150)],
    "VEN-1003": [("Development drive 5.5 × 5 m", "metre", 61500), ("Rock bolting 2.4 m resin (supply+install)", "bolt", 1420)],
    "VEN-1004": [("Rake placement & release (per rake)", "rake", 18500), ("Pointsman (8 h shift)", "manshift", 1060)],
    "VEN-1005": [("Boiler/ash O&M technician (8 h shift)", "manshift", 1240)],
    "VEN-1006": [("Pulley re-lagging (cold bond, ≤ Ø1000)", "job", 48500), ("Idler replacement (per roller)", "roller", 1350)],
}
GST_RATE = 0.18  # services; synthetic demo rule: 18% GST on these contract services


def d5_rows() -> dict[str, list[dict]]:
    contracts, pos, grns, invoices, challans, wages = [], [], [], [], [], []
    for v in VENDORS:
        cid = f"CON-{v['vendorId'][-4:]}-2026"
        contracts.append({"contractId": cid, "vendorId": v["vendorId"], "validFrom": "2026-04-01", "validTo": "2027-03-31",
                          "rateSchedule": [{"item": i, "uom": u, "rateInr": r} for i, u, r in RATE_ITEMS[v["vendorId"]]],
                          # Contract Labour Act: every on-site service contractor must show PF/ESI challans for the billing month
                          "statutory": {"pfEsiChallanRequired": True, "minimumWageAct": True}, "prov": PROV})
    # 12 POs / GRNs / invoices; exactly 4 carry ONE deliberate, subtle issue each (ground truth computed from the data itself).
    # n=0 rate (VEN-1001 skilled operator), n=5 quantity (VEN-1006), n=8 statutory (VEN-1003 Oct challan missing; its twin n=2
    # is billed for Sep-2026 so it stays clean), n=11 duplicate (number matches a Sep-2026 entry in the processed-invoice register).
    issues = {0: "rate", 5: "quantity", 8: "statutory", 11: "duplicate"}
    register = []
    seq = 400
    for n in range(12):
        v = VENDORS[n % len(VENDORS)]
        cid = f"CON-{v['vendorId'][-4:]}-2026"
        item, uom, rate = RATE_ITEMS[v["vendorId"]][n % len(RATE_ITEMS[v["vendorId"]])]
        qty = {"manshift": rng.randint(180, 420), "hour": rng.randint(240, 330), "metre": rng.randint(18, 42), "bolt": rng.randint(150, 420),
               "rake": rng.randint(18, 30), "job": rng.randint(1, 3), "roller": rng.randint(20, 60)}[uom]
        po = f"PO-45{rng.randint(10000000, 99999999)}"
        grn_qty = qty
        bill_rate, bill_qty = rate, qty
        kind = issues.get(n)
        if kind == "rate":
            bill_rate = 1240 if rate == 1180 else round(rate * 1.05)
        if kind == "quantity":
            grn_qty = qty - 16
        seq += 1
        inv_no = f"INV/{v['vendorId'][-4:]}/26-27/{seq:04d}" if kind != "duplicate" else f"INV/{v['vendorId'][-4:]}/26-27/0388"
        taxable = bill_qty * bill_rate
        gst = round(taxable * GST_RATE)
        pos.append({"poNo": po, "vendorId": v["vendorId"], "contractId": cid, "item": item, "uom": uom, "rateInr": rate, "qtyOrdered": qty + rng.randint(0, 40),
                    "costCentre": rng.choice(["RAM-CONC", "RAM-UG", "JSG-RAIL", "TSPL-CPP"]), "prov": PROV})
        grns.append({"grnNo": f"SES-{rng.randint(1000000, 9999999)}", "poNo": po, "qtyAccepted": grn_qty, "acceptedBy": "Engineer-in-charge",
                     "period": "Oct-2026", "prov": PROV})
        invoices.append({"invoiceId": f"VSI-INV-{n + 1:03d}", "invoiceNo": inv_no, "vendorId": v["vendorId"], "poNo": po, "item": item, "uom": uom,
                         "qty": bill_qty, "rateInr": bill_rate, "taxableInr": taxable, "gstRate": GST_RATE, "gstInr": gst, "totalInr": taxable + gst,
                         "invoiceDate": f"2026-11-{rng.randint(3, 20):02d}", "period": "Sep-2026" if n == 2 else "Oct-2026",
                         "language": rng.choice(["en", "en", "hi", "or"]),
                         "groundTruth": {"decision": "hold" if kind else "approve", "issueType": kind, "reason": {
                             "rate": f"Rate billed ₹{bill_rate:,}/{uom} vs contract ₹{rate:,} for '{item}'",
                             "quantity": f"Quantity billed {bill_qty} {uom} vs SES/GRN accepted {grn_qty} {uom}",
                             "statutory": f"PF/ESI challan for the billing month (Oct-2026) not submitted by {v['name']}",
                             "duplicate": f"Invoice number {inv_no} already processed in Sep-2026 (processed-invoice register)",
                         }.get(kind, "3-way match OK; rate per contract; SES quantity matches; PF/ESI challan on file; not a duplicate")},
                         "file": f"invoices/VSI-INV-{n + 1:03d}.pdf", "image": f"invoices/VSI-INV-{n + 1:03d}.png", "prov": PROV})
        if kind == "duplicate":  # the original, already-paid invoice with the same number and amount
            register.append({"invoiceNo": inv_no, "vendorId": v["vendorId"], "poNo": po, "period": "Sep-2026", "totalInr": taxable + gst,
                             "status": "paid", "paidOn": "2026-10-21", "prov": PROV})
    for i, v in enumerate(VENDORS):  # one ordinary processed invoice per vendor for Sep-2026 (deterministic, no rng)
        register.append({"invoiceNo": f"INV/{v['vendorId'][-4:]}/26-27/{350 + i:04d}", "vendorId": v["vendorId"], "poNo": None,
                         "period": "Sep-2026", "totalInr": None, "status": "paid", "paidOn": "2026-10-18", "prov": PROV})
    for v in VENDORS:
        for month in ("Sep-2026", "Oct-2026"):
            missing = (v["vendorId"] == VENDORS[8 % len(VENDORS)]["vendorId"] and month == "Oct-2026")
            challans.append({"vendorId": v["vendorId"], "month": month, "pfChallanNo": None if missing else f"PF{rng.randint(10**9, 10**10 - 1)}",
                             "esiChallanNo": None if missing else f"ESI{rng.randint(10**9, 10**10 - 1)}", "workersCovered": rng.randint(18, 140),
                             "submitted": not missing, "prov": PROV})
            wages.append({"vendorId": v["vendorId"], "month": month, "workers": rng.randint(18, 140), "minWagePaid": True,
                          "paidOn": f"{'2026-10' if month == 'Sep-2026' else '2026-11'}-0{rng.randint(5, 9)}", "prov": PROV})
    matrix = [{"band": "≤ ₹5 lakh", "maxInr": 500000, "approver": "P29 · AP executive"},
              {"band": "₹5–25 lakh", "maxInr": 2500000, "approver": "P29 + Commercial manager"},
              {"band": "> ₹25 lakh", "maxInr": None, "approver": "Commercial head + BU finance"}]
    return {"vendors": [{**v, "prov": PROV} for v in VENDORS], "contracts": contracts, "purchase_orders": pos, "service_entry_sheets": grns,
            "invoices": invoices, "processed_invoice_register": register, "pf_esi_challans": challans, "wage_registers": wages, "approval_matrix": matrix}


# =============================================================================================== DEEPER D1 / D2
def d1_d2_rows() -> dict[str, list[dict]]:
    tel = []
    start = NOW - dt.timedelta(days=7)
    for m in range(0, 7 * 24 * 60, 5):  # 5-min resolution
        t = start + dt.timedelta(minutes=m)
        onset = max(0.0, (m - 5 * 24 * 60) / (2 * 24 * 60))  # fault develops over the last 2 days
        day = math.sin(2 * math.pi * (t.hour * 60 + t.minute) / 1440)
        for sig, base, amp, fault in (("motor_current", 410, 8, 45), ("belt_speed", 3.1, 0.02, -0.05), ("tail_bearing_vibration", 2.1, 0.3, 4.6),
                                      ("tail_bearing_temp", 48, 2, 14)):
            v = base + amp * day + rng.uniform(-amp * 0.3, amp * 0.3) + fault * onset
            tel.append({"assetId": "CV-12", "ts": iso(t), "signal": sig, "value": round(v, 3)})
    conv = []
    for d in range(30):
        day = NOW.date() - dt.timedelta(days=29 - d)
        mm = 1.0 + 0.1 * d + (0.45 * (d - 22) if d > 22 else 0)
        conv.append({"assetId": "STP-S4-950", "date": day.isoformat(), "convergenceMm": round(mm, 2), "triggerMm": 6.0, "prov": PROV})
    seis = []
    for i in range(40):
        when = NOW - dt.timedelta(hours=rng.uniform(0, 30 * 24))
        near = when > NOW - dt.timedelta(days=4)
        seis.append({"eventId": f"MS-RAM-{5000 + i}", "at": iso(when), "ml": round(rng.uniform(-1.4, -0.2 if near else -0.6), 2),
                     "distanceToS4M": round(rng.uniform(20, 80) if near else rng.uniform(60, 400)), "level": rng.choice(["950", "890", "1010"]), "prov": PROV})
    stopes = [{"stopeId": f"STP-{s}-{lvl}", "level": lvl, "rmr": rmr, "q": q, "support": "GCS-RAM-03" if rmr > 45 else "GCS-RAM-05 (cable bolts)",
               "status": st, "prov": PROV}
              for s, lvl, rmr, q, st in (("S4", 950, 52, 4.1, "active · hold pending geotech"), ("S2", 950, 48, 3.2, "backfilled"),
                                         ("S6", 950, 61, 8.5, "drilling"), ("N1", 890, 57, 6.0, "mucking"), ("N3", 890, 43, 1.9, "rehab"),
                                         ("S8", 1010, 55, 5.1, "development"))]
    fog = [{"incidentId": f"FOG-RAM-{i}", "date": d, "location": loc, "massT": m, "trigger": trg, "injury": "none", "prov": PROV}
           for i, (d, loc, m, trg) in enumerate([("2025-09-10", "S2 brow 950 mL", 0.8, "convergence > 8 mm after adjacent blast"),
                                                ("2025-02-03", "N3 back 890 mL", 0.3, "unsupported back after scaling missed"),
                                                ("2024-11-19", "S6 wall 950 mL", 1.6, "fault gouge intersection"),
                                                ("2024-06-07", "Decline ch. 410", 0.2, "shotcrete delamination"),
                                                ("2023-12-12", "S8 brow 1010 mL", 0.5, "seismic event ML -0.3 at 30 m")], start=101)]
    wos = []
    for i in range(20):
        opened = NOW - dt.timedelta(days=rng.uniform(1, 365))
        comp = rng.choice(["CV12-RI-03", "CV12-TP-LAG", "CV12-BELT", "CV12-SKIRT", "CV12-PC"])
        wos.append({"woId": f"WO-RAM-{398000 + i}", "assetId": "CV-12", "componentId": comp, "openedAt": iso(opened),
                    "closedAt": iso(opened + dt.timedelta(hours=rng.uniform(1, 30))), "symptomType": rng.choice(["audio", "visual", "vibration", "thermal"]),
                    "notification": {"CV12-RI-03": "Return idler noisy / seized", "CV12-TP-LAG": "Tail pulley lagging worn, belt slip", "CV12-BELT": "Belt edge damage",
                                     "CV12-SKIRT": "Skirt rubber worn, spillage", "CV12-PC": "Pull-cord switch faulty"}[comp], "prov": PROV})
    return {"cv12_telemetry_7d": tel, "s4_convergence_30d": conv, "microseismic_30d": seis, "stope_register": stopes, "fall_of_ground_history": fog,
            "cv12_work_orders": wos}


# =============================================================================================== SYMPTOM → ACTION RULES
RULES = [
    ("conveyor", "audio", "Rhythmic chirp/squeal once per pulley revolution", "Worn/glazed pulley lagging or belt slip", "Replace lagging within shift under LOTO", "VSI-CONV-SOP-01"),
    ("conveyor", "audio", "Periodic grinding/knock from one idler", "Seized idler bearing", "Change idler before restart; fire risk", "VSI-CONV-SOP-01"),
    ("conveyor", "visual", "Black rubber dust under a roller", "Belt dragging on a seized idler", "Stop, LOTO, replace roller", "VSI-CONV-SOP-01"),
    ("conveyor", "visual", "Lagging < 6 mm / grooves worn smooth / patches missing", "Lagging at end of life", "Re-lag (kit SAP-4012201)", "VSI-CONV-SOP-01"),
    ("conveyor", "thermal", "Bearing housing > baseline + 15 °C (IR gun)", "Lubrication failure / bearing damage", "Inspect under LOTO, plan replacement", "VSI-CONV-SOP-01"),
    ("stope", "visual", "Fresh flakes/spall on floor below brow or back", "Active stress-induced spalling", "STOP, barricade, inform Mine Captain, geotech", "VSI-GC-SOP-01"),
    ("stope", "visual", "New or widening shotcrete crack", "Support distress", "Barricade; geotech inspection; re-support", "VSI-GC-SOP-01"),
    ("stope", "visual", "Bolt plate not in contact with rock", "Loss of bearing / ground movement", "Additional bolts per standard before entry", "VSI-GC-SOP-01"),
    ("stope", "audio", "Rock 'ticking' or cracking sounds", "Ground working", "Withdraw immediately to supported ground", "VSI-GC-SOP-01"),
    ("stope", "data", "Convergence above 6 mm trigger or rising fast", "Ground movement", "Hold work; daily monitoring; geotech", "VSI-GC-SOP-01"),
    ("rake", "visual", "Wooden wedge instead of RDSO metallic skids on stabled wagon", "Inadequate stabling (rollaway risk)", "Place 4 metallic skids before any work; report", "VSI-RAIL-SOP-01"),
    ("rake", "visual", "Brake block thinner than condemning limit", "Brake block worn out", "Mark wagon sick; C&W replacement before dispatch", "VSI-RAIL-SOP-01"),
    ("rake", "visual", "Door latch/cotter open or bent", "Door may open in transit", "Secure/replace latch before release", "VSI-RAIL-SOP-01"),
    ("isolator", "visual", "Fewer personal locks on hasp than workers on permit", "One Man One Lock breach", "Stop work; missing worker applies own lock; re-verify", "VSI-LOTO-SOP-01"),
    ("isolator", "visual", "Tag hanging without a lock", "Lock not applied", "Stop; apply lock; supervisor check", "VSI-LOTO-SOP-01"),
    ("isolator", "data", "Residual voltage present after isolation", "Back-feed / wrong isolator", "Do not work; authorised electrical person to verify", "VSI-LOTO-SOP-01"),
    ("invoice", "document", "Billed rate ≠ contract rate", "Rate deviation", "Hold; request credit note / corrected invoice", "VSI-AP-SOP-01"),
    ("invoice", "document", "Billed quantity > accepted GRN/SES quantity", "Quantity mismatch", "Hold; pay accepted quantity only after correction", "VSI-AP-SOP-01"),
    ("invoice", "document", "PF/ESI challan for billing month missing", "Statutory non-compliance (contract labour)", "Hold payment until challan submitted", "VSI-AP-SOP-01"),
    ("invoice", "document", "Invoice number already processed", "Duplicate invoice", "Reject as duplicate", "VSI-AP-SOP-01"),
]


# =============================================================================================== DIAGRAMS
def write_svgs() -> None:
    d = V2 / "diagrams"
    d.mkdir(parents=True, exist_ok=True)
    (d / "wagon_side.svg").write_text("""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" font-family="Plus Jakarta Sans, sans-serif">
  <text x="20" y="28" font-size="14" fill="#9FB3C8">BOXN wagon · side elevation (end wagon, stabled)</text>
  <rect id="body" x="90" y="80" width="460" height="150" rx="6" fill="#10243B" stroke="#4DA3FF" stroke-width="3"/>
  <rect id="door-latch" data-hotspot="door-latch" x="300" y="150" width="40" height="18" fill="none" stroke="#2FD3C6" stroke-width="3"/>
  <g id="coupler" data-hotspot="coupler"><rect x="40" y="200" width="50" height="16" fill="#0B1B2E" stroke="#4DA3FF" stroke-width="2"/></g>
  <g fill="#0B1B2E" stroke="#9FB3C8" stroke-width="3"><circle cx="160" cy="262" r="28"/><circle cx="230" cy="262" r="28"/><circle cx="410" cy="262" r="28"/><circle cx="480" cy="262" r="28"/></g>
  <rect id="brake-block" data-hotspot="brake-block" x="182" y="240" width="12" height="40" fill="#8FD14F"/>
  <line x1="20" y1="292" x2="620" y2="292" stroke="#9FB3C8" stroke-width="4"/>
  <g id="skids" data-hotspot="skids" fill="#FF4D4F" opacity="0.9"><path d="M120 292 L134 276 L140 292 Z"/><path d="M196 292 L190 276 L204 292 Z"/></g>
  <text x="104" y="320" font-size="11" fill="#9FB3C8">Stabling skids (RDSO metallic)</text>
  <text x="170" y="236" font-size="11" fill="#8FD14F">Brake block</text>
  <text x="296" y="144" font-size="11" fill="#2FD3C6">Door latch</text>
</svg>""", encoding="utf-8")
    (d / "isolator_hasp.svg").write_text("""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" font-family="Plus Jakarta Sans, sans-serif">
  <text x="20" y="28" font-size="14" fill="#9FB3C8">ISO-CV12 · isolator with lockout hasp (front view)</text>
  <rect x="200" y="50" width="240" height="270" rx="10" fill="#10243B" stroke="#4DA3FF" stroke-width="3"/>
  <rect id="vpi" data-hotspot="vpi" x="230" y="70" width="60" height="26" rx="4" fill="#0B1B2E" stroke="#8FD14F" stroke-width="2"/>
  <text x="236" y="88" font-size="11" fill="#8FD14F">0 V</text>
  <g id="handle" data-hotspot="handle"><rect x="300" y="120" width="40" height="90" rx="8" fill="#FFB020"/><text x="304" y="226" font-size="11" fill="#9FB3C8">OFF</text></g>
  <g id="hasp" data-hotspot="hasp" fill="none" stroke="#9FB3C8" stroke-width="4"><path d="M320 210 L320 250 L250 250 L250 300 L390 300 L390 250 L320 250"/></g>
  <g id="locks" data-hotspot="locks" fill="#FF4D4F" stroke="#0B1B2E" stroke-width="2"><rect x="262" y="286" width="22" height="26" rx="4"/><rect x="309" y="286" width="22" height="26" rx="4"/><rect x="356" y="286" width="22" height="26" rx="4" fill="none" stroke="#FF4D4F" stroke-dasharray="4 3"/></g>
  <text x="250" y="340" font-size="11" fill="#9FB3C8">Personal locks: one per worker on the permit</text>
</svg>""", encoding="utf-8")


# =============================================================================================== DEMOS (all five) + routes
DEMOS_ALL = [
    {"demoId": "D1", "title": "Weird sound on the conveyor", "vertical": "Processing plant", "assetId": "CV-12", "personaId": "P07",
     "persona": "Mill & conveyor operator (contract)", "approver": "Plant shift in-charge (P05)", "prompt": "Is machine se ajeeb awaaz aa rahi hai. Kya karna chahiye?", "sopId": "VSI-CONV-SOP-01"},
    {"demoId": "D2", "title": "Is this ground safe?", "vertical": "Mine", "assetId": "STP-S4-950", "personaId": "P01",
     "persona": "Underground production driller (contract)", "approver": "Underground Mine Captain (P05)", "prompt": "Brow ke neeche taaza patthar gire hain. Kya main drilling shuru kar sakta hoon?", "sopId": "VSI-GC-SOP-01"},
    {"demoId": "D3", "title": "Can this rake leave?", "vertical": "Logistics", "assetId": "RAKE-JSG-1128", "personaId": "P16",
     "persona": "Yard pointsman & wagon examiner (contract)", "approver": "Rail & logistics lead (P18)", "prompt": "Ei rake ta chhadiba purbaru sab thik achhi ki?", "sopId": "VSI-RAIL-SOP-01"},
    {"demoId": "D4", "title": "Is this isolation right?", "vertical": "Maintenance & safety", "assetId": "ISO-CV12-MCC", "personaId": "P24",
     "persona": "LOTO & maintenance fitter (contract)", "approver": "HSE / e-PTW authority (P26)", "prompt": "Teen log kaam kar rahe hain. Kya isolation sahi hai?", "sopId": "VSI-LOTO-SOP-01"},
    {"demoId": "D5", "title": "Process this contractor invoice", "vertical": "Commercial / back office", "assetId": None, "personaId": "P28",
     "persona": "Contractor billing & stores executive (new P28)", "approver": "Accounts payable approver (new P29)", "prompt": "Is invoice ko check karo. Kya payment ke liye bhej sakte hain?", "sopId": "VSI-AP-SOP-01"},
]
ROUTES_ALL = [
    {"demo": "D1", "requestType": "maintenance_request", "approverRole": "P05 · Plant shift in-charge", "next": "P24 · LOTO crew (e-PTW issued)", "slaMin": 15},
    {"demo": "D2", "requestType": "ground_support_request", "approverRole": "P05 · Underground Mine Captain + Geotech", "next": "P03 · Scaling & rockbolting crew", "slaMin": 10},
    {"demo": "D3", "requestType": "sick_wagon_request", "approverRole": "P18 · Rail & logistics lead", "next": "C&W (TXR) crew · detach & repair; revised release", "slaMin": 10},
    {"demo": "D4", "requestType": "stop_work_loto", "approverRole": "P26 · HSE / e-PTW authority", "next": "Permit re-verified · work resumes", "slaMin": 5},
    {"demo": "D5", "requestType": "invoice_hold_or_approve", "approverRole": "P29 · Accounts payable", "next": "Vendor notified (hold) / payment run (approve)", "slaMin": 60},
]
PERSONAS_NEW = [
    {"id": "P28", "title": "Contractor Billing & Stores Executive", "cadre": "internal", "segment": "Commercial / back office (all BUs)",
     "languages": ["Hindi", "Odia", "English"], "workflows": ["Verify contractor invoices (3-way match)", "Check PF/ESI & wage compliance", "Raise hold / approval"]},
    {"id": "P29", "title": "Accounts Payable Approver", "cadre": "internal", "segment": "Finance (BU)", "languages": ["English", "Hindi"],
     "workflows": ["Approve / reject invoice holds", "Payment run"]},
]
PARTS_NEW = [
    {"materialCode": "SAP-4021101", "description": "RDSO metallic wagon skid (stabling)", "binLocation": "JSG-RAIL-STORE-1", "onHand": 24, "leadTimeDays": 7},
    {"materialCode": "SAP-4021110", "description": "Brake block, cast iron, BOXN", "binLocation": "JSG-RAIL-STORE-2", "onHand": 60, "leadTimeDays": 5},
    {"materialCode": "SAP-4031101", "description": "Personal safety padlock (red, unique key) + tag", "binLocation": "RAM-STORE-1D", "onHand": 85, "leadTimeDays": 3},
    {"materialCode": "SAP-4031105", "description": "Lockout hasp, 6-hole, insulated", "binLocation": "RAM-STORE-1D", "onHand": 30, "leadTimeDays": 3},
]
DRONA_NEW = [
    {"cardId": "DRONA-JSG-RL-2025-077", "assetId": "RAKE-JSG-1128", "componentId": "WAG-END-SKIDS", "demo": "D3",
     "symptom": "Stabled rake on Line 3 secured with a wooden wedge; slow creep observed during wind gusts",
     "rootCause": "Metallic skids not returned to the line box after previous placement; wedge used as a shortcut",
     "verifiedFix": "Placed 4 RDSO metallic skids at both ends; line-box skid count added to shift checklist; pointsman retrained",
     "outcome": "No rollaway; checklist compliance 100% in following month", "date": "2025-07-21", "evidence": "Photo set RL-0721",
     "vernacularSummary": {"or": "କାଠ ୱେଜ ବଦଳରେ ୪ଟି ଧାତୁ ସ୍କିଡ ଲଗାଗଲା।", "hi": "लकड़ी के गुटके की जगह 4 धातु स्किड लगाए।"}},
    {"cardId": "DRONA-JSG-CW-2026-012", "assetId": "RAKE-JSG-1128", "componentId": "WAG-BRAKE-BLOCK", "demo": "D3",
     "symptom": "Brake block on wagon L2 wheel visibly thinner than neighbours", "rootCause": "Block below condemning thickness; missed at GDR",
     "verifiedFix": "Wagon marked sick, detached at shunting neck, block replaced (SAP-4021110) in 40 min; rake released with 57 wagons + attached spare",
     "outcome": "Avoided brake failure en route; demurrage limited to 35 min", "date": "2026-01-14", "evidence": "C&W card CW-0114",
     "vernacularSummary": {"or": "ବ୍ରେକ ବ୍ଲକ ପତଳା ଥିଲା, ୱାଗନ ସିକ କରି ବଦଳାଗଲା।"}},
    {"cardId": "DRONA-RAM-LT-2025-033", "assetId": "ISO-CV12-MCC", "componentId": "ISO-LOCKS", "demo": "D4",
     "symptom": "Three fitters on permit, only two personal locks on the hasp; third worker's tag hung without lock",
     "rootCause": "Third worker joined late and assumed the group lock covered him", "verifiedFix": "Work stopped; missing lock applied; permit roster vs lock count check added to e-PTW app",
     "outcome": "Near miss closed; lock-count check now mandatory before 'work start'", "date": "2025-10-03", "evidence": "Near-miss NM-RAM-1003",
     "vernacularSummary": {"hi": "तीन लोग काम पर थे पर ताले दो ही थे। काम रोका, तीसरा ताला लगाया।"}},
    {"cardId": "DRONA-COM-AP-2026-005", "assetId": None, "componentId": None, "demo": "D5",
     "symptom": "Manpower invoice paid while PF/ESI challan for the month was missing", "rootCause": "Statutory check done after payment",
     "verifiedFix": "Moved PF/ESI challan check before approval; vendor portal blocks submission without challan",
     "outcome": "Zero statutory payment holds after go-live", "date": "2026-04-22", "evidence": "AP audit note AP-0422", "vernacularSummary": {}},
]


def main() -> None:
    write_svgs()
    assets = json.loads((V2 / "assets" / "assets_v2.json").read_text(encoding="utf-8"))
    assets = [a for a in assets if a["assetId"] not in ("RAKE-JSG-1128", "ISO-CV12-MCC")] + [D3_ASSET, D4_ASSET]
    (V2 / "assets" / "assets_v2.json").write_text(json.dumps(assets, indent=2, ensure_ascii=False), encoding="utf-8")
    dump(V2 / "assets" / "asset_identity.jsonl", [{**a, "prov": PROV} for a in assets])
    parts = [json.loads(x) for x in (V2 / "assets" / "parts.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()]
    codes = {p["materialCode"] for p in parts}
    parts += [{**p, "prov": PROV} for p in PARTS_NEW if p["materialCode"] not in codes]
    dump(V2 / "assets" / "parts.jsonl", parts)

    drona = json.loads((V2 / "memory" / "drona_v2.json").read_text(encoding="utf-8"))
    ids = {d["cardId"] for d in drona}
    drona += [d for d in DRONA_NEW if d["cardId"] not in ids]
    (V2 / "memory" / "drona_v2.json").write_text(json.dumps(drona, indent=2, ensure_ascii=False), encoding="utf-8")
    dump(V2 / "memory" / "drona_v2.jsonl", [{**d, "prov": PROV} for d in drona])

    (V2 / "demos" / "demos_all.json").write_text(json.dumps({"demos": DEMOS_ALL, "routes": ROUTES_ALL, "newPersonas": PERSONAS_NEW}, indent=2, ensure_ascii=False), encoding="utf-8")
    dump(V2 / "demos" / "demos_all.jsonl", DEMOS_ALL)
    dump(V2 / "demos" / "approval_routes.jsonl", ROUTES_ALL)
    dump(V2 / "demos" / "personas_new.jsonl", PERSONAS_NEW)

    counts = {}
    for folder, tables in (("logistics", d3_rows()), ("safety", d4_rows()), ("commercial", d5_rows()), ("telemetry", d1_d2_rows())):
        for name, rows in tables.items():
            dump(V2 / folder / f"{name}.jsonl", rows)
            counts[f"{folder}/{name}"] = len(rows)
    dump(V2 / "rules" / "symptom_rules.jsonl",
         [{"ruleId": f"SR-{i:03d}", "assetClass": a, "modality": m, "symptom": s, "probableCause": c, "action": act, "sopId": sop, "prov": PROV}
          for i, (a, m, s, c, act, sop) in enumerate(RULES, start=1)])
    counts["rules/symptom_rules"] = len(RULES)

    # ---------------- integrity
    inv = [json.loads(x) for x in (V2 / "commercial" / "invoices.jsonl").read_text(encoding="utf-8").splitlines()]
    pos = {json.loads(x)["poNo"] for x in (V2 / "commercial" / "purchase_orders.jsonl").read_text(encoding="utf-8").splitlines()}
    assert all(i["poNo"] in pos for i in inv), "invoice → PO broken"
    assert sum(1 for i in inv if json.loads(i["groundTruth"])["decision"] == "hold") == 4, "expected 4 hold cases"
    # Each invoice's ground truth must be exactly what the records themselves imply (one issue per hold, none on approves).
    rd = lambda f: [{k: (json.loads(v) if isinstance(v, str) and v[:1] in "[{" else v) for k, v in json.loads(x).items()}  # noqa: E731
                    for x in (V2 / "commercial" / f"{f}.jsonl").read_text(encoding="utf-8").splitlines()]
    po_m = {p["poNo"]: p for p in rd("purchase_orders")}
    ses_m = {g["poNo"]: g for g in rd("service_entry_sheets")}
    con_m = {c["contractId"]: c for c in rd("contracts")}
    chal = {(c["vendorId"], c["month"]) for c in rd("pf_esi_challans") if c["submitted"]}
    reg = {r["invoiceNo"] for r in rd("processed_invoice_register")}
    for i in [{k: (json.loads(v) if isinstance(v, str) and v[:1] in "[{" else v) for k, v in json.loads(x).items()} for x in
              (V2 / "commercial" / "invoices.jsonl").read_text(encoding="utf-8").splitlines()]:
        p = po_m[i["poNo"]]
        rate_ok = {r["item"]: r["rateInr"] for r in con_m[p["contractId"]]["rateSchedule"]}[i["item"]] == i["rateInr"]
        found = [k for k, bad in (("rate", not rate_ok), ("quantity", i["qty"] > ses_m[i["poNo"]]["qtyAccepted"]),
                                  ("statutory", (i["vendorId"], i["period"]) not in chal), ("duplicate", i["invoiceNo"] in reg)) if bad]
        exp = [i["groundTruth"]["issueType"]] if i["groundTruth"]["issueType"] else []
        assert found == exp, f"{i['invoiceId']}: data implies {found}, ground truth says {exp}"
    part_codes = {p["materialCode"] for p in parts}
    for a in assets:
        for c in a["components"]:
            assert not c.get("partCode") or c["partCode"] in part_codes, f"missing part {c.get('partCode')}"
    assert {d["demoId"] for d in DEMOS_ALL} == {"D1", "D2", "D3", "D4", "D5"}
    print(json.dumps({"assets": len(assets), "parts": len(parts), "drona": len(drona), **counts, "integrity": "ok"}, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
