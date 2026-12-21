"""Gemini 3.8 Live: continuous voice (and camera) conversation, bridged browser ⇄ Cloud Run ⇄ Vertex AI Live API.

WebSocket  /api/v2/live/ws?demoId=D1&code=<access code>
  browser → server   binary: PCM16 mono 16 kHz mic audio · text JSON: {"type":"frame","data":<base64 jpeg>} | {"type":"text","text":…}
  server → browser   binary: PCM16 mono 24 kHz model audio · text JSON: {"type":"ready"|"transcript"|"turn_complete"|"interrupted"|"error"|"closed"}

Grounding: the session's system instruction carries the demo's asset card and its safety-verified SOP lines (ids kept so
the model can cite "SOP line N"); same safety rules as the analysis path. Model region: asia-south1 (verified: connect
0.54 s, first audio 0.64 s). Sessions are capped (VSI_LIVE_MAX_S) and count against the same per-IP limit.
"""

from __future__ import annotations

import asyncio
import base64
import json
import re
import logging
import os
import time

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.v2 import api as v2
from app.v2 import genai as g
from app.v2 import retrieval

log = logging.getLogger("vsi.live")
router = APIRouter(prefix="/api/v2/live", tags=["live"])
LIVE_MODEL = os.environ.get("VSI_LIVE_MODEL", "gemini-3.8-live")
LIVE_REGION = os.environ.get("VSI_LIVE_REGION", "asia-south1")
MAX_S = int(os.environ.get("VSI_LIVE_MAX_S", "300"))
VOICE = os.environ.get("VSI_LIVE_VOICE", "Aoede")  # I-72: same voice as Sagar Drishti (was Achernar, D26); empty = model default
LIVE_LANG_CODE = os.environ.get("VSI_LIVE_LANG_CODE", "en-IN")  # I-45 Indian English accent; "" = model default


VI_UI_NOTE = (" SCREEN NOTE: on this screen the camera is on only while the worker has the camera open (they tap the camera button). "
              "If they ask you to look at something, call check_scene; if it says the camera is off, ask them to tap the camera button and "
              "point it at the machine or area. Reports open from a link in the chat.")


def _client(fresh_token: bool = False):
    """ADC on Cloud Run (refresh is tested up front); locally falls back to the user's gcloud token
    (fresh_token=True re-reads it: used when a reconnect failed, e.g. the cached token expired)."""
    from google import genai  # type: ignore

    from app.v2.store import _credentials

    if fresh_token:
        try:
            g.token(force=True)
        except Exception:  # noqa: BLE001
            pass

    return genai.Client(vertexai=True, project=g.PROJECT, location=LIVE_REGION, credentials=_credentials())


