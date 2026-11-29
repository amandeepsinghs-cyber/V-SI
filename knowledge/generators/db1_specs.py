"""DB1: persona data specs that drive every generator (draft tier). Writes knowledge/specs/P*.json + specs.jsonl."""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "knowledge" / "specs"
MANIFEST = json.loads((ROOT / "persona_system" / "data" / "vsi_runtime_manifest.json").read_text(encoding="utf-8"))
MAN = {p["id"]: p for p in MANIFEST["personas"]}


def sig(name, unit, lo, hi, normal):
    return {"signal": name, "unit": unit, "min": lo, "max": hi, "normal": normal}


SPECS = [
    {
        "personaId": "P10", "siteId": "JSG", "zone": "Potline-2", "supervisorPersonaId": "P11", "business": "aluminium",
        "sops": [
            {"topic": "Anode change and tool/bath moisture NO-GO before contact with >960 °C molten bath", "risks": ["CRM-13"]},
            {"topic": "Anode-effect detection and response on a GP340 pot (PREACT alert)", "risks": ["CRM-13", "CRM-17"]},
            {"topic": "DC busbar isolation and magnetic-field safe working in a 525 kA potroom", "risks": ["CRM-06"]},
        ],
        "assets": {"assetClass": "reduction_cell", "oem": "GAMI (synthetic)", "model": "GP340 pot", "count": 6, "prefix": "POT-4",
                   "signals": [sig("cell_voltage", "V", 3.9, 30.0, 4.2), sig("bath_temp", "degC", 940, 990, 962),
                               sig("superheat", "degC", 4, 20, 9), sig("alumina_feed_rate", "kg/min", 0.5, 2.5, 1.4),
                               sig("hf_hood_ppm", "ppm", 0, 5, 0.6)]},
        "anomaly": {"asset": "POT-412", "signal": "cell_voltage", "behavior": "spike to 28 V for 3 min (anode effect)", "label": "Anode effect on POT-412"},
        "logistics": ["alumina_feed_batch", "anode_stock_issue", "btap_rake_arrival"],
        "cameraHazard": "Damp crust-breaker tool placed next to >960 °C molten bath",
        "droneThemes": ["anode effect recovery", "wet tool steam eruption avoided", "hood seal HF leak", "crust breaker jam", "busbar hot spot"],
        "incidentThemes": ["molten splash near miss", "HF exposure", "magnetic tool pull", "crane anode drop", "busbar contact"],
        "faultCodeTheme": "pot tending machine (PTM) and pot control system alarms",
    },
    {
        "personaId": "P06", "siteId": "JMK", "zone": "Pit-North", "supervisorPersonaId": "P05", "business": "aluminium",
        "sops": [
            {"topic": "Pre-shift HEMM / EV dumper walk-around inspection", "risks": ["CRM-01", "CRM-18"]},
            {"topic": "Haul road gradient, berm height and bench-edge tipping distance", "risks": ["CRM-09", "CRM-01"]},
            {"topic": "500 m blast-zone clearance and parking during blasting", "risks": ["CRM-11"]},
        ],
        "assets": {"assetClass": "dumper", "oem": "BEML / EV OEM (synthetic)", "model": "100 t rear dumper (diesel + EV)", "count": 6, "prefix": "DMP-0",
                   "signals": [sig("speed", "km/h", 0, 45, 22), sig("payload", "t", 0, 105, 92), sig("brake_temp", "degC", 40, 450, 160),
                               sig("tyre_pressure", "psi", 70, 120, 100), sig("ev_soc", "%", 5, 100, 68), sig("fatigue_alerts", "count/h", 0, 10, 0)]},
        "anomaly": {"asset": "DMP-04", "signal": "brake_temp", "behavior": "rise from 160 to 420 degC on a loaded down-ramp", "label": "Brake fade on DMP-04"},
        "logistics": ["haul_cycle", "crusher_queue", "fuel_or_charge"],
        "cameraHazard": "Loaded dumper reversing to tip within 2 m of an unbermed bench edge",
        "droneThemes": ["brake fade on ramp", "tyre blowout prevention", "EV battery thermal alert", "fatigue alert response", "dust suppression visibility"],
        "incidentThemes": ["dumper-LMV near miss", "edge collapse", "tyre fire", "blast flyrock", "rollaway"],
        "faultCodeTheme": "dumper ECU, braking and EV battery management alarms",
    },
    {
        "personaId": "P24", "siteId": "RAM", "zone": "Surface-Crusher", "supervisorPersonaId": "P26", "business": "zinc",
        "sops": [
            {"topic": "One Man One Lock LOTO with personal lock, tag and try-start", "risks": ["CRM-03"]},
            {"topic": "Switchgear QR isolation and zero-voltage verification", "risks": ["CRM-06", "CRM-03"]},
            {"topic": "Hydraulic and pneumatic stored-energy bleed before maintenance", "risks": ["CRM-03", "CRM-07"]},
        ],
        "assets": {"assetClass": "isolation_point", "oem": "Switchgear OEM (synthetic)", "model": "LV/MV isolator + hydraulic power pack", "count": 6, "prefix": "ISO-0",
                   "signals": [sig("breaker_closed", "bool", 0, 1, 0), sig("residual_voltage", "V", 0, 440, 0),
                               sig("accumulator_pressure", "bar", 0, 200, 0), sig("locks_applied", "count", 0, 6, 2)]},
        "anomaly": {"asset": "ISO-03", "signal": "residual_voltage", "behavior": "reads 230 V after the permit marked it isolated", "label": "Residual voltage on ISO-03"},
        "logistics": ["permit_request", "lock_issue", "spare_issue"],
        "cameraHazard": "Conveyor isolator with permit tag but no personal lock applied",
        "droneThemes": ["back-feed from second supply", "accumulator not bled", "shared lock bypass", "try-start missed", "VFD capacitor residual"],
        "incidentThemes": ["unexpected restart", "electrical flash", "hydraulic release", "lock removed by other shift", "wrong isolator"],
        "faultCodeTheme": "switchgear protection relay and isolator interlock alarms",
    },
    {
        "personaId": "P02", "siteId": "RAM", "zone": "UG-740-Decline", "supervisorPersonaId": "P05", "business": "zinc",
        "sops": [
            {"topic": "Hydraulic oil spill response underground: no water washdown, sorbents, LOTO", "risks": ["CRM-16", "CRM-18"]},
            {"topic": "LHD pre-start inspection and HEMM fire prevention", "risks": ["CRM-18", "CRM-01"]},
            {"topic": "Collision avoidance system (CAS) proximity alerts and right of way in declines", "risks": ["CRM-01"]},
        ],
        "assets": {"assetClass": "lhd", "oem": "Cat / Epiroc (synthetic)", "model": "R2900 XE / ST14 LHD", "count": 6, "prefix": "LHD-0",
                   "signals": [sig("hydraulic_pressure", "bar", 0, 280, 210), sig("exhaust_temp", "degC", 150, 650, 380),
                               sig("cas_proximity_events", "count/h", 0, 20, 1), sig("stope_co_ppm", "ppm", 0, 100, 8),
                               sig("connectivity", "bool", 0, 1, 0)]},
        "anomaly": {"asset": "LHD-04", "signal": "hydraulic_pressure", "behavior": "drops from 210 to 120 bar over 4 min (boom hose leak)", "label": "Hydraulic pressure drop on LHD-04"},
        "logistics": ["mucking_plan", "ore_pass_status", "refuge_chamber_check"],
        "cameraHazard": "Helper hosing a hydraulic-oil spill with pressurised water on the decline (seed image exists)",
        "droneThemes": ["boom hose leak", "exhaust fire suppression", "CAS false alarm tuning", "brake accumulator test", "tyre change in drift"],
        "incidentThemes": ["LHD-person near miss", "hydraulic fire", "oil to sump", "visibility collision", "CO exposure"],
        "faultCodeTheme": "LHD hydraulics, engine and fire suppression alarms",
    },
    {
        "personaId": "P07", "siteId": "RAM", "zone": "Concentrator", "supervisorPersonaId": "P05", "business": "zinc",
        "sops": [
            {"topic": "Conveyor LOTO before chute clearing and guard removal", "risks": ["CRM-07", "CRM-03"]},
            {"topic": "SAG / ball mill density control and liner change safety", "risks": ["CRM-07"]},
            {"topic": "Flotation reagent handling and frother/collector dosing", "risks": ["CRM-16"]},
        ],
        "assets": {"assetClass": "mill_circuit", "oem": "Metso / FLSmidth (synthetic)", "model": "SAG mill + CV-12 conveyor", "count": 6, "prefix": "MIL-0",
                   "signals": [sig("mill_power", "kW", 0, 12000, 8500), sig("pulp_density", "%solids", 55, 80, 72),
                               sig("conveyor_speed", "m/s", 0, 4, 3.1), sig("pull_cord_trips", "count/h", 0, 5, 0), sig("frother_dose", "g/t", 0, 60, 25)]},
        "anomaly": {"asset": "MIL-02", "signal": "pull_cord_trips", "behavior": "pull-cord trip then conveyor_speed to 0 (chute blockage)", "label": "Conveyor CV-12 trip on MIL-02"},
        "logistics": ["ore_feed_tonnage", "reagent_stock", "concentrate_dispatch"],
        "cameraHazard": "Worker reaching into a running conveyor with the nip guard removed",
        "droneThemes": ["chute blockage clearing", "SAG overload", "liner bolt failure", "frother overdose froth collapse", "belt misalignment"],
        "incidentThemes": ["nip-point entanglement near miss", "chute entry", "reagent splash", "liner handler drop", "belt fire"],
        "faultCodeTheme": "mill drive, conveyor protection and dosing pump alarms",
    },
    {
        "personaId": "P01", "siteId": "RAM", "zone": "UG-950-Stope-S4", "supervisorPersonaId": "P05", "business": "zinc",
        "sops": [
            {"topic": "Wet drilling, face inspection and barring down before drilling", "risks": ["CRM-10"]},
            {"topic": "Misfire and socket rules: never drill into or near a socket", "risks": ["CRM-11"]},
            {"topic": "Percussion / feed pressure fault response and anti-jamming", "risks": ["CRM-10", "CRM-19"]},
        ],
        "assets": {"assetClass": "drill_rig", "oem": "Epiroc (synthetic)", "model": "Simba long-hole rig", "count": 6, "prefix": "DRL-0",
                   "signals": [sig("percussion_pressure", "bar", 0, 220, 170), sig("feed_pressure", "bar", 0, 120, 80),
                               sig("flushing_water", "l/min", 0, 120, 80), sig("rotation_rpm", "rpm", 0, 300, 180), sig("hole_depth", "m", 0, 40, 18)]},
        "anomaly": {"asset": "DRL-03", "signal": "percussion_pressure", "behavior": "drops from 170 to 95 bar with rpm stall (jamming)", "label": "Percussion drop on DRL-03"},
        "logistics": ["ring_sheet_plan", "bit_rod_stock", "water_supply"],
        "cameraHazard": "Unsupported stope brow with fresh cracks and an exposed misfire socket (seed image exists)",
        "droneThemes": ["percussion jamming", "flushing loss", "rod breakage", "hole deviation", "drill boom hose"],
        "incidentThemes": ["fall of ground near miss", "drilling into socket", "dust exposure", "boom pinch", "flyrock"],
        "faultCodeTheme": "rig control system, percussion and flushing alarms",
    },
    {
        "personaId": "P14", "siteId": "TSPL", "zone": "Unit-2-Boiler-ESP", "supervisorPersonaId": "P26", "business": "power",
        "sops": [
            {"topic": "Boiler and coal mill LOTO and zero-energy verification", "risks": ["CRM-03", "CRM-06"]},
            {"topic": "ESP hopper choke clearing and hot ash hazards", "risks": ["CRM-03"]},
            {"topic": "HCSD ash slurry pipeline leak and pressure response", "risks": ["CRM-16"]},
        ],
        "assets": {"assetClass": "boiler_esp_hcsd", "oem": "BHEL / HCSD OEM (synthetic)", "model": "660 MW unit, ESP field, HCSD line", "count": 6, "prefix": "TPU-0",
                   "signals": [sig("drum_pressure", "bar", 0, 190, 170), sig("furnace_temp", "degC", 800, 1400, 1150),
                               sig("esp_hopper_level", "%", 0, 100, 35), sig("slurry_line_pressure", "bar", 0, 120, 70)]},
        "anomaly": {"asset": "TPU-02", "signal": "esp_hopper_level", "behavior": "rises from 35% to 95% (hopper choke) then slurry pressure spike", "label": "ESP hopper choke on TPU-02"},
        "logistics": ["coal_rake_receipt", "ash_dyke_level", "spare_issue"],
        "cameraHazard": "Leaking HCSD slurry pipeline joint with worker approaching without a face shield",
        "droneThemes": ["hopper choke", "slurry line plug", "mill fire", "clinker fall", "ESP rapper failure"],
        "incidentThemes": ["hot ash burn", "slurry burst", "mill puff", "confined space hopper", "electrical ESP"],
        "faultCodeTheme": "DCS boiler, ESP controller and HCSD pump alarms",
    },
]

