"""Deterministic 5-Hazard Industrial Playbook Registry & Severity Triage Engine.

Every hazard has a strict 1-to-1 binding between:
  - hazard_id  (oil_spill | fire_extinguisher | loto_isolation | gas_leak | working_at_height)
  - video_url  (/kb2/media/hazards/hazard_<id>.mp4)
  - blueprint_url (/kb2/media/hazards/bp_<id>.jpg)
  - scene_3d_key (exact PBR Three.js articulated-hands scene)
  - sop_id     (safety-verified SOP in knowledge/v2/sops/)
  - severity pathways (minor_kit vs major_abrupt)

Zero cross-contamination: an oil spill query NEVER resolves a fire extinguisher asset, and vice versa.
"""
from __future__ import annotations

import copy
import re
from typing import Any

from app.v2 import api as v2

HAZARD_PLAYBOOKS: dict[str, dict[str, Any]] = {
    "oil_spill": {
        "hazard_id": "oil_spill",
        "title": "Hydraulic Oil / Hydrocarbon Spill",
        "short_title": "Oil Spill",
        "subtitle": "Spill Kit · Yellow Hydrophobic Absorbent Boom & Pads",
        "category": "CRM-16 · Hazardous Spills & Zero Discharge",
        "sop_id": "VSI-HSE-SOP-01",
        "scene_3d_key": "oil_spill",
        "video_url": "/kb2/media/hazards/hazard_oil_spill.mp4",
        "poster_url": "/kb2/media/hazards/hazard_oil_spill.jpg",
        "blueprint_url": "/kb2/media/hazards/bp_oil_spill.jpg",
        "kit_photo_url": "/kb2/media/hazards/kit_photo_oil_spill.jpg",
        "youtube_id": "LTUjID_CEgg",
        "training_module_code": "VED-HSE-014",
        "training_title": "Vedanta HSE Training Library · Hydraulic Oil Spill Kit & Yellow Boom Containment",
        "training_duration": "2:33",
        "accent_color": "#d97706",
        "kit_name": "Hydrocarbon Oil Spill Response Kit (Yellow Boom + Pads)",
        "kit_location": "Bay 4 Emergency Spill Cabinet · 18 m from Conveyor CV-12 Tail Gallery",
        "kit_items": [
            {"name": "Yellow Hydrophobic Absorbent Boom (3 m sock)", "purpose": "Encircle oil puddle & block path to storm drains or electrical panels"},
            {"name": "Securing Overlap Rope & Clips", "purpose": "Overlap boom ends by 15 cm and tie tight so zero oil seeps past"},
            {"name": "White Oil-Only Absorbent Pads (25x)", "purpose": "Soak pooled hydraulic oil from outside-in (repels water)"},
            {"name": "Red Hazmat Disposal Drum & Liner", "purpose": "Collect saturated pads & booms for authorised hazardous waste disposal"},
            {"name": "Nitrile Chemical Gloves & Splash Goggles", "purpose": "Mandatory PPE before handling hydraulic fluid or kit items"},
        ],
        "default_severity": "minor_kit",
        "minor_kit": {
            "mode": "minor_kit",
            "label": "Contained / Minor Spill (Spill Kit Available)",
            "badge": "CONTAIN WITH SPILL KIT",
            "summary": "Small contained hydraulic oil puddle (<1 L, leak stopped or slow drip). Use the Hydrocarbon Spill Kit yellow absorbent boom and pads safely, then log a near-miss.",
            "can_handle_locally": True,
            "evacuation_distance": "2 m dry perimeter",
            "steps": [
                "Put on nitrile chemical gloves and splash goggles; keep hands dry and clear of electrical panels.",
                "Unroll the yellow hydrophobic absorbent boom and lay it in a closed ring around the spill perimeter, blocking any storm drain or sump.",
                "Overlap both ends of the yellow boom by at least 15 cm and tie the securing rope firmly so no gap remains.",
                "Lay white oil-only absorbent pads from outside-in to soak up pooled oil — NEVER wash with a water hose.",
                "Place saturated pads into the red hazmat disposal drum, set a wet-floor barricade cone, and log the near-miss.",
            ],
            "cta_label": "Log Spill Kit Use / Near-Miss",
            "ticket": {
                "title": "Contained hydraulic oil spill remediated with Spill Kit",
                "finding": "Minor contained hydraulic oil spill encircled with yellow absorbent boom and recovered into red hazmat drum per VSI-HSE-SOP-01. Needs maintenance inspection of drip source.",
                "priority": "P2",
                "action_type": "hazard_report",
                "approver": "P26 · Area Supervisor / HSE",
            },
        },
        "major_abrupt": {
            "mode": "major_abrupt",
            "label": "Major / Abrupt Active Leak (Evacuate & Escalate)",
            "badge": "STOP · EVACUATE 5M · RAISE P1 TICKET",
            "summary": "Active spraying or large oil leak (>1 L) spreading toward a sump, drain, or electrical panel. Do NOT attempt solo cleanup — isolate if safe, evacuate 5 m+, barricade, and dispatch emergency crew.",
            "can_handle_locally": False,
            "evacuation_distance": "5 m+ upwind barricade",
            "steps": [
                "Press local Emergency E-Stop ONLY if accessible from dry ground outside the spill zone.",
                "Keep all personnel at least 5 metres away and eliminate ignition sources or live cables near the oil.",
                "Place barricade cones and drop a yellow boom solely across the storm-drain edge from a safe dry stance if safe to do so.",
                "Raise an urgent P1 Emergency Spill Ticket immediately to Shift Supervisor & HZL Emergency Control Room.",
            ],
            "cta_label": "Raise P1 Urgent Spill Emergency Ticket",
            "ticket": {
                "title": "URGENT P1: Abrupt hydraulic oil leak spreading near drive / drain",
                "finding": "Active major hydraulic oil leak (>1 L) observed. Zone evacuated to 5 m+ and barricaded per VSI-HSE-SOP-01. Immediate emergency containment crew and source isolation required.",
                "priority": "P1",
                "action_type": "stop_work",
                "approver": "P26 · Area Supervisor / HSE & Emergency Control",
            },
        },
        "story": {
            "persona_hint": "P07 · Ramesh (Conveyor Operator)",
            "scenario_blurb": "Hydraulic fluid pooling near CV-12 drive guard: decide between solo yellow-boom Spill Kit containment vs P1 abrupt-leak evacuation.",
            "prompt_minor": "There is a small hydraulic oil spill near the conveyor and a spill kit is available. Show me how to deploy the yellow absorbent boom and tie the rope.",
            "prompt_major": "There is a major abrupt hydraulic oil leak spraying heavily toward the floor drain! What should I do right now?",
        },
    },
    "fire_extinguisher": {
        "hazard_id": "fire_extinguisher",
        "title": "Conveyor / Electrical Fire (PASS)",
        "short_title": "Conveyor / Electrical Fire",
        "subtitle": "Bearing/Belt Friction · Hydraulic Spray · Short Circuit → CO2 / DCP PASS",
        "category": "CRM-04 · Emergency Response + Electrical/Fire Safety",
        "sop_id": "VSI-FIRE-SOP-01",
        "scene_3d_key": "fire_extinguisher",
        "video_url": "/kb2/media/hazards/hazard_fire_extinguisher.mp4",
        "poster_url": "/kb2/media/hazards/hazard_fire_extinguisher.jpg",
        "blueprint_url": "/kb2/media/hazards/bp_fire_extinguisher.jpg",
        "kit_photo_url": "/kb2/media/hazards/kit_photo_fire_extinguisher.jpg",
        "youtube_id": "heVKavoFhKA",
        "training_module_code": "VED-FIRE-009",
        "training_title": "Vedanta Fire Safety Training · Conveyor & Electrical Fire CO2 / DCP (P.A.S.S.)",
        "training_duration": "0:51",
        "accent_color": "#dc2626",
        "kit_name": "CO2 (Black Band) / ABC DCP (Blue) / Class D Metal Fire Extinguisher",
        "kit_location": "Nearest Fire Point: Pillar B-4 · 8 m East of Crusher MCC · Class D Cabinet at Conveyor Head",
        "kit_items": [
            {"name": "CO2 Extinguisher (Black Band) / DCP", "purpose": "Safe non-conductive agent for electrical, belt-friction & hydraulic oil fires"},
            {"name": "Class D Special Dry Powder (Zinc / Aluminum Metal Fire)", "purpose": "Mandatory for ignited metallic dust/shavings — NEVER use water on metal fires"},
            {"name": "Metal Safety Pin & Tamper Seal", "purpose": "Pull cleanly before squeezing operating lever"},
            {"name": "Insulated Discharge Horn / Pressure Gauge", "purpose": "Verify gauge green zone & hold insulated grip only"},
        ],
        "default_severity": "minor_kit",
        "minor_kit": {
            "mode": "minor_kit",
            "label": "Small Incipient Conveyor / Electrical Fire (CO2 / DCP Rated)",
            "badge": "ISOLATE POWER · EXTINGUISH WITH PASS",
            "summary": "Small contained incipient fire from bearing/belt friction, hydraulic spray, or electrical box short circuit with clear exit behind you. Trigger alarm, isolate power/conveyor if safe, and apply CO2/DCP — NEVER use water.",
            "can_handle_locally": True,
            "evacuation_distance": "2–3 m standoff · exit at back",
            "steps": [
                "Trigger nearest fire alarm call-point, keep a clear exit behind your back, and hit Conveyor E-Stop / local isolator only if dry and safe.",
                "Select a CO2 (black band) or Dry Chemical Powder (blue band) extinguisher — NEVER use red Water or cream Foam on electrical/oil flames.",
                "PULL: Break tamper seal and pull the metal safety pin straight out.",
                "AIM: Stand 2 m back and aim the discharge horn low at the base of the flame.",
                "SQUEEZE & SWEEP: Squeeze lever steadily and sweep side-to-side until flame is out; monitor for re-ignition and submit Emergency Response + Electrical/Fire Safety ticket.",
            ],
            "cta_label": "Log Emergency Response + Electrical/Fire Safety Ticket",
            "ticket": {
                "title": "Conveyor / Electrical Fire mitigated with CO2/DCP — Fire Watch & Inspection",
                "finding": "Incipient conveyor bearing/electrical fire isolated and extinguished using rated CO2/DCP PASS method per VSI-FIRE-SOP-01. Requires electrical isolation check, bearing inspection, and extinguisher refill.",
                "priority": "P1",
                "action_type": "hazard_report",
                "approver": "Emergency Response + Electrical/Fire Safety",
            },
        },
        "major_abrupt": {
            "mode": "major_abrupt",
            "label": "Spreading Conveyor Belt Fire / Heavy Smoke / HT Arcing",
            "badge": "SOUND ALARM · EVACUATE UPWIND · P1",
            "summary": "Fire spreading along conveyor belt or electrical gallery, dense smoke, or arcing HT switchgear. Do NOT fight solo — trigger fire alarm, isolate upstream power remotely if safe, and evacuate upwind.",
            "can_handle_locally": False,
            "evacuation_distance": "Evacuate upwind to Assembly Point",
            "steps": [
                "Break glass on the nearest Manual Fire Call Point (MCP) to sound the site siren.",
                "Pull conveyor Emergency Stop cord / remote breaker only from safe upwind dry ground — NEVER spray water.",
                "Evacuate all personnel immediately upwind to the designated Assembly Point and perform headcount.",
                "Submit a P1 Emergency Response + Electrical/Fire Safety ticket to Fire Tender & Plant Control Room.",
            ],
            "cta_label": "Raise P1 Emergency Response + Electrical/Fire Safety Ticket",
            "ticket": {
                "title": "URGENT P1: Spreading Conveyor / Electrical Fire — Fire Tender & Isolation Needed",
                "finding": "Spreading conveyor/electrical fire and heavy smoke observed beyond handheld extinguisher control. Alarm triggered and gallery evacuated upwind per VSI-FIRE-SOP-01.",
                "priority": "P1",
                "action_type": "stop_work",
                "approver": "Emergency Response + Electrical/Fire Safety",
            },
        },
        "story": {
            "persona_hint": "P07 · Ramesh / P24 · Suresh",
            "scenario_blurb": "Overheated drive motor sparks an incipient flame: apply CO2 PASS cleanly vs pull fire alarm and evacuate if spreading.",
            "prompt_minor": "There is a small electrical motor fire starting and I have a CO2 fire extinguisher. Show me how to use PASS step by step.",
            "prompt_major": "Heavy smoke and spreading flames are coming out of the MCC panel! What do I do?",
        },
    },
    "loto_isolation": {
        "hazard_id": "loto_isolation",
        "title": "Energy Isolation / LOTO (One Man One Lock)",
        "short_title": "LOTO Isolation",
        "subtitle": "MCC 6-Hole Lockout Hasp · Personal Red Padlock & 0V Check",
        "category": "CRM-03 · Hazardous Energy Isolation",
        "sop_id": "VSI-LOTO-SOP-01",
        "scene_3d_key": "loto_panel",
        "video_url": "/kb2/media/hazards/hazard_loto_isolation.mp4",
        "poster_url": "/kb2/media/hazards/hazard_loto_isolation.jpg",
        "blueprint_url": "/kb2/media/hazards/bp_loto_isolation.jpg",
        "accent_color": "#b91c1c",
        "kit_name": "Personal LOTO Lockout Kit (6-Hole Hasp + Red Padlock + Tag)",
        "kit_location": "MCC-3 LOTO Shadow Board · Panel 7 Entrance",
        "kit_items": [
            {"name": "6-Hole Insulated Lockout Hasp (SAP-4031105)", "purpose": "Allows up to 6 workers to lock the same isolator independently"},
            {"name": "Personal Red Padlock (SAP-4031101)", "purpose": "Unique key held ONLY by the worker — 1 lock per person on permit"},
            {"name": "Signed Personal Danger Tag", "purpose": "Identifies worker name, permit ID, and time locked"},
            {"name": "Voltage Presence Indicator (VPI)", "purpose": "Confirms 0 V zero-energy state before Authorized Electrical Person Try-Start"},
        ],
        "default_severity": "minor_kit",
        "minor_kit": {
            "mode": "minor_kit",
            "label": "Pre-Work LOTO Setup & Lock Verification",
            "badge": "VERIFY ONE MAN ONE LOCK",
            "summary": "Before touching Conveyor CV-12 drive, every fitter named on e-PTW must lock their own personal red padlock + danger tag onto the 6-hole hasp and witness 0V Try-Start.",
            "can_handle_locally": True,
            "evacuation_distance": "Stay clear of live busbars",
            "steps": [
                "Confirm Authorised Electrical Person (AEP) has switched MCC-3 Panel 7 isolator handle to OFF.",
                "Clip the 6-hole insulated lockout hasp cleanly through the isolator handle bracket.",
                "Lock YOUR personal red padlock with signed danger tag through an open hasp hole (1 lock per worker on permit).",
                "Verify the Voltage Presence Indicator reads 0 V and confirm AEP completes the Try-Start test.",
                "Keep your personal key in your pocket until your work is finished and tools are cleared.",
            ],
            "cta_label": "Confirm LOTO Verified on e-PTW",
            "ticket": {
                "title": "LOTO isolation setup verification — MCC-3 Panel 7 (ISO-CV12-MCC)",
                "finding": "Personal red padlocks and danger tags applied per One Man One Lock rule (VSI-LOTO-SOP-01). Ready for e-PTW supervisor sign-off.",
                "priority": "P2",
                "action_type": "maintenance_request",
                "approver": "P26 · HSE / e-PTW Authority",
            },
        },
        "major_abrupt": {
            "mode": "major_abrupt",
            "label": "LOTO Breach (Tag Without Lock / Missing Padlock)",
            "badge": "STOP WORK IMMEDIATELY · P1 BREACH",
            "summary": "Permit lists 3 workers but only 2 locks are on the hasp (tag hanging without padlock) or panel cover is open. STOP WORK immediately and alert HSE / e-PTW Authority.",
            "can_handle_locally": False,
            "evacuation_distance": "Clear all fitters off conveyor drive",
            "steps": [
                "IMMEDIATE STOP WORK: Call all maintenance fitters off Conveyor CV-12 immediately.",
                "NEVER start or resume work with a danger tag hanging without a personal padlock.",
                "NEVER remove or tamper with another worker's padlock.",
                "Raise a P1 LOTO Stop-Work Ticket so the missing fitter applies their own lock and HSE re-verifies the permit.",
            ],
            "cta_label": "Raise P1 LOTO Stop-Work Alert",
            "ticket": {
                "title": "URGENT P1 STOP WORK: LOTO breach — missing personal lock on ISO-CV12-MCC",
                "finding": "Only 2 personal padlocks found on MCC-3 Panel 7 lockout hasp for 3 workers on permit PTW-RAM-9123 (tag hung without lock). Work halted per VSI-LOTO-SOP-01.",
                "priority": "P1",
                "action_type": "stop_work",
                "approver": "P26 · HSE / e-PTW Authority",
            },
        },
        "story": {
            "persona_hint": "P24 · Suresh (LOTO Maintenance Fitter)",
            "scenario_blurb": "Three fitters assigned to CV-12 drive re-lagging: verify proper One Man One Lock setup vs halt work immediately on a missing lock breach.",
            "prompt_minor": "Show me how to properly apply the 6-hole lockout hasp and personal red padlock for LOTO isolation on MCC Panel 7.",
            "prompt_major": "Three workers are on the permit but I only see 2 padlocks and a tag hanging without a lock on the LOTO hasp! Is this a major breach?",
        },
    },
    "gas_leak": {
        "hazard_id": "gas_leak",
        "title": "Toxic Gas Exposure (H2S / SO2 / CO)",
        "short_title": "Toxic Gas Leak",
        "subtitle": "Personal 4-Gas Detector Alarm · Escape Respirator & Upwind Exit",
        "category": "CRM-17 · Toxic Gas & Atmospheric Hazards",
        "sop_id": "VSI-GAS-SOP-01",
        "scene_3d_key": "gas_leak",
        "video_url": "/kb2/media/hazards/hazard_gas_leak.mp4",
        "poster_url": "/kb2/media/hazards/hazard_gas_leak.jpg",
        "blueprint_url": "/kb2/media/hazards/bp_gas_leak.jpg",
        "accent_color": "#7c3aed",
        "kit_name": "Personal 4-Gas Detector + Emergency Escape Respirator",
        "kit_location": "Zone B Gas Safety Rack & Refuge Chamber Entry (25 m upwind)",
        "kit_items": [
            {"name": "Personal 4-Gas Detector (H2S / SO2 / CO / O2)", "purpose": "Continuous ppm readout with low (10 ppm) & high (20+ ppm) alarms"},
            {"name": "Emergency Escape Respirator & Cartridge", "purpose": "Immediate airway protection for self-evacuation out of low-level plume"},
            {"name": "Illuminated Wind Sock / Airflow Indicator", "purpose": "Determines exact crosswind → upwind escape direction"},
            {"name": "SCBA Breathing Set (Rescue Team Only)", "purpose": "Mandatory for any entry into high-level or oxygen-deficient zones"},
        ],
        "default_severity": "minor_kit",
        "minor_kit": {
            "mode": "minor_kit",
            "label": "Low-Level Gas Detector Alarm (10–25 ppm)",
            "badge": "DON ESCAPE MASK · MOVE UPWIND",
            "summary": "Personal 4-gas detector triggers low alarm. Read gas type/ppm, don escape respirator with seal check, check wind sock, and exit crosswind → upwind immediately.",
            "can_handle_locally": True,
            "evacuation_distance": "Move crosswind → upwind immediately",
            "steps": [
                "Stop work immediately and read which gas (H2S / SO2 / CO) and ppm reading triggered your 4-gas detector.",
                "Look at the nearest wind sock (or underground airflow) to locate the crosswind and upwind exit path.",
                "Don your personal escape respirator, tighten head straps, and perform a quick palm seal check.",
                "Walk briskly crosswind out of the plume, then upwind to the assembly point or refuge chamber.",
                "Report the alarm location and ppm reading to your Shift Supervisor so gas testing team investigates.",
            ],
            "cta_label": "Report Gas Detector Alarm & Location",
            "ticket": {
                "title": "Low-level toxic gas alarm (4-gas detector) — area cleared upwind",
                "finding": "Personal 4-gas detector low alarm triggered near process line. Escape respirator donned and crew exited crosswind/upwind per VSI-GAS-SOP-01. Gas testing required.",
                "priority": "P2",
                "action_type": "hazard_report",
                "approver": "P26 · HSE & Control Room",
            },
        },
        "major_abrupt": {
            "mode": "major_abrupt",
            "label": "High-Level Gas Leak / Pungent Plume / Collapsed Coworker",
            "badge": "TRIGGER SIREN · NO SOLO RESCUE · P1",
            "summary": "High-level toxic gas alarm (>20 ppm H2S/SO2) or incapacitated worker. NEVER enter without SCBA and buddy team — sound gas siren, evacuate upwind, and dispatch Rescue Team.",
            "can_handle_locally": False,
            "evacuation_distance": "Full zone evacuation upwind to Muster / Refuge",
            "steps": [
                "Activate the area Toxic Gas Evacuation Siren immediately.",
                "NO-GO: NEVER rush in to rescue an unconscious worker without SCBA and a trained rescue buddy team.",
                "Evacuate all personnel upwind to the Muster Point or Underground Refuge Chamber.",
                "Raise a P1 Gas Emergency Rescue Ticket immediately to Control Room & Emergency Rescue Squad.",
            ],
            "cta_label": "Raise P1 Toxic Gas Rescue Ticket",
            "ticket": {
                "title": "URGENT P1: High-level toxic gas leak (H2S/SO2) — SCBA Rescue Required",
                "finding": "High-level toxic gas alarm activated. Area siren triggered and personnel evacuating upwind per VSI-GAS-SOP-01. Immediate SCBA rescue squad & isolation needed.",
                "priority": "P1",
                "action_type": "stop_work",
                "approver": "P26 · Emergency Rescue Control & Mine Captain",
            },
        },
        "story": {
            "persona_hint": "P01 · Kishan / Smelter Operator",
            "scenario_blurb": "Personal 4-gas detector alarms near gas ducting: don escape respirator and exit upwind vs trigger full SCBA rescue on high-level leak.",
            "prompt_minor": "My 4-gas detector just started beeping at 12 ppm H2S. Show me how to check it, put on my escape respirator, and exit safely.",
            "prompt_major": "High-level toxic gas leak alarm is blaring and there is strong pungent H2S gas near the pipe rack! What should I do?",
        },
    },
    "working_at_height": {
        "hazard_id": "working_at_height",
        "title": "Working at Height & Fall Arrest (>1.8 m)",
        "short_title": "Working at Height",
        "subtitle": "Full-Body Harness · Double-Lanyard 100% Tie-Off & Edge Guard",
        "category": "CRM-02 · Fall from Height Prevention",
        "sop_id": "VSI-WAH-SOP-01",
        "scene_3d_key": "working_at_height",
        "video_url": "/kb2/media/hazards/hazard_working_at_height.mp4",
        "poster_url": "/kb2/media/hazards/hazard_working_at_height.jpg",
        "blueprint_url": "/kb2/media/hazards/bp_working_at_height.jpg",
        "accent_color": "#0284c7",
        "kit_name": "Full-Body Safety Harness + Energy-Absorbing Double Lanyard",
        "kit_location": "Concentrator Tool Crib · Height Safety Rack H-2",
        "kit_items": [
            {"name": "Full-Body Harness (IS 3521 / EN 361)", "purpose": "Distributes fall forces across thighs and shoulders via dorsal D-ring"},
            {"name": "Energy-Absorbing Double Lanyard + Scaffold Hooks", "purpose": "Enables continuous 100% tie-off while transitioning along lifeline"},
            {"name": "Overhead Rated Steel Lifeline / Anchor Point", "purpose": "Attach above shoulder height to minimise free-fall distance"},
            {"name": "Tool Lanyard & Drop-Zone Barricade Tape", "purpose": "Prevents dropped-object injuries to personnel walking below"},
        ],
        "default_severity": "minor_kit",
        "minor_kit": {
            "mode": "minor_kit",
            "label": "Elevated Maintenance Setup (Harness & 100% Tie-Off)",
            "badge": "INSPECT HARNESS · 100% TIE-OFF",
            "summary": "Before stepping onto elevated conveyor catwalk (>1.8 m), inspect full-body harness webbing/shock pack, clip double-lanyard above shoulder height, and barricade drop zone below.",
            "can_handle_locally": True,
            "evacuation_distance": "Barricade 3 m drop zone below",
            "steps": [
                "Inspect harness webbing for cuts, fraying, or burns, and verify the energy absorber pack is intact and undeployed.",
                "Don harness snugly (two-finger fit on leg straps) with dorsal D-ring centered between shoulder blades.",
                "Clip first double-lanyard scaffold hook onto a certified overhead anchor or lifeline above shoulder height.",
                "Maintain 100% tie-off when moving: lock the second hook to the next anchor before releasing the first.",
                "Attach tool lanyards and verify lower drop-zone barricade cones are in place.",
            ],
            "cta_label": "Log Pre-Work Height Check",
            "ticket": {
                "title": "Working at Height pre-work harness & lifeline inspection complete",
                "finding": "Full-body harness, double-lanyard 100% tie-off, and drop-zone barricade verified per VSI-WAH-SOP-01.",
                "priority": "P3",
                "action_type": "maintenance_request",
                "approver": "P05 · Plant Shift In-Charge",
            },
        },
        "major_abrupt": {
            "mode": "major_abrupt",
            "label": "Missing Guardrail / Unprotected Edge / Unharnessed Worker",
            "badge": "STOP WORK · BARRICADE EDGE · P1",
            "summary": "Missing catwalk handrail or unprotected fall edge (>1.8 m). Halt all work immediately, clear personnel from the drop zone below, erect a hard barrier, and raise a P1 Fall-Hazard ticket.",
            "can_handle_locally": False,
            "evacuation_distance": "3 m back from open edge + clear below",
            "steps": [
                "IMMEDIATE STOP WORK: Move everyone at least 3 metres back from the unprotected edge.",
                "Clear and barricade the lower floor drop zone so nobody walks underneath.",
                "NEVER lean over or step past a missing guardrail without 100% overhead lifeline tie-off.",
                "Raise a P1 Fall-Hazard Structural Repair Ticket to Shift In-Charge & HSE immediately.",
            ],
            "cta_label": "Raise P1 Fall-Hazard Stop-Work Ticket",
            "ticket": {
                "title": "URGENT P1 STOP WORK: Missing handrail / unprotected fall edge on elevated catwalk",
                "finding": "1.5 m section of elevated catwalk guardrail detached leaving unprotected fall edge >1.8 m. Zone halted and drop zone cleared per VSI-WAH-SOP-01.",
                "priority": "P1",
                "action_type": "stop_work",
                "approver": "P26 · HSE Authority & Structural Maintenance",
            },
        },
        "story": {
            "persona_hint": "P31 · Anil / P07 · Ramesh",
            "scenario_blurb": "Elevated conveyor catwalk >1.8 m: demonstrate 100% double-lanyard harness tie-off vs immediate stop-work when a handrail section is missing.",
            "prompt_minor": "I have to inspect an elevated conveyor catwalk above 2 metres. Show me how to wear the safety harness and clip the double lanyard for 100% tie-off.",
            "prompt_major": "A section of handrail is completely missing on the elevated conveyor walkway with an open fall edge! What should I do?",
        },
    },
    "jaw_crusher_ops": {
        "hazard_id": "jaw_crusher_ops",
        "title": "Primary Jaw Crusher (CR-04) & Feeder Conveyor",
        "short_title": "Jaw Crusher CR-04",
        "subtitle": "Daily Pre-Start Check · SCADA Pressure (45–65 bar) & E-Stop",
        "category": "Daily Mining Operations · Ore Crushing Circuit",
        "sop_id": "VSI-CRUSH-SOP-01",
        "scene_3d_key": "jaw_crusher",
        "video_url": "/kb2/media/hero_d1_conveyor_fault_idler.mp4",
        "poster_url": "/kb2/media/hazards/kit_photo_jaw_crusher.jpg",
        "blueprint_url": "/kb2/media/hazards/bp_jaw_crusher.jpg",
        "kit_photo_url": "/kb2/media/hazards/kit_photo_jaw_crusher.jpg",
        "youtube_id": "vhpn8oacjsk",
        "training_module_code": "VED-OPS-CR04",
        "training_title": "Vedanta Operations Training · Primary Jaw Crusher CR-04 Safety Inspection & Startup",
        "training_duration": "0:47",
        "accent_color": "#005298",
        "kit_name": "Primary Jaw Crusher CR-04 Control Console & Safety Kit",
        "kit_location": "Primary Crusher Deck Level 2 · MCC Panel P-04 & Operator Cabin",
        "kit_items": [
            {"name": "SCADA HMI & Hydraulic Pressure Gauge (45–65 bar)", "purpose": "Verify lubrication pressure is inside the green band before start"},
            {"name": "Red Emergency Stop Mushroom & Pull-Cord", "purpose": "Instant zero-power trip along crusher deck and feeder CV-12"},
            {"name": "Yellow Pinch-Point & Flywheel Guards", "purpose": "Must be bolted closed before energizing crusher drive motor"},
            {"name": "Pre-Start Warning Siren & Start Sequence Panel", "purpose": "10-second horn alert, then start CV-12 → CR-04 → Feeder in order"},
        ],
        "default_severity": "minor_kit",
        "minor_kit": {
            "mode": "minor_kit",
            "label": "Daily Pre-Start Inspection & Safe Startup Sequence",
            "badge": "DAILY OPS · PRE-START GUIDE",
            "summary": "Routine shift pre-start check for Primary Jaw Crusher CR-04 and Feeder Conveyor CV-12. Verify PPE, bolted yellow guards, 45–65 bar hydraulic gauge, and 10-second horn before starting.",
            "can_handle_locally": True,
            "evacuation_distance": "Clear crusher hopper & belt guards",
            "steps": [
                "Confirm mandatory PPE: hard hat, hi-vis vest, safety glasses, steel-toe boots, ear muffs, and cut-resistant gloves.",
                "Walk 360° around Jaw Crusher CR-04 & CV-12: verify all yellow pinch-point guards are bolted, no hydraulic oil leaks, and jaw chamber is clear.",
                "Check MCC Panel P-04 SCADA display: confirm hydraulic lubrication pressure reads 45–65 bar (green zone) and zero LOTO locks remain.",
                "Sound the 10-second pre-start warning horn, wait for all-clear, then start Discharge Conveyor CV-12 → Jaw Crusher CR-04 → Vibrating Feeder.",
            ],
            "cta_label": "Log Shift Pre-Start Check Complete",
            "ticket": {
                "title": "Shift pre-start inspection complete — Primary Jaw Crusher CR-04",
                "finding": "360° walkaround, yellow guarding, hydraulic lubrication pressure (54 bar), and E-Stop pull-cord verified per VSI-CRUSH-SOP-01.",
                "priority": "P3",
                "action_type": "maintenance_request",
                "approver": "P05 · Plant Shift In-Charge",
            },
        },
        "major_abrupt": {
            "mode": "major_abrupt",
            "label": "Jaw Jam / Abnormal Grinding / Guard Removed",
            "badge": "HIT E-STOP · DO NOT REACH IN · P1",
            "summary": "Bridged boulder jam, abnormal bearing grinding, or missing belt guard on Jaw Crusher CR-04. Hit red E-Stop immediately, apply full LOTO, and escalate to Shift Supervisor.",
            "can_handle_locally": False,
            "evacuation_distance": "Clear hopper deck · Lock out MCC P-04",
            "steps": [
                "Press the red Emergency Stop mushroom button immediately (or pull the conveyor trip cord).",
                "NO-GO: NEVER climb onto or reach into the Jaw Crusher hopper to clear a jammed boulder while energized.",
                "Apply full One-Man-One-Lock LOTO at MCC Panel P-04 and verify 0 V before maintenance approaches.",
                "Raise a P1 Mechanical / Safety Stop Ticket to Shift In-Charge & Maintenance Team.",
            ],
            "cta_label": "Raise P1 Crusher E-Stop & Maintenance Ticket",
            "ticket": {
                "title": "URGENT P1: Primary Jaw Crusher CR-04 E-Stop triggered — jam / abnormal fault",
                "finding": "Emergency Stop activated on Jaw Crusher CR-04 due to abnormal fault / jaw bridging. Area cleared for LOTO per VSI-CRUSH-SOP-01.",
                "priority": "P1",
                "action_type": "stop_work",
                "approver": "P05 · Plant Shift In-Charge & Mechanical Maintenance",
            },
        },
        "story": {
            "persona_hint": "P07 · Ramesh (New Shift Operator)",
            "scenario_blurb": "Day-1 mining operator learns how Primary Jaw Crusher CR-04 works, checks hydraulic pressure & guards, and runs the safe startup sequence.",
            "prompt_minor": "I am new on Shift A at the crusher deck. What is this Primary Jaw Crusher CR-04 machine, and how do I safely inspect and start it step by step?",
            "prompt_major": "Jaw Crusher CR-04 just jammed with a large boulder and is making heavy grinding noise! What should I do?",
        },
    },
    "ppe_safety_gear": {
        "hazard_id": "ppe_safety_gear",
        "title": "Mandatory Mining Safety Gear (PPE Donning & Fit Check)",
        "short_title": "Safety Gear (PPE)",
        "subtitle": "Hard Hat + Chinstrap · Goggles · Ear Muffs · Hi-Vis Vest · Gloves · Steel-Toe Boots",
        "category": "Day-1 Onboarding · Mandatory Plant PPE (VSI-PPE-SOP-01)",
        "sop_id": "VSI-PPE-SOP-01",
        "scene_3d_key": "ppe_safety_gear",
        "video_url": "/kb2/media/hazards/hazard_ppe_safety_gear.mp4",
        "poster_url": "/kb2/media/hazards/hazard_ppe_safety_gear.jpg",
        "blueprint_url": "/kb2/media/hazards/bp_ppe_safety_gear.jpg",
        "kit_photo_url": "/kb2/media/hazards/kit_photo_ppe_safety_gear.jpg",
        "youtube_id": "DLsAQx39OpU",
        "training_module_code": "VED-PPE-001",
        "training_title": "Vedanta Safety Onboarding · Mandatory Mining PPE Donning & Pre-Shift Fit Check",
        "training_duration": "1:08",
        "accent_color": "#059669",
        "kit_name": "6-Point Mandatory Mining Shift PPE Kit",
        "kit_location": "Shift Change-Room PPE Locker & Safety Stores Kiosk · Gate 2",
        "kit_items": [
            {"name": "Yellow Hard Hat + 4-Point Chinstrap", "purpose": "Level fit, rear ratchet snug, chinstrap buckled firmly (2-finger tension check)"},
            {"name": "Anti-Fog Safety Goggles & N95 Respirator", "purpose": "Flush eye seal against dust/chips; mold metal nose clip and check breath seal"},
            {"name": "NRR-32 Ear Muffs / Rolled Foam Ear Plugs", "purpose": "Full seal around ears in >85 dB crusher and conveyor zones"},
            {"name": "Fluorescent Hi-Vis Reflective Vest", "purpose": "Zip completely closed so loose edges never snag on moving conveyors"},
            {"name": "Cut-Resistant Nitrile Gloves & Steel-Toe Boots", "purpose": "Snug dry cuffs for tool grip; boots laced tight to top eyelet with tucked laces"},
        ],
        "default_severity": "minor_kit",
        "minor_kit": {
            "mode": "minor_kit",
            "label": "Head-to-Toe PPE Donning & Pre-Shift Fit Check",
            "badge": "PRE-SHIFT PPE FIT CHECK",
            "summary": "Before entering the crusher deck or plant floor, inspect and properly wear all 6 mandatory PPE items head-to-toe, then complete a 10-second buddy check.",
            "can_handle_locally": True,
            "evacuation_distance": "Safe Entry Line · Gate 2 PPE Check",
            "steps": [
                "HEAD: Inspect yellow hard hat shell for cracks, tighten rear ratchet dial snugly, and buckle the 4-point chinstrap under your chin.",
                "EYES & BREATHING: Seat anti-fog safety goggles flush on your face; in dusty crusher zones wear an N95 respirator and press the nose clip for a tight breath seal.",
                "HEARING: Roll foam ear plugs tight (pull ear up & back, hold 20s) OR adjust NRR-32 ear muffs cleanly over both ears with zero gaps.",
                "TORSO & HANDS: Zip the fluorescent hi-vis reflective vest completely shut (no loose flaps near belts) and pull on dry cut-resistant gloves.",
                "FEET & BUDDY CHECK: Lace steel-toe mining boots tightly with laces tucked in, and do a 10-second head-to-toe buddy check before crossing the yellow line.",
            ],
            "cta_label": "Log Pre-Shift PPE Verification",
            "ticket": {
                "title": "Shift A pre-shift PPE inspection verified",
                "finding": "All 6 mandatory PPE items inspected and fitted per VSI-PPE-SOP-01 prior to entering crusher deck.",
                "priority": "P3",
                "action_type": "maintenance_request",
                "approver": "P26 · Area Supervisor / HSE",
            },
        },
        "major_abrupt": {
            "mode": "major_abrupt",
            "label": "Missing / Damaged PPE — Do Not Enter Plant Zone",
            "badge": "NO-GO · REPLACE DEFECTIVE PPE",
            "summary": "Cracked hard hat, broken chinstrap, missing safety goggles, or torn PPE detected. NO-GO per VSI-PPE-SOP-01 — stay outside the yellow safety line and request immediate Safety Stores replacement.",
            "can_handle_locally": False,
            "evacuation_distance": "Hold outside yellow safety line",
            "steps": [
                "NO-GO: Do NOT step onto the crusher deck or conveyor walkway with missing or damaged PPE.",
                "Tag the defective item (cracked shell, scratched lens, torn glove) so no one else reuses it.",
                "Submit an immediate PPE Replacement Request to the Shift Supervisor / Safety Stores Kiosk.",
                "Re-verify full 6-point fit check once replacement PPE is issued.",
            ],
            "cta_label": "Request Immediate PPE Replacement",
            "ticket": {
                "title": "PPE Replacement Needed — Defective / Missing Shift Safety Gear",
                "finding": "Worker held outside plant zone per VSI-PPE-SOP-01 due to damaged or missing mandatory PPE item. Immediate issue required from Safety Stores.",
                "priority": "P2",
                "action_type": "hazard_report",
                "approver": "P26 · Area Supervisor & Safety Stores",
            },
        },
        "story": {
            "persona_hint": "P07 · Ramesh (Day-1 Worker Onboarding)",
            "scenario_blurb": "New shift worker checks mandatory mining safety gear and learns step by step how to wear and fit-check every PPE item properly.",
            "prompt_minor": "Hi Vi, today is my first shift on the crusher deck. What mandatory safety gear do I need and how should I wear each PPE item properly?",
            "prompt_major": "My hard hat shell has a crack and my chinstrap buckle is broken before shift start! Can I still enter the crusher deck?",
        },
    },
    "caustic_acid_spill": {
        "hazard_id": "caustic_acid_spill",
        "title": "Caustic / Acid Chemical Spill",
        "short_title": "Caustic / Acid Spill",
        "subtitle": "Valve/Gasket Leak · Pump Seal Failure · Tank Overfill → Chemical PPE & Drain Block",
        "category": "CRM-16 · EHS Spill + Mechanical/Piping Maintenance",
        "sop_id": "VSI-CHEM-SOP-01",
        "scene_3d_key": "caustic_acid_spill",
        "video_url": "/kb2/media/hazards/hazard_caustic_acid_spill.mp4",
        "poster_url": "/kb2/media/hazards/hazard_caustic_acid_spill.jpg",
        "blueprint_url": "/kb2/media/hazards/bp_caustic_acid_spill.jpg",
        "kit_photo_url": "/kb2/media/hazards/kit_photo_caustic_acid_spill.jpg",
        "youtube_id": "p8JlKjQq2ko",
        "training_module_code": "VED-CHEM-004",
        "training_title": "Vedanta EHS Training Library · Caustic / Acid Spill Containment & Chemical PPE",
        "training_duration": "3:47",
        "accent_color": "#eab308",
        "kit_name": "Chemical / Acid-Caustic Spill Kit + Full Chemical Splash PPE",
        "kit_location": "Refinery Pump Bay B · Chemical Spill Station & Safety Shower #3",
        "kit_items": [
            {"name": "Tyvek Chemical Splash Suit, Face Shield & Nitrile Gloves", "purpose": "Mandatory chemical PPE before approaching any caustic/acid leak"},
            {"name": "Chemical-Resistant Absorbent Boom Socks", "purpose": "Block plant floor drain gratings FIRST, then encircle the leak"},
            {"name": "Chemical Neutralizer / Hazmat Absorbent Pads", "purpose": "Soak and neutralize puddle outside-in (never flush into drains)"},
            {"name": "Emergency Eyewash & Safety Shower Station", "purpose": "Confirm unobstructed 15-minute flush station before response"},
        ],
        "default_severity": "minor_kit",
        "minor_kit": {
            "mode": "minor_kit",
            "label": "Contained Valve/Gasket or Pump Seal Drip (Chemical Kit Available)",
            "badge": "ISOLATE SOURCE · BLOCK DRAINS · CHEMICAL PPE",
            "summary": "Corrosive caustic/acid leaking from pump seal or flange gasket. Stay upwind, don full chemical splash PPE, verify safety shower, isolate upstream valve if safe, and block floor drains with chemical absorbent booms.",
            "can_handle_locally": True,
            "evacuation_distance": "5 m upwind perimeter",
            "steps": [
                "Step back upwind, barricade the leak zone with cones/tape, and verify the nearest Emergency Eyewash & Safety Shower is clear.",
                "Put on full chemical splash PPE: Tyvek suit, full face shield, chemical goggles, and heavy nitrile/neoprene gloves.",
                "Isolate the upstream pump/valve source ONLY if reachable from dry upwind ground without crossing the spill.",
                "Block floor drain grates FIRST using chemical-resistant absorbent booms, then encircle the puddle and lay neutralizer pads outside-in.",
                "Bag saturated pads into the hazmat drum and submit an EHS Spill + Mechanical/Piping Maintenance ticket for gasket/seal repair.",
            ],
            "cta_label": "Submit EHS Spill + Mechanical/Piping Maintenance Ticket",
            "ticket": {
                "title": "Caustic / Acid Spill from Pump Flange Gasket — Drain Protected & Repair Needed",
                "finding": "Caustic/acid leak from pump flange/seal contained with chemical absorbent booms blocking floor drain per VSI-CHEM-SOP-01. Needs Mechanical/Piping gasket replacement and EHS verification.",
                "priority": "P1",
                "action_type": "hazard_report",
                "approver": "EHS Spill + Mechanical/Piping Maintenance",
            },
        },
        "major_abrupt": {
            "mode": "major_abrupt",
            "label": "Tank Overfill / Pressurized Acid Spray / Heavy Fumes",
            "badge": "EVACUATE UPWIND · EHS HAZMAT · P1",
            "summary": "Major caustic/acid tank overfill or pressurized spraying flange with heavy corrosive fumes. Do NOT approach — evacuate upwind immediately, isolate remotely, and dispatch EHS Hazmat + Piping Maintenance.",
            "can_handle_locally": False,
            "evacuation_distance": "15 m+ upwind evacuation",
            "steps": [
                "Sound the chemical spill alarm and evacuate all personnel at least 15 m upwind immediately.",
                "Do NOT wash strong acid/caustic into storm drains or attempt unsuited valve closure.",
                "Trigger remote pump/tank ESD from Control Room if available and confirm eyewash/shower readiness.",
                "Raise a P1 EHS Spill + Mechanical/Piping Maintenance emergency ticket immediately.",
            ],
            "cta_label": "Raise P1 EHS Spill + Mechanical/Piping Emergency Ticket",
            "ticket": {
                "title": "URGENT P1: Major Caustic / Acid Tank Overfill or Spraying Flange Leak",
                "finding": "Uncontrolled corrosive caustic/acid spill with fuming vapor. Zone evacuated upwind per VSI-CHEM-SOP-01. Immediate EHS Hazmat and Mechanical/Piping isolation required.",
                "priority": "P1",
                "action_type": "stop_work",
                "approver": "EHS Spill + Mechanical/Piping Maintenance",
            },
        },
        "story": {
            "persona_hint": "P07 · Ramesh (Refinery Pump Bay)",
            "scenario_blurb": "Pump flange gasket leaking foaming caustic/acid liquid toward a floor drain — wear chemical PPE, isolate safely, block drain, and dispatch EHS + Piping.",
            "prompt_minor": "There is a caustic acid spill leaking from a pump flange gasket toward the floor drain! What should I do?",
            "prompt_major": "The caustic storage tank is overfilling rapidly with heavy chemical fumes! What should I do right now?",
        },
    },
    "molten_metal_spill": {
        "hazard_id": "molten_metal_spill",
        "title": "Molten Metal Spill (Casthouse / Smelter)",
        "short_title": "Molten Metal Spill",
        "subtitle": "Tapping Fault · Crucible/Ladle Leak · Furnace Overflow → CLEAR ZONE · ZERO WATER",
        "category": "CRM-07 · Casthouse/Smelter Emergency + Furnace Repair",
        "sop_id": "VSI-MOLTEN-SOP-01",
        "scene_3d_key": "molten_metal_spill",
        "video_url": "/kb2/media/hazards/hazard_molten_metal_spill.mp4",
        "poster_url": "/kb2/media/hazards/hazard_molten_metal_spill.jpg",
        "blueprint_url": "/kb2/media/hazards/bp_molten_metal_spill.jpg",
        "kit_photo_url": "/kb2/media/hazards/kit_photo_molten_metal_spill.jpg",
        "youtube_id": "LDh75Nv2_MA",
        "training_module_code": "VED-SMELT-002",
        "training_title": "Vedanta Casthouse Safety · Molten Metal Spill & Zero-Water Explosion Prevention",
        "training_duration": "1:16",
        "accent_color": "#ea580c",
        "kit_name": "Casthouse Dry Refractory Sand Bin & Aluminized Heat PPE",
        "kit_location": "Casthouse Bay 2 · Furnace Tapping Floor Safe Barrier & Sand Station",
        "kit_items": [
            {"name": "STRICT ZERO-WATER BAN", "purpose": "Water flashes to steam beneath molten metal causing a catastrophic explosion"},
            {"name": "Overhead Crane & Transfer Emergency Stop", "purpose": "Immediately freeze all EOT cranes, forklifts, and crucible transfers"},
            {"name": "Bone-Dry Refractory Sand / Dry Lime Bin", "purpose": "Emergency crew builds dry containment berm ONLY (never wet sand)"},
            {"name": "Aluminized Radiant-Heat Suit & Gold Visor", "purpose": "Required for trained Casthouse Emergency Responders only"},
        ],
        "default_severity": "major_abrupt",
        "minor_kit": {
            "mode": "minor_kit",
            "label": "Contained Launder Drip on Dry Refractory Floor",
            "badge": "STOP TRANSFER · ZERO WATER · DRY SAND ONLY",
            "summary": "Small molten metal drip/overflow from tapping launder onto dry refractory floor. Clear non-essential crew 15 m+, stop tapping/cranes, NEVER use water, alert Casthouse Control Room, and let aluminized crew berm with dry sand.",
            "can_handle_locally": False,
            "evacuation_distance": "15 m+ safe barrier line",
            "steps": [
                "CRITICAL NO-GO: NEVER apply water, wet sand, or foam — instant steam explosion risk!",
                "Clear all personnel behind the 15 m yellow safe barrier line and sound the Casthouse alarm.",
                "Stop furnace tapping, close the launder gate remotely if safe, and HALT all overhead cranes.",
                "Alert Casthouse Control Room so aluminized emergency crew can contain with bone-dry refractory sand only.",
                "Submit a Casthouse/Smelter Emergency + Furnace Repair ticket for refractory/ladle inspection.",
            ],
            "cta_label": "Submit Casthouse/Smelter Emergency + Furnace Repair Ticket",
            "ticket": {
                "title": "Molten Metal Spill / Tapping Fault — Casthouse Cleared & Furnace Repair Needed",
                "finding": "Molten metal spill from tapping launder/crucible onto dry casthouse floor. Zone cleared 15 m+, cranes stopped, zero-water protocol enforced per VSI-MOLTEN-SOP-01.",
                "priority": "P1",
                "action_type": "stop_work",
                "approver": "Casthouse/Smelter Emergency + Furnace Repair",
            },
        },
        "major_abrupt": {
            "mode": "major_abrupt",
            "label": "Active Crucible / Ladle Leak or Furnace Overflow",
            "badge": "CLEAR ZONE 15M+ · STOP CRANES · ZERO WATER · P1",
            "summary": "Active molten metal runout from tapping fault, crucible/ladle leak, or furnace overflow. Evacuate casthouse immediately, halt all cranes & transfers, alert Control Room, and strictly forbid water.",
            "can_handle_locally": False,
            "evacuation_distance": "15 m+ full casthouse evacuation",
            "steps": [
                "CRITICAL NO-GO: ZERO WATER, ZERO FOAM, ZERO WET TOOLS — violent steam explosion hazard!",
                "Sound Casthouse Emergency Siren and clear all workers at least 15 m behind the safe barrier immediately.",
                "Halt all overhead EOT cranes, forklifts, and crucible/furnace tapping transfers at once.",
                "Alert Casthouse Control Room immediately to dispatch aluminized emergency responders with bone-dry refractory sand.",
                "Submit a P1 Casthouse/Smelter Emergency + Furnace Repair ticket for furnace/crucible shutdown & repair.",
            ],
            "cta_label": "Raise P1 Casthouse/Smelter Emergency + Furnace Repair Ticket",
            "ticket": {
                "title": "URGENT P1: Molten Metal Spill in Casthouse — Cranes Stopped & Emergency Dispatch",
                "finding": "Active molten metal spill from furnace tapping / crucible leak. Casthouse cleared 15 m+, overhead cranes halted, strict zero-water ban enforced per VSI-MOLTEN-SOP-01.",
                "priority": "P1",
                "action_type": "stop_work",
                "approver": "Casthouse/Smelter Emergency + Furnace Repair",
            },
        },
        "story": {
            "persona_hint": "P07 · Ramesh (Smelter Casthouse Floor)",
            "scenario_blurb": "Molten metal overflowing from a tapping launder onto the casthouse floor — clear zone, halt cranes, zero-water ban, and dispatch Casthouse Emergency + Furnace Repair.",
            "prompt_minor": "Molten metal is spilling from the furnace tapping spout onto the casthouse floor! What should I do?",
            "prompt_major": "The crucible ladle is leaking molten metal across the casthouse floor! Should I spray water to cool it?",
        },
    },
    "pit_ramp_flooding": {
        "hazard_id": "pit_ramp_flooding",
        "title": "Pit / Ramp Flooding & Mine Dewatering",
        "short_title": "Pit / Ramp Flooding",
        "subtitle": "Heavy Rain · Sump Overflow · Water Inflow → Halt Traffic · Move High · Start Pumps",
        "category": "CRM-10 · Mine Ops / Dewatering & Slope Inspection",
        "sop_id": "VSI-FLOOD-SOP-01",
        "scene_3d_key": "pit_ramp_flooding",
        "video_url": "/kb2/media/hazards/hazard_pit_ramp_flooding.mp4",
        "poster_url": "/kb2/media/hazards/hazard_pit_ramp_flooding.jpg",
        "blueprint_url": "/kb2/media/hazards/bp_pit_ramp_flooding.jpg",
        "kit_photo_url": "/kb2/media/hazards/kit_photo_pit_ramp_flooding.jpg",
        "youtube_id": "",
        "training_module_code": "VED-MINE-011",
        "training_title": "Vedanta Mine Operations · Ramp Flooding, High-Ground Evacuation & Dewatering Pumps",
        "training_duration": "0:08",
        "accent_color": "#0284c7",
        "kit_name": "Mine Dewatering Submersible Pump & Ramp Closure Barricade Kit",
        "kit_location": "Pit North Ramp Upper Bench · Dewatering Skid #2 & Traffic Post",
        "kit_items": [
            {"name": "Reflective Ramp-Closed Barricade & Mine Radio", "purpose": "Halt all haul trucks and light vehicles at dry upper ground immediately"},
            {"name": "Elevated Upper-Bench Assembly Point", "purpose": "Relocate crew, haul trucks, and electrical skids out of flood path"},
            {"name": "High-Capacity Submersible Dewatering Pump + Lay-Flat Hose", "purpose": "Pump overflowing pit sump water safely away from active slopes"},
            {"name": "Slope Stability Inspection Checklist", "purpose": "Watch wet highwalls for tension cracks or slumping before reopening"},
        ],
        "default_severity": "minor_kit",
        "minor_kit": {
            "mode": "minor_kit",
            "label": "Flooded Haul Ramp / Sump Overflow (Dewatering Required)",
            "badge": "HALT TRAFFIC · MOVE TO HIGH GROUND · START PUMPS",
            "summary": "Heavy rain and sump overflow flooding the mine haul ramp. Halt all ramp traffic immediately, relocate crew and equipment to safe upper bench elevation, start dewatering pumps, and request slope inspection.",
            "can_handle_locally": True,
            "evacuation_distance": "Safe upper bench elevation",
            "steps": [
                "Halt ALL haul truck and light-vehicle traffic on the flooded ramp via mine radio and barricade at dry top of ramp.",
                "Move all crew, mobile machines, and electrical junction skids up to safe elevated bench ground.",
                "Watch wet bench slopes and highwall toes for tension cracks or slumping — stay clear of undercut edges.",
                "Verify cable insulation, start standby high-capacity dewatering submersible pumps, and check clear discharge routing.",
                "Submit a Mine Ops / Dewatering & Slope Inspection ticket for Geotechnical clearance before reopening the ramp.",
            ],
            "cta_label": "Submit Mine Ops / Dewatering & Slope Inspection Ticket",
            "ticket": {
                "title": "Pit / Haul Ramp Flooding & Sump Overflow — Traffic Halted & Dewatering Needed",
                "finding": "Heavy monsoon inflow flooded North Pit haul ramp and overflowed sump. Traffic halted, crew/equipment moved to upper bench, dewatering started per VSI-FLOOD-SOP-01. Needs Geotechnical slope check.",
                "priority": "P1",
                "action_type": "hazard_report",
                "approver": "Mine Ops / Dewatering & Slope Inspection",
            },
        },
        "major_abrupt": {
            "mode": "major_abrupt",
            "label": "Rapid Underground Inrush / Slope Slump / Submerged Sump",
            "badge": "EVACUATE PIT IMMEDIATELY · P1 EMERGENCY",
            "summary": "Sudden underground water inflow, severe ramp washout, or visible highwall slope cracks. Evacuate all personnel out of the pit immediately and alert Mine Ops Control Room.",
            "can_handle_locally": False,
            "evacuation_distance": "Full pit evacuation to surface rim",
            "steps": [
                "Sound the Pit Evacuation broadcast on all mine radio channels — halt every haul truck immediately.",
                "Evacuate all personnel out of the pit and underground headings to high surface assembly ground.",
                "Do NOT approach cracked highwall slopes or submerged electrical pump panels.",
                "Raise a P1 Mine Ops / Dewatering & Slope Inspection emergency ticket immediately.",
            ],
            "cta_label": "Raise P1 Mine Ops / Dewatering & Slope Emergency Ticket",
            "ticket": {
                "title": "URGENT P1: Severe Pit / Ramp Flooding & Slope Instability Risk",
                "finding": "Rapid water inflow and ramp washout with slope hazard. All ramp traffic halted and crew evacuated to high ground per VSI-FLOOD-SOP-01.",
                "priority": "P1",
                "action_type": "stop_work",
                "approver": "Mine Ops / Dewatering & Slope Inspection",
            },
        },
        "story": {
            "persona_hint": "P07 · Ramesh (Open-Pit Haul Ramp)",
            "scenario_blurb": "Heavy rain overflowing the mine sump across the haul road ramp — halt haul trucks, move crew to upper bench, start dewatering pumps, and request slope inspection.",
            "prompt_minor": "Heavy rain is flooding the mine haul ramp and overflowing the sump! What steps should I take?",
            "prompt_major": "Water is surging fast down the flooded pit ramp and I see cracks on the wet bench slope! What do I do?",
        },
    },
    "overhead_jib_crane": {
        "hazard_id": "overhead_jib_crane",
        "title": "Mine Workshop Jib Hoist Crane (JC-02) & 6-Button Pendant",
        "short_title": "Jib Hoist Crane",
        "subtitle": "2.0T SWL I-Beam Jib · Forged Latch Hook · 6-Button Pendant",
        "category": "Lifting Equipment · Mine Maintenance Workshop",
        "sop_id": "VSI-CRANE-SOP-01",
        "scene_3d_key": "overhead_jib_crane",
        "video_url": "/kb2/media/hazards/hazard_overhead_jib_crane.mp4",
        "poster_url": "/kb2/media/hazards/kit_photo_overhead_jib_crane.jpg",
        "blueprint_url": "/kb2/media/hazards/bp_overhead_jib_crane.jpg",
        "kit_photo_url": "/kb2/media/hazards/kit_photo_overhead_jib_crane.jpg",
        "training_module_code": "VED-OPS-JC02",
        "training_title": "Vedanta Rigging & Crane Training · Workshop Jib Hoist JC-02 Pendant Controls",
        "training_duration": "1:15",
        "accent_color": "#ca8a04",
        "kit_name": "2.0-Tonne Pillar Jib Crane JC-02, Rigging Slings & Tag Line Kit",
        "kit_location": "Crusher Maintenance Bay · Pillar B-4 & Rigging Locker",
        "kit_items": [
          {"name": "Yellow 6-Button Hoist Pendant", "purpose": "Twist Red E-Stop clockwise to release, press Green Enable/Buzzer, then use Up/Down/Trolley"},
          {"name": "Forged Alloy Hook + Spring Latch", "purpose": "Verify latch closes fully over sling shackle before tensioning chain"},
          {"name": "3m Exclusion Cones & Tag Line", "purpose": "Keep crew 3 m clear of swing arc and guide crusher liner plates hands-free"},
        ],
        "default_severity": "minor_kit",
        "minor_kit": {
            "mode": "minor_kit",
            "label": "Pre-Lift Rigging Inspection & 6-Button Pendant Sequence",
            "badge": "DAILY OPS · LIFTING GUIDE",
            "summary": "Safe lifting procedure for lifting crusher liner plates and spare components using Jib Hoist Crane JC-02. Verify hook latch, clear 3m swing arc with tag line, release Pendant Red E-Stop, and test-lift at 15 cm.",
            "can_handle_locally": True,
            "evacuation_distance": "3 m clear exclusion zone around swing arc",
            "steps": [
                "Inspect overhead I-beam trolley, load chain, shackles, and confirm spring safety latch closes cleanly over the hook.",
                "Set 3m exclusion cones around the crane swing arc and attach a non-conductive tag line (NEVER guide loads directly by hand).",
                "Twist the Red Emergency Stop mushroom clockwise on the yellow 6-button pendant, then press Green Enable/Buzzer to alert bay crew.",
                "Press Up (▲) gently to lift 15 cm and hold for 3 seconds to confirm brake hold before slewing load cleanly to rest.",
            ],
            "cta_label": "Log Pre-Lift Crane Inspection Complete",
            "ticket": {
                "title": "Pre-lift rigging & pendant check complete — Jib Crane JC-02",
                "finding": "Hook latch, load chain, 3m exclusion cones, and 6-button pendant E-Stop verified per VSI-CRANE-SOP-01.",
                "priority": "P3",
                "action_type": "maintenance_request",
                "approver": "P05 · Plant Shift In-Charge",
            },
        },
        "major_abrupt": {
            "mode": "major_abrupt",
            "label": "Damaged Hook Latch / Chain Bind / Pendant E-Stop Fault",
            "badge": "DO NOT LIFT · TAG OUT · P1",
            "summary": "Bent hook safety latch, twisted load chain, or faulty pendant E-Stop on Crane JC-02. Set load gently or press Red Pendant E-Stop immediately, barricade drop zone, and lock out crane power.",
            "can_handle_locally": False,
            "evacuation_distance": "Clear 5 m around suspended load immediately",
            "steps": [
                "Press the Pendant Red Emergency Stop mushroom immediately if swinging uncontrollably or chain binds.",
                "NO-GO: NEVER walk under a suspended load or attempt manual chain freeing by hand.",
                "Barricade the load shadow with hazard cones and isolate crane wall isolator with LOTO padlock.",
                "Raise a P1 Lifting Gear Out-of-Service Ticket to Maintenance & Shift Supervisor.",
            ],
            "cta_label": "Raise P1 Crane Lockout Ticket",
            "ticket": {
                "title": "URGENT P1 STOP WORK: Jib Hoist Crane JC-02 rigging/pendant fault",
                "finding": "Crane JC-02 tagged out due to rigging/pendant safety defect; drop zone barricaded per VSI-CRANE-SOP-01.",
                "priority": "P1",
                "action_type": "stop_work",
                "approver": "P05 · Plant Shift In-Charge & Rigging Lead",
            },
        },
        "story": {
            "persona_hint": "P07 · Ramesh (Workshop Bay)",
            "scenario_blurb": "Worker needs to lift a crusher liner plate using Workshop Jib Crane JC-02 and asks which pendant buttons to press.",
            "prompt_minor": "How do I use the workshop jib hoist crane JC-02 and which buttons on the pendant do I press to lift safely?",
            "prompt_major": "The jib crane hook latch is bent open and the chain clicked under load! What do I do?",
        },
    },
    "hydraulic_torque_wrench": {
        "hazard_id": "hydraulic_torque_wrench",
        "title": "Digital Hydraulic Torque Wrench (TW-85) & Flange Bolting",
        "short_title": "Hydraulic Torque Wrench",
        "subtitle": "850 Nm Digital Readout · Splined Reaction Arm · 700-bar Couplers",
        "category": "Handheld Mining Power Tool · Crusher & Piping Maintenance",
        "sop_id": "VSI-TORQUE-SOP-01",
        "scene_3d_key": "hydraulic_torque_wrench",
        "video_url": "/kb2/media/hazards/hazard_hydraulic_torque_wrench.mp4",
        "poster_url": "/kb2/media/hazards/kit_photo_hydraulic_torque_wrench.jpg",
        "blueprint_url": "/kb2/media/hazards/bp_hydraulic_torque_wrench.jpg",
        "kit_photo_url": "/kb2/media/hazards/kit_photo_hydraulic_torque_wrench.jpg",
        "training_module_code": "VED-OPS-TW85",
        "training_title": "Vedanta Tool Safety · Digital Hydraulic Torque Wrench TW-85 Pinch-Point & Bolting",
        "training_duration": "1:02",
        "accent_color": "#0284c7",
        "kit_name": "Digital Hydraulic Torque Wrench TW-85 & Twin-Line Pump Kit",
        "kit_location": "Crusher Maintenance Tool Crib · Drawer M-4",
        "kit_items": [
          {"name": "Digital OLED Display & Set Buttons", "purpose": "Verify target 850 Nm readout before pulling Yellow Start Trigger"},
          {"name": "Yellow Start Trigger & Drive Pawl", "purpose": "Pull smoothly in star sequence while keeping fingers completely away from reaction arm"},
          {"name": "Red Pressure Relief Release Button", "purpose": "Press to bleed residual 700-bar hose lock before uncoupling fittings"},
        ],
        "default_severity": "minor_kit",
        "minor_kit": {
            "mode": "minor_kit",
            "label": "Flange Bolting Setup & Trigger / Relief Operation",
            "badge": "TOOL GUIDE · PINCH CLEAR",
            "summary": "Precision high-torque flange tightening tool for crusher liner and pump flanges. Inspect twin 700-bar quick-couplers, seat splined reaction arm flat, set 850 Nm on Digital OLED, and pull Yellow Start Trigger hands-free of pinch points.",
            "can_handle_locally": True,
            "evacuation_distance": "Fingers clear of splined reaction arm at all times",
            "steps": [
                "Inspect twin 700-bar hydraulic hoses/couplers for leaks and confirm upstream equipment LOTO lock is installed.",
                "Seat the impact socket onto the hex nut and rest the splined steel reaction arm flat against the adjacent bolt abutment (NO fingers near reaction arm!).",
                "Verify Digital OLED Torque Readout shows target torque (850 Nm), then hold the Yellow Start Trigger smoothly in star-pattern sequence until ratchet stroke stops.",
                "After torquing, press the Red Pressure Relief Release Button to unseat the locked pawl before disconnecting hydraulic couplers.",
            ],
            "cta_label": "Log Flange Bolting Check Complete",
            "ticket": {
                "title": "Flange bolting & hydraulic torque calibration complete — TW-85",
                "finding": "Twin 700-bar couplers, reaction arm clearance, and 850 Nm star-pattern torque sequence verified per VSI-TORQUE-SOP-01.",
                "priority": "P3",
                "action_type": "maintenance_request",
                "approver": "P05 · Mechanical Maintenance Lead",
            },
        },
        "major_abrupt": {
            "mode": "major_abrupt",
            "label": "Hydraulic Hose Weep / Cracked Coupler / Pawl Jam",
            "badge": "DEPRESSURIZE · DO NOT TOUCH PINCH · P1",
            "summary": "High-pressure 700-bar oil weep or jammed reaction pawl on Hydraulic Torque Wrench TW-85. Release trigger immediately, never probe pinholes by hand, bleed pump pressure, and tag out tool.",
            "can_handle_locally": False,
            "evacuation_distance": "Step back from pressurized hydraulic lines",
            "steps": [
                "Release Yellow Start Trigger immediately and power off the hydraulic power pack.",
                "NO-GO: NEVER check 700-bar hydraulic pinholes with bare or gloved hands — fluid injection causes severe injury.",
                "Press Red Pressure Relief Release Button / open pump bypass valve cleanly once pump is stopped.",
                "Tag tool Out of Service and log a P1 Hydraulic Tool Repair Ticket.",
            ],
            "cta_label": "Raise P1 Hydraulic Tool Repair Ticket",
            "ticket": {
                "title": "URGENT P1: Hydraulic Torque Wrench TW-85 hose/coupler fault",
                "finding": "700-bar hydraulic hose/coupler defect observed during bolting; pump depressurized and tool tagged out per VSI-TORQUE-SOP-01.",
                "priority": "P1",
                "action_type": "stop_work",
                "approver": "P05 · Mechanical Maintenance Lead",
            },
        },
        "story": {
            "persona_hint": "P24 · Suresh (Maintenance Fitter)",
            "scenario_blurb": "Maintenance fitter asks how to safely set torque, squeeze the trigger, and depressurize the digital hydraulic torque wrench on crusher flange bolts.",
            "prompt_minor": "How do I operate the digital hydraulic torque wrench TW-85 safely to tighten flange bolts?",
            "prompt_major": "The hydraulic torque wrench hose is weeping oil at 700 bar and the reaction arm jammed! What do I do?",
        },
    },
}