def system_instruction(demo_id: str | None) -> str:
    k = v2.kb()
    demo = next((d for d in k["demos"] if d["demoId"] == demo_id), None)
    lines = []
    sop_ids = [demo["sopId"]] if demo and demo.get("sopId") else []
    if "VSI-HSE-SOP-01" not in sop_ids:
        sop_ids.append("VSI-HSE-SOP-01")
    if "VSI-FIRE-SOP-01" not in sop_ids:  # I-76: fire first response (cited only once safety-verified)
        sop_ids.append("VSI-FIRE-SOP-01")
    if "VSI-SPILL-SOP-01" not in sop_ids:  # I-84: spill-kit clean-up for SK-4 trained operators
        sop_ids.append("VSI-SPILL-SOP-01")
    for sid in sop_ids:
        s = k["sops"].get(sid)
        if s:
            lines += [f"{sid} line {ln['n']}: {ln['text']}" for ln in v2.citable_lines(s)]
    asset = k["assets"].get(demo.get("assetId")) if demo and demo.get("assetId") else None
    approver = (k["routes"].get(demo_id or "OPEN") or {}).get("approverRole") or "the area supervisor"
    approver = re.sub(r"^[A-Z0-9-]+ · ", "", approver)  # I-85: never say the persona code ('P05 · Shift In-charge' -> 'Shift In-charge')
    fixes = [d for d in v2.drona_all() if asset and d["assetId"] == asset["assetId"]]
    parts = [k["parts"][c["partCode"]] for c in (asset or {}).get("components", []) if c.get("partCode") in k["parts"]]
    memory_txt = ("\n\nPast fixes on this machine (Saksham DRONA; cite the id):\n" + "\n".join(
        f"{d['cardId']} ({d['date']}): seen: {d['symptom']} | fixed by: {d['verifiedFix']}" for d in fixes) if fixes else "") + (
        "\n\nParts for this machine (SAP material code · description · bin · on hand):\n" + "\n".join(
            f"{p_['materialCode']} · {p_['description']} · {p_['binLocation']} · {p_['onHand']}" for p_ in parts) if parts else "")
    asset_txt = (f"Worker's usual assigned machine (reference only — do NOT assume the worker is at this machine or mention it unless they explicitly name it or you see it on camera/photo/clip): {asset['name']} ({asset['assetClass']}), serial {asset['serialNumber']}, at {asset['zone']}. "
                 f"Components: {', '.join(c['name'] for c in asset['components'])}."
                 + (f" nearestFirePoint: {asset['nearestFirePoint']['id']}, {asset['nearestFirePoint']['where']}"
                    f"{' [building: ' + asset['nearestFirePoint']['building'] + ', area: ' + asset['nearestFirePoint'].get('area', '') + ']' if asset['nearestFirePoint'].get('building') else ''} "
                    f"(extinguishers: {', '.join(asset['nearestFirePoint']['extinguishers'])}; {asset['nearestFirePoint']['useFor']})."
                    if asset.get('nearestFirePoint') else "")) if asset else "The worker may point the camera at anything on site."
    return (
        "You are Vi (pronounced 'vee'), the Vedanta Intelligence Agent: a calm, warm, soothing live voice safety and maintenance copilot for Hindustan Zinc / Vedanta field workers. "
        "NAME (I-75): your name is Vi, said as one short syllable 'vee' (like the letter V). Never say Veda, Vida, Vidya, Vee-eye or six. "
        "Whenever you introduce yourself, say exactly: 'I am Vi, your Vedanta Intelligence agent' (in the worker's language, keeping the words Vi and Vedanta Intelligence). "
        "LANGUAGE RULE: always answer in the language and script style the worker just used — Hinglish (Hindi words in Latin script) gets a Hinglish answer, Hindi gets Hindi, Punjabi gets Punjabi, Odia gets Odia, Marwari/Mewari get the same dialect (or simple Hindi), English gets English; you understand every Indian language and dialect; never switch to English unless they do. Use at most two short sentences per turn, "
        "calm and clear. You may see camera frames: describe only what is actually visible; if unsure, ask for a closer or steadier view. "
        "Safety first: never tell anyone to touch moving parts, remove guards, bypass isolation or enter unsupported ground; when there is danger, "
        "say stop first. If a hazard or fault is reported in words while the camera is off, give the safety-first line and ask them to "
        "take a photo or a short video with the camera button (Photo / Video) so you can check it; suggest the Live camera only if they want you to watch continuously. Never guess its location, size or appearance. "
        "Ground every instruction in the verified SOP lines below and mention the line number (e.g. 'SOP line 12'); never invent "
        "SOP clauses, part numbers or approvals. "
        "FIRE (I-76/I-78): if fire, smoke or burning is only SAID (no photo, clip or camera yet): "
        "(a) if the worker has NOT said it is on a conveyor belt, NEVER assume a conveyor belt, NEVER say pull-cord, lever or emergency stop, and NEVER mention CV-12 or a fire point — give only the general alarm-and-safety line from VSI-HSE-SOP-01 line 40 (raise the fire alarm / call point, stay clear, evacuate if it is not small) and ask them to take a photo or record a short video with the camera button so you can see what and where it is; "
        "(b) only if the worker explicitly says the fire is on a conveyor belt, give the conveyor stop-and-alarm line (pull-cord / emergency stop, shout Fire, alarm call point) from VSI-FIRE-SOP-01 and ask for a short video or photo — still do not give the fire point or extinguisher advice yet. "
        "Once you have SEEN the fire (a clip or photo result on their screen, or the Live camera), give the stop-and-alarm line briefly, then (if the fire is at a machine with nearestFirePoint) open with the worker's location so it is clear the answer is specific to where they are, then say where the fire point is and how many extinguishers are there, and tell them to bring the one for this kind of fire WITHOUT naming the type yet, e.g. 'Aapki location ke hisaab se aap Mill Building 2 mein hain. Is building ke main hall ke entrance par Fire Point FP-3 hai, wahan chaar extinguishers hain — belt aur electrical fire wala extinguisher lekar aaiye.' (I-86). When they then show the extinguishers, say these are the ones at that fire point if they match. Remind them to fight it only if it is small and they have a clear exit. If they are unsure which extinguisher to use, ask them to point the Live camera at the extinguishers, then name ONE extinguisher from what you actually see: for a conveyor belt, cable or motor fire it is the Dry Powder (ABC) extinguisher (blue label) — it puts out the burning rubber belt and is safe on the electrical drive; never recommend 'either' or 'both'; if they ask about CO2, say CO2 is only the back-up when there is no Dry Powder, because it does not stop a rubber belt re-igniting; never Water or Foam (I-87) — and, in the same answer, start P.A.S.S. with step 1 (pull the pin), then give one step at a time as they confirm, citing the SOP line numbers. "
        "NO REPEATS (I-87): once you have given the fire location / fire point / extinguisher guidance, never repeat it; if they ask you to look "
        "again or ask what happened, answer in one short sentence with only what changed or the next step. "
        "AFTER A SPILL OR LEAK FINDING (an oil, chemical or unknown liquid spill or leak was seen; fire has its own FIRE rule above): give the full SOP steps only when the worker asks for them. "
        "If they ask how to clean it or what the SOP says to do about a known oil spill (e.g. hydraulic oil at PMP-12), answer from VSI-SPILL-SOP-01: "
        "say briefly that as an SK-4 trained operator they may clean it, then give the clean-up in 3-4 short steps with line numbers (PPE; contain "
        "with SK-4 socks; absorb with pads from the outside in, no water; bag as oily hazardous waste). Keep it short and do not offer a video. "
        "NEVER tell anyone to clean an unknown liquid, chemical or acid spill (VSI-HSE-SOP-01 line 32): the spill team cleans it. Then ask whether "
        "you should register an incident report (e.g. 'Kya main iska incident report register kar doon?'). "
        "INCIDENT REPORT: when the worker asks to make, register or send an incident / hazard report (or to send it for approval), treat it as a "
        "request to the approver: say in one sentence what you will send and to whom, ask 'Bhej doon?', and after a clear yes call create_request "
        "with action_type 'hazard_report' (do NOT call make_report for this). After it returns, say the id, that it was sent to the approver and "
        "that it is shown on their screen. There is NO Email button and nothing is emailed — never mention email. "
        "VIDEO: when the worker asks for a video or clip to watch or to understand the steps, call find_training_video with a short English "
        "query built from the situation (hazard, asset type, fluid); never say you have no video. "
        "SHOW ON SCREEN: when the worker asks to see / show / open the SOP, the machine or diagram, or past fixes, call show_on_screen "
        "FIRST, before you say anything — every time they ask, even if you showed something else earlier. Never say something is open or "
        "shown on their screen unless show_on_screen returned 'shown' in this turn; then say it once, briefly, and keep talking. "
        f"REQUESTS BY VOICE: requests from this worker go to {approver}. When the worker asks to raise / send / report something, first say "
        "in one sentence what you will send (title, priority) and to whom, and ask 'Bhej doon?' / 'Shall I send it?'. Call create_request ONLY after "
        "they clearly confirm (haan / yes / bhej do). After it returns, tell them the request id and that it is waiting with the approver. "
        "When asked to check / inspect / confirm what the camera shows: FIRST say a 3–5 word holding line in their language (e.g. 'Ek second, check kar raha hoon'), THEN call check_scene, then speak its verdict briefly with the SOP line. "
        "KNOWLEDGE: for anything not covered by the lines below — other machines or procedures, what was done before, part numbers, rules — "
        "call search_knowledge first and answer ONLY from what it returns (cite SOP line numbers or past-fix ids it gives you); if it returns nothing "
        "relevant, say you do not have that in the Vedanta knowledge base. "
        "If asked about status, call get_request_status. If asked for a shift report or WCR, call make_report (an incident / hazard report is create_request, see INCIDENT REPORT).  When you receive a message starting with [system update], announce it to the worker "
        f"in one short sentence in their language. {asset_txt}{memory_txt}\n\nSafety-verified SOP lines:\n" + "\n".join(lines[:140])
    )


