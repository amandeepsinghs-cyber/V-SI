"""V-SI API entrypoint. Serves /api/* and, when built, the apps/web SPA on the same origin.

Stage A: every endpoint is a contract-shaped stub over seed placeholders (app/seed.py).
Stage B: swap the stub bodies for ADK agents; the contracts stay the same.
"""

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from app import kb, seed
from app.live.api import router as live_router
from app.v2 import api as v2api
from app.v2.api import router as v2_router
from app.v2.live import router as v2_live_router
from app.v2.assist import router as v2_assist_router
from app.v2.reports import router as v2_reports_router
from app.v2.journeys import router as v2_journeys_router
from app.config import settings
from app.vi.auth.router import router as vi_auth_router
from app.vi.config import GENERATED_CACHE_DIR as VI_CACHE, SAMPLE_MEDIA_DIR as VI_MEDIA
from app.vi.routes import router as vi_router
from app.contracts import (
    ApproveRequest,
    ApproveResult,
    Bootstrap,
    ChatRequest,
    ChatResponse,
    Report,
    ReportRequest,
    VisionRequest,
    VisionResult,
)

VERSION = "0.4.0"

app = FastAPI(title="V-SI API", version=VERSION)


@app.on_event("shutdown")
def _save_vi_state() -> None:
    """Last snapshot of the chat database before the instance stops (I-40; no-op without VSI_VI_STATE)."""
    from app.vi import state as vi_state
    from app.vi.config import DB_PATH as VI_DB
    try:
        vi_state.snapshot(VI_DB, force=True)
    except Exception:  # noqa: BLE001
        pass
# Vi front-end contract (build.md §V): registered first so its paths win over the legacy prototype routes.
app.include_router(vi_auth_router)
app.include_router(vi_router)
app.mount("/media/generated_cache", StaticFiles(directory=str(VI_CACHE)), name="vi-generated")
app.mount("/media/sample_media", StaticFiles(directory=str(VI_MEDIA)), name="vi-media")
app.include_router(live_router)
app.include_router(v2_router)
app.include_router(v2_live_router)
app.include_router(v2_assist_router)
app.include_router(v2_reports_router)
app.include_router(v2_journeys_router)
if (settings.knowledge_dir / "v2").exists():
    app.mount("/kb2", StaticFiles(directory=settings.knowledge_dir / "v2"), name="kb2")
# Narrative deck (V04/V06 · build.md §G5): same origin, behind the same IAP sign-in, embeds the live app.
_DECK = settings.knowledge_dir.parent / "narrative_deck"
if _DECK.exists():
    @app.get("/deck", include_in_schema=False)
    def deck_slash() -> RedirectResponse:  # relative CSS/JS paths need the trailing slash
        return RedirectResponse("/deck/")

    app.mount("/deck", StaticFiles(directory=_DECK, html=True), name="deck")
# Product pages for executives (I-21–I-27): /product/ (feature page), /product/capabilities.html, /product/spec_sheet.html
_PRODUCT = settings.knowledge_dir.parent / "product_page"
if _PRODUCT.exists():
    @app.get("/product", include_in_schema=False)
    def product_slash() -> RedirectResponse:
        return RedirectResponse("/product/")

    app.mount("/product", StaticFiles(directory=_PRODUCT, html=True), name="product")
# Full persona map (V02/V04 research board, 27 roles) — linked from the Personas view (D39)
_PERSONAS = settings.knowledge_dir.parent / "persona_system"
if (_PERSONAS / "board").exists():
    @app.get("/persona-map/", include_in_schema=False)
    @app.get("/persona-map", include_in_schema=False)
    def persona_map() -> RedirectResponse:
        return RedirectResponse("/persona-system/board/persona_map.html")

    app.mount("/persona-system", StaticFiles(directory=_PERSONAS), name="persona-system")
USE_KB = kb.available()
if USE_KB:
    app.mount("/kb/scenes", StaticFiles(directory=settings.knowledge_dir / "scenes"), name="kb-scenes")


def _source() -> str:
    return kb.SOURCE if USE_KB else seed.SOURCE

REPORTS: dict[str, Report] = {}

_HEADLINE = {
    "STOP": "STOP · Not as per Vedanta SOP",
    "CAUTION": "CAUTION · Verify before proceeding",
    "COMPLIANT": "Compliant with Vedanta SOP",
}


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "service": "vsi-api", "version": VERSION, "dataSource": _source()}


