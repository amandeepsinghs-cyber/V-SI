"""§J gate: persona journeys are grounded (every referenced sample, SOP, past fix and invoice exists and is verified) and
the guided SOP mode only uses verified lines, NO-GO first. Model calls are stubbed."""
import json

from fastapi.testclient import TestClient

from app.main import app
from app.v2 import api as v2
from app.v2 import genai, journeys

client = TestClient(app)


def test_five_persona_journeys_with_every_feature() -> None:
    js = client.get("/api/v2/journeys").json()["journeys"]
    # five scenario journeys + the day-1 new-joiner journey (J-P31, I-51) on the conveyor plant
    assert len(js) >= 5 and {j["demoId"] for j in js} == {"D1", "D2", "D3", "D4", "D5"}
    assert any(j["personaId"] == "P31" for j in js)
    for j in js:
        kinds = [b["action"]["type"] for b in j["beats"]]
        assert 7 <= len(kinds) <= 9, j["id"]
        for need in ("ask", "sample", "guide", "send", "approve", "report"):
            assert need in kinds, f"{j['id']} missing {need}"
        assert j["languages"] and j["painPoints"] and j["typicalQuestions"] and 5 <= j["minutes"] <= 8


def test_journey_references_exist_and_are_verified() -> None:
    k = v2.kb()
    media_ids = {m["id"] for m in v2.media() if v2._usable(m)}
    media_ids |= {h["id"] for h in v2.hero_clips() if (h.get("qa") or {}).get("pass") or h.get("acceptedBy")}  # 24 s hero clips (I-41)
    invoices = {i["invoiceId"] for i in v2.commercial()["invoices"]}
    drona = {d["cardId"] for d in k["drona"]}
    for j in journeys.journeys_data():
        assert j["demoId"] in {d["demoId"] for d in k["demos"]}
        for b in j["beats"]:
            a = b["action"]
            if a["type"] == "sample":
                assert a["sampleId"] in (media_ids | invoices), f"{j['id']} sample {a['sampleId']} not usable"
            if a["type"] == "guide":
                assert k["sops"][a["sopId"]]["reviewStatus"] == "verified", a["sopId"]
            for card in [w for w in b.get("expect", "").split() if w.startswith("DRONA-")]:
                assert card.strip(".,()") in drona, card


def test_guide_is_verified_nogo_first_and_translated(monkeypatch) -> None:
    sop = v2.kb()["sops"]["VSI-CONV-SOP-01"]
    ids = [ln["lineId"] for ln in v2.citable_lines(sop) if ln.get("kind") in ("nogo", "step")]
    monkeypatch.setattr(genai, "generate_json", lambda *a, **kw: {"lines": {i: f"हिंदी {i}" for i in ids}})
    journeys._GUIDE_CACHE.clear()
    g = client.get("/api/v2/guide/VSI-CONV-SOP-01", params={"lang": "Hindi"}).json()
    kinds = [s["kind"] for s in g["steps"]]
    assert kinds == sorted(kinds, key=lambda x: 0 if x == "nogo" else 1)  # all NO-GO lines before steps
    assert {s["lineId"] for s in g["steps"]} == set(ids) and all(s["text"].startswith("हिंदी") for s in g["steps"])
    assert all(s["original"] for s in g["steps"]) and g["lang"] == "Hindi"


def test_guide_falls_back_to_verified_english(monkeypatch) -> None:
    monkeypatch.setattr(genai, "generate_json", lambda *a, **kw: (_ for _ in ()).throw(RuntimeError("offline")))
    journeys._GUIDE_CACHE.clear()
    g = client.get("/api/v2/guide/VSI-RAIL-SOP-01", params={"lang": "Odia"}).json()
    assert g["lang"] == "English" and all(s["text"] == s["original"] for s in g["steps"])
    assert client.get("/api/v2/guide/NOPE").status_code == 404