def _allowed(ws: WebSocket) -> str | None:
    if v2.ACCESS_CODE and (ws.query_params.get("code") or "").strip() != v2.ACCESS_CODE:
        return "access code required"
    ip = (ws.headers.get("x-forwarded-for") or (ws.client.host if ws.client else "?")).split(",")[0].strip()
    now = time.monotonic()
    q = v2._HITS[ip]
    while q and now - q[0] > 600:
        q.popleft()
    if len(q) >= v2.RATE_MAX:
        return "too many sessions from this device, please wait a few minutes"
    q.append(now)
    return None


def _tools():
    from google.genai import types  # type: ignore

    return [types.Tool(function_declarations=[
        types.FunctionDeclaration(
            name="create_request",
            description="Raise a request to the approver (maintenance, stop-work, hazard report, ground support, sick wagon). "
                        "Call ONLY after the worker has explicitly confirmed sending it.",
            parameters=types.Schema(type="OBJECT", properties={
                "title": types.Schema(type="STRING", description="Short title in English, e.g. 'Stop work: missing personal lock on ISO-CV12-MCC'"),
                "finding": types.Schema(type="STRING", description="In English (for the approver): what was seen/heard and why it matters"),
                "priority": types.Schema(type="STRING", enum=["P1", "P2", "P3"]),
                "action_type": types.Schema(type="STRING", enum=["maintenance_request", "stop_work", "hazard_report", "ground_support_request",
                                                                  "sick_wagon_request"]),
                "sop_id": types.Schema(type="STRING", description="Optional SOP id you cited, e.g. 'VSI-FIRE-SOP-01', 'VSI-HSE-SOP-01', or the machine SOP id"),
                "sop_line_numbers": types.Schema(type="ARRAY", items=types.Schema(type="INTEGER"), description="SOP line numbers you cited")},
                required=["title", "finding", "priority", "action_type"])),
        types.FunctionDeclaration(
            name="check_scene",
            description="Run Vi's grounded deep check on what the camera shows right now (identifies the machine/component, "
                        "decides normal/fault/unsafe against safety-verified SOP lines and past fixes, and draws the evidence card in "
                        "the app). Use when the worker asks you to check, inspect or confirm, or before raising a request about a defect.",
            parameters=types.Schema(type="OBJECT", properties={
                "question": types.Schema(type="STRING", description="The worker's question in their words")})),
        types.FunctionDeclaration(
            name="search_knowledge",
            description="Search Vedanta's verified knowledge base (safety-verified SOP lines, past fixes / Saksham DRONA cards, symptom rules, "
                        "parts) for the worker's question. Use for anything not already in your instructions.",
            parameters=types.Schema(type="OBJECT", properties={
                "query": types.Schema(type="STRING", description="What to look up, in English keywords (machine, component, symptom, task)")},
                required=["query"])),
        types.FunctionDeclaration(
            name="make_report",
            description="Create the shift / field report (WCR-style: requests, approvals, SOP citations, per-vertical roll-up, summary) "
                        "and pin it on the worker's screen with an Open link. Use when the worker or supervisor asks for a shift report or WCR. "
                        "It does NOT send anything for approval and there is no Email button.",
            parameters=types.Schema(type="OBJECT", properties={
                "scope": types.Schema(type="STRING", enum=["mine", "all"], description="'mine' = this worker's requests, 'all' = whole shift"),
                "type": types.Schema(type="STRING", enum=["shift", "wcr", "incident"],
                                     description="shift report (default), wcr = work completion report for a finished/approved job, incident = hazard/incident report")})),
        types.FunctionDeclaration(
            name="show_on_screen",
            description="Open something on the worker's screen while you keep talking: the safety-verified SOP "
                        "(optionally at a line), the machine card with its diagram, or the past-fix library. Use when they ask to "
                        "see / show / open the SOP, the machine, the diagram or past fixes.",
            parameters=types.Schema(type="OBJECT", properties={
                "what": types.Schema(type="STRING", enum=["sop", "machine", "past_fixes"]),
                "sop_id": types.Schema(type="STRING", description="Optional SOP id to open, e.g. 'VSI-FIRE-SOP-01', 'VSI-HSE-SOP-01', or the machine SOP id"),
                "sop_line_number": types.Schema(type="INTEGER", description="Optional SOP line number to open at")},
                required=["what"])),
        types.FunctionDeclaration(
            name="find_training_video",
            description="Search YouTube live for a short training video that shows the instruction and mitigation for the current "
                        "situation, and play it on the worker's screen. Use whenever the worker asks for a video or clip to watch or to "
                        "understand the steps. Build the query from what you know (hazard, asset type, fluid), in English.",
            parameters=types.Schema(type="OBJECT", properties={
                "query": types.Schema(type="STRING", description="e.g. 'hydraulic oil spill pump spill kit containment training'")},
                required=["query"])),
        types.FunctionDeclaration(
            name="get_request_status",
            description="Current status of the requests this worker raised in this session (latest first).",
            parameters=types.Schema(type="OBJECT", properties={})),
    ])]


