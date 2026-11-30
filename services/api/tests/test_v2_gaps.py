"""G1–G5 unit tests: conversation validation, TTS WAV wrapping, reports, OPEN sample photos (model calls are stubbed)."""
import base64
import wave
import io

from fastapi.testclient import TestClient

from app.main import app
from app.v2 import api as v2
from app.v2 import assist, genai, reports

client = TestClient(app)


def test_assist_rejects_empty_input() -> None:
    assert client.post("/api/v2/assist", json={"text": "  "}).status_code == 400


def test_assist_never_claims_sop_without_verified_line(monkeypatch) -> None:
    monkeypatch.setattr(assist.retrieval, "retrieve", lambda *a, **k: None)
    monkeypatch.setattr(genai, "generate_json", lambda *a, **k: {
        "transcript": "", "language": "English", "langCode": "en-IN", "intent": "question", "reply": "Wear PPE.",
        "grounding": "sop", "sopLineIds": ["VSI-FAKE-L99"], "request": {"title": "x"}})
    o = client.post("/api/v2/assist", json={"demoId": "D1", "text": "what PPE?"}).json()
    assert o["sopLineIds"] == [] and o["citations"] == []
    assert o["grounding"] == "advisory"          # downgraded: the cited line is not a verified SOP line
    assert o["request"] is None                  # only kept for intent == raise_request


def test_assist_keeps_verified_citation_and_request(monkeypatch) -> None:
    monkeypatch.setattr(assist.retrieval, "retrieve", lambda *a, **k: None)
    sop = v2.kb()["sops"]["VSI-CONV-SOP-01"]
    lid = next(ln["lineId"] for ln in v2.citable_lines(sop) if ln.get("kind") in ("step", "nogo"))
    monkeypatch.setattr(genai, "generate_json", lambda *a, **k: {
        "transcript": "", "language": "Hindi", "langCode": "hi-IN", "intent": "raise_request", "reply": "भेज दूँ?",
        "grounding": "sop", "sopLineIds": [lid], "request": {"title": "Tail pulley noise", "finding": "grinding", "priority": "P2",
                                                             "actionType": "maintenance_request"}})
    o = client.post("/api/v2/assist", json={"demoId": "D1", "text": "request bhejo"}).json()
    assert o["citations"][0]["lineId"] == lid and o["grounding"] == "sop" and o["request"]["title"] == "Tail pulley noise"
    assert o["kind"] == "chat"


def test_tts_wraps_pcm_in_wav_and_caches(monkeypatch) -> None:
    calls = {"n": 0}
    pcm = b"\x00\x01" * 24000

    class R:
        def __init__(self, *_a, **_k): pass
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def read(self):
            calls["n"] += 1
            import json
            return json.dumps({"candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "audio/L16;codec=pcm;rate=24000",
                                                                                       "data": base64.b64encode(pcm).decode()}}]}}]}).encode()

    monkeypatch.setattr(assist.urllib.request, "urlopen", lambda *a, **k: R())
    monkeypatch.setattr(genai, "token", lambda force=False: "t")
    assist._TTS_CACHE.clear()
    r1 = client.post("/api/v2/tts", json={"text": "I am V-SI."})
    r2 = client.post("/api/v2/tts", json={"text": "I am V-SI."})
    assert r1.status_code == 200 and r1.headers["content-type"] == "audio/wav"
    w = wave.open(io.BytesIO(r1.content))
    assert w.getframerate() == 24000 and w.getnframes() == 24000
    assert r2.content == r1.content and calls["n"] == 1   # second call served from cache


def test_report_contains_requests_rollup_and_recipient(monkeypatch) -> None:
    monkeypatch.setattr(genai, "generate_json", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("offline")))
    r = client.post("/api/v2/requests", json={"demoId": "D2", "assetId": "STOPE-950", "title": "Report test", "finding": "spalling",
                                              "priority": "P1"}).json()
    rep = client.post("/api/v2/reports", json={"demoId": "all", "findings": [{"condition": "unsafe", "finding": "spalling"}]}).json()
    assert rep["summaryModel"] == "rules" and r["requestId"] in rep["summary"]   # deterministic fallback names open requests
    assert any(x["requestId"] == r["requestId"] for x in rep["requests"])
    assert rep["recipient"] == "amandeepsinghs@google.com" and rep["email"]["to"] == rep["recipient"]
    assert rep["kpis"]["p1"] >= 1 and rep["byVertical"]
    got = client.get(f"/api/v2/reports/{rep['reportId']}")
    assert got.status_code == 200 and got.json()["reportId"] == rep["reportId"]
    assert client.get("/api/v2/reports/RPT-NOPE").status_code == 404


def test_open_demo_offers_labelled_sample_photos() -> None:
    d = next(x for x in client.get("/api/v2/demos").json()["demos"] if x["demoId"] == "OPEN")
    photos = [s for s in d["samples"] if s.get("kind") == "photo"]
    assert len(photos) >= 3 and all(s["imageUrl"].startswith("/kb2/media/open_photos/") for s in photos)
    assert client.get(photos[0]["imageUrl"]).status_code == 200


def test_reports_do_not_invent_sop_lines() -> None:
    rep = reports.build_report(reports.ReportIn(demoId="all"))
    verified = {ln["lineId"] for s in v2.kb()["sops"].values() if s.get("reviewStatus") == "verified" for ln in s["lines"]}
    assert all(c["lineId"] in verified for row in rep["requests"] for c in row["citations"])


def test_transcribe_returns_question_in_original_script(monkeypatch) -> None:
    monkeypatch.setattr(genai, "generate_json", lambda *a, **k: {"transcript": " ਕੀ ਇਹ ਆਵਾਜ਼ ਠੀਕ ਹੈ? ", "language": "Punjabi"})
    o = client.post("/api/v2/transcribe", json={"audio": {"mimeType": "audio/wav", "data": "AAAA"}}).json()
    assert o == {"transcript": "ਕੀ ਇਹ ਆਵਾਜ਼ ਠੀਕ ਹੈ?", "language": "Punjabi"}


def test_demo_cards_offer_light_thumbnails() -> None:
    demos = client.get("/api/v2/demos").json()["demos"]
    thumbs = [s["thumbUrl"] for d in demos for s in d["samples"] if s.get("thumbUrl")]
    assert thumbs, "no thumbnails offered"
    r = client.get(thumbs[0])
    assert r.status_code == 200 and len(r.content) < 150_000