# Strictly non-overlapping regex matchers per hazard_id
_HAZARD_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("caustic_acid_spill", re.compile(
        r"\b(caustic|acid\s*(spill|leak|burn|line|pipe|tank)?|alkali|corrosive\s*(spill|liquid|leak)|"
        r"chemical\s*(spill|leak|pump|ppe)|gasket\s*leak|pump\s*seal\s*(failure|leak)|tank\s*overfill|"
        r"naoh|h2so4|sulfuric|sulphuric|hydrochloric|tezaab)\b",
        re.I,
    )),
    ("molten_metal_spill", re.compile(
        r"\b(molten\s*(metal|alum\w*|zinc|copper|iron|slag|spill|pour)?|crucible|ladle\s*(leak|spill|pour)?|"
        r"tapping\s*(fault|spout|launder|floor)|furnace\s*(overflow|leak|runout|spill)|casthouse|smelter\s*spill|"
        r"steam\s*explosion|pighla\s*dhatu)\b",
        re.I,
    )),
    ("pit_ramp_flooding", re.compile(
        r"\b(pit\s*flood\w*|ramp\s*flood\w*|flood(ed|ing)\s*(ramp|pit|mine|road|haul)|sump\s*overflow|"
        r"water\s*inflow|inrush|dewater(ing)?|submersible\s*pump|monsoon\s*(flood|rain)|slope\s*(crack|slump|inspection)|"
        r"baadh|paani\s*bhar)\b",
        re.I,
    )),
    ("oil_spill", re.compile(
        r"\b(oil\s*spill|hydraulic\s*(oil\s*(spill|leak\w*|puddle|seep\w*|spray\w*|burst)|spill|leak\w*|seepage|hose\s*(burst|leak\w*))|hydrocarbon(\s*spill|\s*leak)?|spill\s*kit|"
        r"absorbent\s*(boom|pad)|yellow\s*(boom|ring|sock)|"
        r"oil\s*(is\s*)?(leak\w*|spill\w*|puddle|seep\w*|gush\w*|spray\w*|spread\w*|flow\w*|drip\w*|pool\w*)|"
        r"tel\s*(gir|leak|fail))\b",
        re.I,
    )),
    ("fire_extinguisher", re.compile(
        r"\b(conveyor\s*(belt\s*)?(is\s*on\s*)?fire|belt\s*(friction|fire|is\s*on\s*fire)|bearing\s*fire|hydraulic\s*spray.*hot|"
        r"class\s*[bcd]\s*(fire|extinguisher)?|metallic\s*fire|metal\s*fire|zinc\s*fire|alum(?:inum)?\s*fire|"
        r"fire\s*extinguisher|extinguishers?|electrical\s*fire|motor\s*fire|panel\s*fire|incipient\s*fire|"
        r"flames?|co2\s*(extinguisher|horn|pass)|dcp\s*extinguisher|pass\s*(method|steps?)|fire\s*alarm|"
        r"short[- ]?circuit|aag\s*lag|\bfire\b)\b",
        re.I,
    )),
    ("loto_isolation", re.compile(
        r"\b(loto|lockout|tagout|one\s*man\s*one\s*lock|personal\s*(pad)?lock|padlock|lockout\s*hasp|\bhasp\b|"
        r"missing\s*lock|isolat(or|ion)|mcc\s*(panel|breaker)|zero[- ]?energy|try[- ]?start|taala|tala)\b",
        re.I,
    )),
    ("gas_leak", re.compile(
        r"\b(toxic\s*gas|gas\s*(leak|alarm|detector|mask|plume|siren)|h2s|so2|carbon\s*monoxide|"
        r"co\s*(alarm|detector|leak)|4[- ]?gas|scba|escape\s*(respirator|mask)|rotten\s*egg|fumes|ppm\b|gas\s*risav)\b",
        re.I,
    )),
    ("working_at_height", re.compile(
        r"\b(working\s*at\s*height|fall\s*(arrest|hazard|edge|protection)|full[- ]?body\s*harness|\bharness\b|"
        r"double[- ]?lanyard|\blanyard\b|100%\s*tie[- ]?off|guardrail|handrail|catwalk|unprotected\s*edge|"
        r"scaffold\s*hook|d[- ]?ring|lifeline|unchai)\b",
        re.I,
    )),
    ("ppe_safety_gear", re.compile(
        r"\b(ppe|safety\s*(gear|equipment|kit|goggles|glasses|boots|helmet|vest)|protective\s*(equipment|gear)|"
        r"hard\s*hat|chin\s*strap|ear\s*(plugs?|muffs?)|hearing\s*protection|hi[- ]?vis|reflective\s*vest|"
        r"steel[- ]?toe|cut[- ]?resistant\s*gloves?|how\s*to\s*wear|donning|fit\s*check|suraksha\s*saman|pehanna)\b",
        re.I,
    )),
    ("jaw_crusher_ops", re.compile(
        r"\b(jaw\s*crusher|primary\s*crusher|crusher\s*(cr[- ]?04|machine|panel|start|operate|inspection|safety|jam)|"
        r"cr[- ]?04|\bmachinery\b|operate\s+(this\s+|the\s+|a\s+)?machin\w*|pre[- ]?start\s*(check|inspection)|vibrating\s*feeder|crushing\s*chamber)\b",
        re.I,
    )),
    ("overhead_jib_crane", re.compile(
        r"\b(jib\s*crane|jib\s*hoist|hoist\s*crane|workshop\s*crane|overhead\s*crane|gantry\s*crane|chain\s*hoist|"
        r"crane\s*pendant|pendant\s*(button|control|stop)|hook\s*safety\s*latch|tag\s*line|jc[- ]?02|\bcrane\b|\bhoist\b)\b",
        re.I,
    )),
    ("hydraulic_torque_wrench", re.compile(
        r"\b(torque\s*wrench|hydraulic\s*wrench|flange\s*bolt\w*|bolting\s*tool|splined\s*reaction\s*arm|reaction\s*arm|"
        r"850\s*nm|tw[- ]?85|torque\s*tool)\b",
        re.I,
    )),
]

