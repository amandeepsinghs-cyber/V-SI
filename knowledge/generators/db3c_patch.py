"""DB3c: targeted line-level safety patches for SOPs still marked needs_human.

Loop (max 3 rounds per doc): Pro verifier lists critical issues -> Flash returns JSON line patches
(replace / delete / insert_after) touching ONLY the cited lines -> patches applied deterministically -> Pro re-verifies.
This avoids full rewrites that re-introduce old errors. Line IDs are renumbered after patching.
Run: cd services/api && PYTHONPATH=. uv run python ../../knowledge/generators/db3c_patch.py
"""

from __future__ import annotations

import concurrent.futures as cf
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from db3_sops import MODEL, NOW, gemini  # noqa: E402
from db3b_review import SOPS, VERIFIER, verify  # noqa: E402

from app.contracts import SopDoc  # noqa: E402

MAX_ROUNDS = 3


def patch(doc: dict, critical: list[str]) -> dict:
    listing = "\n".join(f"{l['lineId']} [{l['kind']}]: {l['text']}" for l in doc["lines"])
    raw = gemini(
        "Fix ONLY the critical safety issues below in this SOP by returning line-level patches. Do not touch other lines. "
        "Be safety-conservative and correct for India (DGMS MMR 1961 / CMR 2017, CEA Regulations 2023, Factories Act). "
        "Contract workers must never operate MCC/HT switchgear isolators themselves; authorised electrical persons do that "
        "and the worker applies a personal lock. Never suggest water on molten metal/bath. Remove any contradicted lines.\n"
        "Critical issues:\n- " + "\n- ".join(critical) + "\n\nSOP lines:\n" + listing + "\n\n"
        'Return JSON {"patches": [{"op": "replace|delete|insert_after", "lineId": str, "text": str, "kind": "heading|step|nogo|note|definition"}]}. '
        "For insert_after, lineId is the line to insert after. Keep step numbering consistent in replaced/inserted text.",
        temperature=0.2)
    patches = raw.get("patches", []) if isinstance(raw, dict) else raw
    lines = [dict(l) for l in doc["lines"]]
    for p in patches:
        idx = next((i for i, l in enumerate(lines) if l["lineId"] == p.get("lineId")), None)
        if idx is None:
            continue
        if p["op"] == "delete":
            lines.pop(idx)
        elif p["op"] == "replace":
            lines[idx] = {**lines[idx], "text": p["text"].strip(), "kind": p.get("kind", lines[idx]["kind"])}
        elif p["op"] == "insert_after":
            lines.insert(idx + 1, {"lineId": f"{p['lineId']}-new", "n": 0, "text": p["text"].strip(), "kind": p.get("kind", "step")})
    renum = [{"lineId": f"{doc['sopId']}-L{n:02d}", "n": n, "text": l["text"], "kind": l["kind"]} for n, l in enumerate(lines, start=1)]
    return {**doc, "lines": renum, "version": f"draft-0.{int(doc['version'].split('.')[-1]) + 1}"}


def fix(path: Path) -> dict:
    doc = json.loads(path.read_text(encoding="utf-8"))
    hist = []
    for rnd in range(MAX_ROUNDS + 1):
        v = verify(doc)
        hist.append({"round": rnd, "pass": bool(v.get("pass")), "critical": v.get("critical", [])})
        if v.get("pass"):
            doc["reviewStatus"] = "verified"
            break
        if rnd == MAX_ROUNDS:
            doc["reviewStatus"] = "needs_human"
            break
        doc = patch(doc, v.get("critical", []))
    doc["prov"] = {**doc["prov"], "generator": f"{MODEL}+patch+review:{VERIFIER}@db3c_patch.py", "createdAt": NOW}
    SopDoc.model_validate(doc)
    path.write_text(json.dumps(doc, indent=2, ensure_ascii=False), encoding="utf-8")
    return {"sopId": doc["sopId"], "status": doc["reviewStatus"], "rounds": len(hist) - 1, "history": hist}


def main() -> None:
    paths = [p for p in sorted(SOPS.glob("V*.json")) if json.loads(p.read_text(encoding="utf-8")).get("reviewStatus") != "verified"]
    results, errors = [], []
    with cf.ThreadPoolExecutor(max_workers=8) as ex:
        futs = {ex.submit(fix, p): p.stem for p in paths}
        for f in cf.as_completed(futs):
            try:
                results.append(f.result())
            except Exception as e:  # noqa: BLE001
                errors.append(f"{futs[f]}: {e}")
    report_path = SOPS / "_review_report.json"
    prior = {r["sopId"]: r for r in json.loads(report_path.read_text(encoding="utf-8"))}
    for r in results:
        prior[r["sopId"]] = {**r, "phase": "db3c_patch"}
    report_path.write_text(json.dumps(sorted(prior.values(), key=lambda r: r["sopId"]), indent=2, ensure_ascii=False), encoding="utf-8")

    docs = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(SOPS.glob("V*.json"))]
    with (SOPS / "sop_docs.jsonl").open("w", encoding="utf-8") as f:
        for d in docs:
            f.write(json.dumps({k: v for k, v in d.items() if k != "lines"} | {"lineCount": len(d["lines"])}, ensure_ascii=False) + "\n")
    with (SOPS / "sop_lines.jsonl").open("w", encoding="utf-8") as f:
        for d in docs:
            for ln in d["lines"]:
                f.write(json.dumps({"sopId": d["sopId"], "reviewStatus": d.get("reviewStatus", "unreviewed"), **ln}, ensure_ascii=False) + "\n")
    tot = {s: sum(1 for d in docs if d.get("reviewStatus") == s) for s in ("verified", "needs_human")}
    print(json.dumps({"patchedDocs": len(results), "fixedNow": sum(1 for r in results if r["status"] == "verified"),
                      "totals": tot, "errors": errors}, indent=2))


if __name__ == "__main__":
    main()