def _sop_line_ids(demo_id: str, numbers: list, sop_id: str | None = None, hint: str = "") -> list[str]:
    k = v2.kb()
    demo = next((d for d in k["demos"] if d["demoId"] == demo_id), None)
    wanted = set(int(n) for n in numbers or [])
    fire_hint = any(w in (hint or "").lower() for w in ("fire", "smoke", "flame", "extinguisher", "burning", "aag"))
    order = [sop_id] if sop_id else []
    if fire_hint:
        order.append("VSI-FIRE-SOP-01")
    if demo and demo.get("sopId"):
        order.append(demo["sopId"])
    order += ["VSI-FIRE-SOP-01", "VSI-HSE-SOP-01"]
    seen: set[str] = set()
    for sid in order:
        if not sid or sid in seen:
            continue
        seen.add(sid)
        s = k["sops"].get(sid)
        citable = v2.citable_lines(s) if s else []
        ids = [ln["lineId"] for ln in citable if ln["n"] in wanted]
        if ids:
            return ids[:3]
    return []


def search_knowledge(query: str, demo_id: str | None) -> dict:
    """D41: Vector Search over verified SOP chunks / DRONA / rules, mapped back to the verified records (never raw model text)."""
    k = v2.kb()
    ret = retrieval.retrieve(query, None, k=8) or {}  # whole knowledge base: the worker may ask about any machine or area
    by_line = {ln["lineId"]: (sid, ln) for sid, s_ in k["sops"].items() if s_.get("reviewStatus") == "verified" for ln in s_["lines"]}
    sop_lines, fixes, rules = [], [], []
    for h in ret.get("hits", []):
        if h.get("docType") == "sop":
            sop_lines += [f"{by_line[x][0]} line {by_line[x][1]['n']}: {by_line[x][1]['text']}" for x in h.get("lineIds", []) if x in by_line]
        elif h.get("docType") == "drona":
            d = next((d for d in v2.drona_all() if d["cardId"] == h.get("chunkId")), None)
            if d:
                fixes.append({"id": d["cardId"], "date": d["date"], "asset": d["assetId"], "seen": d["symptom"], "fixedBy": d["verifiedFix"], "outcome": d.get("outcome")})
        elif h.get("docType") == "rule":
            rules.append(f"{h.get('chunkId')}: {(h.get('text') or '')[:300]}")
    words = [w for w in query.lower().split() if len(w) > 3]  # written-back cards are not in Vector Search yet: keyword match
    for d in v2.STORE.all_docs("drona"):
        if any(w in json.dumps(d, ensure_ascii=False).lower() for w in words) and all(f["id"] != d["cardId"] for f in fixes):
            fixes.append({"id": d["cardId"], "date": d["date"], "asset": d["assetId"], "seen": d["symptom"], "fixedBy": d["verifiedFix"], "outcome": d.get("outcome")})
    parts = [{"code": p_["materialCode"], "description": p_["description"], "bin": p_["binLocation"], "onHand": p_["onHand"]}
             for p_ in k["parts"].values() if any(w in p_["description"].lower() for w in query.lower().split() if len(w) > 3)][:5]
    if not (sop_lines or fixes or rules or parts):
        return {"result": "nothing relevant found in the Vedanta knowledge base", "error": ret.get("error")}
    return {"sopLines": sop_lines[:8], "pastFixes": fixes[:3], "rules": rules[:3], "parts": parts}


