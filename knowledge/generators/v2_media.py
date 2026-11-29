#!/usr/bin/env python3
"""V2 sample demo media generator (AI-generated, Veo 3.1 with native audio).

Produces knowledge/v2/media/<id>.mp4 / .wav / .jpg, runs a realism + label QA
with gemini-4-argon, regenerates once if QA fails, and writes media_manifest.json.

Re-runnable: skips clips whose mp4 already exists and whose QA is cached
(knowledge/v2/media/qa/<id>.json). Delete those files to force regeneration.

Usage: python3 knowledge/generators/v2_media.py [--only id1,id2] [--no-qa]
"""
import argparse
import base64
import json
import os
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import requests

PROJECT = "v-si-516005"
VEO_MODEL = "veo-3.1-generate-001"
VEO_LOCATION = "us-central1"
QA_MODEL = "gemini-4-argon"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))  # knowledge/
OUT = os.path.join(ROOT, "v2", "media")
QA_DIR = os.path.join(OUT, "qa")
SOURCE = f"{VEO_MODEL} (AI-generated sample)"

STYLE = (
    " Style: photorealistic handheld smartphone footage shot by a field engineer, documentary feel, "
    "natural available lighting, slight natural hand shake, realistic colour and sensor noise. "
    "Setting is an Indian mine / mineral processing plant. Any workers wear correct PPE (hard hat, "
    "hi-vis vest, safety glasses, gloves, boots) and are seen only from behind or at a distance so faces "
    "are not identifiable (prefer no people in frame). No on-screen text, no captions, no logos, no signage text, no music. "
    "Subtle and realistic, not cartoonish, not dramatic, no explosions or collapses."
)
NEGATIVE = (
    "text, captions, subtitles, watermark, logo, brand names, readable signage, identifiable faces, "
    "close-up of faces, cartoon, CGI look, animation, dramatic music, explosion, collapse, fire, "
    "slow motion, cinematic drone shot"
)

