"""Request / approval persistence.

memory     (default for local dev & tests): process-local dict — fast, lost on restart.
firestore  (VSI_STORE=firestore, used on Cloud Run): Firestore database `vsi-ops`, collection `requests`.
           A snapshot listener pushes every change (from any Cloud Run instance) into this process, so SSE clients
           on every instance see approvals in real time — Cloud Run can scale past one instance.
Every status change is also streamed to BigQuery `vsi_silver.request_events` (fail-open) for the MIS view
`vsi_gold.approvals_kpi`.
"""

from __future__ import annotations

import asyncio
import logging
import os
import threading
from typing import Callable

from app.v2 import genai

log = logging.getLogger("vsi.store")
MODE = os.environ.get("VSI_STORE", "memory").lower()
DATABASE = os.environ.get("VSI_FIRESTORE_DB", "vsi-ops")
EVENTS_TABLE = os.environ.get("VSI_EVENTS_TABLE", f"{genai.PROJECT}.vsi_silver.request_events")
TIMINGS_TABLE = os.environ.get("VSI_TIMINGS_TABLE", f"{genai.PROJECT}.vsi_silver.analysis_timings")


def _credentials():
    """ADC on Cloud Run; locally fall back to the user's gcloud token (ADC may need re-auth)."""
    try:
        import google.auth  # type: ignore
        import google.auth.transport.requests  # type: ignore

        creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
        creds.refresh(google.auth.transport.requests.Request())
        return creds
    except Exception:  # noqa: BLE001
        from google.oauth2.credentials import Credentials  # type: ignore

        return Credentials(token=genai.token())


