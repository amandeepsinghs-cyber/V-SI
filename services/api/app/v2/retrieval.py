"""Knowledge retrieval from Vertex AI Vector Search 2.0 (collection `vsi-knowledge`, asia-southeast1).

Flow per question: embed the worker's question with gemini-embedding-2 (RETRIEVAL_QUERY, 3072-d, global endpoint)
→ filtered vector search (verified content, demo vertical or 'all') → top-k chunks with payload (SOP line ids,
DRONA past fixes, symptom rules) returned inline. Fail-open with a hard time budget: if retrieval is slow or
unavailable, the analysis proceeds with the curated SOP context it always had.
"""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

from app.v2 import genai

ENABLED = os.environ.get("VSI_RETRIEVAL", "on").lower() in ("1", "on", "true", "yes")
REGION = os.environ.get("VSI_VECTOR_REGION", "asia-southeast1")
COLLECTION = os.environ.get("VSI_VECTOR_COLLECTION", "vsi-knowledge")
DIMS = int(os.environ.get("VSI_EMBED_DIMS", "3072"))
BUDGET_S = float(os.environ.get("VSI_RETRIEVAL_BUDGET_S", "2.5"))
EMBED_URL = f"https://aiplatform.googleapis.com/v1/projects/{genai.PROJECT}/locations/global/publishers/google/models/gemini-embedding-2:embedContent"
SEARCH_URL = (f"https://vectorsearch.googleapis.com/v1/projects/{genai.PROJECT}/locations/{REGION}/collections/{COLLECTION}"
              "/dataObjects:search")
DEMO_VERTICAL = {"D1": "plant", "D2": "mine", "D3": "logistics", "D4": "safety", "D5": "commercial"}
_pool = ThreadPoolExecutor(4)


def _post(url: str, body: dict, timeout: float) -> dict:
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={
        "Authorization": f"Bearer {genai.token()}", "Content-Type": "application/json", "x-goog-user-project": genai.PROJECT})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read())


def _retrieve(question: str, demo_id: str | None, k: int) -> dict:
    t0 = time.time()
    emb = _post(EMBED_URL, {"content": {"parts": [{"text": question}]}, "outputDimensionality": DIMS, "taskType": "RETRIEVAL_QUERY"},
                BUDGET_S)["embedding"]["values"]
    t1 = time.time()
    flt: list[dict] = [{"review_status": {"$eq": "verified"}}, {"doc_type": {"$in": ["sop", "drona", "rule"]}}]
    vert = DEMO_VERTICAL.get(demo_id or "")
    if vert:
        flt.append({"vertical": {"$in": [vert, "all", "general"]}})
    out = _post(SEARCH_URL, {"vectorSearch": {"searchField": "embedding", "vector": {"values": emb}, "topK": k,
                                              "distanceMetric": "COSINE_DISTANCE", "filter": {"$and": flt},
                                              "outputFields": {"dataFields": ["chunk_id", "doc_type", "title", "section", "text",
                                                                              "line_ids", "sop_id", "asset_id"]}}}, BUDGET_S)
    t2 = time.time()
    hits = []
    for r in out.get("results", []):
        d = r.get("dataObject", {}).get("data", {})
        hits.append({"chunkId": d.get("chunk_id"), "docType": d.get("doc_type"), "title": d.get("title"), "section": d.get("section"),
                     "sopId": d.get("sop_id"), "assetId": d.get("asset_id"), "lineIds": [x for x in (d.get("line_ids") or "").split(",") if x],
                     "text": (d.get("text") or "")[:1200], "distance": r.get("distance")})
    return {"hits": hits, "embedMs": int((t1 - t0) * 1000), "searchMs": int((t2 - t1) * 1000), "totalMs": int((t2 - t0) * 1000),
            "collection": COLLECTION, "region": REGION}


def retrieve(question: str, demo_id: str | None, k: int = 6) -> dict | None:
    """Returns {"hits": [...], timings} or None (disabled / failed / over budget). Never raises."""
    if not ENABLED or not question.strip():
        return None
    fut = _pool.submit(_retrieve, question, demo_id, k)
    try:
        return fut.result(timeout=BUDGET_S * 2)
    except Exception as e:  # noqa: BLE001
        return {"hits": [], "error": str(e)[:200]}


def _warmup() -> None:
    """Open TLS connections + fetch a token at startup so the first worker question doesn't pay ~2 s cold-start."""
    try:
        _retrieve("conveyor safety check", "D1", 1)
    except Exception:  # noqa: BLE001
        pass


if ENABLED and os.environ.get("VSI_RETRIEVAL_WARMUP", "on").lower() in ("1", "on", "true", "yes") and "PYTEST_CURRENT_TEST" not in os.environ:
    _pool.submit(_warmup)