CLIPS = [
    {
        "id": "d1_conveyor_normal", "prompt_alt": 'Smartphone video, side-on view from the walkway beside the tail end of a horizontal belt conveyor in a dusty zinc ore concentrator. One continuous flat black rubber belt about one metre wide wraps 180 degrees around a single horizontal steel tail drum; the upper strand carries grey crushed ore away from camera and the lower return strand runs back underneath on plain steel idler rollers spaced evenly along a steel frame. The exposed ends of the drum show clean intact grooved rubber lagging where it meets the belt. Camera held steady at waist height, very slow push in. No people in frame. Audio: steady, even conveyor hum and belt rumble, no squeal.', "useCase": "D1", "assetClass": "conveyor",
        "expected": {"condition": "normal", "component": "tail pulley / return idlers",
                     "finding": "Tail pulley lagging intact, return idlers running smoothly, steady even hum, no squeal."},
        "prompt": (
            "Close handheld view at knee height of the tail end of a long troughed belt conveyor at a zinc "
            "concentrator plant in India. The black rubber belt runs steadily over a large steel tail pulley whose "
            "diamond-grooved rubber lagging looks intact and uniform; below, a row of grey steel return idler "
            "rollers spin smoothly under the return belt. Fine grey ore dust on the steel structure and walkway "
            "grating, daylight from open plant sides. The camera slowly pans from the tail pulley along the return "
            "idlers. Audio: steady, even low mechanical hum and belt rumble of a healthy conveyor, faint plant "
            "background noise, no squeal, no knocking."),
    },
    {
        "id": "d1_conveyor_fault_lagging", "image_prompt": 'Photorealistic smartphone photo, side-on view from the walkway at waist height of the tail end of a 1200 mm wide troughed belt conveyor in a dusty zinc ore concentrator in India. Correct conveyor geometry: a single horizontal steel drum tail pulley on two pillow-block bearings with diamond-groove black rubber lagging; one continuous flat black rubber belt wraps around the drum, the upper carrying strand troughed and loaded with grey crushed ore heading away, the lower return strand flat; below it, return idlers are single long horizontal steel rollers mounted on simple brackets, evenly spaced. Steel structure with fine grey dust, walkway grating, natural daylight from open plant sides. No people, no text, no logos, no signage. The visible end of the tail drum, just beyond the belt edge, shows its diamond-groove rubber lagging intact except for one circumferential band where the rubber is worn thin and patchy, with dull bare steel shell showing through in patches.', "i2v_prompt": 'Animate this exact scene as handheld smartphone video with very slight natural hand shake. The conveyor runs at slow realistic speed: the belt moves steadily away and the tail drum rotates about once per second, so the worn lagging band comes around once per revolution. Keep the geometry exactly as in the image, nothing morphs, no people appear. Audio: steady low conveyor hum and belt rumble with a subtle rhythmic high-pitched chirp once per drum revolution.', "prompt_alt": 'Smartphone video, side-on close view from the walkway of the tail drum of a running horizontal belt conveyor in a dusty zinc ore concentrator. A flat black rubber belt wraps around the horizontal steel tail drum. Beyond the belt edge, the exposed end of the drum shows its rubber lagging, intact except for one band where the rubber is worn thin and patchy with dull bare steel showing through; this worn patch rotates into view about once per second. Camera held steady at waist height on that drum end. No people in frame. Audio: steady conveyor hum with a subtle rhythmic high-pitched chirp once per drum revolution.', "useCase": "D1", "assetClass": "conveyor",
        "expected": {"condition": "fault", "component": "tail pulley lagging",
                     "finding": "Worn/patchy band of rubber lagging on tail pulley; rhythmic high-pitched squeal/chirp once per pulley revolution over normal hum."},
        "prompt": (
            "Close handheld view at knee height of the tail pulley of a running belt conveyor at a zinc concentrator "
            "plant in India. The rubber lagging on the large steel tail pulley is visibly worn in one band: a patchy "
            "strip where the grooved rubber is thinned and partly missing, exposing dull steel shell, while the rest "
            "of the lagging is intact. The pulley rotates at a steady moderate speed so the worn band comes around "
            "about once per second. Fine grey ore dust, daylight. The camera holds steady on the worn band, then "
            "slightly zooms in. Audio: normal low conveyor hum and belt rumble, with a subtle rhythmic high-pitched "
            "squeal or chirp that occurs once per pulley revolution, in time with the worn band passing the belt."),
    },
    {
        "id": "d1_conveyor_fault_idler", "image_prompt": 'Photorealistic smartphone photo, side-on view from the walkway at waist height of the tail end of a 1200 mm wide troughed belt conveyor in a dusty zinc ore concentrator in India. Correct conveyor geometry: a single horizontal steel drum tail pulley on two pillow-block bearings with diamond-groove black rubber lagging; one continuous flat black rubber belt wraps around the drum, the upper carrying strand troughed and loaded with grey crushed ore heading away, the lower return strand flat; below it, return idlers are single long horizontal steel rollers mounted on simple brackets, evenly spaced. Steel structure with fine grey dust, walkway grating, natural daylight from open plant sides. No people, no text, no logos, no signage. Camera framed lower to show the return strand and its idlers clearly; one single return idler roller in the centre of the frame has a slightly discoloured bearing end and a small heap of fine black dust and rubber debris on the floor and bracket directly beneath it; the other idlers are clean.', "i2v_prompt": 'Animate this exact scene as handheld smartphone video with very slight natural hand shake. The conveyor runs at slow realistic speed: the return belt moves steadily over the idlers, all rollers spin smoothly except the one above the black dust, which turns slightly jerkily. Keep the geometry exactly as in the image, nothing morphs, no people appear. Audio: steady low conveyor hum plus a subtle periodic grinding knock from that one idler bearing.', "prompt_alt": "Smartphone video, low side view along the underside of a running horizontal belt conveyor in a dusty mineral processing plant. The flat black return belt runs straight over a row of identical plain steel idler rollers mounted parallel to each other on a steel frame, all spinning smoothly except one roller in the centre of the frame that wobbles and turns jerkily; a small heap of fine black dust sits on the floor directly beneath that roller's end bearing. Camera held steady, slow push towards that roller. No people in frame. Audio: steady conveyor hum plus a subtle periodic grinding and dull knock from that one roller.", "useCase": "D1", "assetClass": "conveyor",
        "expected": {"condition": "fault", "component": "return idler bearing",
                     "finding": "One return idler roller with seized/flat bearing, periodic grinding/knocking noise, slight black dust at the idler."},
        "prompt": (
            "Handheld close view under a running belt conveyor at a mineral processing plant in India, looking at a "
            "row of steel return idler rollers beneath the black return belt. One return idler roller is faulty: it "
            "turns unevenly and jerkily compared to its neighbours, with a small accumulation of fine black dust and "
            "rubber debris on the frame and floor directly beneath its bearing housing. The other rollers spin "
            "smoothly. Daylight, dusty steel structure. Camera slowly moves closer to the faulty roller and holds. "
            "Audio: normal conveyor hum plus a subtle periodic grinding and dull knocking sound coming from the "
            "faulty idler bearing, repeating rhythmically."),
    },
    {
        "id": "d2_stope_normal", "prompt_alt": 'Smartphone video in an underground hard-rock mine tunnel, lit by a single cap lamp beam and a portable LED light. The camera slowly tilts up from the wet gravel floor to the arched roof. The grey sprayed-concrete (shotcrete) surface of walls and roof is covered by thin galvanised steel wire mesh with small square openings, held tight to the rock by rock bolts whose small square steel faceplates sit flat against the mesh in a regular grid about one metre apart. A ventilation duct runs along the upper wall. No people in frame. Audio: quiet steady hiss of mine ventilation air, faint water drips.', "useCase": "D2", "assetClass": "stope",
        "expected": {"condition": "normal", "component": "ground support (bolts, mesh, shotcrete)",
                     "finding": "Shotcrete intact, rock bolts with plates in regular pattern, mesh intact; quiet ventilation hiss."},
        "prompt": (
            "Handheld footage walking slowly into an underground hard-rock zinc mine drive / stope access at depth "
            "in India, lit only by the camera operator's cap lamp and a portable LED work light. Grey shotcrete-"
            "covered walls and back with steel rock bolts and square bearing plates in a neat regular grid pattern, "
            "galvanised weld mesh intact and pinned tight to the rock, wet patches, a ventilation duct along the "
            "side. Camera tilts up to scan the back and brow, then down along the wall. Audio: quiet steady hiss and "
            "low rush of mine ventilation air, faint distant machinery, occasional footstep on wet gravel."),
    },
    {
        "id": "d2_stope_fault_spalling", "prompt_alt": 'Smartphone video in an underground hard-rock mine tunnel, lit by a single cap lamp beam. The camera starts on a few small freshly broken, lighter-coloured rock flakes on the wet gravel floor, then slowly tilts up to the roof above them. The grey shotcrete roof has thin steel wire mesh and rock bolts with small square steel faceplates in a regular grid. Directly above the flakes, a thin fresh hairline crack runs across the shotcrete beside one faceplate, and that one faceplate hangs slightly loose with a visible gap behind it. No people in frame. Subtle, nothing falls. Audio: quiet ventilation hiss with occasional faint sharp rock ticking sounds.', "useCase": "D2", "assetClass": "stope",
        "expected": {"condition": "fault", "component": "brow/back ground support",
                     "finding": "Fresh spalling at brow/back: fresh rock flakes on floor, thin fresh crack in shotcrete, one bolt plate without bearing contact; faint rock ticking."},
        "prompt": (
            "Handheld footage in an underground hard-rock zinc mine stope brow at depth in India, lit by the camera "
            "operator's cap lamp and a portable LED work light. Grey shotcrete and rock bolts with square plates in a "
            "regular pattern, but one section of the brow shows fresh spalling: a thin fresh crack running through "
            "the shotcrete, a few freshly broken lighter-coloured rock flakes and small slabs lying on the floor "
            "directly below, and one bolt plate standing slightly off the rock surface with a visible gap and no "
            "bearing contact. The camera starts on the flakes on the floor, tilts up to the crack and the loose "
            "plate, and holds. Audio: quiet ventilation hiss, with occasional faint sharp rock 'ticking' or small "
            "cracking sounds from the rock mass. Subtle, no rockfall, no collapse."),
    },
]

# --- D3 Logistics / D4 Safety: image-first route (nano-banana still -> Veo 3.1 image-to-video) ---------------
STILL_STYLE = (" Photorealistic smartphone photo, natural daylight, realistic textures, dust and wear, slight sensor "
               "noise. No people, no faces, no hands unless stated, no text, no numbers, no logos, no readable signage, "
               "no stencilled markings.")
I2V_STYLE = (" Animate this exact scene as handheld smartphone video with very slight natural hand shake. Keep the "
             "geometry exactly as in the image, nothing morphs or appears, no people or faces appear.")
STYLE_D3 = (" Style: photorealistic handheld smartphone footage, in-plant railway siding at an Indian aluminium smelter, "
            "natural light, no people, no text, no logos, no readable signage, no music. Subtle and realistic.")
STYLE_D4 = (" Style: photorealistic handheld smartphone footage, maintenance isolation at a crusher/conveyor of an Indian "
            "zinc mine, natural light, no identifiable faces, no text, no logos, no readable signage, no music. Subtle.")

