"""V2 data for the first two demos (D1 Conveyor sound · D2 Stope ground safety).

Deterministic: asset identity (S/N, QR, components), SVG diagrams with hotspots, geotech record, parts & stock,
DRONA cards with evidence links, approval routes, demo definitions.
LLM: condition-based SOPs written by gemini-4-hydrogen (observable criteria), then the gemini-4-carbon safety
review + line-patch loop (db3b/db3c with VSI_SOPS_DIR=knowledge/v2/sops).
Run: cd services/api && PYTHONPATH=. uv run python ../../knowledge/generators/v2_data.py
"""

from __future__ import annotations

import concurrent.futures as cf
import datetime as dt
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from db3_sops import DOC_SHAPE, MODEL, gemini  # noqa: E402

from app.contracts import SopDoc  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
V2 = ROOT / "knowledge" / "v2"
NOW = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
PROV = {"dataSource": "generated", "generator": "v2_data.py@0.1", "createdAt": NOW, "draftTier": True}

ASSETS = [
    {
        "assetId": "CV-12", "name": "Conveyor CV-12 · Mill feed (tail end)", "assetClass": "conveyor", "demo": "D1",
        "siteId": "RAM", "site": "HZL Rampura Agucha · Concentrator", "zone": "Concentrator · Mill feed gallery, level +12 m",
        "oem": "Synthetic OEM (TKF-style)", "model": "1200 mm troughed belt conveyor, 315 kW drive", "serialNumber": "TKF-1200-RAM-0412",
        "qr": "VSI-ASSET:CV-12", "installed": "2019-03-14", "lastService": "2026-10-02 (PM-quarterly)", "criticality": "A",
        "diagram": "conveyor_tail.svg", "openWorkOrders": ["WO-RAM-401337 · Return idler R3 noisy (open 6 days)"],
        "components": [
            {"id": "CV12-TP", "name": "Tail pulley Ø800 mm", "hotspot": "tail-pulley"},
            {"id": "CV12-TP-LAG", "name": "Tail pulley rubber lagging (12 mm, diamond groove)", "hotspot": "tail-lagging", "wearLimitMm": 6, "partCode": "SAP-4012201"},
            {"id": "CV12-RI-03", "name": "Return idler R3 (Ø133 mm, 6305 bearings)", "hotspot": "return-idler-3", "partCode": "SAP-4012210"},
            {"id": "CV12-BELT", "name": "Belt EP630/4, 1200 mm", "hotspot": "belt"},
            {"id": "CV12-SKIRT", "name": "Tail skirt & scraper", "hotspot": "scraper"},
            {"id": "CV12-PC", "name": "Pull-cord switch & guard", "hotspot": "guard"},
        ],
        "signals": [
            {"signal": "motor_current", "unit": "A", "normal": 410, "min": 0, "max": 600},
            {"signal": "belt_speed", "unit": "m/s", "normal": 3.1, "min": 0, "max": 4},
            {"signal": "tail_bearing_vibration", "unit": "mm/s", "normal": 2.1, "min": 0, "max": 15},
            {"signal": "tail_bearing_temp", "unit": "degC", "normal": 48, "min": 20, "max": 110},
        ],
        "personaId": "P07", "approverPersonaId": "P05", "crewPersonaId": "P24",
    },
    {
        "assetId": "STP-S4-950", "name": "Stope S4 · 950 mL access drive (brow)", "assetClass": "stope", "demo": "D2",
        "siteId": "RAM", "site": "HZL Rampura Agucha · Underground", "zone": "950 m level · S4 stope access, chainage 120–150 m",
        "oem": "n/a (excavation)", "model": "Long-hole open stope, 5.5 m × 5.0 m access drive", "serialNumber": "GEO-RAM-950-S4",
        "qr": "VSI-ASSET:STP-S4-950", "installed": "Developed 2026-06", "lastService": "Last geotech inspection 2026-11-21", "criticality": "A",
        "diagram": "stope_section.svg", "openWorkOrders": ["GT-RAM-0957 · Re-scale back at ch. 138 m (open 2 days)"],
        "components": [
            {"id": "S4-BROW", "name": "Stope brow (ch. 135–142 m)", "hotspot": "brow"},
            {"id": "S4-BACK", "name": "Back / crown shotcrete (50 mm, fibre-reinforced)", "hotspot": "back"},
            {"id": "S4-BOLT-R3", "name": "Bolt row 3 (2.4 m resin bolts, 1.2 × 1.2 m pattern)", "hotspot": "bolt-row-3", "partCode": "SAP-4013101"},
            {"id": "S4-MESH", "name": "Weld mesh 100 × 100 mm, 5.6 mm wire", "hotspot": "mesh", "partCode": "SAP-4013110"},
            {"id": "S4-WALL", "name": "Hanging wall", "hotspot": "wall"},
        ],
        "geotech": {
            "rockMassClass": "RMR 52 (Fair, Class III); Q = 4.1",
            "supportStandard": "GCS-RAM-03: 2.4 m resin bolts @1.2 × 1.2 m + weld mesh + 50 mm fibre shotcrete",
            "convergence": [{"date": "2026-11-14", "mm": 3.1}, {"date": "2026-11-21", "mm": 4.0}, {"date": "2026-11-27", "mm": 7.8}],
            "convergenceTriggerMm": 6.0,
            "seismicEvents7d": [{"date": "2026-11-25", "ml": -0.8, "distanceM": 60}, {"date": "2026-11-27", "ml": -0.4, "distanceM": 35}],
            "pastFallOfGround": "2025-09 · S2 stope 950 mL: 0.8 t slab from brow after convergence > 8 mm (no injury)",
        },
        "signals": [
            {"signal": "convergence_mm", "unit": "mm", "normal": 4.0, "min": 0, "max": 20},
            {"signal": "microseismic_rate", "unit": "events/day", "normal": 0.3, "min": 0, "max": 10},
            {"signal": "airflow", "unit": "m3/s", "normal": 18, "min": 0, "max": 30},
        ],
        "personaId": "P01", "approverPersonaId": "P05", "crewPersonaId": "P03",
    },
]