_MAJOR_RE = re.compile(
    r"\b(major|abrupt\w*|burst\w*|ruptur\w*|gushing|spraying|heavy|large|spreading|uncontroll|out\s*of\s*control|evacuate|unconscious|collapsed|"
    r"storm\s*drain|sump|arcing|blaring|high[- ]?level|missing\s*(personal\s*)?(lock|padlock|handrail|guardrail)|"
    r"(lock|padlock|handrail|guardrail)\s*(is\s*)?(completely\s*)?missing|unprotected\s*edge|open\s*(fall\s*)?edge|"
    r"breach|critical|emergency|bada|zyada|bahut)\b",
    re.I,
)
_MINOR_RE = re.compile(
    r"\b(small|minor|contained|little|drip|spill\s*kit|kit\s*(available|hai)|barricade|yellow\s*boom|boom|extinguisher|pass\s*method|"
    r"how\s*(to|do\s*i)|show\s*me|wear|clip|tie|apply|harness|detector\s*(low|12|10|15)\s*ppm|chota|thoda|dikhao|kaise)\b",
    re.I,
)
_FOLLOWUP_SHOW_RE = re.compile(
    r"\b(show\s*me|how\s*(do\s*i|to)|can\s*i\s*use|kit|tool(ing)?|barricade|stop\s*it|clear\s*it|clean\s*it|3d|video|blueprint|diagram|step|dikhao|kaise|batao)\b",
    re.I,
)
NON_HAZARD_PLAYBOOKS = frozenset({"ppe_safety_gear", "jaw_crusher_ops", "overhead_jib_crane", "hydraulic_torque_wrench"})

