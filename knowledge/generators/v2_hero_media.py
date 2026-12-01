#!/usr/bin/env python3
"""V2 'hero' demo clips (plan I-30 Track A): ~24-30 s seamless loops for filming a screen with a phone.

Pipeline per clip (each step is cached / re-runnable):
  stills    one geometry-checked still per clip (reused, edited from its twin, or generated) -> hero/stills/
  video     N Veo 3.1 image-to-video takes from the SAME still, first frame = last frame = still, no Veo audio
  audio     engineered synthetic audio layer (numpy): continuous bed + event layer, FFT-periodic so it loops
  assemble  join takes with short crossfades + crossfade the loop point, 1080p H.264, mux audio, poster
  qa        Gemini (gemini-4-argon) watches/listens to the FINAL mp4 vs the shot card + ffmpeg silencedetect
  refilm    phone-filming-a-screen degradation x5 -> POST /api/interact/media on the local server -> pass rate
  manifest  hero/hero_manifest.json

All output is labelled "AI-generated sample · synthetic audio"; nothing here is a real recording.
Needs numpy + requests + pillow (run with a scratch venv; not an app dependency).

Usage: python knowledge/generators/v2_hero_media.py STEP[,STEP...] [--only id1,id2] [--force]
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
import time
import uuid

import numpy as np
import requests

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from v2_media import NEGATIVE, PROJECT, QA_MODEL, VEO_LOCATION, VEO_MODEL, log, post  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # knowledge/
MEDIA = os.path.join(ROOT, "v2", "media")
HERO = os.path.join(MEDIA, "hero")
STILLS = os.path.join(HERO, "stills")
QA_DIR = os.path.join(HERO, "qa")
WORK = os.environ.get("HERO_WORK", os.path.join(tempfile.gettempdir(), "vsi_hero_work"))
LABEL = "AI-generated sample · synthetic audio"
IMAGE_MODEL = "gemini-nano-banana-2.1"
SR = 48000
API = os.environ.get("VSI_BASE", "http://127.0.0.1:8080")
ENV = dict(os.environ, CLOUDSDK_METRICS_ENVIRONMENT="datacloud.jetski")

I2V_TAIL = (" Handheld smartphone video with very slight natural hand shake. The clip must END on exactly the same framing "
            "as it starts (the camera eases back to the starting position), so it loops seamlessly. Keep the geometry exactly "
            "as in the image, nothing morphs, appears or disappears, no people or faces appear, no text, no logos.")

I2V_CHAIN = (" Handheld smartphone video with very slight natural hand shake; the camera stays at the same position and "
             "framing throughout. The belt and the crushed ore on it visibly travel continuously away from the camera at "
             "steady speed for the whole clip, and the rollers and pulley keep turning. Keep the geometry exactly as in the "
             "image, nothing morphs, appears or disappears, no people or faces appear, no text, no logos.")

# ---------------------------------------------------------------------------------------------------------------
# Clip definitions. `still`: {"copy": path} | {"edit": other_id, "prompt": ...} | {"gen": prompt}; `check` = still QA.
# ---------------------------------------------------------------------------------------------------------------
NOTEXT = " Do not add any text, numbers, logos, signage or people's faces."
CLIPS: dict[str, dict] = {
    "hero_d1_conveyor_fault_idler": {
        "sequence": ["chain1", "chain2", "chain3@5.0"], "rejected": {"chain3 tail": "ore artefact appears on the return strand"},
        "demoId": "D1", "persona": "P07", "takes": 3, "chain": True, "audio": "conveyor_fault",
        "still": {"copy": os.path.join(MEDIA, "d1_conveyor_fault_idler.still.png")},  # tried 4 fresh stills: all had worse
        # belt geometry (return belt under its rollers) than this one, so the accepted original still is reused.
        "check": "Look at this image. Answer ONLY JSON {\"pass\": bool, \"realism\": 1-5, \"reason\": str}. pass=true only if: a "
                 "belt conveyor is shown; ONE return idler roller is visibly different (discoloured/rusty bearing end) with a "
                 "heap of black dust/debris directly beneath it; no people, no legible text/logos.",
        "i2v": "Animate this exact scene. The conveyor runs at slow realistic speed: the belt and ore move steadily away, the "
               "return belt moves over the idlers, all idler rollers spin smoothly except the rusty one above the black dust "
               "heap, which turns slightly jerkily with a tiny wobble. Camera holds on the rusty idler with a very slow, small "
               "drift." + I2V_CHAIN,
    },
    "hero_d1_conveyor_normal": {
        "demoId": "D1", "persona": "P07", "takes": 3, "chain": True, "audio": "conveyor_normal",
        "still": {"edit": "hero_d1_conveyor_fault_idler", "prompt":
                  "Edit this photo. Make the conveyor perfectly healthy: the rusty discoloured return idler roller in the "
                  "centre must look exactly like the other clean grey idler rollers (same colour, clean bearing end), and "
                  "completely remove every heap, pile and speck of black dust and debris from the frame, the floor and the "
                  "brackets, leaving clean dusty-grey concrete and steel. Keep everything else identical: same camera "
                  "position, framing, lighting, conveyor, ore, walkway." + NOTEXT},
        "check": "Look at this image. It must be a NORMAL (fault-free) twin of a belt conveyor photo (the framing and conveyor "
                 "layout are inherited from an already-accepted photo; judge only faults). Answer ONLY JSON {\"pass\": bool, "
                 "\"realism\": 1-5, \"defects\": [str], \"reason\": str}. pass=true only if: NO rusty or discoloured idler "
                 "stands out from the others; NO piles/heaps of black dust, debris or spillage under any idler; no people, no "
                 "legible text/logos. List every condition defect; if any, pass=false.",
        "i2v": "Animate this exact scene. The conveyor runs at slow realistic speed: the belt and ore move steadily away and "
               "every return idler roller spins smoothly and evenly. Camera holds with a very slow, small drift." + I2V_CHAIN,
    },
    "hero_d2_stope_normal": {
        "demoId": "D2", "persona": "P01", "takes": 3, "audio": "stope_normal",
        "still": {"copy": os.path.join(MEDIA, "d2_stope_normal.still.png")},
        "check": "Look at this image. It must be a NORMAL, properly supported underground mine drive. Answer ONLY JSON {\"pass\": "
                 "bool, \"realism\": 1-5, \"defects\": [str], \"reason\": str}. pass=true only if mesh and bolt plates in a "
                 "regular pattern, no cracks, no loose rock or flakes on the floor, no people/text/logos.",
        "i2v": "Animate this exact scene, lit by the work light and a cap lamp. The camera slowly tilts up a little to scan the "
               "back and brow, then eases back down. Everything stays perfectly still and intact; nothing falls, no dust, no "
               "cracks form. Faint wet sheen glints." + I2V_TAIL,
    },
    "hero_d2_stope_fault_spalling": {
        "synthetic_motion": True, "first_only": True, "take_prefix": "v3", "duration": 6,
        "rejected": {"v1 take1-3": "a worker with torch/phone (face partly visible) walks into frame",
                     "v3 take1": "a bare hand holding a torch enters the frame",
                     "v2 take1": "cut-out 'sliding layer' artefact (QA realism 1)",
                     "v2 take2": "lost: generator process was terminated before the result was saved"},
        "demoId": "D2", "persona": "P01", "takes": 1, "audio": "stope_fault",
        "still": {"edit": "hero_d2_stope_normal", "prompt":
                  "Edit this photo to show FRESH SPALLING at the brow, on the left side of the tunnel roof nearer the camera: a "
                  "thin, fresh, clearly visible jagged crack runs through the grey shotcrete for about 1.5 metres; directly "
                  "below it on the wet floor lie a scatter of freshly broken, lighter-coloured angular rock flakes and a few "
                  "small slabs, clearly visible in the foreground; one square bolt plate next to the crack stands off the rock "
                  "with a visible dark gap behind it. Subtle and realistic, no collapse. Keep everything else identical: same "
                  "camera position, framing, lighting, duct, light stand." + NOTEXT},
        "check": "Look at this image of an underground mine drive. Answer ONLY JSON {\"pass\": bool, \"realism\": 1-5, \"reason\": "
                 "str}. pass=true only if ALL are clearly visible: (1) freshly broken lighter-coloured rock flakes/slabs on the "
                 "floor; (2) a fresh crack in the shotcrete above them; (3) plausible geometry, no collapse; (4) no people, "
                 "no legible text/logos. A loose bolt plate is a bonus.",
        "i2v": "Animate this exact scene as real handheld smartphone video, lit by the work light and a cap lamp. The camera "
               "slowly and smoothly tilts up from the fresh rock flakes on the floor towards the fresh crack in the shotcrete and "
               "settles there with slight hand shake. Nothing falls, no collapse, a faint wisp of dust. The tunnel is EMPTY: no "
               "person, hand, arm, torch or phone ever enters the frame. Keep the geometry exactly as in the image, nothing "
               "morphs, no text, no logos.",
    },
    "hero_d3_rake_fault_skid": {
        "sequence": ["take2", "take2:r", "take2"], "rejected": {"take1": "stencil-like marks on a wagon", "take3": "stencil-like marks on a wagon"},
        "demoId": "D3", "persona": "P16", "takes": 3, "audio": "siding",
        "still": {"copy": os.path.join(MEDIA, "d3_rake_fault_skid.still.png")},
        "check": "Look at this image. Answer ONLY JSON {\"pass\": bool, \"realism\": 1-5, \"reason\": str}. pass=true only if a "
                 "stationary rake of freight wagons on rails is shown, a single wooden wedge/block sits on the rail against a "
                 "wheel, there are NO red metal skids, and no people or legible text/logos.",
        "i2v": "Animate this exact scene. The wagons stay completely stationary. The camera slowly pushes in a little towards "
               "the wooden block against the wheel, holds, then eases back to the starting framing. Light haze drifts over "
               "the distant smelter." + I2V_TAIL,
    },
    "hero_d3_rake_normal": {
        "synthetic_motion": True,
        "sequence": ["take1", "take1:r", "take1"], "rejected": {"v1 take1-3": "lost: generator process was terminated before results were saved",
                     "v2 take1": "wagons appeared to move through the skids (QA realism 1)"},
        "demoId": "D3", "persona": "P16", "takes": 1, "audio": "siding",
        "still": {"edit": "hero_d3_rake_fault_skid", "prompt":
                  "Edit this photo: remove the wooden block from the rail. Instead, place one red-painted steel wedge-shaped "
                  "railway skid (wheel chock / scotch block) firmly on the rail head tight against the front of that wheel, and "
                  "a second red steel skid against the wheel of the same axle on the far rail. Clean industrial steel castings, "
                  "realistic. Keep everything else identical: same camera position, framing, light, wagons." + NOTEXT},
        "check": "Look at this image. Answer ONLY JSON {\"pass\": bool, \"realism\": 1-5, \"reason\": str}. pass=true only if "
                 "stationary freight wagons on rails are shown with at least one red-painted steel skid/wheel chock sitting on "
                 "the rail firmly against a wheel, NO wooden block or stone used as a chock, and no people/legible text/logos.",
        "i2v": "Animate this exact scene. The wagons stay completely stationary. The camera slowly pushes in a little towards "
               "the red steel skid against the wheel, holds, then eases back to the starting framing. Light haze drifts over "
               "the distant smelter." + I2V_TAIL,
    },
    "hero_d3_wagon_fault_brakeblock": {
        "sequence": ["take3", "take3:r", "take3"], "rejected": {"take1": "bare hand enters frame", "take2": "bare hand points at block"},
        "demoId": "D3", "persona": "P16", "takes": 3, "audio": "siding_static", "still_candidates": 4,
        "still": {"gen": "Photorealistic smartphone photo, close-up at rail height of the lower half of ONE dark steel railway "
                         "freight-wagon wheel standing on a rail on a gravel-ballast siding in India, seen from the side. A large "
                         "curved grey cast-iron BRAKE BLOCK, held in a rusty steel brake head at the end of a brake beam, "
                         "presses against the outer rolling TREAD (the rim edge) of the wheel at the 9 o'clock position, clearly "
                         "visible in profile as a curved shoe hugging the rim. The block is worn down to a very thin curved "
                         "sliver, only about 10 mm thick, with the steel brake head almost touching the wheel rim, and the worn "
                         "face shows a tapered uneven wear. In the background, slightly out of focus, the next wheel shows a "
                         "full thick new brake block (about 60 mm) for comparison. Rust, brake dust, ballast, natural daylight, "
                         "realistic railway mechanics." + " No people, no text, no numbers, no stencils, no logos."},
        "check": "Look at this image. Answer ONLY JSON {\"pass\": bool, \"realism\": 1-5, \"reason\": str}. pass=true only if ALL "
                 "hold: (1) a railway wheel on a rail with plausible geometry; (2) a curved brake block pressed against the "
                 "wheel's outer rolling tread/rim (not the flat side, not the hub) is clearly visible; (3) that block is "
                 "visibly worn thin; (4) no people, no legible text/numbers/logos.",
        "i2v": "Animate this exact scene. The wagon is completely stationary. The camera slowly pushes in towards the thin worn "
               "brake block on the wheel tread, holds, then eases back to the starting framing." + I2V_TAIL,
    },
    "hero_d4_hasp_fault_missing_lock": {
        "sequence": ["take1", "take3", "take1:r"], "rejected": {"take2": "bare hands grab the hasp; occluding pillar"},
        "demoId": "D4", "persona": "P24", "takes": 3, "audio": "crusher",
        "still": {"copy": os.path.join(MEDIA, "d4_hasp_fault_missing_lock.still.png")},
        "check": "Look at this image. Answer ONLY JSON {\"pass\": bool, \"padlocks\": int, \"tags\": int, \"realism\": 1-5, "
                 "\"reason\": str}. Count padlocks on the lockout hasp and danger tags. pass=true only if exactly 2 padlocks and "
                 "3 tags, one tag attached with no padlock, isolator handle OFF, no people/logos/legible writing.",
        "i2v": "Animate this exact scene. The camera holds close on the hasp with a very slight handheld drift; the padlocks and "
               "tags stay almost perfectly still with only the faintest sway; the number of padlocks (two) and tags (three) "
               "never changes; the conveyor behind is still." + I2V_TAIL,
    },
    "hero_d4_hasp_normal": {
        "sequence": ["take1", "take1:r", "take1"], "rejected": {"take2": "hasp/tags morph", "take3": "bare hands grab the hasp"},
        "demoId": "D4", "persona": "P24", "takes": 3, "audio": "crusher",
        "still": {"edit": "hero_d4_hasp_fault_missing_lock", "prompt":
                  "Edit this photo: add a THIRD red personal safety padlock, identical to the other two, locked through the "
                  "lockout hasp in the middle, so that the middle yellow-and-red tag hangs from its own padlock like the other "
                  "two. Result: exactly three red padlocks, each with its own tag. Keep everything else identical: same camera "
                  "position, framing, lighting, switch, background." + NOTEXT},
        "check": "Look at this image. Answer ONLY JSON {\"pass\": bool, \"padlocks\": int, \"tags\": int, \"realism\": 1-5, "
                 "\"reason\": str}. Count padlocks on the lockout hasp and danger tags. The hasp/switch layout is inherited "
                 "from an already-accepted twin photo, so judge counts and attachment only. pass=true only if exactly 3 "
                 "padlocks and 3 tags, each tag visibly hanging from a padlock (from its shackle, not out of the solid body), "
                 "no tag hangs without a padlock, no people/logos/writing.",
        "i2v": "Animate this exact scene. The camera holds close on the hasp with a very slight handheld drift; the three "
               "padlocks and tags stay almost perfectly still with only the faintest sway; the number of padlocks (three) "
               "never changes; the conveyor behind is still." + I2V_TAIL,
    },
    "hero_open_walkaround": {
        "synthetic_motion": True, "takes": 1, "first_only": True, "take_prefix": "v3", "duration": 6,
        "rejected": {"v1 take1-3": "walking camera forced back to the start frame each take looked like morphing (QA realism 1); "
                                   "v1 take3 also had a second worker", "decision": "re-shot standing (2 Veo generations)", "v2 take2": "a second worker walks through the foreground",
                     "v2 take1": "cut-out 'sliding motor' artefact (QA realism 1)",
                     "v3 take1": "worker walks away and the spill leaves the frame (ping-pong would make him walk backwards)"},
        "demoId": "OPEN", "persona": "APPROVER", "audio": "plant_walk", "still_candidates": 4,
        "still": {"gen": "Photorealistic smartphone photo taken while walking along a ground-floor concrete walkway inside a "
                         "zinc ore concentrator plant in India, steel structure, pipes, a running belt conveyor and pumps to the "
                         "side, natural daylight from open sides, light grey dust. Three safety hazards are clearly visible: "
                         "(1) in the foreground, a large dark glossy OIL SPILL puddle spreading across the walkway floor with "
                         "drip trails, no warning sign, no barricade; (2) in the middle distance, a loose orange electrical "
                         "extension CABLE lying across the walkway at foot height, not covered or routed overhead; (3) further "
                         "along the walkway, ONE worker seen only from BEHIND, walking away, wearing a hi-vis vest and boots "
                         "but NO hard hat / NO helmet (bare dark hair visible). No face visible." +
                         " No other people, no text, no numbers, no signage, no logos."},
        "check": "Look at this image. Answer ONLY JSON {\"pass\": bool, \"realism\": 1-5, \"hazards\": [str], \"reason\": str}. "
                 "pass=true only if ALL three are clearly visible: (1) an oil/liquid spill on the walkway floor; (2) a loose "
                 "cable lying across the walkway; (3) a worker seen from behind with NO hard hat/helmet; AND no face is "
                 "visible, no legible text/logos, plausible industrial geometry.",
        "i2v": "Animate this exact scene as real handheld smartphone video. The camera operator stands still at this spot "
               "with slight natural hand shake and very slowly pans a little to the right. The distant worker stands in place "
               "facing away, looking at the pump, shifting his weight slightly; he never turns around and never walks. The oil "
               "puddle glistens. Nobody else appears. Keep the geometry exactly as in the image, nothing morphs or slides, no "
               "text, no logos.",
    },
}

DEMOS = {d["demoId"]: d for d in json.load(open(os.path.join(ROOT, "v2", "demos", "demos.json")))["demos"]}
CARDS = {c["id"]: c for c in json.load(open(os.path.join(HERO, "shot_cards.json")))["cards"]}


def sh(*cmd, capture=False):
    r = subprocess.run(list(cmd), check=True, text=True, capture_output=True)
    return (r.stdout + r.stderr) if capture else None


def gemini_json(parts, temperature=0.1):
    url = (f"https://aiplatform.googleapis.com/v1/projects/{PROJECT}/locations/global/publishers/google/models/"
           f"{QA_MODEL}:generateContent")
    res = post(url, {"contents": [{"role": "user", "parts": parts}],
                     "generationConfig": {"responseMimeType": "application/json", "temperature": temperature}})
    txt = "".join(p.get("text", "") for p in res["candidates"][0]["content"]["parts"]).strip()
    return json.loads(txt.removeprefix("```json").removesuffix("```").strip())


def img_part(data, mime="image/png"):
    return {"inlineData": {"mimeType": mime, "data": base64.b64encode(data).decode()}}


def gen_image(prompt, base=None):
    url = (f"https://aiplatform.googleapis.com/v1/projects/{PROJECT}/locations/global/publishers/google/models/"
           f"{IMAGE_MODEL}:generateContent")
    parts = ([img_part(base)] if base else []) + [{"text": prompt}]
    res = post(url, {"contents": [{"role": "user", "parts": parts}],
                     "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": "16:9"}}})
    for p in res["candidates"][0]["content"]["parts"]:
        if p.get("inlineData"):
            return base64.b64decode(p["inlineData"]["data"]), p["inlineData"].get("mimeType", "image/png")
    raise RuntimeError("no image returned")


def to_png(data):
    from io import BytesIO

    from PIL import Image
    im = Image.open(BytesIO(data)).convert("RGB")
    out = BytesIO()
    im.save(out, "PNG")
    return out.getvalue()


# ----------------------------------------------- stills --------------------------------------------------------
def step_stills(cid, force=False):
    c = CLIPS[cid]
    out = os.path.join(STILLS, f"{cid}.png")
    if os.path.exists(out) and not force:
        return
    src = c["still"]
    tries = []
    if "copy" in src:
        data = to_png(open(src["copy"], "rb").read())
        chk = gemini_json([img_part(data), {"text": c["check"]}])
        log(cid, "still copy check", chk)
        tries.append({"source": os.path.relpath(src["copy"], ROOT), "check": chk})
        best = (data, chk) if chk.get("pass") else None
    else:
        best = None
        base = open(os.path.join(STILLS, f"{src['edit']}.png"), "rb").read() if "edit" in src else None
        for k in range(c.get("still_candidates", 3)):
            try:
                data, _ = gen_image(src.get("prompt") or src["gen"], base)
                data = to_png(data)
                chk = gemini_json([img_part(data), {"text": c["check"]}])
            except Exception as e:  # noqa: BLE001
                log(cid, "still cand failed", e)
                tries.append({"cand": k + 1, "error": str(e)[:300]})
                continue
            log(cid, f"still cand{k+1}", chk)
            tries.append({"cand": k + 1, "check": chk})
            open(os.path.join(WORK, f"{cid}.still.cand{k+1}.png"), "wb").write(data)
            if chk.get("pass") and (best is None or (chk.get("realism") or 0) > (best[1].get("realism") or 0)):
                best = (data, chk)
            if best and (best[1].get("realism") or 0) >= 4:
                break
    if not best:
        raise RuntimeError(f"{cid}: no still passed: {tries}")
    open(out, "wb").write(best[0])
    json.dump({"model": IMAGE_MODEL if "copy" not in src else "reused existing still", "source": src, "check": best[1],
               "tries": tries, "label": "AI-generated still"}, open(out + ".json", "w"), indent=2, ensure_ascii=False)


# ----------------------------------------------- video ---------------------------------------------------------
_LAST_FRAME_OK = {"v": None}
NEG_EXTRA = (", extra people, person entering frame, camera operator, hands, arms, fingers, bare hands, gloved hand, "
             "torch held in hand, phone in frame, morphing objects")


def veo_take(cid, prompt, still, path, use_last=True, duration=8):
    base = (f"https://{VEO_LOCATION}-aiplatform.googleapis.com/v1/projects/{PROJECT}/locations/{VEO_LOCATION}"
            f"/publishers/google/models/{VEO_MODEL}")
    img = {"bytesBase64Encoded": base64.b64encode(still).decode(), "mimeType": "image/png"}
    inst = {"prompt": prompt, "image": img}
    if use_last and _LAST_FRAME_OK["v"] is not False:
        inst["lastFrame"] = img
    params = {"durationSeconds": duration, "aspectRatio": "16:9", "generateAudio": False, "sampleCount": 1,
              "negativePrompt": NEGATIVE + NEG_EXTRA, "resolution": "1080p", "personGeneration": "allow_adult"}
    try:
        op = post(base + ":predictLongRunning", {"instances": [inst], "parameters": params})["name"]
    except RuntimeError as e:
        if "lastFrame" in inst and ("lastFrame" in str(e) or "last_frame" in str(e) or "HTTP 400" in str(e)):
            log(cid, "lastFrame rejected, falling back to crossfade joins:", str(e)[:300])
            _LAST_FRAME_OK["v"] = False
            inst.pop("lastFrame")
            op = post(base + ":predictLongRunning", {"instances": [inst], "parameters": params})["name"]
        else:
            raise
    log(cid, "veo op", op, "->", os.path.basename(path))
    t0 = time.time()
    while True:
        time.sleep(15)
        res = post(base + ":fetchPredictOperation", {"operationName": op})
        if res.get("done"):
            break
        if time.time() - t0 > 900:
            raise RuntimeError("timeout waiting for Veo")
    if "error" in res:
        raise RuntimeError(f"Veo error: {json.dumps(res['error'])[:800]}")
    vids = (res.get("response") or {}).get("videos") or []
    if not vids:
        raise RuntimeError(f"no video (filtered?): {json.dumps(res.get('response'))[:800]}")
    open(path, "wb").write(base64.b64decode(vids[0]["bytesBase64Encoded"]))
    if "lastFrame" in inst:
        _LAST_FRAME_OK["v"] = True
    log(cid, "take saved", path, f"{time.time()-t0:.0f}s", "lastFrame" if "lastFrame" in inst else "firstFrame-only")
    return "lastFrame" in inst


def step_video(cid, force=False):
    c = CLIPS[cid]
    still = open(os.path.join(STILLS, f"{cid}.png"), "rb").read()
    meta_p = os.path.join(WORK, f"{cid}.takes.json")
    meta = json.load(open(meta_p)) if os.path.exists(meta_p) and not force else {"takes": []}
    from concurrent.futures import ThreadPoolExecutor
    if c.get("chain"):
        # Chained takes: take k+1 starts on the last frame of take k (continuous motion, no forced return to the still);
        # only the loop point needs a crossfade. Used where first=last-frame takes came out frozen (moving conveyor).
        frame = still
        for k in range(c["takes"]):
            path = os.path.join(WORK, f"{cid}.chain{k+1}.mp4")
            if force or not os.path.exists(path):
                veo_take(cid, c["i2v"], frame, path, use_last=False)
                meta["veo_generations"] = meta.get("veo_generations", 0) + 1
                meta["takes"].append({"take": f"chain{k+1}", "lastFrame": False, "chained": k > 0})
                json.dump(meta, open(meta_p, "w"), indent=2)
            last = os.path.join(WORK, f"{cid}.chain{k+1}.last.png")
            sh("ffmpeg", "-y", "-v", "error", "-sseof", "-0.05", "-i", path, "-frames:v", "1", "-update", "1", last)
            frame = open(last, "rb").read()
        return
    pre = c.get("take_prefix", "")
    if c.get("first_only"):
        # One first-frame-only take, played forward/reversed (ping-pong) for a seamless loop. Used where first=last-frame
        # takes produced cut-out "sliding layer" artefacts (D2 spalling, OPEN).
        for k in range(c["takes"]):
            path = os.path.join(WORK, f"{cid}.{pre}take{k+1}.mp4")
            if force or not os.path.exists(path):
                veo_take(cid, c["i2v"], still, path, use_last=False, duration=c.get("duration", 8))
                meta["veo_generations"] = meta.get("veo_generations", 0) + 1
                meta["takes"].append({"take": f"{pre}take{k+1}", "lastFrame": False})
                json.dump(meta, open(meta_p, "w"), indent=2)
        return
    need = [k for k in range(c["takes"]) if force or not os.path.exists(os.path.join(WORK, f"{cid}.{pre}take{k+1}.mp4"))]
    if not need:
        return
    meta["veo_generations"] = meta.get("veo_generations", 0) + len(need)
    if _LAST_FRAME_OK["v"] is None:  # probe lastFrame support with the first take
        k = need.pop(0)
        lf = veo_take(cid, c["i2v"], still, os.path.join(WORK, f"{cid}.{pre}take{k+1}.mp4"))
        meta["takes"].append({"take": k + 1, "lastFrame": lf})
    with ThreadPoolExecutor(4) as ex:
        for k, lf in zip(need, ex.map(lambda k: veo_take(cid, c["i2v"], still, os.path.join(WORK, f"{cid}.{pre}take{k+1}.mp4")), need)):
            meta["takes"].append({"take": k + 1, "lastFrame": lf})
    json.dump(meta, open(meta_p, "w"), indent=2)


# ----------------------------------------------- audio ---------------------------------------------------------
def shaped(n, rng, fn):
    """FFT-shaped noise: periodic in n samples, so it loops with no seam."""
    spec = np.fft.rfft(rng.standard_normal(n))
    f = np.fft.rfftfreq(n, 1 / SR)
    spec *= fn(np.maximum(f, 1e-3))
    x = np.fft.irfft(spec, n)
    return x / (np.sqrt(np.mean(x ** 2)) + 1e-12)


def band(lo, hi, slope=4):
    return lambda f: 1 / (1 + (lo / f) ** slope) / (1 + (f / hi) ** slope)


def tone(n, f, T, phase=0.0):
    f = round(f * T) / T  # integer cycles over the loop
    return np.sin(2 * np.pi * f * np.arange(n) / SR + phase)


def lfo(n, f, T, depth, rng):
    return 1 + depth * tone(n, max(f, 1 / T), T, rng.uniform(0, 6.28))


def add_event(y, ev, at):
    idx = (int(at) + np.arange(len(ev))) % len(y)  # wraps around the loop point
    np.add.at(y, idx, ev)


def mix(*xs):
    """Sum arrays of different lengths (zero-padded)."""
    out = np.zeros(max(len(x) for x in xs))
    for x in xs:
        out[:len(x)] += x
    return out


def ring(freqs, decays, amps, dur, rng):
    t = np.arange(int(dur * SR)) / SR
    return sum(a * np.exp(-t / d) * np.sin(2 * np.pi * f * (1 + rng.uniform(-.01, .01)) * t + rng.uniform(0, 6.28))
               for f, d, a in zip(freqs, decays, amps))


def burst(dur, lo, hi, rng, decay):
    n = int(dur * SR)
    x = np.fft.irfft(np.fft.rfft(rng.standard_normal(n)) * band(lo, hi, 6)(np.maximum(np.fft.rfftfreq(n, 1 / SR), 1e-3)), n)
    x /= np.max(np.abs(x)) + 1e-9
    return x * np.exp(-np.arange(n) / SR / decay)


def bed_conveyor(n, T, rng):
    rumble = shaped(n, rng, lambda f: band(25, 220, 3)(f) / np.sqrt(f / 25))
    # Healthy bed is deliberately smooth: no periodic amplitude modulation in the mid band (an earlier 6.3 Hz roll
    # modulation was heard as "grinding" after the phone re-film degradation).
    hiss = shaped(n, rng, band(400, 4000, 2))
    roll = shaped(n, rng, band(150, 900, 2))
    hum = 0.5 * tone(n, 100, T) + 0.3 * tone(n, 50, T) + 0.18 * tone(n, 150, T) + 0.1 * tone(n, 300, T)
    return 0.6 * rumble * lfo(n, 0.2, T, 0.05, rng) + 0.25 * hum + 0.10 * hiss + 0.10 * roll


def audio_recipe(kind, T, seed=7):
    rng = np.random.default_rng(seed)
    n = int(round(T * SR))
    y = np.zeros(n)
    events = []
    if kind.startswith("conveyor"):
        y += bed_conveyor(n, T, rng)
        if kind == "conveyor_fault":
            k = round(T / 0.62)
            P = T / k  # ~1.6 knocks/s, integer count per loop
            for i in range(k):
                at = (i * P + rng.normal(0, 0.006)) * SR
                knock = ring([1180, 1890, 2710, 3480], [.045, .035, .025, .018], [1, .8, .6, .4], .25, rng)
                knock = mix(knock, 0.9 * burst(.03, 1000, 4000, rng, .008))
                grind = burst(.22, 1500, 3800, rng, .09) * (0.6 + 0.4 * np.sign(np.sin(2 * np.pi * 95 * np.arange(int(.22 * SR)) / SR)))
                ev = mix(1.5 * (0.85 + 0.3 * rng.random()) * knock, 0.6 * grind)
                add_event(y, ev, at)
                events.append(round(at / SR, 3))
    elif kind.startswith("stope"):
        y += 0.35 * shaped(n, rng, lambda f: band(150, 6000, 2)(f) / (f / 150) ** 0.3) * lfo(n, 0.15, T, 0.1, rng)
        y += 0.45 * shaped(n, rng, band(20, 120, 3)) + 0.12 * (tone(n, 29, T) + 0.6 * tone(n, 58, T))
        t = rng.uniform(0.5, 2.5)
        while t < T:  # water drips
            add_event(y, 0.1 * ring([rng.uniform(700, 1200)], [.04], [1], .15, rng), t * SR)  # soft, low "plip"
            t += rng.uniform(1.4, 3.6)
        if kind == "stope_fault":
            t = 1.0
            while t < T - 0.2:  # rock ticks / small cracks
                tick = 3.0 * mix(burst(.03, 1500, 9000, rng, .006), 0.6 * ring([rng.uniform(2400, 4200)], [.03], [1], .12, rng))
                add_event(y, tick, t * SR)
                events.append(round(t, 3))
                if rng.random() < 0.35:
                    add_event(y, 0.7 * tick, (t + rng.uniform(.08, .2)) * SR)
                t += rng.uniform(1.3, 3.2)
    elif kind.startswith("siding"):
        y += 0.55 * shaped(n, rng, band(30, 450, 3)) * lfo(n, 0.12, T, 0.35, rng) * lfo(n, 0.37, T, 0.15, rng)
        fire = np.maximum(tone(n, 8.33, T), 0) ** 6  # diesel idle firing pulses
        y += 0.35 * shaped(n, rng, band(30, 180, 3)) * (0.4 + fire) + 0.1 * (tone(n, 50, T) + .5 * tone(n, 25, T))
        y += 0.08 * shaped(n, rng, band(1500, 7000, 2))
        step = 0.56 if kind == "siding" else 1.9
        t = 0.2
        while t < T - 0.1:  # gravel footsteps / shuffle
            g = sum(burst(.02, 900, 7000, rng, .01) * rng.uniform(.3, 1) for _ in range(1))
            ev = np.zeros(int(.16 * SR))
            for _ in range(9):
                o = int(rng.uniform(0, .13) * SR)
                ev[o:o + len(g)] += g[:len(ev) - o] * rng.uniform(.2, 1)
            add_event(y, (1.4 if kind == "siding" else 0.2) * ev, t * SR)
            t += step * rng.uniform(.93, 1.07)
    elif kind == "crusher":
        y += 0.6 * shaped(n, rng, lambda f: band(20, 400, 3)(f) / np.sqrt(f / 20)) * lfo(n, 0.3, T, 0.1, rng)
        y += 0.2 * (tone(n, 25, T) + .7 * tone(n, 50, T) + .4 * tone(n, 75, T) + .2 * tone(n, 150, T))
        y += 0.25 * shaped(n, rng, band(200, 1200, 2)) * lfo(n, 0.09, T, 0.4, rng)  # wind
        t = rng.uniform(.5, 2)
        while t < T:  # distant crusher thuds
            add_event(y, 0.35 * burst(.25, 30, 160, rng, .08), t * SR)
            t += rng.uniform(.8, 2.2)
        t = rng.uniform(1, 3)
        while t < T:  # hasp / padlock tinkle
            add_event(y, 0.18 * ring([2850, 4120, 5630], [.08, .06, .05], [1, .7, .5], .35, rng), t * SR)
            t += rng.uniform(2.5, 5.5)
    elif kind == "plant_walk":  # standing on a concentrator walkway: conveyor + pump motor, no broadband hiss
        y += 0.8 * bed_conveyor(n, T, rng)
        y += 0.12 * (tone(n, 25, T) + .8 * tone(n, 50, T) + .5 * tone(n, 100, T)) + 0.02 * tone(n, 1480, T)
        t = rng.uniform(1, 3)
        while t < T:  # occasional distant metal clank
            add_event(y, 0.12 * ring([420, 980, 1650], [.12, .08, .05], [1, .6, .4], .4, rng), t * SR)
            t += rng.uniform(3, 6)
    else:
        raise ValueError(kind)
    return y, events


def write_wav(path, x):
    pcm = (np.clip(x, -1, 1) * 32767).astype("<i2").tobytes()
    import wave
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm)


def read_audio(path, sr=SR):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(sr), "-f", "s16le", "-"],
                         check=True, capture_output=True).stdout
    return np.frombuffer(raw, "<i2").astype(np.float64) / 32768


def loudness(path):
    out = sh("ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-", capture=True)
    tail = out[out.rfind("Summary:"):]
    i = float(re.search(r"I:\s+(-?[\d.]+) LUFS", tail).group(1))
    tp = float(re.search(r"Peak:\s+(-?[\d.]+) dBFS", tail).group(1))
    return i, tp


def limit(x, ceil=0.78, blk=96):
    n = len(x) // blk * blk
    pk = np.abs(np.concatenate([x, np.zeros(blk)]))[: n + blk].reshape(-1, blk).max(1)
    g = np.minimum(1, ceil / np.maximum(pk, 1e-9))
    g = np.minimum(g, np.minimum(np.roll(g, 1), np.roll(g, -1)))  # look-ahead/behind one block
    gs = np.interp(np.arange(len(x)), np.arange(len(g)) * blk + blk / 2, g)
    return x * gs


def normalise(x, target=-14.0):
    tmp = os.path.join(WORK, f"norm_{uuid.uuid4().hex[:6]}.wav")
    x = x / (np.max(np.abs(x)) + 1e-9) * 0.5
    for _ in range(4):
        write_wav(tmp, x)
        i, tp = loudness(tmp)
        if abs(i - target) < 0.4 and tp <= -2.0:
            break
        x = limit(x * 10 ** ((target - i) / 20))
    write_wav(tmp, x)
    i, tp = loudness(tmp)
    os.remove(tmp)
    return x, i, tp


def step_audio(cid, T):
    c = CLIPS[cid]
    y, events = audio_recipe(c["audio"], T)
    y, lufs, tp = normalise(y)
    wav = os.path.join(HERO, f"{cid}.wav")
    write_wav(wav, y)
    return {"recipe": c["audio"], "durationSec": round(T, 3), "lufs": lufs, "truePeakDbfs": tp, "events": len(events),
            "eventTimesSec": events[:60]}


# ----------------------------------------------- assemble ------------------------------------------------------
def probe_dur(path):
    return float(sh("ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path, capture=True).strip())


def synth_handheld(cid, T=24.0):
    """Handheld-camera motion synthesised from the still (no Veo): periodic drift/zoom/roll so it loops seamlessly.
    Used only for a stationary subject when Veo takes made the stationary wagons move."""
    still = os.path.join(STILLS, f"{cid}.png")
    out = os.path.join(WORK, f"{cid}.synth.mp4")
    w = 2 * 3.14159 / T
    # crop window 88% of a 2304x1296 upscale, centre drifting on integer-cycle sinusoids (loop-safe)
    xs = f"(iw-1920)/2+60*sin({w:.5f}*t)+14*sin({7*w:.5f}*t)+5*sin({23*w:.5f}*t)"
    ys = f"(ih-1080)/2+30*sin({2*w:.5f}*t+1)+9*sin({11*w:.5f}*t)+4*sin({29*w:.5f}*t)"
    vf = (f"scale=2304:1296,rotate=0.004*sin({3*w:.5f}*t)+0.002*sin({13*w:.5f}*t):fillcolor=black,"
          f"crop=1920:1080:x='{xs}':y='{ys}',noise=alls=4:allf=t,format=yuv420p")
    sh("ffmpeg", "-y", "-v", "error", "-loop", "1", "-framerate", "24", "-t", f"{T}", "-i", still, "-vf", vf,
       "-c:v", "libx264", "-crf", "16", "-preset", "medium", out)
    return out


def step_assemble(cid, xf=0.35, loop_xf=0.6):
    c = CLIPS[cid]
    if c.get("synthetic_motion"):
        looped = synth_handheld(cid)
        return finish_clip(cid, looped, {"method": "synthetic handheld motion from the still (ffmpeg), no Veo",
                                         "rejected": c.get("rejected")})
    stem = "chain" if c.get("chain") else "take"
    if c.get("chain"):
        xf = 0.12  # chained takes already continue each other; just hide the duplicated boundary frame
    takes = [os.path.join(WORK, f"{cid}.{stem}{k+1}.mp4") for k in range(c["takes"])]
    takes = [t for t in takes if os.path.exists(t)]
    if c.get("sequence"):
        # Edited sequence of the good takes ("take3", "take1:r" = reversed). Takes start AND end on the same still, so
        # any order (and reversed playback of a static-subject camera move) joins cleanly. Used instead of spending more
        # Veo generations when a take showed unwanted hands/people/morphing.
        takes = []
        for item in c["sequence"]:
            item, _, end = item.partition("@")  # "chain3@4.5" = keep only the first 4.5 s of that take
            name, _, rev = item.partition(":")
            src = os.path.join(WORK, f"{cid}.{name}.mp4")
            if end:
                dst = os.path.join(WORK, f"{cid}.{name}.to{end}.mp4")
                sh("ffmpeg", "-y", "-v", "error", "-i", src, "-t", end, "-an", "-c:v", "libx264", "-crf", "14", dst)
                src = dst
            if rev:
                dst = os.path.join(WORK, f"{cid}.{name}.rev.mp4")
                sh("ffmpeg", "-y", "-v", "error", "-i", src, "-vf", "reverse", "-an", "-c:v", "libx264", "-crf", "14", dst)
                src = dst
            takes.append(src)
    durs = [probe_dur(t) for t in takes]
    # 1) join takes with short crossfades
    inputs = sum([["-i", t] for t in takes], [])
    chain, last, off = [], "[0:v]", 0.0
    for k in range(1, len(takes)):
        off += durs[k - 1] - xf
        chain.append(f"{last}[{k}:v]xfade=transition=fade:duration={xf}:offset={off:.3f}[j{k}]")
        last = f"[j{k}]"
    joined = os.path.join(WORK, f"{cid}.joined.mp4")
    fc = ";".join(chain) + f";{last}fps=24,format=yuv420p[v]" if chain else "[0:v]fps=24,format=yuv420p[v]"
    sh("ffmpeg", "-y", "-v", "error", *inputs, "-filter_complex", fc, "-map", "[v]", "-c:v", "libx264", "-crf", "16",
       "-preset", "medium", joined)
    D = probe_dur(joined)
    stretch = max(1.0, 24.4 / (D - loop_xf))
    # 2) seamless loop: crossfade the tail into the head, output starts after the head
    looped = os.path.join(WORK, f"{cid}.loop.mp4")
    fc = (f"[0:v]setpts={stretch:.4f}*PTS,fps=24,split[a][b];[a]trim=start={loop_xf*stretch:.3f},setpts=PTS-STARTPTS[body];"
          f"[b]trim=end={loop_xf*stretch:.3f},setpts=PTS-STARTPTS[head];"
          f"[body][head]xfade=transition=fade:duration={loop_xf*stretch:.3f}:offset={(D-2*loop_xf)*stretch:.3f},"
          f"scale=1920:1080:flags=lanczos,format=yuv420p[v]")
    sh("ffmpeg", "-y", "-v", "error", "-i", joined, "-filter_complex", fc, "-map", "[v]", "-c:v", "libx264", "-crf", "16",
       "-preset", "medium", looped)
    return finish_clip(cid, looped, {"takes": len(takes), "sequence": c.get("sequence"), "rejectedTakes": c.get("rejected"),
                                     "takeDurations": durs, "crossfadeSec": xf, "loopCrossfadeSec": round(loop_xf * stretch, 3),
                                     "stretch": round(stretch, 4)})


def finish_clip(cid, looped, info):
    T = probe_dur(looped)
    a = step_audio(cid, T)
    mp4 = os.path.join(HERO, f"{cid}.mp4")
    wav = os.path.join(HERO, f"{cid}.wav")
    sh("ffmpeg", "-y", "-v", "error", "-i", looped, "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-crf", "23",
       "-preset", "slow", "-maxrate", "3M", "-bufsize", "6M", "-profile:v", "high", "-pix_fmt", "yuv420p", "-c:a", "aac",
       "-b:a", "192k", "-ar", str(SR), "-shortest", "-movflags", "+faststart",
       "-metadata", f"title={cid} ({LABEL})", "-metadata", f"comment={LABEL}. Video: Veo 3.1 image-to-video (AI-generated). "
       "Audio: engineered synthetic layer. Not a real recording.", "-metadata", "artist=AI-generated (Veo 3.1 + synthetic audio)",
       mp4)
    sh("ffmpeg", "-y", "-v", "error", "-ss", "2.0", "-i", mp4, "-frames:v", "1", "-q:v", "2", os.path.join(HERO, f"{cid}.jpg"))
    tj = os.path.join(WORK, f"{cid}.takes.json")
    rec = {**info, "durationSec": round(probe_dur(mp4), 3), "sizeBytes": os.path.getsize(mp4), "audio": a,
           "veo": json.load(open(tj)) if os.path.exists(tj) else None}
    json.dump(rec, open(os.path.join(QA_DIR, f"{cid}.assembly.json"), "w"), indent=2)
    log(cid, "assembled", rec["durationSec"], "s", rec["sizeBytes"] // 1024, "KB", "LUFS", a["lufs"], "TP", a["truePeakDbfs"])


# ----------------------------------------------- QA ------------------------------------------------------------
QA_PROMPT = """You are a strict QA reviewer of sample demo footage for an industrial safety app. Watch AND listen to the WHOLE video.
SHOT CARD
- should see: {sees}
- should hear: {hears}
- intended condition: {condition}
- expected finding: {finding}
Return ONLY JSON with keys:
"realism": 1-5,
"sees": what is visible, "hears": what is audible (describe the sound over time, note any silence or drop-outs),
"matches_sees": bool, "matches_hears": bool,
"condition_observed": "normal" | "fault" (fault if ANY defect or hazard is visible or audible),
"fault_detected": bool (true if you can see/hear the specific expected fault; for a normal clip, true if you see/hear ANY fault),
"audio_continuous": bool (false if the audio drops out or goes silent at any point),
"text_logos_faces": "none" or what you saw,
"notes": one or two sentences."""


def silences(path, noise="-45dB", d=0.3):
    out = sh("ffmpeg", "-hide_banner", "-nostats", "-i", path, "-af", f"silencedetect=noise={noise}:d={d}", "-f", "null", "-",
             capture=True)
    return [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", out)]


def step_qa(cid):
    card = CARDS[cid]
    mp4 = os.path.join(HERO, f"{cid}.mp4")
    q = gemini_json([{"inlineData": {"mimeType": "video/mp4", "data": base64.b64encode(open(mp4, "rb").read()).decode()}},
                     {"text": QA_PROMPT.format(sees=card["sees"], hears=card["hears"], condition=card["condition"],
                                               finding=card["expectedFinding"])}], temperature=0.2)
    sil = silences(mp4)
    i, tp = loudness(mp4)
    want_fault = card["condition"] == "fault"
    checks = {
        "sees_match": bool(q.get("matches_sees")),
        "hears_match": bool(q.get("matches_hears")),
        "condition_match": (q.get("condition_observed") == "fault") == want_fault,
        "fault_detected_as_expected": bool(q.get("fault_detected")) == want_fault,
        "audio_continuous_gemini": bool(q.get("audio_continuous")),
        "no_silence_gt_0_3s": not sil,
        "realism_ge_3": (q.get("realism") or 0) >= 3,
    }
    rec = {"id": cid, "qa_model": QA_MODEL, "file": f"{cid}.mp4", "gemini": q, "silencedetect": {"noise": "-45dB", "d": 0.3,
           "silence_starts": sil}, "loudness": {"integratedLufs": i, "truePeakDbfs": tp}, "checks": checks,
           "pass": all(checks.values()), "label": LABEL, "checkedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    json.dump(rec, open(os.path.join(QA_DIR, f"{cid}.json"), "w"), indent=2, ensure_ascii=False)
    log(cid, "QA", "PASS" if rec["pass"] else "FAIL", checks)
    return rec


# ----------------------------------------------- re-film simulation --------------------------------------------
def moire_png(path, rng, w=1280, h=720):
    from PIL import Image
    y, x = np.mgrid[0:h, 0:w].astype(np.float64)
    th1, th2 = rng.uniform(-0.05, 0.05), rng.uniform(0.04, 0.12)
    lam = rng.uniform(2.6, 3.4)
    g = (np.sin(2 * np.pi * (x * np.cos(th1) + y * np.sin(th1)) / lam) *
         np.sin(2 * np.pi * (x * np.cos(th2) + y * np.sin(th2)) / (lam * rng.uniform(1.01, 1.05))))
    img = (128 + 127 * g).clip(0, 255).astype(np.uint8)
    Image.fromarray(np.stack([img] * 3, -1)).save(path)


def degrade_audio(x, rng, snr_db=15.0):
    n = len(x)
    f = np.fft.rfftfreq(n, 1 / SR)
    spec = np.fft.rfft(x) * band(200, 8000, 4)(np.maximum(f, 1e-3))  # laptop speaker + phone mic band-limit
    spec *= 1 + 0.5 * np.exp(-((f - rng.uniform(900, 1800)) / 400) ** 2)  # small speaker resonance
    x = np.fft.irfft(spec, n)
    rt60 = rng.uniform(0.3, 0.55)  # small room reverb
    tir = np.arange(int(rt60 * SR)) / SR
    ir = rng.standard_normal(len(tir)) * np.exp(-6.9 * tir / rt60)
    ir[0] = 1 / 0.35
    for d, a in ((rng.uniform(.004, .009), .5), (rng.uniform(.011, .019), .35), (rng.uniform(.021, .034), .25)):
        ir[int(d * SR)] += a / 0.35
    ir *= 0.35 / np.sqrt(np.sum(ir ** 2))
    m = 1 << int(np.ceil(np.log2(n + len(ir))))
    wet = np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(ir, m), m)[:n]
    y = 0.6 * x + 0.8 * wet
    noise = shaped(n, rng, lambda f: band(60, 6000, 2)(f) / np.sqrt(f / 60))  # room / HVAC / people murmur
    noise *= np.sqrt(np.mean(y ** 2)) / 10 ** (snr_db / 20)
    y = y + noise
    return y / (np.max(np.abs(y)) + 1e-9) * 0.7  # phone AGC


def degrade(cid, run, out_path, seed):
    rng = np.random.default_rng(seed)
    src = os.path.join(HERO, f"{cid}.mp4")
    T = probe_dur(src)
    start = rng.uniform(0, max(0.0, T - 18))
    dur = min(T - start, rng.uniform(14, 18))
    mo = os.path.join(WORK, f"moire_{cid}_{run}.png")
    moire_png(mo, rng)
    W, H = 1280, 720
    j = lambda s: rng.uniform(-s, s)  # noqa: E731
    # screen occupies ~88-94% of the phone frame, slight keystone / rotation
    sc = rng.uniform(0.88, 0.94)
    sw, shh = int(W * sc) // 2 * 2, int(H * sc) // 2 * 2
    pts = [(W * (1 - sc) / 2 + j(30), H * (1 - sc) / 2 + j(25)), (W * (1 + sc) / 2 + j(30), H * (1 - sc) / 2 + j(25)),
           (W * (1 - sc) / 2 + j(30), H * (1 + sc) / 2 + j(25)), (W * (1 + sc) / 2 + j(30), H * (1 + sc) / 2 + j(25))]
    p = ":".join(f"x{k}={x:.1f}:y{k}={y:.1f}" for k, (x, y) in enumerate(pts))
    vf = (f"[0:v]scale={W}:{H},perspective={p}:sense=destination:interpolation=linear,"
          f"gblur=sigma={rng.uniform(0.6, 1.3):.2f},"
          f"eq=brightness={j(0.04):.3f}:contrast={rng.uniform(0.85, 0.97):.3f}:saturation={rng.uniform(0.8, 0.95):.3f}:"
          f"gamma={rng.uniform(0.92, 1.08):.3f},colorbalance=rs={j(0.06):.3f}:bs={j(0.08):.3f},vignette=PI/{rng.uniform(4.5, 6):.2f}"
          f"[w];[1:v]scale={W}:{H},format=rgb24[m];[w]format=rgb24[w2];"
          f"[w2][m]blend=all_mode=overlay:all_opacity={rng.uniform(0.06, 0.12):.3f},noise=alls={int(rng.uniform(6, 11))}:allf=t,"
          f"fps=30,format=yuv420p[v]")
    seg = os.path.join(WORK, f"seg_{cid}_{run}.wav")
    sh("ffmpeg", "-y", "-v", "error", "-ss", f"{start:.2f}", "-t", f"{dur:.2f}", "-i", src, "-vn", "-ac", "1", "-ar", str(SR), seg)
    a = degrade_audio(read_audio(seg), rng)
    write_wav(seg, a)
    sh("ffmpeg", "-y", "-v", "error", "-ss", f"{start:.2f}", "-t", f"{dur:.2f}", "-i", src, "-loop", "1", "-i", mo, "-i", seg,
       "-filter_complex", vf, "-map", "[v]", "-map", "2:a", "-c:v", "libx264", "-crf", "26", "-preset", "veryfast",
       "-c:a", "aac", "-b:a", "128k", "-ac", "1", "-shortest", "-t", f"{dur:.2f}", out_path)
    os.remove(mo)
    os.remove(seg)
    return {"seed": seed, "startSec": round(start, 2), "durSec": round(dur, 2), "corners": [[round(a, 1), round(b, 1)] for a, b in pts],
            "snrDb": 15}


KEYWORDS = {
    "hero_d1_conveyor_fault_idler": r"idler|bearing|roller|knock|grind",
    "hero_d2_stope_fault_spalling": r"spall|crack|flake|loose|rock|brow|plate",
    "hero_d3_rake_fault_skid": r"skid|wedge|wooden|chock|scotch",
    "hero_d3_wagon_fault_brakeblock": r"brake.?block|brake shoe|worn|condemn",
    "hero_d4_hasp_fault_missing_lock": r"lock|padlock|tag|hasp",
    "hero_open_walkaround": r"oil|spill|cable|helmet|hard.?hat|ppe|slip|liquid",
}
OPEN_HAZARDS = {"spill": r"oil|spill|liquid|slip", "cable": r"cable|cord|wire|trip", "ppe": r"helmet|hard.?hat|head protection|ppe"}


def call_api(path, cid, message, persona):
    for attempt in range(8):
        try:
            with open(path, "rb") as fh:
                r = requests.post(API + "/api/interact/media", headers={"X-Vi-Persona": persona},
                                  files={"file": (os.path.basename(path), fh, "video/mp4")},
                                  data={"message": message, "session_id": f"HERO-{cid}-{uuid.uuid4().hex[:6]}"}, timeout=240)
        except requests.ConnectionError:
            log(cid, "server down, retry in 15 s")
            time.sleep(15)
            continue
        if r.status_code in (502, 503) and attempt < 7:
            time.sleep(15)
            continue
        r.raise_for_status()
        return r.json()
    raise RuntimeError("API unavailable")


def evaluate(cid, d):
    card = CARDS[cid]
    blob = json.dumps(d, ensure_ascii=False)
    text = " ".join(str(d.get(k) or "") for k in ("reply", "condition", "finding", "finding_en", "detected_object", "seen", "heard"))
    text += " " + json.dumps({k: d.get(k) for k in ("sop", "analysis", "details", "observations", "hazards") if d.get(k)},
                             ensure_ascii=False)
    cond = str(d.get("condition") or "").lower()
    want_fault = card["condition"] == "fault"
    is_fault = cond not in ("", "normal", "ok", "safe", "healthy", "no_issue")
    lines = set(re.findall(r"VSI-[A-Z]+-SOP-\d+-L\d+", blob))
    lines |= {f"{sop}-L{int(n):02d}" for sop, n in re.findall(r"(VSI-[A-Z]+-SOP-\d+) · line (\d+)", " ".join(d.get("sources") or []))}
    exp = set(card["expectedSop"]["lineIds"])
    sop_ok = bool(lines & exp) or (not want_fault and (card["expectedSop"]["sopId"] in blob))
    if want_fault:
        kw = KEYWORDS.get(cid, "")
        finding_ok = is_fault and bool(re.search(kw, text, re.I))
        if cid == "hero_open_walkaround":
            hz = [k for k, rx in OPEN_HAZARDS.items() if re.search(rx, text, re.I)]
            finding_ok = is_fault and len(hz) >= 2
    else:
        finding_ok = not is_fault
    return {"condition": d.get("condition"), "scope": d.get("scope"), "finding_en": (d.get("finding_en") or "")[:400],
            "sources": d.get("sources"), "citedLines": sorted(lines), "expectedHit": sorted(lines & exp),
            "findingOk": finding_ok, "sopOk": sop_ok, "pass": finding_ok and sop_ok,
            "reply": (d.get("reply") or "")[:600], **({"openHazards": hz} if cid == "hero_open_walkaround" and want_fault else {})}


def step_refilm(cid, runs=5):
    card = CARDS[cid]
    demo = DEMOS[card["demoId"]]
    out = {"id": cid, "persona": card["persona"].split()[0], "message": card.get("refilmMessage") or demo["prompt"], "endpoint": "POST /api/interact/media",
           "method": "simulated phone re-film (perspective warp, blur, moire, colour shift, room reverb, 200 Hz-8 kHz band-limit, "
                     "15 dB SNR room noise, random 14-18 s excerpt)", "runs": []}
    for k in range(runs):
        seed = abs(hash((cid, k, time.time()))) % (2 ** 31)
        p = os.path.join(WORK, f"refilm_{cid}_{k+1}.mp4")
        deg = degrade(cid, k, p, seed)
        t0 = time.time()
        try:
            d = call_api(p, cid, out["message"], out["persona"])
            ev = evaluate(cid, d)
        except Exception as e:  # noqa: BLE001
            ev = {"pass": False, "error": str(e)[:400]}
        ev.update({"run": k + 1, "latencySec": round(time.time() - t0, 1), "degrade": deg, "sizeBytes": os.path.getsize(p)})
        log(cid, f"refilm {k+1}", ev.get("pass"), ev.get("condition"), ev.get("expectedHit"), ev.get("error", ""))
        out["runs"].append(ev)
    out["passCount"] = sum(1 for r in out["runs"] if r.get("pass"))
    out["passRate"] = f"{out['passCount']}/{runs}"
    out["pass"] = out["passCount"] >= 4
    out["checkedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    json.dump(out, open(os.path.join(QA_DIR, f"{cid}_refilm.json"), "w"), indent=2, ensure_ascii=False)
    log(cid, "REFILM", out["passRate"])
    return out


# ----------------------------------------------- manifest ------------------------------------------------------
def step_manifest():
    items = []
    for cid, c in CLIPS.items():
        mp4 = os.path.join(HERO, f"{cid}.mp4")
        if not os.path.exists(mp4):
            continue
        card = CARDS[cid]
        qa = json.load(open(os.path.join(QA_DIR, f"{cid}.json"))) if os.path.exists(os.path.join(QA_DIR, f"{cid}.json")) else {}
        rf = (json.load(open(os.path.join(QA_DIR, f"{cid}_refilm.json")))
              if os.path.exists(os.path.join(QA_DIR, f"{cid}_refilm.json")) else {})
        asm = (json.load(open(os.path.join(QA_DIR, f"{cid}.assembly.json")))
               if os.path.exists(os.path.join(QA_DIR, f"{cid}.assembly.json")) else {})
        items.append({
            "id": cid, "demoId": c["demoId"], "persona": card["persona"].split()[0], "condition": card["condition"],
            "file": f"hero/{cid}.mp4", "poster": f"hero/{cid}.jpg", "wav": f"hero/{cid}.wav", "still": f"hero/stills/{cid}.png",
            "durationSec": asm.get("durationSec") or round(probe_dur(mp4), 2), "loop": True,
            "expected": {"finding": card["expectedFinding"], "sopId": card["expectedSop"]["sopId"],
                         "lineIds": card["expectedSop"]["lineIds"]},
            "normalTwinId": card.get("normalTwinId"), "faultTwinId": card.get("faultTwinId"),
            "qa": {"pass": qa.get("pass"), "checks": qa.get("checks"), "realism": (qa.get("gemini") or {}).get("realism"),
                   "lufs": (qa.get("loudness") or {}).get("integratedLufs"), "model": QA_MODEL},
            "refilm": {"passRate": rf.get("passRate"), "pass": rf.get("pass")},
            "label": LABEL,
            "method": asm.get("method") or "Veo 3.1 image-to-video takes joined into a loop",
            "source": ("AI-generated still with synthetic handheld camera motion" if c.get("synthetic_motion")
                       else "Veo 3.1 image-to-video (AI-generated)") + " + engineered synthetic audio; not a real recording",
            "qaNotes": (qa.get("gemini") or {}).get("notes"),
        })
    docs = []
    d5p = os.path.join(QA_DIR, "hero_d5_invoices_refilm.json")
    d5 = json.load(open(d5p))["results"] if os.path.exists(d5p) else {}
    for did, inv, cond in (("hero_d5_invoice_clean", "VSI-INV-002", "normal"), ("hero_d5_invoice_mismatch", "VSI-INV-001", "fault")):
        card = CARDS[did]
        files = {e: f"hero/{did}.{e}" for e in ("png", "pdf") if os.path.exists(os.path.join(HERO, f"{did}.{e}"))}
        docs.append({"id": did, "demoId": "D5", "persona": "P28", "condition": cond, "invoiceId": inv, **files,
                     "expected": {"finding": card["expectedFinding"], "sopId": card["expectedSop"]["sopId"],
                                  "lineIds": card["expectedSop"]["lineIds"]},
                     **({"screenPng": f"hero/{did}.screen.png"} if os.path.exists(os.path.join(HERO, f"{did}.screen.png")) else {}),
                     "photoCheck": ({"passRate": f"{d5[did]['passCount']}/{len(d5[did]['runs'])}"} if did in d5 else None),
                     "label": "Synthetic demo invoice", "source": card["source"]})
    json.dump({"version": "hero-v1", "label": LABEL, "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
               "clips": items, "documents": docs}, open(os.path.join(HERO, "hero_manifest.json"), "w"), indent=2,
              ensure_ascii=False)
    log("manifest", len(items), "clips", len(docs), "documents")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("steps")
    ap.add_argument("--only", default="")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--runs", type=int, default=5)
    a = ap.parse_args()
    for d in (HERO, STILLS, QA_DIR, WORK):
        os.makedirs(d, exist_ok=True)
    ids = [i for i in CLIPS if not a.only or i in a.only.split(",")]
    for step in a.steps.split(","):
        if step == "manifest":
            step_manifest()
            continue
        for cid in ids:
            {"stills": lambda: step_stills(cid, a.force), "video": lambda: step_video(cid, a.force),
             "assemble": lambda: step_assemble(cid), "qa": lambda: step_qa(cid),
             "refilm": lambda: step_refilm(cid, a.runs)}[step]()


if __name__ == "__main__":
    main()
