"""L5 · Gold: embed every Silver chunk with gemini-embedding-2 and run the dimension decision (768 vs 3072).

  vsi_gold.embeddings   chunk_id, dims, embed_model, task_type, input_kind (text|native), embedding ARRAY<FLOAT64>, created_at
  vsi_gold.retrieval_eval   per-query results of the dims comparison (multilingual worker questions → expected demo SOP)

Text chunks (SOP sections, DRONA, rules) are embedded as RETRIEVAL_DOCUMENT text. Invoices (PDF), clips (MP4), audio
(WAV) and images are embedded natively (verified: all return vectors in one space). Text chunks are embedded at both
768 and 3072 so the eval can decide; media at the serving size only.

Usage: cd services/api && PYTHONPATH=. uv run python ../../knowledge/generators/lakehouse_gold_embed.py
"""

from __future__ import annotations

import base64
import datetime as dt
import json
import math
import os
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

K = Path(__file__).resolve().parents[1]
PROJECT = os.environ.get("VSI_PROJECT", "v-si-516005")
PROCESSED = os.environ.get("VSI_PROCESSED", "gs://v-si-516005-lz-processed")
MODEL = "gemini-embedding-2"
URL = f"https://aiplatform.googleapis.com/v1/projects/{PROJECT}/locations/global/publishers/google/models/{MODEL}:embedContent"
ENV = {**os.environ, "CLOUDSDK_METRICS_ENVIRONMENT": "datacloud.jetski"}
NOW = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
sys.path.insert(0, str(Path(__file__).parent))
from lakehouse_land import SOURCES  # noqa: E402

SRC_TO_LOCAL = {v: K / k for k, v in SOURCES.items()}
_tok = {"t": None, "at": 0.0}


def sh(cmd: list[str]) -> str:
    r = subprocess.run(cmd, capture_output=True, text=True, env=ENV)
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout)[-1200:])
    return r.stdout


def token() -> str:
    if not _tok["t"] or time.time() - _tok["at"] > 1500:
        _tok["t"], _tok["at"] = sh(["gcloud", "auth", "print-access-token"]).strip(), time.time()
    return _tok["t"]


def local_path(uri: str) -> Path:
    # gs://landing/source=<src>/dt=<d>/<rel>  →  knowledge/<folder>/<rel>
    rest = uri.split("/source=", 1)[1]
    src, _, rel = rest.split("/", 2)
    return SRC_TO_LOCAL[src] / rel


def embed(part: dict, dims: int, task: str | None) -> list[float]:
    body = {"content": {"parts": [part]}, "outputDimensionality": dims}
    if task:
        body["taskType"] = task
    for attempt in range(6):
        r = requests.post(URL, json=body, headers={"Authorization": f"Bearer {token()}"}, timeout=180)
        if r.status_code == 200:
            return r.json()["embedding"]["values"]
        if r.status_code in (401,):
            _tok["t"] = None
        elif r.status_code not in (429, 500, 503):
            raise RuntimeError(f"{r.status_code}: {r.text[:300]}")
        time.sleep(2 ** attempt)
    raise RuntimeError("embedding retries exhausted")


def bq_json(sql: str) -> list[dict]:
    out = sh(["bq", "query", f"--project_id={PROJECT}", "--use_legacy_sql=false", "--format=json", "--max_rows=100000",
              "--label=datacloud:jetski", sql])
    return json.loads(out[out.find("["):] or "[]")


def cos(a: list[float], b: list[float]) -> float:
    return sum(x * y for x, y in zip(a, b)) / (math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b)) or 1)