_SOP_TO_HAZARD = {
    "VSI-FIRE-SOP-01": "fire_extinguisher",
    "VSI-LOTO-SOP-01": "loto_isolation",
    "VSI-GAS-SOP-01": "gas_leak",
    "VSI-WAH-SOP-01": "working_at_height",
    "VSI-CRUSH-SOP-01": "jaw_crusher_ops",
    "VSI-PPE-SOP-01": "ppe_safety_gear",
    "VSI-CHEM-SOP-01": "caustic_acid_spill",
    "VSI-MOLTEN-SOP-01": "molten_metal_spill",
    "VSI-FLOOD-SOP-01": "pit_ramp_flooding",
    "VSI-CRANE-SOP-01": "overhead_jib_crane",
    "VSI-TORQUE-SOP-01": "hydraulic_torque_wrench",
}


def detect_severity(text: str, default: str = "minor_kit") -> str:
    t = text or ""
    has_major = bool(_MAJOR_RE.search(t))
    has_minor = bool(_MINOR_RE.search(t))
    # Explicit "how to use kit / small spill / show me how" prefers minor_kit unless clearly abrupt/spreading/missing guardrail
    if has_minor and not re.search(r"\b(abrupt\w*|burst\w*|ruptur\w*|gushing|spraying|spreading|collapsed|unconscious|missing\s*(lock|handrail|guardrail)|high[- ]?level|arcing)\b", t, re.I):
        return "minor_kit"
    if has_major:
        return "major_abrupt"
    return default


