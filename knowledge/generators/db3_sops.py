"""DB3: SOPs, cross-cutting standards, worker policies and OEM fault codes via Gemini Flash (Vertex AI).

Run (from repo root):  cd services/api && PYTHONPATH=. uv run python ../../knowledge/generators/db3_sops.py
Auth: the user's gcloud login (access token from `gcloud auth print-access-token`); project v-si-516005.
Line IDs are assigned deterministically by this script (SOPID-L01..), never by the model.
"""

from __future__ import annotations

import concurrent.futures as cf
import datetime as dt
import json
import os
import random
import subprocess
import urllib.request
from pathlib import Path

from app.contracts import OemFaultCode, SopDoc

ROOT = Path(__file__).resolve().parents[2]
SPECS = ROOT / "knowledge" / "specs"
OUT_SOP = ROOT / "knowledge" / "sops"
OUT_OEM = ROOT / "knowledge" / "oem"
PROJECT = "v-si-516005"
MODEL = os.environ.get("VSI_GEN_MODEL", "gemini-4-hydrogen")
VERIFIER = os.environ.get("VSI_VERIFY_MODEL", "gemini-4-carbon")
URL = "https://aiplatform.googleapis.com/v1/projects/{p}/locations/global/publishers/google/models/{m}:generateContent"
NOW = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")

CONTEXT = (
    "You write SYNTHETIC but realistic internal operating documents for Vedanta Group (India: Hindustan Zinc, "
    "Vedanta Aluminium, power plants). Ground them in Indian regulation and good practice (DGMS MMR 1961, Factories Act, "
    "IS/IEC electrical safety, Vedanta Sustainability Framework VSF, Vedanta Critical Risk Management CRM risks). "
    "Never use real people's names. Be technically correct and safety-conservative. Plain, short sentences a contract "
    "worker can follow. Use metric units."
)

STANDARDS = [
    ("VSF-STD-LOTO", "Vedanta Standard: One Man One Lock energy isolation (LOTO) and try-start", ["CRM-03"]),
    ("VSF-STD-PTW", "Vedanta Standard: Electronic Permit to Work (e-PTW) and SIMOPS", ["CRM-03", "CRM-06"]),
    ("VSF-STD-SPILL", "Vedanta Standard: Zero Discharge hydrocarbon and chemical spill response", ["CRM-16"]),
    ("VSF-STD-GAS", "Vedanta Standard: Toxic gas (CO, H2S, SO2, HF) detection and evacuation", ["CRM-17"]),
    ("VSF-STD-REFUSE", "Vedanta Standard: Safety Pause and Right to Refuse for all workers including contractors", ["CRM-ALL"]),
    ("VSF-STD-CRM", "Vedanta Critical Risk Management: summary cards for CRM-01 to CRM-19 with key NO-GO controls", ["CRM-ALL"]),
]
POLICIES = [
    ("VED-POL-SHIFT", "Contract worker guide: shift timings, overtime, rest and attendance"),
    ("VED-POL-WELFARE", "Contract worker guide: PF, ESI, leave, wages and grievance helpline"),
    ("VED-POL-INDUCT", "Contract worker guide: site induction, PPE issue and medical fitness"),
]


def token() -> str:
    return subprocess.run(["gcloud", "auth", "print-access-token"], capture_output=True, text=True, check=True,
                          env={**os.environ, "CLOUDSDK_METRICS_ENVIRONMENT": "datacloud.jetski"}).stdout.strip()


TOKEN = token()


