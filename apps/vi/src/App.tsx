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
import { MachineStudio3D } from './studio/MachineStudio3D';
import type {
  AndroidNotification,
  ChatMessage,
  ChatSession,
  DirectoryProfile,
  GeoContext,
  McpCatalogItem,
  MineSite,
  Schematic3D,
  SopItem,
  TicketRecord,
  TraceEvent,
  UserProfile,
  VisualGuideBundle,
} from './types/saathi';

type TopTab = 'mobile' | 'voice360' | 'guides' | 'knowledge' | 'architecture' | 'capabilities';

export const App: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const isDirectMobileMode = params.get('mode') === 'app' || window.innerWidth < 960;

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
  const [notification, setNotification] = useState<AndroidNotification | null>(null);
  const [signalBanner, setSignalBanner] = useState<string | null>(null);
  const [micActive, setMicActive] = useState(false);
  const [liveCaption, setLiveCaption] = useState('');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const speechRecRef = useRef<any>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const liveRef = useRef<LiveHandle | null>(null);
  const liveTurnRef = useRef({ user: '', model: '' });
  const liveSidRef = useRef('');
  const [mineSites, setMineSites] = useState<MineSite[]>([]);
  const [geoContext, setGeoContext] = useState<GeoContext | null>(null);

  const loadWorkspaceData = async () => {
    const [cfg, demo, sitesRes, geoRes] = await Promise.all([
      api.getConfig(),
      api.getDemoPersonas(),
      api.getGeoSites(),
      api.getGeoContext({}),
    ]);
    setSops(cfg.sops);
    setSchematics(cfg.schematics_3d);
    setMcpCatalog(cfg.mcp_catalog);
    setPersonas(demo.personas);
    setMineSites(sitesRes.sites);
    setGeoContext(geoRes);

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
    if (linkPersona || linkJourney) {
      const pid = linkPersona || (linkJourney || '').replace(/^J-/, '');
      handleLogin(`${pid.toLowerCase()}@vi.demo`, '').catch(() => undefined);
    } else if (getStoredToken()) {
      api
        .me()
        .then((res) => {
          setUser(res.user);
          return refreshUserScopedData();
        })
        .catch(() => setStoredToken(null));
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
              setNotification({ app: 'Vi', title: okd ? 'Request approved' : 'Request rejected', body: `${t.ticket_id} · ${t.title}` });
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
    setUser(res.user);
    setActiveLanguage('Any language');
    if (res.user.site_id && res.user.site_id !== 'ALL-SITES') api.getGeoContext({ site_id: res.user.site_id }).then(setGeoContext).catch(() => undefined);
    // Always open fresh empty voice-first home screen on login
    const freshSid = `SESS-${res.user.user_id}-${Date.now()}`;
    setActiveSessionId(freshSid);
    setMessages([]);
    setActiveGuide(null);
    await refreshUserScopedData(freshSid);
  };

  const handleNewSession = () => {
    if (!user) return;
    stopLive();
    const freshSid = `SESS-${user.user_id}-${Date.now()}`;
    setActiveSessionId(freshSid);
    setMessages([]);
    setActiveGuide(null);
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
  };

  const handleSendMessage = async (text: string, photoLabel = '', photoUrl = '', signal?: AbortSignal) => {
    const activeUser = user;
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
    if (res.comms?.android_notification) {
      setNotification(res.comms.android_notification);
      setSignalBanner(`Request ${res.ticket?.ticket_id} sent to ${res.comms.recipient} for approval`);
    }
    await refreshUserScopedData(sid);
  };

  const handleUploadMedia = async (file: File, prompt = '', signal?: AbortSignal) => {
    if (!user) return;
    const sid = activeSessionId || `SESS-${user.user_id}-${Date.now()}`;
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
      res = await api.interactMedia(upload, prompt, sid, geoContext, '', signal);
    } catch (err) {
      if (looksLikeNetworkError(err) && !signal?.aborted) return queueIt();
      throw err;
    }
    await afterMediaTurn(sid, res, mediaKind);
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

  const handleSelectSiteGeo = async (siteId: string) => {
    const g = await api.getGeoContext({ site_id: siteId, source: 'simulator_maps' });
    setGeoContext(g);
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
    ticket_type?: string;
    queue_name?: string;
    completed_steps?: string[];
  }) => {
    if (!user) return;
    const sid = activeSessionId || `SESS-${user.user_id}-${Date.now()}`;
    const res = await api.confirmTicket({ session_id: sid, ...proposed });
    if (res.comms?.android_notification) {
      setNotification(res.comms.android_notification);
      setSignalBanner(`Request ${res.ticket?.ticket_id} sent to ${String(res.comms.recipient || '').replace(/^[A-Z0-9-]+ · /, '')} for approval`);
    }
    await refreshUserScopedData(sid);
    return res.ticket;
  };

  const speakInLanguage = (text: string, _locale = 'en-IN') => void speak(text); // Vi's own voice (D26)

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
    await refreshUserScopedData(sid);
    if (res.reply) {
      speakInLanguage(res.reply, res.bcp47_locale || 'en-IN');
    }
    return res;
  };

  // Gemini Live is the mic (D56): real-time voice both ways, any language.
  const liveStartingRef = useRef(false);
  const liveDownRef = useRef(false); // Live could not connect: the mic records a voice message instead (D36)
  const liveCancelRef = useRef(false);
  const stopLive = () => {
    if (liveStartingRef.current) liveCancelRef.current = true; // tapped while connecting: stop as soon as it is up
    liveRef.current?.stop();
    liveRef.current = null;
    setMicActive(false);
    setLiveCaption('');
    setLiveTurn({ user: '', model: '' });
  };
  const handleToggleMic = async () => {
    if (liveRef.current || liveStartingRef.current) return stopLive();
    if (!user) return;
    stopSpeaking();
    if (liveDownRef.current || micActive) return handleToggleRecordedMic(); // D36 fallback: record → Vi answers in its own voice
    if (isOffline()) {
      setSignalBanner('No network: Live needs a connection. Recording a voice message instead; it is sent when you are back online.');
      return handleToggleRecordedMic();
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setSignalBanner('The microphone needs a secure (https) page. You can type in any language below.');
      return;
    }
    const sid = activeSessionId || `SESS-${user.user_id}-${Date.now()}`;
    if (!activeSessionId) setActiveSessionId(sid);
    liveSidRef.current = sid;
    liveTurnRef.current = { user: '', model: '' };
    liveStartingRef.current = true;
    liveCancelRef.current = false;
    setMicActive(true);
    setLiveCaption('Connecting to Vi…');
    let wasLive = false;
    try {
      // I-77: one conversation across typing, photos, video and voice — Live gets what was said and found so far
      const convo = messages.filter((m) => m.intent !== 'welcome').slice(-12)
        .map((m) => `${m.sender === 'user' ? 'Worker' : 'Vi'}: ${(m.text || '').replace(/\s+/g, ' ').slice(0, 400)}`).join('\n');
      const handle = await startLive({
        demoId: user.demo_id || 'OPEN',
        context: convo || undefined,
        greet: !convo,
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
            setMicActive(false);
            setLiveCaption('');
            if (st === 'error') {
              if (!wasLive) liveDownRef.current = true; // could not connect at all: next tap records a voice message
              setSignalBanner(
                wasLive
                  ? `Live voice dropped (${info || 'connection problem'}). Tap the mic to talk again.`
                  : 'Live voice is not available right now. Tap the mic to record a voice message instead; Vi will answer in its own voice.',
              );
            }
            else if (wasLive && !liveCancelRef.current) setSignalBanner('Live voice ended. Tap the mic to talk again.');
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
          if (!t.user.trim() && !t.model.trim()) return;
          api
            .saveLiveTurn(liveSidRef.current, t.user.trim(), t.model.trim())
            .then(() => refreshUserScopedData(liveSidRef.current))
            .catch(() => undefined);
        },
        onRequest: (req) => {
          setSignalBanner(`Request ${req?.requestId ?? ''} sent to ${req?.approver ?? 'the approver'} for approval`);
          window.dispatchEvent(new CustomEvent('vi-show', { detail: { what: 'request', request: req } })); // I-83: pin the sent card above Live
          refreshUserScopedData(liveSidRef.current).catch(() => undefined);
        },
        onChecking: () => setLiveCaption('Vi is looking through the camera…'),
        onShow: (show) => window.dispatchEvent(new CustomEvent('vi-show', { detail: show })), // S4: MobileApp opens the sheet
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
          window.dispatchEvent(new CustomEvent('vi-show', { detail: { what: 'report', report: rep } })); // I-83: pin the report card above Live
          api
            .saveLiveTurn(liveSidRef.current, '', `${rep.kind || 'Report'} ${rep.reportId} is ready.`, rep.reportId)
            .then(() => refreshUserScopedData(liveSidRef.current))
            .catch(() => undefined);
        },
      });
      liveStartingRef.current = false;
      if (liveCancelRef.current) {
        handle.stop(); // the worker tapped again while it was connecting
        return;
      }
      liveRef.current = handle;
      cameraBus.muteLive = (m) => liveRef.current?.muteMic(m);
    } catch {
      liveStartingRef.current = false;
      liveRef.current = null;
      setMicActive(false);
      setLiveCaption('');
      setSignalBanner('Microphone permission was not given. You can type in any language below.');
    }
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
    if (!user) {
      if (personas[0]) await handleLogin(personas[0].email, '');
    }
    const prompt =
      kind === 'hazard'
        ? 'I can see an oil leak on the walkway next to the conveyor. What should I do?'
        : 'This machine is making a strange noise. What should I check first?';
    await handleSendMessage(prompt, '');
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
    if (user) {
      await handleLogin(user.email, '');
    } else {
      await loadWorkspaceData();
    }
  };

  const defaultSchematic = (user?.asset_id && schematics[user.asset_id]) || Object.values(schematics)[0] || null;

  // The same app, reused by the full-width Web view (D55)
  const webAppEl = (
          <MobileApp
            user={user}
            directoryProfile={directoryProfile}
            personas={personas}
            messages={messages}
            chatSessions={chatSessions}
            activeSessionId={activeSessionId}
            onNewSession={handleNewSession}
            onOpenSession={handleOpenSession}
            onDeleteSession={handleDeleteSession}
            tickets={tickets}
            rbacScope={rbacScope}
            activeLanguage={activeLanguage}
            activeGuide={activeGuide}
            defaultSchematic={defaultSchematic}
            geoContext={geoContext}
            micActive={micActive}
            liveCaption={liveCaption}
            onToggleMic={handleToggleMic}
            onSendVoiceAudio={handleSendVoiceAudio}
            onUseRealGPS={handleUseRealGPS}
            onLogin={handleLogin}
            onLogout={handleLogout}
            onSendMessage={handleSendMessage}
            onConfirmTicket={handleConfirmTicket}
            onUploadMedia={handleUploadMedia}
            offline={offlineProps}
            liveSpeaking={liveSpeaking}
            liveTurn={liveTurn}
            onSendSample={handleSendSample}
            liveSay={(t: string) => { if (!liveRef.current) return false; liveRef.current.sendText(t); return true; }}
            initialScreen={linkScreen || (linkJourney ? null : null)}
            onSelectGuideAction={handleSelectGuideAction}
          />
  );

  // Full-Screen Mobile / PWA View (for real Android phones or Full App toggle)
  if (fullAppMode) {
    return (
      <div className="h-[100dvh] w-full max-w-md mx-auto bg-white shadow-xl flex flex-col">
        {window.innerWidth >= 960 && (
          <div className="px-3 py-1.5 bg-[#f1f3f4] text-[#3c4043] text-[11px] flex items-center justify-between border-b border-[#e8eaed]">
            <span>Phone view</span>
            <button onClick={() => setFullAppMode(false)} className="underline text-[#1a73e8] cursor-pointer">
              Back to Studio
            </button>
          </div>
        )}
        {signalBanner && (
          <div className="vi-banner px-3 py-2 bg-[#1a73e8] text-white text-[11.5px] font-medium flex items-start justify-between gap-2">
            <span>{signalBanner}</span>
            <button onClick={() => setSignalBanner(null)} className="cursor-pointer shrink-0" aria-label="Dismiss">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        <div className="flex-1 overflow-hidden">
          <MobileApp
            user={user}
            directoryProfile={directoryProfile}
            personas={personas}
            messages={messages}
            chatSessions={chatSessions}
            activeSessionId={activeSessionId}
            onNewSession={handleNewSession}
            onOpenSession={handleOpenSession}
            onDeleteSession={handleDeleteSession}
            tickets={tickets}
            rbacScope={rbacScope}
            activeLanguage={activeLanguage}
            activeGuide={activeGuide}
            defaultSchematic={defaultSchematic}
            geoContext={geoContext}
            micActive={micActive}
            liveCaption={liveCaption}
            onToggleMic={handleToggleMic}
            onSendVoiceAudio={handleSendVoiceAudio}
            onUseRealGPS={handleUseRealGPS}
            onLogin={handleLogin}
            onLogout={handleLogout}
            onSendMessage={handleSendMessage}
            onConfirmTicket={handleConfirmTicket}
            onUploadMedia={handleUploadMedia}
            offline={offlineProps}
            liveSpeaking={liveSpeaking}
            liveTurn={liveTurn}
            onSendSample={handleSendSample}
            liveSay={(t: string) => { if (!liveRef.current) return false; liveRef.current.sendText(t); return true; }}
            initialScreen={linkScreen || (linkJourney ? null : null)}
            onSelectGuideAction={handleSelectGuideAction}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-[#f8f9fa] overflow-hidden">
      {/* Vedanta Blue & Green + Google Spectrum Top Strip */}
      <div className="h-[3px] w-full bg-gradient-to-r from-[#00529B] via-[#00A651] via-[#4285f4] to-[#34a853] shrink-0" />

      {/* Unified 60px Top Navigation Bar */}
      <header className="h-[60px] bg-white border-b border-[#e8eaed] px-5 flex items-center justify-between gap-3 shrink-0">
        <div className="vi-wordmark flex flex-col items-center shrink-0 leading-none">
          <img src="/vi-mark.svg" alt="Vi" className="h-8 w-auto" />
          <span className="text-[8.5px] font-bold uppercase tracking-[0.12em] text-[#00A651] mt-0.5 whitespace-nowrap">Vedanta Intelligence</span>
        </div>

        {/* Center tab pill stepper + Split Tab (I-69: SOPs & 3D, Voice & Worker and Requests tabs removed; those features stay inside the app) */}
        <nav className="flex items-center gap-1 bg-[#f1f3f4] p-1 rounded-full">
          {[
            { id: 'mobile', num: 1, label: 'Mobile App' },
            { id: 'capabilities', num: 2, label: 'Capabilities' },
            { id: 'architecture', num: 3, label: 'Architecture', badge: traces.length },
          ].map((t) => {
            const active = activeTab === t.id && !splitView;
            return (
              <button
                key={t.id}
                onClick={() => {
                  setSplitView(false);
                  setActiveTab(t.id as TopTab);
                }}
                className={`px-2.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap flex items-center gap-1.5 transition cursor-pointer ${
                  active ? 'bg-white text-[#1a73e8] shadow-xs' : 'text-[#5f6368] hover:text-[#202124]'
                }`}
              >
                <span className={`hidden 2xl:flex w-4 h-4 rounded-full text-[10px] items-center justify-center ${active ? 'bg-[#e8f0fe] text-[#1a73e8]' : 'bg-[#e8eaed] text-[#5f6368]'}`}>
                  {t.num}
                </span>
                {t.label}
                {t.badge ? (
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-[#e8f0fe] text-[#1a73e8]">{t.badge}</span>
                ) : null}
              </button>
            );
          })}
          <button
            onClick={() => setSplitView((v) => !v)}
            className={`ml-1 px-2.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap flex items-center gap-1 transition cursor-pointer ${
              splitView ? 'bg-[#1a73e8] text-white' : 'text-[#5f6368] hover:text-[#202124]'
            }`}
          >
            <Columns2 className="w-3.5 h-3.5" /> Split Tab
          </button>
        </nav>

        {/* Right Controls: Site GPS, Persona Switcher, Tier, Reset */}
        <div className="flex items-center gap-1.5 shrink-0">
          <select
            value={geoContext?.site_id || ''}
            onChange={(e) => handleSelectSiteGeo(e.target.value)}
            className="text-[11px] font-semibold bg-[#f0fdfa] border border-[#99f6e4] rounded-full px-2.5 py-1.5 text-[#0f766e] cursor-pointer max-w-[120px]"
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
            className="text-xs font-semibold bg-[#f8f9fa] border border-[#dadce0] rounded-full px-3 py-1.5 text-[#202124] cursor-pointer max-w-[150px]"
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
            className="vi-view-toggle inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-full border border-[#1a73e8] bg-[#e8f0fe] text-[#1a73e8] cursor-pointer"
            title="Switch between the phone view and the full-width web view"
          >
            {webView ? <Smartphone className="w-3.5 h-3.5" /> : <Monitor className="w-3.5 h-3.5" />}
            {webView ? 'Mobile' : 'Web'}
          </button>

          {/* I-61: way back to the story deck (new tab, so the app conversation is kept); desktop top bar only */}
          <a
            href="/deck/"
            target="_blank"
            rel="noreferrer"
            className="vi-deck-link inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1.5 rounded-full border border-[#dadce0] bg-white text-[#003d73] hover:border-[#0066b3] hover:text-[#0066b3] whitespace-nowrap"
            title="Open the executive deck in a new tab"
          >
            Deck ↗
          </a>


          <button
            onClick={handleReset}
            title="Clear chats, uploads and visuals (requests are kept)"
            className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-full border border-[#dadce0] bg-white text-[#5f6368] hover:text-[#202124] cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> <span className="hidden 2xl:inline">Reset</span>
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
                <MobileApp
                  user={user}
                  directoryProfile={directoryProfile}
                  personas={personas}
                  messages={messages}
                  chatSessions={chatSessions}
                  activeSessionId={activeSessionId}
                  onNewSession={handleNewSession}
                  onOpenSession={handleOpenSession}
                  onDeleteSession={handleDeleteSession}
                  tickets={tickets}
                  rbacScope={rbacScope}
                  activeLanguage={activeLanguage}
                  activeGuide={activeGuide}
                  defaultSchematic={defaultSchematic}
                  geoContext={geoContext}
                        micActive={micActive}
                  liveCaption={liveCaption}
                  onToggleMic={handleToggleMic}
                  onSendVoiceAudio={handleSendVoiceAudio}
                  onUseRealGPS={handleUseRealGPS}
                  onLogin={handleLogin}
                  onLogout={handleLogout}
                  onSendMessage={handleSendMessage}
                  onConfirmTicket={handleConfirmTicket}
                  onUploadMedia={handleUploadMedia}
                  offline={offlineProps}
                  liveSpeaking={liveSpeaking}
                  liveTurn={liveTurn}
            onSendSample={handleSendSample}
            liveSay={(t: string) => { if (!liveRef.current) return false; liveRef.current.sendText(t); return true; }}
            initialScreen={linkScreen || (linkJourney ? null : null)}
                  onSelectGuideAction={handleSelectGuideAction}
                />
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
          <div className="h-full overflow-y-auto py-5 flex justify-center bg-[#f4f6f9]">
            <AndroidFrame
              micActive={micActive}
              notification={notification}
              onDismissNotification={() => setNotification(null)}
              onOpenFullScreen={() => setFullAppMode(true)}
            >
              <MobileApp
                user={user}
                directoryProfile={directoryProfile}
                personas={personas}
                messages={messages}
                chatSessions={chatSessions}
                activeSessionId={activeSessionId}
                onNewSession={handleNewSession}
                onOpenSession={handleOpenSession}
                onDeleteSession={handleDeleteSession}
                tickets={tickets}
                rbacScope={rbacScope}
                activeLanguage={activeLanguage}
                activeGuide={activeGuide}
                defaultSchematic={defaultSchematic}
                geoContext={geoContext}
                    micActive={micActive}
                liveCaption={liveCaption}
                onToggleMic={handleToggleMic}
                onSendVoiceAudio={handleSendVoiceAudio}
                onUseRealGPS={handleUseRealGPS}
                onLogin={handleLogin}
                onLogout={handleLogout}
                onSendMessage={handleSendMessage}
                onConfirmTicket={handleConfirmTicket}
                onUploadMedia={handleUploadMedia}
                offline={offlineProps}
                liveSpeaking={liveSpeaking}
                liveTurn={liveTurn}
            onSendSample={handleSendSample}
            liveSay={(t: string) => { if (!liveRef.current) return false; liveRef.current.sendText(t); return true; }}
            initialScreen={linkScreen || (linkJourney ? null : null)}
                onSelectGuideAction={handleSelectGuideAction}
              />
            </AndroidFrame>
          </div>
        ) : activeTab === 'voice360' ? (
          <div className="h-full overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-3 gap-5 max-w-[1440px] mx-auto">
            {/* Column 1: Live Voice Transcript */}
            <div className="bg-white border border-[#e8eaed] rounded-2xl p-4 flex flex-col shadow-xs">
              <div className="flex items-center justify-between pb-3 border-b border-[#f1f3f4]">
                <div>
                  <div className="text-sm font-bold text-[#202124]">Live All-Language Voice</div>
                  <div className="text-xs text-[#5f6368]">Language: follows the speaker ({activeLanguage})</div>
                </div>
                <button
                  onClick={handleToggleMic}
                  className={`px-3 py-1 rounded-full text-xs font-semibold text-white cursor-pointer ${
                    micActive ? 'bg-[#d93025]' : 'bg-[#1a73e8]'
                  }`}
                >
                  {micActive ? 'Stop Mic' : 'Start Mic'}
                </button>
              </div>
              <div className="flex-1 overflow-y-auto py-3 space-y-2.5">
                {messages.map((m, i) => (
                  <div key={i} className={`p-3 rounded-xl text-xs ${m.sender === 'user' ? 'bg-[#1a73e8] text-white ml-6' : 'bg-[#f8f9fa] border border-[#e8eaed] mr-4'}`}>
                    <div className="text-[10px] font-semibold opacity-75 mb-1">{m.sender.toUpperCase()} • {m.language}</div>
                    {m.text}
                  </div>
                ))}
              </div>
            </div>

            {/* Column 2: Worker 360 + Active SOP */}
            <div className="space-y-4">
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

              <div className="bg-white border border-[#e8eaed] border-t-[3px] border-t-[#188038] rounded-2xl p-4 shadow-xs">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#188038]">Guided SOPs &amp; Quick Triggers</div>
                <div className="mt-2.5 space-y-2">
                  <button onClick={() => handleSimulateFlow('hazard')} className="w-full text-left p-2.5 rounded-xl bg-[#fce8e6]/60 border border-[#fce8e6] text-xs font-semibold text-[#d93025] hover:bg-[#fce8e6] cursor-pointer">
                    ▶ Ask about a hazard
                  </button>
                  <button onClick={() => handleSimulateFlow('equipment')} className="w-full text-left p-2.5 rounded-xl bg-[#e8f0fe]/70 border border-[#d2e3fc] text-xs font-semibold text-[#1a73e8] hover:bg-[#e8f0fe] cursor-pointer">
                    ▶ Ask about a machine problem
                  </button>
                </div>
              </div>
            </div>

            {/* Column 3: Equipment Memory + Live Session Events */}
            <div className="space-y-4">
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
          </div>
        ) : activeTab === 'guides' ? (
          <div className="h-full overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-2 gap-6 max-w-[1360px] mx-auto">
            <div className="space-y-4">
              <div className="bg-white border border-[#e8eaed] rounded-2xl p-4 shadow-xs space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-[#1a73e8]">Animated guide (AI-generated)</div>
                    <div className="text-sm font-bold text-[#202124]">{activeGuide?.micro_gif.payload.title || 'Select an action'}</div>
                  </div>
                  <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[#e6f4ea] text-[#188038]">
                    {activeGuide?.micro_gif.reused_from_cache ? 'Reused' : 'Just generated'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(defaultSchematic?.parts || []).slice(0, 4).map((pt) => ({ id: pt.id, label: pt.label })).map((act) => (
                    <button
                      key={act.id}
                      onClick={() => handleSelectGuideAction(act.id)}
                      className="px-3 py-1.5 rounded-full text-xs font-semibold border border-[#dadce0] bg-[#f8f9fa] hover:border-[#1a73e8] hover:text-[#1a73e8] cursor-pointer"
                    >
                      {act.label}
                    </button>
                  ))}
                </div>
                {activeGuide && (
                  <img src={activeGuide.micro_gif.file_url} alt="Action sketch GIF" className="w-full rounded-xl border border-[#e8eaed]" />
                )}
              </div>

              <div className="bg-white border border-[#e8eaed] rounded-2xl p-4 shadow-xs space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-[#5f6368]">Safety-verified SOP library</div>
                {sops.map((s) => (
                  <div key={s.sop_id} className="p-3 rounded-xl bg-[#f8f9fa] border border-[#e8eaed]">
                    <div className="text-xs font-bold text-[#1a73e8]">{s.sop_id} — {s.title}</div>
                    <div className="text-[11px] text-[#5f6368] mb-1.5">{s.category}</div>
                    <ol className="list-decimal list-inside text-xs text-[#3c4043] space-y-0.5">
                      {s.steps.map((st, idx) => <li key={idx}>{st}</li>)}
                    </ol>
                  </div>
                ))}
              </div>
            </div>

            <div>
              {defaultSchematic && (
                <MachineStudio3D
                  schematic={defaultSchematic}
                  highlightPartId={activeGuide?.micro_gif.payload.highlight_part}
                  onSelectPart={(p) => handleSelectGuideAction(p.action)}
                />
              )}
            </div>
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
                  <div key={t.ticket_id} className="p-3 rounded-xl bg-[#f8f9fa] border border-[#e8eaed] text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <strong>{t.ticket_id} • {t.ticket_type.replace(/_/g, ' ')}</strong>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#e8f0fe] text-[#1a73e8]">{t.severity} • {t.status}</span>
                    </div>
                    <div className="font-semibold text-[#202124]">{t.title}</div>
                    <div className="text-[#5f6368]">{t.reporter_name} • {t.site_id} • {t.sop_reference}</div>
                    <div className="text-[#5f6368]">Approver: {t.approver || 'Supervisor'}{t.decided_by ? ` · decided by ${t.decided_by}` : ''}</div>
                  </div>
                ))}
              </div>
            </div>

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
