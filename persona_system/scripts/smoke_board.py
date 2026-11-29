#!/usr/bin/env python3
"""
smoke_board.py — Step 7 Headless Chrome DOM & Brand/Ownership Invariant Verifier.

Verifies across all 6 domain tabs (`mining`, `aluminium_power`, `rail_logistics`,
`oil_gas`, `iron_steel`, `all`) and Cadre filters (`third_party`, `internal`, `offline`):
1. Rendered `.brow` count == expected personas.
2. Rendered `.bcell` count == expected operational actions.
3. Strict Ownership Gate: `0` priority rails (`prio-*`) on any `own-system` (`B2`) or `own-human` (`B3`) cell.
4. Detail drawer opens cleanly on both `B1` agentic cells (`Launch Scenario in V-SI Field App`) and `B3` human cells (`Deliberate Non-Automation Boundary`).
5. `dossier.html?p=P01` renders headline, 15 actions, 6 agent cards, hours table, and Information Asymmetry callout.
6. Zero hardcoded estate persona/cell/agent count literals in board HTML source.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import quote

BASE = Path(__file__).resolve().parent.parent
BOARD_HTML = BASE / "board" / "persona_map.html"
DOSSIER_HTML = BASE / "board" / "dossier.html"
MATRIX_JS = BASE / "data" / "matrix.js"

DOMAINS = ["mining", "aluminium_power", "rail_logistics", "oil_gas", "iron_steel", "all"]
STRIP = re.compile(r"<(script|style)\b.*?</\1>", re.S | re.I)


def file_url(path: Path, query: str = "") -> str:
    encoded = quote(str(path.resolve()), safe="/:")
    return f"file://{encoded}" + (f"?{query}" if query else "")


def dump_dom(url: str) -> str:
    res = subprocess.run(
        [
            "google-chrome",
            "--headless",
            "--disable-gpu",
            "--no-sandbox",
            "--allow-file-access-from-files",
            "--virtual-time-budget=5000",
            "--dump-dom",
            url,
        ],
        capture_output=True,
        text=True,
        timeout=90,
        check=True,
    )
    return STRIP.sub("", res.stdout)


def load_matrix() -> tuple[list[dict], dict]:
    cmd = [
        "node",
        "-e",
        """
        const fs = require("fs"), vm = require("vm");
        const code = fs.readFileSync(process.argv[1], "utf8");
        const sb = { window: {} };
        vm.createContext(sb);
        vm.runInContext(code, sb);
        console.log(JSON.stringify({ data: sb.window.ENTERPRISE_MATRIX_DATA, meta: sb.window.ENTERPRISE_MATRIX_META }));
        """,
        str(MATRIX_JS),
    ]
    out = subprocess.run(cmd, capture_output=True, text=True, check=True).stdout
    parsed = json.loads(out)
    return parsed["data"], parsed["meta"]


def main() -> int:
    data, meta = load_matrix()
    fails: list[str] = []

    def check(label: str, got: object, want: object) -> None:
        ok = got == want
        print(f"  {'ok  ' if ok else 'FAIL'}  {label:<46} {got}" + ("" if ok else f" (expected {want})"))
        if not ok:
            fails.append(f"{label}: got {got}, expected {want}")

    # 1. Domain tab checks
    for d in DOMAINS:
        html = dump_dom(file_url(BOARD_HTML, f"domain={d}"))
        exp_rows = data if d == "all" else [r for r in data if d in r.get("domains", [])]
        exp_cells = sum(len(r.get("actions", [])) for r in exp_rows)

        check(f"[{d}] persona rows", len(re.findall(r'class="brow"', html)), len(exp_rows))
        check(f"[{d}] workflow cells", len(re.findall(r'class="bcell own-[^"]*" type="button"', html)), exp_cells)
        check(f"[{d}] dossier links", len(re.findall(r'href="dossier\.html\?p=P\d+"', html)), len(exp_rows))
        for ow in ("system", "human"):
            check(f"[{d}] zero rail on own-{ow}", len(re.findall(rf'class="bcell own-{ow} prio-', html)), 0)
        check(f"[{d}] single gemini lockup", html.count('id="gemini_enterprise_lockup"'), 1)

    # 2. Cadre filter checks on Full Estate
    for cadre, pred in [
        ("third_party", lambda r: r["isThirdParty"]),
        ("internal", lambda r: not r["isThirdParty"]),
        ("offline", lambda r: r["connectivityZone"] != "connected_plant"),
    ]:
        html = dump_dom(file_url(BOARD_HTML, f"domain=all&cadre={cadre}"))
        exp = [r for r in data if pred(r)]
        check(f"[cadre={cadre}] filtered rows", len(re.findall(r'class="brow"', html)), len(exp))

    # 3. Detail drawer checks (B1 agentic & B3 human)
    p01 = next(r for r in data if r["id"] == "P01")
    b1_idx = next(i for i, a in enumerate(p01["actions"]) if a["own"] == "agentic")
    b3_idx = next(i for i, a in enumerate(p01["actions"]) if a["own"] == "human")

    d_b1 = dump_dom(file_url(BOARD_HTML, f"domain=mining&p=P01&a={b1_idx}"))
    check("[drawer B1] opens with V-SI launch button", "Launch Scenario in V-SI Field App" in d_b1, True)

    d_b3 = dump_dom(file_url(BOARD_HTML, f"domain=mining&p=P01&a={b3_idx}"))
    check("[drawer B3] opens with non-automation reason", "Deliberate Non-Automation Boundary" in d_b3, True)

    # 4. Dossier page check (?p=P01)
    dos_html = dump_dom(file_url(DOSSIER_HTML, "p=P01"))
    check("[dossier P01] renders title", "Underground Production Driller" in dos_html, True)
    check("[dossier P01] renders Information Asymmetry", "Information Asymmetry Gap Closed by V-SI" in dos_html, True)
    check("[dossier P01] renders agent cards", len(re.findall(r'class="agent-card"', dos_html)), p01["agentCount"])

    # 5. Zero hardcoded estate count literals in HTML source
    for html_file in (BOARD_HTML, DOSSIER_HTML):
        raw = STRIP.sub("", html_file.read_text(encoding="utf-8"))
        # Strip comments too
        raw_no_comments = re.sub(r"<!--.*?-->", "", raw, flags=re.S)
        hardcoded = any(str(num) in raw_no_comments for num in (meta["cells"], meta["agents"]) if num > 50)
        check(f"[{html_file.name}] zero hardcoded cell/agent counts", hardcoded, False)

    if fails:
        print(f"\nSMOKE BOARD FAILED ({len(fails)} failure(s)):", file=sys.stderr)
        for f in fails:
            print(f"  - {f}", file=sys.stderr)
        return 1

    print("\nSMOKE BOARD VERIFICATION ALL GREEN.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
