"""L4 · Silver (unstructured): parse landed documents/media into elements and structure-aware chunks with provenance.

Outputs (BigQuery, replaced each run; JSON copies in gs://<processed>/silver/):
  vsi_silver.doc_elements  one row per atomic element (SOP line, invoice page, DRONA card, rule, media item)
  vsi_silver.doc_chunks    retrieval units: SOP section (heading + its lines, line ids kept for citation), invoice page,
                           DRONA card, symptom rule, media clip/audio/image. `source_uri` points at the landing object.

Chunking rules (see docs/architecture/MULTIMODAL_BEST_PRACTICES.md §C):
  - SOP: one chunk per section; context header "SOP title › section"; long sections split at ~12 lines; every chunk
    carries its exact line ids; only reviewStatus='verified' content is marked citable.
  - Invoice: one chunk per page; text from a deterministic layout parser (pdftotext -layout); PDF also embedded natively.
  - Media: one chunk per clip/audio/image (≤ 8 s clips); caption text from the QA'd manifest; QA-failed clips excluded.

Usage: python3 knowledge/generators/lakehouse_silver_docs.py [--dt 2026-11-29]
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

K = Path(__file__).resolve().parents[1]
V2 = K / "v2"
PROJECT = os.environ.get("VSI_PROJECT", "v-si-516005")
LANDING = os.environ.get("VSI_LANDING", "gs://v-si-516005-lz-landing")
PROCESSED = os.environ.get("VSI_PROCESSED", "gs://v-si-516005-lz-processed")
ENV = {**os.environ, "CLOUDSDK_METRICS_ENVIRONMENT": "datacloud.jetski"}
NOW = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")

# v2 SOP → demo context (vertical / asset / site) for retrieval filters
SOP_CTX = {
    "VSI-CONV-SOP-01": ("plant", "CV-12", "conveyor"),
    "VSI-GC-SOP-01": ("mine", "STP-S4-950", "stope"),
    "VSI-RAIL-SOP-01": ("logistics", "RAKE-JSG-1128", "rake"),
    "VSI-LOTO-SOP-01": ("safety", "ISO-CV12-MCC", "isolator"),
    "VSI-AP-SOP-01": ("commercial", None, None),
    "VSI-HSE-SOP-01": ("all", None, None),
}
DEMO_VERTICAL = {"D1": "plant", "D2": "mine", "D3": "logistics", "D4": "safety", "D5": "commercial", "OPEN": "all"}
MAX_LINES = 12


def sh(cmd: list[str], **kw) -> str:
    r = subprocess.run(cmd, capture_output=True, text=True, env=ENV, **kw)
    if r.returncode != 0:
        raise RuntimeError(f"{' '.join(cmd[:3])}: {(r.stderr or r.stdout)[-1200:]}")
    return r.stdout


def jl(p: Path) -> list[dict]:
    return [{k: (json.loads(v) if isinstance(v, str) and v[:1] in "[{" else v) for k, v in json.loads(x).items()}
            for x in p.read_text(encoding="utf-8").splitlines() if x.strip()]


def chunk(**kw) -> dict:
    base = {"chunk_id": None, "doc_id": None, "doc_type": None, "title": None, "section": None, "text": None, "page": None,
            "line_ids": None, "sop_id": None, "asset_id": None, "asset_class": None, "site": None, "vertical": None,
            "language": "en", "modality": "text", "review_status": None, "source_uri": None, "mime_type": "text/plain",
            "t_start_s": None, "t_end_s": None, "synthetic": True, "parser": None, "created_at": NOW}
    base.update(kw)
    return base


def sop_chunks(sop: dict, uri: str, assets: dict) -> tuple[list[dict], list[dict]]:
    sid, status = sop["sopId"], sop.get("reviewStatus", "unreviewed")
    title = re.sub(r"^(Vedanta\s+)?SOP\s+[A-Z0-9-]+\s*[:\-–]\s*", "", sop.get("title") or sid).strip()
    vertical, asset_id, asset_class = SOP_CTX.get(sid, ("general", None, None))
    site = assets.get(asset_id, {}).get("site") if asset_id else None
    elements, chunks, section, buf = [], [], "Overview", []

    def flush():
        if not buf:
            return
        for i in range(0, len(buf), MAX_LINES):
            part = buf[i:i + MAX_LINES]
            ids = [ln["lineId"] for ln in part]
            body = "\n".join(f"[{ln['lineId']}] {ln['text']}" for ln in part)
            chunks.append(chunk(chunk_id=f"{ids[0]}..{ids[-1].rsplit('-', 1)[-1]}", doc_id=sid, doc_type="sop", title=title, section=section,
                                text=f"{sid} · {title} › {section}\n{body}", line_ids=",".join(ids), sop_id=sid, asset_id=asset_id,
                                asset_class=asset_class, site=site, vertical=vertical, review_status=status, source_uri=uri,
                                mime_type="application/json", parser="sop-json-lines@1"))

    for ln in sop["lines"]:
        elements.append({"element_id": ln["lineId"], "doc_id": sid, "doc_type": "sop", "kind": ln.get("kind"), "seq": ln.get("n"),
                         "text": ln["text"], "review_status": status, "source_uri": uri, "created_at": NOW})
        if ln.get("kind") == "heading":
            flush()
            buf, section = [ln], ln["text"].strip()
        else:
            buf.append(ln)
    flush()
    return elements, chunks


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dt", default="2026-11-29")
    a = ap.parse_args()
    L = lambda source, rel: f"{LANDING}/source={source}/dt={a.dt}/{rel}"  # noqa: E731
    assets = {x["assetId"]: x for x in json.loads((V2 / "assets" / "assets_v2.json").read_text(encoding="utf-8"))}
    elements, chunks = [], []

    # --- v2 SOPs (6, all verified)
    for p in sorted((V2 / "sops").glob("VSI-*.json")):
        e, c = sop_chunks(json.loads(p.read_text(encoding="utf-8")), L("dms_sops", p.name), assets)
        elements += e
        chunks += c
    # --- v1 SOPs (persona SOPs + policies), status kept; only verified ones are citable downstream
    v1 = {}
    for ln in jl(K / "sops" / "sop_lines.jsonl"):
        v1.setdefault(ln["sopId"], {"sopId": ln["sopId"], "reviewStatus": ln.get("reviewStatus"), "lines": []})["lines"].append(ln)
    docs = {d["sopId"]: d for d in jl(K / "sops" / "sop_docs.jsonl")} if (K / "sops" / "sop_docs.jsonl").exists() else {}
    for sid, s in v1.items():
        s["title"] = docs.get(sid, {}).get("title", sid)
        s["lines"].sort(key=lambda x: x.get("n", 0))
        e, c = sop_chunks(s, L("v1_dms_sops", "sop_lines.jsonl"), assets)
        for x in c:
            x["vertical"] = "general"
        elements += e
        chunks += c

    # --- Invoices: one page each; deterministic layout parse + native PDF for embedding
    inv_meta = {i["invoiceId"]: i for i in jl(V2 / "commercial" / "invoices.jsonl")}
    for iid, inv in sorted(inv_meta.items()):
        pdf = V2 / "commercial" / inv["file"]
        text = re.sub(r"[ \t]{2,}", "  ", sh(["pdftotext", "-layout", str(pdf), "-"])).strip()
        uri = L("sap_fi_commercial", inv["file"])
        elements.append({"element_id": f"{iid}-p1", "doc_id": iid, "doc_type": "invoice", "kind": "page", "seq": 1, "text": text,
                         "review_status": "record", "source_uri": uri, "created_at": NOW})
        chunks.append(chunk(chunk_id=f"{iid}-p1", doc_id=iid, doc_type="invoice", title=f"Invoice {inv['invoiceNo']}", section="page 1",
                            text=f"Contractor invoice {inv['invoiceNo']} · PO {inv['poNo']} · period {inv['period']}\n{text}", page=1,
                            vertical="commercial", language=inv.get("language", "en"), modality="document", review_status="record",
                            source_uri=uri, mime_type="application/pdf", parser="pdftotext-layout@poppler"))

    # --- DRONA past-fix cards
    for d in json.loads((V2 / "memory" / "drona_v2.json").read_text(encoding="utf-8")):
        a_ = assets.get(d["assetId"], {})
        txt = f"Past fix {d['cardId']} on {d['assetId']} ({d.get('componentId')}): symptom: {d['symptom']}. Root cause: {d['rootCause']}. Verified fix: {d['verifiedFix']}. Outcome: {d['outcome']}."
        elements.append({"element_id": d["cardId"], "doc_id": d["cardId"], "doc_type": "drona", "kind": "card", "seq": 1, "text": txt,
                         "review_status": "verified", "source_uri": L("drona_knowledge", "drona_v2.json"), "created_at": NOW})
        chunks.append(chunk(chunk_id=d["cardId"], doc_id=d["cardId"], doc_type="drona", title=f"Past fix {d['cardId']}", text=txt,
                            asset_id=d["assetId"], asset_class=a_.get("assetClass"), site=a_.get("site"),
                            vertical=DEMO_VERTICAL.get(d.get("demo"), "general"), review_status="verified",
                            source_uri=L("drona_knowledge", "drona_v2.json"), mime_type="application/json", parser="json@1"))

    # --- Symptom → cause → action rules
    for r in jl(V2 / "rules" / "symptom_rules.jsonl"):
        txt = f"Rule {r['ruleId']} ({r['assetClass']}, {r['modality']}): symptom '{r['symptom']}' → probable cause '{r['probableCause']}' → action '{r['action']}' (per {r['sopId']})."
        chunks.append(chunk(chunk_id=r["ruleId"], doc_id=r["ruleId"], doc_type="rule", title=f"Rule {r['ruleId']}", text=txt, sop_id=r["sopId"],
                            asset_class=r["assetClass"], vertical="general", review_status="verified",
                            source_uri=L("reliability_rules", "symptom_rules.jsonl"), mime_type="application/json", parser="json@1"))

    # --- Media: QA-passed clips (video+sound), their audio track, poster frame
    man = json.loads((V2 / "media" / "media_manifest.json").read_text(encoding="utf-8"))
    man = man if isinstance(man, list) else man.get("clips", [])
    demo_asset = {"D1": "CV-12", "D2": "STP-S4-950", "D3": "RAKE-JSG-1128", "D4": "ISO-CV12-MCC"}
    for m in man:
        if not m.get("usable"):
            continue
        exp = m.get("expected", {})
        aid = demo_asset.get(m["useCase"])
        a_ = assets.get(aid, {})
        cap = f"{exp.get('condition', '')} · {exp.get('finding') or m['id']} · component: {exp.get('component')} · AI-generated sample ({m.get('source', '')})"
        for kind, rel, mime, mod in (("video", Path(m["file"]).name, "video/mp4", "video"),
                                     ("audio", Path(m["file"]).with_suffix(".wav").name, "audio/wav", "audio"),
                                     ("frame", Path(m["poster"]).name if m.get("poster") else None, "image/jpeg", "image")):
            if not rel or not (V2 / "media" / rel).exists():
                continue
            chunks.append(chunk(chunk_id=f"{m['id']}:{kind}", doc_id=m["id"], doc_type=f"media_{kind}", title=m["id"], section=kind,
                                text=cap, asset_id=aid, asset_class=a_.get("assetClass"), site=a_.get("site"),
                                vertical=DEMO_VERTICAL.get(m["useCase"]), modality=mod, review_status="qa_passed",
                                source_uri=L("field_capture_media", rel), mime_type=mime, t_start_s=0.0,
                                t_end_s=float(m.get("durationS") or 8), parser="media-manifest@1"))
    # --- v1 scene photos (compliant vs hazard)
    for p in sorted((K / "scenes").glob("*.*")):
        if p.suffix.lower() not in (".png", ".jpg", ".jpeg"):
            continue
        cond = "hazard" if "hazard" in p.stem else "compliant"
        chunks.append(chunk(chunk_id=f"scene:{p.stem}", doc_id=p.stem, doc_type="media_image", title=p.stem, text=f"Site scene {p.stem}: {cond} example (AI-generated, v1)",
                            vertical="general", modality="image", review_status="qa_passed", source_uri=L("v1_scenes", p.name),
                            mime_type="image/png" if p.suffix == ".png" else "image/jpeg", parser="filename@1"))

    # --- integrity: unique ids, every chunk has provenance, every verified SOP line covered exactly once
    ids = [c["chunk_id"] for c in chunks]
    assert len(ids) == len(set(ids)), "duplicate chunk ids"
    assert all(c["source_uri"] and c["doc_id"] and c["doc_type"] for c in chunks)
    covered = [x for c in chunks if c["doc_type"] == "sop" for x in c["line_ids"].split(",")]
    all_lines = [e["element_id"] for e in elements if e["doc_type"] == "sop"]
    assert sorted(covered) == sorted(all_lines), "SOP lines lost or duplicated in chunking"

    with tempfile.TemporaryDirectory() as td:
        for name, rows in (("doc_elements", elements), ("doc_chunks", chunks)):
            f = Path(td) / f"{name}.jsonl"
            f.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in rows) + "\n", encoding="utf-8")
            sh(["gcloud", "storage", "cp", "--quiet", str(f), f"{PROCESSED}/silver/{name}/dt={a.dt}/{name}.jsonl", f"--project={PROJECT}"])
            sh(["bq", "load", f"--project_id={PROJECT}", "--replace", "--source_format=NEWLINE_DELIMITED_JSON", "--autodetect",
                "--label=datacloud:jetski", f"vsi_silver.{name}", f"{PROCESSED}/silver/{name}/dt={a.dt}/{name}.jsonl"])
            out = sh(["bq", "query", f"--project_id={PROJECT}", "--use_legacy_sql=false", "--format=json", "--label=datacloud:jetski",
                      f"SELECT COUNT(*) n FROM `{PROJECT}.vsi_silver.{name}`"])
            n = int(json.loads(out[out.find("["):])[0]["n"])
            print(f"{'OK ' if n == len(rows) else 'BAD'} vsi_silver.{name}: {n}/{len(rows)}")
    by = {}
    for c in chunks:
        by[c["doc_type"]] = by.get(c["doc_type"], 0) + 1
    print(json.dumps({"elements": len(elements), "chunks": len(chunks), "by_type": by,
                      "citable_sop_chunks": sum(1 for c in chunks if c["doc_type"] == "sop" and c["review_status"] == "verified")}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
