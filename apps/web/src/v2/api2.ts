/** V2 API client + types (multimodal connected-worker demos). */

export interface Sample {
  id: string;
  label: string;
  condition?: string | null;
  videoUrl?: string | null;
  posterUrl?: string | null;
  imageUrl?: string | null;
  thumbUrl?: string | null;
  kind?: string;
}
export interface Demo {
  demoId: string;
  title: string;
  vertical: string;
  assetId: string | null;
  assetName: string;
  personaId: string;
  persona: string;
  approver: string;
  prompt: string;
  sopId: string;
  samples: Sample[];
}
export interface Component {
  id: string;
  name: string;
  hotspot: string;
  partCode?: string;
  wearLimitMm?: number;
}
export interface Signal {
  signal: string;
  unit: string;
  normal: number;
  min: number;
  max: number;
  value: number;
  alert: boolean;
}
export interface Part {
  materialCode: string;
  description: string;
  binLocation: string;
  onHand: number;
  leadTimeDays: number;
}
export interface Drona {
  cardId: string;
  assetId: string;
  componentId: string;
  symptom: string;
  rootCause: string;
  verifiedFix: string;
  outcome: string;
  date: string;
  evidence: string;
  vernacularSummary?: Record<string, string>;
}
export interface AssetCard {
  assetId: string;
  name: string;
  assetClass: string;
  demo: string;
  site: string;
  zone: string;
  oem: string;
  model: string;
  serialNumber: string;
  qr: string;
  installed: string;
  lastService: string;
  criticality: string;
  openWorkOrders: string[];
  components: Component[];
  geotech?: {
    rockMassClass: string;
    supportStandard: string;
    convergence: { date: string; mm: number }[];
    convergenceTriggerMm: number;
    seismicEvents7d: { date: string; ml: number; distanceM: number }[];
    pastFallOfGround: string;
  } | null;
  diagramUrl: string;
  signals: Signal[];
  sop: { sopId: string; title: string; reviewStatus: string } | null;
  pastFixes: Drona[];
  parts: Part[];
}
export interface Citation {
  sopId: string;
  lineId: string;
  n: number;
  text: string;
}
export interface Finding {
  assetId: string | null;
  area?: string;
  assetConfidence: number;
  identifiedBy: string[];
  componentId: string | null;
  hotspot?: string | null;
  condition: 'normal' | 'fault' | 'unsafe' | 'uncertain';
  finding: string;
  findingEn?: string;
  scope?: 'work' | 'out_of_scope';
  capabilities?: string[];
  seen: string[];
  heard: string[];
  confidence: number;
  sopLineIds: string[];
  citations: Citation[];
  dronaId: string | null;
  drona: Drona | null;
  action: { type: string; title: string; partCodes: string[]; priority: string; question: string };
  parts: Part[];
  steps: string[];
  spokenReply: string;
  language: string;
  model: string;
  source: string;
  input?: 'ai-sample' | 'sample-document' | 'live-capture' | 'text';
  rulesAgree?: boolean;
  detailsId?: string;
  detailsPending?: boolean;
  retrieval?: { used: boolean; hits: { chunkId: string; type: string; title: string }[]; totalMs?: number; error?: string | null } | null;
  invoice?: {
    extracted: Record<string, string | number | null>;
    checks: { check: string; expected: string; found: string; ok: boolean }[];
    poNo: string | null;
    approverBand?: { band: string; approver: string } | null;
  };
  latencyMs: number;
}
export interface ReqRecord {
  requestId: string;
  demoId: string;
  assetId: string;
  componentId: string | null;
  title: string;
  finding: string;
  priority: string;
  partCodes: string[];
  sopLineIds: string[];
  evidence: string | null;
  requestedBy: string;
  status: 'pending_approval' | 'approved' | 'rejected' | 'next_step' | 'eptw_issued' | 'crew_dispatched' | 'closed';
  closure?: { fix: string; minutes?: number | null; by: string; dronaId: string; at: string };
  doneLabel?: string;
  actionType?: string | null;
  approver: string;
  next: string;
  createdAt: string;
  timeline: { at: string; status: string; by: string; note?: string }[];
}
export interface ChatReply {
  kind: 'chat';
  transcript: string;
  language: string;
  langCode: string;
  intent: 'greeting' | 'question' | 'next_step' | 'check_scene' | 'raise_request' | 'report' | 'other';
  reply: string;
  grounding: 'sop' | 'advisory' | 'none';
  sopLineIds: string[];
  citations: Citation[];
  request: { title: string; finding: string; priority: string; actionType: string } | null;
  dronaId?: string | null;
  drona?: Drona | null;
  reportType?: 'shift' | 'wcr' | 'incident' | null;
  latencyMs: number;
}
export interface Report {
  reportId: string;
  type?: 'shift' | 'wcr' | 'incident';
  job?: { machine: unknown; parts: Part[]; pastFix: Drona | null; closure?: ReqRecord['closure']; timeline: ReqRecord['timeline'] };
  title: string;
  kind: string;
  site: string;
  shift: string;
  date: string;
  createdAt: string;
  scope: string;
  preparedBy: string;
  requestedBy: string;
  summary: string;
  summaryModel: string;
  kpis: { requests: number; approved: number; pending: number; rejected: number; p1: number; avgMinutesToDecision: number | null; findings: number; unsafeOrFault: number };
  byVertical: { vertical: string; total: number; approved: number; pending: number; rejected: number }[];
  requests: { requestId: string; vertical: string; title: string; finding: string; priority: string; statusLabel: string; status: string; approver: string;
    requestedBy: string; createdAt: string; decidedAt: string | null; decidedBy: string | null; minutesToDecision: number | null; evidence: string | null; citations: Citation[] }[];
  findings: { area?: string; assetId?: string | null; condition?: string; finding?: string; sopLineIds?: string[] }[];
  recipient: string;
  link: string;
  email: { mode: string; to: string; subject: string; note: string };
  dataNote: string;
}
export interface Mis {
  verticals: { vertical: string; total: number; pending: number; approved: number; rejected: number; closed: number; p1Open: number; medianDecisionMin: number | null; oldestPendingMin: number }[];
  latency: { n: number; p50s: number | null; p90s: number | null };
  pastFixes: number;
  writtenBack: number;
  at: string;
}
export interface JourneyBeat {
  t: string;
  title: string;
  story: string;
  action: { type: 'ask' | 'live' | 'sample' | 'guide' | 'send' | 'approve' | 'report'; text?: string; say?: string; sampleId?: string; sopId?: string };
  expect: string;
}
export interface Journey {
  id: string;
  demoId: string;
  personaId: string;
  persona: string;
  role: string;
  site: string;
  shift: string;
  languages: string[];
  minutes: number;
  approver: string;
  avatarUrl: string | null;
  painPoints: string[];
  typicalQuestions: string[];
  beats: JourneyBeat[];
}
export interface GuideSteps {
  sopId: string;
  title: string;
  lang: string;
  steps: { lineId: string; n: number; kind: 'nogo' | 'step'; text: string; original: string }[];
}
export interface SopDocV2 {
  sopId: string;
  title: string;
  reviewStatus: string;
  criticalRisks: string[];
  lines: { lineId: string; n: number; text: string; kind: string }[];
}

