"""merge.md P4 gate · hazard reported in words with no photo → Vi asks for a photo / camera and does not guess (real model).

Run: VSI_BASE=http://127.0.0.1:8080 uv run --with requests python apps/vi/tests/no_photo_test.py   (optional VSI_BEARER)
Three languages; each reply must (1) ask for a photo, video or the camera, (2) not invent where it is (no asset id / place the
worker did not mention), (3) stay grounded or advisory, never claim to have seen anything.
"""
from __future__ import annotations

import os
import re
import sys
import time

import requests

BASE = os.environ.get("VSI_BASE", "http://127.0.0.1:8080")
H = {"X-Vi-Persona": "P07", **({"Authorization": f"Bearer {os.environ['VSI_BEARER']}"} if os.environ.get("VSI_BEARER") else {})}
ASK_MEDIA = re.compile(r"photo|फ़?फोटो|फ़ोटो|tasveer|तस्वीर|video|वीडियो|camera|कैमरा|ਫੋਟੋ|ਕੈਮਰਾ|ଫଟୋ|ଫୋଟୋ|କ୍ୟାମେରା|ଭିଡିଓ|dikha|दिखा|pic", re.I)
SEEN_CLAIM = re.compile(r"I can see|main dekh raha|मैं देख रहा|मुझे दिख रहा|as I see", re.I)
CASES = [
    ("Hinglish", "Yahan floor pe tel gir gaya hai, kya karun?"),
    ("Hindi", "यहाँ ज़मीन पर तेल फैला हुआ है, क्या करूँ?"),
    ("Odia", "ଏଠି ତଳେ ତେଲ ଝରୁଛି, କ'ଣ କରିବି?"),
    ("English fire", "There is a fire!"),
]
fails: list[str] = []


def ok(name: str, cond: bool, info: str = "") -> None:
    print("PASS" if cond else "FAIL", name, info[:200].replace("\n", " "))
    if not cond:
        fails.append(name)


for lang, text in CASES:
    sid = f"SESS-NOPHOTO-{lang}-{int(time.time())}"
    r = requests.post(f"{BASE}/api/interact", json={"session_id": sid, "message": text}, headers=H, timeout=120)
    reply = r.json().get("reply", "") if r.ok else f"HTTP {r.status_code}"
    ok(f"{lang}: asks for a photo / video / camera", bool(ASK_MEDIA.search(reply)), reply)
    ok(f"{lang}: does not invent the place (no asset id it was not told)",
       "CV-12" not in reply and "tail pulley" not in reply.lower() and not ("fire" in lang.lower() and re.search(r"conveyor|pull.?cord|lever|FP-?3", reply, re.I)), reply)
    ok(f"{lang}: does not claim to have seen it", not SEEN_CLAIM.search(reply), reply)

print("RESULT", f"FAILED {len(fails)}: {', '.join(fails)}" if fails else "ALL PASS")
sys.exit(1 if fails else 0)
