"""Real-Time On-Demand 2.4s Sketch Action Micro-GIF Generator + Shared Organizational Learning Cache."""
from __future__ import annotations

import hashlib
import math
import re
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw

from app.vi.config import GENERATED_CACHE_DIR
from app.vi.db.store import get_cached_asset, put_cached_asset

ACTION_SPECS: dict[str, dict[str, Any]] = {
    "press_start_button": {
        "title": "Press Green START Button",
        "subtitle": "Hold for 2 seconds after interlock light turns solid green",
        "highlight_part": "start_button",
        "kind": "press",
        "accent": "#188038",
        "sop_reference": "VED-SOP-OPS-042",
    },
    "twist_interlock_lever": {
        "title": "Twist Interlock Lever 90° Clockwise",
        "subtitle": "Rotate yellow safety lever to UNLOCK before opening guard door",
        "highlight_part": "interlock_lever",
        "kind": "twist",
        "accent": "#b06000",
        "sop_reference": "VED-SOP-OPS-042",
    },
    "deploy_spill_boom": {
        "title": "Cordon 5m & Deploy Oil Absorbent Boom",
        "subtitle": "Isolate hydraulic source, ring-fence spill, apply Class-B pads",
        "highlight_part": "hydraulic_valve",
        "kind": "cordon",
        "accent": "#d93025",
        "sop_reference": "VED-SOP-HSE-014",
    },
}


def get_or_generate_action_gif(asset_id: str, action_intent: str, language: str = "English") -> dict[str, Any]:
    spec = ACTION_SPECS.get(action_intent, ACTION_SPECS["press_start_button"])
    return generate_dynamic_action_gif(
        asset_id=asset_id,
        target_label=spec["title"],
        action_verb=spec["kind"],
        subtitle=spec["subtitle"],
        sop_reference=spec["sop_reference"],
        highlight_part=spec["highlight_part"],
        accent_color=spec["accent"],
        language=language,
    )


def generate_dynamic_action_gif(
    *,
    asset_id: str,
    target_label: str,
    action_verb: str = "press",
    subtitle: str = "Follow highlighted action step safely",
    sop_reference: str = "VED-SOP-GEN-001",
    highlight_part: str = "start_button",
    accent_color: str = "#1a73e8",
    language: str = "English",
) -> dict[str, Any]:
    """Generates a custom 2.4s sketch micro-GIF on the fly for ANY use case, then caches for everyone."""
    asset_id = re.sub(r"[^A-Za-z0-9_-]+", "_", asset_id)[:40] or "asset"  # never a path
    slug = re.sub(r"[^a-z0-9]+", "_", target_label.lower()).strip("_")[:36] or "action"
    sig = hashlib.sha1(f"{asset_id}::{slug}::{action_verb}::{language.lower()}".encode("utf-8")).hexdigest()[:10]
    cache_key = f"live_gif::{asset_id}::{slug}::{language.lower()}"

    cached = get_cached_asset(cache_key)
    if cached:
        return {**cached, "reused_from_cache": True}

    filename = f"{asset_id.lower()}_{slug}_{sig}.gif"
    out_path = GENERATED_CACHE_DIR / filename
    _render_dynamic_sketch_gif(
        out_path=out_path,
        title=target_label,
        subtitle=subtitle,
        verb=action_verb,
        accent=accent_color,
    )

    file_url = f"/media/generated_cache/{filename}"
    payload = {
        "title": target_label,
        "subtitle": subtitle,
        "action_verb": action_verb,
        "highlight_part": highlight_part,
        "sop_reference": sop_reference,
        "duration_sec": 2.4,
        "frames": 12,
        "generated_on_demand": True,
    }
    record = put_cached_asset(
        cache_key=cache_key,
        asset_id=asset_id,
        action_intent=slug,
        language=language,
        asset_type="realtime_micro_gif",
        file_url=file_url,
        payload=payload,
    )
    return {**record, "reused_from_cache": False}


