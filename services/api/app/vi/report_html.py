"""Printable executive HSE page for a Vi Incident, Dispatch, Work Completion or Shift Report."""
from __future__ import annotations

from html import escape as e
from typing import Any

_CSS = """body{font-family:Inter,Roboto,Arial,sans-serif;margin:0;background:#f4f6f9;color:#0f172a;line-height:1.5}
.page{max-width:920px;margin:24px auto;background:#fff;border:1px solid #e2e8f0;border-radius:18px;overflow:hidden;box-shadow:0 4px 20px rgba(15,23,42,.06)}
.head{padding:24px 28px;background:linear-gradient(120deg,#003d73,#005298 55%,#00A651);color:#fff}
.head h1{margin:0;font-size:22px;letter-spacing:-.01em}.head p{margin:5px 0 0;font-size:13px;opacity:.94}
.badges{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.badge{display:inline-block;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:700;background:rgba(255,255,255,.18);color:#fff}
.badge.p1{background:#dc2626}.badge.ok{background:#16a34a}
.sec{padding:18px 28px;border-top:1px solid #eef2f7}
.sec h2{font-size:12px;letter-spacing:.07em;text-transform:uppercase;color:#005298;margin:0 0 12px}
.kpis{display:flex;gap:10px;flex-wrap:wrap}.kpi{flex:1;min-width:110px;border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px;background:#f8fafc}
.kpi b{display:block;font-size:19px}.kpi span{font-size:11px;color:#64748b}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px}
.card{border:1px solid #e2e8f0;border-radius:12px;padding:12px 14px;background:#f8fafc}
.card .lbl{font-size:10.5px;text-transform:uppercase;font-weight:700;color:#64748b;letter-spacing:.04em}
.card .val{font-size:13px;font-weight:600;color:#0f172a;margin-top:3px}
.media-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}
.media-box{border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;background:#0f172a}
.media-box img,.media-box video{width:100%;max-height:320px;object-fit:contain;display:block;background:#0f172a}
.media-cap{padding:7px 10px;font-size:11px;color:#e2e8f0;background:#1e293b;font-weight:600}
ul.steps{margin:0;padding-left:18px;font-size:13px}ul.steps li{margin-bottom:5px}
table{width:100%;border-collapse:collapse;font-size:13px}td,th{text-align:left;padding:8px 10px;border-bottom:1px solid #eef2f7;vertical-align:top}
th{font-size:11px;color:#64748b;text-transform:uppercase;width:210px}.note{font-size:12px;color:#64748b}
.btn{display:inline-block;margin-right:8px;padding:9px 16px;border-radius:999px;background:#0f172a;color:#fff;font-size:13px;font-weight:700;text-decoration:none;border:0;cursor:pointer}
.btn.alt{background:#e8f0fe;color:#1a73e8}
@media print{.noprint{display:none}body{background:#fff}.page{border:0;margin:0;box-shadow:none}}"""


def _rows(pairs: list[tuple[str, Any]]) -> str:
    return "".join(f"<tr><th>{e(k)}</th><td>{e(str(v))}</td></tr>" for k, v in pairs if v not in (None, "", []))


