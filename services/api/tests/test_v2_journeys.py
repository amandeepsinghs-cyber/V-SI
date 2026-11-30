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
    assert len(js) == 5 and {j["demoId"] for j in js} == {"D1", "D2", "D3", "D4", "D5"}
    for j in js:
        kinds = [b["action"]["type"] for b in j["beats"]]
        assert 7 <= len(kinds) <= 9, j["id"]
        for need in ("ask", "sample", "guide", "send", "approve", "report"):
            assert need in kinds, f"{j['id']} missing {need}"
        assert j["languages"] and j["painPoints"] and j["typicalQuestions"] and 5 <= j["minutes"] <= 8


def test_journey_references_exist_and_are_verified() -> None:
    k = v2.kb()
    media_ids = {m["id"] for m in v2.media() if v2._usable(m)}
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
