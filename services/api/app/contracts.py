"""Typed API contracts. Single source of truth: exported to packages/contracts/ (OpenAPI + JSON Schema).

Stage A serves these from seed placeholders. Stage B swaps in real agents behind the same shapes.
"""

from typing import Literal

from pydantic import BaseModel, Field

DataSource = Literal["seed-placeholder", "generated", "live"]
Verdict = Literal["STOP", "CAUTION", "COMPLIANT"]
DetectionKind = Literal["violation", "hazard", "control"]
# Any language: "auto" (detect from speech/text) or any BCP-47 code / language name. Never restricted per persona.
Lang = str


class PersonaSummary(BaseModel):
    id: str
    title: str
    segment: str | None = None
    languages: list[str] = []
    connectivityZone: str | None = None
    vsiModalities: list[str] = []


class SceneSummary(BaseModel):
    sceneId: str
    title: str
    site: str
    domain: str
    personaId: str
    photoUrl: str
    reportCode: str


class LanguageOption(BaseModel):
    code: Lang
    label: str
    liveVoice: bool = Field(True, description="True if Gemini Live speaks it natively; False = text or Hindi-voice approximation")


class Bootstrap(BaseModel):
    version: str
    dataSource: DataSource
    personas: list[PersonaSummary]
    scenes: list[SceneSummary]
    languages: list[LanguageOption]


class Detection(BaseModel):
    label: str
    kind: DetectionKind
    box: tuple[float, float, float, float] = Field(description="x, y, w, h as % of image")


class SopCitation(BaseModel):
    sopId: str
    title: str
    section: str
    lineRange: str
    quote: str = Field(description="Exact clause text, the line that is highlighted in the UI")
    criticalRisk: str | None = None


class DronaCard(BaseModel):
    cardId: str
    site: str
    asset: str
    author: str
    symptom: str
    rootCause: str
    verifiedFix: str
    outcome: str
    vernacular: dict[str, str] = {}


class GuideStep(BaseModel):
    n: int
    text: str
    sopRef: str = Field(description="e.g. VSF-STD-ENV-04 · Lines 16–24")


class VisionRequest(BaseModel):
    sceneId: str | None = None
    imageBase64: str | None = None
    personaId: str | None = None
    lang: Lang = "en"


class VisionResult(BaseModel):
    dataSource: DataSource
    scene: SceneSummary
    verdict: Verdict
    severity: str
    headline: str
    detections: list[Detection]
    citation: SopCitation
    drona: DronaCard
    steps: list[GuideStep]


class ChatRequest(BaseModel):
    message: str
    lang: Lang = "en"
    sceneId: str | None = None
    personaId: str | None = None


class ChatResponse(BaseModel):
    dataSource: DataSource
    answer: str
    lang: Lang
    grounding: Literal["primary", "advisory"] = Field(description="primary = Vedanta SOP; advisory = fallback")
    citations: list[SopCitation]
    drona: DronaCard | None = None
    steps: list[GuideStep] = []


class ReportSection(BaseModel):
    heading: str
    body: str | None = None
    items: list[str] = []


ReportStatus = Literal["draft", "pending_approval", "sent", "sent_dry_run"]


class ReportRequest(BaseModel):
    sceneId: str
    personaId: str | None = None
    reportCode: str | None = None


class Report(BaseModel):
    dataSource: DataSource
    reportId: str
    code: str
    title: str
    sceneId: str
    site: str
    personaId: str
    createdAt: str
    status: ReportStatus
    recipient: str
    severity: str
    photoUrl: str
    sections: list[ReportSection]


class ApproveRequest(BaseModel):
    approver: str = "Shift Mine Captain"
    dryRun: bool = True


class ApproveResult(BaseModel):
    reportId: str
    status: ReportStatus
    recipient: str
    message: str


# ============================================================================
# Knowledge-base data contracts (DB0). Every record carries provenance.
# ============================================================================

KbSource = Literal["generated", "seed-placeholder", "real"]


class Provenance(BaseModel):
    dataSource: KbSource = "generated"
    generator: str = Field(description="e.g. gemini-flash@<version>, sim_telemetry.py@0.1")
    createdAt: str
    draftTier: bool = True


class Site(BaseModel):
    siteId: str
    name: str
    business: Literal["zinc", "aluminium", "power", "iron_ore", "oil_gas", "cross"]
    state: str
    kind: Literal["underground_mine", "open_pit", "smelter", "refinery", "power_plant", "mill", "well_pad"]
    zones: list[str]
    musterPoints: list[str] = []
    refugeChambers: list[str] = []
    spillKitLocations: list[str] = []
    prov: Provenance


class Asset(BaseModel):
    assetId: str
    siteId: str
    zone: str
    assetClass: str
    oem: str
    model: str
    criticality: Literal["A", "B", "C"]
    personaIds: list[str]
    signals: list[str] = []
    prov: Provenance