def test_assist_cites_past_fix(monkeypatch) -> None:
    monkeypatch.setattr(v2.retrieval, "retrieve", lambda *a, **kw: None)
    seen = {}

    def fake(parts, system, model=None):
        seen["ctx"] = parts[-1]["text"]
        return {"transcript": "", "language": "Hindi", "langCode": "hi-IN", "intent": "question", "reply": "Pichli baar roller badla tha.",
                "grounding": "advisory", "sopLineIds": [], "dronaId": "DRONA-RAM-CV-2026-031", "request": None}

    monkeypatch.setattr(genai, "generate_json", fake)
    o = client.post("/api/v2/assist", json={"demoId": "D1", "text": "Pehle aisa hua tha?"}).json()
    assert "DRONA-RAM-CV-2026-031" in seen["ctx"] and o["drona"]["cardId"] == "DRONA-RAM-CV-2026-031"
    o2 = client.post("/api/v2/assist", json={"demoId": "D1", "text": "x"}).json()
    assert o2["dronaId"] == "DRONA-RAM-CV-2026-031"
    monkeypatch.setattr(genai, "generate_json", lambda *a, **kw: {"intent": "question", "reply": "x", "grounding": "none", "sopLineIds": [],
                                                                    "dronaId": "DRONA-FAKE-1", "request": None})
    assert client.post("/api/v2/assist", json={"demoId": "D1", "text": "x"}).json()["drona"] is None  # unknown card never shown


def test_live_search_knowledge_returns_only_verified_records(monkeypatch) -> None:
    from app.v2 import live
    monkeypatch.setattr(live.retrieval, "retrieve", lambda q, d, k=6: {"hits": [
        {"docType": "drona", "chunkId": "DRONA-RAM-CV-2025-118", "lineIds": []},
        {"docType": "drona", "chunkId": "DRONA-FAKE-999", "lineIds": []},
        {"docType": "sop", "chunkId": "VSI-CONV-SOP-01-L19..L28", "lineIds": ["VSI-CONV-SOP-01-L20", "VSI-NOPE-L1"]},
        {"docType": "rule", "chunkId": "SR-004", "text": "Rule SR-004 lagging", "lineIds": []}]})
    out = live.search_knowledge("tail pulley lagging", "D4")
    assert [f["id"] for f in out["pastFixes"]] == ["DRONA-RAM-CV-2025-118"]       # unknown card dropped
    assert len(out["sopLines"]) == 1 and out["sopLines"][0].startswith("VSI-CONV-SOP-01 line ")  # unverified id dropped
    assert out["rules"][0].startswith("SR-004")
    monkeypatch.setattr(live.retrieval, "retrieve", lambda q, d, k=6: {"hits": []})
    assert "nothing relevant" in live.search_knowledge("zzzz qqqq", "D4")["result"]


def test_live_instruction_carries_past_fixes_and_parts() -> None:
    from app.v2 import live
    si = live.system_instruction("D1")
    assert "DRONA-RAM-CV-2026-031" in si and "search_knowledge" in si
    assert any(p["materialCode"] in si for p in v2.kb()["parts"].values())
    assert "Machine in front of the worker:" not in si
    assert "NEVER assume a conveyor belt" in si


def test_live_fire_sop_resolution_and_show_on_screen() -> None:
    from app.v2 import live
    assert live._sop_line_ids("D1", [4, 5], sop_id="VSI-FIRE-SOP-01") == ["VSI-FIRE-SOP-01-L04", "VSI-FIRE-SOP-01-L05"]
    assert live._sop_line_ids("D1", [4, 5], hint="Fire at tail pulley") == ["VSI-FIRE-SOP-01-L04", "VSI-FIRE-SOP-01-L05"]
    assert live._sop_line_ids("D1", [40], sop_id="VSI-HSE-SOP-01") == ["VSI-HSE-SOP-01-L40"]
    shown = live.handle_tool("show_on_screen", {"what": "sop", "sop_id": "VSI-FIRE-SOP-01", "sop_line_number": 12}, "D1", [], "")
    assert shown["_show"] == {"what": "sop", "sopId": "VSI-FIRE-SOP-01", "n": 12}


