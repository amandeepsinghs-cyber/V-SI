/**
 * TS mirror of services/api/app/contracts.py (source of truth: packages/contracts/openapi.json).
 * Keep in sync via `make contracts`; a generated client can replace this file later.
 */
export type DataSource = 'seed-placeholder' | 'generated' | 'live';
export type Verdict = 'STOP' | 'CAUTION' | 'COMPLIANT';
export type DetectionKind = 'violation' | 'hazard' | 'control';
/** Any language: 'auto' (detect) or any BCP-47 code / dialect id. Never restricted per persona. */
export type Lang = string;
export type ReportStatus = 'draft' | 'pending_approval' | 'sent' | 'sent_dry_run';

export interface PersonaSummary {
  id: string;
  title: string;
  segment?: string | null;
  languages: string[];
  connectivityZone?: string | null;
  vsiModalities: string[];
}

export interface SceneSummary {
  sceneId: string;
  title: string;
  site: string;
  domain: string;
  personaId: string;
  photoUrl: string;
  reportCode: string;
}

export interface LanguageOption {
  code: Lang;
  label: string;
  /** true = Gemini Live speaks it natively; false = text + Hindi-voice approximation */
  liveVoice: boolean;
}

export interface Bootstrap {
  version: string;
  dataSource: DataSource;
  personas: PersonaSummary[];
  scenes: SceneSummary[];
  languages: LanguageOption[];
}

export interface Detection {
  label: string;
  kind: DetectionKind;
  box: [number, number, number, number];
}

export interface SopCitation {
  sopId: string;
  title: string;
  section: string;
  lineRange: string;
  quote: string;
  criticalRisk?: string | null;
}

export interface DronaCard {
  cardId: string;
  site: string;
  asset: string;
  author: string;
  symptom: string;
  rootCause: string;
  verifiedFix: string;
  outcome: string;
  vernacular: Record<string, string>;
}

export interface GuideStep {
  n: number;
  text: string;
  sopRef: string;
}

export interface VisionResult {
  dataSource: DataSource;
  scene: SceneSummary;
  verdict: Verdict;
  severity: string;
  headline: string;
  detections: Detection[];
  citation: SopCitation;
  drona: DronaCard;
  steps: GuideStep[];
}

export interface ChatResponse {
  dataSource: DataSource;
  answer: string;
  lang: Lang;
  grounding: 'primary' | 'advisory';
  citations: SopCitation[];
  drona?: DronaCard | null;
  steps: GuideStep[];
}

export interface ReportSection {
  heading: string;
  body?: string | null;
  items: string[];
}

export interface Report {
  dataSource: DataSource;
  reportId: string;
  code: string;
  title: string;
  sceneId: string;
  site: string;
  personaId: string;
  createdAt: string;
  status: ReportStatus;
  recipient: string;
  severity: string;
  photoUrl: string;
  sections: ReportSection[];
}

export interface ApproveResult {
  reportId: string;
  status: ReportStatus;
  recipient: string;
  message: string;
}
