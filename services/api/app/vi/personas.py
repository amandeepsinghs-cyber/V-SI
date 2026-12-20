"""Demo personas for the persona picker (D57): our five journey personas, one approver and one operations head.

Sign-in is Google (IAP). A persona is only a role the signed-in presenter plays; there is no password.
Language is never fixed in advance (D43): `primary_language` is a display hint only.
"""
from __future__ import annotations

from typing import Any

from app.v2 import api as v2
from app.v2.journeys import journeys_data

SITES: dict[str, dict[str, Any]] = {
    "SITE-RA": {"site_id": "SITE-RA", "short": "Rampura mill", "name": "HZL Rampura Agucha · Concentrator", "vertical": "Zinc-lead · beneficiation",
                "state": "Rajasthan", "lat": 25.8370, "lon": 74.7370, "nearest_assembly": "Assembly point as per site plan",
                "maps_url": "https://www.google.com/maps?q=25.8370,74.7370"},
    "SITE-RA-UG": {"site_id": "SITE-RA-UG", "short": "Rampura mine", "name": "HZL Rampura Agucha · Underground mine", "vertical": "Zinc-lead · underground",
                   "state": "Rajasthan", "lat": 25.8420, "lon": 74.7410, "nearest_assembly": "Refuge chamber as per level plan",
                   "maps_url": "https://www.google.com/maps?q=25.8420,74.7410"},
    "SITE-JH": {"site_id": "SITE-JH", "short": "Jharsuguda", "name": "Vedanta Aluminium · Jharsuguda rail yard", "vertical": "Aluminium · logistics",
                "state": "Odisha", "lat": 21.8554, "lon": 84.0062, "nearest_assembly": "Assembly point as per site plan",
                "maps_url": "https://www.google.com/maps?q=21.8554,84.0062"},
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