SITES = {
    "JSG": {"name": "Vedanta Jharsuguda Aluminium Smelter (synthetic)", "business": "aluminium", "state": "Odisha", "kind": "smelter"},
    "JMK": {"name": "Jamkhani Open-Cast Coal Block (synthetic)", "business": "aluminium", "state": "Odisha", "kind": "open_pit"},
    "RAM": {"name": "HZL Rampura Agucha Mine & Concentrator (synthetic)", "business": "zinc", "state": "Rajasthan", "kind": "underground_mine"},
    "TSPL": {"name": "Talwandi Sabo Power (synthetic)", "business": "power", "state": "Punjab", "kind": "power_plant"},
}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    rows = []
    for s in SPECS:
        m = MAN[s["personaId"]]
        s = {**s, "title": m["title"], "cadre": m["cadre"], "defaultLanguage": m.get("defaultLanguage"),
             "languagesAllowed": "any", "workflows": [w["action"] for w in m.get("b1Workflows", [])],
             "site": SITES[s["siteId"]]}
        (OUT / f"{s['personaId']}.json").write_text(json.dumps(s, indent=2, ensure_ascii=False), encoding="utf-8")
        rows.append({k: v for k, v in s.items() if k not in ("assets",)} | {"assetsJson": json.dumps(s["assets"])})
    with (OUT / "persona_specs.jsonl").open("w", encoding="utf-8") as f:
        for r in rows:
            r = {k: (json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else v) for k, v in r.items()}
            f.write(json.dumps(r, ensure_ascii=False) + "\n")
    (OUT / "sites.json").write_text(json.dumps(SITES, indent=2), encoding="utf-8")
    print(f"wrote {len(SPECS)} persona specs to {OUT}")


if __name__ == "__main__":
    main()
