import React, { useEffect, useRef, useState } from 'react';
import { Columns2, FileText, Monitor, RotateCcw, Smartphone, Sparkles, X } from 'lucide-react';
import { MobileApp } from './mobile/MobileApp';
import { api, compressImageFile, getStoredToken, requestBrowserGPS, setStoredToken } from './platform/api';
import { startLive, type LiveHandle } from './platform/live';
import { cameraBus, speak, stopSpeaking } from './platform/media';
import {
  clearPersona, discard as discardOutbox, enqueue, isOffline, listOutbox, looksLikeNetworkError, onDelivered, onOfflineChange,
  refreshFieldPack, retryFailed, setSimulatedOffline, simulatedOffline, startOutboxSync, type FieldPack, type OutboxItem,
} from './platform/offline';
import { MisPanel } from './mobile/OpsViews';
import { DemoGuide } from './studio/DemoGuide';
import { CapabilitiesTab } from './studio/CapabilitiesTab';
import { AndroidFrame } from './simulator/AndroidFrame';
import { LiveArchitectureTab } from './studio/LiveArchitectureTab';
import { HazardWindowStack } from './studio/HazardWindowStack';
import { ManagerPhonePane } from './studio/ManagerPhonePane';
import { MachineStudio3D } from './studio/MachineStudio3D';
import { TicketDetailSheet } from './mobile/TicketDetailSheet';
import { playApprovalChime } from './platform/alertSound';
import type {
  AndroidNotification,
  ChatMessage,
  ChatSession,
  DirectoryProfile,
  EarlyManagerAlert,
  GeoContext,
  HazardCard,
  HazardWindow,
  McpCatalogItem,
  MineSite,
  SafetyChecklist,
  Schematic3D,
  SopItem,
  TicketRecord,
  TraceEvent,
  UserProfile,
  VisualGuideBundle,
} from './types/saathi';

type TopTab = 'mobile' | 'dual' | 'voice360' | 'guides' | 'knowledge' | 'architecture' | 'capabilities';

const CUSTOMER_DEMO_STEPS = [
  {
    num: 1,
    short: '1. Day-1 PPE',
    title: 'Act 1: New Employee Onboarding & Mandatory Crusher Deck PPE',
    prompt: 'Hi Vi, today is my first shift on the crusher deck. What mandatory safety PPE do I need and what general rules must I check before starting?',
    kind: 'ask' as const,
  },
  {
    num: 2,
    short: '2. Jaw Crusher',
    title: 'Act 2: Mining Machine Ops — Jaw Crusher CR-04 (3D & Blueprint)',
    prompt: 'What is this Primary Jaw Crusher CR-04 machine and how do I safely inspect and start it step by step?',
    kind: 'ask' as const,
  },
  {
    num: 3,
    short: '3. Oil Spill Kit',
    title: 'Act 3: Small Hydraulic Oil Spill — 4-Step Yellow Boom Containment',
    prompt: 'There is a small hydraulic oil spill near Conveyor CV-12 and a spill kit is available. Show me step by step how to lay the yellow boom ring and tie the rope.',
    kind: 'ask' as const,
  },
  {
    num: 4,
    short: '4. Fire Video 🚨',
    title: 'Act 4-5: Conveyor Fire Video Detection & Class-Aware Extinguisher GPS',
    prompt: 'I see smoke and sparks burning on Conveyor CV-12 idler! Tell me which fire extinguisher in this building to use.',
    kind: 'fire_video' as const,
  },
  {
    num: 5,
    short: '5. Molten Spill 🚨',
    title: 'Act 6: Molten Metal Spill — Immediate Auto-Dispatch (Non-Actionable)',
    prompt: 'There is a molten metal spill from the furnace ladle on the casthouse floor! What do I do?',
    kind: 'molten_dispatch' as const,
  },
  {
    num: 6,
    short: '6. Methane CH₄ ⚠️',
    title: 'Act 8: Proactive IoT Sector-4 Methane (CH₄) Spike Alert',
    prompt: '',
    kind: 'proactive_methane' as const,
  },
  {
    num: 7,
    short: '7. Manager Dispatch',
    title: 'Act 9-10: Supervisor Approves, Assigns Corrective Action & Views Report',
    prompt: '',
    kind: 'manager_hint' as const,
  },
];

