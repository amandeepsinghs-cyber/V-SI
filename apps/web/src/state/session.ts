import { create } from 'zustand';
import { api } from '../lib/api';
import type { Bootstrap, ChatResponse, Lang, Report, VisionResult } from '../lib/contracts';
import type { FeatureId } from '../features/ids';

export interface ChatMsg {
  id: string;
  role: 'user' | 'vsi';
  text: string;
  resp?: ChatResponse;
}

type ScanStatus = 'idle' | 'scanning' | 'done' | 'error';

interface SessionState {
  boot: Bootstrap | null;
  bootError: string | null;
  active: FeatureId;
  personaId: string;
  lang: Lang;
  sceneId: string | null;
  scanStatus: ScanStatus;
  vision: VisionResult | null;
  chat: ChatMsg[];
  chatBusy: boolean;
  reports: Report[];
  activeReportId: string | null;
  toast: string | null;
  /** Report whose approval triggers the knowledge-flywheel moment (F-48). */
  flywheel: Report | null;
  lensSource: 'camera' | 'cctv';

  init: () => Promise<void>;
  go: (f: FeatureId) => void;
  setPersona: (id: string) => void;
  setLang: (l: Lang) => void;
  selectScene: (id: string) => void;
  scan: (opts?: { imageBase64?: string }) => Promise<void>;
  ask: (message: string) => Promise<void>;
  generateReport: () => Promise<void>;
  approve: (reportId: string) => Promise<void>;
  openReport: (id: string) => void;
  notify: (msg: string) => void;
  dismissFlywheel: () => void;
  setLensSource: (s: 'camera' | 'cctv') => void;
}

const SCAN_MIN_MS = 1600; // lets the lens scan animation play: the "intelligence at work" moment
const uid = () => Math.random().toString(36).slice(2, 10);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const useSession = create<SessionState>((set, get) => ({
  boot: null,
  bootError: null,
  active: 'home',
  personaId: 'P02',
  lang: 'auto',
  sceneId: null,
  scanStatus: 'idle',
  vision: null,
  chat: [],
  chatBusy: false,
  reports: [],
  activeReportId: null,
  toast: null,
  flywheel: null,
  lensSource: 'camera',

  init: async () => {
    try {
      const boot = await api.bootstrap();
      const params = new URLSearchParams(window.location.search);
      const sceneParam = params.get('scene');
      const sceneId = boot.scenes.find((s) => s.sceneId === sceneParam)?.sceneId ?? boot.scenes[0]?.sceneId ?? null;
      const tab = params.get('tab');
      const tabs: FeatureId[] = ['home', 'lens', 'ask', 'guide', 'reports', 'inbox'];
      set({ boot, sceneId, bootError: null, ...(tabs.includes(tab as FeatureId) ? { active: tab as FeatureId } : {}) });
      const reports = await api.listReports();
      set({ reports });
    } catch (e) {
      set({ bootError: (e as Error).message });
    }
  },

  go: (active) => set({ active }),
  setPersona: (personaId) => set({ personaId }),
  setLang: (lang) => set({ lang }),
  selectScene: (sceneId) => {
    const persona = get().boot?.scenes.find((x) => x.sceneId === sceneId)?.personaId;
    set({ sceneId, vision: null, scanStatus: 'idle', ...(persona ? { personaId: persona } : {}) });
  },

  scan: async (opts) => {
    const { sceneId, personaId, lang } = get();
    set({ scanStatus: 'scanning', vision: null });
    try {
      const [vision] = await Promise.all([
        api.vision({ sceneId: sceneId ?? undefined, imageBase64: opts?.imageBase64, personaId, lang }),
        wait(SCAN_MIN_MS),
      ]);
      set({ vision, scanStatus: 'done', sceneId: vision.scene.sceneId });
    } catch (e) {
      set({ scanStatus: 'error' });
      get().notify(`Scan failed: ${(e as Error).message}`);
    }
  },

  ask: async (message) => {
    const { lang, sceneId, personaId } = get();
    const userMsg: ChatMsg = { id: uid(), role: 'user', text: message };
    set((s) => ({ chat: [...s.chat, userMsg], chatBusy: true }));
    try {
      const [resp] = await Promise.all([
        api.chat({ message, lang, sceneId: sceneId ?? undefined, personaId }),
        wait(900),
      ]);
      set((s) => ({ chat: [...s.chat, { id: uid(), role: 'vsi', text: resp.answer, resp }], chatBusy: false }));
    } catch (e) {
      set({ chatBusy: false });
      get().notify(`V-SI could not answer: ${(e as Error).message}`);
    }
  },

  generateReport: async () => {
    const { sceneId, personaId } = get();
    if (!sceneId) return;
    try {
      const rep = await api.createReport({ sceneId, personaId });
      set((s) => ({ reports: [rep, ...s.reports], activeReportId: rep.reportId, active: 'reports' }));
      get().notify(`${rep.code} drafted · pending supervisor approval`);
    } catch (e) {
      get().notify(`Report failed: ${(e as Error).message}`);
    }
  },

  approve: async (reportId) => {
    try {
      const res = await api.approve(reportId);
      const updated = get().reports.map((r) => (r.reportId === reportId ? { ...r, status: res.status } : r));
      set({ reports: updated, flywheel: updated.find((r) => r.reportId === reportId) ?? null });
      get().notify(res.message);
    } catch (e) {
      get().notify(`Approval failed: ${(e as Error).message}`);
    }
  },

  openReport: (id) => set({ activeReportId: id, active: 'reports' }),

  dismissFlywheel: () => set({ flywheel: null }),
  setLensSource: (lensSource) => set({ lensSource }),

  notify: (toast) => {
    set({ toast });
    setTimeout(() => get().toast === toast && set({ toast: null }), 4200);
  },
}));