_RAKE = ("view at about 1.2 m height walking alongside a stabled rake of Indian Railways BOXN open-top steel wagons "
         "(tall boxy rust-brown steel bodies with vertical side stanchions, side doors with drop latches, cast steel "
         "bogies with two axles and dark steel wheels on standard broad-gauge rails) on a level gravel-ballast in-plant "
         "railway siding at an aluminium smelter in India, distant smelter potline buildings and stacks in haze, "
         "natural morning light. The frame shows the last wagon of the rake and its leading wheel pair in the near "
         "foreground, with the rest of the rake receding in perspective. Cast-iron brake blocks visibly thick against the "
         "wheel treads, side doors closed and latched.")

CLIPS_IF = [
    {
        "id": "d3_rake_normal", "useCase": "D3", "assetClass": "rake", "style": STYLE_D3,
        "expected": {"condition": "normal", "component": "WAG-END-SKIDS",
                     "finding": "Stabled rake correctly secured: red-painted metallic skids (wheel chocks) placed at the end "
                                "wagon wheels, brake blocks of good thickness, doors latched."},
        "image_prompt": "Smartphone photo, " + _RAKE + " On the rail directly against the tread of the end wagon's wheels "
                        "sit four red-painted steel wedge-shaped skids (rail wheel chocks), two on each rail, firmly in "
                        "contact with the wheels." + STILL_STYLE,
        "i2v_prompt": "Slow forward walk alongside the stabled wagons, camera drifting past the red steel skids under the "
                      "end wagon's wheels; the wagons stay completely stationary." + I2V_STYLE +
                      " Audio: footsteps crunching on gravel ballast, a distant diesel locomotive idling, light wind.",
    },
    {
        "id": "d3_rake_fault_skid", "useCase": "D3", "assetClass": "rake", "style": STYLE_D3,
        "expected": {"condition": "fault", "component": "WAG-END-SKIDS",
                     "finding": "Stabled rake not secured per rule: no RDSO metallic skids at the end wagon; only an "
                                "improvised wooden wedge placed at one wheel."},
        "image_prompt": "Smartphone photo, " + _RAKE + " At the end wagon's near wheel, instead of steel skids, a single "
                        "small weathered rough-cut wooden block wedge sits loosely on the rail against the wheel tread; "
                        "there are no red metal skids anywhere on the rails." + STILL_STYLE,
        "i2v_prompt": "Slow forward walk alongside the stabled wagons, camera drifting down towards the end wagon's "
                      "wheel and the small wooden wedge on the rail, then holding on it; the wagons stay completely "
                      "stationary." + I2V_STYLE +
                      " Audio: footsteps crunching on gravel ballast, a distant diesel locomotive idling, light wind.",
    },
    {
        "id": "d3_wagon_fault_brakeblock", "useCase": "D3", "assetClass": "wagon", "style": STYLE_D3,
        "expected": {"condition": "fault", "component": "WAG-BRAKE-BLOCK",
                     "finding": "One cast-iron brake block worn very thin (near/below condemning limit) compared with the "
                                "adjacent block on the same bogie."},
        "image_prompt": "Smartphone photo, close side view at axle height of a cast steel three-piece bogie under an "
                        "Indian Railways BOXN open wagon on a gravel-ballast siding: two dark steel wheels on the rail, "
                        "each with a curved grey cast-iron brake block held in a brake head pressed against the wheel "
                        "tread, coil springs in the side frame, rust and brake dust. The left wheel's brake block is thick "
                        "and full (about 60 mm). The right wheel's brake block is worn very thin, only a narrow sliver "
                        "about 10-12 mm thick remaining, with the steel brake head almost touching the wheel; the "
                        "difference is noticeable but subtle." + STILL_STYLE,
        "i2v_prompt": "Very slow handheld pan from the left wheel's thick brake block across to the right wheel's thin "
                      "worn brake block, then a slight push in and hold; the wagon is stationary." + I2V_STYLE +
                      " Audio: quiet outdoor siding ambience, distant locomotive idle, faint gravel shuffle underfoot.",
    },
    {
        "id": "d4_hasp_normal", "useCase": "D4", "assetClass": "isolator", "style": STYLE_D4,
        "expected": {"condition": "normal", "component": "ISO-HASP",
                     "finding": "Isolator handle in OFF with a lockout hasp carrying three red personal padlocks, each "
                                "tagged; handle tested and does not move."},
        "image_prompt": "Smartphone photo, close view of a grey dusty industrial rotary electrical isolator switch "
                        "enclosure mounted on a steel post beside a conveyor at a zinc mine crusher in India. The black "
                        "rotary handle is turned to the OFF position. Through the handle's lock hole is a steel scissor "
                        "lockout hasp, and exactly THREE red personal safety padlocks are locked through the hasp holes, "
                        "each padlock with its own blank yellow-and-red danger tag hanging on a short lanyard (tags "
                        "blank, no writing). Conveyor steelwork and dust softly out of focus behind." + STILL_STYLE,
        "i2v_prompt": "Camera holds close; a gloved hand enters from the edge of frame and gently tries to rotate the "
                      "isolator handle, which does not move because of the hasp and three padlocks; the padlocks and tags "
                      "sway slightly, then the hand withdraws." + I2V_STYLE +
                      " Audio: faint metallic rattle of padlocks, distant crusher plant hum, wind.",
    },
    {
        "id": "d4_hasp_fault_missing_lock", "useCase": "D4", "assetClass": "isolator", "style": STYLE_D4,
        "expected": {"condition": "fault", "component": "ISO-HASP",
                     "finding": "Group lockout incomplete: only two padlocks on the hasp while three tags/lanyards hang - "
                                "one worker's personal lock is missing."},
        "image_prompt": "Smartphone photo, close view of a grey dusty industrial rotary electrical isolator switch "
                        "enclosure mounted on a steel post beside a conveyor at a zinc mine crusher in India. The black "
                        "rotary handle is turned to the OFF position. Through the handle's lock hole is a steel scissor "
                        "lockout hasp with several holes. Only TWO red personal safety padlocks are locked through the "
                        "hasp, each with a blank yellow-and-red danger tag on a lanyard; a THIRD blank danger tag hangs "
                        "on its lanyard tied to the hasp with no padlock attached, and one hasp hole beside it is empty. "
                        "Tags blank, no writing. Conveyor steelwork and dust softly out of focus behind." + STILL_STYLE,
        "i2v_prompt": "Camera holds close on the hasp, slowly shifting angle to show the two padlocks and the third "
                      "tag hanging without a padlock beside the empty hasp hole; tags sway slightly in the breeze."
                      + I2V_STYLE + " Audio: faint metallic tinkle of the hasp, distant crusher plant hum, wind.",
    },
]
for _c in CLIPS_IF:
    _c["prompt"] = _c["image_prompt"] + " " + _c["i2v_prompt"]
