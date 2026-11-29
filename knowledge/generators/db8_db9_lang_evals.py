"""DB8 glossary + DB9 eval set via Gemini Flash (verifier: Gemini Pro on a sample).
Run: cd services/api && PYTHONPATH=. uv run python ../../knowledge/generators/db8_db9_lang_evals.py
Outputs knowledge/i18n/glossary.jsonl, knowledge/evals/eval_items.jsonl (+ _verifier_report.json)
Any language is allowed at runtime; the glossary pins correct industrial terms for the 15 Gemini Live Indian languages
plus three dialects (Mewari, Marwari, Chhattisgarhi) that run on Hindi voice.
"""

from __future__ import annotations

import concurrent.futures as cf
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from db3_sops import MODEL, NOW, gemini  # noqa: E402

from app.contracts import EvalItem, GlossaryTerm  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
K = ROOT / "knowledge"
LANGS = ["hi", "bn", "mr", "te", "ta", "gu", "kn", "ml", "or", "pa", "as", "ur", "ne", "sd", "mewari", "marwari", "hne"]
VERIFIER = "gemini-3.1-pro-preview"


def jl(p: Path) -> list[dict]:
    return [json.loads(x) for x in p.read_text(encoding="utf-8").splitlines() if x.strip()]


def main() -> None:
    (K / "i18n").mkdir(parents=True, exist_ok=True)
    (K / "evals").mkdir(parents=True, exist_ok=True)
    specs = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted((K / "specs").glob("P*.json"))}
    lines = [ln for ln in jl(K / "sops" / "sop_lines.jsonl") if ln.get("reviewStatus") == "verified"]
    drona = jl(K / "memory" / "drona_cards.jsonl")
    line_ids = {ln["lineId"] for ln in lines}
    drona_ids = {d["cardId"] for d in drona}
    assets = jl(K / "master" / "assets.jsonl")

    def glossary(pid: str) -> list[dict]:
        s = specs[pid]
        raw = gemini(
            f"List 25 essential safety and equipment terms a {s['title']} at {s['site']['name']} uses daily "
            f"(equipment: {s['assets']['model']}). For each give the term as workers actually say it in each language code "
            f"{', '.join(LANGS)} (mewari/marwari/hne = Mewari, Marwari, Chhattisgarhi in Devanagari). Keep English loanwords where "
            'workers really use them (e.g. "LOTO", "PPE"). Return JSON {"terms": [{"english": str, "translations": {code: str}}]}.')
        return [GlossaryTerm.model_validate({"termId": f"GL-{pid}-{i:03d}", "english": t["english"],
                                             "translations": {k: v for k, v in t["translations"].items() if k in LANGS},
                                             "personaIds": [pid]}).model_dump() for i, t in enumerate(raw["terms"], start=1)]

    def evals(pid: str) -> list[dict]:
        """Line-anchored evals: pick SOP line groups first, then ask for the question those lines fully answer."""
        s = specs[pid]
        rnd = random.Random(int(pid[1:]))
        own = [ln for ln in lines if ln["sopId"].startswith(f"VSI-{pid}-") and ln["kind"] in ("step", "nogo")]
        groups = []
        for sop_id in sorted({ln["sopId"] for ln in own}):
            sl = [ln for ln in own if ln["sopId"] == sop_id]
            for _ in range(min(4, max(1, len(sl) // 6))):
                i = rnd.randrange(0, max(1, len(sl) - 2))
                groups.append(sl[i:i + 3])
        std = [ln for ln in lines if ln["sopId"].startswith("VSF-STD-") and ln["kind"] in ("step", "nogo")]
        for _ in range(2):
            i = rnd.randrange(0, len(std) - 2)
            groups.append(std[i:i + 3])
        groups = groups[:10]
        langs = ["en", "hi", "or", "te", "pa", "mr", "mewari", "en", "hi", "ta"]
        anchors = "\n".join(f"G{k}: " + " | ".join(f"{ln['lineId']}: {ln['text']}" for ln in g) for k, g in enumerate(groups))
        a_ids = [a["assetId"] for a in assets if pid in a["personaIds"]]
        raw = gemini(
            f"You write test questions for a field AI used by a {s['title']} at {s['site']['name']}. For EACH anchor group G0..G{len(groups)-1} "
            "below, write ONE natural question a worker would ask that is FULLY answered by those lines (no outside knowledge needed). "
            f"Use language codes in this order, cycling: {', '.join(langs)} (write the question in that language; code-mixing is fine). "
            "Also write 3 live_data questions answerable only from live telemetry of assets "
            f"{', '.join(a_ids)} (signals {', '.join(x['signal'] for x in s['assets']['signals'])}), and 2 fallback questions clearly "
            "outside any SOP (must be answered as labelled advisory).\n" + anchors + "\n"
            'Return JSON {"anchored": [{"group": int, "question": str, "lang": str, "category": "demo_beat|breadth", "rubric": str}], '
            '"live_data": [{"question": str, "lang": str, "expectedTool": str, "rubric": str}], '
            '"fallback": [{"question": str, "lang": str, "rubric": str}]}. expectedTool like "telemetry.latest(assetId, signal)".')
        if isinstance(raw, list):
            raw = {"anchored": raw, "live_data": [], "fallback": []}
        out, n = [], 0
        for it in raw.get("anchored", []):
            g = it.get("group")
            if not isinstance(g, int) or not 0 <= g < len(groups):
                continue
            n += 1
            out.append({"evalId": f"EV-{pid}-{n:03d}", "personaId": pid, "category": it.get("category", "breadth"),
                        "question": it["question"], "lang": it.get("lang", "en"), "expectedSopLines": [ln["lineId"] for ln in groups[g]],
                        "expectedDrona": None, "expectedTool": None, "mustBeAdvisory": False, "rubric": it.get("rubric", "")})
        for it in raw.get("live_data", []):
            n += 1
            out.append({"evalId": f"EV-{pid}-{n:03d}", "personaId": pid, "category": "live_data", "question": it["question"],
                        "lang": it.get("lang", "en"), "expectedSopLines": [], "expectedDrona": None,
                        "expectedTool": it.get("expectedTool"), "mustBeAdvisory": False, "rubric": it.get("rubric", "")})
        for it in raw.get("fallback", []):
            n += 1
            out.append({"evalId": f"EV-{pid}-{n:03d}", "personaId": pid, "category": "fallback", "question": it["question"],
                        "lang": it.get("lang", "en"), "expectedSopLines": [], "expectedDrona": None, "expectedTool": None,
                        "mustBeAdvisory": True, "rubric": it.get("rubric", "")})
        return [EvalItem.model_validate(e).model_dump() for e in out]

    gl, ev, errors = [], [], []
    with cf.ThreadPoolExecutor(max_workers=7) as ex:
        gl_file = K / "i18n" / "glossary.jsonl"
        if gl_file.exists():
            gl.extend({**json.loads(x), "translations": json.loads(json.loads(x)["translations"])} for x in gl_file.read_text(encoding="utf-8").splitlines() if x.strip())
            futs = {}
        else:
            futs = {ex.submit(glossary, pid): ("gl", pid) for pid in specs}
        futs.update({ex.submit(evals, pid): ("ev", pid) for pid in specs})
        for f in cf.as_completed(futs):
            kind, pid = futs[f]
            try:
                (gl if kind == "gl" else ev).extend(f.result())
            except Exception as e:  # noqa: BLE001
                errors.append(f"{kind}-{pid}: {e}")

    with (K / "i18n" / "glossary.jsonl").open("w", encoding="utf-8") as f:
        for g in sorted(gl, key=lambda x: x["termId"]):
            f.write(json.dumps({**g, "translations": json.dumps(g["translations"], ensure_ascii=False)}, ensure_ascii=False) + "\n")
    with (K / "evals" / "eval_items.jsonl").open("w", encoding="utf-8") as f:
        for e in sorted(ev, key=lambda x: x["evalId"]):
            f.write(json.dumps(e, ensure_ascii=False) + "\n")

    # Verifier (Pro) on EVERY line-anchored item; failures are dropped from the eval set.
    by_id = {ln["lineId"]: ln["text"] for ln in lines}

    def check(e: dict) -> dict:
        try:
            v = gemini("Is this question FULLY answered by the cited SOP text alone? Judge only sufficiency, not style. "
                       'Return JSON {"pass": bool, "reason": str}.\n' + json.dumps(
                           {"question": e["question"], "cited": [by_id[x] for x in e["expectedSopLines"]]}, ensure_ascii=False),
                       model=VERIFIER, temperature=0.0)
            return {"evalId": e["evalId"], **v}
        except Exception as ex2:  # noqa: BLE001
            return {"evalId": e["evalId"], "pass": None, "reason": str(ex2)}

    with cf.ThreadPoolExecutor(max_workers=8) as ex:
        report = list(ex.map(check, [e for e in ev if e["expectedSopLines"]]))
    passed = {r["evalId"] for r in report if r.get("pass") is True}
    ev = [e for e in ev if not e["expectedSopLines"] or e["evalId"] in passed]
    (K / "evals" / "_verifier_report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    with (K / "evals" / "eval_items.jsonl").open("w", encoding="utf-8") as f:
        for e in sorted(ev, key=lambda x: x["evalId"]):
            f.write(json.dumps(e, ensure_ascii=False) + "\n")

    cats = {}
    for e in ev:
        cats[e["category"]] = cats.get(e["category"], 0) + 1
    print(json.dumps({"model": MODEL, "glossaryTerms": len(gl), "languagesPerTerm": len(LANGS), "evalItems": len(ev),
                      "byCategory": cats, "evalsWithCitation": sum(1 for e in ev if e["expectedSopLines"]),
                      "anchoredChecked": len(report), "anchoredPassedKept": len(passed),
                      "errors": errors, "createdAt": NOW}, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
