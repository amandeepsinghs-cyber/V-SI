"""Push one data-build step to the cloud and verify it landed.

Usage: python knowledge/generators/push.py --step DB2 --dir knowledge/master
  - Uploads every file in --dir to gs://v-si-516005-vsi-kb/draft/<step>/<dir-name>/
  - Loads every *.jsonl into BigQuery v-si-516005:vsi_kb_draft.<stem> (replace, autodetect)
  - Verifies: GCS object count == local file count; BQ row count == local line count
Uses the gcloud / bq CLIs (the user's gcloud login), with Jetski resource attribution.
"""

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

PROJECT = "v-si-516005"
BUCKET = "gs://v-si-516005-vsi-kb"
DATASET = os.environ.get("VSI_DATASET", "vsi_kb_draft")
PREFIX = os.environ.get("VSI_PREFIX", "draft")
ENV = {**os.environ, "CLOUDSDK_METRICS_ENVIRONMENT": "datacloud.jetski"}


def run(cmd: list[str]) -> str:
    res = subprocess.run(cmd, env=ENV, capture_output=True, text=True)
    if res.returncode != 0:
        raise SystemExit(f"FAILED: {' '.join(cmd)}\n{res.stderr[-2000:]}")
    return res.stdout


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--step", required=True)
    ap.add_argument("--dir", required=True)
    args = ap.parse_args()
    local = Path(args.dir)
    files = sorted(p for p in local.rglob("*") if p.is_file() and not p.name.startswith("."))
    if not files:
        raise SystemExit(f"no files in {local}")
    dest = f"{BUCKET}/{PREFIX}/{args.step}/{local.name}/"
    run(["gcloud", "storage", "cp", "-r", f"{local}/*", dest, f"--project={PROJECT}"])
    listed = [line for line in run(["gcloud", "storage", "ls", "-r", f"{dest}**"]).splitlines() if line.strip()]
    report = {"step": args.step, "gcs": dest, "gcsObjects": len(listed), "localFiles": len(files), "tables": {}}

    for f in files:
        if f.name.endswith(".csv.gz"):
            # Large time-series: load from the GCS copy with an explicit schema, partitioned + clustered.
            import gzip
            table = f"{PROJECT}:{DATASET}.{f.name[:-7]}"
            local_rows = sum(1 for _ in gzip.open(f, "rt", encoding="utf-8")) - 1
            run(["bq", f"--project_id={PROJECT}", "load", "--replace", "--source_format=CSV", "--skip_leading_rows=1",
                 "--time_partitioning_field=ts", "--time_partitioning_type=DAY", "--clustering_fields=assetId,signal",
                 "--label", "datacloud:jetski", "--label", f"step:{args.step.lower()}", table, f"{dest}{f.relative_to(local)}",
                 "assetId:STRING,ts:TIMESTAMP,signal:STRING,value:FLOAT,unit:STRING,quality:STRING"])
            out = run(["bq", f"--project_id={PROJECT}", "query", "--use_legacy_sql=false", "--format=json",
                       "--label", "datacloud:jetski", f"SELECT COUNT(*) AS n FROM `{PROJECT}.{DATASET}.{f.name[:-7]}`"])
            bq_rows = int(json.loads(out)[0]["n"])
            report["tables"][f.name[:-7]] = {"local": local_rows, "bigquery": bq_rows, "ok": local_rows == bq_rows}
            continue
        if f.suffix != ".jsonl":
            continue
        table = f"{PROJECT}:{DATASET}.{f.stem}"
        local_rows = sum(1 for line in f.open(encoding="utf-8") if line.strip())
        run(["bq", f"--project_id={PROJECT}", "load", "--replace", "--autodetect",
             "--source_format=NEWLINE_DELIMITED_JSON", "--label", "datacloud:jetski",
             "--label", f"step:{args.step.lower()}", table, str(f)])
        out = run(["bq", f"--project_id={PROJECT}", "query", "--use_legacy_sql=false", "--format=json",
                   "--label", "datacloud:jetski",
                   f"SELECT COUNT(*) AS n FROM `{PROJECT}.{DATASET}.{f.stem}`"])
        bq_rows = int(json.loads(out)[0]["n"])
        report["tables"][f.stem] = {"local": local_rows, "bigquery": bq_rows, "ok": local_rows == bq_rows}

    ok = report["gcsObjects"] >= report["localFiles"] and all(t["ok"] for t in report["tables"].values())
    report["ok"] = ok
    print(json.dumps(report, indent=2))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
