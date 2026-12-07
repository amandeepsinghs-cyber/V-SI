"""Deterministic 5-Hazard Playbook unit tests: zero cross-contamination across Oil Spill, Fire, LOTO, Gas, Height."""
from fastapi.testclient import TestClient

from app.main import app
from app.v2 import live
from app.vi import hazards

client = TestClient(app)


def test_list_five_hazards_and_strict_asset_binding() -> None:
    res = client.get("/api/hazards")
    assert res.status_code == 200
    items = res.json()["hazards"]
    ids = {h["hazard_id"] for h in items}
    assert {
        "ppe_safety_gear",
        "caustic_acid_spill",
        "molten_metal_spill",
        "pit_ramp_flooding",
        "oil_spill",
        "fire_extinguisher",
        "loto_isolation",
        "gas_leak",
        "working_at_height",
        "jaw_crusher_ops",
        "overhead_jib_crane",
        "hydraulic_torque_wrench",
    } <= ids
    by_id = {h["hazard_id"]: h for h in items}
    for hid in ("ppe_safety_gear", "caustic_acid_spill", "molten_metal_spill", "pit_ramp_flooding", "oil_spill", "fire_extinguisher", "loto_isolation", "gas_leak", "working_at_height"):
        h = by_id[hid]
        assert h["video_url"] == f"/kb2/media/hazards/hazard_{hid}.mp4"
        assert h["blueprint_url"] == f"/kb2/media/hazards/bp_{hid}.jpg"
        assert h["minor_kit"]["steps"] and h["major_abrupt"]["steps"]
        assert client.get(h["blueprint_url"]).status_code == 200
        assert client.get(h["poster_url"]).status_code == 200
    # Verify customer-demo field photos & new crane / torque wrench assets
    for hid in ("ppe_safety_gear", "caustic_acid_spill", "molten_metal_spill", "oil_spill", "fire_extinguisher", "jaw_crusher_ops", "overhead_jib_crane", "hydraulic_torque_wrench"):
        h = by_id[hid]
        assert h.get("kit_photo_url") and client.get(h["kit_photo_url"]).status_code == 200
        assert client.get(h["blueprint_url"]).status_code == 200
        assert client.get(h["poster_url"]).status_code == 200
    assert by_id["pit_ramp_flooding"].get("kit_photo_url") and client.get(by_id["pit_ramp_flooding"]["kit_photo_url"]).status_code == 200