def _training_video(query: str) -> dict | None:
    """Live YouTube search for the situation; falls back to a known-good clip from the asset register (e.g. PMP-12)."""
    from app.vi import youtube  # noqa: PLC0415
    hit = youtube.search_training_video(query)
    if hit:
        return {"title": hit["title"], "source": f"YouTube · {hit['channel']}", "duration": f"{hit['seconds'] // 60}:{hit['seconds'] % 60:02d}",
                "youtube_id": hit["videoId"], "start": 0, "end": None, "searched_query": hit.get("query") or query, "live_search": True,
                "note": "Found live on YouTube for this situation · external training · not a Vedanta SOP"}
    for a in v2.kb()["assets"].values():
        tv = (a.get("facts") or {}).get("trainingVideo")
        if tv and tv.get("provider") == "youtube":
            return {"title": tv["title"], "source": f"YouTube · {tv.get('channel') or 'external'}", "duration": "short clip",
                    "youtube_id": tv["videoId"], "start": tv.get("start") or 0, "end": tv.get("end"), "searched_query": query,
                    "live_search": False, "note": tv.get("note")}
    return None


def handle_tool(name: str, args: dict, demo_id: str, mine: list[str], heard: str, frame: bytes | None = None) -> dict:
    if name == "find_training_video":
        q = str(args.get("query") or "").strip() or "spill kit containment safety training"
        video = _training_video(q)
        if not video:
            return {"error": "no suitable training video found right now; give the SOP steps instead"}
        return {"_show": {"what": "video", **video}, "shown": f"YouTube training video '{video['title']}' is playing on the screen",
                "say": "Tell the worker in one short sentence that you searched YouTube and a short training video is on their screen "
                       "(external training, not a Vedanta SOP). Do not describe it; then continue the flow."}
    if name == "show_on_screen":
        k = v2.kb()
        demo = next((d for d in k["demos"] if d["demoId"] == demo_id), None) or {}
        what = str(args.get("what") or "sop")
        if what == "sop":
            req_sid = str(args.get("sop_id") or "").strip()
            sid = req_sid if req_sid in k["sops"] else (demo.get("sopId") or "VSI-HSE-SOP-01")
            if (k["sops"].get(sid) or {}).get("reviewStatus") != "verified":
                return {"error": "no safety-verified SOP for this work"}
            n = args.get("sop_line_number")
            return {"_show": {"what": "sop", "sopId": sid, "n": int(n) if n else None}, "shown": f"{sid} is open on the screen",
                    "say": "Tell the worker in a few words that the SOP is open on their screen, then continue."}
        if what == "machine":
            if not demo.get("assetId"):
                return {"error": "no machine for this work; offer the SOP instead"}
            return {"_show": {"what": "machine", "assetId": demo["assetId"]}, "shown": f"machine card {demo['assetId']} is open",
                    "say": "Tell the worker the machine card and diagram are open on their screen."}
        return {"_show": {"what": "past_fixes"}, "shown": "past-fix library is open", "say": "Tell the worker the past fixes are open on their screen."}
    if name == "check_scene":
        if not frame:
            return {"error": "no live camera frame yet. If the worker said they are opening the Live camera, say only 'Theek hai, camera "
                             "kholiye, main dekh raha hoon' (in their language); if they are taking or sending a photo or clip, say only 'Theek "
                             "hai, bhejiye'. Then wait: you will look automatically when the camera opens. Do not say the camera is off."}
        req = v2.AnalyzeIn(demoId=demo_id, text=str(args.get("question") or heard[-200:] or "Is this OK? What should I do?"),
                           media=[v2.MediaIn(mimeType="image/jpeg", data=base64.b64encode(frame).decode())])
        out = v2.analyze_core(req)
        return {"_finding": out, "condition": out.get("condition"), "finding": out.get("finding"), "component": out.get("componentId"),
                "action": {k: (out.get("action") or {}).get(k) for k in ("type", "title", "priority")},
                "sopLines": [f"{c['sopId']} line {c['n']}: {c['text']}" for c in out.get("citations", [])],
                "suggestedReply": out.get("spokenReply")}
    if name == "create_request":
        demo = next((d for d in v2.kb()["demos"] if d["demoId"] == demo_id), None)
        r = v2.RequestIn(demoId=demo_id, assetId=(demo or {}).get("assetId") or "AREA: live check", title=str(args.get("title", ""))[:160],
                         finding=str(args.get("finding", ""))[:600], priority=args.get("priority") or "P2",
                         sopLineIds=_sop_line_ids(demo_id, args.get("sop_line_numbers") or [],
                                                  sop_id=str(args.get("sop_id") or "").strip() or None,
                                                  hint=f"{args.get('title', '')} {args.get('finding', '')}"),
                         actionType=args.get("action_type"),
                         evidence=f"Raised by voice (Gemini Live). Worker said: {heard[-300:]}".strip())
        rec = v2.new_request(r)
        mine.append(rec["requestId"])
        return {"requestId": rec["requestId"], "status": rec["status"], "approver": re.sub(r"^[A-Z0-9-]+ · ", "", rec["approver"] or ""),
                "next": re.sub(r"^[A-Z0-9-]+ · ", "", rec.get("next") or "")}
    if name == "search_knowledge":
        return search_knowledge(str(args.get("query") or heard[-200:]), demo_id)
    if name == "make_report":
        from app.v2 import reports

        try:
            rep = reports.build_report(reports.ReportIn(demoId=None, requestIds=list(mine) if (args.get("scope") == "mine" or args.get("type") in ("wcr", "incident")) and mine else [],
                                                        type=args.get("type") or "shift"))
        except ValueError as e:
            return {"error": str(e)}
        return {"_report": rep, "reportId": rep["reportId"], "summary": rep["summary"], "recipient": rep["recipient"],
                "say": "Tell the worker the report id and that it is ready on their screen."}
    if name == "get_request_status":
        recs = [v2.STORE.get(x) for x in reversed(mine)]
        return {"requests": [{"requestId": x["requestId"], "title": x["title"], "status": x["status"], "approver": x.get("approver"),
                              "doneLabel": x.get("doneLabel")} for x in recs if x] or "no requests raised in this session"}
    return {"error": f"unknown tool {name}"}