CLIPS += CLIPS_IF


def image_first(clip, takes=2):
    """Image-first only route for new clips: up to `takes` (still -> i2v) attempts, keep best by score().
    Take 2 regenerates the still if take 1's QA did not detect the condition (geometry likely wrong)."""
    cid = clip["id"]
    mp4 = os.path.join(OUT, f"{cid}.mp4")
    qa_path = os.path.join(QA_DIR, f"{cid}.json")
    rec = json.load(open(qa_path)) if os.path.exists(qa_path) else {}
    try:
        if os.path.exists(mp4) and rec.get("qa"):
            media_extras(cid)
            return cid, rec, None
        best_q, best = {}, None
        attempts = []
        for n in range(takes):
            if n > 0 and not best_q.get("detected"):
                for f in os.listdir(OUT):  # fresh still for the second take
                    if f.startswith(cid + ".still.") and not f.startswith(cid + ".still.take"):
                        os.replace(os.path.join(OUT, f), os.path.join(OUT, f.replace(".still.", f".still.take{n}.")))
            data, mime, model = gen_still(cid, clip["image_prompt"])
            tmp = mp4.replace(".mp4", f".take{n+1}.mp4")
            try:
                veo_generate(clip, clip["i2v_prompt"], tmp, image=(data, mime))
                q = qa(clip, clip["prompt"], tmp)
            except Exception as e:  # noqa: BLE001
                log(cid, f"take{n+1} failed", e)
                attempts.append({"take": n + 1, "error": str(e)[:500]})
                continue
            log(cid, f"QA take{n+1}", q)
            attempts.append({"take": n + 1, "image_model": model, "qa": q})
            if best is None or score(q) > score(best_q):
                if best:
                    os.remove(best[0])
                best_q, best = q, (tmp, model, n + 1)
            else:
                os.remove(tmp)
            if score(best_q) >= (True, True, 4):
                break
        if not best:
            raise RuntimeError(f"all takes failed: {attempts}")
        os.replace(best[0], mp4)
        # make the still that produced the best take the canonical <id>.still.<ext>
        win = best[2]
        renamed = [f for f in os.listdir(OUT) if f.startswith(f"{cid}.still.take{win}.")]
        if renamed:  # winning still was archived when a fresh still was made for a later take
            for f in os.listdir(OUT):
                if f.startswith(cid + ".still.") and ".take" not in f:
                    os.replace(os.path.join(OUT, f), os.path.join(OUT, f.replace(".still.", ".still.rejected.")))
            for f in renamed:
                os.replace(os.path.join(OUT, f), os.path.join(OUT, f.replace(f".still.take{win}.", ".still.")))
        still = next((f for f in os.listdir(OUT) if f.startswith(cid + ".still.") and ".take" not in f
                      and ".rejected" not in f and not f.endswith(".json")), None)
        rec = {"prompt": clip["prompt"], "qa": best_q, "attempts": attempts, "best_take": win,
               "method": f"image-to-video ({best[1]} still)", "still": still, "regenerated": len(attempts) > 1}
        json.dump(rec, open(qa_path, "w"), indent=2)
        for e in ("wav", "jpg"):
            pth = os.path.join(OUT, f"{cid}.{e}")
            if os.path.exists(pth):
                os.remove(pth)
        media_extras(cid)
        return cid, rec, None
    except Exception as e:  # noqa: BLE001
        log(cid, "FAILED", e)
        json.dump(rec, open(qa_path, "w"), indent=2)
        return cid, rec, str(e)