def test_zero_cross_contamination_between_oil_and_fire() -> None:
    oil = hazards.resolve_hazard("There is a small hydraulic oil spill and a spill kit is available, show me the yellow boom")
    assert oil is not None
    assert oil["hazard_id"] == "oil_spill"
    assert oil["severity"] == "minor_kit"
    assert "oil_spill" in oil["video_url"] and "fire" not in oil["video_url"]
    assert oil["scene_3d_key"] == "oil_spill"

    oil_major = hazards.resolve_hazard("The hydraulic line burst abruptly and oil is gushing fast across the walkway!")
    assert oil_major is not None
    assert oil_major["hazard_id"] == "oil_spill"
    assert oil_major["severity"] == "major_abrupt"
    assert oil_major["active_branch"]["ticket"]["priority"] == "P1"

    crusher = hazards.resolve_hazard("How do I safely inspect and start Primary Jaw Crusher CR-04?")
    assert crusher is not None
    assert crusher["hazard_id"] == "jaw_crusher_ops"
    assert crusher["scene_3d_key"] == "jaw_crusher"

    fire = hazards.resolve_hazard("Electrical motor fire starting, how do I use the CO2 fire extinguisher PASS?")
    assert fire is not None
    assert fire["hazard_id"] == "fire_extinguisher"
    assert fire["severity"] == "minor_kit"
    assert "fire_extinguisher" in fire["video_url"] and "oil" not in fire["video_url"]
    assert fire["scene_3d_key"] == "fire_extinguisher"

    loto = hazards.resolve_hazard("Three workers on permit but only 2 padlocks on the LOTO lockout hasp, missing lock!")
    assert loto is not None and loto["hazard_id"] == "loto_isolation" and loto["severity"] == "major_abrupt"

    gas = hazards.resolve_hazard("My 4-gas detector just alarmed at 12 ppm H2S, show me how to put on the escape respirator")
    assert gas is not None and gas["hazard_id"] == "gas_leak" and gas["severity"] == "minor_kit"

    wah = hazards.resolve_hazard("Section of handrail missing on the elevated catwalk above 2m height!")
    assert wah is not None and wah["hazard_id"] == "working_at_height" and wah["severity"] == "major_abrupt"

    # Act 1 PPE + 4 Real Mining/Smelter Industry Hazards + Exact Ticket Queue Routing
    ppe = hazards.resolve_hazard("How do I properly wear my mandatory safety gear, hard hat, goggles and ear muffs?")
    assert ppe is not None and ppe["hazard_id"] == "ppe_safety_gear" and ppe["scene_3d_key"] == "ppe_safety_gear"

    chem = hazards.resolve_hazard("Caustic acid spill leaking from pump seal gasket toward floor drain!")
    assert chem is not None and chem["hazard_id"] == "caustic_acid_spill"
    assert "EHS Spill + Mechanical/Piping Maintenance" in chem["active_branch"]["ticket"]["approver"]

    molten = hazards.resolve_hazard("Molten metal spill from furnace tapping crucible on the casthouse floor!")
    assert molten is not None and molten["hazard_id"] == "molten_metal_spill"
    assert "Casthouse/Smelter Emergency + Furnace Repair" in molten["active_branch"]["ticket"]["approver"]

    flood = hazards.resolve_hazard("Heavy rain caused pit ramp flooding and sump overflow on the haul road!")
    assert flood is not None and flood["hazard_id"] == "pit_ramp_flooding"
    assert "Mine Ops / Dewatering & Slope Inspection" in flood["active_branch"]["ticket"]["approver"]


def test_followup_show_me_resolves_recent_hazard_and_switches_cleanly() -> None:
    # Follow-up "Can you show me how to do that?" after discussing oil spill resolves oil_spill
    c1 = hazards.resolve_hazard("Can you show me how to do that?", recent_texts=["If there's an oil spill, what should I do?"])
    assert c1 is not None and c1["hazard_id"] == "oil_spill" and c1["severity"] == "minor_kit"

    # Switching later in the SAME chat to fire extinguisher resolves fire_extinguisher, NEVER oil_spill!
    c2 = hazards.resolve_hazard(
        "Now show me how to use the CO2 fire extinguisher",
        recent_texts=["If there's an oil spill, what should I do?", "Can you show me how to do that?"],
    )
    assert c2 is not None and c2["hazard_id"] == "fire_extinguisher"

    # Unrelated topic returns None (no fake hazard popup)
    assert hazards.resolve_hazard("Tell me a joke about cricket", recent_texts=["Hello"]) is None


def test_live_show_hazard_guide_tool_returns_show_event() -> None:
    out = live.handle_tool("show_hazard_guide", {"hazard_id": "oil_spill", "severity": "minor_kit", "view": "3d"}, "D1", [], "oil spill kit")
    assert "_show" in out
    assert out["_show"]["what"] == "hazard"
    assert out["_show"]["hazard_card"]["hazard_id"] == "oil_spill"
    assert out["_show"]["hazard_card"]["scene_3d_key"] == "oil_spill"
    assert out["_show"]["hazard_card"]["video_url"] == "/kb2/media/hazards/hazard_oil_spill.mp4"


