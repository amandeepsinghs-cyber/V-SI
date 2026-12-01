"""Pre-generate the 3D views for the demo machines (deferred L4) so the first tap in a demo is instant.

The 3D view is cached by (machine name, focus part) in the app's chat database, which survives restarts (state volume) and is not
cleared by the demo resets. This calls the same endpoint the phone calls, with the same names the app sends
(asset name + component name, or "Key components").

Run from services/api:
  VSI_BASE=https://preview---vsi-ahumzlc6wa-el.a.run.app VSI_BEARER=$(VSI_URL=... infra/cloudrun/iap_test_token.sh) \
    uv run --with requests python ../../infra/cloudrun/warm_3d.py
"""
from __future__ import annotations

import os
import pathlib
import sys
import time

import requests

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[2] / "services" / "api"))
from app.v2 import api as v2  # noqa: E402

BASE = os.environ.get("VSI_BASE", "http://127.0.0.1:8080")
HDR = {"X-Vi-Persona": os.environ.get("VSI_PERSONA", "P07")}
if os.environ.get("VSI_BEARER"):
    HDR["Authorization"] = f"Bearer {os.environ['VSI_BEARER']}"


def main() -> int:
    k = v2.kb()
    jobs = []
    for d in k["demos"]:
        a = k["assets"].get(d.get("assetId") or "")
        if a:
            jobs += [(a["name"], "Key components")] + [(a["name"], c["name"]) for c in a.get("components", [])]
    ok = fail = 0
    for name, focus in jobs:
        t = time.time()
        try:
            r = requests.post(f"{BASE}/api/assets/generate-3d", json={"machine_name": name, "focus_action": focus}, headers=HDR, timeout=180)
            r.raise_for_status()
            reused = r.json().get("reused_from_cache")
            ok += 1
            print(f"OK   {time.time() - t:5.1f}s {'cached ' if reused else 'created'} {name} · {focus}")
        except Exception as e:  # noqa: BLE001
            fail += 1
            print(f"FAIL {name} · {focus}: {str(e)[:120]}")
    print("RESULT", "ALL PASS" if not fail else f"FAILED {fail}", f"({ok}/{len(jobs)} warm)")
    return 1 if fail else 0


if __name__ == "__main__":
    sys.exit(main())