PARTS = [
    {"materialCode": "SAP-4012201", "description": "Pulley lagging kit, rubber 12 mm diamond, Ø800 × 1400 mm (cold-bond)", "binLocation": "RAM-STORE-3B", "onHand": 2, "leadTimeDays": 10},
    {"materialCode": "SAP-4012210", "description": "Return idler roller Ø133 × 1400 mm, 6305 sealed", "binLocation": "RAM-STORE-3C", "onHand": 14, "leadTimeDays": 5},
    {"materialCode": "SAP-4012215", "description": "Bearing 6305-2RS", "binLocation": "RAM-STORE-1A", "onHand": 40, "leadTimeDays": 3},
    {"materialCode": "SAP-4013101", "description": "Resin rock bolt 2.4 m, 20 mm + plate", "binLocation": "RAM-UG-STORE-650", "onHand": 320, "leadTimeDays": 7},
    {"materialCode": "SAP-4013105", "description": "Resin cartridges (fast/slow set)", "binLocation": "RAM-UG-STORE-650", "onHand": 900, "leadTimeDays": 7},
    {"materialCode": "SAP-4013110", "description": "Weld mesh sheet 100 × 100 × 5.6 mm, 2.4 × 3.0 m", "binLocation": "RAM-UG-STORE-650", "onHand": 60, "leadTimeDays": 10},
    {"materialCode": "SAP-4013120", "description": "Fibre shotcrete premix (tonne)", "binLocation": "RAM-BATCH-PLANT", "onHand": 35, "leadTimeDays": 1},
]