def test_live_checklist_and_manager_early_alert_tools() -> None:
    # Gemini sends 1-based step numbers [1, 2] ("check boxes 1 and 2") -> normalized to 0-based [0, 1] for UI checkboxes
    ck = live.handle_tool(
        "update_safety_checklist",
        {
            "hazard_id": "fire_extinguisher",
            "stage": "assess",
            "title": "Active Electrical Fire — Stay Safe First",
            "steps": ["Step back 3-5 metres", "Keep clear exit behind you", "Never use water on electrical fire"],
            "checked_indices": [1, 2],
        },
        "D1",
        [],
        "I stepped back and cleared exit, check boxes 1 and 2",
    )
    assert ck["_show"]["what"] == "checklist"
    assert ck["_show"]["checklist"]["checked_indices"] == [0, 1]

    al = live.handle_tool(
        "notify_manager_alert",
        {
            "hazard_id": "fire_extinguisher",
            "title": "Active fire spotted near motor box",
            "summary": "Worker Ramesh stepped back and checking extinguisher options.",
            "severity": "P1",
        },
        "D1",
        [],
        "fire on the pipe",
        user_ctx={"user_id": "P07", "user_name": "Ramesh Kumar", "site_id": "SITE-RA"},
    )
    assert al["_show"]["what"] == "manager_notified"
    assert al["_show"]["alert"]["reporter_name"] == "Ramesh Kumar"


def test_strict_rbac_ticket_isolation_and_attachments() -> None:
    # Worker P07 (Ramesh) uploads a fast photo & confirms a ticket with attachments + completed_steps
    up = client.post(
        "/api/uploads",
        headers={"X-Vi-Persona": "P07"},
        files={"file": ("fire_evidence.jpg", b"\xff\xd8\xff\xe0\x00\x10JFIF", "image/jpeg")},
    )
    assert up.status_code == 200
    media_url = up.json()["media_url"]
    assert media_url.startswith("/media/")

    conf = client.post(
        "/api/tickets/confirm",
        headers={"X-Vi-Persona": "P07"},
        json={
            "session_id": "SESS-RBAC-TEST",
            "title": "Electrical motor fire mitigated with CO2 — inspection needed",
            "summary": "Ramesh extinguished small terminal box fire using black-band CO2.",
            "asset_id": "CV-12",
            "severity": "P1",
            "sop_reference": "VSI-FIRE-SOP-01",
            "photo_url": media_url,
            "attachments": [media_url],
            "ticket_type": "hazard_report",
            "queue_name": "HSE & Fire Safety Dispatch",
            "completed_steps": ["Step back 3-5m", "Selected CO2 black-band extinguisher", "Applied PASS method"],
        },
    )
    assert conf.status_code == 200
    tk = conf.json()["ticket"]
    tid = tk["ticket_id"]
    assert media_url in tk["attachments"]
    assert len(tk["completed_steps"]) == 3
    assert tk["queue_name"] == "HSE & Fire Safety Dispatch"

    # P07 (Ramesh) sees his own ticket
    r_p07 = client.get("/api/tickets", headers={"X-Vi-Persona": "P07"}).json()
    assert any(t["ticket_id"] == tid for t in r_p07["tickets"])

    # P24 (Suresh, another ground worker) MUST NOT see Ramesh's ticket!
    r_p24 = client.get("/api/tickets", headers={"X-Vi-Persona": "P24"}).json()
    assert not any(t["ticket_id"] == tid for t in r_p24["tickets"])

    # APPROVER (Shift Supervisor) and OPS-HEAD MUST see everyone's tickets!
    r_app = client.get("/api/tickets", headers={"X-Vi-Persona": "APPROVER"}).json()
    assert any(t["ticket_id"] == tid for t in r_app["tickets"])
    r_ops = client.get("/api/tickets", headers={"X-Vi-Persona": "OPS-HEAD"}).json()
    assert any(t["ticket_id"] == tid for t in r_ops["tickets"])


