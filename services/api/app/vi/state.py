"""Durable runtime state across restarts (I-40, deferred.md L1/L8).

When VSI_VI_STATE points at a mounted Cloud Storage folder (Cloud Run volume, e.g. /state):
- uploads and generated visuals are written straight to that folder (see config.py);
- the chat database (SQLite) stays on the local disk for speed and safe locking, is restored from the folder when the
  instance starts, and a consistent snapshot (SQLite backup API) is copied back a few seconds after any change and on
  shutdown. One instance (max-instances 1) keeps this consistent.
Without VSI_VI_STATE (local development) nothing changes.
"""
from __future__ import annotations

import os
import shutil
import sqlite3
import threading
import time
from pathlib import Path

STATE_DIR = Path(os.environ["VSI_VI_STATE"]) if os.environ.get("VSI_VI_STATE") else None
_SNAPSHOT_NAME = "vi.sqlite"
_lock = threading.Lock()
_last_saved_mtime = 0.0
_started = False


def restore(db_path: Path) -> bool:
    """Copy the last snapshot to the local disk if this instance has no database yet."""
    if not STATE_DIR:
        return False
    snap = STATE_DIR / _SNAPSHOT_NAME
    if db_path.exists() or not snap.exists():
        return False
    db_path.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(snap, db_path)
    return True


def snapshot(db_path: Path, force: bool = False) -> bool:
    """Write a consistent copy of the local database to the state folder when it changed since the last copy."""
    global _last_saved_mtime
    if not STATE_DIR or not db_path.exists():
        return False
    with _lock:
        mtime = db_path.stat().st_mtime
        if not force and mtime <= _last_saved_mtime:
            return False
        tmp_local = db_path.with_suffix(".snapshot")
        src = sqlite3.connect(str(db_path))
        dst = sqlite3.connect(str(tmp_local))
        try:
            src.backup(dst)
        finally:
            dst.close()
            src.close()
        STATE_DIR.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(tmp_local, STATE_DIR / f"{_SNAPSHOT_NAME}.tmp")
        os.replace(STATE_DIR / f"{_SNAPSHOT_NAME}.tmp", STATE_DIR / _SNAPSHOT_NAME)
        tmp_local.unlink(missing_ok=True)
        _last_saved_mtime = mtime
        return True


def start(db_path: Path, every_s: float = 5.0) -> None:
    """Background copier: checks every few seconds and copies only when the database changed."""
    global _started
    if not STATE_DIR or _started:
        return
    _started = True

    def loop() -> None:
        while True:
            time.sleep(every_s)
            try:
                snapshot(db_path)
            except Exception:  # noqa: BLE001  a failed copy is retried on the next tick
                pass

    threading.Thread(target=loop, name="vi-state-snapshot", daemon=True).start()