DRONA = [
    {"cardId": "DRONA-RAM-CV-2025-118", "assetId": "CV-12", "componentId": "CV12-TP-LAG", "demo": "D1",
     "symptom": "Rhythmic chirp once per tail-pulley revolution; belt slip at start-up under wet feed",
     "rootCause": "Lagging worn to 4 mm in a 300 mm band (below 6 mm limit); groove pattern lost; water ingress at tail",
     "verifiedFix": "Stopped under One Man One Lock LOTO; cold-bond re-lagged tail pulley (kit SAP-4012201) in 5.5 h; aligned tail; added tail wash-box",
     "outcome": "Squeal gone; motor current back from 455 A to 412 A; avoided ~14 h unplanned mill-feed stoppage", "date": "2025-08-19",
     "evidence": "Audio note + photo attached to WO-RAM-398210", "vernacularSummary": {"hi": "पूली की रबर लैगिंग घिस गई थी। LOTO करके नई लैगिंग लगाई, आवाज़ बंद हुई।"}},
    {"cardId": "DRONA-RAM-CV-2026-031", "assetId": "CV-12", "componentId": "CV12-RI-03", "demo": "D1",
     "symptom": "Periodic grinding/knock from a return idler; black dust under the roller",
     "rootCause": "Seized 6305 bearing; roller shell flat-spotted by belt drag (fire risk on return belt)",
     "verifiedFix": "Isolated, swapped roller (SAP-4012210) in 25 min; checked neighbours with stethoscope",
     "outcome": "Prevented belt cover damage and a potential idler fire", "date": "2026-03-02",
     "evidence": "Sound clip on WO-RAM-399877", "vernacularSummary": {"hi": "रिटर्न आइडलर का बेयरिंग जाम था, रोलर बदला।"}},
    {"cardId": "DRONA-RAM-GT-2025-044", "assetId": "STP-S4-950", "componentId": "S4-BROW", "demo": "D2",
     "symptom": "Fresh flakes on floor below brow; hairline crack in shotcrete; convergence jumped 4 mm in a week",
     "rootCause": "Stress redistribution after adjacent stope blast; bolt plates lost contact (no bearing)",
     "verifiedFix": "Barricaded 20 m; mechanical scaling from scaler; 6 additional 2.4 m resin bolts + mesh overlap; 50 mm re-shotcrete; daily convergence until stable",
     "outcome": "Brow stabilised in 2 shifts; no fall of ground; production resumed after geotech sign-off", "date": "2025-09-11",
     "evidence": "Geotech photo set GT-RAM-0911", "vernacularSummary": {"hi": "ब्रो से ताज़ा पत्थर गिर रहे थे। बैरिकेड, स्केलिंग, नए बोल्ट और शॉटक्रीट लगाए।"}},
]

ROUTES = [
    {"demo": "D1", "requestType": "maintenance_request", "approverRole": "P05 · Mine/Plant Shift In-charge", "next": "P24 · LOTO crew (e-PTW issued)", "slaMin": 15},
    {"demo": "D2", "requestType": "ground_support_request", "approverRole": "P05 · Underground Mine Captain + Geotech", "next": "P03 · Scaling & rockbolting crew", "slaMin": 10},
]

DEMOS = [
    {"demoId": "D1", "title": "Weird sound on the conveyor", "vertical": "Processing plant", "assetId": "CV-12", "personaId": "P07",
     "persona": "Mill & conveyor operator (contract)", "approver": "Plant shift in-charge (P05)",
     "prompt": "Is machine se ajeeb awaaz aa rahi hai. Kya karna chahiye?", "sopId": "VSI-CONV-SOP-01"},
    {"demoId": "D2", "title": "Is this ground safe?", "vertical": "Mine", "assetId": "STP-S4-950", "personaId": "P01",
     "persona": "Underground production driller (contract)", "approver": "Underground Mine Captain (P05)",
     "prompt": "Brow ke neeche taaza patthar gire hain. Kya main drilling shuru kar sakta hoon?", "sopId": "VSI-GC-SOP-01"},
]

