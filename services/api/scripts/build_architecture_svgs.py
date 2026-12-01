"""Builds the two architecture DIAGRAMS (I-55) as self-contained SVGs:
    apps/vi/public/arch/today.svg   — what runs today (as built)
    apps/vi/public/arch/target.svg  — Vedanta production target, every box Live today / Next / Simulated

Method follows the architecture-diagram skill (zones / boundaries, connectors drawn first so they sit behind boxes, numbered
request flow, legend outside every boundary) on a LIGHT Vedanta palette (the app rule: no dark blocks). Google Cloud product icons
are inlined as data URIs so the SVG works in <img>, the deck and the PNG export.
Drift guards: Live tool names on the Gemini Live connector come from app/v2/live.py; target box statuses come from
app/vi/architecture.TARGET (a box without a matching TARGET item fails the build).

Run from services/api:  uv run python scripts/build_architecture_svgs.py
"""
from __future__ import annotations

import base64
import html
import pathlib
import sys

API = pathlib.Path(__file__).resolve().parents[1]
REPO = API.parents[1]
sys.path.insert(0, str(API))

from app.vi.architecture import TARGET  # noqa: E402

ICON_DIR = REPO / "apps" / "vi" / "public" / "gcp"
OUT = REPO / "apps" / "vi" / "public" / "arch"
e = html.escape

BLUE, NAVY, GREEN, AMBER, ROSE, SLATE, MUTED = "#0066b3", "#003d73", "#00A651", "#d08a00", "#d93025", "#94a3b8", "#5f6368"
STATUS_STYLE = {
    "live": {"stroke": "#9cc7e8", "fill": "#ffffff", "dash": "", "tag": "LIVE TODAY", "tag_fill": "#e6f6ed", "tag_ink": "#007a3d"},
    "next": {"stroke": "#7aa7d6", "fill": "#f7fbff", "dash": "5,4", "tag": "NEXT", "tag_fill": "#e8f1fa", "tag_ink": NAVY},
    "simulated": {"stroke": "#e8c46a", "fill": "#fffbf0", "dash": "", "tag": "SIMULATED", "tag_fill": "#fff1cc", "tag_ink": "#8a5a00"},
}


def _icon(name: str) -> str:
    data = (ICON_DIR / f"{name}.svg").read_bytes()
    return "data:image/svg+xml;base64," + base64.b64encode(data).decode()


def _status_of(name: str) -> str:
    for layer in TARGET:
        for it in layer["items"]:
            if it["name"] == name:
                return it["status"]
    raise SystemExit(f"target diagram box '{name}' has no item in architecture.TARGET — keep the diagram and the list in step")


