"""V2 gate for the merged build: the new front end's API answered by the Vi brain."""
import glob, json, os, re, sys, time
import requests
B = os.environ.get("VSI_BASE", "http://localhost:8080")
H = {"X-Vi-Persona": "P07"}
if os.environ.get("VSI_BEARER"): H["Authorization"] = "Bearer " + os.environ["VSI_BEARER"]
S = os.environ.get("VI_FIXTURES", "/tmp/vi_fixtures"); fails = []
def ok(name, cond, info=""):
    print("PASS" if cond else "FAIL", name, str(info)[:230]); 
    if not cond: fails.append(name)
sid = f"SESS-P07-{int(time.time())}"
def say(msg):
    t = time.time(); r = requests.post(B + "/api/interact", headers=H, json={"session_id": sid, "message": msg}, timeout=90); r.raise_for_status()
    d = r.json(); d["_s"] = round(time.time() - t, 1); return d
d = say("Hello, who are you?"); ok("intro says Vi", re.search(r"\bVi\b", d["reply"]), (d["_s"], d["reply"]))
d = say("कन्वेयर बेल्ट के पास काम करने के लिए कौन सा सुरक्षा सामान पहनना चाहिए?")
ok("Hindi answered in Devanagari", re.search(r"[\u0900-\u097F]", d["reply"]) and d["language"] == "Hindi", (d["_s"], d["language"], d["reply"]))
ok("Hindi answer cites verified SOP lines", d["sop"] and d["sop"]["steps"] and all("verified" in s for s in d["sources"]), d["sources"])
d = say("ਕਨਵੇਅਰ ਬੈਲਟ ਦੇ ਕੋਲ ਕੰਮ ਕਰਨ ਲਈ ਕਿਹੜਾ ਸੁਰੱਖਿਆ ਸਾਮਾਨ ਪਾਉਣਾ ਚਾਹੀਦਾ ਹੈ?")
ok("Punjabi answered in Gurmukhi", re.search(r"[\u0A00-\u0A7F]", d["reply"]), (d["_s"], d["language"], d["reply"]))
d = say("Who won the cricket world cup?"); ok("off-topic -> capability answer", d.get("capabilities") and not d["sop"], d["reply"])
def media(path, msg=""):
    t = time.time()
    mt = "video/mp4" if path.endswith(".mp4") else "image/jpeg"
    r = requests.post(B + "/api/interact/media", headers=H, files={"file": (os.path.basename(path), open(path, "rb"), mt)},
                      data={"message": msg, "session_id": sid}, timeout=120); r.raise_for_status()
    d = r.json(); d["_s"] = round(time.time() - t, 1); return d
d = media(S + "/guard_cake.jpg"); ok("cake photo -> out of scope, no request", d["scope"] == "out_of_scope" and not d["proposed_ticket"] and not d["sop"] and d["capabilities"], (d["_s"], d["reply"]))
site = sys.argv[1] if len(sys.argv) > 1 else None
if site:
    d = media(site, "Is this safe? What should I do?")
    ok("site photo -> work finding", d["scope"] == "work" and d["reply"], (d["_s"], d["condition"], d["reply"]))
    ok("site photo -> verified SOP checklist", bool(d["sop"] and d["sop"]["steps"]), d["sources"])
    ok("site photo -> file fingerprint + site weather", len(d["evidence_sha256"]) == 64 and d["geo"]["weather"]["source"], d["geo"]["weather"])
    if d["proposed_ticket"]:
        p = d["proposed_ticket"]
        r = requests.post(B + "/api/tickets/confirm", headers=H, json={"session_id": sid, **p}, timeout=30).json()
        ok("request raised to approver, no email claim", r["ticket"]["ticket_id"].startswith("REQ-") and r["comms"]["email_sent"] is False and r["ticket"]["raw_status"] == "pending_approval", r["reply"])
        tk = requests.get(B + "/api/tickets", headers=H, timeout=30).json()
        ok("worker sees own request", any(t["ticket_id"] == r["ticket"]["ticket_id"] for t in tk["tickets"]), tk["count"])
        tk = requests.get(B + "/api/tickets", headers={**H, "X-Vi-Persona": "APPROVER"}, timeout=30).json()
        ok("approver sees the request", any(t["ticket_id"] == r["ticket"]["ticket_id"] for t in tk["tickets"]), tk["rbac_scope"])
    else:
        ok("site photo proposes a request", False, d.get("condition"))
ch = requests.get(B + "/api/chats", headers=H, timeout=30).json()
me = next((s for s in ch["sessions"] if s["session_id"] == sid), None)
ok("chat history stored", me and len(me["messages"]) >= 8, me and len(me["messages"]))
tr = requests.get(B + "/api/traces", headers=H, timeout=30).json(); ok("trace events recorded", len(tr["traces"]) >= 4, tr["call_counts"])
print("RESULT", "ALL PASS" if not fails else fails)
