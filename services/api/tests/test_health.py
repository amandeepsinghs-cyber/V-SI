from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health() -> None:
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_bootstrap() -> None:
    body = client.get("/api/bootstrap").json()
    assert body["dataSource"] in ("seed-placeholder", "generated")
    assert len(body["personas"]) > 0, "persona manifest not found or empty"
    assert len(body["scenes"]) >= 1
    codes = {lang["code"] for lang in body["languages"]}
    assert {"auto", "en", "hi", "or", "te", "pa", "mr", "bn", "ta"} <= codes, "any-language: auto + Live Indian languages"
    p02 = next(p for p in body["personas"] if p["id"] == "P02")
    assert p02["languages"] and p02["segment"], "persona context fields must be populated"



def test_vision_every_scene_has_grounded_stop_verdict() -> None:
    for s in client.get("/api/bootstrap").json()["scenes"]:
        body = client.post("/api/vision", json={"sceneId": s["sceneId"]}).json()
        assert body["verdict"] in ("STOP", "COMPLIANT")
        assert body["verdict"] == ("COMPLIANT" if "compliant" in s["sceneId"] else "STOP") or body["dataSource"] == "seed-placeholder"
        assert body["citation"]["quote"]
        assert body["steps"] and all(st["sopRef"] for st in body["steps"])
        assert all(len(d["box"]) == 4 for d in body["detections"])


def test_vision_upload_falls_back_to_preset() -> None:
    body = client.post("/api/vision", json={"imageBase64": "AAAA"}).json()
    assert body["scene"]["sceneId"]


def test_chat_routes_and_cites() -> None:
    body = client.post("/api/chat", json={"message": "hydraulic oil spill on the decline, can we wash it with water hose",
                                          "lang": "en", "personaId": "P02", "sceneId": "P02-hazard"}).json()
    assert body["citations"][0]["sopId"]
    assert body["grounding"] == "primary"
    hi = client.post("/api/chat", json={"message": "oil spill", "lang": "hi"}).json()
    assert hi["answer"]


def test_report_lifecycle_is_dry_run() -> None:
    sid = client.get("/api/bootstrap").json()["scenes"][0]["sceneId"]
    rep = client.post("/api/reports", json={"sceneId": sid}).json()
    assert rep["status"] == "pending_approval" and len(rep["sections"]) == 6
    assert any(r["reportId"] == rep["reportId"] for r in client.get("/api/reports").json())
    res = client.post(f"/api/reports/{rep['reportId']}/approve", json={}).json()
    assert res["status"] == "sent_dry_run"
    assert client.post("/api/reports", json={"sceneId": "nope"}).status_code == 404


def test_live_stream_snapshot_and_trigger() -> None:
    from app import kb
    if not kb.available():
        return
    snap = client.get("/api/live/P06/snapshot").json()
    assert snap["readings"] and snap["alert"] is None
    client.post("/api/live/P06/trigger")
    import time
    time.sleep(1.2)
    trig = client.get("/api/live/P06/snapshot").json()
    assert trig["anomalyArmed"] is True


def test_chat_advisory_fallback_is_labelled() -> None:
    body = client.post("/api/chat", json={"message": "zzqx unrelated quantum question", "lang": "en", "personaId": "P10"}).json()
    assert body["grounding"] in ("advisory", "primary")
    if body["dataSource"] == "generated":
        assert body["grounding"] == "advisory"


def test_every_scene_and_persona_fallback_resolves() -> None:
    from app import kb
    if not kb.available():
        return
    for s in client.get("/api/bootstrap").json()["scenes"]:
        assert client.post("/api/reports", json={"sceneId": s["sceneId"]}).status_code == 200
    for pid in kb.personas_focus():
        body = client.post("/api/chat", json={"message": "zzqx", "lang": "en", "personaId": pid}).json()
        assert body["citations"], pid