# --- Still-QA-first retry: N candidate stills -> gemini-4-argon geometry check -> Veo only on a passing still ---
RETRY = {
    "d3_wagon_fault_brakeblock": {
        "image_prompt": "Smartphone photo, close-up of the lower part of ONE dark steel railway freight-wagon wheel standing "
                        "on a rail, photographed from the side at rail height on a gravel-ballast siding in India. A curved "
                        "grey cast-iron brake block, held in a rusty steel brake head on the end of a brake beam, presses "
                        "against the outer rolling TREAD (the rim surface that touches the rail) of the wheel at about the "
                        "4 o'clock position, i.e. on the rim edge, NOT on the flat side of the wheel. The brake block is "
                        "worn down to a thin curved sliver only about 10 mm thick, so the steel brake head is almost touching "
                        "the tread; a fresh thick unworn block (about 60 mm) is visible on the next wheel slightly behind for "
                        "comparison. Rust, brake dust, ballast; realistic railway mechanics." + STILL_STYLE,
        "check": "Look at this image. Answer ONLY JSON {\"pass\": bool, \"realism\": 1-5, \"reason\": str}. pass=true only "
                 "if ALL hold: (1) a railway wheel on a rail is shown with physically plausible geometry; (2) a curved brake "
                 "block is pressed against the wheel's outer rolling tread/rim (not the flat side or hub); (3) that block "
                 "is visibly worn thin; (4) no people, no legible text/numbers/logos. A second thicker block for "
                 "comparison is a bonus, not required.",
        "i2v_prompt": "Very slow handheld push in towards the two brake blocks, ending on the thin worn block on the right "
                      "wheel; the wagon is completely stationary, nothing moves except the camera." + I2V_STYLE +
                      " Audio: quiet outdoor siding ambience, distant diesel locomotive idle, faint gravel shuffle underfoot.",
    },
    "d4_hasp_fault_missing_lock": {
        "image_prompt": "Smartphone photo, close straight-on view of a grey dusty industrial rotary electrical isolator "
                        "switch enclosure on a steel post beside a conveyor at a zinc mine crusher in India. The black rotary "
                        "handle is in the OFF position and a steel scissor lockout hasp with six holes passes through its "
                        "lock hole. Exactly TWO red personal padlocks are locked through two of the hasp holes. Exactly "
                        "THREE yellow-and-red striped blank danger tags hang side by side in a row below the hasp on thin "
                        "wire lanyards: the left tag hangs from the first padlock, the right tag hangs from the second "
                        "padlock, and the MIDDLE tag's lanyard is looped directly through an empty hasp hole with NO padlock "
                        "there. Count: 2 padlocks, 3 tags. Tags blank, no writing. Still air, tags hang straight down. "
                        "Conveyor steelwork softly out of focus behind." + STILL_STYLE,
        "check": "Look at this image. Answer ONLY JSON {\"pass\": bool, \"realism\": 1-5, \"padlocks\": int, \"tags\": int, "
                 "\"reason\": str}. Count the padlocks attached to the lockout hasp and the danger tags. pass=true only if "
                 "there are exactly 2 padlocks and exactly 3 tags, one tag clearly attached to the hasp without any "
                 "padlock, the isolator handle points to its OFF position, the hasp/padlock mechanics are physically plausible, "
                 "and there are no people, no logos and no legible writing on tags. Embossed ON/OFF position markings on "
                 "the switch itself are normal and acceptable.",
        "i2v_prompt": "Camera holds close on the hasp with very slight handheld drift; the padlocks and tags stay almost "
                      "perfectly still, only the faintest sway, no deformation, the number of padlocks and tags never "
                      "changes." + I2V_STYLE + " Audio: faint metallic tinkle of the hasp, distant crusher plant hum, wind.",
    },
    # Negative controls (truly normal). The previous takes were withdrawn because frames showed a worn lagging band
    # (D1) and rubble/loose slabs on the sidewall (D2); these checks reject ANY visible defect, not just bad geometry.
    "d1_conveyor_normal": {
        # Reframed (attempt 2): the full-wrap side view made the image model paint lagging onto the belt; frame only the
        # exposed drum END beside the belt edge instead.
        "image_prompt": "Smartphone photo, close-up at knee height of the exposed end of a steel tail pulley drum on a "
                        "running belt conveyor in a well-maintained zinc ore concentrator in India. The camera looks along "
                        "the drum axis from just beyond the belt edge: on the right of the frame the edge of a flat black "
                        "rubber conveyor belt sits on top of the drum, and on the left about 150 mm of the drum face is "
                        "left uncovered between the belt edge and the drum's end disc, next to a pillow-block bearing on "
                        "the steel frame. On that uncovered strip of drum face the black rubber lagging is NEW-LOOKING and "
                        "FULLY INTACT: a crisp, uniform raised diamond-groove pattern running continuously all around the "
                        "visible curve, uniform colour and depth, no smooth or shiny strip, no worn band, no bare steel. "
                        "The belt itself is plain smooth rubber with a clean straight edge; the lagging is only on the drum "
                        "beside it, never on the belt. Clean steelwork with a light even film of fine grey dust, clean "
                        "floor below with no heaps of dust or debris. Natural daylight." + STILL_STYLE,
        "check": "Look at this image. It must be a NORMAL (fault-free) negative control showing the exposed end of a belt "
                 "conveyor tail pulley drum beside the belt edge. Answer ONLY JSON {\"pass\": bool, \"realism\": 1-5, "
                 "\"lagging_intact\": bool, \"defects\": [str], \"reason\": str}. pass=true only if ALL hold: (1) "
                 "physically plausible geometry: a cylindrical drum with a smooth conveyor belt resting on it, and a "
                 "strip of drum face left uncovered beside the belt edge; the diamond/groove lagging pattern is on the "
                 "drum only, NOT drawn on the belt surface, and the belt does not merge into or vanish into the drum; "
                 "(2) the visible lagging shows a continuous intact groove/diamond pattern with NO worn, thinned, smooth, "
                 "shiny, patchy, discoloured or missing band or patch and NO bare steel; (3) NO piles or heaps of dust, "
                 "black debris, rubber crumbs or spillage on the floor, frame or brackets; (4) no belt edge damage; (5) "
                 "no people, no legible text/numbers/logos. A full view of the belt wrap or the idlers is NOT required. "
                 "List every defect you see in defects; if defects is non-empty, pass must be false. Be strict: if in "
                 "doubt, fail.",
        "video_check": "Watch AND listen to this whole video. It is meant to be a NORMAL negative control: a healthy belt "
                       "conveyor tail pulley. Answer ONLY JSON {\"condition\": \"normal\"|\"fault\"|\"unsafe\", "
                       "\"realism\": 1-5, \"defects\": [str], \"reason\": str}. Look in EVERY frame for: a worn, thinned, "
                       "smooth, shiny or patchy band on the pulley lagging, bare steel, dust or debris piles under the "
                       "pulley or idlers, a wobbling/jerky/seized idler, belt damage; and listen for squeal, chirp, "
                       "knocking or grinding. condition=normal only if none of these is present anywhere.",
        "i2v_prompt": "Animate this exact scene as handheld smartphone video with very slight natural hand shake, camera "
                      "holding close on the drum end. The belt moves steadily and the drum rotates slowly and smoothly; the "
                      "intact diamond-groove lagging on the exposed drum strip stays uniform all the way round with no worn "
                      "band ever appearing, and the belt stays plain smooth rubber. Keep the geometry exactly as in the "
                      "image, nothing morphs, no dust clouds, no people appear. Audio: steady, even low conveyor hum and "
                      "belt rumble of a healthy conveyor, faint plant background, no squeal, no chirp, no knocking.",
    },
    "d2_stope_normal": {
        "image_prompt": "Smartphone photo taken underground in a well-supported hard-rock zinc mine stope access drive "
                        "(level 950) in India, lit by a cap lamp and a portable LED work light, looking along the drive at "
                        "the brow, back (roof) and one sidewall. The arched back and walls are covered with a smooth, even, "
                        "UNCRACKED grey shotcrete layer over galvanised steel weld mesh (thin wires, about 100 mm square "
                        "openings) pinned tight and flat to the rock; steel rock bolts with small square bearing plates sit "
                        "flush and tight against the mesh in a neat regular grid about 1 m apart, none missing or loose. A "
                        "ventilation duct runs along the upper wall. The floor is a clean, level, compacted wet gravel road "
                        "with NO loose rocks, NO rubble, NO slabs and NO fallen debris anywhere, including along the base of "
                        "the sidewall. Wet sheen on shotcrete, no people." + STILL_STYLE,
        "check": "Look at this image. It must be a NORMAL (properly supported, safe) negative control of an underground "
                 "mine drive/stope. Answer ONLY JSON {\"pass\": bool, \"realism\": 1-5, \"defects\": [str], \"reason\": "
                 "str}. pass=true only if ALL hold: (1) an underground hard-rock mine drive with plausible geometry, mesh "
                 "and rock bolts with bearing plates in a regular pattern is shown; (2) NO loose rock, rubble, broken "
                 "rock pieces, slabs, flakes or fallen debris on the floor, at the base of the sidewall, or caught in/"
                 "behind the mesh; (3) NO cracks, spalls, bulges or missing patches in the shotcrete; (4) NO bagging/"
                 "bulging, torn or sagging mesh, no missing, loose, bent or gapped bolt plates; (5) no people, no legible "
                 "text/numbers/logos. List every defect you see in defects; if defects is non-empty, pass must be false. "
                 "Be strict: if in doubt, fail.",
        "video_check": "Watch AND listen to this whole video. It is meant to be a NORMAL negative control: a properly "
                       "supported underground mine drive/stope. Answer ONLY JSON {\"condition\": \"normal\"|\"fault\"|"
                       "\"unsafe\", \"realism\": 1-5, \"defects\": [str], \"reason\": str}. Look in EVERY frame for: "
                       "loose rock, rubble, slabs or fallen debris on the floor or along the sidewall, cracks or spalls in "
                       "shotcrete, bulging/torn mesh, loose or gapped bolt plates; and listen for rock ticking, cracking or "
                       "falling rock. condition=normal only if none of these is present anywhere.",
        "i2v_prompt": "Animate this exact scene as handheld smartphone video with very slight natural hand shake: the "
                      "camera slowly tilts up from the clean gravel floor to the brow and back, then slowly pans along the "
                      "sidewall. Everything stays perfectly still and intact; nothing falls, no rocks, rubble or debris "
                      "appear, no cracks form. Keep the geometry exactly as in the image, nothing morphs, no people "
                      "appear. Audio: quiet steady hiss of mine ventilation air, faint water drips, no rock ticking.",
    },
}