def test_stage1_live_turn_does_not_shove_premature_ticket() -> None:
    # Stage 1 save-yourself live turn should NEVER auto-attach proposed_ticket!
    res = client.post(
        "/api/live/turn",
        headers={"X-Vi-Persona": "P07"},
        json={
            "session_id": "SESS-PROG-FLOW",
            "user_text": "There is a fire on the motor piping!",
            "assistant_text": "STOP! Step back 3 to 5 metres right now and keep your exit clear. Do not use water on electrical or oil fire.",
            "checklist": {
                "hazard_id": "fire_extinguisher",
                "stage": "assess",
                "title": "Fire Safety — Stay Safe First",
                "steps": ["Step back 3-5m", "Confirm clear exit"],
                "checked_indices": [],
            },
            "ready_for_ticket": False,
        },
    )
    assert res.status_code == 200
    assert res.json()["hazard_card"]["hazard_id"] == "fire_extinguisher"
    chats = client.get("/api/chats", headers={"X-Vi-Persona": "P07"}).json()["sessions"]
    sess = next(s for s in chats if s["session_id"] == "SESS-PROG-FLOW")
    asst = [m for m in sess["messages"] if m["sender"] == "assistant"][-1]
    assert "proposed_ticket" not in (asst.get("metadata") or {})
    assert "hazard_card" not in (asst.get("metadata") or {})
    assert asst["metadata"]["checklist"]["steps"] == ["Step back 3-5m", "Confirm clear exit"]

    # Samples endpoint includes the 4-extinguisher lineup photo + Act 1 PPE + Controllable Oil Leak + Molten Metal + Small Fire!
    samples = client.get("/api/samples", headers={"X-Vi-Persona": "P07"}).json()["samples"]
    sample_ids = {s["id"] for s in samples}
    assert {"EXTINGUISHER-LINEUP", "PPE-KIT-CHECK", "HYDRAULIC-OIL-LEAK", "MOLTEN-METAL-SPILL", "CONVEYOR-ELECTRICAL-FIRE", "CONVEYOR-FIRE-VIDEO"} <= sample_ids
    assert "PIT-RAMP-FLOODING" not in sample_ids


def test_machinery_and_fire_never_misclassify_as_oil_spill() -> None:
    # Assistant text mentioning "hydraulic oil" or "oil fire" must NEVER hijack machinery or conveyor fire!
    live_res = client.post(
        "/api/live/turn",
        headers={"X-Vi-Persona": "P07"},
        json={
            "session_id": "SESS-MACH-NO-OIL",
            "user_text": "How do I safely operate the jaw crusher machinery?",
            "assistant_text": "Check the hydraulic oil pressure gauge before toggling RUN.",
        },
    )
    assert live_res.status_code == 200
    assert live_res.json()["hazard_card"]["hazard_id"] == "jaw_crusher_ops"
    assert live_res.json()["hazard_card"]["is_hazard"] is False

    # Turn 2 in the same chat: ask to see the 3D -> must still be jaw_crusher_ops, NEVER oil_spill!
    turn2 = client.post(
        "/api/live/turn",
        headers={"X-Vi-Persona": "P07"},
        json={
            "session_id": "SESS-MACH-NO-OIL",
            "user_text": "Show me the 3D view",
            "assistant_text": "Opening the crusher 3D controls now.",
        },
    )
    assert turn2.status_code == 200
    assert turn2.json()["hazard_card"]["hazard_id"] == "jaw_crusher_ops"

    # Conveyor belt fire -> fire_extinguisher, even when oil warning appears
    fire = hazards.resolve_hazard("There is a fire on the conveyor belt!", recent_texts=["Do not spray water on oil fires"])
    assert fire is not None
    assert fire["hazard_id"] == "fire_extinguisher"


