import { create } from 'zustand';
import { api2, type AssetCard, type Demo, type Finding, type ReqRecord } from './api2';

export type V2View = 'home' | 'session' | 'approvals';

export interface Turn {
  id: string;
  role: 'worker' | 'vsi';
  text: string;
  mediaLabel?: string;
  finding?: Finding;
  error?: string;
  live?: boolean;
  open?: boolean;
}

interface V2State {
  view: V2View;
  demos: Demo[];
  model: string;
  demoId: string | null;
  asset: AssetCard | null;
  turns: Turn[];
  busy: boolean;
  lang: string;
  requests: Record<string, ReqRecord>;
  myRequestIds: string[];
  toast: string | null;
  docSopId: string | null;
  docLine: string | null;
  speak: boolean;

  init: () => Promise<void>;
  go: (v: V2View) => void;
  openDemo: (demoId: string) => Promise<void>;
  refreshAsset: () => Promise<void>;
  setLang: (l: string) => void;
  ask: (p: { text: string; media?: { mimeType: string; data: string }[]; sampleId?: string; mediaLabel?: string }) => Promise<Finding | null>;
  send: (f: Finding) => Promise<void>;
  decide: (id: string, d: 'approve' | 'reject') => Promise<void>;
  openDoc: (sopId: string, lineId?: string) => void;
  closeDoc: () => void;
  notify: (t: string) => void;
  toggleSpeak: () => void;
  liveText: (role: 'worker' | 'vsi', text: string) => void;
  liveTurnEnd: () => void;
  addMyRequest: (r: ReqRecord) => void;
  liveFinding: (f: Finding) => void;
  autoLive: boolean;
  setAutoLive: (v: boolean) => void;
}

const uid = () => Math.random().toString(36).slice(2, 9);

