"""merge.md P1/P2 gate · Gemini Live keeps the conversation after a drop (real Gemini Live, local or preview server).

Run:  VSI_BASE=http://127.0.0.1:8080 uv run --with websockets python apps/vi/tests/live_resume_test.py
The server must run with VSI_LIVE_TEST_HOOKS=1 for cases (a) and (b) (the hooks force a drop); case (c) needs no hooks.
  (a) Gemini side drops mid-conversation → server reconnects with the resumption handle → model still knows the code word
  (b) browser socket drops → browser reconnects with the handle (no second greeting) → model still knows the code word
  (c) camera off → asked "can you see my camera?" → Vi says it cannot see / asks to open the camera (P2)
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
import time

import websockets

BASE = os.environ.get("VSI_BASE", "http://127.0.0.1:8080")
WS = BASE.replace("https://", "wss://").replace("http://", "ws://") + "/api/v2/live/ws"
HDR = {"Authorization": f"Bearer {os.environ['VSI_BEARER']}"} if os.environ.get("VSI_BEARER") else {}
CODE = "NEELKANTH"
fails: list[str] = []


def ok(name: str, cond: bool, info: str = "") -> None:
    print("PASS" if cond else "FAIL", name, info[:220])
    if not cond:
        fails.append(name)


async def recv_until(ws, want: set[str], timeout: float = 40.0) -> tuple[dict | None, dict]:
    """Read messages until one of type in `want`; returns (that message, side info: handle, statuses, model text)."""
    info = {"handle": None, "statuses": [], "model": "", "shows": []}
    end = time.time() + timeout
    while time.time() < end:
        try:
            raw = await asyncio.wait_for(ws.recv(), timeout=max(0.1, end - time.time()))
        except asyncio.TimeoutError:
            break
        if isinstance(raw, bytes):
            continue
        m = json.loads(raw)
        if m.get("type") == "resume_handle":
            info["handle"] = m["handle"]
        elif m.get("type") == "show":
            info["shows"].append(m.get("show") or {})
        elif m.get("type") == "status":
            info["statuses"].append(m["status"])
        elif m.get("type") == "transcript" and m.get("role") == "model":
            info["model"] += m.get("text", "")
        elif m.get("type") == "error":
            return m, info
        if m.get("type") in want:
            return m, info
    return None, info


async def ask(ws, text: str, timeout: float = 45.0) -> dict:
    await ws.send(json.dumps({"type": "text", "text": text}))
    _, info = await recv_until(ws, {"turn_complete"}, timeout)
    return info


async def handle_soon(ws, have: str | None, timeout: float = 12.0) -> str | None:
    if have:
        return have
    _, info = await recv_until(ws, {"resume_handle"}, timeout)
    return info["handle"]


async def case_a() -> str | None:
    async with websockets.connect(f"{WS}?demoId=D1&ui=vi&greet=0", additional_headers=HDR, max_size=None) as ws:
        m, _ = await recv_until(ws, {"ready"})
        ok("a: session ready", bool(m and m.get("type") == "ready"), json.dumps(m or {})[:120])
        info = await ask(ws, f"Yaad rakhna: mera code word {CODE} hai. Bas itna bolo: theek hai.")
        handle = await handle_soon(ws, info["handle"])
        ok("a: resumption handle received", bool(handle))
        await ws.send(json.dumps({"type": "_test_drop"}))
        m, info2 = await recv_until(ws, {"status"}, 20)
        statuses = info2["statuses"]
        if "resumed" not in statuses:
            _, info3 = await recv_until(ws, {"status"}, 30)
            statuses += info3["statuses"]
        ok("a: reconnecting → resumed", "reconnecting" in statuses and "resumed" in statuses, str(statuses))
        info4 = await ask(ws, "Mera code word kya tha? Sirf code word bolo.")
        ok("a: model still knows the code word after the drop", CODE.lower() in info4["model"].lower().replace(" ", ""), info4["model"])
        await ws.send(json.dumps({"type": "end"}))
        return handle


async def case_b() -> None:
    async with websockets.connect(f"{WS}?demoId=D1&ui=vi&greet=0", additional_headers=HDR, max_size=None) as ws:
        await recv_until(ws, {"ready"})
        info = await ask(ws, f"Yaad rakhna: mera code word {CODE} hai. Bas itna bolo: theek hai.")
        handle = await handle_soon(ws, info["handle"])
        ok("b: handle before the drop", bool(handle))
        await ws.send(json.dumps({"type": "_test_close_ws"}))
        try:
            await asyncio.wait_for(ws.wait_closed(), 10)
        except asyncio.TimeoutError:
            pass
        ok("b: browser socket closed by the simulated drop", ws.close_code is not None, str(ws.close_code))
    if not handle:
        return
    async with websockets.connect(f"{WS}?demoId=D1&ui=vi&greet=0&resume={handle}", additional_headers=HDR, max_size=None) as ws2:
        m, _ = await recv_until(ws2, {"ready"})
        ok("b: reconnected session says resumed", bool(m and m.get("resumed")), json.dumps(m or {})[:120])
        info2 = await ask(ws2, "Mera code word kya tha? Sirf code word bolo.")
        ok("b: model still knows the code word after reconnect", CODE.lower() in info2["model"].lower().replace(" ", ""), info2["model"])
        await ws2.send(json.dumps({"type": "end"}))


async def case_c() -> None:
    async with websockets.connect(f"{WS}?demoId=D1&ui=vi&greet=0", additional_headers=HDR, max_size=None) as ws:
        await recv_until(ws, {"ready"})
        await ws.send(json.dumps({"type": "camera", "on": False}))
        info = await ask(ws, "Kya tum abhi mera camera dekh sakte ho? Haan ya na, ek line mein.")
        t = info["model"].lower()
        cannot = any(w in t for w in ("nahi", "nahin", "can't", "cannot", "not", "off", "band", "camera kholo", "open the camera", "tap"))
        ok("c: camera off → Vi says it cannot see / asks to open the camera", cannot, info["model"])
        await ws.send(json.dumps({"type": "end"}))


async def ask_and_show(ws, text: str) -> dict:
    """Like ask(), but Vi now opens the item FIRST (tool call ends a silent turn) and speaks in the follow-up turn: read both."""
    info = await ask(ws, text)
    if not info["model"].strip():
        _, more = await recv_until(ws, {"turn_complete"}, 30)
        info["model"] += more["model"]
        info["shows"] += more["shows"]
    return info


async def case_d() -> None:
    """merge.md S4: asking to see the SOP / the machine opens it on screen (show event) while Vi keeps talking."""
    async with websockets.connect(f"{WS}?demoId=D1&ui=vi&greet=0", additional_headers=HDR, max_size=None) as ws:
        await recv_until(ws, {"ready"})
        info = await ask_and_show(ws, "Mujhe is conveyor ka SOP screen pe dikhao.")
        shows = info["shows"]
        ok("d: 'show me the SOP' → SOP opens on screen", any(x.get("what") == "sop" and x.get("sopId") == "VSI-CONV-SOP-01" for x in shows), f"{shows} | {info['model']}")
        info2 = await ask_and_show(ws, "Ab machine ka diagram dikhao.")
        ok("d: 'show me the machine' → machine card opens", any(x.get("what") == "machine" and x.get("assetId") == "CV-12" for x in info2["shows"]), f"{info2['shows']} | {info2['model']}")
        ok("d: Vi keeps talking while showing", len(info2["model"].strip()) > 3, info2["model"])
        await ws.send(json.dumps({"type": "end"}))


async def main() -> int:
    cases = sys.argv[1:] or ["a", "b", "c", "d"]
    for c in cases:
        try:
            await {"a": case_a, "b": case_b, "c": case_c, "d": case_d}[c]()
        except Exception as e:  # noqa: BLE001
            ok(f"{c}: ran without error", False, repr(e))
    print("RESULT", f"FAILED {len(fails)}: {', '.join(fails)}" if fails else "ALL PASS")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
