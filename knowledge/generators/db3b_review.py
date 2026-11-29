"""DB3b: safety review-and-repair loop for every SOP / standard / policy (not a sample).

  verify (Gemini Pro, strict on safety-critical errors only) -> if fail: revise (Gemini Flash, given the issues)
  -> re-verify ... up to MAX_ROUNDS. Docs still failing are marked reviewStatus="needs_human".
Line IDs are re-assigned deterministically after each revision.
Run: cd services/api && PYTHONPATH=. uv run python ../../knowledge/generators/db3b_review.py
"""

from __future__ import annotations

import concurrent.futures as cf
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from db3_sops import DOC_SHAPE, MODEL, NOW, gemini  # noqa: E402

from app.contracts import SopDoc  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
SOPS = Path(os.environ.get("VSI_SOPS_DIR", str(ROOT / "knowledge" / "sops")))
VERIFIER = os.environ.get("VSI_VERIFY_MODEL", "gemini-4-carbon")
MAX_ROUNDS = 2

VERIFY = (
    "You are a senior mining / smelter / power-plant safety auditor in India (DGMS, Factories Act, IS/IEC, Vedanta VSF and CRM). "
    "Review this SYNTHETIC SOP for a contract worker. Set pass=false ONLY for: safety-critical errors (advice that could injure "
    "someone or violate a legal requirement), technically wrong procedures, wrong-industry content, or internal contradictions. "
    "Minor style or completeness suggestions go in 'suggestions' and do NOT fail the document. "
    'Return JSON {"pass": bool, "critical": [str], "suggestions": [str]}.'
)


def verify(doc: dict) -> dict:
    return gemini(VERIFY + "\n\n" + json.dumps({"title": doc["title"], "lines": [f"{l['lineId']}: {l['text']}" for l in doc["lines"]]},
                                               ensure_ascii=False), model=VERIFIER, temperature=0.0)


def revise(doc: dict, critical: list[str]) -> dict:
    raw = gemini(
        "Revise this Vedanta SOP so that EVERY listed critical issue is fully fixed. Keep the same topic, audience and structure. "
        "Be safety-conservative: when unsure, stop work and call the supervisor.\n"
        f"Critical issues:\n- " + "\n- ".join(critical) + "\n\nCurrent SOP:\n" +
        json.dumps({"title": doc["title"], "sections": doc.get("sections", []), "lines": [l["text"] for l in doc["lines"]]}, ensure_ascii=False)
        + "\n\n" + DOC_SHAPE)
    if isinstance(raw, list):
        raw = {"title": doc["title"], "sections": doc.get("sections", []), "lines": raw}
    lines = [{"lineId": f"{doc['sopId']}-L{n:02d}", "n": n, "text": ln["text"].strip(), "kind": ln.get("kind", "step")}
             for n, ln in enumerate(raw["lines"], start=1) if isinstance(ln, dict) and ln.get("text", "").strip()]
    return {**doc, "title": raw.get("title", doc["title"]), "sections": raw.get("sections", doc.get("sections", [])),
            "lines": lines, "version": f"draft-0.{int(doc['version'].split('.')[-1]) + 1}"}


def review(path: Path) -> dict:
    doc = json.loads(path.read_text(encoding="utf-8"))
    history = []
    for rnd in range(MAX_ROUNDS + 1):
        v = verify(doc)
        history.append({"round": rnd, "pass": bool(v.get("pass")), "critical": v.get("critical", [])})
        if v.get("pass"):
            doc["reviewStatus"] = "verified"
            break
        if rnd == MAX_ROUNDS:
            doc["reviewStatus"] = "needs_human"
            break
        doc = revise(doc, v.get("critical", []) or ["Unspecified critical issue: re-check safety correctness"])
    doc["prov"] = {**doc["prov"], "generator": f"{MODEL}+review:{VERIFIER}@db3b_review.py", "createdAt": NOW}
    SopDoc.model_validate(doc)
    path.write_text(json.dumps(doc, indent=2, ensure_ascii=False), encoding="utf-8")
    return {"sopId": doc["sopId"], "status": doc["reviewStatus"], "rounds": len(history) - 1, "history": history}


def main() -> None:
    paths = sorted(SOPS.glob("V*.json"))
    results, errors = [], []
    with cf.ThreadPoolExecutor(max_workers=6) as ex:
        futs = {ex.submit(review, p): p.stem for p in paths}
        for f in cf.as_completed(futs):
            try:
                results.append(f.result())
            except Exception as e:  # noqa: BLE001
                errors.append(f"{futs[f]}: {e}")
    results.sort(key=lambda r: r["sopId"])
    (SOPS / "_review_report.json").write_text(json.dumps(results, indent=2, ensure_ascii=False), encoding="utf-8")

    docs = [json.loads(p.read_text(encoding="utf-8")) for p in paths]
    with (SOPS / "sop_docs.jsonl").open("w", encoding="utf-8") as f:
        for d in docs:
            f.write(json.dumps({k: v for k, v in d.items() if k != "lines"} | {"lineCount": len(d["lines"])}, ensure_ascii=False) + "\n")
    with (SOPS / "sop_lines.jsonl").open("w", encoding="utf-8") as f:
        for d in docs:
            for ln in d["lines"]:
                f.write(json.dumps({"sopId": d["sopId"], "reviewStatus": d.get("reviewStatus", "unreviewed"), **ln}, ensure_ascii=False) + "\n")
    old = SOPS / "_verifier_report.json"
    if old.exists():
        old.unlink()
    summary = {s: sum(1 for r in results if r["status"] == s) for s in ("verified", "needs_human")}
    print(json.dumps({"docs": len(results), **summary, "fixedByRevision": sum(1 for r in results if r["status"] == "verified" and r["rounds"] > 0),
                      "errors": errors}, indent=2))


if __name__ == "__main__":
    main()