def gemini(prompt: str, model: str = MODEL, temperature: float = 0.4) -> dict:
    body = {"contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "systemInstruction": {"parts": [{"text": CONTEXT}]},
            "generationConfig": {"temperature": temperature, "responseMimeType": "application/json"}}
    global TOKEN
    for attempt in range(4):
        req = urllib.request.Request(URL.format(p=PROJECT, m=model), data=json.dumps(body).encode(),
                                     headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                data = json.loads(r.read())
            text = "".join(p.get("text", "") for p in data["candidates"][0]["content"]["parts"])
            return json.loads(text)
        except Exception as e:  # noqa: BLE001  (retry on transient / JSON errors)
            if "401" in str(e):  # access token expired (1 h): refresh from the user's gcloud login
                TOKEN = token()
            if attempt == 3:
                raise RuntimeError(f"{model} failed: {e}") from e
    raise AssertionError


DOC_SHAPE = (
    'Return JSON: {"title": str, "sections": [str], "lines": [{"text": str, "kind": "heading|step|nogo|note|definition"}]}. '
    "40-55 lines total. Include: a purpose/scope heading, definitions, required PPE, numbered steps (put the number in the text, "
    "e.g. '3. ...'), at least 4 explicit NO-GO lines starting with 'NO-GO:', emergency actions, and sign-off. "
    "Each line is one sentence or one step."
)


def prov() -> dict:
    return {"dataSource": "generated", "generator": f"{MODEL}@db3_sops.py", "createdAt": NOW, "draftTier": True}


def make_doc(sop_id: str, kind: str, business: str, personas: list[str], risks: list[str], prompt: str) -> dict:
    raw = gemini(prompt + "\n\n" + DOC_SHAPE)
    if isinstance(raw, list):  # model occasionally returns the lines array at top level
        raw = {"title": sop_id, "sections": [], "lines": raw}
    lines = [{"lineId": f"{sop_id}-L{n:02d}", "n": n, "text": ln["text"].strip(), "kind": ln.get("kind", "step")}
             for n, ln in enumerate(raw["lines"], start=1) if ln.get("text", "").strip()]
    doc = {"sopId": sop_id, "title": raw["title"], "kind": kind, "business": business, "personaIds": personas,
           "criticalRisks": risks, "version": "draft-0.1", "sections": raw.get("sections", []), "lines": lines, "prov": prov()}
    return SopDoc.model_validate(doc).model_dump()


def make_oem(spec: dict) -> list[dict]:
    a = spec["assets"]
    raw = gemini(
        f"Write 8 realistic fault/alarm codes for {a['model']} ({a['assetClass']}, OEM style: {a['oem']}) used by a "
        f"{spec['title']} at a {spec['site']['name']}. Theme: {spec['faultCodeTheme']}. "
        'Return JSON: {"codes": [{"code": str, "meaning": str, "firstActions": [str, str, str]}]}. '
        "Codes look like OEM codes (e.g. 'E-214', 'HYD-07'). First actions are safe, conservative, and say when to stop and call the supervisor."
    )
    out = []
    for c in raw["codes"][:8]:
        out.append(OemFaultCode.model_validate({
            "code": c["code"], "assetClass": a["assetClass"], "oem": a["oem"], "meaning": c["meaning"],
            "firstActions": c["firstActions"], "sopRefs": [f"VSI-{spec['personaId']}-SOP-01"], "prov": prov(),
        }).model_dump())
    return out


def main() -> None:
    OUT_SOP.mkdir(parents=True, exist_ok=True)
    OUT_OEM.mkdir(parents=True, exist_ok=True)
    specs = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(SPECS.glob("P*.json"))]
    jobs = []
    for s in specs:
        for i, sop in enumerate(s["sops"], start=1):
            sid = f"VSI-{s['personaId']}-SOP-{i:02d}"
            prompt = (f"Write Vedanta SOP {sid}: '{sop['topic']}'. Audience: {s['title']} (contract worker, may be a novice) at "
                      f"{s['site']['name']}, zone {s['zone']}. Equipment: {s['assets']['model']}. Relevant critical risks: "
                      f"{', '.join(sop['risks'])}. Reference real spill kit / muster / refuge locations generically.")
            jobs.append(("sop", sid, "persona_sop", s["business"], [s["personaId"]], sop["risks"], prompt))
    all_personas = [s["personaId"] for s in specs]
    for sid, title, risks in STANDARDS:
        jobs.append(("sop", sid, "standard", "cross", all_personas, risks, f"Write {sid}: '{title}'. Applies to every site and every contractor."))
    for sid, title in POLICIES:
        jobs.append(("sop", sid, "policy", "cross", all_personas, [], f"Write {sid}: '{title}'. Use placeholder phone numbers like 1800-XXX-XXXX."))

    # Resume mode: keep docs already generated; only (re)generate missing ones. OEM codes reused if present.
    docs = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(OUT_SOP.glob("V*.json"))]
    have = {d["sopId"] for d in docs}
    oem_file = OUT_OEM / "oem_fault_codes.jsonl"
    codes = [json.loads(x) for x in oem_file.read_text(encoding="utf-8").splitlines()] if oem_file.exists() else []
    errors = []
    with cf.ThreadPoolExecutor(max_workers=8) as ex:
        futs = {ex.submit(make_doc, *j[1:]): j[1] for j in jobs if j[1] not in have}
        if not codes:
            futs.update({ex.submit(make_oem, s): f"OEM-{s['personaId']}" for s in specs})
        for f in cf.as_completed(futs):
            try:
                res = f.result()
                (codes.extend(res) if isinstance(res, list) else docs.append(res))
            except Exception as e:  # noqa: BLE001
                errors.append(f"{futs[f]}: {e}")

    docs.sort(key=lambda d: d["sopId"])
    for d in docs:
        (OUT_SOP / f"{d['sopId']}.json").write_text(json.dumps(d, indent=2, ensure_ascii=False), encoding="utf-8")
    with (OUT_SOP / "sop_docs.jsonl").open("w", encoding="utf-8") as f:
        for d in docs:
            f.write(json.dumps({k: v for k, v in d.items() if k != "lines"} | {"lineCount": len(d["lines"])}, ensure_ascii=False) + "\n")
    with (OUT_SOP / "sop_lines.jsonl").open("w", encoding="utf-8") as f:
        for d in docs:
            for ln in d["lines"]:
                f.write(json.dumps({"sopId": d["sopId"], **ln}, ensure_ascii=False) + "\n")
    with (OUT_OEM / "oem_fault_codes.jsonl").open("w", encoding="utf-8") as f:
        for c in codes:
            f.write(json.dumps(c, ensure_ascii=False) + "\n")

    # Verifier pass (different model) on a ~25% sample of persona SOPs.
    rng = random.Random(7)
    sample = rng.sample([d for d in docs if d["kind"] == "persona_sop"], k=max(1, len(docs) // 4))
    verdicts = []
    for d in sample:
        try:
            v = gemini("Review this synthetic industrial SOP for safety correctness, realism and clarity for a novice contract worker. "
                       'Return JSON {"pass": bool, "issues": [str]}.\n\n' + json.dumps({"title": d["title"], "lines": [l["text"] for l in d["lines"]]}),
                       model=VERIFIER, temperature=0.0)
            verdicts.append({"sopId": d["sopId"], **v, "verifier": VERIFIER})
        except Exception as e:  # noqa: BLE001
            verdicts.append({"sopId": d["sopId"], "pass": None, "issues": [f"verifier unavailable: {e}"], "verifier": VERIFIER})
    (OUT_SOP / "_verifier_report.json").write_text(json.dumps(verdicts, indent=2, ensure_ascii=False), encoding="utf-8")

    print(json.dumps({"model": MODEL, "docs": len(docs), "lines": sum(len(d["lines"]) for d in docs), "oemCodes": len(codes),
                      "errors": errors, "verifierSample": len(verdicts),
                      "verifierPass": sum(1 for v in verdicts if v.get("pass") is True)}, indent=2))


if __name__ == "__main__":
    main()
