"""DB2: master data (sites, assets, people, inventory). Deterministic; no LLM.
Writes knowledge/master/{sites,assets,people,inventory}.jsonl
"""

import datetime as dt
import json
import random
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SPECS = ROOT / "knowledge" / "specs"
OUT = ROOT / "knowledge" / "master"
MANIFEST = json.loads((ROOT / "persona_system" / "data" / "vsi_runtime_manifest.json").read_text(encoding="utf-8"))
MAN = {p["id"]: p for p in MANIFEST["personas"]}
rng = random.Random(516005)
NOW = dt.datetime(2026, 11, 28, tzinfo=dt.timezone.utc).isoformat()
PROV = {"dataSource": "generated", "generator": "db2_master.py@0.1", "createdAt": NOW, "draftTier": True}

SITE_DETAIL = {
    "JSG": {"zones": ["Potline-1", "Potline-2", "Cast-House", "Anode-Plant", "BTAP-Siding", "Control-Room"],
            "muster": ["MP-JSG-01 Potline-2 East Gate", "MP-JSG-02 Admin Lawn"], "refuge": [],
            "spill": ["SK-JSG-PL2-03 (Potline-2 aisle 14)", "SK-JSG-CH-01 (Cast House bay 2)"]},
    "JMK": {"zones": ["Pit-North", "Pit-South", "Haul-Ramp-R2", "Crusher-Hopper", "Workshop", "Magazine"],
            "muster": ["MP-JMK-01 Pit-North View Point", "MP-JMK-02 Workshop Yard"], "refuge": [],
            "spill": ["SK-JMK-WS-01 (Workshop fuel bay)", "SK-JMK-R2-02 (Ramp R2 lay-by)"]},
    "RAM": {"zones": ["UG-740-Decline", "UG-950-Stope-S4", "UG-Workshop-650", "Surface-Crusher", "Concentrator", "Paste-Fill"],
            "muster": ["MP-RAM-01 Portal", "MP-RAM-02 Concentrator Gate"],
            "refuge": ["RC-RAM-740-A (740 mL, 120 m from decline junction)", "RC-RAM-950-S4 (950 mL, S4 access)"],
            "spill": ["SK-RAM-740-02 (Decline lay-by 740)", "SK-RAM-CON-01 (Concentrator reagent bay)"]},
    "TSPL": {"zones": ["Unit-2-Boiler-ESP", "Coal-Mill-Bay", "HCSD-Pump-House", "Ash-Dyke", "Control-Room", "Coal-Yard"],
             "muster": ["MP-TSPL-01 Unit-2 North", "MP-TSPL-02 Admin"], "refuge": [],
             "spill": ["SK-TSPL-HCSD-01 (HCSD pump house)"]},
}

FIRST = {"Odisha": ["Bikram", "Sushanta", "Debashish", "Ranjita", "Trilochan", "Subhashree", "Prakash", "Manas", "Jyoti", "Sanjay"],
         "Rajasthan": ["Kishan", "Bheru", "Madan", "Hanuman", "Pratap", "Kavita", "Laxman", "Rajendra", "Sita", "Gopal"],
         "Punjab": ["Gurpreet", "Harjit", "Manpreet", "Balwinder", "Simran", "Jaswant", "Navdeep", "Kuldeep", "Amrit", "Rajveer"]}
LAST = {"Odisha": ["Sahu", "Oram", "Pradhan", "Ekka", "Majhi", "Mohanty", "Behera", "Nayak", "Swain", "Das"],
        "Rajasthan": ["Rathore", "Meena", "Bhil", "Bishnoi", "Sisodia", "Chouhan", "Vaishnav", "Sharma", "Jat", "Gurjar"],
        "Punjab": ["Gill", "Sandhu", "Brar", "Dhillon", "Sidhu", "Grewal", "Bains", "Mann", "Virk", "Cheema"]}
VENDORS = ["Shree Ganesh Mining Services (synthetic)", "Utkal Industrial Contractors (synthetic)",
           "Mewar Heavy Equipment Pvt Ltd (synthetic)", "Punjab Power O&M Services (synthetic)"]