class Svg:
    def __init__(self, w: int, h: int, title: str):
        self.w, self.h, self.title = w, h, title
        self.back: list[str] = []   # zones
        self.wires: list[str] = []  # connectors (behind boxes)
        self.front: list[str] = []  # boxes, labels

    def zone(self, x, y, w, h, label, kind="gcp", sub=""):
        st = {"gcp": (BLUE, "#f5f9ff", "", 2), "region": (AMBER, "none", "8,4", 1.4), "field": (SLATE, "#fbfcfd", "4,4", 1.2),
              "run": (GREEN, "#f3fbf6", "", 1.6), "batch": (SLATE, "#fafbfc", "4,4", 1.2), "agent": (BLUE, "#f7fbff", "6,4", 1.6),
              "vedanta": ("#7a8899", "#fbfbfc", "4,4", 1.4), "ops": (SLATE, "#fafbfc", "", 1)}[kind]
        dash = f' stroke-dasharray="{st[2]}"' if st[2] else ""
        self.back.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="14" fill="{st[1]}" stroke="{st[0]}" stroke-width="{st[3]}"{dash}/>')
        self.back.append(f'<text x="{x + 14}" y="{y + 20}" class="zl" fill="{st[0] if kind != "field" else MUTED}">{e(label)}</text>')
        if sub:
            self.back.append(f'<text x="{x + 14}" y="{y + 35}" class="zs">{e(sub)}</text>')

    def box(self, x, y, w, h, title, lines=(), icon=None, status="live", tag=True, cls=""):
        tag = tag and not (getattr(self, "today_mode", False) and status == "live")
        s = STATUS_STYLE[status]
        dash = f' stroke-dasharray="{s["dash"]}"' if s["dash"] else ""
        g = [f'<g class="node {cls}" data-status="{status}" data-name="{e(title)}">',
             f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="9" fill="#fff"/>',
             f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="9" fill="{s["fill"]}" stroke="{s["stroke"]}" stroke-width="1.4"{dash} filter="url(#sh)"/>']
        tx = x + 12
        if icon:
            g.append(f'<image href="{_icon(icon)}" x="{x + 10}" y="{y + 10}" width="28" height="28"{" opacity=\"0.6\"" if status == "next" else ""}/>')
            tx = x + 46
        g.append(f'<text x="{tx}" y="{y + 22}" class="bt">{e(title)}</text>')
        for i, ln in enumerate(lines):
            g.append(f'<text x="{tx}" y="{y + 38 + i * 14}" class="bs">{e(ln)}</text>')
        if tag:
            tw = 7 + len(s["tag"]) * 6.1
            g.append(f'<rect x="{x + w - tw - 8}" y="{y + h - 20}" width="{tw}" height="14" rx="7" fill="{s["tag_fill"]}"/>'
                     f'<text x="{x + w - tw / 2 - 8}" y="{y + h - 10}" class="tg" text-anchor="middle" fill="{s["tag_ink"]}">{s["tag"]}</text>')
        g.append("</g>")
        self.front += g

    def wire(self, pts, num=None, label="", lx=None, ly=None, kind="flow", both=False, anchor="start"):
        color = {"flow": BLUE, "next": "#7aa7d6", "batch": SLATE, "alert": ROSE}[kind]
        dash = {"flow": "", "next": "6,4", "batch": "4,4", "alert": ""}[kind]
        d = "M" + " L".join(f"{px},{py}" for px, py in pts)
        mk = {"flow": "a", "next": "an", "batch": "ab", "alert": "ar"}[kind]
        self.wires.append(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="1.8"'
                          + (f' stroke-dasharray="{dash}"' if dash else "")
                          + f' marker-end="url(#{mk})"' + (f' marker-start="url(#{mk}s)"' if both else "") + "/>")
        if num is not None or label:
            if lx is None:
                (x1, y1), (x2, y2) = pts[len(pts) // 2 - 1], pts[len(pts) // 2]
                lx, ly = (x1 + x2) / 2, (y1 + y2) / 2 - 6
            parts = []
            if num is not None:
                parts.append(f'<circle cx="{lx}" cy="{ly}" r="9" fill="{color}"/><text x="{lx}" y="{ly + 3.5}" class="num" text-anchor="middle">{num}</text>')
            if label:
                off = 13 if anchor == "start" else -13
                parts.append(f'<text x="{lx + (off if num is not None else 0)}" y="{ly + 4}" class="wl" text-anchor="{anchor}">{e(label)}</text>')
            self.front.append(f'<g class="wire-label" data-num="{num if num is not None else ""}">' + "".join(parts) + "</g>")

    def legend(self, y, items):
        x = 20
        out = [f'<g class="legend">']
        for kind, text in items:
            if kind in STATUS_STYLE:
                s = STATUS_STYLE[kind]
                out.append(f'<rect x="{x}" y="{y - 11}" width="26" height="15" rx="4" fill="{s["fill"]}" stroke="{s["stroke"]}"'
                           + (f' stroke-dasharray="{s["dash"]}"' if s["dash"] else "") + "/>")
                x += 32
            elif kind == "region":
                out.append(f'<rect x="{x}" y="{y - 11}" width="26" height="15" rx="4" fill="none" stroke="{AMBER}" stroke-dasharray="6,3"/>')
                x += 32
            else:
                color = {"flow": BLUE, "nextline": "#7aa7d6", "batch": SLATE, "alert": ROSE}[kind]
                dash = {"flow": "", "nextline": "6,4", "batch": "4,4", "alert": ""}[kind]
                out.append(f'<line x1="{x}" y1="{y - 4}" x2="{x + 26}" y2="{y - 4}" stroke="{color}" stroke-width="1.8"'
                           + (f' stroke-dasharray="{dash}"' if dash else "") + "/>")
                x += 32
            out.append(f'<text x="{x}" y="{y}" class="lg">{e(text)}</text>')
            x += 14 + len(text) * 6.3
        out.append("</g>")
        self.front += out

    def render(self) -> str:
        markers = "".join(
            f'<marker id="{k}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{c}"/></marker>'
            f'<marker id="{k}s" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="{c}"/></marker>'
            for k, c in (("a", BLUE), ("an", "#7aa7d6"), ("ab", SLATE), ("ar", ROSE)))
        return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {self.w} {self.h}" width="{self.w}" height="{self.h}" font-family="'Google Sans', Roboto, Arial, sans-serif">
<title>{e(self.title)}</title>
<!-- GENERATED by services/api/scripts/build_architecture_svgs.py — do not edit by hand -->
<defs>{markers}
<filter id="sh" x="-5%" y="-5%" width="110%" height="120%"><feDropShadow dx="0" dy="1" stdDeviation="1.2" flood-color="#3c4043" flood-opacity="0.12"/></filter>
<pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M 32 0 L 0 0 0 32" fill="none" stroke="#eef2f7" stroke-width="1"/></pattern>
<style>
.zl{{font-size:13px;font-weight:700;letter-spacing:.4px}} .zs{{font-size:11px;fill:{MUTED}}}
.bt{{font-size:13px;font-weight:700;fill:#202124}} .bs{{font-size:11px;fill:{MUTED}}}
.tg{{font-size:8.5px;font-weight:800;letter-spacing:.5px}} .num{{font-size:10.5px;font-weight:800;fill:#fff}}
.wl{{font-size:11px;font-weight:600;fill:{NAVY};paint-order:stroke;stroke:#fff;stroke-width:4px;stroke-linejoin:round}}
.lg{{font-size:11.5px;fill:#3c4043}}
</style></defs>
<rect width="{self.w}" height="{self.h}" fill="#ffffff"/><rect width="{self.w}" height="{self.h}" fill="url(#grid)"/>
{''.join(self.back)}
{''.join(self.wires)}
{''.join(self.front)}
</svg>
"""


def live_tool_names() -> list[str]:
    from app.v2 import live
    return [fd.name for t in live._tools() for fd in (t.function_declarations or [])]


def today() -> str:
    s = Svg(1600, 900, "Vi · architecture today (as built)")
    s.today_mode = True
    # zones
    s.zone(20, 60, 236, 560, "VEDANTA SITES", "field", "phones and screens")
    s.zone(280, 30, 1300, 820, "GOOGLE CLOUD · project v-si-516005", "gcp")
    s.zone(480, 70, 700, 570, "asia-south1 · Mumbai", "region")
    s.zone(500, 110, 370, 410, "Cloud Run · service vsi", "run", "1 instance · 60-min timeout · session affinity")
    s.zone(1205, 70, 355, 310, "asia-southeast1", "region", "Vector Search 2.0 is not yet in Mumbai")
    s.zone(480, 670, 1080, 160, "KNOWLEDGE PIPELINE · batch, before the demo", "batch")
    # connectors first (behind boxes)
    tools = live_tool_names()
    s.wire([(238, 165), (268, 165), (268, 282), (300, 282)], 1, "voice · camera · photo", 270, 228)
    s.wire([(450, 295), (520, 295)], 2, "", 485, 285)
    s.wire([(850, 287), (893, 287), (893, 185), (930, 185)], 3, "", 893, 236, both=True)
    s.wire([(850, 372), (866, 372), (866, 100), (1192, 100), (1192, 172), (1225, 172)], 4, "check_scene → deep check", 960, 100)
    s.wire([(850, 262), (1205, 262), (1205, 300), (1225, 300)], 5, "search_knowledge → verified SOP lines", 1000, 262)
    s.wire([(850, 452), (905, 452), (905, 340), (930, 340)], 6, "create_request", 905, 400)
    s.wire([(500, 452), (470, 452), (470, 365), (238, 365)], 7, "live update · red alert", 355, 365, kind="alert")
    s.wire([(850, 478), (930, 478)], 8, "", 890, 478)
    s.wire([(685, 520), (685, 548)], 9, "", 700, 534)
    # pipeline
    s.wire([(722, 760), (752, 760)], kind="batch")
    s.wire([(990, 760), (1020, 760)], kind="batch")
    s.wire([(1258, 760), (1288, 760)], kind="batch")
    s.wire([(1140, 720), (1140, 512)], label="loads the lakehouse", lx=1146, ly=620, kind="batch")
    s.wire([(1450, 720), (1450, 352)], label="embeds verified lines", lx=1456, ly=620, kind="batch")
    # boxes
    s.box(38, 110, 200, 110, "Worker phone app", ["installable web app", "voice · camera · photo · video", "offline outbox"], "web_mobile")
    s.box(38, 300, 200, 100, "Supervisor screen", ["requests arrive live", "red alert + acknowledge"], "web_mobile")
    s.box(38, 460, 200, 90, "Demo screen", ["guided journeys, labelled", "AI sample clips"], "web_mobile")
    s.box(300, 240, 150, 110, "Sign-in (IAP)", ["Identity-Aware Proxy", "Google accounts of", "the organisation only"], "identity-aware_proxy", tag=False)
    s.box(300, 420, 150, 90, "Logging", ["& Monitoring", "logs, latency,", "errors"], "cloud_monitoring", tag=False)
    s.box(520, 160, 330, 72, "Vi app + API", ["phone app, supervisor screen, REST API"], "cloud_run", tag=False)
    s.box(520, 245, 330, 72, "Live voice bridge (WebSocket)", ["resumes after a drop · echo gate · en-IN"], "cloud_run", tag=False)
    s.box(520, 330, 330, 72, "Deep check + guardrails", ["verified SOP lines only · off-topic · no-photo"], "cloud_run", tag=False)
    s.box(520, 415, 330, 90, "Requests · reports · offline sync", ["raise / approve / acknowledge / close", "shift report · de-duplicated uploads"], "cloud_run", tag=False)
    s.box(930, 125, 250, 130, "Gemini 3.8 Live", ["voice + camera in, voice out; tools:"] + [", ".join(tools[i:i + 2]) for i in range(0, len(tools), 2)], "vertex_ai", tag=False)
    s.box(930, 300, 230, 80, "Firestore · vsi-ops", ["requests, approvals, alerts,", "reports, written-back past fixes"], "firestore", tag=False)
    s.box(930, 420, 230, 92, "BigQuery medallion", ["bronze · silver · gold", "+ 1.2 M-row partner lake", "request events for MIS"], "bigquery", tag=False)
    s.box(500, 548, 370, 72, "Cloud Storage", ["landing zone · media · vi-state chat snapshot"], "cloud_storage", tag=False)
    s.box(1225, 125, 315, 90, "Gemini 4 Argon", ["deep check of photo, video, sound,", "invoice · hedged to global"], "vertex_ai", tag=False)
    s.box(1225, 250, 315, 102, "Vector Search 2.0 · vsi-knowledge", ["safety-verified SOP lines, past fixes", "returns the line id to cite", "gemini-embedding-2"], "vertex_ai", tag=False)
    s.box(1205, 410, 175, 102, "Gemini TTS", ["+ image and 3D models", "spoken answers,", "labelled visuals"], "vertex_ai", tag=False)
    s.box(500, 720, 222, 82, "SAP / SCADA / e-PTW", ["synthetic stand-in records", "provenance-tagged"], "databases", status="simulated")
    s.box(752, 720, 238, 82, "SOP safety review", ["Gemini 4 Carbon checks every line;", "only verified lines are citable"], "vertex_ai", tag=False)
    s.box(1020, 720, 238, 82, "Landing → lakehouse", ["Cloud Storage landing →", "BigQuery bronze · silver · gold"], "bigquery", tag=False)
    s.box(1288, 720, 252, 82, "Embed + index", ["gemini-embedding-2 →", "Vector Search 2.0"], "vertex_ai", tag=False)
    s.legend(880, [("flow", "request flow (numbered)"), ("alert", "alert to supervisor"), ("batch", "batch pipeline"),
                   ("region", "Google Cloud region"), ("simulated", "simulated stand-in data")])
    return s.render()


def target() -> str:
    s = Svg(1600, 960, "Vi · target architecture (Vedanta production)")
    st = _status_of
    s.zone(20, 60, 236, 640, "FIELD & CONTROL ROOM", "field")
    s.zone(280, 30, 1000, 900, "GOOGLE CLOUD", "gcp")
    s.zone(480, 70, 540, 440, "Vertex AI Agent Engine · ADK", "agent", "today these checks run inside Cloud Run; here each becomes its own agent")
    s.zone(1310, 60, 270, 640, "VEDANTA SYSTEMS", "vedanta", "on-prem / SAP · reached through MCP")
    s.zone(480, 640, 780, 170, "KNOWLEDGE & DATA", "batch")
    s.zone(300, 826, 960, 90, "TRUST & OPERATIONS", "ops")
    # connectors
    s.wire([(238, 160), (268, 160), (268, 200), (300, 200)], 1, "", 268, 180)
    s.wire([(238, 290), (268, 290), (268, 200)], kind="flow")
    s.wire([(238, 420), (268, 420), (268, 290)], kind="next")
    s.wire([(238, 550), (268, 550), (268, 420)], kind="next")
    s.wire([(450, 215), (466, 215), (466, 545), (480, 545)], 2, "", 466, 380)
    s.wire([(375, 250), (375, 330)], kind="next")
    s.wire([(375, 410), (375, 580), (480, 580)], kind="next")
    s.wire([(750, 530), (750, 470)], 3, "", 765, 500, both=True)
    s.wire([(740, 190), (740, 236)], 4, "", 755, 214, kind="next")
    s.wire([(1000, 290), (1040, 290)], 5, "", 1020, 278, kind="next")
    s.wire([(1260, 290), (1330, 290)], 6, "", 1295, 278, kind="next", both=True)
    s.wire([(750, 345), (750, 380)], kind="next")
    s.wire([(870, 610), (870, 660)], 7, "grounded in verified knowledge", 885, 636)
    s.wire([(1150, 340), (1150, 570), (1020, 570)], kind="next")
    # field
    s.box(38, 110, 200, 100, "Worker phone app", ["voice, camera, offline"], "web_mobile", st("Phone app (installable, works offline)"))
    s.box(38, 240, 200, 100, "Supervisor screen", ["live requests, red alert"], "web_mobile", st("Supervisor web screen"))
    s.box(38, 370, 200, 100, "Rugged phones", ["smart helmets"], "web_mobile", st("Wearables / control-room displays"))
    s.box(38, 500, 200, 100, "Control-room", ["displays"], "web_mobile", st("Wearables / control-room displays"))
    # edge
    s.box(300, 150, 150, 100, "Google sign-in", ["Identity-Aware Proxy"], "identity-aware_proxy", st("Google sign-in (IAP)"))
    s.box(300, 330, 150, 80, "Model Armor", ["prompt-injection +", "content filters"], "identity_and_access_management", st("Model Armor"))
    # agents
    s.box(500, 110, 500, 80, "Vi orchestrator (ADK)", ["routes each question to the right agent; one conversation for the worker"], "agents", st("ADK multi-agent on Vertex AI Agent Engine"))
    for i, (nm, ln, ref) in enumerate([("Safety agent", ["hazards vs HSE", "lines; stop-work", "first"], "Safety checks"),
                                       ("Maintenance", ["machine, past", "fixes, parts"], "Maintenance checks"),
                                       ("Commercial", ["invoice 3-way", "match, statutory"], "Commercial checks"),
                                       ("Supervisor", ["shift brief,", "approvals triage"], "Supervisor agent")]):
        s.box(500 + i * 126, 236, 118, 108, nm, ln, None, "next" if ref != "Supervisor agent" else st(ref), cls="agent")
    s.box(500, 380, 240, 90, "Gemini 3.8 Live", ["real-time voice + camera"], "vertex_ai", st("Live voice + camera (Gemini Live)"))
    s.box(760, 380, 240, 90, "Gemini 4 Argon", ["deep check of photo, video,", "sound, invoice"], "vertex_ai", "live")
    s.box(480, 530, 540, 80, "Cloud Run · app, API, Live bridge", ["today's Vi brain; in the target it hosts the app and hands questions to the agents"], "cloud_run", st("Vi brain on Cloud Run (today)"))
    s.box(1040, 120, 220, 220, "MCP connectors", ["one standard tool interface", "per Vedanta system;", "agents read and write", "with permissions + audit"], "integration", "next")
    # vedanta
    for i, (nm, ln, ref) in enumerate([("SAP PM · MM · FI", ["work orders, spares,", "invoices"], "SAP PM / MM / FI (MCP)"),
                                       ("SCADA / historian", ["live machine signals"], "SCADA / historian (MCP)"),
                                       ("e-PTW / LOTO", ["permits, isolations"], "e-PTW / LOTO (MCP)"),
                                       ("HR & training", ["skills, certifications"], "HR & training records")]):
        s.box(1330, 110 + i * 120, 230, 96, nm, ln, "integration", st(ref))
    s.box(1330, 590, 230, 90, "Demo stand-ins", ["synthetic SAP / SCADA / e-PTW", "records used today"], "databases", st("Demo stand-ins for SAP / SCADA / e-PTW"))
    # data
    s.box(500, 680, 180, 110, "Vector Search 2.0", ["verified SOP lines,", "past fixes"], "vertex_ai", st("Vector Search 2.0 (vsi-knowledge)"))
    s.box(692, 680, 180, 110, "BigQuery lakehouse", ["bronze · silver · gold", "+ partner lake"], "bigquery", st("BigQuery lakehouse (bronze · silver · gold)"))
    s.box(884, 680, 170, 110, "Firestore", ["requests, approvals,", "past fixes"], "firestore", st("Request & approval log"))
    s.box(1066, 680, 180, 110, "HSE review workflow", ["upload → AI review →", "HSE sign-off → citable"], "vertex_ai", st("HSE review workflow for new SOPs"))
    # ops
    s.box(320, 858, 290, 46, "Logging & Monitoring", [], "cloud_monitoring", st("Cloud Logging & Monitoring"))
    s.box(625, 858, 300, 46, "Audit log & Dataplex lineage", [], "dataplex", st("Audit log & Dataplex lineage"))
    s.box(940, 858, 300, 46, "Preview / live split + checks", [], "cloud_build", st("Preview / live split + smoke checks"))
    s.legend(950, [("live", "Live today"), ("next", "Next"), ("simulated", "Simulated in the demo"), ("flow", "runs today"), ("nextline", "planned connection")])
    return s.render()


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "today.svg").write_text(today(), encoding="utf-8")
    (OUT / "target.svg").write_text(target(), encoding="utf-8")
    print("wrote", OUT / "today.svg", OUT / "target.svg")
