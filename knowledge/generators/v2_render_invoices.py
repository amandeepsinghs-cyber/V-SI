"""D5: render the 12 contractor invoices as realistic PDF + PNG documents (headless Chrome, deterministic, no LLM).
Some invoices carry a Hindi / Odia header (bilingual), as real vendor invoices often do.
Run: python3 knowledge/generators/v2_render_invoices.py
"""

from __future__ import annotations

import html
import json
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
COM = ROOT / "knowledge" / "v2" / "commercial"
OUT = COM / "invoices"
CHROME = "/usr/bin/google-chrome"
HDR = {"hi": ("कर बीजक", "मासिक सेवा बिल"), "or": ("କର ଇନଭଏସ", "ମାସିକ ସେବା ବିଲ"), "en": ("TAX INVOICE", "Monthly service bill")}


def jl(name: str) -> list[dict]:
    rows = []
    for x in (COM / f"{name}.jsonl").read_text(encoding="utf-8").splitlines():
        r = json.loads(x)
        rows.append({k: (json.loads(v) if isinstance(v, str) and v[:1] in "[{" else v) for k, v in r.items()})
    return rows


# Bill-to registration follows the cost centre's state, so CGST+SGST vs IGST is internally consistent.
BILL_TO_GSTIN = {"RAM": "08AAACV0000X1Z0", "JSG": "21AAACV0000X1Z4", "TSP": "03AAACV0000X1Z8"}


def inr(n: float) -> str:
    s = f"{n:,.2f}"
    return "₹ " + s


def page(inv: dict, ven: dict, po: dict) -> str:
    t1, t2 = HDR.get(inv["language"], HDR["en"])
    cgst = sgst = igst = 0.0
    intra = ven["state"] == ("Rajasthan" if po["costCentre"].startswith("RAM") else "Odisha" if po["costCentre"].startswith("JSG") else "Punjab")
    if intra:
        cgst = sgst = inv["gstInr"] / 2
    else:
        igst = inv["gstInr"]
    e = html.escape
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
body{{font-family:'Noto Sans','Noto Sans Devanagari','Noto Sans Oriya',Arial,sans-serif;color:#1d1d1d;margin:0;padding:34px 40px;font-size:12.5px;background:#fff}}
.hd{{display:flex;justify-content:space-between;border-bottom:2px solid #333;padding-bottom:10px}}
.v{{font-size:18px;font-weight:700}} .muted{{color:#555}} h1{{margin:0;font-size:20px;letter-spacing:.06em}}
table{{width:100%;border-collapse:collapse;margin-top:14px}} td,th{{border:1px solid #999;padding:6px 8px;text-align:left}} th{{background:#f0f0f0}}
.r{{text-align:right}} .tot td{{font-weight:700}} .sig{{margin-top:34px;display:flex;justify-content:space-between}} .stamp{{border:2px solid #2a5;color:#2a5;padding:6px 10px;transform:rotate(-6deg);display:inline-block;font-weight:700}}
</style></head><body>
<div class="hd"><div><div class="v">{e(ven['name'])}</div><div class="muted">GSTIN: {e(ven['gstin'])} · {e(ven['state'])}</div><div class="muted">{e(ven['category'])}</div></div>
<div style="text-align:right"><h1>{e(t1)}</h1><div>{e(t2)}</div><div><b>Invoice No:</b> {e(inv['invoiceNo'])}</div><div><b>Date:</b> {e(inv['invoiceDate'])}</div></div></div>
<table><tr><th>Bill to</th><th>Ship to / Service location</th><th>Reference</th></tr>
<tr><td>Vedanta Limited (synthetic)<br>GSTIN {BILL_TO_GSTIN[po['costCentre'][:3]]}</td><td>Cost centre {e(po['costCentre'])}</td><td>PO: {e(inv['poNo'])}<br>Period: {e(inv['period'])}</td></tr></table>
<table><tr><th>#</th><th>Description</th><th>UoM</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr>
<tr><td>1</td><td>{e(inv['item'])}<br><span class="muted">SAC 998519 · as per contract</span></td><td>{e(inv['uom'])}</td><td class="r">{inv['qty']}</td><td class="r">{inr(inv['rateInr'])}</td><td class="r">{inr(inv['taxableInr'])}</td></tr>
<tr><td></td><td class="r" colspan="4">Taxable value</td><td class="r">{inr(inv['taxableInr'])}</td></tr>
<tr><td></td><td class="r" colspan="4">CGST 9%</td><td class="r">{inr(cgst)}</td></tr>
<tr><td></td><td class="r" colspan="4">SGST 9%</td><td class="r">{inr(sgst)}</td></tr>
<tr><td></td><td class="r" colspan="4">IGST 18%</td><td class="r">{inr(igst)}</td></tr>
<tr class="tot"><td></td><td class="r" colspan="4">Total</td><td class="r">{inr(inv['totalInr'])}</td></tr></table>
<p class="muted">Enclosures: attendance sheet, {('PF/ESI challan (' + inv['period'] + ')') if json.dumps(inv['groundTruth']).find('statutory') < 0 else 'attendance summary'}.</p>
<div class="sig"><div>For {e(ven['name'])}<br><br><span class="stamp">AUTHORISED SIGNATORY</span></div><div class="muted">SYNTHETIC DEMO DOCUMENT · not a real invoice</div></div>
</body></html>"""


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    vendors = {v["vendorId"]: v for v in jl("vendors")}
    pos = {p["poNo"]: p for p in jl("purchase_orders")}
    n = 0
    for inv in jl("invoices"):
        with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False, encoding="utf-8") as f:
            f.write(page(inv, vendors[inv["vendorId"]], pos[inv["poNo"]]))
            src = f.name
        base = OUT / inv["invoiceId"]
        subprocess.run([CHROME, "--headless=new", "--no-sandbox", "--disable-gpu", "--no-pdf-header-footer", f"--print-to-pdf={base}.pdf", src],
                       check=True, capture_output=True)
        subprocess.run([CHROME, "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--window-size=900,1150",
                        f"--screenshot={base}.png", src], check=True, capture_output=True)
        n += 1
    print(json.dumps({"rendered": n, "dir": str(OUT)}))


if __name__ == "__main__":
    main()