def _build_card(hazard_id: str, severity: str, *, initial_view: str = "3d") -> dict[str, Any]:
    spec = copy.deepcopy(HAZARD_PLAYBOOKS[hazard_id])
    sev = severity if severity in ("minor_kit", "major_abrupt") else spec["default_severity"]
    # Pull live verified SOP lines for this hazard so citations match knowledge/v2/sops/
    sop = v2.kb()["sops"].get(spec["sop_id"])
    verified_lines = [
        {"lineId": ln["lineId"], "n": ln["n"], "kind": ln.get("kind", "step"), "text": ln["text"]}
        for ln in (v2.citable_lines(sop) if sop else [])
    ]
    return {
        **spec,
        "is_hazard": hazard_id not in NON_HAZARD_PLAYBOOKS,
        "severity": sev,
        "active_branch": spec[sev],
        "initial_view": initial_view if initial_view in ("3d", "blueprint", "video", "kit") else "3d",
        "verified_sop_lines": verified_lines[:10],
    }


def match_hazard_id(text: str, *, sop_id: str | None = None, sample_id: str | None = None) -> str | None:
    """Strictly deterministic single-turn hazard/ops classifier. Returns canonical hazard_id or None."""
    sid = (sample_id or "").lower()
    if "caustic" in sid or "acid" in sid or "chem" in sid:
        return "caustic_acid_spill"
    if "molten" in sid or "casthouse" in sid:
        return "molten_metal_spill"
    if "flood" in sid or "ramp" in sid:
        return "pit_ramp_flooding"
    if "fire" in sid:
        return "fire_extinguisher"
    if "oil" in sid or sid == "open-p1":
        return "oil_spill"
    if "hasp" in sid or "loto" in sid:
        return "loto_isolation"
    if "gas" in sid:
        return "gas_leak"
    if "guardrail" in sid or "height" in sid or sid == "open-p3":
        return "working_at_height"
    if "ppe" in sid:
        return "ppe_safety_gear"
    if "crusher" in sid or "crush" in sid:
        return "jaw_crusher_ops"
    if "crane" in sid or "hoist" in sid or "jc-02" in sid:
        return "overhead_jib_crane"
    if "torque" in sid or "wrench" in sid or "tw-85" in sid:
        return "hydraulic_torque_wrench"

    t = (text or "").strip()
    if t:
        scores: dict[str, int] = {}
        for hid, rx in _HAZARD_PATTERNS:
            hits = rx.findall(t)
            if hits:
                scores[hid] = len(hits)
        # Critical guardrail: "conveyor belt fire" / "fire on machinery" -> fire_extinguisher wins over jaw_crusher_ops or oil_spill!
        if "fire_extinguisher" in scores:
            if not re.search(r"\boil\s*spill\b", t, re.I):
                scores.pop("oil_spill", None)
            scores["fire_extinguisher"] += 3
        # Guardrail: chemical leak beats generic oil_spill unless oil spill explicitly mentioned
        if "caustic_acid_spill" in scores and not re.search(r"\boil\s*spill\b", t, re.I):
            scores.pop("oil_spill", None)
        # Guardrail: operating machinery / crusher deck PPE must never misfire as oil_spill
        if "jaw_crusher_ops" in scores and "oil_spill" in scores and not re.search(r"\b(oil\s*spill|spill\s*kit|yellow\s*boom|hydraulic\s*hose\s*burst)\b", t, re.I):
            scores.pop("oil_spill", None)
        if scores:
            return max(scores.items(), key=lambda x: x[1])[0]

    if sop_id and sop_id in _SOP_TO_HAZARD:
        return _SOP_TO_HAZARD[sop_id]
    return None


