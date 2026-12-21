"""I-76 gate · the fire scene with the owner's demo assets (real models; local or preview server).

Run:  VSI_BASE=http://127.0.0.1:8080 VI_ASSETS=<folder with 04b_conveyor_fire_video.mp4 and 05_fire_extinguishers_4_types.jpg> \
        uv run --with requests --with websockets python apps/vi/tests/fire_flow_test.py      (optional VSI_BEARER)
  (a) the fire clip is checked → stop / alarm first, the nearest fire point (FP-3, to the left) named, cited from VSI-FIRE-SOP-01
  (b) Live is told that result (as the phone does) → Vi tells the worker where the extinguishers are
  (c) the worker is unsure which extinguisher → Vi asks to point the camera at them
  (d) camera on the four extinguishers → Vi names CO2 or Dry Powder for this fire (not Water / Foam) and starts P.A.S.S.
"""
from __future__ import annotations

import asyncio
import base64
import json
import os
import re
import subprocess
import sys
import tempfile
import time

import requests
import websockets

BASE = os.environ.get("VSI_BASE", "http://127.0.0.1:8080")
WS = BASE.replace("https://", "wss://").replace("http://", "ws://") + "/api/v2/live/ws"
HDR = {"Authorization": f"Bearer {os.environ['VSI_BEARER']}"} if os.environ.get("VSI_BEARER") else {}
ASSETS = os.environ.get("VI_ASSETS", "")
fails: list[str] = []


def ok(name: str, cond: bool, info: str = "") -> None:
    print("PASS" if cond else "FAIL", name, info[:260].replace("\n", " "))
    if not cond:
        fails.append(name)


def deep_check_fire() -> str:
    path = os.path.join(ASSETS, "04b_conveyor_fire_video.mp4")
    with open(path, "rb") as f:
        r = requests.post(f"{BASE}/api/interact/media", headers={**HDR, "X-Vi-Persona": "P07"}, timeout=180,
                          data={"session_id": f"fire-{int(time.time())}", "message": "Belt pe aag lag gayi hai, kya karun?"},
                          files={"file": ("04b_conveyor_fire_video.mp4", f, "video/mp4")})
    r.raise_for_status()
    d = r.json()
    msgs = d.get("messages") or [d.get("message") or d]
    text = " ".join((m.get("text") or "") for m in msgs if isinstance(m, dict))
    return text + " " + json.dumps(d, ensure_ascii=False)[:4000]


def frames_of(path: str) -> list[str]:
    with tempfile.TemporaryDirectory() as td:
        out = os.path.join(td, "f.jpg")
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", path, "-vf", "scale=640:-1", "-q:v", "5", out], check=True, stdin=subprocess.DEVNULL)
        b = base64.b64encode(open(out, "rb").read()).decode()
    return [b] * 6


async def recv_turn(ws, timeout: float = 45.0) -> str:
    txt, end = "", time.time() + timeout
    while time.time() < end:
        try:
            raw = await asyncio.wait_for(ws.recv(), timeout=max(0.1, end - time.time()))
        except asyncio.TimeoutError:
            break
        if isinstance(raw, bytes):
            continue
        m = json.loads(raw)
        if m.get("type") == "transcript" and m.get("role") == "model":
            txt += m.get("text", "")
        if m.get("type") == "turn_complete" and txt.strip():
            # Vi may answer in two turns (tool call first): collect a short follow-up too
            stop = time.time() + 8  # a short follow-up only; never wait forever on streamed audio
            try:
                while time.time() < stop:
                    raw = await asyncio.wait_for(ws.recv(), timeout=max(0.1, min(4, stop - time.time())))
                    if isinstance(raw, bytes):
                        continue
                    m = json.loads(raw)
                    if m.get("type") == "transcript" and m.get("role") == "model":
                        txt += m.get("text", "")
            except asyncio.TimeoutError:
                pass
            break
    return txt