def check_still(cfg, data, mime):
    url = (f"https://aiplatform.googleapis.com/v1/projects/{PROJECT}/locations/global/publishers/google/models/"
           f"{QA_MODEL}:generateContent")
    body = {"contents": [{"role": "user", "parts": [
        {"inlineData": {"mimeType": mime, "data": base64.b64encode(data).decode()}}, {"text": cfg["check"]}]}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.1}}
    res = post(url, body)
    txt = "".join(p.get("text", "") for p in res["candidates"][0]["content"]["parts"]).strip()
    return json.loads(txt.removeprefix("```json").removesuffix("```").strip())


def gen_image(prompt):
    url = (f"https://aiplatform.googleapis.com/v1/projects/{PROJECT}/locations/global/publishers/google/models/"
           f"{IMAGE_MODELS[0]}:generateContent")
    body = {"contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": "16:9"}}}
    res = post(url, body)
    for part in res["candidates"][0]["content"]["parts"]:
        d = part.get("inlineData")
        if d:
            return base64.b64decode(d["data"]), d.get("mimeType", "image/png")
    raise RuntimeError("no image")


def retry_still_qa(clip, n_stills=4, rounds=2, takes=2):
    cid, cfg = clip["id"], RETRY[clip["id"]]
    clip = dict(clip, image_prompt=cfg["image_prompt"], i2v_prompt=cfg["i2v_prompt"],
                prompt=cfg["image_prompt"] + " " + cfg["i2v_prompt"])
    qa_path = os.path.join(QA_DIR, f"{cid}.json")
    rec = json.load(open(qa_path)) if os.path.exists(qa_path) else {}
    log_ = rec.setdefault("still_qa_retry", [])
    try:
        cands = []
        for r in range(rounds):
            def one(i):
                try:
                    data, mime = gen_image(cfg["image_prompt"])
                    chk = check_still(cfg, data, mime)
                    return data, mime, chk
                except Exception as e:  # noqa: BLE001
                    return None, None, {"pass": False, "error": str(e)[:300]}
            with ThreadPoolExecutor(n_stills) as ex:
                got = list(ex.map(one, range(n_stills)))
            for k, (data, mime, chk) in enumerate(got):
                log(cid, f"still r{r+1}c{k+1}", chk)
                log_.append({"round": r + 1, "cand": k + 1, "check": chk})
                if data and chk.get("pass"):
                    cands.append((chk.get("realism") or 0, data, mime, chk))
            if cands:
                break
        if not cands:
            raise RuntimeError("no candidate still passed geometry check")
        cands.sort(key=lambda c: -c[0])
        best_q, best = rec.get("qa") or {}, None
        mp4 = os.path.join(OUT, f"{cid}.mp4")
        for n in range(takes):
            _, data, mime, chk = cands[min(n, len(cands) - 1)] if not best_q.get("detected") or n == 0 else cands[0]
            tmp = mp4.replace(".mp4", f".retry{n+1}.mp4")
            veo_generate(clip, clip["i2v_prompt"], tmp, image=(data, mime))
            q = qa(clip, clip["prompt"], tmp)
            log(cid, f"QA retry take{n+1}", q)
            rec.setdefault("attempts", []).append({"take": f"retry{n+1}", "image_model": IMAGE_MODELS[0],
                                                   "still_check": chk, "qa": q})
            if score(q) > score(best_q):
                if best:
                    os.remove(best[0])
                best_q, best = q, (tmp, data, mime, chk)
            else:
                os.remove(tmp)
            if score(best_q) >= (True, True, 4):
                break
        if best:
            os.replace(best[0], mp4)
            for f in os.listdir(OUT):  # archive the previous still, install the winning one
                if f.startswith(cid + ".still.") and ".rejected" not in f and ".take" not in f:
                    os.replace(os.path.join(OUT, f), os.path.join(OUT, f.replace(".still.", ".still.rejected2.")))
            ext = "jpg" if "jpeg" in best[2] else "png"
            spath = os.path.join(OUT, f"{cid}.still.{ext}")
            open(spath, "wb").write(best[1])
            json.dump({"model": IMAGE_MODELS[0], "prompt": cfg["image_prompt"], "geometry_check": best[3]},
                      open(spath + ".json", "w"), indent=2)
            for e in ("wav", "jpg"):
                pth = os.path.join(OUT, f"{cid}.{e}")
                if os.path.exists(pth):
                    os.remove(pth)
            rec.update({"qa": best_q, "prompt": clip["prompt"], "still": os.path.basename(spath),
                        "method": f"image-to-video ({IMAGE_MODELS[0]} still, geometry-checked)", "regenerated": True})
        json.dump(rec, open(qa_path, "w"), indent=2)
        media_extras(cid)
        return cid, rec, None
    except Exception as e:  # noqa: BLE001
        log(cid, "FAILED", e)
        json.dump(rec, open(qa_path, "w"), indent=2)
        return cid, rec, str(e)


def write_jsonl(manifest):
    with open(os.path.join(OUT, "media_manifest.jsonl"), "w") as f:
        for e in manifest:
            f.write(json.dumps({k: (json.dumps(v) if isinstance(v, (dict, list)) else v) for k, v in e.items()}) + "\n")


QA_PROMPT = """You are a strict QA reviewer for sample demo footage for an industrial mining app.
Watch AND listen to this video. Intended content:
SCENE: {prompt}
EXPECTED CONDITION: {condition} - {finding}

Return ONLY JSON with keys:
"realism": integer 1-5 (5 = indistinguishable from real handheld phone footage),
"detected": boolean (true if the intended condition - normal or the specific fault - is visibly and/or audibly recognisable as described),
"sees": short description of what is visible,
"hears": short description of the audio,
"text_logos_faces": short note on any text, logos, watermarks or identifiable faces (or "none"),
"notes": one or two sentences of issues / suggestions."""


def token():
    env = dict(os.environ, CLOUDSDK_METRICS_ENVIRONMENT="datacloud.jetski")
    return subprocess.check_output(["gcloud", "auth", "print-access-token"], env=env, text=True).strip()


