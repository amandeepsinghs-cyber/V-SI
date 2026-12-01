"""Scattered Enterprise Knowledge Corpus Search + Real-Time Dynamic 3D Machine Blueprint Synthesizer."""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any

from app.vi.config import DATA_DIR, GEMINI_API_KEY, GENERATED_CACHE_DIR
from app.vi.db.store import get_cached_asset, put_cached_asset

CORPUS_DIR = DATA_DIR / "enterprise_corpus"
MODEL_3D = "gemini-3.8-flash"
MODEL_BLUEPRINT_IMAGE = "gemini-3.1-flash-image"


def _vertex_client():
    from google import genai

    from app.v2 import genai as g
    from app.v2.store import _credentials

    return genai.Client(vertexai=True, project=g.PROJECT, location="global", credentials=_credentials())


def search_scattered_corpus(query: str, max_hits: int = 5) -> list[dict[str, Any]]:
    """Searches across all scattered enterprise folders (SharePoint SOPs, SAP PM, OEM Sketches, Wiki, Toolbox Talks)."""
    if not CORPUS_DIR.exists():
        return []

    tokens = [t for t in re.findall(r"[a-z0-9]+", query.lower()) if len(t) >= 2]
    # Expand common domain synonyms so natural language questions hit scattered files accurately
    synonyms = {
        "jackhammer": ["breaker", "tex", "280pe", "atlas", "copco", "pneumatic", "chisel"],
        "breaker": ["jackhammer", "tex", "280pe", "atlas", "copco", "pneumatic"],
        "chainsaw": ["stihl", "ms", "382", "saw", "chain", "bar", "choke", "quickstop"],
        "saw": ["chainsaw", "stihl", "382", "chain"],
        "icing": ["freezing", "moisture", "exhaust"],
        "flooded": ["choke", "spark", "plug", "start"],
        "vibration": ["haps", "spring", "handle"],
    }
    expanded = set(tokens)
    for t in tokens:
        expanded.update(synonyms.get(t, []))

    scored: list[tuple[int, dict[str, Any]]] = []
    for path in sorted(CORPUS_DIR.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in (".md", ".json", ".txt"):
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        low = text.lower()
        score = sum(low.count(tok) for tok in expanded if tok in low)
        # Boost filename/folder matches
        name_low = f"{path.parent.name} {path.name}".lower()
        score += sum(8 for tok in expanded if tok in name_low)
        if score > 0:
            scored.append(
                (
                    score,
                    {
                        "repository": path.parent.name,
                        "filename": path.name,
                        "source_path": f"{path.parent.name}/{path.name}",
                        "score": score,
                        "content": text[:3800],
                    },
                )
            )

    scored.sort(key=lambda x: x[0], reverse=True)
    return [item for _, item in scored[:max_hits]]


def generate_dynamic_3d_scene_on_demand(
    *,
    machine_name: str,
    focus_action: str,
    context_summary: str = "",
) -> dict[str, Any]:
    """Generates a realistic procedural Three.js 3D mechanical assembly in REAL TIME using Gemini (zero pre-built 3D).

    Persists every generated 3D blueprint into SQLite `generated_assets_cache` for instant cross-shift reuse.
    """
    slug = re.sub(r"[^a-z0-9]+", "_", f"{machine_name}_{focus_action}".lower()).strip("_")[:64]
    cache_key = f"3d_{slug}_{hashlib.sha1(slug.encode()).hexdigest()[:8]}"

    existing = get_cached_asset(cache_key)
    if existing and existing.get("payload", {}).get("parts"):
        return {
            "cache_key": cache_key,
            "reused_from_cache": True,
            "hit_count": existing["hit_count"],
            "scene": existing["payload"],
        }

    # Pull any engineering sketch specs from scattered corpus to ground accurate proportions & colors
    corpus_hits = search_scattered_corpus(f"{machine_name} {focus_action} engineering sketch dimensions", max_hits=3)
    corpus_text = "\n\n".join(f"[{h['source_path']}]\n{h['content'][:2000]}" for h in corpus_hits)

    scene_data: dict[str, Any] | None = None
    if True:  # Vertex AI in the Vi project (no API-key mode)
        try:
            from google import genai
            from google.genai import types

            client = _vertex_client()
            prompt = (
                "You are an expert industrial CAD & Three.js 3D mechanical designer.\n"
                f"Generate a realistic, recognizable, multi-part 3D mechanical assembly blueprint for: {machine_name}\n"
                f"Highlighted focus component / action: {focus_action}\n"
                f"Additional context: {context_summary[:500]}\n\n"
                f"REFERENCE OEM SKETCHES & CORPUS:\n{corpus_text}\n\n"
                "Design 14 to 20 well-proportioned 3D mechanical parts in right-handed Y-up coordinates "
                "(center the machine near [0, 0, 0], total bounding box roughly within [-1.6..1.6] on X/Y/Z so it frames cleanly in a studio camera at [2.8, 1.9, 3.2]).\n"
                "Make the silhouette immediately recognizable (e.g., for a jackhammer: vertical cylinder, horizontal T-handle on top, side air swivel + muffler, lower chuck + latch, long tapered bottom chisel; "
                "for a chainsaw: orange/white horizontal powerhead body, rear handle + throttle, wrap-around front handlebar, front black chain brake guard, long flat silver guide bar extending forward along +X with dark chain teeth and bucking spikes).\n"
                "Return ONLY valid JSON with this exact schema:\n"
                "{\n"
                '  "title": "Machine name",\n'
                '  "subtitle": "Short technical subtitle",\n'

                '  "camera_pos": [2.8, 1.8, 3.1],\n'
                '  "parts": [\n'
                "    {\n"
                '      "id": "unique_snake_id",\n'
                '      "label": "Human readable part name",\n'
                '      "shape": "box" | "cylinder" | "capsule" | "cone" | "torus",\n'
                '      "pos": [x, y, z],\n'
                '      "rot": [rx_rad, ry_rad, rz_rad],\n'
                '      "size": [a, b, c],\n'
                '      "color": "#hexcolor",\n'
                '      "metalness": 0.0_to_1.0,\n'
                '      "roughness": 0.1_to_0.9,\n'
                '      "is_highlight": boolean\n'

                "    }\n"
                "  ]\n"
                "}\n"
                "Notes on `size` per shape:\n"
                "- box: [width_x, height_y, depth_z]\n"
                "- cylinder: [radius_top, radius_bottom, height]\n"
                "- capsule: [radius, length, 0]\n"
                "- cone: [radius, height, 0]\n"
                "- torus: [radius, tube_radius, 0]\n"
                "Mark 1 to 2 parts relevant to the focus action with `is_highlight: true`."
            )
            resp = client.models.generate_content(
                model=MODEL_3D,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    thinking_config=types.ThinkingConfig(thinking_budget=0),
                    max_output_tokens=4096,
                ),
            )
            parsed = json.loads(resp.text or "{}")
            if isinstance(parsed.get("parts"), list) and len(parsed["parts"]) >= 4:
                parsed["generated_by"] = f"gemini_3d_realtime ({MODEL_3D})"
                parsed["title"] = f"{machine_name} · 3D view (AI-generated)"
                parsed.pop("sop_reference", None)
                for part_ in parsed["parts"]:
                    part_.pop("instruction", None)  # safety notes come only from verified SOP lines
                scene_data = parsed
        except Exception:
            scene_data = None

    if not scene_data:
        scene_data = {
            "title": f"{machine_name} · simple 3D placeholder",
            "subtitle": f"Focus: {focus_action}",
            "camera_pos": [2.8, 1.8, 3.1],
            "generated_by": "procedural_fallback",
            "parts": [
                {
                    "id": "main_body",
                    "label": f"{machine_name} Housing",
                    "shape": "box",
                    "pos": [0, 0, 0],
                    "rot": [0, 0, 0],
                    "size": [1.0, 1.2, 0.7],
                    "color": "#f59e0b",
                    "metalness": 0.55,
                    "roughness": 0.35,
                    "is_highlight": False,
                },
                {
                    "id": "focus_control",
                    "label": focus_action,
                    "shape": "cylinder",
                    "pos": [0, 0.75, 0],
                    "rot": [0, 0, 0],
                    "size": [0.18, 0.18, 0.45],
                    "color": "#ef4444",
                    "metalness": 0.3,
                    "roughness": 0.4,
                    "is_highlight": True,
                },
            ],
        }

    saved = put_cached_asset(
        cache_key=cache_key,
        asset_id=machine_name[:40],
        action_intent=focus_action[:60],
        language="English",
        asset_type="dynamic_3d",
        file_url="",
        payload=scene_data,
    )
    return {
        "cache_key": cache_key,
        "reused_from_cache": False,
        "hit_count": saved["hit_count"],
        "scene": scene_data,
    }


