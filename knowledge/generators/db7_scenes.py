"""DB7: scene images (hazard + SOP-compliant twin) via Gemini image model (Nano Banana). Reuses the 2 existing seed photos.
Run: cd services/api && PYTHONPATH=. uv run python ../../knowledge/generators/db7_scenes.py
Outputs knowledge/scenes/<sceneId>.jpg|png + scenes.jsonl (expected verdict + linked NO-GO SOP lines).
"""

from __future__ import annotations

import base64
import concurrent.futures as cf
import json
import shutil
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from db3_sops import NOW, PROJECT, TOKEN, URL  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
K = ROOT / "knowledge"
OUT = K / "scenes"
IMG_MODEL = "gemini-2.5-flash-image"
STYLE = ("Photorealistic documentary photo, Indian industrial site, natural lighting, 16:9 landscape, workers in correct "
         "Indian industrial PPE (hard hat, high-visibility vest, safety boots). No text, no logos, no brand names, faces not "
         "identifiable (side/back view or obscured by PPE).")
SEED = {"P02": ROOT / "app/static/demo_photos/mining_ug_oil_washdown.jpg", "P01": ROOT / "app/static/demo_photos/mining_stope_brow_crack.jpg"}


def jl(p: Path) -> list[dict]:
    return [json.loads(x) for x in p.read_text(encoding="utf-8").splitlines() if x.strip()]


def image(prompt: str) -> bytes:
    body = {"contents": [{"role": "user", "parts": [{"text": f"{prompt}\n\nStyle: {STYLE}"}]}],
            "generationConfig": {"responseModalities": ["IMAGE", "TEXT"]}}
    req = urllib.request.Request(URL.format(p=PROJECT, m=IMG_MODEL), data=json.dumps(body).encode(),
                                 headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=240) as r:
                data = json.loads(r.read())
            for part in data["candidates"][0]["content"]["parts"]:
                if "inlineData" in part:
                    return base64.b64decode(part["inlineData"]["data"])
            raise RuntimeError("no image in response")
        except Exception:  # noqa: BLE001
            if attempt == 2:
                raise
    raise AssertionError


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    specs = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted((K / "specs").glob("P*.json"))}
    lines = [ln for ln in jl(K / "sops" / "sop_lines.jsonl") if ln.get("reviewStatus") == "verified"]
    jobs, rows = [], []
    for pid, s in specs.items():
        nogo = [ln["lineId"] for ln in lines if ln["sopId"].startswith(f"VSI-{pid}-SOP-") and ln["kind"] == "nogo"]
        base = {"personaId": pid, "siteId": s["siteId"], "zone": s["zone"], "sopRefs": nogo[:2]}
        hz_id, ok_id = f"{pid}-hazard", f"{pid}-compliant"
        if pid in SEED:
            dst = OUT / f"{hz_id}.jpg"
            shutil.copy(SEED[pid], dst)
            rows.append({**base, "sceneId": hz_id, "file": dst.name, "expectedVerdict": "STOP", "description": s["cameraHazard"],
                         "source": "seed-reused"})
        else:
            jobs.append((hz_id, f"Scene at {s['site']['name']} ({s['zone']}): {s['cameraHazard']}. The unsafe condition must be clearly visible.",
                         {**base, "expectedVerdict": "STOP", "description": s["cameraHazard"]}))
        jobs.append((ok_id, f"Same type of scene at {s['site']['name']} ({s['zone']}), but done correctly and safely per SOP: the opposite of "
                     f"'{s['cameraHazard']}'. All controls visibly in place.",
                     {**base, "expectedVerdict": "COMPLIANT", "description": f"Compliant version of: {s['cameraHazard']}"}))
    errors = []
    todo = []
    for sid, prompt, meta in jobs:  # skip images that already exist (re-run = relink only)
        existing = [p for p in (OUT / f"{sid}.png", OUT / f"{sid}.jpg") if p.exists()]
        if existing:
            rows.append({**meta, "sceneId": sid, "file": existing[0].name, "source": IMG_MODEL})
        else:
            todo.append((sid, prompt, meta))
    with cf.ThreadPoolExecutor(max_workers=4) as ex:
        futs = {ex.submit(image, prompt): (sid, meta) for sid, prompt, meta in todo}
        for f in cf.as_completed(futs):
            sid, meta = futs[f]
            try:
                data = f.result()
                ext = "png" if data[:4] == b"\x89PNG" else "jpg"
                (OUT / f"{sid}.{ext}").write_bytes(data)
                rows.append({**meta, "sceneId": sid, "file": f"{sid}.{ext}", "source": IMG_MODEL})
            except Exception as e:  # noqa: BLE001
                errors.append(f"{sid}: {e}")
    rows.sort(key=lambda r: r["sceneId"])
    with (OUT / "scenes.jsonl").open("w", encoding="utf-8") as f:
        for r in rows:
            f.write(json.dumps({**r, "sopRefs": json.dumps(r["sopRefs"]), "createdAt": NOW}, ensure_ascii=False) + "\n")
    print(json.dumps({"model": IMG_MODEL, "scenes": len(rows), "errors": errors}, indent=2))


if __name__ == "__main__":
    main()