def render(rep: dict[str, Any]) -> str:
    k = rep.get("kpis") or {}
    job = rep.get("job") or {}
    reqs = rep.get("requests") or []
    primary = reqs[0] if reqs else {}
    gps = rep.get("gpsZone") or {}
    photos = list(rep.get("photos") or primary.get("photos") or [])
    videos = list(rep.get("videos") or primary.get("videos") or [])
    completed = list(rep.get("completedSteps") or [])
    can_local = rep.get("canHandleLocally", True)

    prio = primary.get("priority") or ("P1" if k.get("p1") else "P2")
    badges = [
        f"<span class='badge {'p1' if prio == 'P1' else ''}'>{e(prio)} PRIORITY</span>",
        f"<span class='badge ok'>{e(primary.get('statusLabel') or rep.get('kind') or 'REPORT')}</span>",
    ]
    if not can_local:
        badges.append("<span class='badge p1'>NON-ACTIONABLE HAZARD · IMMEDIATE TEAM DISPATCH</span>")
    if rep.get("queueName"):
        badges.append(f"<span class='badge'>Queue: {e(rep['queueName'])}</span>")

    out = [
        f"<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
        f"<title>{e(rep.get('title', 'Vi report'))} {e(rep.get('reportId', ''))}</title><style>{_CSS}</style></head><body><div class='page'>",
        f"<div class='head'><h1>{e(rep.get('title', 'Vi report'))}</h1>"
        f"<p>{e(rep.get('reportId', ''))} · {e(rep.get('site', ''))} · Shift {e(rep.get('shift', ''))} · {e(rep.get('date', ''))}</p>"
        f"<p>Prepared by {e(rep.get('preparedBy', 'Vi'))} · Requested by {e(rep.get('requestedBy', ''))}</p>"
        f"<div class='badges'>{''.join(badges)}</div></div>",
        f"<div class='sec'><h2>1. Executive Summary &amp; Classification</h2><p style='margin:0 0 12px;font-size:14px;'>{e(rep.get('summary') or '')}</p>",
    ]

    if rep.get("incidentCause") or rep.get("immediateActions") or rep.get("correctivePreventive"):
        out.append("<div class='grid2'>")
        for lbl, txt in (
            ("Observed Hazard / Root Condition", rep.get("incidentCause")),
            ("Immediate Field Response", rep.get("immediateActions")),
            ("Dispatch & Corrective / Preventive Plan", rep.get("correctivePreventive")),
        ):
            if txt:
                out.append(f"<div class='card'><div class='lbl'>{e(lbl)}</div><div class='val'>{e(txt)}</div></div>")
        out.append("</div>")
    out.append("</div>")

    if gps:
        w = gps.get("weather") or {}
        stations = gps.get("extinguisher_stations") or []
        ext_html = "".join(
            f"<li><b>{e(s.get('type', ''))}</b> — {e(s.get('location', ''))} (<i>{e(s.get('safe_for', ''))}</i>)</li>"
            for s in stations[:3]
        )
        maps_url = gps.get("maps_url") or ""
        coord_txt = f"{gps.get('lat', '')}, {gps.get('lon', '')}" if gps.get("lat") is not None else ""
        out.append("<div class='sec'><h2>2. GPS Location, Facility Zone &amp; Assembly Point</h2><div class='grid2'>")
        out.append(f"<div class='card'><div class='lbl'>Building &amp; Sector Zone</div><div class='val'>{e(gps.get('building') or gps.get('name') or '')}</div></div>")
        out.append(f"<div class='card'><div class='lbl'>Safe Assembly Point</div><div class='val'>{e(gps.get('nearest_assembly') or 'Designated Muster Point')}</div></div>")
        out.append(f"<div class='card'><div class='lbl'>GPS Coordinates &amp; Telemetry</div><div class='val'>{e(coord_txt)} "
                   + (f"<a href='{e(maps_url)}' target='_blank'>View Map ↗</a>" if maps_url else "") + "</div></div>")
        if w.get("advisory"):
            out.append(f"<div class='card'><div class='lbl'>Ambient Weather &amp; Wind</div><div class='val'>{e(w['advisory'])}</div></div>")
        out.append("</div>")
        if ext_html:
            out.append(f"<div style='margin-top:10px;font-size:12.5px;'><strong>Mapped Site Fire Extinguishers Nearby:</strong><ul class='steps'>{ext_html}</ul></div>")
        out.append("</div>")

    if photos or videos:
        out.append("<div class='sec'><h2>3. Field Evidence — Incident Photos &amp; Video</h2><div class='media-grid'>")
        for idx, vu in enumerate(videos, 1):
            out.append(
                f"<div class='media-box'><video src='{e(vu)}' controls playsinline preload='metadata'></video>"
                f"<div class='media-cap'>Incident Video Clip #{idx} · <a href='{e(vu)}' style='color:#93c5fd' target='_blank'>Open / Download Video ↗</a></div></div>"
            )
        for idx, pu in enumerate(photos, 1):
            out.append(
                f"<div class='media-box'><a href='{e(pu)}' target='_blank'><img src='{e(pu)}' alt='Incident photo {idx}' /></a>"
                f"<div class='media-cap'>Incident Field Photo #{idx}</div></div>"
            )
        out.append("</div></div>")

    if completed:
        out.append("<div class='sec'><h2>4. Field Containment &amp; Safety Checklist Verified</h2><ul class='steps'>"
                   + "".join(f"<li>{e(st)}</li>" for st in completed) + "</ul></div>")

    if rep.get("type") == "shift":
        out.append("<div class='sec'><h2>Shift KPIs</h2><div class='kpis'>" + "".join(
            f"<div class='kpi'><b>{e(str(k.get(key, 0) if k.get(key) is not None else '—'))}</b><span>{label}</span></div>"
            for key, label in (("requests", "Requests"), ("approved", "Approved"), ("pending", "Pending"), ("rejected", "Rejected"), ("p1", "Priority 1"),
                               ("avgMinutesToDecision", "Avg min to decide"))) + "</div></div>")

    if reqs:
        out.append("<div class='sec'><h2>5. Dispatch Queue &amp; Corrective Actions</h2><table><tr><th>Ticket ID</th><th>Incident &amp; Finding</th><th>Priority</th><th>Status</th><th>Queue / Decision</th></tr>" + "".join(
            f"<tr><td><b>{e(str(r.get('requestId', '')))}</b></td><td><b>{e(str(r.get('title', '')))}</b><br>{e(str(r.get('finding') or ''))}"
            + (f"<br><b>Corrective Action:</b> {e(str(r.get('correctiveAction')))}" if r.get("correctiveAction") else "")
            + f"</td><td>{e(str(r.get('priority', '')))}</td><td>{e(str(r.get('statusLabel') or r.get('status') or ''))}</td>"
            f"<td>{e(str(r.get('queueName') or r.get('approver') or ''))}"
            + (f"<br><span class='note'>By {e(str(r.get('decidedBy')))}</span>" if r.get("decidedBy") else "")
            + "</td></tr>"
            for r in reqs) + "</table></div>")
        cites = [c for r in reqs for c in (r.get("citations") or [])]
        if cites:
            out.append("<div class='sec'><h2>6. Safety-Verified SOP Citations</h2><table>" + "".join(
                f"<tr><th>{e(str(c.get('sopId', '')))} · line {e(str(c.get('n', '')))}</th><td>{e(str(c.get('text', '')))}</td></tr>" for c in cites) + "</table></div>")

    if job:
        m = job.get("machine") or {}
        out.append("<div class='sec'><h2>7. Equipment, Materials &amp; Audit Timeline</h2><table>" + _rows([
            ("Machine / Zone", m.get("name") if isinstance(m, dict) else m),
            ("Spare Parts", ", ".join(f"{p.get('materialCode', '')} {p.get('description', '')}".strip() for p in (job.get("parts") or []))),
            ("Closure Resolution", (job.get("closure") or {}).get("fix")),
            ("Resolution Time (min)", (job.get("closure") or {}).get("minutes")),
            ("Supervisor Corrective Note", rep.get("correctiveAction")),
            ("Backend Knowledge Record", rep.get("continuousLearningId") or (job.get("pastFix") or {}).get("cardId")),
        ]) + "</table>")
        if job.get("timeline"):
            out.append("<table style='margin-top:12px;'>" + "".join(
                f"<tr><th>{e(str(t.get('at', '')))}</th><td><b>{e(str(t.get('status', '')).replace('_', ' ').title())}</b> · {e(str(t.get('by') or ''))}"
                f"{' · ' + e(str(t.get('note'))) if t.get('note') else ''}</td></tr>" for t in job["timeline"]) + "</table>")
        out.append("</div>")

    em = rep.get("email") or {}
    mailto = f"mailto:{e(em.get('to', ''))}?subject={e(em.get('subject', ''))}"
    out.append(f"<div class='sec noprint'><button class='btn' onclick='window.print()'>Print or Save as PDF</button>"
               f"<a class='btn alt' href=\"{mailto}\">Draft Email to Operations Head</a>"
               f"<p class='note'>Printable compliance report for HSE audit &amp; shift dispatch. Automatic SMTP sending requires admin Gmail delegation.</p></div>")
    out.append(f"<div class='sec'><p class='note'>{e(rep.get('dataNote') or '')}</p></div></div></body></html>")
    return "".join(out)
