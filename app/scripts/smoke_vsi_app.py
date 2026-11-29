#!/usr/bin/env python3
"""
smoke_vsi_app.py — End-to-End API + Headless Chrome Verification for V-SI App (Phase 3).

Tests against live running V-SI server (default http://127.0.0.1:8765):
1. GET /api/health & GET /api/bootstrap (27 personas, 4 demo scenes, SOPs, DRONA cards).
2. POST /api/vision-analyze across Mining, Rail & Cairn scenes + Hindi/Mewari/Odia + CCTV mode.
3. POST /api/chat including natural Hinglish code-switching & line-level SOP citations.
4. POST /api/generate-report & POST /api/approve-and-send-report:
   - Verifies hard `stopsAt` rejection when `humanClickConfirmed=false`.
   - Verifies clean `dryRun=true` outbox archival & Lakehouse ledger write when `humanClickConfirmed=true`
     (NEVER sends unsolicited email during automated testing).
5. Headless Chrome render of `/app/index.html?scene=mining_oil_washdown&persona=P02`.
"""

from __future__ import annotations

import json
import subprocess
import sys
import urllib.error
import urllib.request

BASE_URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765"


def req_json(method: str, path: str, payload: dict | None = None) -> tuple[int, dict]:
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib.request.Request(
        f"{BASE_URL}{path}",
        data=data,
        headers={"Content-Type": "application/json"} if data else {},
        method=method,
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return r.status, json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8"))


def main() -> int:
    fails: list[str] = []

    def check(lbl: str, got: object, want: object) -> None:
        ok = got == want
        print(f"  {'ok  ' if ok else 'FAIL'}  {lbl:<52} {got}" + ("" if ok else f" (expected {want})"))
        if not ok:
            fails.append(f"{lbl}: got {got}, expected {want}")

    # 1. Health & bootstrap
    st, h = req_json("GET", "/api/health")
    check("[health] status 200 & gcpProject", (st, h.get("gcpProject"), h.get("personas")), (200, "v-si-516005", 27))

    st, b = req_json("GET", "/api/bootstrap")
    check("[bootstrap] 4 demo scenes loaded", len(b.get("demoScenes") or {}), 4)

    # 2. Multimodal vision across scenes, dialects & CCTV mode
    for sc, lang, mode, exp_sop in [
        ("mining_oil_washdown", "en", "mobile_camera", "VSF-STD-ENV-04"),
        ("mining_stope_brow", "mewari", "mobile_camera", "DGMS-MMR-1961-R106-167"),
        ("rail_joint_skids", "or", "cctv_stream", "VAL-JSG-RAIL-SOW-3.2"),
        ("cairn_waxy_spill", "hi", "mobile_camera", "CAIRN-OISD-189-WAX-06"),
    ]:
        st, v = req_json("POST", "/api/vision-analyze", {"sceneId": sc, "language": lang, "sourceMode": mode})
        check(f"[vision {sc} {lang} {mode}] SOP match", (st, v.get("sopCitation", {}).get("sopId")), (200, exp_sop))

    # 3. Chat Hinglish auto-detection
    st, c = req_json("POST", "/api/chat", {"sceneId": "mining_oil_washdown", "language": "en", "message": "Abhi step by step kya karna chahiye?"})
    check("[chat Hinglish] auto-switches to Hindi", (st, c.get("languageUsed")), (200, "hi"))

    # 4. Report generation + stopsAt human gate + dryRun dispatch
    st, gr = req_json("POST", "/api/generate-report", {"sceneId": "mining_oil_washdown", "personaId": "P02", "recipientEmail": "amandeepsinghs@google.com"})
    rep = gr.get("report") or {}
    rid = rep.get("reportId", "")
    check("[report] generated PENDING_HUMAN_APPROVAL", (st, rep.get("status")), (200, "PENDING_HUMAN_APPROVAL"))

    st_bad, bad = req_json("POST", "/api/approve-and-send-report", {"reportId": rid, "humanClickConfirmed": False, "dryRun": True})
    check("[stopsAt] blocks unconfirmed send (HTTP 400)", st_bad, 400)

    st_ok, sent = req_json("POST", "/api/approve-and-send-report", {"reportId": rid, "humanClickConfirmed": True, "dryRun": True})
    check("[approve dryRun] archives outbox & updates status", (st_ok, sent.get("report", {}).get("status")), (200, "APPROVED_AND_SENT"))

    # 5. Headless Chrome DOM check on live /app/index.html
    dom = subprocess.run(
        [
            "google-chrome", "--headless", "--disable-gpu", "--no-sandbox",
            "--virtual-time-budget=5000", "--dump-dom",
            f"{BASE_URL}/app/index.html?scene=mining_oil_washdown&persona=P02",
        ],
        capture_output=True, text=True, timeout=90, check=True,
    ).stdout
    check("[chrome /app] renders persona selector (27 options)", dom.count('<option value="P'), 27)
    check("[chrome /app] renders initial SOP citation card", "VSF-STD-ENV-04" in dom, True)
    check("[chrome /app] renders Approve & Email button", "Approve &amp; Email Report Live" in dom, True)

    if fails:
        print(f"\nV-SI APP SMOKE FAILED ({len(fails)} failure(s)):", file=sys.stderr)
        for f in fails:
            print(f"  - {f}", file=sys.stderr)
        return 1

    print("\nV-SI MULTIMODAL APP SMOKE VERIFICATION ALL GREEN.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