export const App: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const explicitAndroidView = params.get('mode') === 'app' || params.get('view') === 'android';
  const isDirectMobileMode = explicitAndroidView || window.innerWidth < 960;

  const [fullAppMode, setFullAppMode] = useState(isDirectMobileMode);
  const [activeTab, setActiveTab] = useState<TopTab>('mobile');
  const [splitView, setSplitView] = useState(false);
  // Mobile / Web toggle (D55): Web shows the same app full-width, without the phone.
  const [webView, setWebView] = useState(['web', 'desktop'].includes(params.get('view') || '') || !!params.get('journey'));
  // Deep links (W20): ?persona=P07|APPROVER · ?screen=requests|library|journey · ?journey=J-P07 · ?view=web|desktop
  const linkPersona = params.get('persona');
  const linkScreen = params.get('screen');
  const linkJourney = params.get('journey');
  const [guideOpen, setGuideOpen] = useState(true);

  const [user, setUser] = useState<UserProfile | null>(null);
  const userRef = useRef<UserProfile | null>(null);
  userRef.current = user;
  const [directoryProfile, setDirectoryProfile] = useState<DirectoryProfile | null>(null);
  const [personas, setPersonas] = useState<UserProfile[]>([]);
  const [sops, setSops] = useState<SopItem[]>([]);
  const [schematics, setSchematics] = useState<Record<string, Schematic3D>>({});
  const [mcpCatalog, setMcpCatalog] = useState<McpCatalogItem[]>([]);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [chatSessions, setChatSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string>('');
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [rbacScope, setRbacScope] = useState('USER');
  const [cachedAssets, setCachedAssets] = useState<any[]>([]);
  const [traces, setTraces] = useState<TraceEvent[]>([]);
  const [callCounts, setCallCounts] = useState<Record<string, number>>({});
  const [lastLatencyMs, setLastLatencyMs] = useState<Record<string, number>>({});

  const [activeLanguage, setActiveLanguage] = useState('Any language');
  const [activeGuide, setActiveGuide] = useState<VisualGuideBundle | null>(null);
  const [hazardsCatalog, setHazardsCatalog] = useState<HazardCard[]>([]);
  const [hazardWindows, setHazardWindows] = useState<HazardWindow[]>([]);
  const [sidePanelMode, setSidePanelMode] = useState<'hazards' | 'guide'>('hazards');
  const [voice360RightMode, setVoice360RightMode] = useState<'hazards' | 'ops'>('hazards');
  const [voice360Input, setVoice360Input] = useState('');
  const [voice360Sending, setVoice360Sending] = useState(false);
  const nextWindowNumRef = useRef(1);
  const liveHazardRef = useRef<HazardCard | null>(null);
  const [notification, setNotification] = useState<AndroidNotification | null>(null);
  const [managerNotification, setManagerNotification] = useState<AndroidNotification | null>(null);
  const [activeDemoStep, setActiveDemoStep] = useState<number>(0);
  const [demoStepBusy, setDemoStepBusy] = useState<boolean>(false);
  const [signalBanner, setSignalBanner] = useState<string | null>(null);
  const [micActive, setMicActive] = useState(false);
  const [voiceMode, setVoiceMode] = useState<'live' | 'tts'>('live');
  const voiceModeRef = useRef<'live' | 'tts'>('live');
  const [liveConnected, setLiveConnected] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [liveCaption, setLiveCaption] = useState('');
  const [selectedDesktopTicketId, setSelectedDesktopTicketId] = useState<string | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const speechRecRef = useRef<any>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const liveRef = useRef<LiveHandle | null>(null);
  const liveTurnRef = useRef({ user: '', model: '' });
  const liveSidRef = useRef('');
  const liveChecklistRef = useRef<SafetyChecklist | null>(null);
  const livePhotoRef = useRef<{ url: string; label: string } | null>(null);
  const messagesRef = useRef<ChatMessage[]>([]);
  messagesRef.current = messages;
  const [mineSites, setMineSites] = useState<MineSite[]>([]);
  const [geoContext, setGeoContext] = useState<GeoContext | null>(null);

  /**
   * Non-overwriting Multi-Window Hazard Console opener:
   * - Opening a DIFFERENT hazard appends Window #N alongside existing open windows.
   * - Re-referencing an already-open hazard updates its severity/view in place without closing others.
   */
  const openHazardWindow = (card: HazardCard, preferredView?: HazardWindow['activeView']) => {
    if (!card?.hazard_id) return;
    setSidePanelMode('hazards');
    setVoice360RightMode('hazards');
    setHazardWindows((prev) => {
      const existing = prev.find((w) => w.card.hazard_id === card.hazard_id);
      if (existing) {
        const nextSev = card.severity || existing.severity;
        return prev.map((w) =>
          w.windowId === existing.windowId
            ? {
                ...w,
                card,
                severity: nextSev,
                activeView: preferredView || w.activeView,
                minimized: false,
              }
            : w,
        );
      }
      const num = nextWindowNumRef.current++;
      const newWin: HazardWindow = {
        windowId: `win-${card.hazard_id}-${Date.now()}-${num}`,
        windowNumber: num,
        openedAt: new Date().toISOString(),
        card,
        severity: card.severity || 'minor_kit',
        activeView: preferredView || card.initial_view || '3d',
        minimized: false,
      };
      return [...prev, newWin];
    });
  };

  const closeHazardWindow = (windowId: string) =>
    setHazardWindows((prev) => prev.filter((w) => w.windowId !== windowId));

  const toggleMinimizeHazardWindow = (windowId: string) =>
    setHazardWindows((prev) => prev.map((w) => (w.windowId === windowId ? { ...w, minimized: !w.minimized } : w)));

  const changeHazardSeverity = (windowId: string, severity: 'minor_kit' | 'major_abrupt') =>
    setHazardWindows((prev) =>
      prev.map((w) => {
        if (w.windowId !== windowId) return w;
        const activeBranch = severity === 'major_abrupt' ? w.card.major_abrupt : w.card.minor_kit;
        return {
          ...w,
          severity,
          card: { ...w.card, severity, active_branch: activeBranch },
        };
      }),
    );

  const changeHazardView = (windowId: string, activeView: HazardWindow['activeView']) =>
    setHazardWindows((prev) => prev.map((w) => (w.windowId === windowId ? { ...w, activeView, minimized: false } : w)));

  const loadWorkspaceData = async () => {
    const [cfg, demo, sitesRes, geoRes, hazRes] = await Promise.all([
      api.getConfig(),
      api.getDemoPersonas(),
      api.getGeoSites(),
      api.getGeoContext({}),
      api.getHazards().catch(() => ({ count: 0, hazards: [] as HazardCard[] })),
    ]);
    setSops(cfg.sops);
    setSchematics(cfg.schematics_3d);
    setMcpCatalog(cfg.mcp_catalog);
    setPersonas(demo.personas);
    setMineSites(sitesRes.sites);
    setGeoContext(geoRes);
    setHazardsCatalog(hazRes.hazards || []);

    const [tr, cache] = await Promise.all([api.getTraces(), api.getAssetCache()]);
    setTraces(tr.traces);
    setCallCounts(tr.call_counts);
    setLastLatencyMs(tr.last_latency_ms);
    setCachedAssets(cache.assets);
  };

  const refreshUserScopedData = async (currentSessId?: string) => {
    const [tRes, cRes, dRes, tr, cache] = await Promise.all([
      api.getTickets(),
      api.getChats(),
      api.getDirectoryProfile(),
      api.getTraces(),
      api.getAssetCache(),
    ]);
    setTickets(tRes.tickets);
    setRbacScope(tRes.rbac_scope);
    setDirectoryProfile(dRes.profile);
    const sessions: ChatSession[] = cRes.sessions || [];
    setChatSessions(sessions);
    // Only populate active chat if a live session has started; NEVER auto-open old chats on login!
    const sid = currentSessId ?? activeSessionId;
    // I-77: a late refresh for a conversation that is no longer open (e.g. Live just ended, then New conversation) must not
    // put the old chat back on screen
    if (currentSessId && activeSidRef.current && currentSessId !== activeSidRef.current) {
      setTraces(tr.traces); setCallCounts(tr.call_counts); setLastLatencyMs(tr.last_latency_ms); setCachedAssets(cache.assets);
      return;
    }
    if (sid) {
      const activeSess = sessions.find((s) => s.session_id === sid);
      setMessages(activeSess ? activeSess.messages : []);
    } else {
      setMessages([]);
    }
    setTraces(tr.traces);
    setCallCounts(tr.call_counts);
    setLastLatencyMs(tr.last_latency_ms);
    setCachedAssets(cache.assets);
  };

  const refreshUserScopedDataRef = useRef(refreshUserScopedData);
  refreshUserScopedDataRef.current = refreshUserScopedData;

  useEffect(() => {
    loadWorkspaceData().catch(console.error);
    const tabPersona = sessionStorage.getItem('vi_persona');
    if (linkPersona || linkJourney) {
      const pid = linkPersona || (linkJourney || '').replace(/^J-/, '');
      handleLogin(`${pid.toLowerCase()}@vi.demo`, '').catch(() => undefined);
    } else if (tabPersona) {
      api
        .me()
        .then((res) => {
          setUser(res.user);
          return refreshUserScopedData();
        })
        .catch(() => {
          setStoredToken(null);
          setUser(null);
        });
    } else {
      // Fresh tab: show the Simulated Login / Persona Chooser screen (never inherit stale OPS-HEAD from localStorage!)
      setStoredToken(null);
      setUser(null);
    }

    // Live trace socket, reconnecting with backoff (the platform closes long-lived sockets)
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    let ws: WebSocket | null = null;
    let closed = false;
    let retry = 1000;
    let timer = 0;
    const connect = () => {
      ws = new WebSocket(`${proto}//${window.location.host}/ws/trace`);
      ws.onopen = () => { retry = 1000; };
      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data.type === 'trace_event') {
            setTraces((prev) => [data.event, ...prev].slice(0, 50));
            setCallCounts(data.call_counts || {});
            setLastLatencyMs(data.last_latency_ms || {});
          } else if (data.type === 'trace_snapshot') {
            setCallCounts(data.call_counts || {});
            setLastLatencyMs(data.last_latency_ms || {});
          }
        } catch {
          // ignore parse errors
        }
      };
      ws.onclose = () => {
        if (closed) return;
        timer = window.setTimeout(connect, retry);
        retry = Math.min(retry * 2, 30000);
      };
    };
    connect();
    return () => {
      closed = true;
      window.clearTimeout(timer);
      ws?.close();
    };
  }, []);

  // Approver alert (D45): two-tone beep + browser notification, only when the approver turned alerts on.
  const alertApprover = (title: string, body: string) => {
    try {
      const ctx = new AudioContext();
      [880, 660].forEach((f, i) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = f;
        g.gain.value = 0.08;
        o.connect(g).connect(ctx.destination);
        o.start(ctx.currentTime + i * 0.18);
        o.stop(ctx.currentTime + i * 0.18 + 0.15);
      });
      window.setTimeout(() => void ctx.close(), 800);
    } catch {
      /* sound is optional */
    }
    if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body });
  };

  // Requests update live (approval by the boss shows up for the worker without a reload).
  const refreshRef = useRef<() => void>(() => undefined);
  const seenOnceRef = useRef(false); // the first load is a snapshot, not "new" requests
  refreshRef.current = () => {
    if (!user) return;
    api
      .getTickets()
      .then((tRes) => {
        setTickets((prev) => {
          const before = new Map(prev.map((t) => [t.ticket_id, t.raw_status]));
          for (const t of tRes.tickets) {
            const was = before.get(t.ticket_id);
            if (was && was !== t.raw_status && was === 'pending_approval' && user.role === 'ground_worker') {
              const okd = t.raw_status === 'approved' || t.raw_status === 'next_step';
              setSignalBanner(`Request ${t.ticket_id} ${okd ? 'approved' : 'rejected'} by ${t.decided_by || 'the approver'}`);
              setNotification({ app: 'Vi', title: okd ? 'Request approved · Crew Dispatched' : 'Request rejected', body: `${t.ticket_id} · ${t.title}` });
              if (okd) playApprovalChime();
            }
            const role = localStorage.getItem('vi_role') || '';
            if (!was && seenOnceRef.current && user.role !== 'ground_worker' && t.raw_status === 'pending_approval' && (!role || role === t.approver)) {
              setSignalBanner(`New request ${t.ticket_id} from ${t.reporter_name}`);
              setNotification({ app: 'Vi', title: 'New request to decide', body: `${t.ticket_id} · ${t.title}` });
              if (localStorage.getItem('vi_alerts') === '1') alertApprover(`New request ${t.ticket_id}`, t.title);
            }
          }
          seenOnceRef.current = true;
          return tRes.tickets;
        });
        setRbacScope(tRes.rbac_scope);
      })
      .catch(() => undefined);
  };
  useEffect(() => {
    const tick = () => refreshRef.current();
    const timer = window.setInterval(tick, 4000); // fallback if the live stream is not available
    window.addEventListener('vi-refresh', tick);
    // W14: real-time request stream (server-sent events): a decision shows up within a second on every screen
    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/v2/requests/stream');
      es.onmessage = () => tick();
    } catch {
      es = null;
    }
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('vi-refresh', tick);
      es?.close();
    };
  }, []);

  // ── I-30 offline: outbox (captures waiting for network), field pack, online state ──
  const [liveSpeaking, setLiveSpeaking] = useState(false); // P7 Live mode orb
  const [liveTurn, setLiveTurn] = useState<{ user: string; model: string }>({ user: '', model: '' }); // I-49: both sides as text
  const liveTurnDoneRef = useRef(false);
  const [offlineNow, setOfflineNow] = useState(isOffline());
  const [simOffline, setSimOffline] = useState(simulatedOffline());
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [fieldPack, setFieldPack] = useState<FieldPack | undefined>(undefined);
  const previewUrls = useRef<Map<string, string>>(new Map());
  const reloadOutbox = async () => {
    try {
      const items = await listOutbox();
      const keep = new Set(items.map((i) => i.id));
      for (const [id, url] of previewUrls.current) if (!keep.has(id)) { URL.revokeObjectURL(url); previewUrls.current.delete(id); }
      setOutbox(items.map((i) => {
        if (i.blob && !previewUrls.current.has(i.id)) previewUrls.current.set(i.id, URL.createObjectURL(i.blob));
        return { ...i, preview_url: previewUrls.current.get(i.id) };
      }));
    } catch {
      setOutbox([]);
    }
  };
  const afterMediaTurnRef = useRef<(sid: string, res: any, what: string) => Promise<void>>(async () => undefined);
  const activeSidRef = useRef('');
  activeSidRef.current = activeSessionId;
  useEffect(() => {
    startOutboxSync();
    void reloadOutbox();
    const offChange = onOfflineChange(() => {
      setOfflineNow(isOffline());
      setSimOffline(simulatedOffline());
      void reloadOutbox();
    });
    const offDelivered = onDelivered(async ({ item, result }) => {
      const what = item.kind === 'text' ? 'question' : item.kind === 'voice' ? 'voice message' : item.media_kind || 'capture';
      setSignalBanner(`Back online: your ${what} saved offline at ${new Date(item.captured_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} has been checked by Vi.`);
      setNotification({ app: 'Vi', title: 'Offline capture checked', body: (result?.finding || result?.reply || '').slice(0, 90) });
      if (item.session_id === activeSidRef.current) {
        if (item.kind === 'media') await afterMediaTurnRef.current(item.session_id, result, what);
        else await refreshUserScopedDataRef.current(item.session_id);
      } else {
        await refreshUserScopedDataRef.current();
      }
      void reloadOutbox();
    });
    return () => { offChange(); offDelivered(); };
  }, []);
  useEffect(() => {
    if (!user) { setFieldPack(undefined); return; }
    void reloadOutbox();
    refreshFieldPack().then(setFieldPack).catch(() => undefined);
  }, [user?.user_id, offlineNow]);
  const queueOffline = async (item: Parameters<typeof enqueue>[0]) => {
    await enqueue(item);
    await reloadOutbox();
    setSignalBanner('No network: saved on this phone. Vi will check it as soon as you are back online.');
  };
  const offlineProps = {
    offline: offlineNow,
    simulated: simOffline,
    outbox: outbox.filter((o) => o.session_id === activeSessionId),
    outboxCount: outbox.length,
    fieldPack,
    onToggleSimulated: () => setSimulatedOffline(!simulatedOffline()),
    onRetry: (id: string) => void retryFailed(id),
    onDiscard: async (id: string) => { await discardOutbox(id); await reloadOutbox(); },
  };

  const handleLogin = async (email: string, password: string) => {
    stopLive();
    seenOnceRef.current = false;
    const res = await api.login(email, password);
    userRef.current = res.user;
    setUser(res.user);
    setActiveLanguage('Any language');
    if (res.user.site_id && res.user.site_id !== 'ALL-SITES') api.getGeoContext({ site_id: res.user.site_id }).then(setGeoContext).catch(() => undefined);
    // Always open fresh empty voice-first home screen on login
    const freshSid = `SESS-${res.user.user_id}-${Date.now()}`;
    setActiveSessionId(freshSid);
    setMessages([]);
    setActiveGuide(null);
    setHazardWindows([]);
    nextWindowNumRef.current = 1;
    await refreshUserScopedData(freshSid);
  };

  const handleNewSession = () => {
    if (!user) return;
    stopLive();
    const freshSid = `SESS-${user.user_id}-${Date.now()}`;
    setActiveSessionId(freshSid);
    setMessages([]);
    setActiveGuide(null);
    setHazardWindows([]);
    nextWindowNumRef.current = 1;
  };

  const handleOpenSession = (sid: string) => {
    stopLive();
    setActiveSessionId(sid);
    const target = chatSessions.find((s) => s.session_id === sid);
    setMessages(target ? target.messages : []);
    setActiveGuide(null);
  };

  const handleDeleteSession = async (sid: string) => {
    await api.deleteChat(sid);
    if (sid === activeSessionId) {
      const freshSid = user ? `SESS-${user.user_id}-${Date.now()}` : '';
      setActiveSessionId(freshSid);
      setMessages([]);
      setActiveGuide(null);
      await refreshUserScopedData(freshSid);
    } else {
      await refreshUserScopedData(activeSessionId);
    }
  };

  const handleLogout = () => {
    stopLive();
    const was = getStoredToken();
    if (was) void clearPersona(was).then(reloadOutbox).catch(() => undefined);
    setStoredToken(null);
    setUser(null);
    setDirectoryProfile(null);
    setActiveSessionId('');
    setMessages([]);
    setChatSessions([]);
    setTickets([]);
    setHazardWindows([]);
    nextWindowNumRef.current = 1;
  };

  const handleSendMessage = async (text: string, photoLabel = '', photoUrl = '', signal?: AbortSignal) => {
    const activeUser = userRef.current;
    if (!activeUser) return;
    const sid = activeSessionId || `SESS-${activeUser.user_id}-${Date.now()}`;
    if (!activeSessionId) setActiveSessionId(sid);
    if (liveRef.current) {
      // D35: with Live on, typed text goes into the live conversation and Vi answers by voice; the exchange is saved at turn end
      liveTurnRef.current.user += (liveTurnRef.current.user ? ' ' : '') + text;
      setMessages((prev) => [...prev, { sender: 'user', text, language: '', intent: 'query' }]);
      liveRef.current.sendText(text);
      return;
    }
    if (isOffline()) {
      await queueOffline({ session_id: sid, kind: 'text', message: text });
      return;
    }
    let res: any;
    try {
      res = await api.interact(sid, text, photoLabel, photoUrl, '', signal);
    } catch (err) {
      if (looksLikeNetworkError(err) && !signal?.aborted) {
        await queueOffline({ session_id: sid, kind: 'text', message: text });
        return;
      }
      throw err;
    }
    setActiveLanguage(res.language || 'English');
    if (res.visual_guide) setActiveGuide(res.visual_guide);
    if (res.hazard_card) {
      const lowTxt = text.toLowerCase();
      const autoView: '3d' | 'blueprint' | 'video' =
        /\b(video|play|watch|clip|chalao)\b/.test(lowTxt)
          ? 'video'
          : /\b(image|images|photo|photos|picture|pictures|blueprint|diagram|sketch|kit\s*photo)\b/.test(lowTxt)
            ? 'blueprint'
            : '3d';
      openHazardWindow(res.hazard_card, autoView);
      if (/\b(show\s*me|open|3d|video|play|image|photo|picture|blueprint|how\s*(to|do\s*i)\s*(wear|use|operate)|dikhao|kaise)\b/.test(lowTxt)) {
        window.dispatchEvent(new CustomEvent('vi-show', { detail: { what: 'hazard', hazard_card: res.hazard_card, auto_open_view: autoView } }));
      }
    }
    if (res.comms?.android_notification) {
      setNotification(res.comms.android_notification);
      setSignalBanner(`Request ${res.ticket?.ticket_id} sent to ${res.comms.recipient} for approval`);
    }
    await refreshUserScopedData(sid);
  };

  const handleUploadMedia = async (file: File, prompt = '', signal?: AbortSignal, audioBlob?: Blob | null) => {
    const activeUser = userRef.current;
    if (!activeUser) return;
    const sid = activeSessionId || `SESS-${activeUser.user_id}-${Date.now()}`;
    if (!activeSessionId) setActiveSessionId(sid);
    let upload = file;
    if (file.type.startsWith('image/') && file.size > 400 * 1024) {
      try {
        const dataUrl = await compressImageFile(file);
        const bin = atob(dataUrl.split(';base64,')[1]);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        upload = new File([bytes], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
      } catch {
        upload = file; // keep the original if the browser cannot re-encode it
      }
    } else if (file.size > 25 * 1024 * 1024) {
      throw new Error('413: file over 25 MB');
    }
    const mediaKind = file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'sound' : file.type.startsWith('image/') ? 'photo' : 'document';
    const queueIt = () => queueOffline({
      session_id: sid, kind: 'media', media_kind: mediaKind, blob: upload, filename: upload.name, mime: upload.type, message: prompt,
      geo: geoContext ? { site_id: geoContext.site_id, lat: geoContext.lat, lon: geoContext.lon, gps_source: geoContext.gps_source } : null,
    });
    if (isOffline()) return queueIt();
    let res: any;
    try {
      res = await api.interactMedia(upload, prompt, sid, geoContext, '', signal, audioBlob);
    } catch (err) {
      if (looksLikeNetworkError(err) && !signal?.aborted) return queueIt();
      throw err;
    }
    await afterMediaTurn(sid, res, mediaKind);
    if (audioBlob && res?.reply && !liveRef.current) {
      speakInLanguage(res.reply, res.bcp47_locale || 'en-IN');
    }
  };

  const handleSendSample = async (sampleId: string, label: string, prompt = '', signal?: AbortSignal) => {
    if (!user) return;
    const sid = activeSessionId || `SESS-${user.user_id}-${Date.now()}`;
    if (!activeSessionId) setActiveSessionId(sid);
    const res = await api.interactSample(sampleId, prompt, sid, signal);
    await afterMediaTurn(sid, res, `AI-generated sample "${label}"`);
  };

  // After a deep check: show it, fetch the second phase (seen / heard / steps / past fix / parts), and let Live speak it.
  const afterMediaTurn = async (sid: string, res: any, what: string) => {
    if (res.language) setActiveLanguage(res.language);
    if (res.geo) setGeoContext(res.geo);
    if (res.hazard_card) openHazardWindow(res.hazard_card, res.hazard_card.initial_view);
    await refreshUserScopedData(sid);
    if (liveRef.current) {
      const lines = (res.sources || []).filter((x: string) => /verified/.test(x)).slice(0, 2).join('; ');
      liveRef.current.sendText(
        res.scope === 'out_of_scope'
          ? '[system update] The worker just showed something that is not about work. In one or two friendly sentences in their language, say what you can help with.'
          : `[system update] Vi deep check of the ${what} the worker just sent: condition ${res.condition || 'unknown'}. ${res.finding || res.reply || ''}${lines ? ` SOP: ${lines}.` : ''} Tell the worker briefly in their language and offer the next step.`,
      );
    }
    if (res.details_id && res.msg_id) {
      try {
        await api.getDetails(res.msg_id, res.details_id);
      } catch {
        /* details are optional; the verdict is already on screen */
      }
      await refreshUserScopedData(sid);
    }
  };

  afterMediaTurnRef.current = afterMediaTurn;

  const handleSelectSiteGeo = async (siteId: string, zoneId?: string) => {
    const g = await api.getGeoContext({ site_id: siteId, zone_id: zoneId, source: 'simulator_maps' });
    setGeoContext(g);
  };

  const handleTriggerProactiveAlert = async () => {
    const res = await api.triggerProactiveAlert({
      site_id: geoContext?.site_id || 'SITE-RA-UG',
      zone_id: geoContext?.zone_id || 'ZONE-RA-DECLINE',
      sensor_id: 'CH4-S4-08',
      gas_type: 'Methane (CH4)',
      reading_ppm: 14500,
    });
    if (res?.alert) {
      window.dispatchEvent(new CustomEvent('vi-show', { detail: { what: 'manager_notified', alert: res.alert } }));
      setSignalBanner(
        `⚠️ ${res.alert.title} · Evacuate toward ${res.alert.nearest_assembly || 'Surface Muster Point Alpha'}!`,
      );
    }
    if (activeSessionId) await refreshUserScopedData(activeSessionId);
  };

  const handleUseRealGPS = async () => {
    try {
      const coords = await requestBrowserGPS();
      const g = await api.getGeoContext({ lat: coords.lat, lon: coords.lon, source: 'device_gps' });
      setGeoContext(g);
      setSignalBanner(`Using this device's location. Nearest site: ${g.name}${g.weather.temp_c != null ? ` (${g.weather.temp_c}°C)` : ''}`);
    } catch {
      setSignalBanner('Could not read this device\'s location. Using the selected site instead.');
    }
  };

  const handleConfirmTicket = async (proposed: {
    title: string;
    summary: string;
    asset_id?: string;
    severity?: string;
    sop_reference?: string;
    photo_url?: string;
    attachments?: string[];
    ticket_type?: string;
    queue_name?: string;
    completed_steps?: string[];
    corrective_action?: string;
    can_handle_locally?: boolean;
    hazard_id?: string;
    geo?: any;
  }) => {
    const activeUser = userRef.current;
    if (!activeUser) return;
    const sid = activeSessionId || `SESS-${activeUser.user_id}-${Date.now()}`;
    const res = await api.confirmTicket({ session_id: sid, ...proposed });
    if (res.comms?.android_notification) {
      setNotification(res.comms.android_notification);
      setSignalBanner(`Request ${res.ticket?.ticket_id} sent to ${res.comms.recipient} for approval`);
    }
    await refreshUserScopedData(sid);
  };

  const speakInLanguage = (text: string, _locale = 'en-IN') => {
    if (liveRef.current) return; // Never play REST/browser TTS over an active Gemini Live voice session
    void speak(text);
  }; // Vi's own voice (D26)

  const handleSendVoiceAudio = async (audioBlob: Blob, signal?: AbortSignal) => {
    if (!user) return;
    const sid = activeSessionId || `SESS-${user.user_id}-${Date.now()}`;
    if (!activeSessionId) setActiveSessionId(sid);
    if (isOffline()) {
      await queueOffline({ session_id: sid, kind: 'voice', blob: audioBlob, filename: 'voice.webm', mime: audioBlob.type, message: '' });
      return { queued: true };
    }
    const res = await api.interactVoiceAudio(audioBlob, sid, '', signal);
    if (res.language) setActiveLanguage(res.language);
    if (res.visual_guide) setActiveGuide(res.visual_guide);
    if (res.hazard_card) openHazardWindow(res.hazard_card, res.hazard_card.initial_view);
    await refreshUserScopedData(sid);
    if (res.reply) {
      speakInLanguage(res.reply, res.bcp47_locale || 'en-IN');
    }
    return res;
  };

  // Gemini Live is the mic (D56): real-time voice both ways, stays inside the SAME chat with pause/resume & photo vision!
  const liveStartingRef = useRef(false);
  const liveDownRef = useRef(false); // Live could not connect: the mic records a voice message instead (D36)
  const liveCancelRef = useRef(false);
  const stopLive = () => {
    if (liveStartingRef.current) liveCancelRef.current = true; // tapped while connecting: stop as soon as it is up
    liveRef.current?.stop();
    liveRef.current = null;
    liveHazardRef.current = null;
    liveChecklistRef.current = null;
    livePhotoRef.current = null;
    setLiveConnected(false);
    setMicMuted(false);
    setMicActive(false);
    setLiveSpeaking(false);
    setLiveCaption('');
    setLiveTurn({ user: '', model: '' });
  };

  const connectLiveSession = async (opts?: { skipGreeting?: boolean; initialCaption?: string }): Promise<LiveHandle | null> => {
    const activeUser = userRef.current;
    if (!activeUser) return null;
    if (liveRef.current) return liveRef.current;
    stopSpeaking();
    if (!navigator.mediaDevices?.getUserMedia) {
      setSignalBanner('The microphone needs a secure (https) page. You can type in any language below.');
      return null;
    }
    const sid = activeSidRef.current || `SESS-${activeUser.user_id}-${Date.now()}`;
    if (!activeSidRef.current) setActiveSessionId(sid);
    liveSidRef.current = sid;
    liveTurnRef.current = { user: '', model: '' };
    liveStartingRef.current = true;
    liveCancelRef.current = false;
    setLiveConnected(true);
    setMicMuted(false);
    setMicActive(true);
    setLiveCaption(opts?.initialCaption || 'Connecting to Vi…');

    const priorMsgs = messagesRef.current.filter((m) => m.intent !== 'welcome').slice(-8);
    const shouldSkipGreeting = opts?.skipGreeting ?? priorMsgs.length > 0;
    let wasLive = false;
    try {
      // I-77: one conversation across typing, photos, video and voice — Live gets what was said and found so far
      const convo = messages.filter((m) => m.intent !== 'welcome').slice(-12)
        .map((m) => `${m.sender === 'user' ? 'Worker' : 'Vi'}: ${(m.text || '').replace(/\s+/g, ' ').slice(0, 400)}`).join('\n');
      const handle = await startLive({
        demoId: activeUser.demo_id || 'OPEN',
        userId: activeUser.user_id,
        userName: activeUser.full_name,
        siteId: activeUser.site_id,
        skipGreeting: shouldSkipGreeting,
        context: convo || undefined,
        greet: !shouldSkipGreeting,
        grabFrame: () => cameraBus.grab?.() ?? null, // Live sees the camera only while the camera screen is open
        onState: (st, info) => {
          if (st === 'connecting' && info === 'reconnecting') {
            setLiveCaption('Connection dropped. Reconnecting to Vi…'); // merge.md P1: the conversation is kept
            return;
          }
          if (st === 'live' && info === 'resumed') {
            setLiveCaption('');
            setSignalBanner('Live voice reconnected. Vi still remembers the conversation; carry on.');
          }
          setLiveSpeaking(st === 'speaking');
          if (st === 'live' || st === 'speaking') {
            if (!wasLive) setLiveCaption('');
            wasLive = true;
          } else if (st === 'closed' || st === 'error') {
            liveRef.current = null;
            setLiveConnected(false);
            setMicMuted(false);
            setMicActive(false);
            setLiveSpeaking(false);
            setLiveCaption('');
            if (st === 'error') {
              if (!wasLive) liveDownRef.current = true; // could not connect at all: next tap records a voice message
              setSignalBanner(
                wasLive
                  ? `Live voice dropped (${info || 'connection problem'}). Tap the mic to talk again.`
                  : 'Live voice is not available right now. Tap the mic to record a voice message instead; Vi will answer in its own voice.',
              );
            } else if (wasLive && !liveCancelRef.current) {
              setSignalBanner('Live voice ended. Tap the mic to continue in this chat.');
            }
          }
        },
        onTranscript: (role, text) => {
          const t = liveTurnRef.current;
          if (role === 'user') t.user += text;
          else t.model += text;
          // I-49: show what the worker said and what Vi says; the last exchange stays until the next one starts
          if (liveTurnDoneRef.current) liveTurnDoneRef.current = false;
          setLiveTurn({ user: t.user.trim(), model: t.model.trim() });
          setLiveCaption(role === 'user' ? t.user.trim() : `Vi: ${t.model.trim()}`);
        },
        onTurnEnd: () => {
          const t = liveTurnRef.current;
          liveTurnRef.current = { user: '', model: '' };
          liveTurnDoneRef.current = true;
          setLiveCaption('');
          const liveHazard = liveHazardRef.current;
          liveHazardRef.current = null;
          const liveChecklist = liveChecklistRef.current;
          liveChecklistRef.current = null;
          const livePhoto = livePhotoRef.current;
          livePhotoRef.current = null;
          if (!t.user.trim() && !t.model.trim() && !livePhoto && !liveChecklist && !liveHazard) return;
          // Deduplicate consecutive identical Live model turns (prevents double bubbles after tool calls)
          const prevLast = messagesRef.current[messagesRef.current.length - 1];
          if (
            prevLast &&
            prevLast.sender === 'assistant' &&
            t.model.trim() &&
            prevLast.text.trim() === t.model.trim() &&
            !t.user.trim() &&
            !livePhoto &&
            !liveHazard
          ) {
            return;
          }
          api
            .saveLiveTurn(liveSidRef.current, t.user.trim(), t.model.trim(), '', null, liveHazard, {
              photo_url: livePhoto?.url || '',
              photo_label: livePhoto?.label || '',
              checklist: liveChecklist,
            })
            .then((savedRes) => {
              if (savedRes?.hazard_card) {
                openHazardWindow(savedRes.hazard_card, savedRes.hazard_card.initial_view);
              }
              return refreshUserScopedData(liveSidRef.current);
            })
            .then(() => {
              setLiveTurn({ user: '', model: '' });
            })
            .catch(() => undefined);
        },
        onRequest: (req) => {
          setSignalBanner(`Request ${req?.requestId ?? ''} sent to ${req?.approver ?? 'the approver'} for approval`);
          refreshUserScopedData(liveSidRef.current).catch(() => undefined);
        },
        onChecking: () => setLiveCaption('Vi is looking through the camera…'),
        onShow: (show) => {
          if (show.what === 'hazard' && show.hazard_card) {
            const viewChoice = show.auto_open_view || show.hazard_card.initial_view || '3d';
            liveHazardRef.current = { ...show.hazard_card, initial_view: viewChoice };
            openHazardWindow(show.hazard_card, viewChoice);
          } else if (show.what === 'checklist' && show.checklist) {
            liveChecklistRef.current = show.checklist as SafetyChecklist;
          } else if (show.what === 'manager_notified' && show.alert) {
            const al = show.alert as EarlyManagerAlert;
            setSignalBanner(`Shift Manager alerted in background (${al.title || 'Live Hazard'}) — follow safety steps first.`);
          }
          window.dispatchEvent(new CustomEvent('vi-show', { detail: show }));
        },
        onFinding: (finding) => {
          setLiveCaption('');
          api
            .saveLiveTurn(liveSidRef.current, '', '', '', finding)
            .then(() => refreshUserScopedData(liveSidRef.current))
            .catch(() => undefined);
        },
        onReport: (rep) => {
          if (!rep?.reportId) return;
          setSignalBanner(`${rep.kind || 'Report'} ${rep.reportId} is ready. Open it from the chat.`);
          api
            .saveLiveTurn(liveSidRef.current, '', `${rep.kind || 'Report'} ${rep.reportId} is ready.`, rep.reportId)
            .then(() => refreshUserScopedData(liveSidRef.current))
            .catch(() => undefined);
        },
      });
      liveStartingRef.current = false;
      if (liveCancelRef.current) {
        handle.stop(); // the worker tapped again while it was connecting
        return null;
      }
      liveRef.current = handle;
      cameraBus.muteLive = (m) => {
        liveRef.current?.muteMic(m);
        setMicMuted(m);
        setMicActive(!m);
      };
      // Seed prior turns from THIS conversation (including resumed Chat History!) so Live continues seamlessly
      if (priorMsgs.length > 0) {
        const recap = priorMsgs
          .map((m) => {
            const who = m.sender === 'user' ? 'Worker' : 'Vi';
            const pic = m.metadata?.photo_url ? ` [photo: ${m.metadata.photo_label || m.metadata.photo_url}]` : '';
            return `${who}: ${String(m.text || '').slice(0, 220)}${pic}`;
          })
          .join('\n');
        handle.sendContext(
          `Earlier conversation in this SAME chat with ${activeUser.full_name} (continue smoothly without restarting or repeating your greeting):\n${recap}`,
        );
      }
      return handle;
    } catch {
      liveStartingRef.current = false;
      liveRef.current = null;
      setLiveConnected(false);
      setMicMuted(false);
      setMicActive(false);
      setLiveCaption('');
      setSignalBanner('Microphone permission was not given. You can type in any language below.');
      return null;
    }
  };

  const handleToggleVoiceMode = () => {
    const next: 'live' | 'tts' = voiceModeRef.current === 'live' ? 'tts' : 'live';
    voiceModeRef.current = next;
    setVoiceMode(next);
    if (next === 'tts') {
      stopLive();
      setSignalBanner('TTS Mode (Token-Saver): speak or type — Vi replies with Aoede voice via cached TTS.');
    } else {
      setSignalBanner('Gemini Live Mode: real-time continuous voice & camera.');
    }
  };

  const handleToggleMic = async () => {
    // Token-saver TTS mode: record one utterance -> Vi answers in Aoede voice via /api/v2/tts (no continuous Live stream!)
    if (voiceModeRef.current === 'tts') {
      stopSpeaking();
      return handleToggleRecordedMic();
    }
    // Pause / Resume listening in the SAME live conversation — NEVER disconnect or start a new chat!
    if (liveRef.current) {
      const nextMuted = !liveRef.current.isMuted();
      liveRef.current.muteMic(nextMuted);
      setMicMuted(nextMuted);
      setMicActive(!nextMuted);
      setLiveCaption(nextMuted ? 'Voice paused in this chat · tap Mic to resume' : '');
      return;
    }
    if (liveStartingRef.current) return stopLive();
    if (!user) return;
    stopSpeaking();
    if (liveDownRef.current || micActive) return handleToggleRecordedMic(); // D36 fallback: record → Vi answers in its own voice
    if (isOffline()) {
      setSignalBanner('No network: Live needs a connection. Recording a voice message instead; it is sent when you are back online.');
      return handleToggleRecordedMic();
    }
    await connectLiveSession();
  };

  const extractVideoKeyframes = (file: File, count = 3): Promise<string[]> =>
    new Promise((resolve) => {
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.src = url;
      const done = (frames: string[]) => {
        URL.revokeObjectURL(url);
        resolve(frames);
      };
      const timer = window.setTimeout(() => done([]), 3500);
      video.onloadeddata = async () => {
        try {
          const dur = Number.isFinite(video.duration) && video.duration > 0.2 ? video.duration : 2.0;
          const ratios = count === 1 ? [0.5] : count === 3 ? [0.15, 0.5, 0.85] : [0.25, 0.75];
          const frames: string[] = [];
          const w = Math.min(960, video.videoWidth || 640);
          const h = Math.max(180, Math.round(((video.videoHeight || 360) / (video.videoWidth || 640)) * w));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          for (const r of ratios) {
            await new Promise<void>((res) => {
              const onSeeked = () => {
                video.removeEventListener('seeked', onSeeked);
                res();
              };
              video.addEventListener('seeked', onSeeked);
              video.currentTime = Math.min(dur - 0.05, Math.max(0.05, dur * r));
              window.setTimeout(res, 600);
            });
            if (ctx) {
              ctx.drawImage(video, 0, 0, w, h);
              const d = canvas.toDataURL('image/jpeg', 0.78);
              const b64 = d.includes(';base64,') ? d.split(';base64,')[1] : '';
              if (b64) frames.push(b64);
            }
          }
          window.clearTimeout(timer);
          done(frames);
        } catch {
          window.clearTimeout(timer);
          done([]);
        }
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        done([]);
      };
    });

  /**
   * Zero-Latency Uploaded Photo or Video -> Instant Live Voice + Vision Conversation (<1s):
   * Compresses JPEG (or extracts 3 keyframes from MP4) & persists to /api/uploads in parallel,
   * shows media bubble immediately, and streams frames directly into Gemini Live!
   */
  const handleSendPhotoToLive = async (file: File, caption = '', respondNow = true) => {
    const activeUser = userRef.current;
    if (!activeUser) return;
    const sid = activeSidRef.current || `SESS-${activeUser.user_id}-${Date.now()}`;
    if (!activeSidRef.current) setActiveSessionId(sid);
    stopSpeaking();

    const isImg = file.type.startsWith('image/');
    const isVid = file.type.startsWith('video/');
    if (voiceModeRef.current === 'tts' || (!isImg && !isVid) || isOffline() || liveDownRef.current || !navigator.mediaDevices?.getUserMedia) {
      await handleUploadMedia(file, caption);
      return;
    }

    const [framesOrUrl, uploadRes] = await Promise.all([
      isVid ? extractVideoKeyframes(file, 1) : compressImageFile(file, 960, 0.78),
      api.uploadMediaFast(file).catch(() => null),
    ]);
    const frames = Array.isArray(framesOrUrl)
      ? framesOrUrl
      : [framesOrUrl.includes(';base64,') ? framesOrUrl.split(';base64,')[1] : ''].filter(Boolean);
    const mediaUrl = uploadRes?.media_url || '';
    const displayUrl = mediaUrl || (typeof framesOrUrl === 'string' ? framesOrUrl : URL.createObjectURL(file));
    const userText =
      caption.trim() ||
      (isVid
        ? `Uploaded video: ${file.name}`
        : respondNow
          ? `Uploaded photo: ${file.name}`
          : `Uploaded photo (${file.name}) · speaking with Vi`);

    // Show user photo/video bubble right away inside the same chat (0ms!)
    setMessages((prev) => [
      ...prev,
      {
        sender: 'user',
        text: userText,
        language: '',
        intent: isVid ? 'video_upload' : 'photo_upload',
        metadata: isVid
          ? { video_url: displayUrl, photo_label: file.name, live: true }
          : { photo_url: displayUrl, photo_label: file.name, live: true },
      },
    ]);
    livePhotoRef.current = { url: mediaUrl, label: file.name };
    liveTurnRef.current.user = caption.trim() || (respondNow ? `Uploaded ${isVid ? 'video' : 'photo'}: ${file.name}` : '');

    let handle = liveRef.current;
    if (!handle) {
      handle = await connectLiveSession({
        skipGreeting: true,
        initialCaption: respondNow ? `Vi is inspecting your ${isVid ? 'video' : 'photo'} live…` : 'Media attached · speak to Vi now…',
      });
    } else if (handle.isMuted()) {
      handle.muteMic(false);
      setMicMuted(false);
      setMicActive(true);
    }
    if (!handle || frames.length === 0) {
      await handleUploadMedia(file, caption);
      return;
    }
    frames.forEach((b64, idx) => {
      const isLast = idx === frames.length - 1;
      const frameCaption = isVid
        ? (caption.trim() ? `${caption.trim()} (video frame ${idx + 1}/${frames.length})` : `Uploaded video ${file.name} (frame ${idx + 1}/${frames.length})`)
        : caption.trim();
      handle!.sendImage(b64, frameCaption, mediaUrl, isLast ? respondNow : false);
    });
    setLiveCaption(respondNow ? `Vi is inspecting your ${isVid ? 'video' : 'photo'} live…` : 'Media attached · speak to Vi now…');
  };
  // Never leave Live running behind the screen: stop on leave, on persona switch and on a new chat.
  useEffect(() => () => liveRef.current?.stop(), []);

  const handleToggleRecordedMic = async () => {
    // If already listening -> stop recording & immediately send audio to Gemini all-language voice!
    if (micActive) {
      setMicActive(false);
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignore
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setSignalBanner('The microphone needs a secure (https) page. You can type in any language below.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          noiseSuppression: true,
          echoCancellation: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];
      setLiveCaption('');
      setMicActive(true);

      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const captionSnapshot = '';
        setLiveCaption('');
        if (blob.size > 400) {
          window.dispatchEvent(new CustomEvent('saathi-voice-audio', { detail: { blob, caption: captionSnapshot } }));
        }
      };
      recorder.start();

      setLiveCaption('Recording a voice message… tap the mic again to send'); // any language: Gemini transcribes it (no browser captions)
    } catch {
      setMicActive(false);
      setSignalBanner('Microphone permission was not given. You can type in any language below.');
    }
  };

  const handleSelectGuideAction = async (action: string) => {
    const guide = await api.getVisualGuide(defaultSchematic?.asset_id || 'CV-12', action, activeLanguage);
    setActiveGuide(guide);
    const cache = await api.getAssetCache();
    setCachedAssets(cache.assets);
  };

  const handleSimulateFlow = async (kind: 'hazard' | 'equipment') => {
    if (!userRef.current && personas[0]) {
      await handleLogin(personas[0].email, '');
    }
    const prompt =
      kind === 'hazard'
        ? 'There is a small hydraulic oil spill near Conveyor CV-12 and a spill kit is available. Show me how to contain it with the yellow boom.'
        : 'This machine is making a strange noise. What should I check first?';
    await handleSendMessage(prompt, '');
  };

  const handleLaunchHazardStory = async (prompt: string) => {
    if (!userRef.current && personas[0]) {
      await handleLogin(personas[0].email, '');
    }
    await handleSendMessage(prompt, '');
  };

  const handleRunCustomerDemoStep = async (step: (typeof CUSTOMER_DEMO_STEPS)[number]) => {
    if (demoStepBusy) return;
    setActiveDemoStep(step.num);
    if (step.kind === 'manager_hint') {
      setSignalBanner('Manager Phone (Right): Enter Corrective Actions and tap "Approve & Dispatch Team"!');
      return;
    }
    setDemoStepBusy(true);
    try {
      // Ensure Ground Worker (Ramesh P07) is logged in on the Worker phone
      if (!userRef.current || userRef.current.role !== 'ground_worker') {
        const worker = personas.find((p) => p.role === 'ground_worker') || personas[0];
        if (worker) await handleLogin(worker.email, '');
      }
      if (step.kind === 'proactive_methane') {
        await handleTriggerProactiveAlert();
        return;
      }
      if (step.kind === 'fire_video') {
        await handleSendSample('CONVEYOR-FIRE-VIDEO', 'Conveyor CV-12 Fire Clip', step.prompt);
        return;
      }
      await handleSendMessage(step.prompt, '');
    } finally {
      setDemoStepBusy(false);
    }
  };

  const handleRaiseHazardTicket = async (win: HazardWindow) => {
    if (!userRef.current && personas[0]) {
      await handleLogin(personas[0].email, '');
    }
    const branch = win.severity === 'major_abrupt' ? win.card.major_abrupt : win.card.minor_kit;
    await handleConfirmTicket({
      title: branch.ticket.title,
      summary: `${branch.ticket.finding} Nearest kit: ${win.card.kit_location}.`,
      asset_id: defaultSchematic?.asset_id || 'CV-12',
      severity: branch.ticket.priority,
      sop_reference: win.card.sop_id,
      ticket_type: branch.ticket.action_type,
      queue_name: branch.ticket.approver,
    });
  };

  const handleVoice360Send = async (e: React.FormEvent) => {
    e.preventDefault();
    const txt = voice360Input.trim();
    if (!txt || voice360Sending) return;
    setVoice360Sending(true);
    setVoice360Input('');
    try {
      if (!userRef.current && personas[0]) {
        await handleLogin(personas[0].email, '');
      }
      await handleSendMessage(txt, '');
    } finally {
      setVoice360Sending(false);
    }
  };

  const handleReset = async () => {
    if (!user) {
      setSignalBanner('Choose a persona first, then reset.');
      return;
    }
    stopLive();
    await api.resetDemo().catch(() => undefined);
    setNotification(null);
    setSignalBanner(null);
    setHazardWindows([]);
    nextWindowNumRef.current = 1;
    if (user) {
      await handleLogin(user.email, '');
    } else {
      await loadWorkspaceData();
    }
  };

  const defaultSchematic = (user?.asset_id && schematics[user.asset_id]) || Object.values(schematics)[0] || null;

  const mobileAppProps = {
    user,
    directoryProfile,
    personas,
    messages,
    chatSessions,
    activeSessionId,
    onNewSession: handleNewSession,
    onOpenSession: handleOpenSession,
    onDeleteSession: handleDeleteSession,
    tickets,
    rbacScope,
    activeLanguage,
    activeGuide,
    defaultSchematic,
    geoContext,
    micActive,
    liveConnected,
    micMuted,
    liveCaption,
    voiceMode,
    onToggleVoiceMode: handleToggleVoiceMode,
    onToggleMic: handleToggleMic,
    onStopLive: stopLive,
    onSendPhotoToLive: handleSendPhotoToLive,
    onSendVoiceAudio: handleSendVoiceAudio,
    onUseRealGPS: handleUseRealGPS,
    onLogin: handleLogin,
    onLogout: handleLogout,
    onSendMessage: handleSendMessage,
    onConfirmTicket: handleConfirmTicket,
    onUploadMedia: handleUploadMedia,
    onSelectSiteGeo: handleSelectSiteGeo,
    onTriggerProactiveAlert: handleTriggerProactiveAlert,
    offline: offlineProps,
    liveSpeaking,
    liveTurn,
    onSendSample: handleSendSample,
    liveSay: (t: string) => { if (!liveRef.current) return false; liveRef.current.sendText(t); return true; },
    initialScreen: linkScreen || (linkJourney ? null : null),
    onSelectGuideAction: handleSelectGuideAction,
    hazardsCatalog,
    hazardWindows,
    onOpenHazardWindow: openHazardWindow,
  };

  // The same app, reused by the full-width Web view (D55)
  const webAppEl = <MobileApp {...mobileAppProps} />;

  // Full-Screen Standalone Android App View (for Kunal / Android devices via ?mode=app or small viewport)
  if (fullAppMode) {
    const mobileScreen = window.innerWidth < 640;
    return (
      <div
        className={`h-[100dvh] w-full bg-white flex flex-col ${
          mobileScreen ? 'overflow-y-auto' : 'max-w-md mx-auto shadow-2xl border-x border-[#e2e8f0]'
        }`}
      >
        {!explicitAndroidView && window.innerWidth >= 960 && (
          <div className="px-3 py-1.5 bg-[#f1f3f4] text-[#3c4043] text-[11px] flex items-center justify-between border-b border-[#e8eaed] shrink-0">
            <span>Standalone Android View</span>
            <button onClick={() => setFullAppMode(false)} className="underline text-[#1a73e8] cursor-pointer">
              Back to Studio
            </button>
          </div>
        )}
        {signalBanner && (
          <div className="vi-banner px-3 py-2 bg-[#1a73e8] text-white text-[11.5px] font-medium flex items-start justify-between gap-2 shrink-0">
            <span>{signalBanner}</span>
            <button onClick={() => setSignalBanner(null)} className="cursor-pointer shrink-0" aria-label="Dismiss">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        <div className="flex-1 min-h-0 overflow-hidden">
          <MobileApp {...mobileAppProps} />
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-[#f8f9fa] overflow-hidden">
      {/* Vedanta Blue & Green + Google Spectrum Top Strip */}
      <div className="h-[3px] w-full bg-gradient-to-r from-[#00529B] via-[#00A651] via-[#4285f4] to-[#34a853] shrink-0" />

      {/* Unified 60px Top Navigation Bar */}
      <header className="h-[60px] bg-white border-b border-[#e8eaed] px-3 flex items-center justify-between gap-2 shrink-0">
        <div className="vi-wordmark flex flex-col items-center shrink-0 leading-none">
          <img src="/vi-mark.svg" alt="Vi" className="h-7 w-auto" />
          <span className="text-[8px] font-bold uppercase tracking-[0.1em] text-[#00A651] mt-0.5 whitespace-nowrap">Vedanta Intelligence</span>
        </div>

        {/* Center Pill Stepper: Mobile App, Worker <-> Manager, Capabilities, Architecture */}
        <nav className="flex items-center gap-0.5 bg-[#f1f3f4] p-1 rounded-full min-w-0">
          {[
            { id: 'mobile', num: 1, label: 'Mobile App' },
            { id: 'dual', num: 2, label: 'Worker ↔ Manager' },
            { id: 'capabilities', num: 3, label: 'Capabilities' },
            { id: 'architecture', num: 4, label: 'Architecture', badge: traces.length },
          ].map((t) => {
            const active = activeTab === t.id && !splitView;
            return (
              <button
                key={t.id}
                onClick={() => {
                  setSplitView(false);
                  setActiveTab(t.id as TopTab);
                }}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap flex items-center gap-1 transition cursor-pointer ${
                  active ? 'bg-white text-[#1a73e8] shadow-xs' : 'text-[#5f6368] hover:text-[#202124]'
                }`}
              >
                <span className={`hidden 2xl:flex w-4 h-4 rounded-full text-[10px] items-center justify-center ${active ? 'bg-[#e8f0fe] text-[#1a73e8]' : 'bg-[#e8eaed] text-[#5f6368]'}`}>
                  {t.num}
                </span>
                {t.label}
                {t.badge ? (
                  <span className="text-[9.5px] px-1.5 py-0.2 rounded-full bg-[#e8f0fe] text-[#1a73e8]">{t.badge}</span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* Right Controls: Site GPS, Persona Switcher, Tier, Photos, Deck, Reset */}
        <div className="flex items-center gap-1 shrink-0">
          <select
            value={geoContext?.site_id || ''}
            onChange={(e) => handleSelectSiteGeo(e.target.value)}
            className="text-[10.5px] font-semibold bg-[#f0fdfa] border border-[#99f6e4] rounded-full px-2 py-1 text-[#0f766e] cursor-pointer max-w-[100px]"
            title="Site (weather is read for this location)"
          >
            {mineSites.map((s) => (
              <option key={s.site_id} value={s.site_id}>
                📍 {(s as MineSite & { short?: string }).short || s.state}
              </option>
            ))}
          </select>

          <select
            value={user?.email || ''}
            onChange={(e) => e.target.value && handleLogin(e.target.value, '')}
            className="text-[10.5px] font-semibold bg-[#f8f9fa] border border-[#dadce0] rounded-full px-2 py-1 text-[#202124] cursor-pointer max-w-[120px]"
            title="Persona"
          >
            <option value="">Select Persona...</option>
            {personas.map((p) => (
              <option key={p.user_id} value={p.email}>
                {p.full_name}
              </option>
            ))}
          </select>

          <button
            onClick={() => { setSplitView(false); setActiveTab('mobile'); setWebView((v) => !v); }}
            className="vi-view-toggle inline-flex items-center gap-1 text-[10.5px] font-semibold px-2 py-1 rounded-full border border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8] cursor-pointer whitespace-nowrap"
            title="Switch between the phone view and the full-width web view"
          >
            {webView ? <Smartphone className="w-3 h-3" /> : <Monitor className="w-3 h-3" />}
            {webView ? 'Mobile' : 'Web'}
          </button>

          <a
            href="/?mode=app"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[10.5px] font-semibold px-2 py-1 rounded-full border border-[#bfdbfe] bg-[#eef4ff] text-[#005298] hover:bg-[#dbeafe] whitespace-nowrap"
            title="Open standalone full-screen Android Web App (?mode=app) for sharing with field testers"
          >
            <Smartphone className="w-3 h-3" /> App ↗
          </a>

          <a
            href="/demo-photos"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-[10.5px] font-semibold px-2 py-1 rounded-full border border-[#a7f3d0] bg-[#ecfdf5] text-[#065f46] hover:bg-[#d1fae5] whitespace-nowrap"
            title="Download all demo assets: photos & conveyor fire video (ZIP or individual files)"
          >
            Assets ⬇
          </a>

          {/* I-61: way back to the story deck (new tab, so the app conversation is kept); desktop top bar only */}
          <a
            href="/deck/"
            target="_blank"
            rel="noreferrer"
            className="vi-deck-link inline-flex items-center gap-1 text-[10.5px] font-semibold px-2 py-1 rounded-full border border-[#dadce0] bg-white text-[#003d73] hover:border-[#0066b3] hover:text-[#0066b3] whitespace-nowrap"
            title="Open the executive deck in a new tab"
          >
            Deck ↗
          </a>

          <button
            onClick={handleReset}
            title="Clear chats, uploads and visuals (requests are kept)"
            className="inline-flex items-center gap-1 text-[10.5px] font-semibold px-2 py-1 rounded-full border border-[#dadce0] bg-white text-[#5f6368] hover:text-[#202124] cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" /> <span className="hidden 2xl:inline">Reset</span>
          </button>
        </div>
      </header>

      {/* Floating New Signal Banner */}
      {signalBanner && (
        <div className="bg-[#1a73e8] text-white px-6 py-2 text-xs font-medium flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5" /> {signalBanner}
          </span>
          <button onClick={() => setSignalBanner(null)} className="hover:opacity-80 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 overflow-hidden">
        {splitView ? (
          <div className="h-full grid grid-cols-12">
            <div className="col-span-5 border-r border-[#e8eaed] overflow-y-auto py-4 flex justify-center bg-[#f4f6f9]">
              <AndroidFrame
                micActive={micActive}
                notification={notification}
                onDismissNotification={() => setNotification(null)}
                onOpenFullScreen={() => setFullAppMode(true)}
              >
                <MobileApp {...mobileAppProps} />
              </AndroidFrame>
            </div>
            <div className="col-span-7 overflow-hidden">
              <LiveArchitectureTab
                traces={traces}
                callCounts={callCounts}
                lastLatencyMs={lastLatencyMs}
                mcpCatalog={mcpCatalog}
                onSimulateFlow={handleSimulateFlow}
                onStartVoice={handleToggleMic}
              />
            </div>
          </div>
        ) : activeTab === 'mobile' && webView ? (
          <div className="vi-web-view h-full bg-[#f4f6f9] flex justify-center">
            <div className="h-full w-full max-w-5xl bg-white border-x border-[#e8eaed] overflow-hidden">{webAppEl}</div>
            {guideOpen ? (
              <div className="hidden lg:block w-[360px] shrink-0 h-full">
                <DemoGuide onClose={() => setGuideOpen(false)} startFlow={linkJourney} />
              </div>
            ) : (
              <button
                onClick={() => setGuideOpen(true)}
                className="vi-open-guide hidden lg:flex self-start mt-3 ml-2 px-3 py-1.5 rounded-full bg-[#005298] text-white text-[11px] font-bold shadow cursor-pointer"
              >
                Demo guide
              </button>
            )}
          </div>
        ) : activeTab === 'mobile' ? (
          /* Pure Standalone Mobile Phone View on the Front Screen (AndroidFrame simulator cleanly decoupled from MobileApp) */
          <div className="h-full overflow-y-auto py-5 flex justify-center bg-[#f4f6f9]">
            <AndroidFrame
              micActive={micActive}
              notification={notification}
              onDismissNotification={() => setNotification(null)}
              onOpenFullScreen={() => setFullAppMode(true)}
            >
              <MobileApp {...mobileAppProps} />
            </AndroidFrame>
          </div>
        ) : activeTab === 'dual' ? (
          /* Dedicated Separate Tab: 6-Step Customer Demo + Live Worker Phone <-> Manager Phone (Audible Beep + Red Pop-Up!) */
          <div className="h-full flex flex-col bg-[#f4f6f9] overflow-hidden">
            {/* Compact 6-Step Customer Demo Story Ribbon */}
            <div className="bg-white border-b border-[#e2e8f0] px-4 py-2.5 shrink-0">
              <div className="max-w-[1320px] mx-auto flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-[#005298] text-white text-[10px] font-extrabold uppercase tracking-wider">
                    6-Step Live Demo
                  </span>
                  <span className="text-xs font-bold text-[#0f172a]">
                    Worker Phone (Left) ↔ Shift Supervisor Phone (Right · Audible Beep &amp; Pop-Up)
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {CUSTOMER_DEMO_STEPS.map((st) => (
                    <button
                      key={st.num}
                      disabled={demoStepBusy}
                      onClick={() => void handleRunCustomerDemoStep(st)}
                      className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border transition cursor-pointer disabled:opacity-50 ${
                        activeDemoStep === st.num
                          ? st.num === 4
                            ? 'bg-[#dc2626] border-[#dc2626] text-white shadow-xs'
                            : 'bg-[#005298] border-[#005298] text-white shadow-xs'
                          : st.num === 4
                            ? 'bg-[#fef2f2] border-[#fecaca] text-[#b91c1c] hover:bg-[#fee2e2]'
                            : 'bg-[#f8fafc] border-[#dadce0] text-[#334155] hover:border-[#005298] hover:text-[#005298]'
                      }`}
                      title={st.title}
                    >
                      {st.short}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Dual Side-by-Side Phones */}
            <div className="flex-1 overflow-y-auto py-4 px-6 flex flex-wrap items-start justify-center gap-8">
              <div className="flex flex-col items-center gap-2">
                <div className="px-3 py-1 rounded-full bg-white border border-[#dadce0] text-[11px] font-extrabold text-[#005298] shadow-2xs">
                  👷 Ground Worker Phone · {user?.full_name || 'Ramesh Kumar'}
                </div>
                <AndroidFrame
                  micActive={micActive}
                  notification={notification}
                  onDismissNotification={() => setNotification(null)}
                  onOpenFullScreen={() => setFullAppMode(true)}
                >
                  <MobileApp {...mobileAppProps} />
                </AndroidFrame>
              </div>

              <div className="flex flex-col items-center gap-2">
                <div className="px-3 py-1 rounded-full bg-white border border-[#fecaca] text-[11px] font-extrabold text-[#dc2626] shadow-2xs">
                  🛡️ Shift Supervisor / Manager Phone · Live Alert Beep &amp; Pop-Up
                </div>
                <AndroidFrame
                  micActive={false}
                  notification={managerNotification}
                  onDismissNotification={() => setManagerNotification(null)}
                >
                  <ManagerPhonePane
                    onPushNotification={setManagerNotification}
                    onManagerDecided={(tk, dec) => {
                      if (dec === 'approve') {
                        setNotification({
                          app: 'Vi',
                          title: '✓ Approved by Shift Supervisor',
                          body: `${tk.ticket_id} · Emergency crew dispatched to your zone`,
                        });
                        setSignalBanner(`Approved ${tk.ticket_id} — Emergency crew dispatched & worker phone notified!`);
                      }
                    }}
                  />
                </AndroidFrame>
              </div>
            </div>
          </div>
        ) : activeTab === 'voice360' ? (
          <div className="h-full grid grid-cols-1 lg:grid-cols-12 overflow-hidden bg-[#f4f6f9]">
            {/* Left 4 Columns: Live All-Language Voice + Chat + Inline Hazard Pills */}
            <div className="lg:col-span-4 h-full bg-white border-r border-[#e8eaed] flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b border-[#f1f3f4] flex items-center justify-between gap-2 shrink-0">
                <div>
                  <div className="text-sm font-bold text-[#202124]">Live All-Language Voice</div>
                  <div className="text-xs text-[#5f6368]">Language: follows the speaker ({activeLanguage})</div>
                </div>
                <button
                  onClick={handleToggleMic}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold text-white cursor-pointer shrink-0 ${
                    micActive ? 'bg-[#d93025]' : 'bg-[#1a73e8]'
                  }`}
                >
                  {micActive ? 'Stop Mic' : 'Start Mic'}
                </button>
              </div>

              {micActive && liveCaption && (
                <div className="mx-3 mt-2 px-3 py-1.5 rounded-xl bg-[#e8f0fe] text-[#1a56db] text-[11px] font-semibold shrink-0">
                  🎙️ {liveCaption}
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
                {messages.length === 0 && (
                  <div className="p-3.5 rounded-2xl bg-[#f8fafc] border border-[#e2e8f0] space-y-2 text-xs text-[#475569]">
                    <div className="font-bold text-[#0f172a]">Start Mic or try a deterministic hazard story:</div>
                    <div className="flex flex-wrap gap-1.5">
                      {hazardsCatalog.map((hz) => (
                        <button
                          key={hz.hazard_id}
                          onClick={() => hz.story?.prompt_minor && handleLaunchHazardStory(hz.story.prompt_minor)}
                          className="px-2.5 py-1 rounded-full bg-white border border-[#dadce0] hover:border-[#1a73e8] hover:text-[#1a73e8] text-[10.5px] font-bold cursor-pointer"
                        >
                          ▶ {hz.short_title}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {messages.map((m, i) => {
                  const hc: HazardCard | undefined = m.metadata?.hazard_card;
                  const openWin = hc ? hazardWindows.find((w) => w.card.hazard_id === hc.hazard_id) : undefined;
                  return (
                    <div key={i} className={`p-3 rounded-2xl text-xs space-y-2 ${m.sender === 'user' ? 'bg-[#1a73e8] text-white ml-6' : 'bg-[#f8f9fa] border border-[#e8eaed] mr-2'}`}>
                      <div className="text-[10px] font-semibold opacity-75">{m.sender.toUpperCase()} • {m.language}</div>
                      <div className="whitespace-pre-wrap leading-relaxed">{m.text}</div>
                      {m.sender === 'assistant' && hc && (
                        <div className="pt-2 border-t border-[#e2e8f0] space-y-1.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[9.5px] font-extrabold ${
                                hc.severity === 'major_abrupt'
                                  ? 'bg-[#fee2e2] text-[#991b1b]'
                                  : 'bg-[#fef3c7] text-[#92400e]'
                              }`}
                            >
                              {hc.active_branch?.badge || hc.short_title}
                            </span>
                            <span className="text-[9.5px] font-mono text-[#64748b]">{hc.sop_id}</span>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            <button
                              onClick={() => openHazardWindow(hc, '3d')}
                              className="px-2.5 py-1 rounded-full bg-[#e8f0fe] text-[#1a73e8] text-[10px] font-bold cursor-pointer hover:bg-[#d2e3fc]"
                            >
                              🧊 3D Hands
                            </button>
                            <button
                              onClick={() => openHazardWindow(hc, 'blueprint')}
                              className="px-2.5 py-1 rounded-full bg-[#f3e8ff] text-[#7c3aed] text-[10px] font-bold cursor-pointer hover:bg-[#e9d5ff]"
                            >
                              📐 Blueprint
                            </button>
                            <button
                              onClick={() => openHazardWindow(hc, 'video')}
                              className="px-2.5 py-1 rounded-full bg-[#e6f4ea] text-[#137333] text-[10px] font-bold cursor-pointer hover:bg-[#ceead6]"
                            >
                              🎬 Video
                            </button>
                            <button
                              onClick={() => openHazardWindow(hc, 'kit')}
                              className="px-2.5 py-1 rounded-full bg-white border border-[#dadce0] text-[#0f172a] text-[10px] font-bold cursor-pointer hover:border-[#1a73e8]"
                            >
                              {openWin ? `Window #${openWin.windowNumber}` : '+ Open Window'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                {voice360Sending && (
                  <div className="p-2.5 rounded-xl bg-[#f8fafc] border border-[#e2e8f0] text-[11px] text-[#475569] font-semibold">
                    Vi is evaluating severity &amp; opening the hazard studio…
                  </div>
                )}
              </div>

              <form onSubmit={handleVoice360Send} className="p-3 border-t border-[#e8eaed] bg-white flex items-center gap-2 shrink-0">
                <input
                  value={voice360Input}
                  onChange={(e) => setVoice360Input(e.target.value)}
                  placeholder="Ask about Oil Spill, Fire, LOTO, Gas, or Height..."
                  className="flex-1 text-xs px-3 py-2 rounded-full border border-[#dadce0] focus:outline-none focus:border-[#1a73e8]"
                />
                <button
                  type="submit"
                  disabled={voice360Sending || !voice360Input.trim()}
                  className="px-3.5 py-2 rounded-full bg-[#1a73e8] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  Send
                </button>
              </form>
            </div>

            {/* Right 8 Columns: Multi-Window Hazard Console (or Worker 360 & Traces) */}
            <div className="lg:col-span-8 h-full flex flex-col overflow-hidden">
              <div className="bg-white border-b border-[#e8eaed] px-4 py-2 flex items-center justify-between shrink-0">
                <div className="inline-flex items-center bg-[#f1f3f4] p-0.5 rounded-full">
                  <button
                    onClick={() => setVoice360RightMode('hazards')}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                      voice360RightMode === 'hazards' ? 'bg-white text-[#1a73e8] shadow-2xs' : 'text-[#5f6368]'
                    }`}
                  >
                    Multi-Window Hazard Console ({hazardWindows.length})
                  </button>
                  <button
                    onClick={() => setVoice360RightMode('ops')}
                    className={`px-3 py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                      voice360RightMode === 'ops' ? 'bg-white text-[#1a73e8] shadow-2xs' : 'text-[#5f6368]'
                    }`}
                  >
                    Worker 360 &amp; Tool Hops
                  </button>
                </div>
                {user && (
                  <span className="text-[11px] text-[#5f6368] font-semibold">
                    {user.full_name} · {user.site_id} · {rbacScope}
                  </span>
                )}
              </div>

              <div className="flex-1 overflow-hidden">
                {voice360RightMode === 'hazards' ? (
                  <HazardWindowStack
                    windows={hazardWindows}
                    allHazards={hazardsCatalog}
                    onOpenHazard={openHazardWindow}
                    onCloseWindow={closeHazardWindow}
                    onToggleMinimize={toggleMinimizeHazardWindow}
                    onChangeSeverity={changeHazardSeverity}
                    onChangeView={changeHazardView}
                    onRaiseTicket={handleRaiseHazardTicket}
                    onLaunchStory={handleLaunchHazardStory}
                    compactHeader
                  />
                ) : (
                  <div className="h-full overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-white border border-[#e8eaed] border-t-[3px] border-t-[#1a73e8] rounded-2xl p-4 shadow-xs">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#1a73e8]">Worker Profile • Site 360</div>
                      {user ? (
                        <div className="mt-2 space-y-2 text-xs">
                          <div className="text-base font-bold text-[#202124]">{user.full_name}</div>
                          <div className="text-[#5f6368]">{user.contractor_agency}</div>
                          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-[#f1f3f4]">
                            <div><span className="text-[#5f6368]">Role:</span> <strong>{user.role}</strong></div>
                            <div><span className="text-[#5f6368]">Site:</span> <strong>{user.site_id}</strong></div>
                            <div><span className="text-[#5f6368]">Language:</span> <strong>{user.primary_language}</strong></div>
                            <div><span className="text-[#5f6368]">RBAC:</span> <strong>{rbacScope}</strong></div>
                          </div>
                          {user.skill_gaps.length > 0 && (
                            <div className="pt-2">
                              <div className="text-[10px] font-bold uppercase text-[#e37400] mb-1">Identified Skill Gaps</div>
                              <div className="flex flex-wrap gap-1">
                                {user.skill_gaps.map((g) => (
                                  <span key={g} className="text-[11px] bg-[#fef7e0] text-[#b06000] px-2 py-0.5 rounded-full">{g}</span>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="text-xs text-[#5f6368] mt-2">Select a persona in the top bar to load Worker 360.</div>
                      )}
                    </div>

                    <div className="bg-white border border-[#e8eaed] border-t-[3px] border-t-[#e37400] rounded-2xl p-4 shadow-xs">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#e37400]">Live Session Events &amp; Tool Hops</div>
                      <div className="mt-2.5 space-y-2 max-h-[460px] overflow-y-auto">
                        {traces.slice(0, 12).map((tr) => (
                          <div key={tr.trace_id} className="p-2.5 rounded-xl bg-[#f8f9fa] border border-[#e8eaed] text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-[#202124]">{tr.system_name}</span>
                              <span className="text-[10px] font-mono text-[#188038] bg-[#e6f4ea] px-1.5 py-0.5 rounded">
                                {tr.cached ? 'CACHED ' : ''}{tr.latency_ms}ms
                              </span>
                            </div>
                            <div className="text-[11px] text-[#5f6368] mt-0.5">{tr.summary}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : activeTab === 'guides' ? (
          <div className="h-full flex flex-col overflow-hidden">
            <div className="flex-1 overflow-hidden">
              <HazardWindowStack
                windows={hazardWindows}
                allHazards={hazardsCatalog}
                onOpenHazard={openHazardWindow}
                onCloseWindow={closeHazardWindow}
                onToggleMinimize={toggleMinimizeHazardWindow}
                onChangeSeverity={changeHazardSeverity}
                onChangeView={changeHazardView}
                onRaiseTicket={handleRaiseHazardTicket}
                onLaunchStory={handleLaunchHazardStory}
              />
            </div>
            <details className="bg-white border-t border-[#e2e8f0] shrink-0">
              <summary className="px-5 py-2.5 text-xs font-bold text-[#475569] cursor-pointer hover:text-[#1a73e8] select-none">
                Safety-Verified SOP Library ({sops.length} SOPs) &amp; Equipment Schematic Explorer
              </summary>
              <div className="max-h-[42vh] overflow-y-auto px-5 pb-5 pt-2 grid grid-cols-1 lg:grid-cols-2 gap-4 bg-[#f8fafc]">
                <div className="space-y-2.5">
                  {sops.map((s) => (
                    <div key={s.sop_id} className="p-3 rounded-xl bg-white border border-[#e8eaed]">
                      <div className="text-xs font-bold text-[#1a73e8]">{s.sop_id} — {s.title}</div>
                      <div className="text-[11px] text-[#5f6368] mb-1.5">{s.category}</div>
                      <ol className="list-decimal list-inside text-xs text-[#3c4043] space-y-0.5">
                        {s.steps.map((st, idx) => <li key={idx}>{st}</li>)}
                      </ol>
                    </div>
                  ))}
                </div>
                <div>
                  {defaultSchematic && (
                    <MachineStudio3D
                      schematic={defaultSchematic}
                      highlightPartId={activeGuide?.micro_gif.payload.highlight_part}
                      onSelectPart={(p) => handleSelectGuideAction(p.action)}
                      compact
                    />
                  )}
                </div>
              </div>
            </details>
          </div>
        ) : activeTab === 'knowledge' ? (
          <div className="h-full overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-2 gap-6 max-w-[1360px] mx-auto">
            <div className="lg:col-span-2">
              <MisPanel />
            </div>
            <div className="bg-white border border-[#e8eaed] border-t-[3px] border-t-[#1a73e8] rounded-2xl p-4 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-bold text-[#202124]">Requests ({rbacScope})</div>
                <span className="text-xs font-semibold text-[#1a73e8] bg-[#e8f0fe] px-2.5 py-0.5 rounded-full">{tickets.length} visible</span>
              </div>
              <div className="space-y-2">
                {tickets.map((t) => (
                  <div
                    key={t.ticket_id}
                    onClick={() => setSelectedDesktopTicketId(t.ticket_id)}
                    className="p-3 rounded-xl bg-[#f8f9fa] border border-[#e8eaed] hover:border-[#1a73e8] hover:bg-white text-xs space-y-1 cursor-pointer transition"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <strong>{t.ticket_id} • {t.ticket_type.replace(/_/g, ' ')}</strong>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#e8f0fe] text-[#1a73e8]">{t.priority || t.severity} • {t.status}</span>
                    </div>
                    <div className="font-semibold text-[#202124]">{t.title}</div>
                    <div className="text-[#5f6368]">{t.reporter_name} • {t.site_id} • {t.queue_name || t.approver || 'Supervisor Queue'}</div>
                    <div className="text-[#1a73e8] text-[10.5px] font-bold flex items-center justify-between pt-0.5">
                      <span>Approver: {t.approver || 'Supervisor'}{t.decided_by ? ` · decided by ${t.decided_by}` : ''}</span>
                      <span>Open Ticket →</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {selectedDesktopTicketId && (() => {
              const sel = tickets.find((x) => x.ticket_id === selectedDesktopTicketId);
              if (!sel) return null;
              return (
                <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setSelectedDesktopTicketId(null)}>
                  <div className="relative w-full max-w-lg h-[85vh] rounded-3xl overflow-hidden shadow-2xl border border-[#e2e8f0] bg-white" onClick={(e) => e.stopPropagation()}>
                    <TicketDetailSheet
                      ticket={sel}
                      isApprover={user?.role !== 'ground_worker'}
                      onClose={() => setSelectedDesktopTicketId(null)}
                      onApprove={async (tk, action) => {
                        await api.decideTicket(tk.ticket_id, 'approve', '', action || '');
                        playApprovalChime();
                        window.dispatchEvent(new Event('vi-refresh'));
                      }}
                      onReject={async (tk) => {
                        await api.decideTicket(tk.ticket_id, 'reject');
                        window.dispatchEvent(new Event('vi-refresh'));
                      }}
                      onCloseJob={async (tk, fix) => {
                        await api.closeTicket(tk.ticket_id, fix);
                        window.dispatchEvent(new Event('vi-refresh'));
                      }}
                      onOpenFormalReport={async (tk) => {
                        const tab = window.open('', '_blank');
                        const rep = await api.makeReport('incident', tk.ticket_id);
                        if (tab) tab.location.href = rep.url;
                        else window.location.href = rep.url;
                      }}
                    />
                  </div>
                </div>
              );
            })()}

            <div className="bg-white border border-[#e8eaed] border-t-[3px] border-t-[#188038] rounded-2xl p-4 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-bold text-[#202124]">Reusable Generated Asset Cache</div>
                <span className="text-xs font-semibold text-[#188038] bg-[#e6f4ea] px-2.5 py-0.5 rounded-full">{cachedAssets.length} cached</span>
              </div>
              <div className="space-y-2">
                {cachedAssets.map((a) => (
                  <div key={a.cache_key} className="p-3 rounded-xl bg-[#f8f9fa] border border-[#e8eaed] text-xs flex items-center justify-between gap-3">
                    <div>
                      <div className="font-bold text-[#202124]">{a.action_intent} ({a.asset_id})</div>
                      <div className="text-[11px] text-[#5f6368] font-mono">{a.asset_type} • {a.language}</div>
                    </div>
                    <span className="text-[11px] font-bold bg-[#e6f4ea] text-[#188038] px-2.5 py-1 rounded-full shrink-0">
                      {a.hit_count} reuses
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : activeTab === 'capabilities' ? (
          <CapabilitiesTab />
        ) : (
          <LiveArchitectureTab
            traces={traces}
            callCounts={callCounts}
            lastLatencyMs={lastLatencyMs}
            mcpCatalog={mcpCatalog}
            onSimulateFlow={handleSimulateFlow}
            onStartVoice={handleToggleMic}
          />
        )}
      </main>
    </div>
  );
};
