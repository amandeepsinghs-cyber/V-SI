"""Scattered Enterprise Knowledge Corpus Search + Real-Time Dynamic 3D Machine Blueprint Synthesizer."""
from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any

from app.config import settings
from app.vi.config import DATA_DIR, GENERATED_CACHE_DIR, SAMPLE_MEDIA_DIR
from app.vi.db.store import get_cached_asset, put_cached_asset

CORPUS_DIR = DATA_DIR / "enterprise_corpus"
V2_KB_DIR = settings.knowledge_dir / "v2"
MODEL_SEARCH = "gemini-2.5-flash"
MODEL_3D_ARCHITECT = "gemini-4-carbon"
MODEL_BLUEPRINT_IMAGE = "gemini-3.1-flash-image"


def _vertex_client():
    from google import genai

    from app.v2 import genai as g
    from app.v2.store import _credentials

    if g.API_KEY:
        return genai.Client(api_key=g.API_KEY)
    return genai.Client(vertexai=True, project=g.PROJECT, location="global", credentials=_credentials())


def _load_internal_sops(query: str, max_sops: int = 3) -> list[dict[str, Any]]:
    """Loads matching verified Vedanta SOPs from knowledge/v2/sops so hazards stay strictly SOP-grounded."""
    sops_dir = V2_KB_DIR / "sops"
    if not sops_dir.exists():
        return []
    terms = [t for t in re.findall(r"[a-z0-9]{3,}", (query or "").lower()) if t not in {"the", "and", "for", "with", "show", "how"}]
    scored: list[tuple[int, dict[str, Any]]] = []
    for p in sorted(sops_dir.glob("VSI-*.json")):
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            continue
        blob = json.dumps(data, ensure_ascii=False).lower()
        title_l = (data.get("title") or "").lower()
        score = sum(3 if t in title_l else 1 for t in terms if t in blob)
        if score >= 3:
            steps = [ln.get("text", "") for ln in (data.get("steps") or data.get("lines") or []) if isinstance(ln, dict) and ln.get("text")]
            no_go = [ln.get("text", "") for ln in (data.get("noGo") or data.get("no_go") or []) if isinstance(ln, dict) and ln.get("text")]
            scored.append((score, {
                "sop_id": data.get("sopId") or p.stem,
                "title": data.get("title") or p.stem,
                "no_go": no_go[:3],
                "steps": steps[:6],
            }))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [item for _, item in scored[:max_sops]]


def _extract_grounding_sources(resp: Any, limit: int = 5) -> list[dict[str, str]]:
    """Extracts real web grounding sources returned by Google Search grounding (never fabricated)."""
    sources: list[dict[str, str]] = []
    seen_urls: set[str] = set()
    for cand in getattr(resp, "candidates", []) or []:
        gm = getattr(cand, "grounding_metadata", None)
        if not gm:
            continue
        for chunk in getattr(gm, "grounding_chunks", []) or []:
            web = getattr(chunk, "web", None)
            uri = str(getattr(web, "uri", "") or "").strip() if web else ""
            title = str(getattr(web, "title", "") or uri).strip() if web else ""
            if uri and uri not in seen_urls:
                seen_urls.add(uri)
                sources.append({"title": title[:90], "url": uri})
                if len(sources) >= limit:
                    return sources
    return sources