@app.get("/api/bootstrap", response_model=Bootstrap)
def bootstrap() -> Bootstrap:
    personas = seed.personas()
    if USE_KB:  # the 7 focus personas first
        focus = kb.personas_focus()
        personas = sorted(personas, key=lambda p: (p.id not in focus, p.id))
    return Bootstrap(
        version=VERSION,
        dataSource=_source(),
        personas=personas,
        scenes=kb.scenes() if USE_KB else seed.scenes(),
        languages=seed.LANGUAGES,
    )


@app.post("/api/vision", response_model=VisionResult)
def vision(req: VisionRequest) -> VisionResult:
    if USE_KB:
        sid = req.sceneId if kb.scene_row(req.sceneId or "") else kb.scenes()[0].sceneId
        v = kb.vision(sid)
        return VisionResult(dataSource=kb.SOURCE, headline=_HEADLINE[v["verdict"]], **v)
    # Seed fallback: uploaded/camera images fall back to the selected (or first) preset scene.
    scene_id = req.sceneId if seed.has_scene(req.sceneId) else seed.scenes()[0].sceneId
    verdict = "STOP"
    return VisionResult(
        dataSource=seed.SOURCE,
        scene=seed.scene_summary(scene_id),
        verdict=verdict,
        severity=seed.severity(scene_id),
        headline=_HEADLINE[verdict],
        detections=seed.detections(scene_id),
        citation=seed.citation(scene_id),
        drona=seed.drona(scene_id),
        steps=seed.steps(scene_id),
    )


@app.post("/api/chat", response_model=ChatResponse)
def chat(req: ChatRequest) -> ChatResponse:
    if USE_KB:
        r = kb.chat(req.message, req.personaId, req.sceneId, req.lang)
        return ChatResponse(dataSource=kb.SOURCE, lang=req.lang, **r)
    scene_id = seed.match_scene(req.message, req.sceneId)
    card = seed.drona(scene_id)
    cit = seed.citation(scene_id)
    vernacular = card.vernacular.get(req.lang)
    if vernacular:
        answer = vernacular
    else:
        answer = (
            f"As per {cit.sopId} ({cit.lineRange}), follow these steps in order. "
            f"A similar case was solved at {card.site.split('(')[0].strip()}: see DRONA card {card.cardId}."
        )
    return ChatResponse(
        dataSource=seed.SOURCE,
        answer=answer,
        lang=req.lang if vernacular or req.lang == "en" else "en",
        grounding="primary",
        citations=[cit],
        drona=card,
        steps=seed.steps(scene_id),
    )


@app.post("/api/reports", response_model=Report)
def create_report(req: ReportRequest) -> Report:
    if USE_KB:
        if not kb.scene_row(req.sceneId):
            raise HTTPException(404, f"unknown scene {req.sceneId}")
        rep = kb.build_report(req.sceneId, req.personaId)
    else:
        if not seed.has_scene(req.sceneId):
            raise HTTPException(404, f"unknown scene {req.sceneId}")
        rep = seed.build_report(req.sceneId, req.personaId, req.reportCode)
    REPORTS[rep.reportId] = rep
    return rep


@app.get("/api/reports", response_model=list[Report])
def list_reports() -> list[Report]:
    return sorted(REPORTS.values(), key=lambda r: r.createdAt, reverse=True)


@app.get("/api/reports/{report_id}", response_model=Report)
def get_report(report_id: str) -> Report:
    if report_id not in REPORTS:
        raise HTTPException(404, "report not found")
    return REPORTS[report_id]


@app.post("/api/reports/{report_id}/approve", response_model=ApproveResult)
def approve_report(report_id: str, req: ApproveRequest) -> ApproveResult:
    if report_id not in REPORTS:
        raise HTTPException(404, "report not found")
    rep = REPORTS[report_id]
    # Stage A is always a dry run; real email dispatch arrives in B3 behind the human approval gate.
    rep.status = "sent_dry_run"
    return ApproveResult(
        reportId=report_id,
        status=rep.status,
        recipient=rep.recipient,
        message=f"Approved by {req.approver}. Dry run: email to {rep.recipient} will be enabled in Stage B.",
    )


# Same-origin SPA hosting (Cloud Run single service). Dev uses the Vite proxy instead.
if settings.web_dist.exists():
    app.mount("/assets", StaticFiles(directory=settings.web_dist / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str) -> FileResponse:
        root = settings.web_dist.resolve()
        candidate = (root / full_path).resolve()
        if full_path and candidate.is_file() and root in candidate.parents:
            return FileResponse(candidate)
        return FileResponse(root / "index.html")