def test_guide_language_comes_from_the_workers_words(monkeypatch) -> None:
    calls = []

    def fake(parts, system, model=None):
        txt = parts[-1]["text"]
        if txt.startswith("Which language"):
            calls.append("detect")
            return {"language": "Punjabi (Gurmukhi)"}
        return {"lines": {}}

    monkeypatch.setattr(genai, "generate_json", fake)
    journeys._GUIDE_CACHE.pop(("VSI-LOTO-SOP-01", "punjabi"), None)
    journeys._LANG_CACHE.clear()
    g = client.get("/api/v2/guide/VSI-LOTO-SOP-01", params={"like": "ਤਿੰਨ ਬੰਦੇ ਕੰਮ ਕਰ ਰਹੇ ਹਨ, ਕੀ ਆਈਸੋਲੇਸ਼ਨ ਠੀਕ ਹੈ?"}).json()
    assert calls == ["detect"] and g["lang"] == "English"          # empty translation → honest English label (never mislabelled)
    ids = [ln["lineId"] for ln in v2.citable_lines(v2.kb()["sops"]["VSI-LOTO-SOP-01"]) if ln.get("kind") in ("nogo", "step")]
    monkeypatch.setattr(genai, "generate_json", lambda parts, system, model=None: (
        {"language": "Punjabi (Gurmukhi)"} if parts[-1]["text"].startswith("Which language") else {"lines": {i: "ਪੰਜਾਬੀ" for i in ids}}))
    journeys._GUIDE_CACHE.clear()
    g = client.get("/api/v2/guide/VSI-LOTO-SOP-01", params={"like": "ਹੋਰ ਸਵਾਲ"}).json()
    assert g["lang"] == "Punjabi" and all(st["text"] == "ਪੰਜਾਬੀ" for st in g["steps"])  # detected from the worker's words
    j = json.loads((v2.V2 / "journeys" / "journeys.json").read_text())
    assert all("lang" not in b["action"] for x in j["journeys"] for b in x["beats"])  # nothing fixed per persona


def test_nameplate_tag_matching_prefers_longest_key() -> None:
    assert v2.match_tag("Serial No: TKF-1200-RAM-0412  Thyssen 1200 mm") == "CV-12"
    assert v2.match_tag("VSI-ASSET:ISO-CV12-MCC") == "ISO-CV12-MCC"
    assert v2.match_tag("VSI-ASSET:CV-12") == "CV-12"
    assert v2.match_tag("hello") is None and v2.match_tag(None) is None


def test_close_job_writes_back_a_verified_past_fix(monkeypatch) -> None:
    r = client.post("/api/v2/requests", json={"demoId": "D1", "assetId": "CV-12", "componentId": "CV12-RI-03", "title": "Close test idler",
                                              "finding": "grinding idler R3", "priority": "P2"}).json()
    assert client.post(f"/api/v2/requests/{r['requestId']}/close", json={"fix": "Replaced R3 roller"}).status_code == 409  # not approved yet
    assert client.post(f"/api/v2/requests/{r['requestId']}/decision", json={"decision": "approve", "role": "P99 · Nobody"}).status_code == 403
    assert client.post(f"/api/v2/requests/{r['requestId']}/decision", json={"decision": "approve", "role": r["approver"]}).status_code == 200
    out = client.post(f"/api/v2/requests/{r['requestId']}/close", json={"fix": "Replaced R3 roller and checked neighbours", "minutes": 30}).json()
    card = out["drona"]
    assert out["request"]["status"] == "closed" and card["assetId"] == "CV-12" and card["verifiedBy"] is None and card["approvedBy"] == r["approver"]  # the worker's own fix is not "verified" (audit A13)
    lib = client.get("/api/v2/drona", params={"assetId": "CV-12"}).json()["cards"]
    assert any(c["cardId"] == card["cardId"] for c in lib)
    assert any(c["cardId"] == card["cardId"] for c in v2.asset_card("CV-12")["pastFixes"])  # used by the machine card / analysis


def test_wcr_report_for_closed_job(monkeypatch) -> None:
    from app.v2 import reports
    monkeypatch.setattr(genai, "generate_json", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("offline")))
    r = client.post("/api/v2/requests", json={"demoId": "D4", "assetId": "ISO-CV12-MCC", "title": "WCR test", "finding": "missing lock",
                                              "priority": "P1", "actionType": "stop_work"}).json()
    client.post(f"/api/v2/requests/{r['requestId']}/decision", json={"decision": "approve"})
    rep = client.post("/api/v2/reports", json={"type": "wcr", "requestId": r["requestId"]}).json()
    assert rep["type"] == "wcr" and rep["reportId"].startswith("WCR-") and rep["requests"][0]["requestId"] == r["requestId"]
    inc = client.post("/api/v2/reports", json={"type": "incident", "requestId": r["requestId"]}).json()
    assert inc["reportId"].startswith("INC-") and "Incident" in inc["kind"]
