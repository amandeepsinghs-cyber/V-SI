"""L1 · Land every knowledge file, unchanged, into the lakehouse landing zone.

gs://<landing>/source=<system>/dt=<yyyy-mm-dd>/<relative path>

Each local folder is mapped to the enterprise system it stands in for (synthetic demo data), so the landing
layout mirrors how real feeds would arrive (SAP PM/MM/FI, historian, e-PTW, DMS, field capture ...).
Verification: object count per source prefix == local file count (excluding caches / QA rejects / test fixtures).

Usage:  python3 knowledge/generators/lakehouse_land.py [--dt 2026-11-29] [--dry-run]
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path

K = Path(__file__).resolve().parents[1]
PROJECT = os.environ.get("VSI_PROJECT", "v-si-516005")
LANDING = os.environ.get("VSI_LANDING", "gs://v-si-516005-lz-landing")

# local folder (relative to knowledge/) -> source system label in the landing zone
SOURCES: dict[str, str] = {
    "v2/assets": "sap_pm_assets",
    "v2/telemetry": "historian_scada",
    "v2/sops": "dms_sops",
    "v2/memory": "drona_knowledge",
    "v2/logistics": "rail_logistics",
    "v2/safety": "eptw_safety",
    "v2/commercial": "sap_fi_commercial",  # includes invoices/ (PDF + PNG scans)
    "v2/media": "field_capture_media",
    "v2/diagrams": "engineering_drawings",
    "v2/rules": "reliability_rules",
    "v2/demos": "vsi_config",
    "v2/evals": "vsi_evals",
    "master": "v1_master_data",
    "scenes": "v1_scenes",
    "sops": "v1_dms_sops",
    "memory": "v1_drona_knowledge",
    "telemetry": "v1_historian",
    "evals": "v1_evals",
    "specs": "v1_specs",
}

# Not landed: caches, QA rejects, test-only fixtures, dotfiles.
EXCLUDE = r"(^|/)\.[^/]*$|_analysis_cache\.json$|\.rejected\d*\.png(\.json)?$|\.withdrawn\.|(^|/)test_fixtures/|(^|/)__pycache__/"


def local_files(folder: Path) -> list[Path]:
    rx = re.compile(EXCLUDE)
    return [p for p in folder.rglob("*") if p.is_file() and not rx.search(p.relative_to(folder).as_posix())]


def run(cmd: list[str]) -> str:
    env = {**os.environ, "CLOUDSDK_METRICS_ENVIRONMENT": "datacloud.jetski"}
    r = subprocess.run(cmd, capture_output=True, text=True, env=env)
    if r.returncode != 0:
        raise RuntimeError(f"{' '.join(cmd[:4])}…: {r.stderr[-800:]}")
    return r.stdout


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dt", default="2026-11-29")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    report, ok = {}, True
    for rel, source in SOURCES.items():
        folder = K / rel
        if not folder.exists():
            report[source] = {"skipped": "missing locally"}
            continue
        files = local_files(folder)
        dest = f"{LANDING}/source={source}/dt={a.dt}"
        if not a.dry_run:
            run(["gcloud", "storage", "rsync", "-r", "--quiet", f"--exclude=.*({EXCLUDE})", str(folder), dest, f"--project={PROJECT}"])  # rsync anchors at start
            listed = [x for x in run(["gcloud", "storage", "ls", "-r", f"{dest}/**", f"--project={PROJECT}"]).splitlines() if x and not x.endswith(":") and not x.endswith("/")]
        else:
            listed = []
        good = a.dry_run or len(listed) == len(files)
        ok &= good
        report[source] = {"local": rel, "files": len(files), "gcs": len(listed) if not a.dry_run else None, "ok": good,
                          "bytes": sum(p.stat().st_size for p in files)}
    total = {"files": sum(v.get("files", 0) for v in report.values()), "bytes": sum(v.get("bytes", 0) for v in report.values())}
    print(json.dumps({"landing": LANDING, "dt": a.dt, "sources": report, "total": total, "ok": ok}, indent=1))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