export const useV2 = create<V2State>((set, get) => ({
  view: 'home',
  demos: [],
  model: '',
  demoId: null,
  asset: null,
  turns: [],
  busy: false,
  lang: 'auto',
  requests: {},
  myRequestIds: [],
  toast: null,
  docSopId: null,
  docLine: null,
  speak: true,
  autoLive: false,

  init: async () => {
    const d = await api2.demos();
    set({ demos: d.demos, model: d.modelAnalyze });
    const p = new URLSearchParams(window.location.search);
    const demo = p.get('demo');
    if (demo && d.demos.some((x) => x.demoId === demo)) await get().openDemo(demo);
    if (p.get('screen') === 'approvals') set({ view: 'approvals' });
    if (typeof EventSource !== 'undefined') {
      const es = new EventSource('/api/v2/requests/stream');
      es.onmessage = (e) => {
        const ev = JSON.parse(e.data) as { type: string; request?: ReqRecord; requests?: ReqRecord[] };
        if (ev.type === 'hello' && ev.requests) {
          set({ requests: Object.fromEntries(ev.requests.map((r) => [r.requestId, r])) });
        } else if (ev.request) {
          const prev = get().requests[ev.request.requestId];
          set((s) => ({ requests: { ...s.requests, [ev.request!.requestId]: ev.request! } }));
          if (prev && prev.status !== ev.request.status && get().myRequestIds.includes(ev.request.requestId)) {
            get().notify(`${ev.request.requestId}: ${statusLabel(ev.request.status, ev.request)}`);
          }
        }
      };
    }
  },

  go: (view) => set({ view }),

  openDemo: async (demoId) => {
    const demo = get().demos.find((d) => d.demoId === demoId);
    if (!demo) return;
    set({ demoId, view: 'session', turns: [], asset: null });
    if (demo.assetId) set({ asset: await api2.asset(demo.assetId) });
  },

  refreshAsset: async () => {
    const a = get().asset;
    if (a) set({ asset: await api2.asset(a.assetId) });
  },

  setLang: (lang) => set({ lang }),

  ask: async ({ text, media, sampleId, mediaLabel }) => {
    const { demoId, lang } = get();
    const q = text.trim() || 'What is this and is it OK? What should I do?';
    set((s) => ({ busy: true, turns: [...s.turns, { id: uid(), role: 'worker', text: q, mediaLabel }] }));
    try {
      const f = await api2.analyze({ demoId: demoId ?? undefined, text: q, lang, media, sampleId });
      const turnId = uid();
      if (f.detailsId) f.detailsPending = true;
      set((s) => ({ busy: false, turns: [...s.turns, { id: turnId, role: 'vsi', text: f.spokenReply, finding: f }] }));
      if (f.detailsId) {
        // two-phase answer: verdict is shown/spoken now; supporting detail arrives a few seconds later
        void api2.details(f.detailsId).then(
          (d) => set((s) => ({ turns: s.turns.map((t) => (t.id === turnId && t.finding ? { ...t, finding: { ...t.finding, ...d,
            action: { ...t.finding.action, partCodes: d.partCodes, question: d.question || t.finding.action.question }, detailsPending: false } } : t)) })),
          () => set((s) => ({ turns: s.turns.map((t) => (t.id === turnId && t.finding ? { ...t, finding: { ...t.finding, detailsPending: false } } : t)) })),
        );
      }
      if (f.assetId && f.assetId !== get().asset?.assetId) set({ asset: await api2.asset(f.assetId) });
      else if (f.assetId) void get().refreshAsset();
      else if (get().demoId === 'OPEN') set({ asset: null });
      if (get().speak && 'speechSynthesis' in window && f.spokenReply) {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(f.spokenReply);
        u.lang = /[\u0900-\u097F]/.test(f.spokenReply) || /^hi/.test(f.language) ? 'hi-IN' : 'en-IN';
        window.speechSynthesis.speak(u);
      }
      return f;
    } catch (e) {
      set((s) => ({ busy: false, turns: [...s.turns, { id: uid(), role: 'vsi', text: '', error: (e as Error).message }] }));
      return null;
    }
  },

  send: async (f) => {
    const { demoId, asset } = get();
    if (!demoId) return;
    const r = await api2.createRequest({
      demoId,
      assetId: asset?.assetId ?? f.assetId ?? (f.invoice ? String(f.invoice.extracted.invoiceNo ?? 'Invoice') : `AREA: ${f.area ?? 'live check'}`),
      componentId: f.componentId, title: f.action.title || f.finding, finding: f.finding,
      priority: f.action.priority, partCodes: f.action.partCodes, sopLineIds: f.sopLineIds, actionType: f.action.type,
      evidence: f.invoice
        ? f.invoice.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.check}: ${c.found} (expected ${c.expected})`).join('; ')
        : f.seen.concat(f.heard).join('; '),
    });
    set((s) => ({ requests: { ...s.requests, [r.requestId]: r }, myRequestIds: [...s.myRequestIds, r.requestId] }));
    get().notify(`${r.requestId} sent to ${r.approver}`);
  },

  decide: async (id, d) => {
    const r = await api2.decide(id, d, get().requests[id]?.approver ?? 'Approver');
    set((s) => ({ requests: { ...s.requests, [id]: r } }));
  },

  openDoc: (sopId, lineId) => set({ docSopId: sopId, docLine: lineId ?? null }),
  closeDoc: () => set({ docSopId: null, docLine: null }),
  notify: (toast) => {
    set({ toast });
    setTimeout(() => get().toast === toast && set({ toast: null }), 4500);
  },
  toggleSpeak: () => set((s) => ({ speak: !s.speak })),
  // Gemini Live: stream transcript fragments into the conversation (one open bubble per speaker turn)
  liveText: (role, text) =>
    set((s) => {
      const last = s.turns[s.turns.length - 1];
      if (last && last.live && last.open && last.role === role) {
        return { turns: [...s.turns.slice(0, -1), { ...last, text: last.text + text }] };
      }
      const closed = s.turns.map((t) => (t.live && t.open ? { ...t, open: false } : t));
      return { turns: [...closed, { id: uid(), role, text, live: true, open: true, mediaLabel: role === 'worker' ? '🎙 Live' : undefined }] };
    }),
  liveTurnEnd: () => set((s) => ({ turns: s.turns.map((t) => (t.live && t.open ? { ...t, open: false } : t)) })),
  setAutoLive: (autoLive) => set({ autoLive }),
  liveFinding: (f) => {
    // deep check triggered by voice (Live check_scene tool): same card as a typed question, details fill in after
    const turnId = uid();
    if (f.detailsId) f.detailsPending = true;
    set((s) => ({ busy: false, turns: [...s.turns.map((t) => (t.live && t.open ? { ...t, open: false } : t)), { id: turnId, role: 'vsi', text: f.spokenReply, finding: f }] }));
    if (f.assetId && f.assetId !== get().asset?.assetId) void api2.asset(f.assetId).then((a) => set({ asset: a }));
    if (f.detailsId) {
      void api2.details(f.detailsId).then(
        (d) => set((s) => ({ turns: s.turns.map((t) => (t.id === turnId && t.finding ? { ...t, finding: { ...t.finding, ...d,
          action: { ...t.finding.action, partCodes: d.partCodes, question: d.question || t.finding.action.question }, detailsPending: false } } : t)) })),
        () => set((s) => ({ turns: s.turns.map((t) => (t.id === turnId && t.finding ? { ...t, finding: { ...t.finding, detailsPending: false } } : t)) })),
      );
    }
  },
  addMyRequest: (r) => {
    const fresh = !get().myRequestIds.includes(r.requestId);
    set((s) => ({ requests: { ...s.requests, [r.requestId]: r }, myRequestIds: fresh ? [...s.myRequestIds, r.requestId] : s.myRequestIds }));
    if (fresh) get().notify(`🎙 ${r.requestId} sent by voice to ${r.approver}`);
  },
}));

export function statusLabel(s: string, r?: { doneLabel?: string }): string {
  if (s === 'next_step') return `Approved · ${r?.doneLabel ?? 'next step started'}`;
  return (
    {
      pending_approval: 'Waiting for approval',
      approved: 'Approved',
      rejected: 'Rejected',
      eptw_issued: 'Approved · e-PTW issued to LOTO crew',
      crew_dispatched: 'Approved · scaling & bolting crew dispatched',
    } as Record<string, string>
  )[s] ?? s;
}
