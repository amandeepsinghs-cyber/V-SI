import { create } from 'zustand';
import { api2, blobToBase64, toWav, type AssetCard, type ChatReply, type Demo, type Finding, type GuideSteps, type Journey, type Report, type ReqRecord } from './api2';
import { speak as speakVoice, stopSpeaking } from './voice2';
import { startLive, type LiveHandle } from './live';

export const INTRO = 'Hello, I am Vi, your Vedanta Intelligence Agent. Please tell me how I can help.';

export type V2View = 'home' | 'session' | 'approvals' | 'personas' | 'library';
export type CaptureKind = 'video' | 'audio' | 'photo' | 'camera';
export type LiveState = { state: 'connecting' | 'live' | 'speaking' | 'error'; t0: number; info?: string };
/** A captured or attached clip waiting for review: preview → (optional question) → Send to Vi, or Retake (D32). */
export interface Draft {
  kind: Exclude<CaptureKind, 'camera'> | 'file';
  blob: Blob;
  url: string;
  mime: string;
  label: string;
}

export interface Turn {
  id: string;
  role: 'worker' | 'vsi';
  text: string;
  mediaLabel?: string;
  finding?: Finding;
  chat?: ChatReply;
  welcome?: boolean;
  report?: Report;
  guide?: GuideSteps & { idx: number; done?: boolean };
  requestSent?: string;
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
  talk: (p: { text?: string; audio?: string; frame?: string | null }) => Promise<void>;
  makeReport: (scope?: 'session' | 'all', type?: 'shift' | 'wcr' | 'incident', requestId?: string) => Promise<Report | null>;
  closeJob: (id: string, fix: string, minutes?: number) => Promise<void>;
  approverRole: string;
  setApproverRole: (r: string) => void;
  alerts: boolean;
  enableAlerts: () => Promise<void>;
  journeys: Journey[];
  journey: { id: string; beat: number } | null;
  startJourney: (id: string) => Promise<void>;
  runBeat: (useExample?: boolean) => Promise<void>;
  /** The language the worker is ACTUALLY using (detected from their words), never fixed per persona. */
  convLanguage: string;
  lastWorkerText: string;
  stepJourney: (d: 1 | -1) => void;
  endJourney: () => void;
  startGuide: (sopId: string) => Promise<void>;
  guideMove: (turnId: string, d: 1 | -1 | 0) => void;
  draft: Draft | null;
  setDraft: (d: Draft | null) => void;
  sendDraft: (q: { text?: string; questionAudio?: string }) => Promise<void>;
  pendingCapture: CaptureKind | null;
  live: LiveState | null;
  liveDown: boolean;
  liveStart: () => Promise<boolean>;
  liveStop: () => void;
  liveSay: (text: string, as: 'user' | 'context') => void;
  liveMute: (m: boolean) => void;
  setPendingCapture: (k: CaptureKind | null) => void;
  addReport: (r: Report) => void;
  reportId: string | null;
  openReport: (id: string | null) => void;
  sendProposal: (turnId: string) => Promise<void>;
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
/** D45: short two-tone alert for the approver (no audio file needed). */
function beep() {
  try {
    const c = new AudioContext();
    [880, 1320].forEach((f, i) => {
      const o = c.createOscillator();
      const g = c.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.15, c.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + i * 0.18 + 0.16);
      o.connect(g).connect(c.destination);
      o.start(c.currentTime + i * 0.18);
      o.stop(c.currentTime + i * 0.18 + 0.17);
    });
    setTimeout(() => void c.close(), 600);
  } catch { /* ignore */ }
}
/** D34: one Gemini Live session for the whole app (Home + every session). The camera registers its frame source. */
let liveHandle: LiveHandle | null = null;
let liveFrameSource: (() => string | null) | null = null;
export const setLiveFrameSource = (f: (() => string | null) | null) => {
  liveFrameSource = f;
};
const liveOn = () => !!liveHandle;
let introSpoken = false;
const welcomeTurn = (): Turn => ({ id: uid(), role: 'vsi', text: INTRO, welcome: true });
const compactFinding = (f?: Finding) =>
  f ? { finding: f.finding, condition: f.condition, assetId: f.assetId, area: f.area, sopLineIds: f.sopLineIds, steps: f.steps, action: f.action?.title } : null;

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
  reportId: null,
  journeys: [],
  journey: null,
  approverRole: (() => { try { return localStorage.getItem('vsi_role') ?? ''; } catch { return ''; } })(),
  alerts: false,
  convLanguage: '',
  lastWorkerText: '',
  draft: null,
  pendingCapture: null,
  live: null,
  liveDown: false,

  init: async () => {
    const d = await api2.demos();
    set({ demos: d.demos, model: d.modelAnalyze });
    const jr = await api2.journeys().catch(() => ({ journeys: [] as Journey[] }));
    set({ journeys: jr.journeys });
    const p = new URLSearchParams(window.location.search);
    const demo = p.get('demo');
    if (demo && d.demos.some((x) => x.demoId === demo)) await get().openDemo(demo);
    if (p.get('screen') === 'approvals') set({ view: 'approvals' });
    if (p.get('report')) set({ reportId: p.get('report') });
    if (p.get('screen') === 'personas') set({ view: 'personas' });
    if (p.get('screen') === 'library') set({ view: 'library' });
    if (p.get('journey')) await get().startJourney(p.get('journey')!); // deep link for presenters: ?journey=J-P07
    if (typeof EventSource !== 'undefined') {
      const es = new EventSource('/api/v2/requests/stream');
      es.onmessage = (e) => {
        const ev = JSON.parse(e.data) as { type: string; request?: ReqRecord; requests?: ReqRecord[] };
        if (ev.type === 'hello' && ev.requests) {
          set({ requests: Object.fromEntries(ev.requests.map((r) => [r.requestId, r])) });
        } else if (ev.request) {
          const prev = get().requests[ev.request.requestId];
          const st = get();
          if (!prev && ev.request.status === 'pending_approval' && st.alerts && (!st.approverRole || st.approverRole === ev.request.approver)) {
            beep();
            try {
              if ('Notification' in window && Notification.permission === 'granted') new Notification(`Vi · ${ev.request.priority} request`, { body: `${ev.request.title} — from ${ev.request.requestedBy}` });
            } catch { /* ignore */ }
            st.notify(`🔔 New ${ev.request.priority} request: ${ev.request.title}`);
          }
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
    stopSpeaking();
    get().setDraft(null);
    const jr = get().journey;
    if (jr && get().journeys.find((x) => x.id === jr.id)?.demoId !== demoId) set({ journey: null });
    if (liveHandle && demoId !== get().demoId) get().liveStop(); // the live session is grounded in one demo's SOPs
    set({ demoId, view: 'session', turns: [welcomeTurn()], asset: null });
    // D28: Vi introduces itself (spoken once per visit; when Live starts, Live greets instead)
    if (!introSpoken && get().speak && !get().autoLive) {
      introSpoken = true;
      void speakVoice(INTRO);
    }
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
      set((s) => ({ busy: false, turns: [...s.turns, { id: turnId, role: 'vsi', text: f.spokenReply, finding: f }],
        convLanguage: f.language || s.convLanguage, lastWorkerText: text.trim() ? text : s.lastWorkerText }));
      if (f.detailsId) {
        // two-phase answer: verdict is shown/spoken now; supporting detail arrives a few seconds later
        void api2.details(f.detailsId).then(
          (d) => set((s) => ({ turns: s.turns.map((t) => (t.id === turnId && t.finding ? { ...t, finding: { ...t.finding, ...d,
            action: { ...t.finding.action, partCodes: d.partCodes, question: d.question || t.finding.action.question }, detailsPending: false } } : t)) })),
          () => set((s) => ({ turns: s.turns.map((t) => (t.id === turnId && t.finding ? { ...t, finding: { ...t.finding, detailsPending: false } } : t)) })),
        );
      }
      const outOfScope = f.scope === 'out_of_scope'; // D51: unrelated media never changes the machine card
      if (!outOfScope && f.assetId && f.assetId !== get().asset?.assetId) set({ asset: await api2.asset(f.assetId) });
      else if (!outOfScope && f.assetId) void get().refreshAsset();
      else if (!outOfScope && get().demoId === 'OPEN') set({ asset: null });
      if (liveOn() && outOfScope) {
        get().liveSay('[system update] The worker just showed something that is not about work. In one or two friendly sentences in their language, say what you can help with (machines and their sounds, safety hazards, SOP steps, past fixes, invoices and documents, requests and reports). Do not describe any person.', 'context');
      } else if (liveOn()) {
        // D35: the clip's grounded verdict goes into the live conversation; Live speaks it (no duplicate TTS)
        const cites = (f.citations ?? []).map((c) => `${c.sopId} line ${c.n}`).join(', ');
        get().liveSay(`[system update] Vi deep check of what the worker just sent (${mediaLabel ?? 'capture'}): condition ${f.condition}. ${f.finding}` +
          `${cites ? ` SOP: ${cites}.` : ''}${f.action?.title ? ` Recommended: ${f.action.title}.` : ''} Tell the worker in one or two short sentences in their language, ` +
          `then offer the next step or to send the request.`, 'context');
      } else if (get().speak && f.spokenReply) void speakVoice(f.spokenReply); // D26: Gemini TTS, never the browser voice
      return f;
    } catch (e) {
      set((s) => ({ busy: false, turns: [...s.turns, { id: uid(), role: 'vsi', text: '', error: (e as Error).message }] }));
      return null;
    }
  },

  // Conversation (D27/D28): typed or spoken (any language) -> /assist. With the camera on, the grounded deep check of the
  // current frame runs in parallel and is shown only if the person asked about the scene (no extra wait when they did).
  talk: async ({ text = '', audio, frame }) => {
    const { demoId, lang, turns } = get();
    if (text.trim()) set({ lastWorkerText: text });
    if (liveOn() && !audio && text.trim()) { // D35: typed text joins the live conversation, answered by voice
      set((s) => ({ turns: [...s.turns.map((t) => (t.live && t.open ? { ...t, open: false } : t)), { id: uid(), role: 'worker', text, mediaLabel: '⌨ to Live' }] }));
      get().liveSay(text, 'user');
      return;
    }
    if (get().busy) return;
    stopSpeaking();
    const wid = uid();
    set((s) => ({ busy: true, turns: [...s.turns, { id: wid, role: 'worker', text: audio ? '…' : text, mediaLabel: audio ? '🎙 Voice' : frame ? '📷 Live frame' : undefined }] }));
    const history = turns.filter((t) => !t.welcome && (t.text || t.chat)).slice(-6).map((t) => ({ role: t.role, text: t.chat?.reply ?? t.text }));
    const lastFinding = compactFinding([...turns].reverse().find((t) => t.finding)?.finding);
    const deep = frame ? api2.analyze({ demoId: demoId ?? undefined, text, lang, media: [{ mimeType: 'image/jpeg', data: frame }] }).catch(() => null) : null;
    try {
      const c = await api2.assist({ demoId: demoId ?? undefined, text, lang, audio: audio ? { mimeType: 'audio/wav', data: audio } : undefined,
        history, lastFinding, hasCamera: !!frame });
      set((s) => ({ turns: s.turns.map((t) => (t.id === wid ? { ...t, text: c.transcript || text || '🎙 (voice)' } : t)),
        convLanguage: c.language || s.convLanguage, lastWorkerText: c.transcript || text || s.lastWorkerText }));
      if (c.intent === 'check_scene' && deep) {
        set((s) => ({ turns: [...s.turns, { id: uid(), role: 'vsi', text: c.reply, chat: { ...c, citations: [], request: null } }] }));
        if (get().speak) void speakVoice(c.reply);
        const f = await deep;
        if (f) {
          if (f.detailsId) f.detailsPending = true;
          get().liveFinding(f);
          if (get().speak && f.spokenReply) void speakVoice(f.spokenReply);
        } else set((s) => ({ busy: false, turns: [...s.turns, { id: uid(), role: 'vsi', text: '', error: 'the check did not complete, please try again' }] }));
        set({ busy: false });
        return;
      }
      set((s) => ({ busy: false, turns: [...s.turns, { id: uid(), role: 'vsi', text: c.reply, chat: c }] }));
      if (get().speak && !liveOn()) void speakVoice(c.reply);
      if (c.intent === 'report') void get().makeReport(c.reportType === 'shift' || !c.reportType ? 'all' : 'session', c.reportType ?? 'shift');
    } catch (e) {
      set((s) => ({ busy: false, turns: [...s.turns, { id: uid(), role: 'vsi', text: '', error: (e as Error).message }] }));
    }
  },

  // V05 report: WCR-style shift report from the live request log + this session's findings (G4)
  makeReport: async (scope = 'all', type = 'shift', requestId) => {
    const findings = get().turns.filter((t) => t.finding).map((t) => compactFinding(t.finding) as Record<string, unknown>);
    try {
      const r = await api2.createReport({ demoId: 'all', findings, type, requestId, requestIds: scope === 'session' ? get().myRequestIds : [] });
      get().addReport(r);
      return r;
    } catch (e) {
      get().notify(`Report failed: ${(e as Error).message}`);
      return null;
    }
  },
  addReport: (r) => {
    set((s) => ({ turns: s.view === 'session' ? [...s.turns, { id: uid(), role: 'vsi', text: r.summary, report: r }] : s.turns }));
    get().notify(`📄 ${r.reportId} ready`);
    if (get().view !== 'session') set({ reportId: r.reportId });
  },
  openReport: (reportId) => set({ reportId }),
  // D44: close an approved job with what fixed it → a new verified past fix used from now on
  closeJob: async (id, fix, minutes) => {
    try {
      const r = await api2.closeJob(id, fix, minutes);
      set((s) => ({ requests: { ...s.requests, [id]: r.request } }));
      get().notify(`📚 Saved as past fix ${r.drona.cardId}`);
    } catch (e) {
      get().notify(`Could not close: ${(e as Error).message}`);
    }
  },
  setApproverRole: (approverRole) => {
    try { localStorage.setItem('vsi_role', approverRole); } catch { /* ignore */ }
    set({ approverRole });
  },
  enableAlerts: async () => {
    try {
      if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
    } catch { /* ignore */ }
    set({ alerts: true });
    beep();
  },

  setDraft: (d) => {
    const old = get().draft;
    if (old && old.url !== d?.url) URL.revokeObjectURL(old.url);
    set({ draft: d });
  },
  setPendingCapture: (pendingCapture) => set({ pendingCapture }),

  // ---------------- Persona journeys (§J · D37) — every beat runs a real feature, nothing is canned
  startJourney: async (id) => {
    const j = get().journeys.find((x) => x.id === id) ?? (await api2.journeys()).journeys.find((x) => x.id === id);
    if (!j) return;
    await get().openDemo(j.demoId);
    set({ journey: { id, beat: 0 } });
  },
  stepJourney: (d) => {
    const cur = get().journey;
    const j = cur && get().journeys.find((x) => x.id === cur.id);
    if (!cur || !j) return;
    set({ journey: { id: cur.id, beat: Math.max(0, Math.min(j.beats.length - 1, cur.beat + d)) } });
  },
  endJourney: () => set({ journey: null }),
  runBeat: async (useExample = false) => {
    const cur = get().journey;
    const j = cur && get().journeys.find((x) => x.id === cur.id);
    if (!cur || !j) return;
    const b = j.beats[cur.beat];
    const a = b.action;
    if (get().view !== 'session') set({ view: 'session' });
    const lastFinding = [...get().turns].reverse().find((t) => t.finding)?.finding;
    switch (a.type) {
      case 'ask':
      case 'live': {
        // never fixed in advance: the worker speaks in ANY language; the written phrase is only an example
        const ex = a.say ?? a.text ?? '';
        if (useExample) await get().talk({ text: ex });
        else if (await get().liveStart()) get().notify('🎙 Live is on — ask in any language');
        break;
      }
      case 'sample': {
        const demo = get().demos.find((d) => d.demoId === j.demoId);
        const s = demo?.samples.find((x) => x.id === a.sampleId);
        await get().ask({ text: a.text ?? '', sampleId: a.sampleId, mediaLabel: `${s?.kind === 'document' ? '📄' : s?.kind === 'photo' ? '📷' : '🎥'} ${s?.label ?? a.sampleId}` });
        break;
      }
      case 'guide':
        await get().startGuide(a.sopId ?? '');
        break;
      case 'send':
        if (lastFinding) await get().send(lastFinding);
        else get().notify('Run the check first, then send the request.');
        break;
      case 'approve': {
        const mine = get().myRequestIds.map((id) => get().requests[id]).filter(Boolean).reverse();
        const pending = mine.find((r) => r.status === 'pending_approval');
        if (pending) {
          await get().decide(pending.requestId, 'approve');
          get().notify(`✓ ${pending.requestId} approved by ${pending.approver}`);
        } else get().notify('No request waiting — send one first.');
        break;
      }
      case 'report':
        await get().makeReport('session');
        break;
    }
  },

  // ---------------- Guided step-by-step SOP (§J2 · D38): verified lines, NO-GO first, in the worker's language, spoken
  startGuide: async (sopId) => {
    set({ busy: true });
    try {
      // the guide speaks the language the worker is using right now; device language only if nothing was said yet
      let device = '';
      try {
        device = new Intl.DisplayNames(['en'], { type: 'language' }).of((navigator.language || 'en').split('-')[0]) ?? '';
      } catch {
        /* ignore */
      }
      const { convLanguage, lastWorkerText } = get();
      const g = await api2.guide(sopId, convLanguage || (lastWorkerText ? '' : device), lastWorkerText);
      const id = uid();
      set((s) => ({ busy: false, turns: [...s.turns, { id, role: 'vsi', text: '', guide: { ...g, idx: 0 } }] }));
      get().guideMove(id, 0);
    } catch (e) {
      set({ busy: false });
      get().notify(`Guide unavailable: ${(e as Error).message}`);
    }
  },
  guideMove: (turnId, d) => {
    const t = get().turns.find((x) => x.id === turnId);
    if (!t?.guide) return;
    const g = t.guide;
    const atEnd = d === 1 && g.idx >= g.steps.length - 1;
    const idx = atEnd ? g.idx : Math.max(0, Math.min(g.steps.length - 1, g.idx + d));
    set((s) => ({ turns: s.turns.map((x) => (x.id === turnId && x.guide ? { ...x, guide: { ...x.guide, idx, done: atEnd || x.guide.done } } : x)) }));
    if (atEnd) return;
    const st = g.steps[idx];
    const say = `${st.kind === 'nogo' ? '' : `${idx + 1 - g.steps.filter((x) => x.kind === 'nogo').length}. `}${st.text}`;
    if (liveOn()) get().liveSay(`[system update] Read this SOP step to the worker in ${g.lang}, exactly, in one breath, then wait: ${st.text}`, 'context');
    else if (get().speak) void speakVoice(say);
  },

  // ---------------- Gemini Live (D34–D36)
  liveStart: async () => {
    if (liveHandle) return true;
    stopSpeaking();
    if (get().view !== 'session' || !get().demoId) {
      set({ autoLive: true }); // suppress the spoken intro: Live greets
      await get().openDemo(get().demoId ?? 'OPEN');
      set({ autoLive: false });
    }
    if (!get().pendingCapture) set({ pendingCapture: 'camera' }); // Live sees what the worker sees
    set({ live: { state: 'connecting', t0: Date.now() } });
    try {
      liveHandle = await startLive({
        demoId: get().demoId ?? 'OPEN',
        grabFrame: () => liveFrameSource?.() ?? null,
        onState: (state, info) => {
          if (state === 'closed') {
            liveHandle = null;
            set({ live: null });
            return;
          }
          if (state === 'error') {
            const wasReady = get().live?.state !== 'connecting';
            liveHandle?.stop();
            liveHandle = null;
            set({ live: null, liveDown: !wasReady });
            get().notify(wasReady ? `Live ended: ${info ?? 'connection lost'}. Tap 🎙 to reconnect.` : 'Live voice unavailable here — 🎙 now records a voice message instead.');
            return;
          }
          const cur = get().live;
          if (!cur || cur.state !== state || cur.info !== info) set({ live: { state, t0: cur?.t0 ?? Date.now(), info } });
        },
      });
      return true;
    } catch (e) {
      liveHandle = null;
      set({ live: null, liveDown: true });
      get().notify(`Live voice unavailable (${(e as Error).message}) — 🎙 records a voice message instead.`);
      return false;
    }
  },
  liveStop: () => {
    liveHandle?.stop();
    liveHandle = null;
    set({ live: null });
  },
  liveSay: (text, _as) => liveHandle?.sendText(text),
  liveMute: (m) => liveHandle?.muteMic(m),
  // D32: the clip and the worker's question travel together. A spoken question (any language) is transcribed first.
  sendDraft: async ({ text = '', questionAudio }) => {
    const d = get().draft;
    if (!d || get().busy) return;
    let q = text.trim();
    if (questionAudio) {
      set({ busy: true });
      try {
        q = (await api2.transcribe({ mimeType: 'audio/wav', data: questionAudio })).transcript.trim() || q;
      } catch {
        /* the clip still goes; Vi asks its default question */
      }
      set({ busy: false });
    }
    let blob = d.blob;
    let mime = d.mime || 'application/octet-stream';
    if (mime.startsWith('audio/') && !/wav|mpeg|mp3|flac|aac/.test(mime)) {
      blob = await toWav(d.blob);
      mime = 'audio/wav';
    }
    const data = await blobToBase64(blob);
    get().setDraft(null);
    await get().ask({ text: q, media: [{ mimeType: mime.split(';')[0], data }], mediaLabel: d.label });
  },

  sendProposal: async (turnId) => {
    const t = get().turns.find((x) => x.id === turnId);
    const { demoId, asset } = get();
    const p = t?.chat?.request;
    if (!t || !p || !demoId || t.requestSent) return;
    const r = await api2.createRequest({ demoId, assetId: asset?.assetId ?? 'AREA: reported by voice', title: p.title, finding: p.finding,
      priority: p.priority, actionType: p.actionType, sopLineIds: t.chat?.sopLineIds ?? [], partCodes: [],
      evidence: `Raised from the Vi conversation (${t.chat?.language ?? 'any language'}).` });
    set((s) => ({ requests: { ...s.requests, [r.requestId]: r }, myRequestIds: [...s.myRequestIds, r.requestId],
      turns: s.turns.map((x) => (x.id === turnId ? { ...x, requestSent: r.requestId } : x)) }));
    get().notify(`${r.requestId} sent to ${r.approver}`);
  },

  send: async (f) => {
    const { demoId, asset } = get();
    if (!demoId) return;
    const r = await api2.createRequest({
      demoId,
      assetId: asset?.assetId ?? f.assetId ?? (f.invoice ? String(f.invoice.extracted.invoiceNo ?? 'Invoice') : `AREA: ${f.area ?? 'live check'}`),
      componentId: f.componentId, title: f.action.title || f.findingEn || f.finding, finding: f.findingEn || f.finding, // D42: approvers get English
      priority: f.action.priority, partCodes: f.action.partCodes, sopLineIds: f.sopLineIds, actionType: f.action.type,
      evidence: f.invoice
        ? f.invoice.checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.check}: ${c.found} (expected ${c.expected})`).join('; ')
        : f.seen.concat(f.heard).join('; '),
    });
    set((s) => ({ requests: { ...s.requests, [r.requestId]: r }, myRequestIds: [...s.myRequestIds, r.requestId] }));
    get().notify(`${r.requestId} sent to ${r.approver}`);
  },

  decide: async (id, d) => {
    const r = await api2.decide(id, d, get().requests[id]?.approver ?? 'Approver', get().approverRole && get().approverRole !== get().requests[id]?.approver ? get().approverRole : '');
    set((s) => ({ requests: { ...s.requests, [id]: r } }));
  },

  openDoc: (sopId, lineId) => set({ docSopId: sopId, docLine: lineId ?? null }),
  closeDoc: () => set({ docSopId: null, docLine: null }),
  notify: (toast) => {
    set({ toast });
    setTimeout(() => get().toast === toast && set({ toast: null }), 4500);
  },
  toggleSpeak: () => {
    if (get().speak) stopSpeaking();
    set((s) => ({ speak: !s.speak }));
  },
  // Gemini Live: stream transcript fragments into the conversation (one open bubble per speaker turn)
  liveText: (role, text) =>
    set((s) => {
      if (role === 'worker') s = { ...s, lastWorkerText: ((s.turns[s.turns.length - 1]?.live && s.turns[s.turns.length - 1]?.open && s.turns[s.turns.length - 1]?.role === 'worker') ? s.lastWorkerText + text : text) };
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
      closed: 'Closed · fix recorded',
      approved: 'Approved',
      rejected: 'Rejected',
      eptw_issued: 'Approved · e-PTW issued to LOTO crew',
      crew_dispatched: 'Approved · scaling & bolting crew dispatched',
    } as Record<string, string>
  )[s] ?? s;
}