SOP_JOBS = [
    ("VSI-CONV-SOP-01", "Conveyor pulley lagging and idler condition monitoring by sound, sight and touch-free checks; replacement triggers",
     ["CRM-07", "CRM-03"], "D1",
     "Include OBSERVABLE criteria a worker can check with eyes/ears/phone: rhythmic squeal or chirp once per pulley revolution; "
     "lagging thickness below 6 mm or grooves worn smooth or patches missing; belt slip at start; periodic grinding/knock or black dust "
     "under an idler; idler not rotating; bearing hot (only measured with an IR thermometer, never touched). For each criterion give the "
     "required action and timeframe (e.g. replace lagging within the shift under One Man One Lock LOTO; change seized idler before restart). "
     "Workers must never touch moving parts or remove guards on a running conveyor; recording sound/video only from outside the guard."),
    ("VSI-GC-SOP-01", "Underground ground-condition check at stope brows and drives before starting work; spalling and support defects",
     ["CRM-10", "CRM-11"], "D2",
     "Include OBSERVABLE criteria: fresh rock flakes/spall on the floor below the brow or back; new or widening cracks in shotcrete; "
     "bolt plates not in contact with rock (no bearing) or missing; torn or bagging mesh; rock 'ticking'/cracking sounds; convergence "
     "reading above the trigger (6 mm) or rising fast; recent micro-seismic events nearby. For each: STOP, do not enter or drill under "
     "unsupported ground, barricade, inform Mine Captain, geotech inspection, scaling from a safe position, additional support per "
     "the support standard before re-entry. Align with DGMS MMR 1961 / CMR-equivalent ground-control duties for metalliferous mines."),
    ("VSI-RAIL-SOP-01", "In-plant railway siding: stabling, rake fitness walk and release checks (skids, brake blocks, door latches, coupling)",
     ["CRM-08", "CRM-01"], "D3",
     "Context: Vedanta Jharsuguda in-plant siding, Indian Railways BOXN wagons, contract pointsmen and wagon examiners (TXR). Include OBSERVABLE "
     "criteria: stabled wagons secured with RDSO metallic skids (never wooden wedges/stones), at both ends of the rake on the stabling line; "
     "brake block thickness below the condemning limit set by C&W (state it as 'site condemning limit, e.g. 15 mm') or uneven wear; side "
     "door latches/cotters open, bent or missing; coupler knuckle not locked; hose pipes not coupled. Actions: mark wagon sick with a "
     "sick-wagon card, inform the logistics lead and C&W, detach before release, never go between wagons or under a wagon unless the "
     "rake is protected (red flag/lamp, points set and locked, loco driver informed), two-pointsman rule for coupling. Align with Indian "
     "Railways G&SR and the private-siding agreement in general terms."),
    ("VSI-LOTO-SOP-01", "One Man One Lock: verifying isolation and personal locks at electrical isolators before and during maintenance",
     ["CRM-03", "CRM-06"], "D4",
     "Context: HZL Rampura Agucha MCC rooms; contract fitters work under an e-PTW issued by the HSE authority; isolation and zero-energy "
     "verification are done only by an Authorised Electrical Person (AEP). Include OBSERVABLE criteria: the number of personal locks on the "
     "hasp must equal the number of workers named on the permit; every lock has the owner's tag; a tag hanging without a lock is a breach; "
     "isolator handle in OFF and cannot be moved; voltage presence indicator shows zero; try-start done by the AEP. Actions: stop work "
     "immediately if any criterion fails; the missing worker applies his own lock; never remove another person's lock; supervisor re-verifies; "
     "record a near miss. Workers never open MCC panels or operate HT switchgear themselves."),
    ("VSI-AP-SOP-01", "Contractor invoice verification before payment: 3-way match, contract rates, statutory compliance and duplicates",
     [], "D5",
     "Context: Vedanta commercial / accounts payable for contract services (manpower supply, equipment hire, siding operations, conveyor "
     "maintenance). Include OBSERVABLE checks: invoice references a valid PO and the service entry sheet / GRN for the period; billed "
     "quantity must not exceed accepted quantity; billed rate must equal the contract rate schedule; GST type (CGST+SGST vs IGST) consistent "
     "with place of supply and rate 18% for these services (as a demo rule); PF and ESI challans for the billing month must be on file for "
     "manpower contracts and wages paid at least at minimum wage; invoice number must not have been processed before. Actions: approve only "
     "if all checks pass; otherwise put on hold with the exact reason and request a corrected invoice or credit note; reject duplicates; "
     "follow the approval matrix by amount. Keep it clear for a billing executive who may be new."),
    ("VSI-HSE-SOP-01", "General workplace hazard spotting: spills and slippery floors, trailing cables and electrical hazards, obstructions, housekeeping and PPE (any site, any area including offices and control rooms)",
     ["CRM-ALL"], "OPEN",
     "Applies everywhere: plants, mines, workshops, control rooms, offices. Include OBSERVABLE criteria a person can see with a phone camera: "
     "liquid on floors, tables or walkways (water, coffee, oil, chemicals) especially near electrical equipment, laptops, sockets or "
     "walkways; trailing or loose cables across walkways or desks, damaged insulation, overloaded multi-plug adapters, cables near liquids; "
     "objects blocking exits/walkways or stacked unstably; open drawers/cabinets at head height; missing or wrong PPE for the area; poor "
     "lighting. For each: the immediate safe action (e.g. move electronics away from liquid and keep hands dry, unplug only if safe and dry, "
     "contain and clean small spills with absorbent, place a wet-floor sign, route or tape cables, never touch damaged live cables, report), "
     "when to escalate (large chemical/oil spill, damaged live equipment, smoke) and that every hazard can be reported as a near miss / "
     "hazard report. Keep it short, practical and universal."),
]