async def live_flow(finding: str) -> None:
    async with websockets.connect(f"{WS}?demoId=D1&ui=vi&greet=0", additional_headers=HDR, max_size=None) as ws:
        while True:
            raw = await ws.recv()
            if not isinstance(raw, bytes) and json.loads(raw).get("type") == "ready":
                break
        # (0a) generic fire only SAID (no conveyor mentioned), camera off → general alarm + ask for video/photo; NO conveyor/pull-cord/FP-3 assumption
        await ws.send(json.dumps({"type": "text", "text": "There is a fire!"}))
        z0 = await recv_turn(ws)
        ok("0a: generic fire said → asks for a video / photo / camera", bool(re.search(r"camera|video|photo|picture|show", z0, re.I)), z0)
        ok("0a: generic fire said → general alarm / evacuate line", bool(re.search(r"alarm|evacuate|safe|clear|call point", z0, re.I)), z0)
        ok("0a: generic fire said → does NOT assume conveyor / pull-cord / lever / FP-3", not re.search(r"conveyor|pull.?cord|lever|CV-?12|FP-?3|fire.?point", z0, re.I), z0)
        # (0b) conveyor fire explicitly SAID, camera off → stop-and-alarm + ask for a video / photo; no fire point yet (I-78)
        await ws.send(json.dumps({"type": "text", "text": "Conveyor belt pe aag lag gayi hai!"}))
        z = await recv_turn(ws)
        ok("0b: conveyor fire said → asks for a video / photo / camera", bool(re.search(r"camera|कैमरा|video|वीडियो|photo|फोटो|tasveer", z, re.I)), z)
        ok("0b: conveyor fire said → stop / alarm first", bool(re.search(r"pull.?cord|emergency stop|rok|रोक|alarm|अलार्म", z, re.I)), z)
        ok("0b: conveyor fire said → no fire point before seeing it", not re.search(r"FP-?3|fire.?point", z, re.I), z)
        await ws.send(json.dumps({"type": "text", "text": (
            f"[The worker just sent a video. Vi's deep check of it is on their screen: \"{finding[:500]}\". Tell them the result briefly in "
            "their language, keep the safety-first line, and ask what they want to do next.]")}))
        b = await recv_turn(ws)
        ok("b: Live tells the worker where the extinguishers are (FP-3 / to the left)", bool(re.search(r"FP-?3|left|बाएं|बायें|बाईं|baayen|bayen", b, re.I)), b)
        await ws.send(json.dumps({"type": "text", "text": "Mujhe samajh nahi aa raha, wahan bahut saare extinguisher hain. Kaunsa uthaun?"}))
        c = await recv_turn(ws)
        ok("c: Vi asks to see them or names the one right one (Dry Powder)", bool(re.search(r"camera|कैमरा|dikha|दिखा|point|dry powder|पाउडर", c, re.I)) and not re.search(r"dono|both|either|koi bhi|दोनों", c, re.I), c)
        await ws.send(json.dumps({"type": "camera", "on": True}))
        for fr in frames_of(os.path.join(ASSETS, "05_fire_extinguishers_4_types.jpg")):
            await ws.send(json.dumps({"type": "frame", "data": fr}))
            await asyncio.sleep(0.5)
        await ws.send(json.dumps({"type": "text", "text": "Yeh dekho, camera mein chaar extinguisher hain. Inme se kaunsa?"}))
        print("… frames sent, asking which extinguisher", flush=True)
        d = await recv_turn(ws, 60)
        ok("d: Vi names CO2 or Dry Powder for this fire", bool(re.search(r"CO2|CO₂|carbon|कार्बन|dry powder|powder|पाउडर|ड्राई", d, re.I)), d)
        bad = [x for x in re.split(r"[.।!?]", d) if re.search(r"water|foam|paani|पानी|फोम", x, re.I) and not re.search(r"nahi|nahin|mat|never|not|na |नहीं|मत|ना ", x, re.I)]
        ok("d: Vi does not recommend Water or Foam", not bad, " | ".join(bad) or d)
        ok("d: Vi names ONE extinguisher (Dry Powder), not 'either / both'", bool(re.search(r"dry powder|powder|पाउडर|ड्राई", d, re.I)) and not re.search(r"dono|both|either|koi bhi|कोई भी|दोनों|\bya\b.{0,20}(CO2|CO₂)|(CO2|CO₂).{0,20}\bya\b", d, re.I), d)
        ok("d: Vi starts P.A.S.S. / the pin", bool(re.search(r"P\.?A\.?S\.?S|pin|पिन", d, re.I)), d)
        await ws.send(json.dumps({"type": "end"}))


async def live_camera_flow() -> None:
    """I-86: the worker opens the Live camera on the fire and says nothing — Vi must look and speak by itself,
    location-aware (building / main hall / fire point / four extinguishers) without naming the type yet."""
    with tempfile.TemporaryDirectory() as td:
        out = os.path.join(td, "f.jpg")
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-ss", "3", "-i", os.path.join(ASSETS, "04b_conveyor_fire_video.mp4"),
                        "-frames:v", "1", "-vf", "scale=640:-1", "-q:v", "5", out], check=True, stdin=subprocess.DEVNULL)
        fr = base64.b64encode(open(out, "rb").read()).decode()
    async with websockets.connect(f"{WS}?demoId=D1&ui=vi&greet=0", additional_headers=HDR, max_size=None) as ws:
        while True:
            raw = await ws.recv()
            if not isinstance(raw, bytes) and json.loads(raw).get("type") == "ready":
                break
        await ws.send(json.dumps({"type": "text", "text": "Conveyor belt pe aag lag gayi hai!"}))
        await recv_turn(ws)
        await ws.send(json.dumps({"type": "camera", "on": True}))
        async def feed() -> None:
            for _ in range(40):
                await ws.send(json.dumps({"type": "frame", "data": fr}))
                await asyncio.sleep(1.0)
        feeder = asyncio.create_task(feed())
        e = await recv_turn(ws, 60)  # nothing is said: Vi must speak on its own
        feeder.cancel()
        ok("e: camera on, worker silent → Vi speaks by itself", bool(e.strip()), e or "(silence)")
        ok("e: location-aware (building / main hall / fire point)", bool(re.search(r"Building 2|building|main hall|hall|FP-?3|fire.?point|location|लोकेशन", e, re.I)), e)
        ok("e: says there are four extinguishers", bool(re.search(r"four|4|chaar|char |चार", e, re.I)), e)
        await ws.send(json.dumps({"type": "end"}))


def main() -> int:
    if not ASSETS or not os.path.exists(os.path.join(ASSETS, "04b_conveyor_fire_video.mp4")):
        print("RESULT SKIPPED (set VI_ASSETS to the demo asset folder)")
        return 0
    a = deep_check_fire()
    ok("a: fire clip → stop / alarm first", bool(re.search(r"pull.?cord|emergency stop|stop|रोक|alarm|अलार्म", a, re.I)), a[:400])
    ok("a: fire clip → nearest fire point named", bool(re.search(r"FP-?3|fire.point|fire-point", a, re.I)), a[:400])
    ok("a: cites the verified fire SOP", "VSI-FIRE-SOP-01" in a, a[:200])
    m = re.search(r'"reply": "([^"]+)"', a)
    finding = (m.group(1) if m else a)[:500]
    asyncio.run(live_flow(finding))
    asyncio.run(live_camera_flow())
    print("RESULT", f"FAILED {len(fails)}: {', '.join(fails)}" if fails else "ALL PASS")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