def _research_equipment_with_sop_and_search(
    *,
    machine_name: str,
    focus_action: str,
    context_summary: str,
) -> dict[str, Any]:
    """Queries internal SOPs + scattered corpus FIRST, then runs live Google Search via Gemini 4 Argon."""
    query = f"{machine_name} {focus_action} {context_summary}".strip()
    internal_sops = _load_internal_sops(query, max_sops=2)
    corpus_hits = search_scattered_corpus(f"{machine_name} {focus_action} OEM controls dimensions", max_hits=3)
    corpus_text = "\n\n".join(f"[{h['source_path']}]\n{h['content'][:1600]}" for h in corpus_hits)
    sop_text = json.dumps(internal_sops, ensure_ascii=False, indent=2) if internal_sops else "None matched directly."

    search_brief = ""
    grounding_sources: list[dict[str, str]] = []
    search_status = "ok"
    try:
        from google.genai import types

        client = _vertex_client()
        search_prompt = (
            f"Research accurate industrial CAD geometry, sub-assemblies, colors, proportions, and operator controls "
            f"(buttons, levers, gauges, valves, safety guards, hoses, switches and exact locations) for:\n"
            f"Equipment / Tool / Hazard Scene: {machine_name}\n"
            f"Focus Operation: {focus_action}\n"
            f"Context: {context_summary[:400]}\n\n"
            f"INTERNAL VEDANTA SOP PRIORITY (strictly obey these safety rules for hazards & operations):\n{sop_text}\n\n"
            f"Return a concise factual engineering spec covering:\n"
            f"1) Main structural chassis/frame & overall proportions\n"
            f"2) Key mechanical/safety sub-assemblies and colors\n"
            f"3) Exact buttons, switches, valves, gauges, or pins the operator touches and where each sits spatially."
        )
        resp = client.models.generate_content(
            model=MODEL_SEARCH,
            contents=search_prompt,
            config=types.GenerateContentConfig(
                tools=[types.Tool(google_search=types.GoogleSearch())],
                thinking_config=types.ThinkingConfig(thinking_budget=0),
                max_output_tokens=1536,
            ),
        )
        search_brief = (resp.text or "").strip()[:2400]
        grounding_sources = _extract_grounding_sources(resp)
    except Exception as exc:  # noqa: BLE001
        search_status = f"unavailable ({type(exc).__name__})"

    return {
        "internal_sops": internal_sops,
        "sop_text": sop_text,
        "corpus_text": corpus_text,
        "search_brief": search_brief,
        "grounding_sources": grounding_sources,
        "search_status": search_status,
    }