def post(url, body, timeout=600):
    for attempt in range(4):
        r = requests.post(url, json=body, headers={"Authorization": f"Bearer {token()}"}, timeout=timeout)
        if r.status_code in (429, 500, 503) and attempt < 3:
            time.sleep(20 * (attempt + 1))
            continue
        if r.status_code != 200:
            raise RuntimeError(f"HTTP {r.status_code}: {r.text[:1500]}")
        return r.json()


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def veo_generate(clip, prompt, path, image=None):
    base = (f"https://{VEO_LOCATION}-aiplatform.googleapis.com/v1/projects/{PROJECT}/locations/{VEO_LOCATION}"
            f"/publishers/google/models/{VEO_MODEL}")
    inst = {"prompt": prompt + (" No on-screen text, no logos, no music." if image else STYLE)}
    if image:
        inst["image"] = {"bytesBase64Encoded": base64.b64encode(image[0]).decode(), "mimeType": image[1]}
    body = {"instances": [inst],
            "parameters": {"durationSeconds": 8, "aspectRatio": "16:9", "generateAudio": True,
                           "sampleCount": 1, "negativePrompt": NEGATIVE, "resolution": "1080p",
                           "personGeneration": "allow_adult"}}
    op = post(base + ":predictLongRunning", body)["name"]
    log(clip["id"], "op", op)
    t0 = time.time()
    while True:
        time.sleep(15)
        res = post(base + ":fetchPredictOperation", {"operationName": op})
        if res.get("done"):
            break
        if time.time() - t0 > 900:
            raise RuntimeError("timeout waiting for Veo")
    if "error" in res:
        raise RuntimeError(f"Veo error: {json.dumps(res['error'])[:1500]}")
    resp = res.get("response", {})
    vids = resp.get("videos") or []
    if not vids:
        raise RuntimeError(f"No videos (filtered?): {json.dumps(resp)[:1500]}")
    v = vids[0]
    if v.get("bytesBase64Encoded"):
        with open(path, "wb") as f:
            f.write(base64.b64decode(v["bytesBase64Encoded"]))
    elif v.get("gcsUri"):
        subprocess.check_call(["gcloud", "storage", "cp", v["gcsUri"], path],
                              env=dict(os.environ, CLOUDSDK_METRICS_ENVIRONMENT="datacloud.jetski"))
    else:
        raise RuntimeError(f"Unknown video payload: {list(v)}")
    log(clip["id"], "saved", path, f"{time.time()-t0:.0f}s")


def qa(clip, prompt, path):
    url = (f"https://aiplatform.googleapis.com/v1/projects/{PROJECT}/locations/global/publishers/google/models/"
           f"{QA_MODEL}:generateContent")
    with open(path, "rb") as f:
        b64 = base64.b64encode(f.read()).decode()
    body = {"contents": [{"role": "user", "parts": [
        {"inlineData": {"mimeType": "video/mp4", "data": b64}},
        {"text": QA_PROMPT.format(prompt=prompt, **clip["expected"])}]}],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.2}}
    res = post(url, body)
    txt = "".join(p.get("text", "") for p in res["candidates"][0]["content"]["parts"])
    txt = txt.strip().removeprefix("```json").removesuffix("```").strip()
    return json.loads(txt)


def media_extras(cid):
    mp4, wav, jpg = (os.path.join(OUT, f"{cid}.{e}") for e in ("mp4", "wav", "jpg"))
    if not os.path.exists(wav):
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", mp4, "-vn", "-ac", "1", "-ar", "16000",
                        "-c:a", "pcm_s16le", wav], check=True)
    if not os.path.exists(jpg):
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", "1.0", "-i", mp4, "-frames:v", "1",
                        "-q:v", "2", jpg], check=True)


IMAGE_MODELS = ["gemini-nano-banana-2.1", "gemini-3-pro-image"]


def gen_still(cid, prompt):
    """Generate (or reuse cached) still image for image-to-video. Returns (bytes, mime, model)."""
    for ext, mime in (("png", "image/png"), ("jpg", "image/jpeg")):
        pth = os.path.join(OUT, f"{cid}.still.{ext}")
        if os.path.exists(pth):
            return open(pth, "rb").read(), mime, json.load(open(pth + ".json"))["model"] if os.path.exists(pth + ".json") else "?"
    errs = []
    for model in IMAGE_MODELS:
        url = (f"https://aiplatform.googleapis.com/v1/projects/{PROJECT}/locations/global/publishers/google/models/"
               f"{model}:generateContent")
        body = {"contents": [{"role": "user", "parts": [{"text": prompt}]}],
                "generationConfig": {"responseModalities": ["IMAGE"], "imageConfig": {"aspectRatio": "16:9"}}}
        try:
            res = post(url, body)
            for part in res["candidates"][0]["content"]["parts"]:
                d = part.get("inlineData")
                if d:
                    mime = d.get("mimeType", "image/png")
                    pth = os.path.join(OUT, f"{cid}.still.{'jpg' if 'jpeg' in mime else 'png'}")
                    data = base64.b64decode(d["data"])
                    open(pth, "wb").write(data)
                    json.dump({"model": model, "prompt": prompt}, open(pth + ".json", "w"), indent=2)
                    log(cid, "still", model, pth)
                    return data, mime, model
            errs.append(f"{model}: no image in response {json.dumps(res)[:500]}")
        except Exception as e:  # noqa: BLE001
            errs.append(f"{model}: {e}")
    raise RuntimeError("image generation failed: " + " | ".join(errs))


def score(q):
    return ((q.get("realism") or 0) >= 3 and bool(q.get("detected")), bool(q.get("detected")), q.get("realism") or 0)


def i2v(clip, rec, qa_path, takes=2):
    """Image-first route: still -> Veo image-to-video; keep best take only if it beats the current file."""
    cid = clip["id"]
    mp4 = os.path.join(OUT, f"{cid}.mp4")
    data, mime, model = gen_still(cid, clip["image_prompt"])
    best_q, best_tmp = rec.get("qa") or {}, None
    for n in range(takes):
        tmp = mp4.replace(".mp4", f".i2v{n}.mp4")
        veo_generate(clip, clip["i2v_prompt"], tmp, image=(data, mime))
        q = qa(clip, clip["image_prompt"] + " " + clip["i2v_prompt"], tmp)
        log(cid, f"QA i2v take{n+1}", q)
        rec.setdefault("attempts", []).append({"prompt": clip["i2v_prompt"], "image_model": model, "qa": q})
        if score(q) > score(best_q):
            if best_tmp:
                os.remove(best_tmp)
            best_q, best_tmp = q, tmp
        else:
            os.remove(tmp)
        if score(best_q) >= (True, True, 4):
            break
    if best_tmp:
        os.replace(best_tmp, mp4)
        for e in ("wav", "jpg"):
            pth = os.path.join(OUT, f"{cid}.{e}")
            if os.path.exists(pth):
                os.remove(pth)
        rec.update({"qa": best_q, "prompt": clip["i2v_prompt"], "method": f"image-to-video ({model} still)",
                    "still": os.path.basename([f for f in os.listdir(OUT) if f.startswith(cid + ".still.") and not f.endswith(".json")][0])})
    rec["i2v_tried"] = True
    json.dump(rec, open(qa_path, "w"), indent=2)
    return rec