class Person(BaseModel):
    personId: str
    name: str = Field(description="Synthetic composite name, never a real person")
    personaId: str
    cadre: str
    vendor: str | None = None
    siteId: str
    shift: Literal["A", "B", "C", "G"]
    preferredLanguage: Lang = "auto"
    skillLevel: Literal["novice", "competent", "expert"]
    certifications: list[str] = []
    supervisorId: str | None = None
    prov: Provenance


class InventoryItem(BaseModel):
    materialCode: str
    description: str
    category: Literal["spill_kit", "ppe", "spare", "consumable", "lock_tag"]
    siteId: str
    binLocation: str
    onHand: int
    reorderPoint: int
    prov: Provenance


class SopLine(BaseModel):
    lineId: str = Field(description="SOPID-L<nn>")
    n: int
    text: str
    kind: Literal["heading", "step", "nogo", "note", "definition"] = "step"


class SopDoc(BaseModel):
    sopId: str
    title: str
    kind: Literal["persona_sop", "standard", "oem_manual", "policy", "micro_lesson"]
    business: str
    personaIds: list[str]
    criticalRisks: list[str] = []
    version: str = "draft-0.1"
    reviewStatus: Literal["unreviewed", "verified", "needs_human"] = "unreviewed"
    sections: list[str] = []
    lines: list[SopLine]
    prov: Provenance


class OemFaultCode(BaseModel):
    code: str
    assetClass: str
    oem: str
    meaning: str
    firstActions: list[str]
    sopRefs: list[str] = []
    prov: Provenance


class DronaRecord(BaseModel):
    cardId: str
    personaIds: list[str]
    siteId: str
    assetId: str | None = None
    symptom: str
    rootCausePeepo: dict[str, str] = Field(description="People/Environment/Equipment/Procedure/Organisation")
    verifiedFix: str
    outcome: str
    sopRefs: list[str]
    vernacularSummary: dict[str, str] = {}
    author: str
    date: str
    prov: Provenance


class Incident(BaseModel):
    incidentId: str
    type: Literal["near_miss", "first_aid", "lti", "hipo", "environment", "equipment"]
    severity: Literal["low", "medium", "high", "hipo"]
    criticalRisk: str
    siteId: str
    assetId: str | None = None
    personaIds: list[str]
    date: str
    description: str
    icamPeepo: dict[str, str]
    capa: list[str]
    sopRefs: list[str] = []
    prov: Provenance


class WorkOrder(BaseModel):
    woId: str
    assetId: str
    siteId: str
    openedAt: str
    closedAt: str | None = None
    faultCode: str | None = None
    notification: str
    partsUsed: list[str] = []
    downtimeHours: float = 0.0
    technicianId: str | None = None
    status: Literal["open", "in_progress", "closed"]
    prov: Provenance


class Permit(BaseModel):
    permitId: str
    kind: Literal["loto", "hot_work", "confined_space", "work_at_height", "track_block", "electrical"]
    assetId: str
    siteId: str
    requestedBy: str
    approvedBy: str | None = None
    isolationPoints: list[str] = []
    locks: list[str] = []
    requestedAt: str
    approvedAt: str | None = None
    closedAt: str | None = None
    zeroEnergyProof: bool = False
    prov: Provenance


class ShiftHandover(BaseModel):
    handoverId: str
    siteId: str
    personaId: str
    shift: Literal["A", "B", "C"]
    date: str
    openIssues: list[str]
    defects: list[str] = []
    transcript: str
    prov: Provenance


class TelemetryPoint(BaseModel):
    assetId: str
    ts: str
    signal: str
    value: float
    unit: str
    quality: Literal["good", "suspect", "bad"] = "good"


class CameraEvent(BaseModel):
    eventId: str
    cameraId: str
    siteId: str
    zone: str
    ts: str
    detection: str
    confidence: float
    frameRef: str | None = None
    personaIds: list[str] = []


class LogisticsEvent(BaseModel):
    eventId: str
    siteId: str
    kind: str = Field(description="e.g. rake_arrival, haul_cycle, crusher_queue, coal_receipt, dispatch")
    ts: str
    payload: dict[str, float | str]
    prov: Provenance


class GlossaryTerm(BaseModel):
    termId: str
    english: str
    translations: dict[str, str]
    personaIds: list[str] = []
    note: str | None = None


class EvalItem(BaseModel):
    evalId: str
    personaId: str
    category: Literal["demo_beat", "breadth", "live_data", "fallback"]
    question: str
    lang: Lang = "en"
    expectedSopLines: list[str] = []
    expectedDrona: str | None = None
    expectedTool: str | None = None
    mustBeAdvisory: bool = False
    rubric: str