def _render_dynamic_sketch_gif(
    *,
    out_path: Path,
    title: str,
    subtitle: str,
    verb: str,
    accent: str,
) -> None:
    w, h = 440, 268
    frames: list[Image.Image] = []

    for i in range(12):
        phase = i / 12.0
        pulse = 0.5 + 0.5 * math.sin(phase * 2 * math.pi)
        img = Image.new("RGB", (w, h), "#f8fafc")
        draw = ImageDraw.Draw(img)

        for gx in range(0, w, 22):
            draw.line([(gx, 0), (gx, h)], fill="#eef2f6", width=1)
        for gy in range(0, h, 22):
            draw.line([(0, gy), (w, gy)], fill="#eef2f6", width=1)

        # Sketch panel frame
        draw.rounded_rectangle([28, 42, 412, 218], radius=14, fill="#ffffff", outline="#cbd5e1", width=2)
        draw.rectangle([28, 42, 412, 68], fill="#e8f0fe", outline="#cbd5e1", width=1)
        draw.text((40, 49), f"LIVE GUIDE: {title[:38]}", fill="#1a73e8")

        if verb in ("twist", "lever", "unlock"):
            cx, cy = 220, 140
            draw.ellipse([cx - 44, cy - 44, cx + 44, cy + 44], fill="#fef7e0", outline="#fbbc04", width=3)
            angle = -math.pi / 2 + (math.pi / 2) * (0.5 - 0.5 * math.cos(phase * 2 * math.pi))
            lx = cx + int(36 * math.cos(angle))
            ly = cy + int(36 * math.sin(angle))
            draw.line([(cx, cy), (lx, ly)], fill="#b06000", width=9)
            draw.ellipse([cx - 10, cy - 10, cx + 10, cy + 10], fill="#0f172a")
            draw.arc([cx - 58, cy - 58, cx + 58, cy + 58], start=270, end=360, fill="#1a73e8", width=4)
            draw.text((288, 130), "TWIST 90° CW", fill="#1a73e8")

        elif verb in ("cordon", "valve", "hazard"):
            cx, cy = 144, 142
            draw.ellipse([cx - 34, cy - 34, cx + 34, cy + 34], fill="#fce8e6", outline="#d93025", width=3)
            rot = phase * math.pi
            for k in range(2):
                a = rot + k * math.pi / 2
                draw.line(
                    [(cx - int(28 * math.cos(a)), cy - int(28 * math.sin(a))),
                     (cx + int(28 * math.cos(a)), cy + int(28 * math.sin(a)))],
                    fill="#d93025",
                    width=5,
                )
            draw.text((92, 184), "1. ISOLATE SOURCE", fill="#d93025")
            r = int(20 + 12 * pulse)
            draw.ellipse([300 - r, 142 - r // 2, 300 + r, 142 + r // 2], outline="#fbbc04", width=4)
            draw.ellipse([282, 134, 318, 150], fill="#475569")
            draw.text((246, 184), "2. CORDON & CONTAIN", fill="#b06000")

        else:
            # Default: dynamic button press / touch callout
            draw.ellipse([72, 108, 128, 164], fill="#fce8e6", outline="#d93025", width=3)
            draw.text((84, 130), "STOP", fill="#d93025")
            halo = int(6 + 11 * pulse)
            draw.ellipse([190 - halo, 106 - halo, 250 + halo, 166 + halo], outline=accent, width=3)
            depress = int(4 * pulse)
            draw.ellipse([190, 106 + depress, 250, 166 + depress], fill=accent, outline="#0f172a", width=2)
            draw.text((200, 130 + depress), "ACTION", fill="#ffffff")
            ay = 78 + int(10 * pulse)
            draw.line([(220, ay), (220, ay + 18)], fill="#1a73e8", width=4)
            draw.polygon([(212, ay + 14), (228, ay + 14), (220, ay + 24)], fill="#1a73e8")
            draw.ellipse([306, 108, 362, 164], fill="#f8fafc", outline="#475569", width=2)
            draw.line([(334, 136), (352, 120)], fill="#188038", width=3)

        draw.text((36, 232), subtitle[:62], fill="#475569")
        frames.append(img)

    frames[0].save(
        str(out_path),
        save_all=True,
        append_images=frames[1:],
        duration=200,
        loop=0,
        optimize=True,
    )
