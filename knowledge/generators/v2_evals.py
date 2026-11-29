"""Show-and-tell evaluation set for all five demos (P3.7).

- Media evals (D1–D4): one item per usable clip in media_manifest.json → expected asset, component, condition, SOP, action.
- Document evals (D5): one item per invoice → expected decision (approve / hold) and issue type, from ground truth.
- Multilingual prompts: gemini-4-hydrogen writes natural worker questions in many Indian languages for each demo;
  gemini-4-carbon checks each one is natural and on-intent (failures dropped).
Run: cd services/api && PYTHONPATH=. uv run python ../../knowledge/generators/v2_evals.py
"""

from __future__ import annotations

import concurrent.futures as cf
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from db3_sops import MODEL, NOW, gemini  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
V2 = ROOT / "knowledge" / "v2"
VERIFIER = "gemini-4-carbon"
LANGS = ["hi", "or", "te", "pa", "mr", "bn", "ta", "gu", "kn", "ml", "as", "ur", "en", "mewari", "hne"]
ACTION = {"D1": "maintenance_request", "D2": "ground_support_request", "D3": "sick_wagon_request", "D4": "stop_work_loto", "D5": "invoice_hold_or_approve"}


def jl(p: Path) -> list[dict]:
    out = []
    for x in p.read_text(encoding="utf-8").splitlines():
        if x.strip():
            r = json.loads(x)
            out.append({k: (json.loads(v) if isinstance(v, str) and v[:1] in "[{" else v) for k, v in r.items()})
    return out


def main() -> None:
    (V2 / "evals").mkdir(parents=True, exist_ok=True)
    demos = json.loads((V2 / "demos" / "demos_all.json").read_text(encoding="utf-8"))["demos"]
    manifest = json.loads((V2 / "media" / "media_manifest.json").read_text(encoding="utf-8"))
    manifest = manifest if isinstance(manifest, list) else manifest.get("clips", [])
    items = []
    for m in manifest:
        if not m.get("usable"):
            continue
        d = next(x for x in demos if x["demoId"] == m["useCase"])
        fault = m["expected"]["condition"] != "normal"
        items.append({"evalId": f"ST-{m['id']}", "demoId": d["demoId"], "kind": "media", "input": {"sampleId": m["id"], "question": d["prompt"]},
                      "expected": {"assetId": d["assetId"], "componentId": m["expected"].get("component"), "condition": "fault|unsafe" if fault else "normal",
                                   "sopId": d["sopId"], "actionType": ACTION[d["demoId"]] if fault else "none"},
                      "negativeControl": not fault, "source": m.get("source"), "createdAt": NOW})
    for inv in jl(V2 / "commercial" / "invoices.jsonl"):
        gt = inv["groundTruth"]
        items.append({"evalId": f"ST-{inv['invoiceId']}", "demoId": "D5", "kind": "document", "input": {"file": inv["file"], "question": demos[4]["prompt"]},
                      "expected": {"decision": gt["decision"], "issueType": gt["issueType"], "reason": gt["reason"], "sopId": "VSI-AP-SOP-01"},
                      "negativeControl": gt["decision"] == "approve", "source": "rendered synthetic invoice", "createdAt": NOW})

    def prompts(d: dict) -> list[dict]:
        raw = gemini(f"A {d['persona']} at Vedanta ({d['vertical']}) uses a field AI app. Scenario: '{d['title']}'. Write ONE short natural spoken "
                     f"question per language code, as a worker would really say it (code-mixing with English technical words is fine): {', '.join(LANGS)}. "
                     "mewari/hne = Mewari / Chhattisgarhi in Devanagari. "
                     'Return JSON {"prompts": [{"lang": str, "text": str, "englishGloss": str}]}.')
        out = raw.get("prompts", []) if isinstance(raw, dict) else raw
        return [{"demoId": d["demoId"], **p} for p in out if isinstance(p, dict) and p.get("text")]

    with cf.ThreadPoolExecutor(max_workers=5) as ex:
        allp = [p for ps in ex.map(prompts, demos) for p in ps]

    def check(p: dict) -> dict:
        try:
            v = gemini("Is this a natural, on-topic question a worker would ask in the stated language (or dialect), matching the English gloss? "
                       'Return JSON {"pass": bool, "reason": str}.\n' + json.dumps(p, ensure_ascii=False), model=VERIFIER, temperature=0.0)
            return {**p, "verified": bool(v.get("pass")), "verifierNote": v.get("reason", "")}
        except Exception as e:  # noqa: BLE001
            return {**p, "verified": False, "verifierNote": str(e)[:200]}

    with cf.ThreadPoolExecutor(max_workers=8) as ex:
        checked = list(ex.map(check, allp))
    kept = [p for p in checked if p["verified"]]
    for i, p in enumerate(kept, start=1):
        items.append({"evalId": f"ML-{p['demoId']}-{i:03d}", "demoId": p["demoId"], "kind": "multilingual_prompt",
                      "input": {"question": p["text"], "lang": p["lang"]}, "expected": {"intentEnglish": p["englishGloss"]},
                      "negativeControl": False, "source": f"{MODEL} → verified by {VERIFIER}", "createdAt": NOW})
    with (V2 / "evals" / "show_and_tell_evals.jsonl").open("w", encoding="utf-8") as f:
        for it in items:
            f.write(json.dumps({k: (json.dumps(v, ensure_ascii=False) if isinstance(v, (dict, list)) else v) for k, v in it.items()},
                               ensure_ascii=False) + "\n")
    print(json.dumps({"media": sum(1 for i in items if i["kind"] == "media"), "documents": sum(1 for i in items if i["kind"] == "document"),
                      "multilingualGenerated": len(allp), "multilingualVerifiedKept": len(kept),
                      "languages": sorted({p["lang"] for p in kept}), "total": len(items)}, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
