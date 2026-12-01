"""Configuration for the Vi front-end contract layer (build.md §V).

Runtime data (chat history, generated visuals, uploads, trace log) lives in a writable runtime folder, not in the repo.
Models are reached through Vertex AI in the Vi project (app.v2.genai); there is no API-key mode and no second login.
"""
from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
RUNTIME_DIR = Path(os.getenv("VSI_VI_RUNTIME", str(Path(tempfile.gettempdir()) / "vi_runtime")))
# I-40: with VSI_VI_STATE (a mounted Cloud Storage folder on Cloud Run) uploads and visuals survive restarts;
# the chat database is restored from / snapshotted to the same folder (app.vi.state).
STATE_DIR = Path(os.environ["VSI_VI_STATE"]) if os.getenv("VSI_VI_STATE") else None
GENERATED_CACHE_DIR = (STATE_DIR or RUNTIME_DIR) / "generated_cache"
SAMPLE_MEDIA_DIR = (STATE_DIR or RUNTIME_DIR) / "sample_media"
DB_PATH = RUNTIME_DIR / "vi.sqlite"
RUNTIME_DIR.mkdir(parents=True, exist_ok=True)

GENERATED_CACHE_DIR.mkdir(parents=True, exist_ok=True)
(SAMPLE_MEDIA_DIR / "uploads").mkdir(parents=True, exist_ok=True)

GEMINI_API_KEY = ""  # never used: Vertex AI only


def load_brand_config() -> dict:
    brand_file = DATA_DIR / "brand.json"
    if brand_file.exists():
        return json.loads(brand_file.read_text(encoding="utf-8"))
    return {"app_name": "Vi", "short_name": "Vi", "tagline": "Vedanta Intelligence Agent"}