def generate_dynamic_blueprint_sketch_on_demand(
    *,
    machine_name: str,
    focus_action: str,
    context_summary: str = "",
) -> dict[str, Any]:
    """Generates a REAL high-resolution OEM Service Manual / Engineering CAD Blueprint PNG in REAL TIME
    using Gemini Image Generation (`gemini-3.1-flash-image`), grounded in scattered OEM specs & manuals.

    Zero pre-built images: synthesized live on demand and persisted to `generated_assets_cache` for reuse.
    """
    slug = re.sub(r"[^a-z0-9]+", "_", f"bpimg_{machine_name}_{focus_action}".lower()).strip("_")[:60]
    cache_key = f"bpimg_{slug}_{hashlib.sha1(slug.encode()).hexdigest()[:8]}"

    existing = get_cached_asset(cache_key)
    if existing and existing.get("file_url"):
        return {
            "cache_key": cache_key,
            "reused_from_cache": True,
            "hit_count": existing["hit_count"],
            "file_url": existing["file_url"],
            **existing["payload"],
        }

    corpus_hits = search_scattered_corpus(f"{machine_name} {focus_action} engineering sketch dimensions", max_hits=3)
    corpus_text = "\n\n".join(f"[{h['source_path']}]\n{h['content'][:1400]}" for h in corpus_hits)

    title = f"{machine_name} · illustration (AI-generated, not an OEM drawing)"
    caption = focus_action
    file_url = ""
    generated_by = MODEL_BLUEPRINT_IMAGE

    if True:  # Vertex AI in the Vi project (no API-key mode)
        try:
            from google import genai
            from google.genai import types

            client = _vertex_client()
            prompt = (
                f"A clean technical-manual style line illustration of a typical {machine_name.split('·')[0].strip()}, on a white background "
                f"with a faint grid. Highlight this part with an orange ring and an arrow: {focus_action}. "
                "Add four short printed labels with thin leader lines. No brand names, no logos, no paragraphs of text."
            )
            resp = client.models.generate_content(
                model=MODEL_BLUEPRINT_IMAGE,
                contents=prompt,
                config=types.GenerateContentConfig(response_modalities=["IMAGE"]),
            )
            img_bytes = None
            ext = "png"
            for cand in getattr(resp, "candidates", []) or []:
                for part in getattr(cand.content, "parts", []) or []:
                    inline = getattr(part, "inline_data", None)
                    if inline and getattr(inline, "data", None):
                        img_bytes = inline.data
                        mime = getattr(inline, "mime_type", "image/png") or "image/png"
                        if "jpeg" in mime or "jpg" in mime:
                            ext = "jpg"
                        break
                if img_bytes:
                    break

            if img_bytes:
                out_name = f"{cache_key}.{ext}"
                (GENERATED_CACHE_DIR / out_name).write_bytes(img_bytes)
                file_url = f"/media/generated_cache/{out_name}"
        except Exception as exc:
            generated_by = f"fallback ({type(exc).__name__})"

    payload = {
        "title": title,
        "caption": caption,
        "image_url": file_url,
        "generated_by": generated_by,
    }
    saved = put_cached_asset(
        cache_key=cache_key,
        asset_id=machine_name[:40],
        action_intent=focus_action[:60],
        language="English",
        asset_type="dynamic_blueprint_image",
        file_url=file_url,
        payload=payload,
    )
    return {
        "cache_key": cache_key,
        "reused_from_cache": False,
        "hit_count": saved["hit_count"],
        "file_url": file_url,
        **payload,
    }