def test_deterministic_voice_to_action_engine() -> None:
    # Turn 1 verbal hazard WITHOUT media yet -> asks for Live Camera (fire) or Photo (spill) FIRST, no premature checklist!
    fire_turn1 = live.detect_voice_action("There is a fire on the conveyor belt", "", [], has_media=False)
    assert [a["what"] for a in fire_turn1] == ["camera_cta"]
    assert fire_turn1[0]["camera_cta"]["mode"] == "fire_live_camera"

    spill_turn1 = live.detect_voice_action("There is a caustic acid leak on the valve", "", [], has_media=False)
    assert [a["what"] for a in spill_turn1] == ["camera_cta"]
    assert spill_turn1[0]["camera_cta"]["mode"] == "spill_photo_or_camera"

    # Non-hazard PPE / machinery shows single requested view (Blueprint ONLY or 3D ONLY or Video ONLY) + locked checklist
    acts_img = live.detect_voice_action(
        "Show me the images of what I have to wear",
        "You must wear a hard hat, goggles, ear muffs, vest, gloves, and boots.",
        ["What safety equipment do I have to wear for the crusher deck?"],
        has_media=False,
    )
    haz_acts_img = [a for a in acts_img if a["what"] == "hazard"]
    assert len(haz_acts_img) == 1
    assert haz_acts_img[0]["hazard_card"]["hazard_id"] == "ppe_safety_gear"
    assert haz_acts_img[0]["auto_open_view"] == "blueprint"

    # Follow-up: "show me how to wear it in 3D" -> switches instantaneously to 3D PPE model!
    acts_3d = live.detect_voice_action(
        "Show me how to wear it in 3D",
        "",
        ["What safety equipment do I have to wear for the crusher deck?"],
    )
    haz_acts_3d = [a for a in acts_3d if a["what"] == "hazard"]
    assert haz_acts_3d[0]["hazard_card"]["hazard_id"] == "ppe_safety_gear"
    assert haz_acts_3d[0]["auto_open_view"] == "3d"

    # Follow-up: "play the video" -> switches instantaneously to Vedanta PPE training video!
    acts_vid = live.detect_voice_action(
        "Play the training video please",
        "",
        ["What safety equipment do I have to wear for the crusher deck?"],
    )
    haz_acts_vid = [a for a in acts_vid if a["what"] == "hazard"]
    assert haz_acts_vid[0]["hazard_card"]["hazard_id"] == "ppe_safety_gear"
    assert haz_acts_vid[0]["auto_open_view"] == "video"

    # Voice checkbox ticking works even if LLM skips tool call — explicit numbers AND sequential "I have done this"
    ck = {"hazard_id": "fire_extinguisher", "stage": "assess", "title": "Fire Check", "steps": ["Step back", "Exit clear", "No water"], "checked_indices": []}
    acts_ck = live.detect_voice_action("I stepped back, check box 1 and 2", "", [], active_checklist=ck)
    assert acts_ck[0]["what"] == "checklist"
    assert acts_ck[0]["checklist"]["checked_indices"] == [0, 1]

    acts_seq = live.detect_voice_action("Done with this step", "", [], active_checklist=acts_ck[0]["checklist"])
    assert acts_seq[0]["checklist"]["checked_indices"] == [0, 1, 2]


def test_supervisor_approve_publishes_stakeholder_report_and_continuous_learning() -> None:
    from app.v2 import api as v2

    client.get("/api/tickets", headers={"X-Vi-Persona": "APPROVER"})
    before_drona = len(v2.drona_all())
    conf = client.post(
        "/api/tickets/confirm",
        headers={"X-Vi-Persona": "P07"},
        json={
            "session_id": "SESS-SUP-LEARN",
            "title": "Conveyor Belt Fire — Incident Report",
            "summary": "Worker used CO2 extinguisher after isolating conveyor drive.",
            "asset_id": "CV-12",
            "severity": "P1",
            "sop_reference": "VSI-FIRE-SOP-01",
            "ticket_type": "hazard_report",
            "completed_steps": ["Evacuated downwind", "Used CO2 black-band extinguisher"],
        },
    )
    assert conf.status_code == 200
    tid = conf.json()["ticket"]["ticket_id"]

    dec = client.post(
        f"/api/tickets/{tid}/decision",
        headers={"X-Vi-Persona": "APPROVER"},
        json={"decision": "approve", "note": "Verified extinguishment & LOTO log."},
    )
    assert dec.status_code == 200
    # Approve persists immediately (<100ms); Open Report endpoint ensures report & continuous learning are ready
    rep_post = client.post("/api/reports/new", headers={"X-Vi-Persona": "APPROVER"}, json={"type": "incident", "ticket_id": tid})
    assert rep_post.status_code == 200
    listed_after = client.get("/api/tickets", headers={"X-Vi-Persona": "APPROVER"}).json()["tickets"]
    dec_tk = next(t for t in listed_after if t["ticket_id"] == tid)
    assert dec_tk["report_id"]
    assert dec_tk["report_html_url"].endswith(".html")
    assert dec_tk["continuous_learning_id"].startswith("LEARN-")
    assert len(v2.drona_all()) == before_drona + 1
    assert any(d.get("cardId") == dec_tk["continuous_learning_id"] for d in v2.drona_all())

    # Stakeholder HTML report renders live HTTP 200!
    rep_res = client.get(dec_tk["report_html_url"])
    assert rep_res.status_code == 200
    assert "Conveyor Belt Fire" in rep_res.text

    # And ticket serialization exposes both report_html_url and continuous_learning_id!
    listed = client.get("/api/tickets", headers={"X-Vi-Persona": "APPROVER"}).json()["tickets"]
    tk = next(t for t in listed if t["ticket_id"] == tid)
    assert tk["continuous_learning_id"] == dec_tk["continuous_learning_id"]
    assert tk["report_html_url"] == dec_tk["report_html_url"]