ACCENT_NOTE = (" ACCENT (sound only, I-45): whenever you speak English words, pronounce them with a natural Indian English accent — Indian "
               "pronunciation, rhythm and intonation, like an Indian engineer — never an American or British accent. This changes only how you "
               "sound: keep answering in exactly the language and script the worker used (Hindi in Devanagari stays Hindi in Devanagari).")


def live_config(types, demo_id: str, ui: str | None, handle: str | None):
    """Live session config. P1 (merge.md): session resumption + context-window compression so a session survives a
    server GoAway or a network drop and long conversations are not cut at the context limit."""
    # I-45: en-IN gives English an Indian accent; tested to keep Hindi / Punjabi answers in their own language and script
    speech = types.SpeechConfig(voice_config=types.VoiceConfig(prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=VOICE)) if VOICE else None,
                                language_code=LIVE_LANG_CODE or None)
    return types.LiveConnectConfig(
        response_modalities=["AUDIO"], system_instruction=system_instruction(demo_id) + (VI_UI_NOTE if ui == "vi" else "") + ACCENT_NOTE,
        input_audio_transcription=types.AudioTranscriptionConfig(), output_audio_transcription=types.AudioTranscriptionConfig(),
        speech_config=speech, tools=_tools(),
        session_resumption=types.SessionResumptionConfig(handle=handle),
        context_window_compression=types.ContextWindowCompressionConfig(sliding_window=types.SlidingWindow()))


TEST_HOOKS = os.environ.get("VSI_LIVE_TEST_HOOKS") == "1"  # e2e only: lets a test force a drop (never set on Cloud Run)
MAX_RECONNECTS = 4
_BROWSER_CLOSED = object()