class Store:
    def __init__(self) -> None:
        self.mode = MODE
        self.data: dict[str, dict] = {}
        self.docs: dict[str, dict[str, dict]] = {}
        self._docs_read: dict[str, float] = {}
        self.timings: list[dict] = []
        self._db = None
        self._bq = None
        self._watch = None
        self._started = False
        self._lock = threading.Lock()
        self.on_change: Callable[[dict], None] | None = None

    # ------------------------------------------------------------------ lifecycle
    def start(self, loop: asyncio.AbstractEventLoop, on_change: Callable[[dict], None]) -> None:
        """Idempotent. Loads existing requests and starts the Firestore listener (firestore mode)."""
        with self._lock:
            if self._started:
                return
            self._started = True
        self.on_change = on_change
        if self.mode != "firestore":
            return
        try:
            from google.cloud import firestore  # type: ignore

            creds = _credentials()
            self._db = firestore.Client(project=genai.PROJECT, database=DATABASE, credentials=creds)
            for doc in self._db.collection("requests").stream():
                self.data[doc.id] = doc.to_dict()

            def _on_snapshot(_docs, changes, _read_time):
                for ch in changes:
                    if getattr(ch.type, "name", str(ch.type)).upper().endswith("REMOVED"):
                        if self.data.pop(ch.document.id, None) is not None:  # deleted elsewhere (e.g. admin reset)
                            loop.call_soon_threadsafe(on_change, {"requestId": ch.document.id, "_removed": True})
                        continue
                    rec = ch.document.to_dict()
                    if not rec:
                        continue
                    prev = self.data.get(ch.document.id)
                    if prev and prev.get("status") == rec.get("status") and len(prev.get("timeline", [])) == len(rec.get("timeline", [])):
                        continue  # already applied locally (this instance wrote it)
                    self.data[ch.document.id] = rec
                    loop.call_soon_threadsafe(on_change, rec)

            self._watch = self._db.collection("requests").on_snapshot(_on_snapshot)
            log.info("store: firestore %s, %d requests loaded, listener on", DATABASE, len(self.data))
        except Exception as e:  # noqa: BLE001  never take the app down: degrade to memory
            log.warning("store: firestore unavailable (%s) — falling back to memory", e)
            self.mode = "memory-fallback"

    # ------------------------------------------------------------------ operations
    def put(self, rec: dict) -> None:
        self.data[rec["requestId"]] = rec
        if self._db is not None:
            try:
                self._db.collection("requests").document(rec["requestId"]).set(rec)
            except Exception as e:  # noqa: BLE001
                log.warning("store: firestore write failed (%s)", e)
        self._event(rec)

    def clear(self) -> int:
        """Delete every request (demo reset). Returns how many were removed."""
        n = len(self.data)
        if self._db is not None:
            for doc in self._db.collection("requests").stream():
                doc.reference.delete()
        self.data.clear()
        return n

    def clear_docs(self, collection: str) -> int:
        """Delete every document of a collection (demo reset of written-back past fixes / reports)."""
        n = len(self.docs.get(collection, {}))
        if self._db is not None:
            try:
                n = 0
                for doc in self._db.collection(collection).stream():
                    doc.reference.delete()
                    n += 1
            except Exception as e:  # noqa: BLE001
                log.warning("store: firestore %s clear failed (%s)", collection, e)
        self.docs[collection] = {}
        self._docs_read[collection] = 0
        return n

    def get(self, rid: str) -> dict | None:
        return self.data.get(rid)

    # ------------------------------------------------------------------ other documents (reports)
    def put_doc(self, collection: str, doc_id: str, doc: dict) -> None:
        self.docs.setdefault(collection, {})[doc_id] = doc
        if self._db is not None:
            try:
                self._db.collection(collection).document(doc_id).set(doc)
            except Exception as e:  # noqa: BLE001
                log.warning("store: firestore %s write failed (%s)", collection, e)

    def all_docs(self, collection: str) -> list[dict]:
        """Every document of a collection (memory; Firestore re-read at most every 30 s so other instances' writes appear)."""
        import time as _t
        if self._db is not None and _t.time() - self._docs_read.get(collection, 0) > 30:
            try:
                for doc in self._db.collection(collection).stream():
                    self.docs.setdefault(collection, {})[doc.id] = doc.to_dict()
                self._docs_read[collection] = _t.time()
            except Exception as e:  # noqa: BLE001
                log.warning("store: firestore %s list failed (%s)", collection, e)
        return list(self.docs.get(collection, {}).values())

    def get_doc(self, collection: str, doc_id: str) -> dict | None:
        d = self.docs.get(collection, {}).get(doc_id)
        if d is None and self._db is not None:  # written by another instance
            try:
                snap = self._db.collection(collection).document(doc_id).get()
                d = snap.to_dict() if snap.exists else None
            except Exception as e:  # noqa: BLE001
                log.warning("store: firestore %s read failed (%s)", collection, e)
        return d

    def all(self) -> list[dict]:
        return sorted(self.data.values(), key=lambda x: x["createdAt"], reverse=True)

    # ------------------------------------------------------------------ MIS stream
    def log_timing(self, row: dict) -> None:
        """One row per deep check → vsi_silver.analysis_timings (cloud only, fail-open, off the request path)."""
        self.timings.append(row)  # recent rows for the in-app MIS view (D48)
        del self.timings[:-300]
        if self.mode != "firestore":
            return

        def _send():
            try:
                if self._bq is None:
                    from google.cloud import bigquery  # type: ignore

                    self._bq = bigquery.Client(project=genai.PROJECT, credentials=_credentials())
                errs = self._bq.insert_rows_json(TIMINGS_TABLE, [row])
                if errs:
                    log.warning("store: timing insert errors %s", errs)
            except Exception as e:  # noqa: BLE001
                log.warning("store: timing stream failed (%s)", e)

        threading.Thread(target=_send, daemon=True).start()

    def _event(self, rec: dict) -> None:
        if self.mode != "firestore":
            return
        last = (rec.get("timeline") or [{}])[-1]
        row = {"request_id": rec["requestId"], "demo_id": rec.get("demoId"), "asset_id": rec.get("assetId"), "title": rec.get("title"),
               "priority": rec.get("priority"), "status": rec.get("status"), "by": last.get("by"), "approver": rec.get("approver"),
               "created_at": rec.get("createdAt"), "at": last.get("at") or rec.get("createdAt")}

        def _send():
            try:
                if self._bq is None:
                    from google.cloud import bigquery  # type: ignore

                    self._bq = bigquery.Client(project=genai.PROJECT, credentials=_credentials())
                errs = self._bq.insert_rows_json(EVENTS_TABLE, [row])
                if errs:
                    log.warning("store: bigquery insert errors %s", errs)
            except Exception as e:  # noqa: BLE001
                log.warning("store: bigquery stream failed (%s)", e)

        threading.Thread(target=_send, daemon=True).start()


STORE = Store()