def name(state: str) -> str:
    return f"{rng.choice(FIRST[state])} {rng.choice(LAST[state])}"


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    sites_meta = json.loads((SPECS / "sites.json").read_text(encoding="utf-8"))
    specs = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(SPECS.glob("P*.json"))]

    sites = []
    for sid, meta in sites_meta.items():
        d = SITE_DETAIL[sid]
        sites.append({"siteId": sid, **meta, "zones": d["zones"], "musterPoints": d["muster"],
                      "refugeChambers": d["refuge"], "spillKitLocations": d["spill"], "prov": PROV})

    assets, people, inventory = [], [], []
    supervisors: dict[tuple[str, str], str] = {}
    for s in specs:
        a = s["assets"]
        for i in range(1, a["count"] + 1):
            aid = f"{a['prefix']}{i}" if not a["prefix"].endswith("4") else f"{a['prefix']}{10 + i}"
            assets.append({"assetId": aid, "siteId": s["siteId"], "zone": s["zone"], "assetClass": a["assetClass"],
                           "oem": a["oem"], "model": a["model"], "criticality": "A" if i <= 2 else "B",
                           "personaIds": [s["personaId"]], "signals": [x["signal"] for x in a["signals"]], "prov": PROV})
        state = s["site"]["state"]
        sup_key = (s["siteId"], s["supervisorPersonaId"])
        if sup_key not in supervisors:
            sup_id = f"EMP-{s['siteId']}-{s['supervisorPersonaId']}"
            supervisors[sup_key] = sup_id
            people.append({"personId": sup_id, "name": name(state), "personaId": s["supervisorPersonaId"], "cadre": "internal",
                           "vendor": None, "siteId": s["siteId"], "shift": "A", "preferredLanguage": "auto",
                           "skillLevel": "expert", "certifications": ["Statutory supervisor"], "supervisorId": None, "prov": PROV})
        hero_name = MAN[s["personaId"]].get("illustrativeName") or name(state)
        for j in range(12):
            pid = f"CW-{s['personaId']}-{j + 1:02d}"
            people.append({"personId": pid, "name": hero_name if j == 0 else name(state), "personaId": s["personaId"],
                           "cadre": s["cadre"], "vendor": rng.choice(VENDORS), "siteId": s["siteId"],
                           "shift": "ABC"[j % 3], "preferredLanguage": "auto",
                           "skillLevel": "novice" if j == 0 else rng.choice(["novice", "competent", "competent", "expert"]),
                           "certifications": [], "supervisorId": supervisors[sup_key], "prov": PROV})

    base_items = [("spill_kit", "Oleophilic sorbent pads (100 pk)"), ("spill_kit", "Oil-only sorbent boom 3 m"),
                  ("spill_kit", "Peat/vermiculite absorbent 20 kg"), ("ppe", "Face shield, heat resistant"),
                  ("ppe", "Aluminised jacket"), ("ppe", "Self-rescuer W65"), ("ppe", "Arc-flash suit 40 cal"),
                  ("lock_tag", "Personal safety padlock (red, keyed unique)"), ("lock_tag", "Danger tag 'Do Not Operate'"),
                  ("lock_tag", "Group lock box"), ("consumable", "Diphoterine 5 L"), ("spare", "Hydraulic hose SAE 100R13 1\""),
                  ("spare", "Brake pad set 100 t dumper"), ("spare", "Conveyor idler 1200 mm"), ("spare", "Drill bit 89 mm button"),
                  ("spare", "ESP rapper motor"), ("spare", "Anode yoke clamp")]
    n = 4008900
    for site in sites:
        for cat, desc in base_items:
            n += 1
            inventory.append({"materialCode": f"SAP-{n}", "description": desc, "category": cat, "siteId": site["siteId"],
                              "binLocation": f"{site['siteId']}-STORE-{rng.randint(1, 9)}{rng.choice('ABCD')}",
                              "onHand": rng.randint(0, 60), "reorderPoint": rng.randint(5, 15), "prov": PROV})

    for fname, rows in (("sites", sites), ("assets", assets), ("people", people), ("inventory", inventory)):
        with (OUT / f"{fname}.jsonl").open("w", encoding="utf-8") as f:
            for r in rows:
                f.write(json.dumps(r, ensure_ascii=False) + "\n")

    # Referential integrity
    site_ids = {s["siteId"] for s in sites}
    person_ids = {p["personId"] for p in people}
    assert all(a["siteId"] in site_ids for a in assets)
    assert all(p["siteId"] in site_ids for p in people)
    assert all(p["supervisorId"] in person_ids for p in people if p["supervisorId"])
    assert all(any(a["assetId"] == s["anomaly"]["asset"] for a in assets) for s in specs), "anomaly asset missing"
    print(json.dumps({"sites": len(sites), "assets": len(assets), "people": len(people), "inventory": len(inventory),
                      "integrity": "ok"}))


if __name__ == "__main__":
    main()