def main() -> int:
    chunks = bq_json(f"SELECT chunk_id, doc_type, modality, mime_type, text, source_uri, sop_id, review_status FROM `{PROJECT}.vsi_silver.doc_chunks`")
    jobs = []
    for c in chunks:
        native = c["modality"] in ("image", "video", "audio", "document")
        if native:
            jobs.append((c, 768, None, "native"))
        else:
            jobs += [(c, 768, "RETRIEVAL_DOCUMENT", "text"), (c, 3072, "RETRIEVAL_DOCUMENT", "text")]

    def run(job):
        c, dims, task, kind = job
        if kind == "native":
            data = local_path(c["source_uri"]).read_bytes()
            part = {"inlineData": {"mimeType": c["mime_type"], "data": base64.b64encode(data).decode()}} if len(data) < 19_000_000 \
                else {"fileData": {"mimeType": c["mime_type"], "fileUri": c["source_uri"]}}
        else:
            part = {"text": c["text"]}
        v = embed(part, dims, task)
        return {"chunk_id": c["chunk_id"], "dims": dims, "embed_model": MODEL, "task_type": task or "NATIVE", "input_kind": kind,
                "embedding": v, "created_at": NOW}

    t0 = time.time()
    with ThreadPoolExecutor(8) as ex:
        rows = list(ex.map(run, jobs))
    print(f"embedded {len(rows)} vectors for {len(chunks)} chunks in {time.time() - t0:.0f}s", flush=True)

    # ---------- dims decision: worker questions (15 languages) → should retrieve their demo's verified SOP in top-5
    demo_sop = {"D1": "VSI-CONV-SOP-01", "D2": "VSI-GC-SOP-01", "D3": "VSI-RAIL-SOP-01", "D4": "VSI-LOTO-SOP-01", "D5": "VSI-AP-SOP-01"}
    evals = [json.loads(x) for x in (K / "v2" / "evals" / "show_and_tell_evals.jsonl").read_text(encoding="utf-8").splitlines()]
    qs = [(e["evalId"], e["demoId"], json.loads(e["input"])["question"], json.loads(e["input"]).get("lang")) for e in evals
          if e["kind"] == "multilingual_prompt"]
    meta = {c["chunk_id"]: c for c in chunks}
    cand = {d: [(r["chunk_id"], r["embedding"]) for r in rows if r["dims"] == d and meta[r["chunk_id"]]["doc_type"] == "sop"
                and meta[r["chunk_id"]]["review_status"] == "verified"] for d in (768, 3072)}
    results = []

    def evalq(q):
        eid, demo, text, lang = q
        out = {"eval_id": eid, "demo_id": demo, "lang": lang, "question": text, "expected_sop": demo_sop[demo], "created_at": NOW}
        for d in (768, 3072):
            t = time.time()
            qv = embed({"text": text}, d, "RETRIEVAL_QUERY")
            out[f"embed_ms_{d}"] = int((time.time() - t) * 1000)
            top = sorted(cand[d], key=lambda x: -cos(qv, x[1]))[:5]
            sops = [meta[cid]["sop_id"] for cid, _ in top]
            out[f"hit1_{d}"] = sops[0] == demo_sop[demo]
            out[f"hit5_{d}"] = demo_sop[demo] in sops
            out[f"top5_{d}"] = ",".join(cid for cid, _ in top)
        return out

    with ThreadPoolExecutor(6) as ex:
        results = list(ex.map(evalq, qs))
    summary = {}
    for d in (768, 3072):
        summary[d] = {"hit@1": round(sum(r[f"hit1_{d}"] for r in results) / len(results), 3),
                      "hit@5": round(sum(r[f"hit5_{d}"] for r in results) / len(results), 3),
                      "query_embed_ms_p50": sorted(r[f"embed_ms_{d}"] for r in results)[len(results) // 2]}
    print(json.dumps({"queries": len(results), "candidates_verified_sop_chunks": len(cand[768]), "dims": summary}), flush=True)

    with tempfile.TemporaryDirectory() as td:
        for name, data in (("embeddings", rows), ("retrieval_eval", results)):
            f = Path(td) / f"{name}.jsonl"
            f.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in data) + "\n", encoding="utf-8")
            dest = f"{PROCESSED}/gold/{name}/{name}.jsonl"
            sh(["gcloud", "storage", "cp", "--quiet", str(f), dest, f"--project={PROJECT}"])
            sh(["bq", "load", f"--project_id={PROJECT}", "--replace", "--source_format=NEWLINE_DELIMITED_JSON", "--autodetect",
                "--label=datacloud:jetski", f"vsi_gold.{name}", dest])
            n = int(bq_json(f"SELECT COUNT(*) n FROM `{PROJECT}.vsi_gold.{name}`")[0]["n"])
            print(f"{'OK ' if n == len(data) else 'BAD'} vsi_gold.{name}: {n}/{len(data)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