def _resolve_local_blueprint_file(blueprint_url: str, machine_name: str) -> tuple[bytes | None, str, str]:
    """Resolves a catalog, generated cache, or uploaded blueprint path to bytes + mime + public url."""
    candidates: list[tuple[Path, str]] = []
    clean_url = (blueprint_url or "").split("?", 1)[0].strip()
    if clean_url:
        name = Path(clean_url).name
        if "/kb2/media/hazards/" in clean_url or "/media/hazards/" in clean_url:
            candidates.append((V2_KB_DIR / "media" / "hazards" / name, clean_url))
        elif "/media/generated_cache/" in clean_url:
            candidates.append((GENERATED_CACHE_DIR / name, clean_url))
        elif "/media/sample/uploads/" in clean_url or "/uploads/" in clean_url:
            candidates.append((SAMPLE_MEDIA_DIR / "uploads" / name, clean_url))
        else:
            p = Path(clean_url)
            if p.is_absolute() and p.exists():
                candidates.append((p, clean_url))

    slug = re.sub(r"[^a-z0-9]+", "_", machine_name.lower()).strip("_")
    for pattern in (f"bp_{slug}.jpg", f"bp_{slug}.png"):
        candidates.append((V2_KB_DIR / "media" / "hazards" / pattern, f"/kb2/media/hazards/{pattern}"))

    for path, pub_url in candidates:
        if path.exists() and path.is_file():
            ext = path.suffix.lower()
            mime = "image/png" if ext == ".png" else ("image/webp" if ext == ".webp" else "image/jpeg")
            return path.read_bytes(), mime, pub_url
    return None, "", clean_url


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
    blueprint_url: str = "",
) -> dict[str, Any]:
    """Synthesizes a blueprint-matched CAD 3D mechanical assembly + button pointers using:
    1) Internal SOPs & enterprise corpus first (mandatory for hazards),
    2) Live Google Search grounding (`gemini-4-argon`),
    3) CAD Blueprint Image (`blueprint_url` or live `gemini-3.1-flash-image`),
    4) Multimodal Blueprint-to-3D CAD compilation (`gemini-4-carbon`).
    """
    slug = re.sub(r"[^a-z0-9]+", "_", f"{machine_name}_{focus_action}".lower()).strip("_")[:64]
    cache_key = f"v2cad_{slug}_{hashlib.sha1(f'{slug}|{blueprint_url}'.encode()).hexdigest()[:8]}"

    existing = get_cached_asset(cache_key)
    if existing and existing.get("payload", {}).get("parts") and len(existing["payload"]["parts"]) >= 6:
        return {
            "cache_key": cache_key,
            "reused_from_cache": True,
            "hit_count": existing["hit_count"],
            "scene": existing["payload"],
        }

    research = _research_equipment_with_sop_and_search(
        machine_name=machine_name,
        focus_action=focus_action,
        context_summary=context_summary,
    )

    bp_bytes, bp_mime, resolved_bp_url = _resolve_local_blueprint_file(blueprint_url, machine_name)
    bp_sources = list(research["grounding_sources"])
    if not bp_bytes:
        bp_gen = generate_dynamic_blueprint_sketch_on_demand(
            machine_name=machine_name,
            focus_action=focus_action,
            context_summary=context_summary,
            _prefetched_research=research,
        )
        resolved_bp_url = str(bp_gen.get("file_url") or resolved_bp_url or "")
        bp_bytes, bp_mime, resolved_bp_url = _resolve_local_blueprint_file(resolved_bp_url, machine_name)
        for src in bp_gen.get("grounding_sources") or []:
            if src not in bp_sources:
                bp_sources.append(src)

    scene_data: dict[str, Any] | None = None
    synth_error = ""
    try:
        from google.genai import types

        client = _vertex_client()
        cad_prompt = (
            "You are a principal industrial CAD & Three.js mechanical designer.\n"
            "Inspect the attached technical CAD blueprint diagram carefully and build a faithful, high-detail 3D CAD assembly "
            "whose frame silhouette, sub-assemblies, wheels/guards/booms, control panels, and exact buttons/valves/switches match the diagram!\n\n"
            f"TARGET MACHINE / TOOL / HAZARD: {machine_name}\n"
            f"PRIMARY FOCUS / OPERATION: {focus_action}\n"
            f"EXTRA CONTEXT: {context_summary[:400]}\n\n"
            f"INTERNAL VEDANTA SOPs (MANDATORY AUTHORITATIVE SAFETY STEPS FOR HAZARDS):\n{research['sop_text']}\n\n"
            f"OEM / LIVE GOOGLE SEARCH SPEC BRIEF:\n{research['search_brief'] or 'Use engineering blueprint anatomy directly.'}\n\n"
            f"SCATTERED CORPUS NOTES:\n{research['corpus_text'][:1600]}\n\n"
            "MODELING RULES:\n"
            "- Right-handed Y-up coordinate system, Y=0 is the floor plane, center assembly near X=0, Z=0 within roughly [-1.8..1.8].\n"
            "- Generate 18 to 35 distinct CAD parts. Use `edges: true` on structural boxes/frames for crisp technical CAD crease lines!\n"
            "- Choose the richest matching primitive per part:\n"
            "  * `box`: chassis, skids, cabinets, beams (size=[width_x, height_y, depth_z])\n"
            "  * `cylinder`: drums, tanks, collars, bores, pins (size=[r_top, r_bottom, height])\n"
            "  * `capsule`: handles, ergonomic grips, booms, pull-cords (size=[radius, length, 0])\n"
            "  * `cone`: hoppers, nozzles, cones, tips (size=[radius, height, 0])\n"
            "  * `torus`: rings, seals, collars, hose loops (size=[radius, tube_radius, 0])\n"
            "  * `spoked_wheel`: flywheels, pulley sheaves, handwheels, rollers (size=[outer_radius, thickness, spoke_count])\n"
            "  * `mesh_cage`: yellow wire-mesh safety guards, screen cages (size=[width_x, height_y, depth_z])\n"
            "  * `truss_beam`: open lattice booms, jib beams, conveyor frames (size=[length_x, height_y, depth_z])\n"
            "  * `tube_path`: continuous bent pipes, discharge hoses, electrical cables using `points: [[x,y,z], ...]` and `size: [tube_radius, 0, 0]`\n"
            "  * `hmi_panel`: crisp digital SCADA/torque OLED display (`screen_title`, `screen_lines` array of 2-3 short lines, size=[w, h, d])\n"
            "  * `dial_gauge`: industrial circular pressure/load gauge (`gauge_value` like '56 bar', size=[radius, depth, 0])\n"
            "  * `push_button`: raised bevelled circular E-Stop / Start / Horn button (size=[radius, height, 0])\n"
            "  * `rotary_switch`: lockout isolator / selector switch with crossbar handle (size=[radius, depth, 0])\n"
            "- ALSO define 3 to 5 interactive operator `steps`. EVERY step MUST reference the EXACT `id` of a part in `parts` via `target_part_id` "
            "and specify `pointer_dir` ('top' | 'front' | 'left' | 'right') so the 3D glowing pointer arrow aims directly at the button/valve/switch to press!\n"
            "- If INTERNAL VEDANTA SOPs matched, align `steps` instructions strictly with those verified SOP steps.\n\n"
            "Return ONLY valid JSON matching this schema:\n"
            "{\n"
            '  "title": "Equipment or Hazard · CAD 3D View",\n'
            '  "subtitle": "Key model & control summary",\n'
            '  "camera_pos": [3.0, 2.0, 3.3],\n'
            '  "camera_target": [0.0, 0.75, 0.0],\n'
            '  "steps": [\n'
            '    {"title": "1. Button / Check Name", "instruction": "Clear step telling which exact button/control to press or verify.", "target_part_id": "exact_part_id", "pointer_dir": "front"}\n'
            '  ],\n'
            '  "parts": [\n'
            '    {"id": "unique_snake_id", "label": "Part Label", "shape": "box", "pos": [0,0,0], "rot": [0,0,0], "size": [1,1,1], "color": "#1e293b", "metalness": 0.6, "roughness": 0.35, "edges": true, "is_highlight": false}\n'
            "  ]\n"
            "}"
        )

        contents: list[Any] = [cad_prompt]
        if bp_bytes:
            contents = [types.Part.from_bytes(data=bp_bytes, mime_type=bp_mime or "image/jpeg"), cad_prompt]

        last_exc: Exception | None = None
        for model_name in (MODEL_3D_ARCHITECT, MODEL_SEARCH):
            try:
                think_cfg = (
                    types.ThinkingConfig(thinking_level=types.ThinkingLevel.LOW)
                    if model_name == MODEL_3D_ARCHITECT
                    else types.ThinkingConfig(thinking_budget=0)
                )
                resp = client.models.generate_content(
                    model=model_name,
                    contents=contents,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        thinking_config=think_cfg,
                        max_output_tokens=8192,
                    ),
                )
                parsed = json.loads(resp.text or "{}")
                if isinstance(parsed.get("parts"), list) and len(parsed["parts"]) >= 6:
                    valid_ids = {str(p.get("id") or ""): idx for idx, p in enumerate(parsed["parts"]) if p.get("id")}
                    hi_id = next((str(p.get("id")) for p in parsed["parts"] if p.get("is_highlight")), None) or next(iter(valid_ids), "")
                    cleaned_steps = []
                    for st in (parsed.get("steps") or [])[:5]:
                        if not isinstance(st, dict):
                            continue
                        tpid = str(st.get("target_part_id") or "")
                        if tpid not in valid_ids:
                            tpid = hi_id
                        cleaned_steps.append({
                            "title": str(st.get("title") or "Step")[:60],
                            "instruction": str(st.get("instruction") or "")[:240],
                            "target_part_id": tpid,
                            "pointer_dir": str(st.get("pointer_dir") or "top") if st.get("pointer_dir") in ("top", "front", "left", "right") else "top",
                        })
                    parsed["steps"] = cleaned_steps
                    parsed["generated_by"] = f"blueprint_to_3d ({model_name} · live search + SOP grounded)"
                    parsed["blueprint_url"] = resolved_bp_url
                    parsed["grounding_sources"] = bp_sources
                    if research["internal_sops"]:
                        parsed["sop_reference"] = research["internal_sops"][0]["sop_id"]
                    else:
                        parsed.pop("sop_reference", None)
                    for part_ in parsed["parts"]:
                        part_.pop("instruction", None)
                    scene_data = parsed
                    break
            except Exception as exc:  # noqa: BLE001
                last_exc = exc
        if not scene_data and last_exc:
            synth_error = f"{type(last_exc).__name__}: {str(last_exc)[:120]}"
    except Exception as exc:  # noqa: BLE001
        synth_error = f"{type(exc).__name__}: {str(exc)[:120]}"

    if not scene_data:
        scene_data = {
            "title": f"{machine_name} · CAD Fallback",
            "subtitle": f"Focus: {focus_action}" + (f" · {synth_error}" if synth_error else ""),
            "camera_pos": [2.8, 1.8, 3.1],
            "camera_target": [0.0, 0.7, 0.0],
            "blueprint_url": resolved_bp_url,
            "grounding_sources": bp_sources,
            "generated_by": "procedural_fallback",
            "steps": [
                {
                    "title": f"1. Inspect {focus_action}",
                    "instruction": f"Locate highlighted control for {focus_action} and verify condition before starting.",
                    "target_part_id": "focus_control",
                    "pointer_dir": "top",
                }
            ],
            "parts": [
                {"id": "base_skid", "label": f"{machine_name} Base Skid", "shape": "box", "pos": [0, 0.08, 0], "rot": [0, 0, 0], "size": [1.5, 0.14, 1.0], "color": "#1e293b", "metalness": 0.65, "roughness": 0.4, "edges": True, "is_highlight": False},
                {"id": "main_body", "label": f"{machine_name} Housing", "shape": "box", "pos": [-0.15, 0.68, 0], "rot": [0, 0, 0], "size": [0.95, 1.0, 0.72], "color": "#475569", "metalness": 0.65, "roughness": 0.35, "edges": True, "is_highlight": False},
                {"id": "safety_guard", "label": "Yellow Safety Guard", "shape": "mesh_cage", "pos": [-0.15, 0.72, 0], "rot": [0, 0, 0], "size": [1.18, 1.06, 0.92], "color": "#eab308", "metalness": 0.4, "roughness": 0.4, "is_highlight": False},
                {"id": "control_hmi", "label": "Control Panel HMI", "shape": "hmi_panel", "pos": [0.65, 0.92, 0.25], "rot": [0, -0.35, 0], "size": [0.36, 0.26, 0.06], "color": "#0284c7", "screen_title": "CONTROL STATION", "screen_lines": [machine_name[:18], focus_action[:18], "READY"], "is_highlight": False},
                {"id": "focus_control", "label": focus_action, "shape": "push_button", "pos": [0.65, 0.62, 0.3], "rot": [1.57, 0, 0], "size": [0.075, 0.06, 0], "color": "#dc2626", "metalness": 0.2, "roughness": 0.35, "is_highlight": True},
            ],
        }

    saved = put_cached_asset(
        cache_key=cache_key,
        asset_id=machine_name[:40],
        action_intent=focus_action[:60],
        language="English",
        asset_type="dynamic_3d",
        file_url=resolved_bp_url,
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
    _prefetched_research: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Generates a crisp white-background 16:9 CAD Isometric Engineering Blueprint diagram
    using Gemini Image Generation (`gemini-3.1-flash-image`), grounded in SOPs & live Search.
    """
    slug = re.sub(r"[^a-z0-9]+", "_", f"bpimg_{machine_name}_{focus_action}".lower()).strip("_")[:60]
    cache_key = f"v2bp_{slug}_{hashlib.sha1(slug.encode()).hexdigest()[:8]}"

    existing = get_cached_asset(cache_key)
    if existing and existing.get("file_url"):
        return {
            "cache_key": cache_key,
            "reused_from_cache": True,
            "hit_count": existing["hit_count"],
            "file_url": existing["file_url"],
            **existing["payload"],
        }

    research = _prefetched_research or _research_equipment_with_sop_and_search(
        machine_name=machine_name,
        focus_action=focus_action,
        context_summary=context_summary,
    )

    title = f"{machine_name} · CAD Blueprint Diagram"
    caption = focus_action
    file_url = ""
    generated_by = MODEL_BLUEPRINT_IMAGE

    try:
        from google.genai import types

        client = _vertex_client()
        clean_name = machine_name.split("·")[0].strip()
        spec_hint = (research.get("search_brief") or "")[:900]
        prompt = (
            f"CRISP WHITE-BACKGROUND INDUSTRIAL CAD ISOMETRIC ENGINEERING DIAGRAM of a {clean_name} for mining / industrial operator guidance. "
            f"Specs & parts to depict accurately: {spec_hint or focus_action}. "
            "Clean black technical CAD outlines with subtle light grey mechanical shading and crisp safety accent highlights (red Emergency Stop / amber guards / green start). "
            f"Highlight '{focus_action}' with an unmistakable glowing orange callout ring + bold pointer arrow! "
            "Add 5 numbered engineering callout leader lines pointing to exact buttons, gauges, valves, guards, and drive assemblies, plus a clean centered title block. "
            "Pure white #FFFFFF studio paper background, 16:9 horizontal composition, zero blurry text or watermarks."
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
    except Exception as exc:  # noqa: BLE001
        generated_by = f"fallback ({type(exc).__name__})"

    payload = {
        "title": title,
        "caption": caption,
        "image_url": file_url,
        "generated_by": generated_by,
        "grounding_sources": research.get("grounding_sources") or [],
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