def test_crane_torque_wrench_and_unseen_live_3d_dispatch() -> None:
    crane = hazards.resolve_hazard("How do I operate the overhead jib crane JC-02 pendant buttons?")
    assert crane is not None
    assert crane["hazard_id"] == "overhead_jib_crane"
    assert crane["scene_3d_key"] == "overhead_jib_crane"
    assert crane["sop_id"] == "VSI-CRANE-SOP-01"

    wrench = hazards.resolve_hazard("Show me the 3D controls for hydraulic torque wrench TW-85")
    assert wrench is not None
    assert wrench["hazard_id"] == "hydraulic_torque_wrench"
    assert wrench["scene_3d_key"] == "hydraulic_torque_wrench"
    assert wrench["sop_id"] == "VSI-TORQUE-SOP-01"

    # Unseen equipment voice trigger -> emits live_3d_request for on-the-fly Search + Blueprint -> 3D synthesis!
    acts = live.detect_voice_action("Show me the 3D model of a magnetic core drill press", "", [])
    assert acts and acts[0]["what"] == "live_3d_request"
    assert "drill" in acts[0]["machine_name"].lower()

    out_crane = live.handle_tool("show_hazard_guide", {"hazard_id": "overhead_jib_crane", "view": "3d"}, "D1", [], "jib crane")
    assert out_crane["_show"]["what"] == "hazard"
    assert out_crane["_show"]["hazard_card"]["scene_3d_key"] == "overhead_jib_crane"


def test_demo_photos_kit_includes_conveyor_fire_video_and_zip() -> None:
    page = client.get("/demo-photos")
    assert page.status_code == 200
    assert "04b_conveyor_fire_video.mp4" in page.text
    assert "/api/demo-photos/zip" in page.text

    vid = client.get("/api/demo-photos/file/04b_conveyor_fire_video.mp4")
    assert vid.status_code == 200
    assert vid.headers["content-type"].startswith("video/mp4")
    assert len(vid.content) > 100_000

    z = client.get("/api/demo-photos/zip")
    assert z.status_code == 200
    assert "application/zip" in z.headers["content-type"]

    samples = client.get("/api/samples", headers={"X-Vi-Persona": "P07"}).json()["samples"]
    assert any(s["id"] == "CONVEYOR-FIRE-VIDEO" for s in samples)


def test_geo_zone_extinguishers_and_proactive_methane_alert() -> None:
    g = client.get("/api/geo/context?site_id=SITE-JH&zone_id=ZONE-CH-B1")
    assert g.status_code == 200
    data = g.json()
    assert "building" in data and data["building"]
    assert data["zone_id"] == "ZONE-CH-B1"
    assert any(st["id"] == "EXT-CLSD-01" for st in data.get("extinguisher_stations", []))

    al = client.post(
        "/api/alerts/proactive",
        headers={"X-Vi-Persona": "P07"},
        json={"site_id": "SITE-RA-UG", "zone_id": "ZONE-RA-DECLINE", "gas_type": "Methane (CH4)", "reading_ppm": 14500},
    )
    assert al.status_code == 200
    alert_obj = al.json()["alert"]
    assert alert_obj["gas_type"] == "Methane (CH4)"
    assert alert_obj["nearest_assembly"]


