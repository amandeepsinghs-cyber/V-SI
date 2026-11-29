#!/usr/bin/env python3
"""
extract_vedanta_personas.py — Deterministic Markdown -> JSON/JS extractor for Vedanta V-SI personas.

Reads:   persona_system/dossiers/P*.md
         persona_system/HOLISTIC_VEDANTA_ROSTER.md (optional metadata enrichment)
         persona_system/persona_registry.json
Writes:  persona_system/data/persona_research.json
         persona_system/data/persona_research.js
         persona_system/data/personas/index.{json,js} + Pxx.{json,js}
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
DOSSIERS_DIR = BASE / "dossiers"
ROSTER_FILE = BASE / "HOLISTIC_VEDANTA_ROSTER.md"
REGISTRY_FILE = BASE / "persona_registry.json"
OUT_JSON = BASE / "data" / "persona_research.json"
OUT_JS = BASE / "data" / "persona_research.js"

MIN_ACTIONS = 15

VALID_CADRES = {
    "internal",
    "third_party_cat_a",
    "third_party_cat_b",
    "third_party_cat_c",
}
VALID_CONNECTIVITY = {
    "blackout_underground",
    "intermittent_yard_pit",
    "connected_plant",
}
VALID_MODALITIES = {
    "voice",
    "camera_vision",
    "sop_line_cite",
    "drona_memory",
    "offline_sync",
    "e_ptw",
}

_MATH_SYMBOLS = {
    r"\phi": "φ", r"\Phi": "Φ", r"\rho": "ρ", r"\Delta": "Δ", r"\delta": "δ",
    r"\sigma": "σ", r"\mu": "μ", r"\lambda": "λ", r"\alpha": "α", r"\beta": "β",
    r"\gamma": "γ", r"\theta": "θ", r"\omega": "ω", r"\pi": "π", r"\eta": "η",
    r"\tau": "τ", r"\epsilon": "ε", r"\times": "×", r"\pm": "±", r"\approx": "≈",
    r"\leq": "≤", r"\geq": "≥", r"\le": "≤", r"\ge": "≥", r"\neq": "≠",
    r"\cdot": "·", r"\to": "→", r"\circ": "°",
    r"\%": "%", r"\,": " ", r"\;": " ", r"\ ": " ",
}
_DOLLAR_SENTINEL = "\u0000USD\u0000"
_TAB_MANGLED = re.compile(r"\t(ext|imes|heta)\b")


def repair_source(raw: str) -> str:
    return _TAB_MANGLED.sub(lambda m: "\\t" + m.group(1), raw)


def _demath(fragment: str) -> str:
    s = fragment
    s = re.sub(r"_\{([^{}]*)\}", r"\1", s)
    s = re.sub(r"\^\{([^{}]*)\}", r"^\1", s)
    s = re.sub(r"\\frac\{([^{}]*)\}\{([^{}]*)\}", r"\1 / \2", s)
    s = re.sub(r"\\text\{([^{}]*)\}", r"\1", s)
    s = re.sub(r"\\mathrm\{([^{}]*)\}", r"\1", s)
    for tex in sorted(_MATH_SYMBOLS, key=len, reverse=True):
        s = re.sub(re.escape(tex) + r"\s?", _MATH_SYMBOLS[tex], s)
    s = re.sub(r"_\{([^}]*)\}", r"\1", s)
    s = re.sub(r"_([A-Za-z0-9])", r"\1", s)
    s = re.sub(r"\^\{([^}]*)\}", r"^\1", s)
    s = s.replace("{", "").replace("}", "")
    s = re.sub(r"\\([A-Za-z]+)", r"\1", s)
    return s.strip()


def demath(text: str) -> str:
    if not text or "$" not in text:
        return text
    protected = text.replace(r"\$", _DOLLAR_SENTINEL)
    converted = re.sub(r"\$([^$]+)\$", lambda m: _demath(m.group(1)), protected)
    if "$" in converted or re.search(r"\\[A-Za-z]", converted):
        converted = _demath(converted.replace("$", ""))
    return converted.replace(_DOLLAR_SENTINEL, "$")


def clean(text: str | None) -> str:
    if text is None:
        return ""
    s = text.replace("\r", "")
    s = demath(s)
    s = s.replace("`", "")
    s = re.sub(r"\*\*(.+?)\*\*", r"\1", s)
    s = re.sub(r"(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)", r"\1", s)
    s = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", s)
    s = re.sub(r"\s+", " ", s)
    return s.strip()


def split_cells(line: str) -> list[str]:
    body = line.strip()
    if body.startswith("|"):
        body = body[1:]
    if body.endswith("|"):
        body = body[:-1]
    parts, buf, esc = [], [], False
    for ch in body:
        if esc:
            buf.append(ch)
            esc = False
        elif ch == "\\":
            esc = True
            buf.append(ch)
        elif ch == "|":
            parts.append("".join(buf))
            buf = []
        else:
            buf.append(ch)
    parts.append("".join(buf))
    return [p.strip() for p in parts]


def is_separator(line: str) -> bool:
    return bool(re.match(r"^\s*\|[\s:\-|]+\|\s*$", line))


def parse_table(lines: list[str], start: int) -> tuple[list[list[str]], int]:
    rows, i = [], start
    while i < len(lines) and lines[i].lstrip().startswith("|"):
        if not is_separator(lines[i]):
            rows.append(split_cells(lines[i]))
        i += 1
    return rows, i


def find_tables(block: str) -> list[list[list[str]]]:
    lines = block.split("\n")
    tables, i = [], 0
    while i < len(lines):
        if lines[i].lstrip().startswith("|"):
            rows, i = parse_table(lines, i)
            if len(rows) >= 2:
                tables.append(rows)
        else:
            i += 1
    return tables


def sections(text: str, level: int = 2) -> dict[str, str]:
    marker = "#" * level
    pattern = re.compile(rf"^{marker} (?!#)(.*)$", re.M)
    out, matches = {}, list(pattern.finditer(text))
    for idx, m in enumerate(matches):
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(text)
        out[m.group(1).strip()] = text[m.end():end]
    return out


def section_like(secs: dict[str, str], *needles: str) -> str:
    for heading, body in secs.items():
        low = heading.lower()
        if all(n.lower() in low for n in needles):
            return body
    return ""


def labelled(block: str, label: str) -> str:
    pattern = re.compile(
        rf"^\s*\*?\s*\*\*{re.escape(label)}\*\*\s*:?\s*(.*?)(?=\n\s*\n|\n\s*\*\s*\*\*|\n#{{1,4}} |\Z)",
        re.S | re.M,
    )
    m = pattern.search(block)
    return clean(m.group(1)) if m else ""


def load_registry() -> dict:
    if not REGISTRY_FILE.exists():
        return {}
    return json.loads(REGISTRY_FILE.read_text(encoding="utf-8")).get("personas", {})


def parse_roster() -> dict[str, dict]:
    if not ROSTER_FILE.exists():
        return {}
    text = ROSTER_FILE.read_text(encoding="utf-8", errors="replace")
    roster: dict[str, dict] = {}
    header: list[str] | None = None
    for line in text.split("\n"):
        if not line.lstrip().startswith("|") or is_separator(line):
            continue
        cells = split_cells(line)
        if header is None and cells and clean(cells[0]).upper() == "ID":
            header = [clean(c).lower() for c in cells]
            continue
        if header is None or not re.match(r"^\*{0,2}P\d+\*{0,2}$", cells[0].strip()):
            continue
        row = {header[i]: cells[i] for i in range(min(len(header), len(cells)))}
        pid = clean(row.get("id", ""))
        roster[pid] = {
            "id": pid,
            "title": clean(row.get("canonical persona", "") or row.get("title", "")),
            "person": clean(row.get("illustrative name", "") or row.get("person", "")),
            "segment": clean(row.get("segment", "")),
            "cadre": clean(row.get("cadre", "")).lower(),
            "tier": clean(row.get("tier", "Core")),
            "standards": clean(row.get("governing standards", "") or row.get("standard anchor", "")),
            "agentFocus": clean(row.get("candidate agent focus", "") or row.get("agent focus", "")),
        }
    return roster


def parse_frontmatter(text: str) -> dict:
    head = text.split("\n## ", 1)[0]
    out: dict = {}
    for key, field in [
        ("Persona ID", "id"),
        ("Canonical Name", "title"),
        ("Industry Aliases", "aliases"),
        ("Value Chain Segment", "segment"),
        ("Physical Operational Setting", "setting"),
        ("Workforce Cadre", "cadre"),
        ("Typical Qualification", "qualification"),
        ("Connectivity Zone", "connectivityZone"),
        ("Primary Languages", "languages"),
        ("V-SI Modalities", "vsiModalities"),
    ]:
        m = re.search(rf"\*\*{re.escape(key)}\*\*\s*:\s*(.+)", head)
        out[field] = clean(m.group(1)) if m else ""

    out["aliases"] = [a.strip() for a in out["aliases"].split(",") if a.strip()]
    out["languages"] = [a.strip() for a in out["languages"].split(",") if a.strip()]
    out["vsiModalities"] = [a.strip().lower() for a in out["vsiModalities"].split(",") if a.strip()]
    out["cadre"] = out["cadre"].lower().strip()
    out["connectivityZone"] = out["connectivityZone"].lower().strip()

    m = re.match(r"^#\s+Persona Research:\s*(.+)", text.strip())
    if m and not out["title"]:
        out["title"] = clean(m.group(1))
    return out


def parse_status(block: str) -> dict:
    sub = sections(block, 3)
    headline_raw = section_like(sub, "headline")
    headline = " ".join(
        clean(ln.lstrip("> ").strip())
        for ln in headline_raw.split("\n")
        if ln.strip().startswith(">")
    ).strip()

    rollup = {}
    for table in find_tables(section_like(sub, "confidence")):
        for row in table[1:]:
            if len(row) >= 2:
                rollup[clean(row[0])] = clean(row[1])
    info_asym = (
        rollup.get("Information Asymmetry Gap")
        or rollup.get("Information Asymmetry")
        or ""
    )
    return {
        "headline": headline,
        "informationAsymmetry": info_asym,
        "confidence": rollup,
    }


def parse_role(block: str) -> dict:
    before_sub = block.split("\n### ", 1)[0]
    not_owned = []
    for table in find_tables(before_sub):
        head = [clean(c).lower() for c in table[0]]
        if head and "not" in head[0]:
            not_owned = [
                {"task": clean(r[0]), "owner": clean(r[1])}
                for r in table[1:] if len(r) >= 2
            ]
            break

    variants = []
    vm = re.search(r"\*\*Variants\*\*\s*:?\s*\n((?:\s*[\*\-]\s+.*\n?)+)", block)
    if vm:
        for ln in vm.group(1).split("\n"):
            if not re.match(r"^\s*[\*\-]\s+", ln):
                continue
            item = re.sub(r"^\s*[\*\-]\s+", "", ln).strip()
            nm = re.match(r"\*\*(.+?)\*\*\s*:?\s*(.*)", item)
            variants.append(
                {"name": clean(nm.group(1)), "detail": clean(nm.group(2))}
                if nm else {"name": "", "detail": clean(item)}
            )

    where = {}
    for table in find_tables(section_like(sections(block, 3), "where the work")):
        for row in table[1:]:
            if len(row) >= 2:
                where[clean(row[0])] = clean(row[1])

    return {
        "oneLine": labelled(before_sub, "One Line"),
        "whyItMatters": labelled(before_sub, "Why Their Output Matters"),
        "notOwned": not_owned,
        "variants": variants,
        "titleCheck": labelled(before_sub, "Title Check"),
        "whereTheWorkHappens": where,
    }


def parse_standards(block: str) -> dict:
    sub = sections(block, 3)
    standards = []
    std_sec = section_like(sub, "sponsoring") or section_like(sub, "competency")
    for ln in std_sec.split("\n"):
        m = re.match(r"^\s*\d+\.\s*(.+)", ln)
        if not m:
            continue
        item = m.group(1)
        km = re.match(r"\*{0,2}`?\[([^\]]+)\]`?\*{0,2}\s*:?\s*(.*)", item.strip())
        standards.append(
            {"key": clean(km.group(1)), "citation": clean(km.group(2))}
            if km else {"key": "", "citation": clean(item)}
        )

    vendors = []
    v_sec = section_like(sub, "vendor") or section_like(sub, "incumbent")
    for table in find_tables(v_sec):
        for row in table[1:]:
            if len(row) >= 4:
                vendors.append({
                    "product": clean(row[0]),
                    "module": clean(row[1]),
                    "solves": clean(row[2]),
                    "gap": clean(row[3]),
                })
    return {"standards": standards, "vendorGaps": vendors}


def _parse_agent_ref(cell: str, bucket: str) -> tuple[int | None, str, str]:
    raw = clean(cell)
    m = re.search(r"Agent\s+(\d+)", raw, re.I)
    if m:
        return int(m.group(1)), "agent", raw
    low = raw.lower()
    if bucket == "B2" or "monolith" in low or "system" in low:
        return None, "monolith", raw
    if bucket == "B3" or "human" in low:
        return None, "human", raw
    if bucket == "B1":
        return None, "agent", raw
    return None, "none", raw


def parse_actions(block: str) -> tuple[list[dict], dict]:
    detail: dict[str, dict] = {}
    analysis = section_like(sections(block, 3), "action analysis")
    if analysis:
        current: list[str] = []
        for ln in analysis.split("\n"):
            top = re.match(
                r"^\s*[\*\-]\s+\*\*(A\d+(?:\s*(?:&|and|,|/|\+)\s*A\d+)*)"
                r"\s*·\s*(.+?)\*\*\s*:?\s*$",
                ln,
            )
            if top:
                current = re.findall(r"A\d+", top.group(1))
                label = clean(top.group(2))
                for code in current:
                    detail[code] = {"label": label}
                continue
            if current:
                sub = re.match(
                    r"^\s+[\*\-]\s+\*{1,2}(Today|Failure Mode|Agent|Agent Candidate)\*{1,2}\s*:?\s*(.*)",
                    ln,
                )
                if sub:
                    key = {
                        "Today": "today",
                        "Failure Mode": "failureMode",
                        "Agent": "agentNote",
                        "Agent Candidate": "agentNote",
                    }[sub.group(1)]
                    value = clean(sub.group(2))
                    for code in current:
                        detail[code][key] = value

    actions = []
    for table in find_tables(block):
        head = [clean(c).lower() for c in table[0]]
        if not (len(head) >= 8 and "action" in head[1]):
            continue
        for row in table[1:]:
            if len(row) < 9 or not re.match(r"^\*{0,2}A\d+\*{0,2}$", row[0].strip()):
                continue
            code = clean(row[0])
            bucket = clean(row[4]).upper()
            ref, owner, label = _parse_agent_ref(row[8], bucket)
            entry = {
                "code": code,
                "action": clean(row[1]),
                "source": clean(row[2]),
                "scope": clean(row[3]),
                "bucket": bucket,
                "freq": clean(row[5]),
                "time": clean(row[6]),
                "friction": clean(row[7]).lower(),
                "agentRef": ref,
                "owner": owner,
                "agentLabel": label,
            }
            entry.update(detail.get(code, {}))
            if entry["agentRef"] is None and entry.get("agentNote"):
                m_note = re.search(r"Agent\s+(\d+)", entry["agentNote"], re.I)
                if m_note and bucket == "B1":
                    entry["agentRef"] = int(m_note.group(1))
            actions.append(entry)
        if actions:
            break
    return actions, detail


def parse_agents(block: str) -> list[dict]:
    agents = []
    pattern = re.compile(r"^### Agent (\d+)\s*:\s*(.+)$", re.M)
    matches = list(pattern.finditer(block))
    for idx, m in enumerate(matches):
        end = matches[idx + 1].start() if idx + 1 < len(matches) else len(block)
        body = block[m.end():end]
        agents.append({
            "n": int(m.group(1)),
            "name": clean(m.group(2)),
            "oneLine": labelled(body, "In One Line"),
            "frictionSolved": labelled(body, "Friction Solved"),
            "reads": labelled(body, "Reads"),
            "does": labelled(body, "Does"),
            "returns": labelled(body, "Returns"),
            "stopsAt": labelled(body, "Stops At"),
            "failureModes": labelled(body, "Failure Modes & Safety Envelopes"),
        })
    return agents


def _hours(cell: str) -> float | None:
    m = re.search(r"([\d.]+)\s*(?:hours?|hrs?)", clean(cell), re.I)
    return float(m.group(1)) if m else None


def _col_index(head: list[str], *needles: str) -> int | None:
    for i, h in enumerate(head):
        for n in needles:
            if n in h:
                return i
    return None


def parse_value_model(block: str) -> dict:
    rows, total = [], None
    for table in find_tables(block):
        head = [clean(c).lower() for c in table[0]]
        if len(head) < 5:
            continue
        i_before = _col_index(head, "baseline", "before")
        i_after = _col_index(head, "review", "after")
        i_saved = _col_index(head, "net unit", "saved")
        if i_before is None or i_after is None or i_saved is None:
            continue
        i_unit = _col_index(head, "unit of work", "unit")
        i_friction = _col_index(head, "friction")

        def cell(row: list[str], idx: int | None) -> str:
            return row[idx] if idx is not None and idx < len(row) else ""

        for row in table[1:]:
            if len(row) < 5:
                continue
            entry = {
                "agent": clean(row[0]),
                "unit": clean(cell(row, i_unit)),
                "beforeHours": _hours(cell(row, i_before)),
                "afterHours": _hours(cell(row, i_after)),
                "savedHours": _hours(cell(row, i_saved)),
                "frictionRemoved": clean(cell(row, i_friction)),
            }
            if "total" in entry["agent"].lower():
                entry["label"] = entry.pop("agent")
                total = entry
            else:
                rows.append(entry)
        break

    rule = ""
    rm = re.search(r"^>\s*\*\*Rule\*\*\s*:?\s*(.+)$", block, re.M)
    if rm:
        rule = clean(rm.group(1))
    return {"rule": rule, "rows": rows, "total": total}


def parse_citations(block: str) -> dict:
    sub = sections(block, 3)
    citations = []
    for table in find_tables(section_like(sub, "citations")):
        for row in table[1:]:
            if len(row) >= 5:
                citations.append({
                    "key": clean(row[0]),
                    "citation": clean(row[1]),
                    "locator": clean(row[2]),
                    "type": clean(row[3]),
                    "supports": clean(row[4]),
                })

    neg = section_like(sub, "negative search")
    return {
        "citations": citations,
        "negativeSearch": {
            "searched": labelled(neg, "Searched"),
            "result": labelled(neg, "Result"),
        },
    }


def parse_lines(block: str) -> dict:
    sub = sections(block, 3)
    line = labelled(block, "The Line")
    if not line:
        line_block = section_like(sub, "the line")
        quoted = " ".join(
            ln.lstrip("> ").strip()
            for ln in line_block.split("\n")
            if ln.strip().startswith(">")
        ).strip()
        line = clean(quoted)

    questions: list[str] = []
    qm = re.search(r"\*\*Open Questions[^*]*\*\*\s*:?\s*\n((?:\s+[\*\-]\s+.*\n?)+)", block)
    if qm:
        questions = [
            clean(re.sub(r"^\s*[\*\-]\s+", "", ln).strip())
            for ln in qm.group(1).split("\n")
            if re.match(r"^\s*[\*\-]\s+", ln)
        ]
    if not questions:
        q_block = section_like(sub, "open questions")
        for ln in q_block.split("\n"):
            m = re.match(r"^\s*\d+\.\s+(.*)", ln)
            if m:
                questions.append(clean(m.group(1)))
            elif re.match(r"^\s*[\*\-]\s+", ln):
                questions.append(clean(re.sub(r"^\s*[\*\-]\s+", "", ln)))
    return {"line": line, "openQuestions": [q for q in questions if q]}


def parse_dossier(path: Path, roster: dict[str, dict] | None = None, registry: dict | None = None) -> dict:
    if roster is None:
        roster = parse_roster()
    if registry is None:
        registry = load_registry()

    text = path.read_text(encoding="utf-8", errors="replace").replace("\r\n", "\n")
    text = repair_source(text)
    secs = sections(text, 2)

    front = parse_frontmatter(text)
    pid = front["id"] or path.name.split("_")[0]
    meta = roster.get(pid, {})
    reg = registry.get(pid, {})

    actions, _ = parse_actions(section_like(secs, "Operational Actions"))
    agents = parse_agents(section_like(secs, "Candidate Agent Deep-Dive"))
    for a in agents:
        a["agentId"] = f"VSI-{pid}-A{a['n']:02d}"

    title = front["title"] or meta.get("title", "")
    initials = "".join(w[0] for w in re.findall(r"[A-Za-z]+", title)[:2]).upper()
    cadre = front["cadre"] or reg.get("cadre", "") or meta.get("cadre", "")

    return {
        "id": pid,
        "title": title,
        "aliases": front["aliases"],
        "segment": meta.get("segment", "") or front["segment"],
        "segmentLong": front["segment"],
        "setting": front["setting"],
        "cadre": cadre,
        "isThirdParty": cadre.startswith("third_party"),
        "qualification": front["qualification"] or reg.get("qualification", ""),
        "connectivityZone": front["connectivityZone"] or reg.get("connectivityZone", ""),
        "languages": front["languages"] or reg.get("languages", []),
        "vsiModalities": front["vsiModalities"] or reg.get("vsiModalities", []),
        "tier": meta.get("tier", "Core"),
        "core20": True,
        "governingStandards": meta.get("standards", ""),
        "agentFocus": meta.get("agentFocus", ""),
        "sourceFile": path.name,
        "person": reg.get("person") or meta.get("person", ""),
        "avatar": f"avatars/{pid}_persona.jpg",
        "thumb": f"avatars/thumbs/{pid}_thumb.jpg",
        "initials": initials,
        "domains": reg.get("domains", []),
        "primaryDomain": reg.get("primaryDomain", ""),
        "crossCutting": reg.get("crossCutting", False),
        "groups": reg.get("groups", {}),
        "valueSplit": reg.get("valueSplit", {}),
        **parse_status(section_like(secs, "Status")),
        "role": parse_role(section_like(secs, "The Role")),
        **parse_standards(section_like(secs, "Sources", "Competency")),
        "actions": actions,
        "agents": agents,
        "valueModel": parse_value_model(section_like(secs, "Value Model")),
        **parse_citations(section_like(secs, "Citations")),
        **parse_lines(section_like(secs, "Lines Worth Remembering")),
    }


INDEX_FIELDS = (
    "id", "title", "person", "segment", "segmentLong", "cadre", "isThirdParty",
    "qualification", "connectivityZone", "languages", "vsiModalities",
    "informationAsymmetry", "tier", "core20", "aliases", "avatar", "thumb",
    "initials", "agentFocus", "governingStandards", "domains", "primaryDomain",
    "crossCutting", "groups", "valueSplit",
)


def _index_entry(rec: dict) -> dict:
    entry = {k: rec.get(k) for k in INDEX_FIELDS}
    total = (rec.get("valueModel") or {}).get("total") or {}
    entry["actionCount"] = len(rec.get("actions") or [])
    entry["agentCount"] = len(rec.get("agents") or [])
    entry["savedHours"] = total.get("savedHours")
    entry["agentNames"] = [a.get("name", "") for a in (rec.get("agents") or [])]
    return entry


def write_outputs(records: list[dict], out_json: Path, out_js: Path, prune: bool = True) -> None:
    payload = {
        "generatedBy": "persona_system/scripts/extract_vedanta_personas.py",
        "personaCount": len(records),
        "personas": records,
    }
    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    out_js.write_text(
        "window.PERSONA_RESEARCH = "
        + json.dumps(payload, indent=2, ensure_ascii=False)
        + ";\nwindow.PERSONA_RESEARCH_BY_ID = (window.PERSONA_RESEARCH.personas || [])"
        ".reduce(function(a, p){ a[p.id] = p; return a; }, {});\n",
        encoding="utf-8",
    )

    outdir = out_json.parent / "personas"
    outdir.mkdir(parents=True, exist_ok=True)
    index = [_index_entry(r) for r in records]
    if not prune and (outdir / "index.json").exists():
        fresh = {e["id"]: e for e in index}
        old = json.loads((outdir / "index.json").read_text(encoding="utf-8"))
        merged = {e["id"]: e for e in old}
        merged.update(fresh)
        index = [merged[k] for k in sorted(merged, key=lambda s: int(re.sub(r"\D", "", s) or 0))]

    (outdir / "index.json").write_text(json.dumps(index, indent=2, ensure_ascii=False), encoding="utf-8")
    (outdir / "index.js").write_text(
        "window.PERSONA_INDEX = " + json.dumps(index, indent=2, ensure_ascii=False) + ";\n",
        encoding="utf-8",
    )
    for rec in records:
        pid = rec["id"]
        blob = json.dumps(rec, indent=2, ensure_ascii=False)
        (outdir / f"{pid}.json").write_text(blob, encoding="utf-8")
        (outdir / f"{pid}.js").write_text(
            "window.PERSONA_DETAIL = window.PERSONA_DETAIL || {};\n"
            f"window.PERSONA_DETAIL[{json.dumps(pid)}] = {blob};\n",
            encoding="utf-8",
        )
    if prune:
        keep = {"index.js", "index.json"} | {
            f"{r['id']}{ext}" for r in records for ext in (".js", ".json")
        }
        for p in outdir.iterdir():
            if p.is_file() and p.name not in keep:
                p.unlink()


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--only", nargs="*", metavar="Pnn")
    ap.add_argument("--check-only", action="store_true", help="Parse and check without writing outputs")
    args = ap.parse_args()

    roster = parse_roster()
    registry = load_registry()
    wanted = {p.upper() for p in args.only} if args.only else None
    files = sorted(f for f in DOSSIERS_DIR.glob("P*.md") if re.match(r"^P\d+_", f.name))
    if wanted:
        files = [f for f in files if f.name.split("_")[0].upper() in wanted]
    if not files:
        print("No dossiers matched.", file=sys.stderr)
        return 2

    records = []
    for path in files:
        rec = parse_dossier(path, roster, registry)
        records.append(rec)
        b_counts: dict[str, int] = {}
        for a in rec["actions"]:
            b_counts[a["bucket"]] = b_counts.get(a["bucket"], 0) + 1
        b_str = " ".join(f"{k}:{v}" for k, v in sorted(b_counts.items()))
        tot = (rec.get("valueModel") or {}).get("total") or {}
        print(
            f"  {rec['id']}  {rec['title'][:32]:32s} [{rec['cadre']:17s}] "
            f"actions={len(rec['actions']):2d} ({b_str})  agents={len(rec['agents'])}  "
            f"saved={tot.get('savedHours')}h"
        )

    if not args.check_only:
        write_outputs(records, OUT_JSON, OUT_JS, prune=not args.only)
        print(f"Wrote {len(records)} persona records to {OUT_JSON.parent}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
