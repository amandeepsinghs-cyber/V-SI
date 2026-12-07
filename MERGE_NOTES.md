# Vi Demo Studio Merge Notes (Zuhaib + Amandeep `I-72..I-79`)

**Date:** 2026-12-07  
**Base (`origin/main` pre-merge):** `c38357d` (tagged `pre-zuhaib-merge-2026-12-07`)  
**Feature branch:** `feat/deterministic-hazard-studio`

---

## One-Click Rollback

Before merging, Amandeep's exact pre-merge `origin/main` (`c38357d`) is pinned with tag **`pre-zuhaib-merge-2026-12-07`**, and the merge onto `main` is a single `--no-ff` merge commit.

### Option A — Safe Git Revert (Recommended, preserves history)
```bash
git checkout main && git pull origin main
git revert -m 1 HEAD --no-edit && git push origin main
```

### Option B — Exact Hard Reset to Pre-Merge Tag (`c38357d`)
```bash
git checkout main && git reset --hard pre-zuhaib-merge-2026-12-07 && git push --force-with-lease origin main
```

### Option C — Cloud Run Instant Traffic Rollback
`infra/cloudrun/deploy.sh` stages new builds as a `0%` traffic `next` revision (`--no-traffic --tag next`). Live traffic is never touched until switched, and can be reverted in one command:
```bash
gcloud run services update-traffic vsi --region asia-south1 --to-revisions=<PREVIOUS_REVISION>=100
```

---

## What Was Added / Changed

### 1. Worker ↔ Manager Dual Phone View & Top Bar (`App.tsx`, `ManagerPhonePane.tsx`, `TicketDetailSheet.tsx`)
- Top navigation bar: **`1 Mobile App · 2 Worker ↔ Manager · 3 Capabilities · 4 Architecture`** plus quick links **`App ↗`** (`/?mode=app`), **`Assets ⬇`** (`/demo-photos`), and **`Deck ↗`** (`/deck/`).
- Dual phone view shows Ground Worker (Ramesh) on the left and Shift Supervisor Console on the right with live SSE alerts, audible beep toggle, video/photo evidence previews, instant **Approve & Dispatch Team** (`<100 ms` persistence), and **Open Report** (HTML stakeholder report + continuous-learning `drona` persistence).

### 2. Deterministic Hazard & Machinery Visual Studio (`hazards.py`, `MachineStudio3D.tsx`, `proceduralScenes3D.ts`, `HazardWindowStack.tsx`)
- 12 grounded interactive visual guides (Fire Extinguisher, Oil Spill, Molten Metal, Caustic Acid, Pit Ramp Flooding, Gas Leak, LOTO Isolation, Working at Height, PPE Safety Gear, Primary Jaw Crusher, Overhead Jib Crane, Hydraulic Torque Wrench) with **Equipment Photo (`kit`)**, **Interactive 3D CAD (`3d`)**, **Blueprint (`blueprint`)**, and **Training Video (`video`)**.
- Live dynamic 3D CAD synthesis (`build_live_3d_from_blueprint`) for unlisted machines/tools.
- Embedded all **49 hazard & machinery media files** (`knowledge/v2/media/hazards/*.jpg` and `*.mp4`, ~89 MB total; `.zip` excluded) directly in git via `.gitignore` allowlist so Cloud Run deploys work out of the box without manual file copying.

### 3. Inline Voice, Chronological Flow & Token-Saver TTS Mode (`MobileApp.tsx`, `live.ts`, `live.py`, `assist.py`, `genai.py`)
- Inline chronological voice chat with auto-scroll (`chatBottomRef`), persistent `hazard_card` rendering in saved chat history, and half-duplex mic gating (`650 ms` trailing hangover) with `NO_INTERRUPTION` server VAD.
- One-tap **`⚡ Live` ↔ `🔊 TTS`** token-saver toggle using `Aoede` voice.
- Optional `GEMINI_API_KEY` Developer API fallback alongside Vertex AI ADC/`gcloud` auth (no keys committed).
- Fixed DRONA continuous-learning record schema in `POST /api/reports/new` (`componentId` & `rootCause`) so `v2._context()` never raises `KeyError`.

### 4. Preserved from Amandeep's Latest `origin/main` (`I-72..I-79`)
- **I-72 / I-75:** `Aoede` voice + `"I am Vi, your Vedanta Intelligence agent"` pronunciation rule.
- **I-74:** Live camera chooser (`Take a photo · Record a clip · Upload · Live camera`) + deep-check feedback into Live.
- **I-77:** Continuous conversation context passed into Live (`context` + `greet=0`) and stale-refresh guard.
- **I-78 / I-79:** Generic fire never assumes a conveyor belt or pull-cord until named/seen; `VSI-FIRE-SOP-01` and `nearestFirePoint` wired into SOP line resolution and `show_on_screen`.
- Latest `narrative_deck/`, `product_page/`, `CapabilitiesTab.tsx`, `ServicesBom.tsx`, and test suites.
