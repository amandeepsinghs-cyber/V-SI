"""Real-time Geolocation (Live Phone GPS + Accurate Google Maps Mine Telemetry) & Weather Connector."""
from __future__ import annotations

import json
import math
import socket
import urllib.request
from typing import Any

# Force IPv4 on CloudTop to avoid AF_INET6 60s hangs
_orig_getaddrinfo = socket.getaddrinfo


def _ipv4_getaddrinfo(host: Any, port: Any, family: int = 0, *args: Any, **kwargs: Any) -> Any:
    return _orig_getaddrinfo(host, port, socket.AF_INET if family == 0 else family, *args, **kwargs)


socket.getaddrinfo = _ipv4_getaddrinfo  # type: ignore[assignment]

from app.vi.personas import SITES as MINE_SITES  # Vi sites (Rampura Agucha, Jharsuguda)

_DEFAULT_SITE = "SITE-RA"


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def list_mine_sites() -> list[dict[str, Any]]:
    return list(MINE_SITES.values())


def resolve_geo_and_weather(
    *,
    lat: float | None = None,
    lon: float | None = None,
    site_id: str | None = None,
    zone_id: str | None = None,
    source: str = "simulator_maps",
) -> dict[str, Any]:
    """Resolves exact mine site, indoor building/zone, mapped extinguisher bays & safe assembly point from GPS/site."""
    if lat is not None and lon is not None:
        nearest = min(MINE_SITES.values(), key=lambda s: _haversine_km(lat, lon, s["lat"], s["lon"]))
        dist_km = round(_haversine_km(lat, lon, nearest["lat"], nearest["lon"]), 2)
        resolved = {
            **nearest,
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "maps_url": f"https://www.google.com/maps?q={lat:.5f},{lon:.5f}",
            "gps_source": source,
            "distance_to_site_km": dist_km,
        }
    else:
        base = MINE_SITES.get(site_id or _DEFAULT_SITE, MINE_SITES[_DEFAULT_SITE])
        resolved = {**base, "gps_source": "site_selection", "distance_to_site_km": 0.0}

    zones = resolved.get("floor_zones") or []
    if zone_id:
        match_z = next((z for z in zones if z.get("zone_id") == zone_id), None)
        if match_z:
            resolved["zone_id"] = match_z["zone_id"]
            resolved["building"] = match_z["label"]
            resolved["nearest_assembly"] = match_z["assembly"]

    stations = resolved.get("extinguisher_stations") or []
    ext_brief = "; ".join(f"{s['type']} @ {s['location']}" for s in stations[:3])
    resolved["facility_summary"] = (
        f"Building/Zone: {resolved.get('building', resolved.get('name'))}. "
        + (f"Nearby Extinguishers: {ext_brief}. " if ext_brief else "")
        + f"Safe Assembly Area: {resolved.get('nearest_assembly', 'Site Assembly Point')}."
    )

    weather = _fetch_live_weather(resolved["lat"], resolved["lon"])
    return {**resolved, "weather": weather}


def _fetch_live_weather(lat: float, lon: float) -> dict[str, Any]:
    """Fetches real-time weather via Open-Meteo (no API key needed) with clean offline fallback."""
    url = (
        f"https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}"
        "&current=temperature_2m,wind_speed_10m,precipitation,relative_humidity_2m"
    )
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Vi/1.0"})
        with urllib.request.urlopen(req, timeout=3.5) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        cur = data.get("current", {})
        temp = float(cur.get("temperature_2m", 30.0))
        wind = float(cur.get("wind_speed_10m", 11.0))
        rain = float(cur.get("precipitation", 0.0))
        hum = int(cur.get("relative_humidity_2m", 62))
        advisory = _derive_safety_advisory(temp, wind, rain)
        return {
            "source": "open_meteo_live",
            "temp_c": temp,
            "wind_kmh": wind,
            "rain_mm_hr": rain,
            "humidity_pct": hum,
            "advisory": advisory,
        }
    except Exception:
        return {"source": "unavailable", "temp_c": None, "wind_kmh": None, "rain_mm_hr": None, "humidity_pct": None,
                "advisory": "Weather is not available right now."}


def _derive_safety_advisory(temp_c: float, wind_kmh: float, rain_mm: float) -> str:
    """Facts only. Safety instructions come from verified SOP lines, never from the weather line."""
    if rain_mm >= 1.0:
        return f"Rain now ({rain_mm} mm/hr)."
    if temp_c >= 38.0:
        return f"Very hot now ({temp_c}°C)."
    if wind_kmh >= 30.0:
        return f"Strong wind now ({wind_kmh} km/h)."
    return f"{temp_c}°C, wind {wind_kmh} km/h."
