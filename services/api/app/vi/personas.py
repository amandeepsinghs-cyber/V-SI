"""Demo personas for the persona picker (D57): our five journey personas, one approver and one operations head.

Sign-in is Google (IAP). A persona is only a role the signed-in presenter plays; there is no password.
Language is never fixed in advance (D43): `primary_language` is a display hint only.
"""
from __future__ import annotations

from typing import Any

from app.v2 import api as v2
from app.v2.journeys import journeys_data

SITES: dict[str, dict[str, Any]] = {
    "SITE-RA": {
        "site_id": "SITE-RA",
        "short": "Rampura mill",
        "name": "HZL Rampura Agucha · Concentrator",
        "vertical": "Zinc-lead · beneficiation",
        "state": "Rajasthan",
        "lat": 25.8370,
        "lon": 74.7370,
        "zone_id": "ZONE-CR-B4",
        "building": "Primary Crusher House · Level 2 · Bay B-4",
        "nearest_assembly": "North Assembly Gate (45 m NE upwind)",
        "maps_url": "https://www.google.com/maps?q=25.8370,74.7370",
        "extinguisher_stations": [
            {"id": "EXT-CO2-12", "type": "CO2 (Black Band)", "band": "Black", "location": "Pillar B-4 · 8 m East of Crusher MCC", "safe_for": "Electrical panels, motors, hydraulic oil", "prohibited_for": "Molten metal"},
            {"id": "EXT-DCP-14", "type": "Class D / Dry Chemical Powder (Blue/Yellow Band)", "band": "Blue", "location": "Conveyor CV-12 Drive Cabinet · 11 m South", "safe_for": "Conveyor belt/oil & metallic fires (Class D rated)", "prohibited_for": "Delicate server racks"},
            {"id": "EXT-WTR-02", "type": "Water Hose Reel (Red)", "band": "Red", "location": "Corridor C Wall · 15 m West", "safe_for": "Wood, paper, general solids ONLY", "prohibited_for": "NEVER use on electrical, oil, metallic fire, or molten metal"},
        ],
        "floor_zones": [
            {"zone_id": "ZONE-CR-B4", "label": "Primary Crusher House · Level 2 · Bay B-4", "assembly": "North Assembly Gate (45 m NE upwind)"},
            {"zone_id": "ZONE-CV-03", "label": "Conveyor Gallery CV-12 · Transfer Tower 3", "assembly": "West Crusher Apron Muster Point (55 m NW upwind)"},
            {"zone_id": "ZONE-SMELT-01", "label": "Casthouse Smelter Bay 1 · Furnace #2", "assembly": "East Casthouse Perimeter Muster Point (75 m East upwind)"},
        ],
    },
    "SITE-RA-UG": {
        "site_id": "SITE-RA-UG",
        "short": "Rampura mine",
        "name": "HZL Rampura Agucha · Underground mine",
        "vertical": "Zinc-lead · underground",
        "state": "Rajasthan",
        "lat": 25.8420,
        "lon": 74.7410,
        "zone_id": "ZONE-UG-310",
        "building": "Underground Decline Ramp -310m · Section 4",
        "nearest_assembly": "Level -310m Fresh-Air Refuge Chamber (60 m West)",
        "maps_url": "https://www.google.com/maps?q=25.8420,74.7410",
        "extinguisher_stations": [
            {"id": "EXT-UG-DCP-07", "type": "ABC Dry Powder (Blue Band)", "band": "Blue", "location": "Refuge Crosscut -310m · 10 m North", "safe_for": "Vehicle diesel/oil & electrical fires", "prohibited_for": "Confined CH4 without breathing apparatus"},
            {"id": "EXT-UG-CO2-03", "type": "CO2 (Black Band)", "band": "Black", "location": "Substation Bay -310m · 14 m East", "safe_for": "High-voltage pump starters", "prohibited_for": "Open coal/timber"},
        ],
        "floor_zones": [
            {"zone_id": "ZONE-UG-310", "label": "Decline Ramp Level -310m · Section 4", "assembly": "Level -310m Fresh-Air Refuge Chamber (60 m West)"},
            {"zone_id": "ZONE-UG-360", "label": "Stope Production Level -360m · Ore Pass 2", "assembly": "Portal Escalation Bypass + Level -310m Chamber"},
        ],
    },
    "SITE-JH": {
        "site_id": "SITE-JH",
        "short": "Jharsuguda",
        "name": "Vedanta Aluminium · Jharsuguda Casthouse & Rail",
        "vertical": "Aluminium · smelting & logistics",
        "state": "Odisha",
        "lat": 21.8554,
        "lon": 84.0062,
        "zone_id": "ZONE-CH-B1",
        "building": "Smelter Casthouse Bay 1 · Furnace #2 Tapping Floor",
        "nearest_assembly": "East Casthouse Perimeter Muster Point (75 m East upwind)",
        "maps_url": "https://www.google.com/maps?q=21.8554,84.0062",
        "extinguisher_stations": [
            {"id": "EXT-CLSD-01", "type": "Class D Special Metal Dry Powder (Yellow/Copper)", "band": "Yellow", "location": "Casthouse Pillar C-1 · 9 m North", "safe_for": "Aluminum/Zinc/Magnesium metallic fires", "prohibited_for": "DO NOT disturb deep molten pools"},
            {"id": "EXT-CO2-09", "type": "CO2 (Black Band)", "band": "Black", "location": "Furnace Control MCC Room · 16 m East", "safe_for": "Control cabinet / crane panel fire", "prohibited_for": "Molten metal"},
            {"id": "EXT-WTR-BAN", "type": "WATER PROHIBITED ZONE", "band": "Red", "location": "Tapping Floor Perimeter", "safe_for": "Outside yard only", "prohibited_for": "STRICTLY BANNED in Casthouse (Steam Explosion Risk)"},
        ],
        "floor_zones": [
            {"zone_id": "ZONE-CH-B1", "label": "Smelter Casthouse Bay 1 · Furnace #2", "assembly": "East Casthouse Perimeter Muster Point (75 m East upwind)"},
            {"zone_id": "ZONE-JH-RL", "label": "Jharsuguda Rail Siding · Tippler Track 2", "assembly": "Yard Master Safety Shelter (50 m South)"},
        ],
    },
}
_DEMO_SITE = {"D1": "SITE-RA", "D2": "SITE-RA-UG", "D3": "SITE-JH", "D4": "SITE-RA", "D5": "SITE-RA"}


