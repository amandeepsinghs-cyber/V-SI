"""Printable page for a Vi report (work completion, incident or shift). Data comes from the Vi request log and verified SOPs."""
from __future__ import annotations

from html import escape as e
from typing import Any

_CSS = """body{font-family:Inter,Roboto,Arial,sans-serif;margin:0;background:#f4f6f9;color:#0f172a}
.page{max-width:860px;margin:24px auto;background:#fff;border:1px solid #e2e8f0;border-radius:18px;overflow:hidden}
.head{padding:22px 28px;background:linear-gradient(90deg,#005298,#2FD3C6,#71B32F);color:#fff}
.head h1{margin:0;font-size:22px}.head p{margin:4px 0 0;font-size:13px;opacity:.95}
.sec{padding:18px 28px;border-top:1px solid #eef2f7}.sec h2{font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:#005298;margin:0 0 10px}
.kpis{display:flex;gap:10px;flex-wrap:wrap}.kpi{flex:1;min-width:110px;border:1px solid #e2e8f0;border-radius:12px;padding:10px 12px}
.kpi b{display:block;font-size:20px}.kpi span{font-size:11px;color:#64748b}
table{width:100%;border-collapse:collapse;font-size:13px}td,th{text-align:left;padding:7px 8px;border-bottom:1px solid #eef2f7;vertical-align:top}
th{font-size:11px;color:#64748b;text-transform:uppercase}.note{font-size:12px;color:#64748b}
.btn{display:inline-block;margin-right:8px;padding:9px 14px;border-radius:999px;background:#0f172a;color:#fff;font-size:13px;text-decoration:none;border:0;cursor:pointer}
.btn.alt{background:#e8f0fe;color:#1a73e8}@media print{.noprint{display:none}body{background:#fff}.page{border:0;margin:0}}"""


def _rows(pairs: list[tuple[str, Any]]) -> str:
    return "".join(f"<tr><th>{e(k)}</th><td>{e(str(v))}</td></tr>" for k, v in pairs if v not in (None, "", []))


def render(rep: dict[str, Any]) -> str:
    k = rep.get("kpis") or {}
    job = rep.get("job") or {}
    out = [f"<!doctype html><html lang='en'><head><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
           f"<title>{e(rep.get('title', 'Vi report'))} {e(rep.get('reportId', ''))}</title><style>{_CSS}</style></head><body><div class='page'>",
           f"<div class='head'><h1>{e(rep.get('title', 'Vi report'))}</h1><p>{e(rep.get('reportId', ''))} · {e(rep.get('site', ''))} · "
           f"{e(rep.get('shift', ''))} · {e(rep.get('date', ''))}</p><p>Prepared by {e(rep.get('preparedBy', 'Vi'))} for {e(rep.get('requestedBy', ''))}</p></div>",
           f"<div class='sec'><h2>Summary</h2><p>{e(rep.get('summary') or '')}</p></div>"]
    if rep.get("type") == "shift":
        out.append("<div class='sec'><h2>Numbers</h2><div class='kpis'>" + "".join(
            f"<div class='kpi'><b>{e(str(k.get(key, 0) if k.get(key) is not None else '—'))}</b><span>{label}</span></div>"
            for key, label in (("requests", "Requests"), ("approved", "Approved"), ("pending", "Pending"), ("rejected", "Rejected"), ("p1", "Priority 1"),
                               ("avgMinutesToDecision", "Avg minutes to decide"))) + "</div></div>")
    reqs = rep.get("requests") or []
    if reqs:
        out.append("<div class='sec'><h2>Requests</h2><table><tr><th>ID</th><th>What</th><th>Priority</th><th>Status</th><th>Approver</th></tr>" + "".join(
            f"<tr><td>{e(str(r.get('requestId', '')))}</td><td><b>{e(str(r.get('title', '')))}</b><br>{e(str(r.get('finding') or ''))}</td>"
            f"<td>{e(str(r.get('priority', '')))}</td><td>{e(str(r.get('statusLabel') or r.get('status') or ''))}</td><td>{e(str(r.get('approver') or ''))}</td></tr>"
            for r in reqs) + "</table></div>")
        cites = [c for r in reqs for c in (r.get("citations") or [])]
        if cites:
            out.append("<div class='sec'><h2>Safety-verified SOP lines</h2><table>" + "".join(
                f"<tr><th>{e(str(c.get('sopId', '')))} · line {e(str(c.get('n', '')))}</th><td>{e(str(c.get('text', '')))}</td></tr>" for c in cites) + "</table></div>")
    if job:
        m = job.get("machine") or {}
        out.append("<div class='sec'><h2>Job</h2><table>" + _rows([("Machine", m.get("name") if isinstance(m, dict) else m),
                   ("Parts", ", ".join(f"{p.get('materialCode', '')} {p.get('description', '')}".strip() for p in (job.get("parts") or []))),
                   ("What fixed it", (job.get("closure") or {}).get("fix")), ("Minutes", (job.get("closure") or {}).get("minutes")),
                   ("Past fix used", (job.get("pastFix") or {}).get("verifiedFix"))]) + "</table></div>")
        if job.get("timeline"):
            out.append("<div class='sec'><h2>Timeline</h2><table>" + "".join(
                f"<tr><th>{e(str(t.get('at', '')))}</th><td>{e(str(t.get('status', '')).replace('_', ' '))} · {e(str(t.get('by') or ''))}"
                f"{' · ' + e(str(t.get('note'))) if t.get('note') else ''}</td></tr>" for t in job["timeline"]) + "</table></div>")
    em = rep.get("email") or {}
    mailto = f"mailto:{e(em.get('to', ''))}?subject={e(em.get('subject', ''))}"
    out.append(f"<div class='sec noprint'><button class='btn' onclick='window.print()'>Print or save as PDF</button>"
               f"<a class='btn alt' href=\"{mailto}\">Draft an email</a><p class='note'>The email button opens a draft in your mail app. "
               f"Vi does not send email by itself.</p></div>")
    out.append(f"<div class='sec'><p class='note'>{e(rep.get('dataNote') or '')}</p></div></div></body></html>")
    return "".join(out)