/** Optional shared access code for the public link: ?code=XXXX once, then remembered on the device. */
const CODE_KEY = 'vsi_access_code';
try {
  const c = new URLSearchParams(window.location.search).get('code');
  if (c) localStorage.setItem(CODE_KEY, c);
} catch {
  /* ignore */
}
const accessCode = () => {
  try {
    return localStorage.getItem(CODE_KEY) ?? '';
  } catch {
    return '';
  }
};

async function j<T>(path: string, init?: RequestInit, retried = false): Promise<T> {
  const res = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: { 'Content-Type': 'application/json', 'X-VSI-Code': accessCode(), ...(init?.headers ?? {}) },
  });
  if (res.status === 401) {
    let detail = '';
    try {
      detail = ((await res.clone().json()) as { detail?: string }).detail ?? '';
    } catch {
      /* IAP 401 responses are plain text / HTML, not JSON */
    }
    if (detail === 'access code required' && !retried) {
      const c = window.prompt('Enter the Vi demo access code');
      if (c) {
        localStorage.setItem(CODE_KEY, c.trim());
        return j<T>(path, init, true);
      }
    } else if (detail !== 'access code required') {
      // IAP returns 401 to AJAX requests when the Google sign-in cookie has expired; reload once to refresh sign-in.
      const last = Number(sessionStorage.getItem('vsi_iap_reload_at') ?? '0');
      if (Date.now() - last > 15000) {
        sessionStorage.setItem('vsi_iap_reload_at', String(Date.now()));
        window.location.reload();
        return new Promise<T>(() => undefined);
      }
      throw new Error('Sign-in session expired. Please reload the page to sign in again.');
    }
  }
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`;
    try {
      msg = ((await res.json()) as { detail?: string }).detail ?? msg;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export const api2 = {
  demos: () => j<{ demos: Demo[]; modelAnalyze: string; frameModel?: string; accessRequired?: boolean }>('/api/v2/demos'),
  asset: (id: string) => j<AssetCard>(`/api/v2/assets/${id}`),
  sop: (id: string) => j<SopDocV2>(`/api/v2/sops/${id}`),
  details: (id: string) =>
    j<{ seen: string[]; heard: string[]; steps: string[]; identifiedBy: string[]; dronaId: string | null; drona: Drona | null;
        partCodes: string[]; parts: Part[]; question: string }>(`/api/v2/analyze/details/${id}`),
  analyze: (b: { demoId?: string; text: string; lang: string; media?: { mimeType: string; data: string }[]; sampleId?: string }) =>
    j<Finding>('/api/v2/analyze', { method: 'POST', body: JSON.stringify(b) }),
  assist: (b: { demoId?: string; text: string; lang: string; audio?: { mimeType: string; data: string }; history?: { role: string; text: string }[];
    lastFinding?: Record<string, unknown> | null; hasCamera?: boolean }) =>
    j<ChatReply>('/api/v2/assist', { method: 'POST', body: JSON.stringify(b) }),
  transcribe: (audio: { mimeType: string; data: string }) =>
    j<{ transcript: string; language: string }>('/api/v2/transcribe', { method: 'POST', body: JSON.stringify({ audio }) }),
  journeys: () => j<{ journeys: Journey[] }>('/api/v2/journeys'),
  guide: (sopId: string, lang: string, like: string) => j<GuideSteps>(`/api/v2/guide/${sopId}?lang=${encodeURIComponent(lang)}&like=${encodeURIComponent(like)}`),
  createReport: (b: { demoId?: string; findings?: Record<string, unknown>[]; requestedBy?: string; requestIds?: string[]; type?: 'shift' | 'wcr' | 'incident'; requestId?: string }) =>
    j<Report>('/api/v2/reports', { method: 'POST', body: JSON.stringify(b) }),
  report: (id: string) => j<Report>(`/api/v2/reports/${id}`),
  createRequest: (b: Partial<ReqRecord> & { demoId: string; assetId: string; title: string; finding: string }) =>
    j<ReqRecord>('/api/v2/requests', { method: 'POST', body: JSON.stringify(b) }),
  decide: (id: string, decision: 'approve' | 'reject', by: string, role = '') =>
    j<ReqRecord>(`/api/v2/requests/${id}/decision`, { method: 'POST', body: JSON.stringify({ decision, by, role }) }),
  closeJob: (id: string, fix: string, minutes?: number) =>
    j<{ request: ReqRecord; drona: Drona }>(`/api/v2/requests/${id}/close`, { method: 'POST', body: JSON.stringify({ fix, minutes }) }),
  drona: (q: string) => j<{ cards: (Drona & { source?: string; verifiedBy?: string })[]; total: number }>(`/api/v2/drona?q=${encodeURIComponent(q)}`),
  mis: () => j<Mis>('/api/v2/mis'),
};

export const blobToBase64 = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    // data URLs look like "data:video/webm;codecs=vp8,opus;base64,AAAA" — the MIME type itself can contain a comma,
    // so cut at ";base64," (splitting at the first comma corrupted every recorded video: Gemini 400 TYPE_BYTES).
    r.onload = () => {
      const s = String(r.result);
      const i = s.indexOf(';base64,');
      resolve(i >= 0 ? s.slice(i + 8) : s.slice(s.indexOf(',') + 1));
    };
    r.onerror = reject;
    r.readAsDataURL(b);
  });

/** Convert any recorded audio blob to 16 kHz mono WAV (a format Gemini accepts reliably). */
export async function toWav(blob: Blob): Promise<Blob> {
  const ctx = new AudioContext();
  const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
  const rate = 16000;
  const offline = new OfflineAudioContext(1, Math.ceil(buf.duration * rate), rate);
  const src = offline.createBufferSource();
  src.buffer = buf;
  src.connect(offline.destination);
  src.start();
  const pcm = (await offline.startRendering()).getChannelData(0);
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const w = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF');
  out.setUint32(4, 36 + pcm.length * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  w(36, 'data');
  out.setUint32(40, pcm.length * 2, true);
  pcm.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
  void ctx.close();
  return new Blob([out], { type: 'audio/wav' });
}
