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
API_KEY = (os.environ.get("VSI_GEMINI_API_KEY") or os.environ.get("GEMINI_API_KEY") or os.environ.get("GOOGLE_API_KEY") or "").strip()
URL = "https://aiplatform.googleapis.com/v1/projects/{p}/locations/global/publishers/google/models/{m}:generateContent"
# PR.1b: the asia-southeast1 regional endpoint answered Argon in 2.9–4.9 s with no spikes (12/12) while global spiked to
# 16–35 s (2/12). Primary = regional; the hedged request goes to the other endpoint (route diversity cuts the tail).
LOCATION = os.environ.get("VSI_ANALYZE_LOCATION", "asia-southeast1")
REGIONAL_URL = "https://{loc}-aiplatform.googleapis.com/v1/projects/{p}/locations/{loc}/publishers/google/models/{m}:generateContent"
DEV_API_URL = "https://generativelanguage.googleapis.com/v1beta/models/{m}:generateContent?key={k}"


def _url(model: str, loc: str) -> str:
    if API_KEY:
        return DEV_API_URL.format(m=model, k=API_KEY)
    return URL.format(p=PROJECT, m=model) if loc == "global" else REGIONAL_URL.format(loc=loc, p=PROJECT, m=model)
ANALYZE_MODEL = os.environ.get("VSI_ANALYZE_MODEL", "gemini-4-argon")
# Single-frame live checks: fastest model that passes the fixture test (chosen in step 2 verification)
FRAME_MODEL = os.environ.get("VSI_FRAME_MODEL", "gemini-4-argon")  # PR.1: Hydrogen had 55–59 s tail spikes
THINKING_LEVEL = os.environ.get("VSI_THINKING_LEVEL", "LOW")  # Argon supports LOW; budget/MINIMAL rejected
CALL_TIMEOUT_S = int(os.environ.get("VSI_CALL_TIMEOUT_S", "40"))  # endpoint latency varies (2–17 s on a trivial prompt, 2026-11-30): never fail a check on a slow spell
HEDGE_AFTER_S = float(os.environ.get("VSI_HEDGE_AFTER_S", "7"))

_lock = threading.Lock()
_token: tuple[str, float] | None = None


def _fetch_token() -> str:
    try:  # Cloud Run / ADC
        import google.auth  # type: ignore
        import google.auth.transport.requests  # type: ignore

        creds, _ = google.auth.default(scopes=["https://www.googleapis.com/auth/cloud-platform"])
        creds.refresh(google.auth.transport.requests.Request())
        return creds.token
    except Exception:  # noqa: BLE001  local dev: user's gcloud login or ADC CLI fallback
        for cmd in (
            ["gcloud", "auth", "print-access-token"],
            ["gcloud", "auth", "application-default", "print-access-token"],
        ):
            try:
                out = subprocess.run(
                    cmd, capture_output=True, text=True, check=True,
                    env={**os.environ, "GOOGLE_API_USE_CLIENT_CERTIFICATE": "false", "CLOUDSDK_METRICS_ENVIRONMENT": "datacloud.jetski"},
                )
                if out.stdout.strip():
                    return out.stdout.strip()
            except Exception:  # noqa: BLE001
                continue
        raise RuntimeError("No valid Google Cloud credentials (ADC or gcloud token)")


def token(force: bool = False) -> str:
    global _token
    with _lock:
        if force or not _token or time.time() - _token[1] > 45 * 60:
            _token = (_fetch_token(), time.time())
        return _token[0]


def _call(body: dict, model: str, timeout: int, force_token: bool, loc: str = "global") -> dict:
    headers = {"Content-Type": "application/json"}
    if not API_KEY:
        headers["Authorization"] = f"Bearer {token(force=force_token)}"
    req = urllib.request.Request(_url(model, loc), data=json.dumps(body).encode(), headers=headers)
    t0 = time.time()
    with urllib.request.urlopen(req, timeout=timeout) as r:
        out = json.loads(r.read())
    text = "".join(p.get("text", "") for p in out["candidates"][0]["content"]["parts"] if not p.get("thought"))
    text = text.strip().removeprefix("```json").removesuffix("```").strip()
    res = json.loads(text)
    u = out.get("usageMetadata", {})
    if isinstance(res, dict):
        res["_usage"] = {"modelMs": int((time.time() - t0) * 1000), "promptTokens": u.get("promptTokenCount"),
                         "outputTokens": u.get("candidatesTokenCount"), "thoughtTokens": u.get("thoughtsTokenCount"),
                         "thinking": body["generationConfig"].get("thinkingConfig", {}).get("thinkingLevel")}
    return res


_hedge_pool = __import__("concurrent.futures").futures.ThreadPoolExecutor(16)


def generate_json(parts: list[dict], system: str, model: str = ANALYZE_MODEL, timeout: int | None = None) -> dict:
    """One JSON answer from Gemini with tail-latency control (PR.1):
    - thinking level LOW (if the model supports it),
    - per-call timeout (25 s),
    - hedged request: if the first call has not answered after HEDGE_AFTER_S, a second identical call is fired and the
      first successful answer wins; one more attempt on transient errors (401/429/5xx)."""
    timeout = timeout or CALL_TIMEOUT_S
    gen = {"temperature": 0.2, "responseMimeType": "application/json"}
    if THINKING_LEVEL and model.startswith("gemini-4"):
        gen["thinkingConfig"] = {"thinkingLevel": THINKING_LEVEL}
    body = {"contents": [{"role": "user", "parts": parts}], "systemInstruction": {"parts": [{"text": system}]}, "generationConfig": gen}
    import concurrent.futures as cf

    last: Exception | None = None
    primary = LOCATION if model.startswith("gemini-4-argon") else "global"  # only Argon is served regionally (verified)
    backup = "global" if primary != "global" else LOCATION if model.startswith("gemini-4-argon") else "global"
    for attempt in range(2):
        futs = [_hedge_pool.submit(_call, body, model, timeout, attempt > 0, primary if attempt == 0 else backup)]
        done, _ = cf.wait(futs, timeout=HEDGE_AFTER_S)
        if not done:
            futs.append(_hedge_pool.submit(_call, body, model, timeout, False, backup if attempt == 0 else primary))
        pending = set(futs)
        while pending:
            done, pending = cf.wait(pending, return_when=cf.FIRST_COMPLETED)
            for f in done:
                try:
                    res = f.result()
                    if isinstance(res, dict) and "_usage" in res:
                        res["_usage"].update({"hedged": len(futs) > 1, "attempt": attempt + 1})
                    return res
                except urllib.error.HTTPError as e:
                    last = RuntimeError(f"{e.code}: {e.read()[:300]!r}")
                    if e.code == 400 and "thinking" in str(last).lower() and "thinkingConfig" in gen:
                        gen.pop("thinkingConfig")  # model without thinking-level support: retry without it
                except Exception as e:  # noqa: BLE001
                    last = e
    raise RuntimeError(f"{model} failed: {last}")