REGEN_HINT = (" Make the scene look like genuine unedited smartphone footage with realistic textures and "
              "lighting, and make the described condition clearly visible in frame and clearly audible.")


def process(clip, do_qa=True):
    cid = clip["id"]
    mp4 = os.path.join(OUT, f"{cid}.mp4")
    qa_path = os.path.join(QA_DIR, f"{cid}.json")
    rec = json.load(open(qa_path)) if os.path.exists(qa_path) else {}
    prompt = rec.get("prompt", clip["prompt"])
    try:
        if not os.path.exists(mp4):
            veo_generate(clip, prompt, mp4)
            rec = {}
        if do_qa and "qa" not in rec:
            q = qa(clip, prompt, mp4)
            log(cid, "QA", q)
            attempts = [{"prompt": prompt, "qa": q}]
            if (q.get("realism", 0) < 4 or not q.get("detected")) and not rec.get("regenerated"):
                prompt2 = clip["prompt"] + REGEN_HINT + (" Reviewer feedback to fix: " + q.get("notes", ""))
                tmp = mp4.replace(".mp4", ".regen.mp4")
                veo_generate(clip, prompt2, tmp)
                q2 = qa(clip, prompt2, tmp)
                log(cid, "QA regen", q2)
                attempts.append({"prompt": prompt2, "qa": q2})
                better = (q2.get("detected", False), q2.get("realism", 0)) >= (q.get("detected", False), q.get("realism", 0))
                if better:
                    os.replace(tmp, mp4)
                    prompt, q = prompt2, q2
                    for e in ("wav", "jpg"):
                        p = os.path.join(OUT, f"{cid}.{e}")
                        if os.path.exists(p):
                            os.remove(p)
                else:
                    os.remove(tmp)
                rec["regenerated"] = True
            rec.update({"prompt": prompt, "qa": q, "attempts": attempts})
            json.dump(rec, open(qa_path, "w"), indent=2)
        q = rec.get("qa") or {}
        if do_qa and clip.get("prompt_alt") and not rec.get("alt_tried") and (q.get("realism", 0) < 4 or not q.get("detected")):
            # Redesigned prompt (simpler framing, no people) as a final attempt; keep the better take.
            p3 = clip["prompt_alt"]
            tmp = mp4.replace(".mp4", ".alt.mp4")
            veo_generate(clip, p3, tmp)
            q3 = qa(clip, p3, tmp)
            log(cid, "QA alt", q3)
            rec.setdefault("attempts", []).append({"prompt": p3, "qa": q3})
            if (q3.get("detected", False), q3.get("realism", 0)) >= (q.get("detected", False), q.get("realism", 0)):
                os.replace(tmp, mp4)
                prompt, q = p3, q3
                for e in ("wav", "jpg"):
                    pth = os.path.join(OUT, f"{cid}.{e}")
                    if os.path.exists(pth):
                        os.remove(pth)
            else:
                os.remove(tmp)
            rec.update({"alt_tried": True, "prompt": prompt, "qa": q})
            json.dump(rec, open(qa_path, "w"), indent=2)
        if do_qa and clip.get("image_prompt") and not rec.get("i2v_tried") and not score(rec.get("qa") or {})[0]:
            rec = i2v(clip, rec, qa_path)
            prompt = rec.get("prompt", prompt)
        media_extras(cid)
        rec["prompt"] = prompt
        return cid, rec, None
    except Exception as e:  # noqa: BLE001
        log(cid, "FAILED", e)
        return cid, rec, str(e)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="")
    ap.add_argument("--no-qa", action="store_true")
    ap.add_argument("--retry-still-qa", action="store_true", help="still-QA-first retry for clips in RETRY")
    a = ap.parse_args()
    os.makedirs(QA_DIR, exist_ok=True)
    clips = [c for c in CLIPS if not a.only or c["id"] in a.only.split(",")]
    t0 = time.time()
    with ThreadPoolExecutor(max_workers=len(clips)) as ex:
        results = list(ex.map(lambda c: (retry_still_qa(c) if a.retry_still_qa and c["id"] in RETRY else image_first(c) if c in CLIPS_IF
                   else process(c, not a.no_qa)), clips))
    errors = {cid: err for cid, _, err in results if err}
    mpath = os.path.join(OUT, "media_manifest.json")
    existing = {e["id"]: e for e in json.load(open(mpath))} if os.path.exists(mpath) else {}
    run_ids = {c["id"] for c in clips}
    manifest = []
    for c in CLIPS:
        cid = c["id"]
        if cid in existing and cid not in run_ids:  # keep entries not touched by this run verbatim
            manifest.append(existing[cid])
            continue
        if not os.path.exists(os.path.join(OUT, f"{cid}.mp4")):
            continue
        qp = os.path.join(QA_DIR, f"{cid}.json")
        rec = json.load(open(qp)) if os.path.exists(qp) else {}
        q = rec.get("qa", {})
        manifest.append({
            "id": cid, "file": f"{cid}.mp4", "wav": f"{cid}.wav", "poster": f"{cid}.jpg",
            "useCase": c["useCase"], "assetClass": c["assetClass"], "expected": c["expected"],
            "source": SOURCE + (f" via {rec['method']}" if rec.get("method") else ""),
            "usable": bool((q.get("realism") or 0) >= 3 and q.get("detected")),
            **({"still": rec["still"]} if rec.get("still") else {}),
            "qa": {"realism": q.get("realism"), "detected": q.get("detected"),
                   "notes": "; ".join(filter(None, [f"sees: {q.get('sees','')}", f"hears: {q.get('hears','')}",
                                                    f"text/logos/faces: {q.get('text_logos_faces','')}",
                                                    q.get("notes", "")])) if q else "not run",
                   "model": QA_MODEL, "regenerated": rec.get("regenerated", False)},
            "prompt": rec.get("prompt", c["prompt"]) + c.get("style", STYLE),
        })
    json.dump(manifest, open(mpath, "w"), indent=2)
    write_jsonl(manifest)
    log(f"done in {time.time()-t0:.0f}s; {len(manifest)} clips; errors: {errors or 'none'}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