def test_molten_metal_immediate_auto_dispatch_and_extensive_html_report() -> None:
    from app.vi import brain

    # Exercise end-to-end auto-dispatch via FastAPI event loop (/api/live/turn with unsafe molten metal finding)
    live_res = client.post(
        "/api/live/turn",
        headers={"X-Vi-Persona": "P07"},
        json={
            "session_id": "SESS-MOLTEN-AUTO",
            "user_text": "Molten metal spill from furnace ladle onto the casthouse floor!",
            "assistant_text": "Identified: Molten Metal Casthouse Spill. Evacuate immediately, zero water, dispatching team now.",
            "photo_url": "/kb2/media/hazards/kit_photo_molten_metal_spill.jpg",
            "photo_label": "02_molten_metal_spill_casthouse.jpg",
            "finding": {
                "finding": "Molten metal spill from furnace ladle onto the casthouse floor!",
                "findingEn": "Major molten metal ladle spill spreading on casthouse bay 1.",
                "condition": "unsafe",
            },
        },
    )
    assert live_res.status_code == 200

    # Verify the chat turn persisted auto-dispatched P1 emergency ticket & APPROVER sees it immediately!
    ap_tickets = client.get("/api/tickets", headers={"X-Vi-Persona": "APPROVER"}).json()["tickets"]
    molten_tickets = [t for t in ap_tickets if t.get("hazard_id") == "molten_metal_spill" or "molten" in (t.get("title") or "").lower()]
    assert molten_tickets, "Expected immediate P1 ticket creation for non-actionable molten metal hazard"
    tk = molten_tickets[0]
    assert tk["priority"] == "P1"
    assert tk["raw_status"] == "approved"
    assert tk["can_handle_locally"] is False
    assert "Casthouse" in tk["queue_name"]
    assert tk["report_html_url"].endswith(".html")

    # Also test multimedia HTML report with both image and fire video URLs + corrective action on Supervisor Approval
    conf = client.post(
        "/api/tickets/confirm",
        headers={"X-Vi-Persona": "P07"},
        json={
            "session_id": "SESS-MULTIMEDIA-REP",
            "title": "Conveyor Belt Fire — Multimedia Incident Report",
            "summary": "Conveyor friction fire identified; CO2 & ABC extinguishers located at Pillar B-4.",
            "asset_id": "CV-12",
            "severity": "P1",
            "sop_reference": "VSI-FIRE-SOP-01",
            "photo_url": "/kb2/media/hazards/kit_photo_fire_extinguisher.jpg",
            "attachments": [
                "/kb2/media/hazards/kit_photo_fire_extinguisher.jpg",
                "/kb2/media/hazards/sample_conveyor_fire_video.mp4",
            ],
            "completed_steps": ["Identified conveyor idler fire", "Evacuated upwind", "Isolated drive"],
            "corrective_action": "Replace seized return idler R3 and re-certify conveyor belt thermal guard.",
        },
    )
    assert conf.status_code == 200
    conf_tid = conf.json()["ticket"]["ticket_id"]
    dec2 = client.post(
        f"/api/tickets/{conf_tid}/decision",
        headers={"X-Vi-Persona": "APPROVER"},
        json={
            "decision": "approve",
            "corrective_action": "Replace seized return idler R3 and re-certify conveyor belt thermal guard.",
        },
    )
    assert dec2.status_code == 200
    rep2_post = client.post("/api/reports/new", headers={"X-Vi-Persona": "APPROVER"}, json={"type": "incident", "ticket_id": conf_tid})
    assert rep2_post.status_code == 200
    rep_url = rep2_post.json()["url"]
    assert rep_url.endswith(".html")
    rep = client.get(rep_url)
    assert rep.status_code == 200
    assert "<video" in rep.text
    assert "<img" in rep.text
    assert "Replace seized return idler R3" in rep.text
    assert "GPS Location, Facility Zone &amp; Assembly Point" in rep.text




