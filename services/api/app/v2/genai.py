"""Vertex AI Gemini client for the API (runtime). Auth: ADC if available (Cloud Run), else the user's gcloud token (local)."""

from __future__ import annotations

import json
import os
import subprocess
import threading
import time
import urllib.error
import urllib.request

PROJECT = os.environ.get("VSI_GCP_PROJECT", "v-si-516005")
URL = "https://aiplatform.googleapis.com/v1/projects/{p}/locations/global/publishers/google/models/{m}:generateContent"
ANALYZE_MODEL = os.environ.get("VSI_ANALYZE_MODEL", "gemini-4-argon")
# Single-frame live checks: fastest model that passes the fixture test (chosen in step 2 verification)
FRAME_MODEL = os.environ.get("VSI_FRAME_MODEL", "gemini-4-hydrogen")

_lock = threading.Lock()
_token: tuple[str, float] | None = None


def _fetch_token() -> str:
    try:  # Cloud Run / ADC
        import google.auth  # type: ignore
        import google.auth.transport.requests  # type: ignore

        creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
        creds.refresh(google.auth.transport.requests.Request())
        return creds.token
    except Exception:  # noqa: BLE001  local dev: the user's gcloud login
        out = subprocess.run(["gcloud", "auth", "print-access-token"], capture_output=True, text=True, check=True,
                             env={**os.environ, "CLOUDSDK_METRICS_ENVIRONMENT": "datacloud.jetski"})
        return out.stdout.strip()


def token(force: bool = False) -> str:
    global _token
    with _lock:
        if force or not _token or time.time() - _token[1] > 45 * 60:
            _token = (_fetch_token(), time.time())
        return _token[0]


def generate_json(parts: list[dict], system: str, model: str = ANALYZE_MODEL, timeout: int = 60) -> dict:  # tail-latency cap; retried
    body = {"contents": [{"role": "user", "parts": parts}], "systemInstruction": {"parts": [{"text": system}]},
            "generationConfig": {"temperature": 0.2, "responseMimeType": "application/json"}}
    data = json.dumps(body).encode()
    last: Exception | None = None
    for attempt in range(3):
        req = urllib.request.Request(URL.format(p=PROJECT, m=model), data=data,
                                     headers={"Authorization": f"Bearer {token(force=attempt > 0)}", "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                out = json.loads(r.read())
            text = "".join(p.get("text", "") for p in out["candidates"][0]["content"]["parts"] if not p.get("thought"))
            text = text.strip().removeprefix("```json").removesuffix("```").strip()
            return json.loads(text)
        except urllib.error.HTTPError as e:
            last = RuntimeError(f"{e.code}: {e.read()[:300]!r}")
            if e.code not in (401, 429, 500, 503):
                break
        except Exception as e:  # noqa: BLE001
            last = e
    raise RuntimeError(f"{model} failed: {last}")