def _user(uid: str, name: str, role: str, demo: str | None, site_id: str, title: str, agency: str, shift: str = "",
          approver: str = "", avatar: str | None = None, gaps: list[str] | None = None) -> dict[str, Any]:
    site = SITES.get(site_id)
    asset_id = next((d.get("assetId") for d in v2.kb()["demos"] if d["demoId"] == demo), None) if demo else None
    return {"user_id": uid, "asset_id": asset_id, "email": f"{uid.lower()}@vi.demo", "full_name": name, "role": role, "demo_id": demo,
            "site_id": site_id, "site_name": site["name"] if site else "All sites", "contractor_agency": agency,
            "primary_language": "Any language", "sso_groups": [], "certifications": [], "skill_gaps": gaps or [],
            "job_title": title, "shift_schedule": shift, "approver": approver, "avatar_url": avatar}


def personas() -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for j in journeys_data():
        name, _, title = j["persona"].partition(" · ")
        contract = "contract" in j["persona"].lower() or "contractor" in (j.get("role") or "").lower()
        out.append(_user(j["personaId"], name, "ground_worker", j["demoId"], _DEMO_SITE.get(j["demoId"], "SITE-RA"),
                         title.replace(" (contract)", ""), "Contract worker" if contract else "Vedanta staff",
                         j.get("shift", ""), j.get("approver", ""), j.get("avatarUrl"), j.get("skillGaps")))
    out.append(_user("APPROVER", "Supervisor on duty", "shift_supervisor", None, "SITE-RA", "Approves requests from the field",
                     "Vedanta staff", "On duty"))
    out.append(_user("OPS-HEAD", "Operations head", "senior_manager", None, "ALL-SITES", "Sees every site", "Vedanta staff"))
    return out


def get(user_id: str) -> dict[str, Any] | None:
    return next((u for u in personas() if u["user_id"] == user_id or u["email"] == user_id.lower()), None)


def route_for(user: dict[str, Any]) -> dict[str, Any]:
    return v2.kb()["routes"].get(user.get("demo_id") or "OPEN", {})
