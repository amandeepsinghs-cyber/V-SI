"""Offline support (I-30 Track B): the field pack a worker caches on the phone, and safe replay of captures made offline.

- Field pack: the safety-verified SOPs for the worker's persona and asset, the machine card, past fixes and the approval
  route. Nothing model-written is included, so the phone can show it offline without breaking the verified-lines rule.
- Replay: a capture made offline carries a client capture ID and the time it was captured. A repeat of the same ID (the
  phone retrying after a dropped connection) returns the first answer instead of creating a second message or request.
  Kept per instance (like chat history, deferred.md L1).
"""
from __future__ import annotations

import asyncio
import hashlib
import json
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable

from app.v2 import api as v2
from app.vi import personas

_DONE: dict[tuple[str, str], dict[str, Any]] = {}
_LOCKS: dict[tuple[str, str], asyncio.Lock] = {}
_MAX_DONE = 2000


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def capture_info(client_capture_id: str, captured_at: str, offline: bool) -> dict[str, Any] | None:
    """What the server records about a capture that was queued on the phone (None for normal online turns)."""
    if not client_capture_id and not offline:
        return None
    return {"client_capture_id": client_capture_id[:80], "captured_at": captured_at[:40] or None, "offline": bool(offline),
            "analysed_at": _now_iso()}


def offline_note(capture: dict[str, Any] | None) -> str:
    """One line for the approver: when the worker captured it and when Vi analysed it."""
    if not capture or not capture.get("offline"):
        return ""
    def hhmm(iso: str | None) -> str:
        try:
            return datetime.fromisoformat((iso or "").replace("Z", "+00:00")).astimezone(timezone.utc).strftime("%d %b %H:%M UTC")
        except ValueError:
            return iso or "unknown time"
    return f"Captured offline {hhmm(capture.get('captured_at'))}; analysed {hhmm(capture.get('analysed_at'))}. "


async def once(user_id: str, client_capture_id: str, run: Callable[[], Awaitable[dict[str, Any]]]) -> dict[str, Any]:
    """Run a queued capture exactly once per (user, capture ID); repeats get the stored answer, marked as a replay."""
    if not client_capture_id:
        return await run()
    key = (user_id, client_capture_id)
    lock = _LOCKS.setdefault(key, asyncio.Lock())
    async with lock:
        if key in _DONE:
            return {**_DONE[key], "replayed": True}
        stored = await asyncio.to_thread(_db_get, user_id, client_capture_id)  # survives restarts (L8)
        if stored is not None:
            _DONE[key] = stored
            return {**stored, "replayed": True}
        res = await run()
        try:
            await asyncio.to_thread(_db_put, user_id, client_capture_id, res)
        except Exception:  # noqa: BLE001  the answer is already given; the memory copy still prevents repeats
            pass
        if len(_DONE) >= _MAX_DONE:
            _DONE.pop(next(iter(_DONE)))
        _DONE[key] = res
        return res


def _db_get(user_id: str, cid: str) -> dict[str, Any] | None:
    from app.vi.db.store import get_conn
    conn = get_conn()
    try:
        conn.execute("CREATE TABLE IF NOT EXISTS offline_captures (user_id TEXT, capture_id TEXT, response TEXT, created_at TEXT, "
                     "PRIMARY KEY (user_id, capture_id))")
        row = conn.execute("SELECT response FROM offline_captures WHERE user_id = ? AND capture_id = ?", (user_id, cid)).fetchone()
        return json.loads(row[0]) if row else None
    finally:
        conn.close()


def _db_put(user_id: str, cid: str, res: dict[str, Any]) -> None:
    from app.vi.db.store import get_conn
    conn = get_conn()
    try:
        conn.execute("CREATE TABLE IF NOT EXISTS offline_captures (user_id TEXT, capture_id TEXT, response TEXT, created_at TEXT, "
                     "PRIMARY KEY (user_id, capture_id))")
        conn.execute("INSERT OR REPLACE INTO offline_captures VALUES (?, ?, ?, ?)", (user_id, cid, json.dumps(res, default=str), _now_iso()))
        conn.commit()
    finally:
        conn.close()


def reset() -> None:
    _DONE.clear()
    _LOCKS.clear()


def field_pack(user: dict[str, Any]) -> dict[str, Any]:
    """Everything the worker may look up with no network. Verified SOPs only; past fixes for the worker's asset."""
    k = v2.kb()
    demo_id = user.get("demo_id") or "OPEN"
    demo = next((d for d in k["demos"] if d["demoId"] == demo_id), {})
    asset_id = demo.get("assetId") or ""
    pid = user.get("user_id") or ""
    sops = []
    for s in k["sops"].values():
        if s.get("reviewStatus") != "verified":
            continue
        mine = s["sopId"] == demo.get("sopId") or pid in (s.get("personaIds") or []) or "ALL" in (s.get("personaIds") or [])
        if not mine:
            continue
        sops.append({"sop_id": s["sopId"], "title": s.get("title"), "version": s.get("version"), "primary": s["sopId"] == demo.get("sopId"),
                     "lines": [{"line_id": ln["lineId"], "n": ln["n"], "kind": ln["kind"], "text": ln["text"]} for ln in s["lines"]]})
    sops.sort(key=lambda s: (not s["primary"], s["sop_id"]))
    asset = k["assets"].get(asset_id)
    machine = ({"asset_id": asset["assetId"], "name": asset["name"], "site": asset.get("site"), "zone": asset.get("zone"),
                "oem": asset.get("oem"), "model": asset.get("model"), "criticality": asset.get("criticality"),
                "last_service": asset.get("lastService"),
                "components": [{"id": c["id"], "name": c["name"]} for c in asset.get("components", [])]} if asset else None)
    fixes = [{"card_id": f["cardId"], "symptom": f["symptom"], "root_cause": f["rootCause"], "fix": f["verifiedFix"],
              "outcome": f.get("outcome"), "date": f.get("date")} for f in k["drona"] if asset_id and f.get("assetId") == asset_id]
    route = personas.route_for(user)
    body = {"persona": pid, "demo_id": demo_id, "demo_title": demo.get("title"), "sops": sops, "machine": machine, "past_fixes": fixes,
            "approval_route": {"approver": route.get("approverRole"), "next": route.get("next"), "request_type": route.get("requestType")},
            "offline_rule": "No network: Vi cannot check new photos, video or sound. Stop, make the area safe, follow the verified SOP and ask your supervisor. Your capture is saved and is sent automatically when you are back online."}
    version = hashlib.sha256(json.dumps(body, sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16]
    return {**body, "version": version, "built_at": _now_iso()}
