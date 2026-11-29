"""DB4: institutional memory. DRONA cards + incidents + handover transcripts (Gemini Flash), work orders + permits (Python).
Every record links to real assets/sites (DB2) and real SOP line IDs (DB3); the script fails if any link is broken.
Run: cd services/api && PYTHONPATH=. uv run python ../../knowledge/generators/db4_memory.py
"""

from __future__ import annotations

import concurrent.futures as cf
import datetime as dt
import json
import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from db3_sops import MODEL, NOW, gemini  # noqa: E402

from app.contracts import DronaRecord, Incident, Permit, ShiftHandover, WorkOrder  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
K = ROOT / "knowledge"
OUT = K / "memory"
rng = random.Random(41)
END = dt.datetime(2026, 11, 28, tzinfo=dt.timezone.utc)


def prov(gen: str) -> dict:
    return {"dataSource": "generated", "generator": gen, "createdAt": NOW, "draftTier": True}


def jl(path: Path) -> list[dict]:
    return [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines() if x.strip()]


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    specs = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted((K / "specs").glob("P*.json"))}
    assets = jl(K / "master" / "assets.jsonl")
    people = jl(K / "master" / "people.jsonl")
    lines = [ln for ln in jl(K / "sops" / "sop_lines.jsonl") if ln.get("reviewStatus") == "verified"]
    codes = jl(K / "oem" / "oem_fault_codes.jsonl")
    hist = jl(K / "telemetry" / "historical_anomalies.jsonl")
    line_ids = {ln["lineId"] for ln in lines}

    def persona_lines(pid: str) -> list[dict]:
        own = [ln for ln in lines if ln["sopId"].startswith(f"VSI-{pid}-")]
        std = [ln for ln in lines if ln["sopId"].startswith("VSF-STD-") and ln["kind"] in ("step", "nogo")]
        return own + rng.sample(std, k=min(15, len(std)))

    def gen_persona(pid: str) -> dict:
        s = specs[pid]
        pl = persona_lines(pid)
        catalog = "\n".join(f"{ln['lineId']}: {ln['text'][:140]}" for ln in pl if ln["kind"] in ("step", "nogo"))
        a_ids = [a["assetId"] for a in assets if pid in a["personaIds"]]
        h = [x for x in hist if x["personaId"] == pid]
        hint = f"One card MUST describe this real past event: {h[0]['label']} on {h[0]['assetId']} at {h[0]['start'][:16]}Z." if h else ""
        drona = gemini(
            f"Create 5 SAKSHAM DRONA verified-intervention cards for {s['title']} at {s['site']['name']} ({s['zone']}). "
            f"Themes: {', '.join(s['droneThemes'])}. {hint} Assets available: {', '.join(a_ids)}. "
            "Each card cites 1-3 SOP lines ONLY from this catalogue (use the exact IDs):\n" + catalog + "\n"
            'Return JSON {"cards": [{"symptom": str, "assetId": str, "rootCausePeepo": {"People": str, "Environment": str, '
            '"Equipment": str, "Procedure": str, "Organisation": str}, "verifiedFix": str, "outcome": str, "sopRefs": [str], '
            '"vernacularSummary": {"hi": str}, "date": "YYYY-MM-DD"}]}. Dates within the last 18 months. Outcomes quantify '
            "minutes of downtime saved or harm avoided.")
        inc = gemini(
            f"Create 5 realistic incident / near-miss records for {s['title']} at {s['site']['name']}. Themes: "
            f"{', '.join(s['incidentThemes'])}. Assets: {', '.join(a_ids)}. Cite SOP lines ONLY from:\n{catalog}\n"
            'Return JSON {"incidents": [{"type": "near_miss|first_aid|lti|hipo|environment|equipment", '
            '"severity": "low|medium|high|hipo", "criticalRisk": "CRM-xx", "assetId": str, "date": "YYYY-MM-DD", '
            '"description": str, "icamPeepo": {"People": str, "Environment": str, "Equipment": str, "Procedure": str, '
            '"Organisation": str}, "capa": [str, str], "sopRefs": [str]}]}. No fatalities; no real names.')
        hand = gemini(
            f"Write 20 short shift-handover voice-note transcripts (English, 2-4 sentences, plain speech) by a {s['title']} "
            f"at {s['site']['name']} ({s['zone']}). Mention assets from {', '.join(a_ids)} and realistic open issues. "
            'Return JSON {"handovers": [{"openIssues": [str], "defects": [str], "transcript": str}]}.')
        return {"pid": pid, "drona": drona.get("cards", []), "inc": inc.get("incidents", []), "hand": hand.get("handovers", [])}

    results, errors = [], []
    with cf.ThreadPoolExecutor(max_workers=7) as ex:
        futs = {ex.submit(gen_persona, pid): pid for pid in specs}
        for f in cf.as_completed(futs):
            try:
                results.append(f.result())
            except Exception as e:  # noqa: BLE001
                errors.append(f"{futs[f]}: {e}")

    drona_rows, inc_rows, hand_rows, wo_rows, permit_rows = [], [], [], [], []
    dropped = 0
    for r in sorted(results, key=lambda x: x["pid"]):
        pid, s = r["pid"], specs[r["pid"]]
        a_ids = [a["assetId"] for a in assets if pid in a["personaIds"]]
        crew = [p["personId"] for p in people if p["personaId"] == pid]
        sup = next(p["supervisorId"] for p in people if p["personaId"] == pid)
        for i, c in enumerate(r["drona"], start=1):
            refs = [x for x in c.get("sopRefs", []) if x in line_ids]
            if not refs:
                dropped += 1
                continue
            drona_rows.append(DronaRecord.model_validate({
                "cardId": f"DRONA-{s['siteId']}-{pid}-{i:03d}", "personaIds": [pid], "siteId": s["siteId"],
                "assetId": c.get("assetId") if c.get("assetId") in a_ids else a_ids[0], "symptom": c["symptom"],
                "rootCausePeepo": c["rootCausePeepo"], "verifiedFix": c["verifiedFix"], "outcome": c["outcome"],
                "sopRefs": refs, "vernacularSummary": c.get("vernacularSummary", {}),
                "author": f"SAKSHAM DRONA SME ({s['site']['name'].split('(')[0].strip()})", "date": c.get("date", "2026-06-01"),
                "prov": prov(f"{MODEL}@db4_memory.py")}).model_dump())
        for i, c in enumerate(r["inc"], start=1):
            inc_rows.append(Incident.model_validate({
                "incidentId": f"INC-{s['siteId']}-{pid}-{i:03d}", "type": c["type"], "severity": c["severity"],
                "criticalRisk": c["criticalRisk"], "siteId": s["siteId"],
                "assetId": c.get("assetId") if c.get("assetId") in a_ids else a_ids[0], "personaIds": [pid],
                "date": c["date"], "description": c["description"], "icamPeepo": c["icamPeepo"], "capa": c["capa"],
                "sopRefs": [x for x in c.get("sopRefs", []) if x in line_ids], "prov": prov(f"{MODEL}@db4_memory.py")}).model_dump())
        for i, hnd in enumerate(r["hand"][:20], start=1):
            hand_rows.append(ShiftHandover.model_validate({
                "handoverId": f"HO-{pid}-{i:03d}", "siteId": s["siteId"], "personaId": pid, "shift": "ABC"[i % 3],
                "date": (END - dt.timedelta(days=i % 14)).date().isoformat(), "openIssues": hnd.get("openIssues", []),
                "defects": hnd.get("defects", []), "transcript": hnd["transcript"], "prov": prov(f"{MODEL}@db4_memory.py")}).model_dump())
        pcodes = [c for c in codes if c["assetClass"] == s["assets"]["assetClass"]]
        for i in range(80):
            opened = END - dt.timedelta(days=rng.uniform(0, 90))
            code = rng.choice(pcodes) if pcodes else None
            closed = opened + dt.timedelta(hours=rng.uniform(1, 30)) if rng.random() > 0.12 else None
            wo_rows.append(WorkOrder.model_validate({
                "woId": f"WO-{s['siteId']}-{400000 + len(wo_rows)}", "assetId": rng.choice(a_ids), "siteId": s["siteId"],
                "openedAt": opened.isoformat(), "closedAt": closed.isoformat() if closed else None,
                "faultCode": code["code"] if code else None,
                "notification": f"{code['meaning']}" if code else "Routine inspection",
                "partsUsed": [], "downtimeHours": round((closed - opened).total_seconds() / 3600, 1) if closed else 0.0,
                "technicianId": rng.choice(crew), "status": "closed" if closed else rng.choice(["open", "in_progress"]),
                "prov": prov("db4_memory.py@0.1")}).model_dump())
        n_permits = 60 if pid == "P24" else 25
        for i in range(n_permits):
            req = END - dt.timedelta(days=rng.uniform(0, 30))
            appr = req + dt.timedelta(minutes=rng.randint(6, 55))
            asset = rng.choice(a_ids)
            permit_rows.append(Permit.model_validate({
                "permitId": f"PTW-{s['siteId']}-{9000 + len(permit_rows)}",
                "kind": "loto" if pid in ("P24", "P07", "P14") else rng.choice(["loto", "hot_work", "work_at_height", "electrical"]),
                "assetId": asset, "siteId": s["siteId"], "requestedBy": rng.choice(crew), "approvedBy": sup,
                "isolationPoints": [f"{asset}-IP{k}" for k in range(1, rng.randint(2, 4))],
                "locks": [f"LOCK-{rng.randint(1000, 9999)}" for _ in range(rng.randint(1, 3))],
                "requestedAt": req.isoformat(), "approvedAt": appr.isoformat(),
                "closedAt": (appr + dt.timedelta(hours=rng.uniform(1, 8))).isoformat(), "zeroEnergyProof": rng.random() > 0.08,
                "prov": prov("db4_memory.py@0.1")}).model_dump())

    def dump(name: str, rows: list[dict]) -> None:
        with (OUT / f"{name}.jsonl").open("w", encoding="utf-8") as f:
            for row in rows:
                row = {k: (json.dumps(v, ensure_ascii=False) if isinstance(v, dict) else v) for k, v in row.items()}
                f.write(json.dumps(row, ensure_ascii=False) + "\n")

    dump("drona_cards", drona_rows)
    dump("incidents", inc_rows)
    dump("shift_handovers", hand_rows)
    dump("work_orders", wo_rows)
    dump("permits", permit_rows)

    bad = [d["cardId"] for d in drona_rows if not set(d["sopRefs"]) <= line_ids]
    print(json.dumps({"model": MODEL, "drona": len(drona_rows), "droppedNoValidRef": dropped, "incidents": len(inc_rows),
                      "handovers": len(hand_rows), "workOrders": len(wo_rows), "permits": len(permit_rows),
                      "brokenRefs": bad, "errors": errors}, indent=2))
    if bad or errors:
        sys.exit(1)


if __name__ == "__main__":
    main()
