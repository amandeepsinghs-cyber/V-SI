"""§W back-end gate: samples (W11), second-phase details (W8), invoice table (W12), Live finding card + language (W5/W24), approver role (W18), close by approver (W13)."""
import os, re, time, requests
B = os.environ.get("VSI_BASE", "http://localhost:8080")
def H(p): 
    h = {"X-Vi-Persona": p}
    if os.environ.get("VSI_BEARER"): h["Authorization"] = "Bearer " + os.environ["VSI_BEARER"]
    return h
fails = []
def ok(n, c, i=""):
    print("PASS" if c else "FAIL", n, str(i)[:220]); 
    if not c: fails.append(n)
sid = f"SESS-W-{int(time.time())}"
sm = requests.get(B + "/api/samples", headers=H("P07"), timeout=30).json()
ids = [s["id"] for s in sm["samples"]]
ok("W11 samples for P07 (D1 + OPEN)", sm["demo_id"] == "D1" and any(s["demo_id"] == "D1" for s in sm["samples"]) and any(s["demo_id"] == "OPEN" for s in sm["samples"]), ids[:6])
d1 = next(s for s in sm["samples"] if s["demo_id"] == "D1" and (s.get("condition") in ("fault", "unsafe")))
t = time.time(); r = requests.post(B + "/api/interact/media", headers=H("P07"), data={"sample_id": d1["id"], "session_id": sid, "message": ""}, timeout=120).json()
ok("W11 sample analysed and labelled as sample", r.get("input") in ("ai-sample", "sample-document") and r.get("sample", {}).get("note", "").startswith("AI-generated"), (round(time.time()-t,1), r.get("input"), r.get("condition"), r.get("reply","")[:100]))
ok("W9 card fields present", r.get("analysis_mode") and r.get("grounding") in ("sop", "advisory") and "identified_by" in r, (r.get("analysis_mode"), r.get("grounding"), r.get("identified_by")))
if r.get("details_id"):
    t = time.time(); d = requests.get(B + f"/api/interact/details/{r['msg_id']}", params={"details_id": r["details_id"]}, headers=H("P07"), timeout=60).json()
    md = d.get("metadata", {})
    ok("W8 second phase merged (seen/heard/steps)", md.get("details_ready") and (md.get("seen") or md.get("heard") or md.get("steps")), (round(time.time()-t,1), md.get("seen"), md.get("heard"), (md.get("past_fix") or {}).get("cardId")))
    ch = requests.get(B + "/api/chats", headers=H("P07"), timeout=30).json()
    sess = next(s for s in ch["sessions"] if s["session_id"] == sid)
    ok("W8 details stored in chat history", sess["messages"][-1]["metadata"].get("details_ready"))
else:
    ok("W8 details id returned", False, "no details_id (cached sample without phase 2?)")
t = time.time(); r2 = requests.post(B + "/api/interact/media", headers=H("P07"), data={"sample_id": d1["id"], "session_id": sid}, timeout=120).json()
ok("W11 repeat of a sample answered again", bool(r2.get("reply")), round(time.time() - t, 1))  # live call each time; cache is the fallback (as in the previous Vi)
inv = requests.get(B + "/api/samples", headers=H("P28"), timeout=30).json()
hold = next((s for s in inv["samples"] if s["id"] == "VSI-INV-012"), None)
ok("W12 invoice samples for P28", hold is not None, [s["id"] for s in inv["samples"]][:4])
if hold:
    r3 = requests.post(B + "/api/interact/media", headers=H("P28"), data={"sample_id": "VSI-INV-012", "session_id": sid + "-inv"}, timeout=120).json()
    chk = (r3.get("invoice") or {}).get("checks") or []
    ok("W12 invoice table: HOLD with a failed check", chk and any(not c["ok"] for c in chk) and r3.get("condition") == "fault", [(c["check"], c["ok"]) for c in chk])
fd = {"condition": "unsafe", "finding": "Oil on the walkway near the conveyor", "spokenReply": "Stop, there is oil on the walkway.", "language": "English",
      "citations": [], "scope": "work", "action": {"type": "hazard_report", "title": "Oil on walkway", "priority": "P1"}, "latencyMs": 3200}
r4 = requests.post(B + "/api/live/turn", headers=H("P07"), json={"session_id": sid + "-live", "user_text": "ਇਹ ਵੇਖੋ ਕੀ ਠੀਕ ਹੈ?", "finding": fd}, timeout=60).json()
ok("W24 Live turn language detected (not 'Live voice')", r4.get("language") and r4["language"] != "Live voice", r4)
ch = requests.get(B + "/api/chats", headers=H("P07"), timeout=30).json()
ls = next(s for s in ch["sessions"] if s["session_id"] == sid + "-live")
last = ls["messages"][-1]
ok("W5 Live camera check saved as a full card", last["metadata"].get("condition") == "unsafe" and last["metadata"].get("proposed_ticket") and last["metadata"].get("input") == "live-camera", last["metadata"].get("condition"))
# W18 approver role + W13 approver close
p = r.get("proposed_ticket") or {"title": "Test request", "summary": "test", "priority": "P2", "ticket_type": "maintenance_request"}
c = requests.post(B + "/api/tickets/confirm", headers=H("P07"), json={"session_id": sid, **p}, timeout=30).json()
tid = c["ticket"]["ticket_id"]; appr = c["ticket"]["approver"]
bad = requests.post(B + f"/api/tickets/{tid}/decision", headers=H("APPROVER"), json={"decision": "approve", "role": "P99 · Someone else"}, timeout=30)
ok("W18 wrong 'approving as' role is refused with a clear message", bad.status_code == 403 and "for" in bad.text, (bad.status_code, bad.text[:120]))
good = requests.post(B + f"/api/tickets/{tid}/decision", headers=H("APPROVER"), json={"decision": "approve", "role": appr}, timeout=30)
ok("W18 right role approves", good.status_code == 200, good.status_code)
cl = requests.post(B + f"/api/tickets/{tid}/close", headers=H("APPROVER"), json={"fix": "Replaced return idler R3 bearing under LOTO"}, timeout=30)
ok("W13 approver can close a job; fix saved as not yet verified", cl.status_code == 200 and cl.json()["past_fix"]["verifiedBy"] is None, cl.status_code)
lib = requests.get(B + "/api/v2/drona", params={"q": "idler R3 bearing"}, headers=H("P07"), timeout=30).json()
ok("W15 closed fix appears in the past-fix library", any(x.get("source") == "vsi-closed-job" for x in lib["cards"]), lib["total"])
mis = requests.get(B + "/api/v2/mis", headers=H("P07"), timeout=30).json()
ok("W17 MIS has at least one vertical", len(mis["verticals"]) >= 1, [(v["vertical"], v["total"]) for v in mis["verticals"]])
print("RESULT", "ALL PASS" if not fails else fails)
