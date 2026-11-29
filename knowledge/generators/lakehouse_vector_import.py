"""L6 · Serving: load Gold vectors into the Vertex AI Vector Search 2.0 collection and measure retrieval.

1. Make sure every Silver chunk has a 3072-d vector in vsi_gold.embeddings (media chunks were embedded at 768 first;
   their 3072-d native vectors are added here — Gold stays the system of record).
2. Build one DataObject per chunk (payload = retrieval/citation fields, vector = gemini-embedding-2 3072-d) and
   batchCreate them (≤ 1000 per call). Ids follow RFC1035; the original chunk_id is kept in the payload.
3. Verify: object count in the collection == chunk count.
4. Measure: 73 multilingual worker questions → expected demo SOP, searched with a metadata filter
   (verified SOP chunks only), top-5; report hit@1 / hit@5 and search latency (p50 / p95).

Usage: cd services/api && PYTHONPATH=. uv run python ../../knowledge/generators/lakehouse_vector_import.py [--recreate]
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import hashlib
import json
import re
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).parent))
from lakehouse_gold_embed import K, MODEL, NOW, PROCESSED, PROJECT, bq_json, embed, local_path, sh, token  # noqa: E402

REGION = "asia-southeast1"
COLL = f"projects/{PROJECT}/locations/{REGION}/collections/vsi-knowledge"
API = f"https://vectorsearch.googleapis.com/v1/{COLL}"
DIMS = 3072
FIELDS = ["chunk_id", "doc_id", "doc_type", "title", "section", "text", "page", "line_ids", "sop_id", "asset_id", "asset_class", "site",
          "vertical", "language", "modality", "review_status", "source_uri", "t_start_s", "t_end_s", "synthetic"]


def vs(method: str, path: str, body: dict | None = None) -> dict:
    for attempt in range(6):
        r = requests.request(method, f"{API}{path}", json=body, headers={"Authorization": f"Bearer {token()}",
                                                                        "x-goog-user-project": PROJECT}, timeout=120)
        if r.status_code == 200:
            return r.json()
        if r.status_code in (429, 500, 503):
            time.sleep(2 ** attempt)
            continue
        raise RuntimeError(f"{method} {path} → {r.status_code}: {r.text[:500]}")
    raise RuntimeError("retries exhausted")


def obj_id(chunk_id: str) -> str:
    s = re.sub(r"[^a-z0-9-]+", "-", chunk_id.lower()).strip("-")
    s = "c-" + s
    return (s[:52] + "-" + hashlib.sha1(chunk_id.encode()).hexdigest()[:8]) if len(s) > 63 else s


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--recreate", action="store_true", help="delete existing objects with the same ids first")
    a = ap.parse_args()

    chunks = {c["chunk_id"]: c for c in bq_json(f"SELECT * FROM `{PROJECT}.vsi_silver.doc_chunks`")}
    have = {r["chunk_id"] for r in bq_json(f"SELECT DISTINCT chunk_id FROM `{PROJECT}.vsi_gold.embeddings` WHERE dims = {DIMS}")}
    missing = [c for cid, c in chunks.items() if cid not in have]
    print(f"chunks {len(chunks)} · with {DIMS}-d vector {len(have)} · to embed {len(missing)}", flush=True)

    def native(c):
        data = local_path(c["source_uri"]).read_bytes()
        part = {"inlineData": {"mimeType": c["mime_type"], "data": base64.b64encode(data).decode()}} if len(data) < 19_000_000 \
            else {"fileData": {"mimeType": c["mime_type"], "fileUri": c["source_uri"]}}
        return {"chunk_id": c["chunk_id"], "dims": DIMS, "embed_model": MODEL, "task_type": "NATIVE", "input_kind": "native",
                "embedding": embed(part, DIMS, None), "created_at": NOW}

    if missing:
        with ThreadPoolExecutor(6) as ex:
            new = list(ex.map(native, missing))
        with tempfile.TemporaryDirectory() as td:
            f = Path(td) / "embeddings_3072_media.jsonl"
            f.write_text("\n".join(json.dumps(r) for r in new) + "\n", encoding="utf-8")
            dest = f"{PROCESSED}/gold/embeddings/embeddings_3072_media.jsonl"
            sh(["gcloud", "storage", "cp", "--quiet", str(f), dest, f"--project={PROJECT}"])
            sh(["bq", "load", f"--project_id={PROJECT}", "--noreplace", "--source_format=NEWLINE_DELIMITED_JSON",
                "--label=datacloud:jetski", f"{PROJECT}:vsi_gold.embeddings", dest])
        print(f"added {len(new)} native {DIMS}-d vectors to vsi_gold.embeddings", flush=True)

    vecs = {r["chunk_id"]: r["embedding"] for r in bq_json(
        f"SELECT chunk_id, ANY_VALUE(embedding) embedding FROM `{PROJECT}.vsi_gold.embeddings` WHERE dims = {DIMS} GROUP BY 1")}
    assert set(vecs) == set(chunks), f"vector coverage gap: {len(set(chunks) - set(vecs))}"

    reqs = []
    for cid, c in chunks.items():
        data = {k: c[k] for k in FIELDS if c.get(k) not in (None, "")}
        for k in ("page",):
            if k in data:
                data[k] = int(data[k])
        for k in ("t_start_s", "t_end_s"):
            if k in data:
                data[k] = float(data[k])
        if "synthetic" in data:
            data["synthetic"] = str(data["synthetic"]).lower() == "true"
        data["embed_model"] = f"{MODEL}@{DIMS}"
        reqs.append({"dataObjectId": obj_id(cid), "dataObject": {"data": data, "vectors": {"embedding": {"dense": {"values": vecs[cid]}}}}})
    ids = [r["dataObjectId"] for r in reqs]
    assert len(ids) == len(set(ids)), "object id collision"

    if a.recreate:
        for i in range(0, len(ids), 100):
            try:
                vs("POST", "/dataObjects:batchDelete", {"requests": [{"name": f"{COLL}/dataObjects/{x}"} for x in ids[i:i + 100]]})
            except RuntimeError as e:
                print("delete batch:", str(e)[:200])
    t0 = time.time()
    for i in range(0, len(reqs), 50):
        vs("POST", "/dataObjects:batchCreate", {"requests": reqs[i:i + 50]})
    print(f"batchCreate {len(reqs)} objects in {time.time() - t0:.1f}s", flush=True)

    # verify count (query with no filter, paged)
    n, page = 0, None
    while True:
        body = {"pageSize": 1000, "outputFields": {"dataFields": ["chunk_id"]}}
        if page:
            body["pageToken"] = page
        out = vs("POST", "/dataObjects:query", body)
        n += len(out.get("dataObjects", []))
        page = out.get("nextPageToken")
        if not page:
            break
    print(f"{'OK ' if n == len(chunks) else 'BAD'} collection objects {n}/{len(chunks)}", flush=True)

    # retrieval eval: filtered vector search, latency measured client-side
    demo_sop = {"D1": "VSI-CONV-SOP-01", "D2": "VSI-GC-SOP-01", "D3": "VSI-RAIL-SOP-01", "D4": "VSI-LOTO-SOP-01", "D5": "VSI-AP-SOP-01"}
    demo_vert = {"D1": "plant", "D2": "mine", "D3": "logistics", "D4": "safety", "D5": "commercial"}
    evals = [json.loads(x) for x in (K / "v2" / "evals" / "show_and_tell_evals.jsonl").read_text(encoding="utf-8").splitlines()]
    qs = [(e["demoId"], json.loads(e["input"])["question"]) for e in evals if e["kind"] == "multilingual_prompt"]
    res = []
    for demo, q in qs:
        qv = embed({"text": q}, DIMS, "RETRIEVAL_QUERY")
        row = {"demo": demo}
        for mode, flt in (("verified", {"$and": [{"review_status": {"$eq": "verified"}}, {"doc_type": {"$eq": "sop"}}]}),
                          ("vertical", {"$and": [{"review_status": {"$eq": "verified"}}, {"doc_type": {"$eq": "sop"}},
                                                 {"vertical": {"$in": [demo_vert[demo], "all"]}}]})):
            t = time.time()
            out = vs("POST", "/dataObjects:search", {"vectorSearch": {"searchField": "embedding", "vector": {"values": qv}, "topK": 5,
                                                                    "distanceMetric": "COSINE_DISTANCE", "filter": flt,
                                                                    "outputFields": {"dataFields": ["chunk_id", "sop_id", "line_ids"]}}})
            row[f"ms_{mode}"] = (time.time() - t) * 1000
            sops = [r["dataObject"]["data"].get("sop_id") for r in out.get("results", [])]
            row[f"hit1_{mode}"] = bool(sops) and sops[0] == demo_sop[demo]
            row[f"hit5_{mode}"] = demo_sop[demo] in sops
        res.append(row)
    summ = {}
    for mode in ("verified", "vertical"):
        ms = sorted(r[f"ms_{mode}"] for r in res)
        summ[mode] = {"hit@1": round(sum(r[f"hit1_{mode}"] for r in res) / len(res), 3), "hit@5": round(sum(r[f"hit5_{mode}"] for r in res) / len(res), 3),
                      "search_ms_p50": round(ms[len(ms) // 2]), "search_ms_p95": round(ms[int(len(ms) * 0.95) - 1])}
    print(json.dumps({"collection": COLL, "objects": n, "queries": len(res), "results": summ, "note": "latency measured from the build host, not from Cloud Run"}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
