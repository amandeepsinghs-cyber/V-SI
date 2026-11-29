"""L2 · Bronze: every landed JSONL / CSV(.gz) file becomes a BigQuery table in `vsi_bronze`, read straight from the
landing zone (lineage = landing URI), with ingestion metadata and no business logic.

  vsi_bronze.<source>__<file stem>   (+ _source_uri, _ingested_at)

Method: temporary external table over the landing object (schema auto-detected) → CTAS into a native Bronze table
→ drop the external table. Verification: Bronze row count == line count of the landed file.
Documents and media (PDF/PNG/MP4/WAV/SVG/JSON documents) stay as objects; they are catalogued by the object table
`vsi_bronze.landing_objects` and parsed in L4.

Usage:  python3 knowledge/generators/lakehouse_bronze.py [--dt 2026-11-29]
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import re
import subprocess
import sys
from pathlib import Path

PROJECT = os.environ.get("VSI_PROJECT", "v-si-516005")
LANDING = os.environ.get("VSI_LANDING", "gs://v-si-516005-lz-landing")
DATASET = "vsi_bronze"
ENV = {**os.environ, "CLOUDSDK_METRICS_ENVIRONMENT": "datacloud.jetski"}
K = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(Path(__file__).parent))
from lakehouse_land import EXCLUDE, SOURCES  # noqa: E402


def sh(cmd: list[str]) -> str:
    r = subprocess.run(cmd, capture_output=True, text=True, env=ENV)
    if r.returncode != 0:
        raise RuntimeError(f"{' '.join(cmd[:3])}: {(r.stderr or r.stdout)[-1200:]}")
    return r.stdout


def bq(sql: str) -> list[dict]:
    out = sh(["bq", "query", f"--project_id={PROJECT}", "--use_legacy_sql=false", "--format=json", "--label=datacloud:jetski",
              "--max_rows=1000", sql])
    out = out[out.find("["):] if "[" in out else "[]"
    return json.loads(out or "[]")


def table_name(source: str, stem: str) -> str:
    return re.sub(r"[^a-zA-Z0-9_]", "_", f"{source}__{stem}").lower()[:1000]


def local_lines(p: Path) -> int:
    opener = gzip.open if p.suffix == ".gz" else open
    with opener(p, "rt", encoding="utf-8") as f:
        n = sum(1 for line in f if line.strip())
    return n - (1 if ".csv" in p.name else 0)  # CSV header


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dt", default="2026-11-29")
    a = ap.parse_args()
    rx = re.compile(EXCLUDE)
    report, ok = [], True
    for rel, source in SOURCES.items():
        folder = K / rel
        if not folder.exists():
            continue
        for p in sorted(folder.rglob("*")):
            relp = p.relative_to(folder).as_posix()
            if not p.is_file() or rx.search(relp) or not (p.name.endswith(".jsonl") or p.name.endswith(".csv") or p.name.endswith(".csv.gz")):
                continue
            uri = f"{LANDING}/source={source}/dt={a.dt}/{relp}"
            stem = p.name.split(".")[0]
            t = table_name(source, stem)
            fmt = "NEWLINE_DELIMITED_JSON" if p.name.endswith(".jsonl") else "CSV"
            opts = f"format='{fmt}', uris=['{uri}']" + (", skip_leading_rows=1, compression='GZIP'" if p.name.endswith(".gz")
                                                       else ", skip_leading_rows=1" if fmt == "CSV" else "")
            ext = f"`{PROJECT}.{DATASET}._ext_{t}`"
            bq(f"CREATE OR REPLACE EXTERNAL TABLE {ext} OPTIONS ({opts})")
            bq(f"""CREATE OR REPLACE TABLE `{PROJECT}.{DATASET}.{t}`
                   OPTIONS (labels=[('medallion','bronze'),('source','{source[:60]}')], description='Bronze raw load of {uri}') AS
                   SELECT *, '{uri}' AS _source_uri, CURRENT_TIMESTAMP() AS _ingested_at FROM {ext}""")
            bq(f"DROP EXTERNAL TABLE {ext}")
            n = int(bq(f"SELECT COUNT(*) AS n FROM `{PROJECT}.{DATASET}.{t}`")[0]["n"])
            exp = local_lines(p)
            good = n == exp
            ok &= good
            report.append({"table": t, "rows": n, "expected": exp, "ok": good})
            print(f"{'OK ' if good else 'BAD'} {t}: {n}/{exp}", flush=True)
    print(json.dumps({"tables": len(report), "rows": sum(r["rows"] for r in report), "ok": ok}))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