def resolve_hazard(
    text: str,
    *,
    recent_texts: list[str] | None = None,
    sop_id: str | None = None,
    sample_id: str | None = None,
    explicit_hazard_id: str | None = None,
    severity_hint: str | None = None,
    initial_view: str = "3d",
) -> dict[str, Any] | None:
    """Resolve a deterministic hazard_card from explicit ID, current turn, or follow-up history."""
    if explicit_hazard_id and explicit_hazard_id in HAZARD_PLAYBOOKS:
        sev = severity_hint if severity_hint in ("minor_kit", "major_abrupt") else detect_severity(text, HAZARD_PLAYBOOKS[explicit_hazard_id]["default_severity"])
        return _build_card(explicit_hazard_id, sev, initial_view=initial_view)

    hid = match_hazard_id(text, sop_id=sop_id, sample_id=sample_id)
    if not hid and recent_texts and _FOLLOWUP_SHOW_RE.search(text or ""):
        # Only look back if current turn explicitly asks to show/use/explain a procedure
        for prev in reversed(recent_texts[-6:]):
            hid = match_hazard_id(prev)
            if hid:
                break
    if not hid:
        return None
    sev = severity_hint if severity_hint in ("minor_kit", "major_abrupt") else detect_severity(text, HAZARD_PLAYBOOKS[hid]["default_severity"])
    return _build_card(hid, sev, initial_view=initial_view)


def list_hazards() -> list[dict[str, Any]]:
    return [_build_card(hid, spec["default_severity"]) for hid, spec in HAZARD_PLAYBOOKS.items()]