def write_svgs() -> None:
    d = V2 / "diagrams"
    d.mkdir(parents=True, exist_ok=True)
    conveyor = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" font-family="Plus Jakarta Sans, sans-serif">
  <rect width="640" height="360" fill="none"/>
  <text x="20" y="28" font-size="14" fill="#9FB3C8">CV-12 · Tail end (side elevation)</text>
  <g id="frame" stroke="#4DA3FF" stroke-width="2" fill="none" opacity="0.55">
    <line x1="120" y1="250" x2="600" y2="250"/><line x1="140" y1="250" x2="140" y2="320"/><line x1="580" y1="250" x2="580" y2="320"/>
  </g>
  <path id="belt" data-hotspot="belt" d="M150 150 L600 120 M150 230 L600 220" stroke="#9FB3C8" stroke-width="6" fill="none"/>
  <g id="tail-pulley" data-hotspot="tail-pulley"><circle cx="150" cy="190" r="40" fill="#10243B" stroke="#4DA3FF" stroke-width="3"/></g>
  <circle id="tail-lagging" data-hotspot="tail-lagging" cx="150" cy="190" r="46" fill="none" stroke="#8FD14F" stroke-width="7" stroke-dasharray="10 6"/>
  <g id="carry-idlers" stroke="#4DA3FF" stroke-width="2" fill="#0B1B2E">
    <circle cx="280" cy="138" r="10"/><circle cx="400" cy="131" r="10"/><circle cx="520" cy="124" r="10"/>
  </g>
  <g fill="#0B1B2E" stroke="#4DA3FF" stroke-width="2">
    <circle cx="300" cy="238" r="12"/><circle id="return-idler-3" data-hotspot="return-idler-3" cx="440" cy="236" r="12"/><circle cx="560" cy="234" r="12"/>
  </g>
  <rect id="scraper" data-hotspot="scraper" x="190" y="225" width="40" height="12" fill="#2FD3C6" opacity="0.6"/>
  <rect id="guard" data-hotspot="guard" x="95" y="135" width="20" height="110" fill="none" stroke="#FFB020" stroke-width="2" stroke-dasharray="4 3"/>
  <text x="96" y="270" font-size="11" fill="#9FB3C8">Tail pulley + lagging</text>
  <text x="412" y="275" font-size="11" fill="#9FB3C8">Return idler R3</text>
  <text x="70" y="128" font-size="11" fill="#FFB020">Guard / pull-cord</text>
</svg>"""
    stope = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" font-family="Plus Jakarta Sans, sans-serif">
  <text x="20" y="28" font-size="14" fill="#9FB3C8">Stope S4 access · 950 mL (cross-section at brow, ch. 138 m)</text>
  <path id="wall" data-hotspot="wall" d="M140 320 L140 170 Q320 40 500 170 L500 320" fill="#10243B" stroke="#4DA3FF" stroke-width="3"/>
  <path id="back" data-hotspot="back" d="M150 175 Q320 58 490 175" fill="none" stroke="#9FB3C8" stroke-width="8" opacity="0.7"/>
  <path id="mesh" data-hotspot="mesh" d="M160 180 Q320 72 480 180" fill="none" stroke="#2FD3C6" stroke-width="2" stroke-dasharray="3 5"/>
  <g id="bolt-row-3" data-hotspot="bolt-row-3" stroke="#8FD14F" stroke-width="4">
    <line x1="230" y1="118" x2="205" y2="70"/><line x1="320" y1="96" x2="320" y2="44"/><line x1="410" y1="118" x2="435" y2="70"/>
  </g>
  <path id="brow" data-hotspot="brow" d="M250 110 L275 125 L262 140 L290 152" fill="none" stroke="#FF4D4F" stroke-width="3" stroke-dasharray="6 4"/>
  <text x="300" y="214" font-size="11" fill="#9FB3C8" text-anchor="middle">5.5 m × 5.0 m drive</text>
  <text x="200" y="168" font-size="11" fill="#FF4D4F">Brow crack zone</text>
  <text x="445" y="68" font-size="11" fill="#8FD14F">Bolt row 3</text>
</svg>"""
    (d / "conveyor_tail.svg").write_text(conveyor, encoding="utf-8")
    (d / "stope_section.svg").write_text(stope, encoding="utf-8")


