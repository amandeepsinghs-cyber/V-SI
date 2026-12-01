import json
from fastapi.testclient import TestClient

from app.main import app
from app.v2 import api as v2

client = TestClient(app)


def test_v2_demos_and_assets() -> None:
    if not v2.available():
        return
    d = client.get("/api/v2/demos").json()
    ids = {x["demoId"] for x in d["demos"]}
    assert {"D1", "D2", "OPEN"} <= ids
    assert d["modelAnalyze"].startswith("gemini-4")
    for demo in d["demos"]:
        if not demo.get("assetId"):  # OPEN live check (any scene) and D5 invoices (documents) have no registered machine
            assert demo["demoId"] in ("OPEN", "D5")
            continue
        card = client.get(f"/api/v2/assets/{demo['assetId']}").json()
        assert card["serialNumber"] and card["components"] and card["signals"]
        assert card["diagramUrl"].endswith(".svg")
        assert client.get(card["diagramUrl"]).status_code == 200
        assert card["sop"]["reviewStatus"] == "verified", "only safety-verified SOPs in demos"


def test_v2_only_qa_passed_samples_offered() -> None:
    if not v2.available():
        return
    for demo in client.get("/api/v2/demos").json()["demos"]:
        for s in demo["samples"]:
            if s.get("kind") in ("document", "photo"):  # invoices / OPEN sample photos are QA-checked separately
                continue
            if s.get("hero"):  # demo-screen clips: QA-passed, or accepted by the owner with an explicit label (I-31)
                h = next(x for x in v2.hero_clips() if x["id"] == s["id"])
                assert (h.get("qa") or {}).get("pass") or (h.get("acceptedBy") and h.get("label"))
                continue
            m = next(x for x in v2.media() if x["id"] == s["id"])
            assert v2._usable(m)


def test_v2_sop_viewer() -> None:
    if not v2.available():
        return
    sop = client.get("/api/v2/sops/VSI-CONV-SOP-01").json()
    assert sop["lines"] and not sop["title"].lower().startswith("vedanta sop")


def test_v2_request_approval_lifecycle() -> None:
    if not v2.available():
        return
    r = client.post("/api/v2/requests", json={"demoId": "D1", "assetId": "CV-12", "title": "Replace tail pulley lagging",
                                              "finding": "Worn lagging band + rhythmic chirp"}).json()
    assert r["status"] == "pending_approval" and r["approver"]
    assert any(x["requestId"] == r["requestId"] for x in client.get("/api/v2/requests").json())
    d = client.post(f"/api/v2/requests/{r['requestId']}/decision", json={"decision": "approve", "by": "P05"}).json()
    assert d["status"] == "approved"
    assert client.post("/api/v2/requests/nope/decision", json={"decision": "approve"}).status_code == 404


def test_v2_access_code_required_when_configured(monkeypatch) -> None:
    monkeypatch.setattr(v2, "ACCESS_CODE", "pixel42")
    r = client.post("/api/v2/analyze", json={"demoId": "OPEN", "text": "hazard?"})
    assert r.status_code == 401
    assert client.get("/api/v2/demos").json()["accessRequired"] is True


def test_v2_rate_limit_blocks_before_model_call(monkeypatch) -> None:
    monkeypatch.setattr(v2, "ACCESS_CODE", "")
    monkeypatch.setattr(v2, "RATE_MAX", 0)
    r = client.post("/api/v2/analyze", json={"demoId": "OPEN", "text": "hazard?"})
    assert r.status_code == 429


def test_v2_all_five_demos_offered() -> None:
    d = {x["demoId"]: x for x in client.get("/api/v2/demos").json()["demos"]}
    assert {"OPEN", "D1", "D2", "D3", "D4", "D5"} <= set(d)
    assert len(d["D5"]["samples"]) == 12 and all(s["kind"] == "document" and s["imageUrl"] for s in d["D5"]["samples"])
    assert all(s["condition"] is None for s in d["D5"]["samples"]), "never leak invoice ground truth to the client"
    assert client.get(d["D5"]["samples"][0]["imageUrl"]).status_code == 200


def test_v2_invoice_rules_match_ground_truth() -> None:
    """Rules engine on perfectly-read invoices must reproduce every ground-truth decision (4 holds, 8 approves)."""
    for inv in v2.commercial()["invoices"]:
        ex = {k: inv[k] for k in ("invoiceNo", "poNo", "qty", "rateInr", "period")}
        checks, po = v2.invoice_checks(ex)
        failed = [c["check"] for c in checks if not c["ok"]]
        gt = inv["groundTruth"]
        assert po and (gt["decision"] == "hold") == bool(failed), (inv["invoiceId"], failed, gt)
        assert len(failed) <= 1, (inv["invoiceId"], failed)


def test_v2_request_follow_up_label_per_demo() -> None:
    r = client.post("/api/v2/requests", json={"demoId": "D4", "assetId": "ISO-CV12-MCC", "title": "Stop work", "finding": "2 locks, 3 workers"}).json()
    assert r["doneLabel"].startswith("permit re-verified") and r["requestedBy"].startswith("P24")
    r5 = client.post("/api/v2/requests", json={"demoId": "D5", "assetId": "INV/1", "title": "Hold", "finding": "rate", "actionType": "invoice_hold"}).json()
    assert "on hold" in r5["doneLabel"]


def test_v2_previous_finding_never_leaks_into_analysis_context() -> None:
    """A fault finding on one session must not turn the next analysis's telemetry into alarms."""
    v2._FAULT_STATE["CV-12"] = True
    try:
        ctx, _ = v2._context("D1")
        sig = json.loads(ctx)["liveSignals_CV-12"]
        baseline = [{s["signal"]: s["value"]} for s in v2.signals(v2.kb()["assets"]["CV-12"], False)]
        assert [list(x) for x in sig] == [list(x) for x in baseline]
        assert all(abs(list(a.values())[0] - list(b.values())[0]) < 5 for a, b in zip(sig, baseline))
    finally:
        v2._FAULT_STATE.pop("CV-12", None)


def test_v2_admin_reset_disabled_without_code_and_protected_with_code(monkeypatch) -> None:
    monkeypatch.delenv("VSI_ADMIN_CODE", raising=False)
    assert client.post("/api/v2/admin/reset").status_code == 404
    monkeypatch.setenv("VSI_ADMIN_CODE", "s3cret")
    assert client.post("/api/v2/admin/reset").status_code == 403
    client.post("/api/v2/requests", json={"demoId": "D1", "assetId": "CV-12", "title": "t", "finding": "f"})
    r = client.post("/api/v2/admin/reset", headers={"x-vsi-admin": "s3cret"})
    assert r.status_code == 200 and r.json()["cleared"] >= 1
    assert client.get("/api/v2/requests").json() == []