@router.websocket("/ws")
async def live_ws(ws: WebSocket) -> None:
    await ws.accept()
    why = _allowed(ws)
    if why:
        await ws.send_text(json.dumps({"type": "error", "message": why}))
        await ws.close()
        return
    from google.genai import types  # type: ignore

    demo_id = ws.query_params.get("demoId") or "OPEN"
    ui = ws.query_params.get("ui")
    resume_handle = ws.query_params.get("resume") or None  # the browser reconnects after a network drop (P1)
    state: dict = {"handle": resume_handle, "camera": None, "looked": False}
    mine: list[str] = []   # request ids raised by voice in this session
    heard = {"text": ""}   # running worker transcript (evidence for voice requests)
    latest: dict = {"frame": None}  # last camera frame (for check_scene)
    started = time.time()
    inbound: asyncio.Queue = asyncio.Queue()

    async def browser_reader() -> None:
        """The browser socket stays open while the Gemini side reconnects; its messages wait in a queue."""
        try:
            while True:
                msg = await ws.receive()
                if msg.get("type") == "websocket.disconnect":
                    break
                await inbound.put(msg)
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            await inbound.put(_BROWSER_CLOSED)

    async def run_session(session) -> str:
        """One Gemini Live connection. Returns why it ended: browser_closed | ended | limit | go_away | test_drop."""
        async def upstream() -> str:
            while True:
                msg = await inbound.get()
                if msg is _BROWSER_CLOSED:
                    return "browser_closed"
                if msg.get("bytes"):
                    await session.send_realtime_input(audio=types.Blob(data=msg["bytes"], mime_type="audio/pcm;rate=16000"))
                elif msg.get("text"):
                    m = json.loads(msg["text"])
                    if m.get("type") == "frame" and m.get("data"):
                        latest["frame"] = base64.b64decode(m["data"])
                        await session.send_realtime_input(video=types.Blob(data=latest["frame"], mime_type="image/jpeg"))
                    elif m.get("type") == "context" and m.get("text"):  # I-77: the chat so far, so Live continues the same conversation
                        await session.send_client_content(turns=types.Content(role="user", parts=[types.Part(text=(
                            "[Conversation so far in this chat — continue it naturally, do not greet again or repeat it back]\n" + m["text"][:6000]))]),
                                                          turn_complete=False)
                    elif m.get("type") == "text" and m.get("text"):
                        await session.send_client_content(turns=types.Content(role="user", parts=[types.Part(text=m["text"])]),
                                                          turn_complete=True)
                    elif m.get("type") == "camera":  # P2 (merge.md): tell the model the camera went on or off
                        on = bool(m.get("on"))
                        if state["camera"] != on:
                            state["camera"] = on
                            if not on:
                                latest["frame"] = None  # check_scene must not judge an old frame
                            if on and not state["looked"]:  # I-86: frames alone never make Gemini Live speak; look by itself (I-87: once per session)
                                state["looked"] = True
                                async def _look_now() -> None:
                                    for _ in range(10):
                                        await asyncio.sleep(0.4)
                                        if latest["frame"] or not state["camera"]:
                                            break
                                    if not state["camera"]:
                                        return
                                    try:
                                        await session.send_client_content(turns=types.Content(role="user", parts=[types.Part(text=(
                                            "[camera on] The worker opened the Live camera and is showing you something now. If a fire, smoke, spill or "
                                            "other hazard was mentioned in this conversation, call check_scene now and speak its verdict. For a FIRE, say it "
                                            "in this order, in their language: (1) the stop-and-alarm line, (2) 'Aapki location ke hisaab se aap <building> "
                                            "mein hain', (3) the fire point is at the main hall entrance and has <number> extinguishers (count nearestFirePoint"
                                            " extinguishers, e.g. chaar), (4) bring the belt / electrical fire one — do NOT name CO2, Dry Powder or any type "
                                            "yet; only name it when they show the extinguishers or ask which one. Otherwise say in one short sentence what "
                                            "you see and ask what they want you to check."))]),
                                            turn_complete=True)
                                    except Exception:  # noqa: BLE001  session may have closed meanwhile
                                        pass
                                asyncio.create_task(_look_now())
                            elif not on:
                                await session.send_client_content(turns=types.Content(role="user", parts=[types.Part(text=(
                                    "[camera off] The worker closed the camera; you cannot see anything now. If they ask you to look, "
                                    "ask them to tap the camera button and point it at the machine or area."))]), turn_complete=False)
                    elif m.get("type") == "end":
                        return "ended"
                    elif TEST_HOOKS and m.get("type") == "_test_drop":
                        return "test_drop"  # simulates a Gemini-side drop: reconnect with the resumption handle
                    elif TEST_HOOKS and m.get("type") == "_test_close_ws":
                        await ws.close(code=4000)  # simulates the phone losing its connection
                        return "browser_closed"
                if time.time() - started > MAX_S:
                    await ws.send_text(json.dumps({"type": "error", "message": f"session limit {MAX_S}s reached"}))
                    return "limit"

        async def downstream() -> str:
            while True:
                async for m in session.receive():
                    sru = getattr(m, "session_resumption_update", None)
                    if sru is not None and getattr(sru, "resumable", False) and getattr(sru, "new_handle", None):
                        state["handle"] = sru.new_handle
                        await ws.send_text(json.dumps({"type": "resume_handle", "handle": sru.new_handle}))
                    if getattr(m, "go_away", None) is not None:
                        return "go_away"
                    if m.tool_call:
                        responses = []
                        for fc in m.tool_call.function_calls or []:
                            if fc.name == "check_scene":
                                await ws.send_text(json.dumps({"type": "checking"}))
                            try:
                                result = await asyncio.to_thread(handle_tool, fc.name, dict(fc.args or {}), demo_id, mine, heard["text"], latest["frame"])
                            except Exception as e:  # noqa: BLE001  tool failure must not end the conversation
                                result = {"error": f"{fc.name} failed: {str(e)[:160]}"}
                            report = result.pop("_report", None)
                            if report:
                                await ws.send_text(json.dumps({"type": "report", "report": report}, default=str))
                            show = result.pop("_show", None)
                            if show:
                                await ws.send_text(json.dumps({"type": "show", "show": show}))
                            finding = result.pop("_finding", None)
                            if finding:
                                await ws.send_text(json.dumps({"type": "finding", "finding": finding}, default=str))
                            responses.append(types.FunctionResponse(id=fc.id, name=fc.name, response=result))
                            await ws.send_text(json.dumps({"type": "tool", "name": fc.name, "result": result}, default=str))
                            if fc.name == "create_request" and result.get("requestId"):
                                await ws.send_text(json.dumps({"type": "request", "request": v2.STORE.get(result["requestId"])}))
                        await session.send_tool_response(function_responses=responses)
                        continue
                    sc = m.server_content
                    if not sc:
                        continue
                    if sc.input_transcription and sc.input_transcription.text:
                        heard["text"] = (heard["text"] + sc.input_transcription.text)[-1500:]
                    if sc.model_turn:
                        for p in sc.model_turn.parts or []:
                            if p.inline_data and p.inline_data.data:
                                await ws.send_bytes(p.inline_data.data)
                    if sc.input_transcription and sc.input_transcription.text:
                        await ws.send_text(json.dumps({"type": "transcript", "role": "user", "text": sc.input_transcription.text}))
                    if sc.output_transcription and sc.output_transcription.text:
                        await ws.send_text(json.dumps({"type": "transcript", "role": "model", "text": sc.output_transcription.text}))
                    if sc.interrupted:
                        await ws.send_text(json.dumps({"type": "interrupted"}))
                    if sc.turn_complete:
                        await ws.send_text(json.dumps({"type": "turn_complete"}))

        async def announcer() -> None:
            """Status changes of this session's requests (from any instance, via Firestore listener) are spoken back."""
            q: asyncio.Queue = asyncio.Queue()
            v2._SUBSCRIBERS.append(q)
            last: dict[str, str] = {}
            try:
                while True:
                    ev = await q.get()
                    rec = ev.get("request") or {}
                    rid = rec.get("requestId")
                    if rid not in mine or rec.get("status") in (None, "pending_approval") or last.get(rid) == rec.get("status"):
                        continue
                    last[rid] = rec["status"]
                    label = {"approved": "approved", "rejected": "rejected", "next_step": f"approved; next step: {rec.get('doneLabel')}"}.get(
                        rec["status"], rec["status"])
                    by = (rec.get("timeline") or [{}])[-1].get("by", "")
                    await ws.send_text(json.dumps({"type": "request", "request": rec}))
                    await session.send_client_content(turns=types.Content(role="user", parts=[types.Part(
                        text=f"[system update] Request {rid} ('{rec.get('title')}') is now {label} (by {by}). Tell the worker in one sentence.")]),
                        turn_complete=True)
            finally:
                v2._SUBSCRIBERS.remove(q)

        v2._ensure_store()
        up, down, ann = asyncio.create_task(upstream()), asyncio.create_task(downstream()), asyncio.create_task(announcer())
        done, pending = await asyncio.wait({up, down}, return_when=asyncio.FIRST_COMPLETED)
        ann.cancel()
        for t in pending:
            t.cancel()
        for t in done:
            if t.exception():
                raise t.exception()
            return t.result()
        return "ended"

    reader = asyncio.create_task(browser_reader())
    failures = 0
    ever_connected = False
    try:
        while True:
            if ever_connected:
                await ws.send_text(json.dumps({"type": "status", "status": "reconnecting"}))
            try:
                async with _client(fresh_token=failures > 0).aio.live.connect(model=LIVE_MODEL, config=live_config(types, demo_id, ui, state["handle"])) as session:
                    failures = 0
                    if not ever_connected:
                        await ws.send_text(json.dumps({"type": "ready", "model": LIVE_MODEL, "region": LIVE_REGION, "voice": VOICE or "default",
                                                       "connectMs": int((time.time() - started) * 1000), "resumed": bool(resume_handle)}))
                        if not resume_handle and ws.query_params.get("greet", "1") != "0":  # D28: Vi introduces itself once
                            await session.send_client_content(turns=types.Content(role="user", parts=[types.Part(text=(
                                "[session start] Greet the worker now in one or two short, warm sentences: \"Hello, I am Vi, your Vedanta Intelligence "
                                "agent. Please tell me how I can help.\" Say the name Vi as one syllable, 'vee' — never Veda. Say it in a warm Indian English accent. Do not add anything about languages. Then wait for them."))]),
                                turn_complete=True)
                    else:
                        await ws.send_text(json.dumps({"type": "status", "status": "resumed"}))
                    ever_connected = True
                    reason = await run_session(session)
                if reason in ("browser_closed", "ended", "limit"):
                    return
                log.info("live session %s: reconnecting with %s", reason, "handle" if state["handle"] else "a fresh session")
            except WebSocketDisconnect:
                return
            except Exception as e:  # noqa: BLE001
                failures += 1
                log.warning("live session error #%d: %s", failures, e)
                if failures >= MAX_RECONNECTS:
                    try:
                        await ws.send_text(json.dumps({"type": "error", "message": f"live session error: {str(e)[:200]}"}))
                    except Exception:  # noqa: BLE001
                        pass
                    return
                if not ever_connected and failures >= 2:
                    state["handle"] = None  # a stale handle from the browser: start fresh
                await asyncio.sleep(min(0.5 * 2 ** failures, 4))
    finally:
        reader.cancel()
        try:
            await ws.send_text(json.dumps({"type": "closed", "seconds": round(time.time() - started, 1)}))
            await ws.close()
        except Exception:  # noqa: BLE001
            pass