def gen_sop(job: tuple) -> dict:
    sop_id, title, risks, demo, extra = job
    raw = gemini(f"Write Vedanta SOP {sop_id}: '{title}'. Site: HZL Rampura Agucha (zinc). Audience: contract workers who may be "
                 f"novices. {extra}\n\n{DOC_SHAPE}")
    if isinstance(raw, list):
        raw = {"title": title, "sections": [], "lines": raw}
    lines = [{"lineId": f"{sop_id}-L{n:02d}", "n": n, "text": ln["text"].strip(), "kind": ln.get("kind", "step")}
             for n, ln in enumerate(raw["lines"], start=1) if isinstance(ln, dict) and ln.get("text", "").strip()]
    doc = {"sopId": sop_id, "title": raw.get("title", title), "kind": "policy" if demo == "D5" else "standard" if demo == "OPEN" else "persona_sop", "business": {"D3": "aluminium", "D5": "cross", "OPEN": "cross"}.get(demo, "zinc"),
           "personaIds": {"D1": ["P07", "P24"], "D2": ["P01", "P03", "P05"], "D3": ["P16", "P18"], "D4": ["P24", "P26"], "D5": ["P28", "P29"], "OPEN": ["ALL"]}[demo], "criticalRisks": risks,
           "version": "draft-0.1", "sections": raw.get("sections", []), "lines": lines,
           "prov": {**PROV, "generator": f"{MODEL}@v2_data.py"}}
    return SopDoc.model_validate(doc).model_dump()


def main() -> None:
    for sub in ("assets", "sops", "memory", "demos"):
        (V2 / sub).mkdir(parents=True, exist_ok=True)
    write_svgs()

    def dump(path: Path, rows: list[dict]) -> None:
        with path.open("w", encoding="utf-8") as f:
            for r in rows:
                f.write(json.dumps({k: (json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else v) for k, v in r.items()},
                                   ensure_ascii=False) + "\n")

    import os
    if os.environ.get("VSI_SOPS_ONLY") == "1":
        existing = {p.stem for p in (V2 / "sops").glob("VSI-*.json")}
        todo = [j for j in SOP_JOBS if j[0] not in existing]
        with cf.ThreadPoolExecutor(max_workers=3) as ex:
            for doc in ex.map(gen_sop, todo):
                (V2 / "sops" / f"{doc['sopId']}.json").write_text(json.dumps(doc, indent=2, ensure_ascii=False), encoding="utf-8")
        print(json.dumps({"sopsGenerated": [j[0] for j in todo], "model": MODEL}))
        return
    (V2 / "assets" / "assets_v2.json").write_text(json.dumps(ASSETS, indent=2, ensure_ascii=False), encoding="utf-8")
    dump(V2 / "assets" / "asset_identity.jsonl", [{**a, "prov": PROV} for a in ASSETS])
    dump(V2 / "assets" / "parts.jsonl", [{**p, "prov": PROV} for p in PARTS])
    (V2 / "memory" / "drona_v2.json").write_text(json.dumps(DRONA, indent=2, ensure_ascii=False), encoding="utf-8")
    dump(V2 / "memory" / "drona_v2.jsonl", [{**d, "prov": PROV} for d in DRONA])
    (V2 / "demos" / "demos.json").write_text(json.dumps({"demos": DEMOS, "routes": ROUTES}, indent=2, ensure_ascii=False), encoding="utf-8")
    dump(V2 / "demos" / "approval_routes.jsonl", ROUTES)

    existing = {p.stem for p in (V2 / "sops").glob("VSI-*.json")}
    todo = [j for j in SOP_JOBS if j[0] not in existing]
    with cf.ThreadPoolExecutor(max_workers=2) as ex:
        for doc in ex.map(gen_sop, todo):
            (V2 / "sops" / f"{doc['sopId']}.json").write_text(json.dumps(doc, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({"assets": len(ASSETS), "parts": len(PARTS), "drona": len(DRONA), "sopsGenerated": len(todo),
                      "model": MODEL}, indent=2))


if __name__ == "__main__":
    main()
