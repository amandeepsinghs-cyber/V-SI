import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Box,
  Building2,
  Camera,
  ChevronRight,
  FileText,
  History,
  Image as ImageIcon,
  Radio,
  LogOut,
  Mail,
  MapPin,
  Menu,
  MessageSquare,
  Mic,
  Phone,
  Plus,
  Send,
  Shield,
  Sparkles,
  Square,
  Trash2,
  UserCheck,
  Video,
  Volume2,
  X,
} from 'lucide-react';
import { MachineStudio3D, type DynamicScene3D } from '../studio/MachineStudio3D';
import { CameraSheet, type CaptureMode } from './CameraSheet';
import { kindOf, speak, type MediaKind } from '../platform/media';
import { SopSheet, parseSource } from './SopSheet';
import { MachineSheet, MisPanel, PastFixLibrary } from './OpsViews';
import { GuideCard } from './GuideCard';
import { FieldPackView, OfflineStrip, OutboxCards, type OfflineProps } from './OfflineViews';
import { UrgentAlert } from './UrgentAlert';
import { LiveMode } from './LiveMode';
import { setSimulatedOffline } from '../platform/offline';
import { DemoGuide, type DemoAction } from '../studio/DemoGuide';
import { api } from '../platform/api';
import type {
  ChatMessage,
  ChatSession,
  DirectoryProfile,
  GeoContext,
  Schematic3D,
  TicketRecord,
  UserProfile,
  VisualGuideBundle,
} from '../types/saathi';

interface Props {
  user: UserProfile | null;
  directoryProfile: DirectoryProfile | null;
  personas: UserProfile[];
  messages: ChatMessage[];
  chatSessions: ChatSession[];
  activeSessionId: string;
  tickets: TicketRecord[];
  rbacScope: string;
  activeLanguage: string;
  activeGuide: VisualGuideBundle | null;
  defaultSchematic: Schematic3D | null;
  geoContext: GeoContext | null;
  micActive: boolean;
  liveCaption?: string;
  onToggleMic: () => void;
  onSendVoiceAudio: (audioBlob: Blob, signal?: AbortSignal) => Promise<any>;
  onUseRealGPS: () => void;
  onLogin: (email: string, password: string) => Promise<void>;
  onLogout: () => void;
  onNewSession: () => void;
  onOpenSession: (sessionId: string) => void;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onSendMessage: (text: string, photoLabel?: string, photoUrl?: string, signal?: AbortSignal) => Promise<void>;
  onConfirmTicket: (proposed: {
    title: string;
    summary: string;
    asset_id?: string;
    severity?: string;
    sop_reference?: string;
    photo_url?: string;
    ticket_type?: string;
    queue_name?: string;
    completed_steps?: string[];
  }) => Promise<any>;
  onUploadMedia: (file: File, prompt?: string, signal?: AbortSignal) => Promise<void>;
  onSendSample: (sampleId: string, label: string, prompt?: string, signal?: AbortSignal) => Promise<void>;
  /** Live is on: speak a line through it (returns false when Live is off). */
  liveSay?: (text: string) => boolean;
  /** Deep link ?screen=requests|library|journey */
  initialScreen?: string | null;
  onSelectGuideAction: (action: string) => void;
  /** I-30: offline state, waiting captures and the worker's offline pack */
  offline?: OfflineProps;
  /** P7: Vi is speaking (Live mode orb) */
  liveSpeaking?: boolean;
  /** I-49: current Live exchange as text (what the worker said, what Vi says) */
  liveTurn?: { user: string; model: string };
}

// Example questions only. Vi understands any Indian language; nothing here fixes a language (D43).
const SAMPLE_PROMPTS = [
  { label: 'This machine is making a strange sound', prompt: 'Is machine se ajeeb awaaz aa rahi hai, kya karun?' },
  { label: 'कौन सा सुरक्षा सामान पहनना है?', prompt: 'यहाँ काम करने के लिए कौन सा सुरक्षा सामान पहनना चाहिए?' },
  { label: 'ਪਹਿਲਾਂ ਇਹ ਕਿਵੇਂ ਠੀਕ ਕੀਤਾ ਸੀ?', prompt: 'ਪਹਿਲਾਂ ਇਹ ਖ਼ਰਾਬੀ ਆਈ ਸੀ ਤਾਂ ਕਿਵੇਂ ਠੀਕ ਕੀਤੀ ਸੀ?' },
  { label: 'What must I check before I start?', prompt: 'What must I check before I start work here?' },
];

function renderInlineBold(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={i} className="font-bold text-[#0f172a]">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    ),
  );
}

const FormattedMessage: React.FC<{ text: string; isUser: boolean }> = ({ text, isUser }) => {
  if (isUser) return <div className="font-medium whitespace-pre-wrap">{text}</div>;
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  return (
    <div className="space-y-1.5 text-[12px] leading-relaxed text-[#1e293b]">
      {lines.map((raw, idx) => {
        const line = raw.trim();
        if (!line) return <div key={idx} className="h-1" />;
        if (/^---+$/.test(line)) return <hr key={idx} className="border-[#e2e8f0] my-1.5" />;
        if (line.startsWith('### ') || line.startsWith('## ')) {
          const clean = line.replace(/^#{2,3}\s+/, '').replace(/\*\*/g, '');
          return (
            <div key={idx} className="text-[12.5px] font-extrabold text-[#1a73e8] pt-1.5">
              {clean}
            </div>
          );
        }
        if (/^[-*•]\s+/.test(line)) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="text-[#4285f4] font-bold mt-[1px]">•</span>
              <span className="flex-1">{renderInlineBold(line.replace(/^[-*•]\s+/, ''))}</span>
            </div>
          );
        }
        const numMatch = line.match(/^(\d+)\.\s+(.*)$/);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-0.5">
              <span className="w-4 h-4 rounded-full bg-[#e8f0fe] text-[#1a73e8] text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                {numMatch[1]}
              </span>
              <span className="flex-1">{renderInlineBold(numMatch[2])}</span>
            </div>
          );
        }
        return <p key={idx}>{renderInlineBold(line)}</p>;
      })}
    </div>
  );
};

function deriveSessionMeta(sess: ChatSession) {
  const realMsgs = (sess.messages || []).filter((m) => m.intent !== 'welcome');
  const firstUser = realMsgs.find((m) => m.sender === 'user');
  const lastMsg = realMsgs[realMsgs.length - 1];
  const rawTitle = firstUser?.text || lastMsg?.text || 'Shift Conversation';
  const title = rawTitle.length > 46 ? `${rawTitle.slice(0, 46).trim()}…` : rawTitle;
  const preview = lastMsg?.text || 'Tap to continue this conversation with voice or text.';
  const language = lastMsg?.language || firstUser?.language || 'English';
  const turns = realMsgs.length;
  const hasTicket = realMsgs.some((m) => Boolean(m.metadata?.ticket?.ticket_id));
  return { title, preview, language, turns, hasTicket };
}

/**
 * Flagship Fluidic Liquid-Glass Android Experience:
 * - Always opens on a pure, empty Voice-First Home Screen after login (never auto-opens old chats)
 * - Persistent Siri/Gemini Liquid Plasma Orb smoothly animates from center down into the bottom dock
 *   the moment a response/conversation starts (and glides right back to center on New Chat)
 * - Glowing liquid rainbow screen border when mic is active
 * - Top-Left ☰ frosted drawer with clickable AI-app Chat History cards (title, preview, resume with voice/text)
 * - Smoothly expanding 🔍 search text bar + big prominent Camera / 10s Video hero button
 * - Progressive Journey: Text + Steps + Data first -> 2.4s Animation or Realistic 3D ONLY when requested
 */
export const MobileApp: React.FC<Props> = ({
  offline,
  liveSpeaking = false,
  liveTurn = { user: '', model: '' },
  user,
  directoryProfile,
  personas,
  messages,
  chatSessions,
  activeSessionId,
  tickets,
  rbacScope,
  activeLanguage,
  activeGuide,
  defaultSchematic,
  geoContext,
  micActive,
  liveCaption = '',
  onToggleMic,
  onSendVoiceAudio,
  onUseRealGPS,
  onLogin,
  onLogout,
  onNewSession,
  onOpenSession,
  onDeleteSession,
  onSendMessage,
  onConfirmTicket,
  onUploadMedia,
  onSendSample,
  liveSay,
  initialScreen,
  onSelectGuideAction,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerView, setDrawerView] = useState<'none' | 'tickets' | 'history' | 'profile' | 'handover' | 'library' | 'journey' | 'offline'>(
    initialScreen === 'requests' || initialScreen === 'approvals' ? 'tickets' : initialScreen === 'library' ? 'library' : initialScreen === 'journey' ? 'journey' : 'none',
  );
  const [handovers, setHandovers] = useState<any[]>([]);
  const [handoverNote, setHandoverNote] = useState('');
  const [handoverLoto, setHandoverLoto] = useState('');
  const [savingHandover, setSavingHandover] = useState(false);
  const [ticketBusy, setTicketBusy] = useState<string | null>(null);
  const [ticketNote, setTicketNote] = useState<string | null>(null);
  const [closeFix, setCloseFix] = useState<Record<string, string>>({});
  const isApprover = user?.role !== 'ground_worker';

  const runTicketAction = async (id: string, fn: () => Promise<string | void>) => {
    setTicketBusy(id);
    setTicketNote(null);
    try {
      const note = await fn();
      if (note) setTicketNote(note);
      window.dispatchEvent(new Event('vi-refresh'));
    } catch (err: any) {
      let msg = 'That did not work. Please try again.';
      try {
        msg = JSON.parse(String(err?.message || '{}')).detail || msg;
      } catch {
        /* plain text error */
      }
      setTicketNote(msg);
    } finally {
      setTicketBusy(null);
    }
  };
  const openReport = (type: 'shift' | 'wcr' | 'incident', ticketId?: string) =>
    runTicketAction(ticketId || 'shift', async () => {
      const tab = window.open('', '_blank');
      const rep = await api.makeReport(type, ticketId);
      if (tab) tab.location.href = rep.url;
      else window.location.href = rep.url;
      return `${rep.kind || 'Report'} ${rep.report_id} is ready.`;
    });
    const [loginErr, setLoginErr] = useState('');
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingUserMsg, setPendingUserMsg] = useState<string | null>(null);
  const [stoppedNotice, setStoppedNotice] = useState(false);
  const [showCaptureSheet, setShowCaptureSheet] = useState(false);
  const [uploadedPreview, setUploadedPreview] = useState<{ url: string; isVideo: boolean; name: string } | null>(null);
  const [cameraMode, setCameraMode] = useState<CaptureMode | null>(null);
  const [sopOpen, setSopOpen] = useState<{ sopId: string; n?: number } | null>(null);
  const [samples, setSamples] = useState<any[]>([]);
  const [openDetails, setOpenDetails] = useState<Record<number, boolean>>({});
  const [guideOpen, setGuideOpen] = useState<{ sopId: string; like?: string } | null>(null);
  const [machineOpen, setMachineOpen] = useState<{ assetId: string; hotspot?: string | null; fault?: boolean } | null>(null);
  const [approvingAs, setApprovingAs] = useState<string>(() => localStorage.getItem('vi_role') || '');
  const [alertsOn, setAlertsOn] = useState<boolean>(() => localStorage.getItem('vi_alerts') === '1');
  const [sendingKind, setSendingKind] = useState<MediaKind | null>(null);
  const [checkedSteps, setCheckedSteps] = useState<Record<string, boolean>>({});
  const [confirmedTickets, setConfirmedTickets] = useState<Record<number, 'confirmed' | 'dismissed'>>({});
  const [sentTickets, setSentTickets] = useState<Record<number, any>>({}); // the request each card created (live status card)
  const [confirmingTicketIdx, setConfirmingTicketIdx] = useState<number | null>(null);
  const [expandedVideoIdx, setExpandedVideoIdx] = useState<number | null>(null);
  const [liveVideo, setLiveVideo] = useState<any>(null); // a YouTube training clip found by Gemini Live (find_training_video)
  const [liveDoc, setLiveDoc] = useState<any>(null);
  const [openMore, setOpenMore] = useState<Record<number, boolean>>({}); // I-85 voice-first: long answers clamp to 3 lines
  const [openSteps, setOpenSteps] = useState<Record<number, boolean>>({}); // I-85: SOP checklist collapsed to one chip // I-83: request sent / report made by Gemini Live, pinned so it stays visible
  const [voiceFeedback, setVoiceFeedback] = useState<string | null>(null);
  const [visualError, setVisualError] = useState<string | null>(null);
  const [requestedVisualMode, setRequestedVisualMode] = useState<'none' | 'blueprint' | '3d'>('none');
  const [generatingVisual, setGeneratingVisual] = useState<'none' | 'blueprint' | '3d'>('none');
  const visualAnchorRef = useRef<HTMLDivElement | null>(null);
  const [liveBlueprintResult, setLiveBlueprintResult] = useState<{
    title: string;
    caption: string;
    image_url?: string;
    svg_markup?: string;
    reused_from_cache: boolean;
    sourceMsg?: ChatMessage;
  } | null>(null);
  const [live3DResult, setLive3DResult] = useState<{ scene: DynamicScene3D; reused_from_cache: boolean } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!showCaptureSheet || !user) return;
    api.getSamples().then((r) => setSamples(r.samples || [])).catch(() => setSamples([]));
  }, [showCaptureSheet, user]);
  const [sendError, setSendError] = useState<string | null>(null);
  useEffect(() => {
    setCheckedSteps({});
    setConfirmedTickets({});
    setSendError(null);
  }, [activeSessionId]);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const visibleMessages = messages.filter((m) => m.intent !== 'welcome');
  useEffect(() => {
    // a YouTube training clip just arrived: open it right away so it plays in the chat
    for (let i = visibleMessages.length - 1; i >= Math.max(0, visibleMessages.length - 2); i--) {
      if (visibleMessages[i]?.metadata?.training_video?.youtube_id) { setExpandedVideoIdx(i); break; }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleMessages.length]);
  // P7: full-screen Live mode opens whenever Live starts; "Chat" minimises it while Live keeps running
  const [liveModeOpen, setLiveModeOpen] = useState(true);
  const visibleMessagesRef = useRef(0);
  visibleMessagesRef.current = visibleMessages.length;
  const [liveCameraRequest, setLiveCameraRequest] = useState(0); // I-48: camera menu → Live turns the camera on
  const pendingLiveCamera = useRef(false);
  useEffect(() => {
    if (micActive) {
      // I-77: with a conversation on screen, keep it visible — Live runs as a bar and each voice exchange is added to the chat
      setLiveModeOpen(visibleMessagesRef.current === 0 || pendingLiveCamera.current);
      if (pendingLiveCamera.current) {
        pendingLiveCamera.current = false;
        setLiveCameraRequest((n) => n + 1);
      }
    } else {
      setLiveCameraRequest(0);
    }
  }, [micActive]);
  const startLiveCamera = () => {
    setShowCaptureSheet(false);
    if (micActive) {
      setLiveModeOpen(true);
      setLiveCameraRequest((n) => n + 1);
    } else {
      pendingLiveCamera.current = true;
      onToggleMic(); // start Live; the camera turns on as soon as Live mode opens
    }
  };
  // I-74: when a photo / clip / file is checked while Live is running, Vi (Live) is told the result so the conversation carries on
  const liveNoteRef = useRef<{ kind: string; from: number } | null>(null);
  useEffect(() => {
    const note = liveNoteRef.current;
    if (!note || !micActive || !liveSay) return;
    // the answer to THIS capture: the first assistant message after the worker's media message (not a Live chat line)
    const rest = messages.slice(note.from);
    const iMedia = rest.findIndex((m) => m.sender === 'user' && (m.metadata?.media_url || m.metadata?.photo_url));
    if (iMedia < 0) return;
    const answer = rest.slice(iMedia + 1).find((m) => m.sender === 'assistant');
    if (!answer) return;
    liveNoteRef.current = null;
    const kind = note.kind;
    const finding = (answer.text || '').replace(/\s+/g, ' ').slice(0, 600);
    liveSay(`[The worker just sent a ${kind === 'image' ? 'photo' : kind}. Vi's deep check of it is on their screen: "${finding}". Tell them the result briefly in their language, keep the safety-first line, and ask what they want to do next.]`);
  }, [messages, micActive, liveSay]);
  const inJourney = visibleMessages.length > 0 || uploadedPreview !== null || sending || (offline?.outbox.length ?? 0) > 0;

  // Sessions with at least 1 real turn, newest first
  const meaningfulSessions = chatSessions.filter(
    (s) => (s.messages || []).filter((m) => m.intent !== 'welcome').length > 0,
  );

  // Wire functional Android System Navigation Bar (< Back, ○ Home, □ Recents)
  useEffect(() => {
    const onNav = (ev: Event) => {
      const action = (ev as CustomEvent<string>).detail;
      if (action === 'home') {
        handleStartFresh();
      } else if (action === 'recents') {
        setShowCaptureSheet(false);
        setDrawerOpen(false);
        setDrawerView((v) => (v === 'history' ? 'none' : 'history'));
      } else if (action === 'back') {
        if (showCaptureSheet) setShowCaptureSheet(false);
        else if (drawerOpen) setDrawerOpen(false);
        else if (requestedVisualMode !== 'none') setRequestedVisualMode('none');
        else if (drawerView !== 'none') setDrawerView('none');
        else if (inJourney) handleStartFresh();
      }
    };
    window.addEventListener('saathi-android-nav', onNav);
    // In-app demo guide (W21–W22): each ▶ Run performs the real feature
    const onDemo = async (ev: Event) => {
      const a = (ev as CustomEvent<DemoAction>).detail;
      if (!a) return;
      if (a.type === 'persona' && a.persona) return void onLogin(`${a.persona.toLowerCase()}@vi.demo`, '');
      if (!user) return setLoginErr('Choose a persona first.');
      if (a.type === 'ask' && a.text) return void handleSend(a.text);
      if (a.type === 'offline') {
        setSimulatedOffline(!!a.on);
        return setVoiceFeedback(a.on ? 'Network off (simulated). Record or photograph something: it is saved on the phone.' : 'Network back on: saved captures are being sent to Vi.');
      }
      if (a.type === 'live') {
        if (!micActive) onToggleMic();
        if (a.say) setVoiceFeedback(`Say: “${a.say}”`);
        return;
      }
      if (a.type === 'sample' && a.sampleId) {
        const id = a.sampleId;
        return void sendSample({ id, label: id, videoUrl: /^(hero_)?d\d_|^hero_open/.test(id) ? id : undefined, is_document: id.startsWith('VSI-INV') }, a.text);
      }
      if (a.type === 'guide' && a.sopId) return setGuideOpen({ sopId: a.sopId });
      if (a.type === 'send') {
        for (let i = visibleMessages.length - 1; i >= 0; i--) {
          const pt = visibleMessages[i].metadata?.proposed_ticket;
          if (pt && !confirmedTickets[i] && !visibleMessages.slice(i + 1).some((x) => x.intent === 'request_logged')) return void handleConfirmProposedTicket(i, pt);
        }
        return setVoiceFeedback('There is no request to send yet: show Vi a hazard or a machine first.');
      }
      if (a.type === 'approve') {
        const mine = tickets.find((t) => t.raw_status === 'pending_approval');
        if (!mine) return setVoiceFeedback('No request is waiting for approval.');
        // Demo shortcut: decide as the Supervisor persona (the same as pressing Approve on the supervisor screen)
        await fetch(`/api/tickets/${encodeURIComponent(mine.ticket_id)}/decision`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Vi-Persona': 'APPROVER' },
          body: JSON.stringify({ decision: 'approve' }),
        }).catch(() => undefined);
        window.dispatchEvent(new Event('vi-refresh'));
        return;
      }
      if (a.type === 'report') return void openReport(a.report || (tickets.some((t) => ['approved', 'next_step', 'closed'].includes(t.raw_status || '')) ? 'wcr' : 'shift'), undefined);
      if (a.type === 'requests') return setDrawerView('tickets');
      if (a.type === 'open' && a.url) window.open(a.url, '_blank');
    };
    window.addEventListener('vi-demo', onDemo);
    // merge.md S4: Vi opens the SOP / machine card / past fixes while it keeps talking (sheets sit above Live mode)
    const onShow = (ev: Event) => {
      const sh = (ev as CustomEvent<{ what: string; sopId?: string; n?: number | null; assetId?: string }>).detail;
      if (!sh) return;
      if (sh.what === 'sop' && sh.sopId) setSopOpen({ sopId: sh.sopId, n: sh.n ?? undefined });
      else if (sh.what === 'machine' && sh.assetId) setMachineOpen({ assetId: sh.assetId });
      else if (sh.what === 'past_fixes') { setLiveModeOpen(false); setDrawerView('library'); }
      else if (sh.what === 'video' && (sh as any).youtube_id) { setLiveModeOpen(false); setDrawerView('none'); setLiveVideo(sh as any); }
      else if (sh.what === 'request' && (sh as any).request?.requestId) { setLiveModeOpen(false); setDrawerView('none'); setLiveDoc({ ...(sh as any).request, _doc: 'request' }); }
      else if (sh.what === 'report' && (sh as any).report?.reportId) { setLiveModeOpen(false); setDrawerView('none'); setLiveDoc({ ...(sh as any).report, _doc: 'report' }); }
    };
    window.addEventListener('vi-show', onShow);
    const onVoice = (ev: Event) => {
      const transcript = (ev as CustomEvent<string>).detail;
      if (transcript) handleSend(transcript);
    };
    const onVoiceAudio = async (ev: Event) => {
      const detail = (ev as CustomEvent<{ blob: Blob; caption?: string }>).detail;
      if (!detail?.blob || sending) return;
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setStoppedNotice(false);
      setPendingUserMsg(detail.caption?.trim() || '🎙️ Voice message');
      setSending(true);
      setDrawerView('none');
      try {
        await onSendVoiceAudio(detail.blob, ctrl.signal);
      } catch (err: any) {
        if (err?.name === 'AbortError') setStoppedNotice(true);
      else setSendError(/413|25 MB/.test(String(err?.message)) ? 'That file is too large (over 25 MB). Please send a shorter video.' : 'Vi could not answer just now. Please try again.');
      } finally {
        abortRef.current = null;
        setPendingUserMsg(null);
        setSending(false);
      }
    };
    window.addEventListener('saathi-voice-transcript', onVoice);
    window.addEventListener('saathi-voice-audio', onVoiceAudio);
    return () => {
      window.removeEventListener('saathi-android-nav', onNav);
      window.removeEventListener('vi-demo', onDemo);
      window.removeEventListener('vi-show', onShow);
      window.removeEventListener('saathi-voice-transcript', onVoice);
      window.removeEventListener('saathi-voice-audio', onVoiceAudio);
    };
  });

  const handleStartFresh = () => {
    setUploadedPreview(null);
    setRequestedVisualMode('none');
    setDrawerView('none');
    setDrawerOpen(false);
    onNewSession();
  };

  const handleResumeSession = (sid: string) => {
    setUploadedPreview(null);
    setRequestedVisualMode('none');
    setDrawerView('none');
    setDrawerOpen(false);
    onOpenSession(sid);
  };

  const handleStopGenerating = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setSending(false);
    setStoppedNotice(true);
  };

  const handleConfirmProposedTicket = async (msgIdx: number, proposed: any) => {
    setConfirmingTicketIdx(msgIdx);
    try {
      // Automatically attach every Level-1 checkbox step the worker completed in this chat!
      const msgSteps: string[] = visibleMessages[msgIdx]?.metadata?.sop?.steps || [];
      const doneSteps = msgSteps.filter((_, si) => checkedSteps[`${msgIdx}-${si}`]);
      const tk = await onConfirmTicket({ ...proposed, completed_steps: doneSteps });
      if (tk?.ticket_id) setSentTickets((p) => ({ ...p, [msgIdx]: tk }));
      setConfirmedTickets((p) => ({ ...p, [msgIdx]: 'confirmed' }));
      setVoiceFeedback(`Sent to ${String(proposed.queue_name || 'the approver').replace(/^[A-Z0-9-]+ · /, '')} for approval.`);
    } finally {
      setConfirmingTicketIdx(null);
    }
  };

  const handleSend = async (textOverride?: string, photoLabel = '', photoUrl = '') => {
    const txt = (textOverride ?? inputText).trim();
    if (!txt || sending) return;
    const low = txt.toLowerCase();
    setVoiceFeedback(null);
    setSendError(null);

    // Typed or spoken words never tick steps or send requests: only an explicit tap does (never-fake-evidence rule).
    // 3. Voice / Text Direct Visual Control (switch between Blueprint Sketch, 3D, or Close by voice!)
    const lastAssistantMsg = [...visibleMessages].reverse().find((m) => m.sender === 'assistant');
    if (lastAssistantMsg && /\b(hide|close)\b.*(3d|animation|sketch|blueprint)/.test(low)) {
      setInputText('');
      setRequestedVisualMode('none');
      return;
    }
    if (
      lastAssistantMsg &&
      lastAssistantMsg.metadata?.show_visual_actions !== false &&
      /\b(show|open|view|switch|make|generate|see)\b.*\b3d\b/.test(low) &&
      low.split(' ').length <= 10
    ) {
      setInputText('');
      await handleRequestLive3D(lastAssistantMsg);
      return;
    }
    if (
      lastAssistantMsg &&
      lastAssistantMsg.metadata?.show_visual_actions !== false &&
      /\b(show|open|view|make|generate|draw|sketch|animate)\b.*(animation|sketch|blueprint|diagram)/.test(low) &&
      low.split(' ').length <= 10
    ) {
      setInputText('');
      await handleRequestLiveBlueprint(lastAssistantMsg);
      return;
    }

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setStoppedNotice(false);
    setPendingUserMsg(txt);
    setSending(true);
    setInputText('');
    setShowCaptureSheet(false);
    setDrawerView('none');
    setRequestedVisualMode('none');

    try {
      await onSendMessage(txt, photoLabel, photoUrl, ctrl.signal);
    } catch (err: any) {
      if (err?.name === 'AbortError') setStoppedNotice(true);
      else setSendError(/413|25 MB/.test(String(err?.message)) ? 'That file is too large (over 25 MB). Please send a shorter video.' : 'Vi could not answer just now. Please try again.');
    } finally {
      abortRef.current = null;
      setPendingUserMsg(null);
      setSending(false);
    }
  };

  // One path for everything the worker shows Vi: camera photo / video / sound, or a file from the gallery.
  const sendMedia = async (file: File, question: string) => {
    if (sending) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setStoppedNotice(false);
    setSendError(null);
    const kind = kindOf(file.type || '');
    setUploadedPreview(null);
    setCameraMode(null);
    setShowCaptureSheet(false);
    setDrawerView('none');
    setRequestedVisualMode('none');
    setSendingKind(kind);
    setSending(true);
    try {
      if (micActive) liveNoteRef.current = { kind, from: messages.length }; // I-74: a capture sent while Live is on → tell Live the result
      await onUploadMedia(file, question, ctrl.signal);
      setInputText('');
    } catch (err: any) {
      if (err?.name === 'AbortError') setStoppedNotice(true);
      else setSendError(/413|25 MB/.test(String(err?.message)) ? 'That file is too large (over 25 MB). Please send a shorter video.' : 'Vi could not answer just now. Please try again.');
    } finally {
      abortRef.current = null;
      setSending(false);
      setSendingKind(null);
    }
  };

  const sendSample = async (sm: any, prompt?: string) => {
    if (sending) return;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setStoppedNotice(false);
    setSendError(null);
    setShowCaptureSheet(false);
    setDrawerView('none');
    setRequestedVisualMode('none');
    setSendingKind(sm.videoUrl ? 'video' : sm.is_document ? 'file' : 'photo');
    setSending(true);
    try {
      await onSendSample(sm.id, sm.label || sm.id, prompt ?? inputText.trim(), ctrl.signal);
      setInputText('');
    } catch (err: any) {
      if (err?.name === 'AbortError') setStoppedNotice(true);
      else setSendError('Vi could not check this sample just now. Please try again.');
    } finally {
      abortRef.current = null;
      setSending(false);
      setSendingKind(null);
    }
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await sendMedia(file, inputText.trim());
  };

  const handleRequestLiveBlueprint = async (msg: ChatMessage) => {
    setVisualError(null);
    setRequestedVisualMode('blueprint');
    setGeneratingVisual('blueprint');
    setTimeout(() => visualAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), 80);
    try {
      const vc = msg.metadata?.visual_context;
      const machineName = vc?.machine_name || msg.metadata?.detected_object || msg.metadata?.sop?.title || 'Industrial Equipment';
      const focusAction = vc?.target_label || 'Key Safety & Operating Controls';
      const res = await api.generateDynamicBlueprint({
        machine_name: machineName,
        focus_action: focusAction,
        context_summary: msg.text.slice(0, 420),
      });
      setLiveBlueprintResult({
        title: res.title,
        caption: res.caption,
        image_url: res.file_url || res.image_url,
        svg_markup: res.svg_markup,
        reused_from_cache: res.reused_from_cache,
        sourceMsg: msg,
      });
      setTimeout(() => visualAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), 120);
    } catch {
      setVisualError('Could not generate blueprint animation right now — please tap retry.');
    } finally {
      setGeneratingVisual('none');
    }
  };

  const handleRequestLive3D = async (msg: ChatMessage) => {
    setVisualError(null);
    setRequestedVisualMode('3d');
    setGeneratingVisual('3d');
    setTimeout(() => visualAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), 80);
    try {
      const vc = msg.metadata?.visual_context;
      const machineName = vc?.machine_name || msg.metadata?.detected_object || msg.metadata?.sop?.title || 'Industrial Equipment';
      const focusAction = vc?.target_label || 'Key Safety Controls';
      const res = await api.generateDynamic3D({
        machine_name: machineName,
        focus_action: focusAction,
        context_summary: msg.text.slice(0, 420),
      });
      setLive3DResult({ scene: res.scene, reused_from_cache: res.reused_from_cache });
      setTimeout(() => visualAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }), 120);
    } catch {
      setVisualError('Could not generate 3D assembly right now — please tap retry.');
    } finally {
      setGeneratingVisual('none');
    }
  };

  const openHandoverView = async () => {
    setDrawerView('handover');
    setDrawerOpen(false);
    try {
      const res = await api.getShiftHandovers();
      setHandovers(res.handovers || []);
    } catch {
      setHandovers([]);
    }
  };

  const handleSaveHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!handoverNote.trim() || savingHandover) return;
    setSavingHandover(true);
    try {
      const res = await api.createShiftHandover({
        from_shift: 'Shift A (Morning)',
        to_shift: 'Shift B (Afternoon)',
        summary: handoverNote.trim(),
        loto_tags: handoverLoto.trim(),
      });
      setHandovers((prev) => [res.handover, ...prev]);
      setHandoverNote('');
    } finally {
      setSavingHandover(false);
    }
  };

  const speakText = (text: string) => void speak(text); // Vi's own voice, any language (D26)

  // --- Clean Modern Login Screen ---
  if (!user) {
    return (
      <div className="h-full overflow-y-auto bg-gradient-to-b from-[#ffffff] via-[#f8fafc] to-[#eef2ff] px-6 py-4 flex flex-col">
        <div className="my-auto">
        <div className="text-center mb-4">
          <h2 className="vi-wordmark flex flex-col items-center leading-none">
            <img src="/vi-mark.svg" alt="Vi" className="h-20 w-auto" />
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#00A651] mt-2">Vedanta Intelligence</span>
          </h2>
          <p className="text-xs text-[#64748b] mt-1">Choose who you are today.</p>
        </div>

        <div className="mt-2 space-y-1.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#94a3b8] text-center mb-2">Choose a persona</div>
          {personas.map((p) => (
            <button
              key={p.user_id}
              onClick={() => {
                setUploadedPreview(null);
                setDrawerView('none');
                setRequestedVisualMode('none');
                onLogin(p.email, '').catch(() => setLoginErr('Could not open this persona. Please try again.'));
              }}
              className="w-full text-left px-3.5 py-2.5 rounded-2xl bg-white/85 backdrop-blur border border-[#e2e8f0] hover:border-[#4285f4] flex items-center justify-between transition cursor-pointer"
            >
              <div>
                <div className="text-xs font-bold text-[#0f172a]">{p.full_name}</div>
                <div className="text-[10px] text-[#64748b]">{p.job_title || p.site_name}</div>
              </div>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#e8f0fe] text-[#1a73e8]">{p.role === 'ground_worker' ? 'Worker' : p.role === 'shift_supervisor' ? 'Approver' : 'Head'}</span>
            </button>
          ))}
          {loginErr && <div className="text-xs text-[#ea4335] font-medium text-center pt-1">{loginErr}</div>}
        </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-gradient-to-b from-[#ffffff] via-[#f8fafc] to-[#eef2ff]/60 relative overflow-hidden">
      <input ref={galleryInputRef} type="file" accept="image/*,video/*,audio/*,application/pdf" className="vi-gallery-input hidden" onChange={handleFilePicked} />

      {/* Clean Top Glass Header: Left ☰ Hamburger | Center Title | Right + New Chat */}
      <div className="px-4 py-3 flex items-center justify-between gap-2 shrink-0 z-30">
        <button
          onClick={() => setDrawerOpen(true)}
          className="w-10 h-10 rounded-full bg-white/90 backdrop-blur border border-[#e2e8f0] flex items-center justify-center text-[#0f172a] shadow-2xs hover:bg-[#f1f5f9] transition cursor-pointer shrink-0"
          title="Menu & History"
        >
          <Menu className="w-4 h-4" />
        </button>

        <div className="flex items-center justify-center gap-2 flex-1 min-w-0">
          <div className="vi-wordmark flex flex-col items-center leading-none min-w-0">
            <img src="/vi-mark.svg" alt="Vi" className="h-7 w-auto" />
            <span className="text-[8px] font-bold uppercase tracking-[0.12em] text-[#00A651] mt-0.5 whitespace-nowrap">Vedanta Intelligence</span>
          </div>
        </div>

        <button
          onClick={handleStartFresh}
          className={`w-10 h-10 rounded-full bg-white/90 backdrop-blur border border-[#e2e8f0] flex items-center justify-center text-[#0f172a] shadow-2xs hover:border-[#4285f4] transition cursor-pointer shrink-0 ${
            inJourney || drawerView !== 'none' ? 'opacity-100' : 'opacity-40'
          }`}
          title="New conversation (this one is kept in All Conversations)"
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>

      {micActive && liveModeOpen && (
        <LiveMode caption={liveCaption} speaking={liveSpeaking} onEnd={onToggleMic} onMinimise={() => setLiveModeOpen(false)} cameraRequest={liveCameraRequest} turn={liveTurn} firstName={user?.full_name.split(' ')[0] || 'You'}
          onCapture={(k) => { setLiveModeOpen(false); if (k === 'upload') galleryInputRef.current?.click(); else setCameraMode(k); }} />
      )}
      {micActive && !liveModeOpen && (
        <button onClick={() => setLiveModeOpen(true)} className="vi-live-pill mx-4 mb-1 px-3 py-1.5 rounded-full bg-[#e8f0fe] border border-[#bfdbfe] text-[#1a56db] text-[11px] font-bold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer">
          <span className="w-2 h-2 rounded-full bg-[#d93025] animate-pulse" /> Live is on · tap to open Live mode
        </button>
      )}
      <OfflineStrip o={offline} onOpenPack={() => { setDrawerView('offline'); setDrawerOpen(false); }} />
      <UrgentAlert user={user} tickets={tickets} onOpen={() => { setDrawerView('tickets'); setDrawerOpen(false); }} />
      {liveVideo && (
        <div className="vi-live-video mx-3 mb-2 p-2.5 rounded-2xl bg-white border border-[#d2e3fc] shadow-sm space-y-1.5 shrink-0" data-video={liveVideo.youtube_id}>
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#0f172a] truncate">{liveVideo.title}</div>
              <div className="text-[9.5px] text-[#64748b]">{liveVideo.source}{liveVideo.duration ? ` • ${liveVideo.duration}` : ''}</div>
            </div>
            <button onClick={() => setLiveVideo(null)} className="px-2.5 py-1 rounded-full bg-[#f1f5f9] text-[#475569] text-[10px] font-bold cursor-pointer shrink-0">Close</button>
          </div>
          {liveVideo.searched_query && <div className="vi-yt-search text-[10.5px] font-semibold text-[#1a73e8]">🔎 Searched YouTube for: “{liveVideo.searched_query}”</div>}
          <div className="relative w-full overflow-hidden rounded-lg bg-black" style={{ paddingTop: '56.25%' }}>
            <iframe
              className="vi-youtube absolute inset-0 w-full h-full"
              src={`https://www.youtube-nocookie.com/embed/${liveVideo.youtube_id}?start=${liveVideo.start || 0}${liveVideo.end ? `&end=${liveVideo.end}` : ''}&rel=0&modestbranding=1&playsinline=1`}
              title={liveVideo.title}
              allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
            />
          </div>
          <a href={`https://www.youtube.com/watch?v=${liveVideo.youtube_id}${liveVideo.start ? `&t=${liveVideo.start}s` : ''}`} target="_blank" rel="noopener noreferrer" className="vi-yt-open inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ff0000] text-white text-[10px] font-bold">▶ Open in YouTube ↗</a>
          {liveVideo.note && <div className="text-[9.5px] text-[#64748b]">{liveVideo.note}</div>}
        </div>
      )}
      {liveDoc && liveDoc._doc === 'request' && (() => {
        const t = tickets.find((x) => x.ticket_id === liveDoc.requestId);
        const st = t?.raw_status || liveDoc.status || 'pending_approval';
        const ok = st === 'approved' || st === 'next_step' || st === 'closed';
        const rej = st === 'rejected';
        const to = String(t?.approver || liveDoc.approver || 'the approver').replace(/^[A-Z0-9-]+ · /, '');
        return (
          <div className="vi-request-sent vi-live-doc mx-3 mb-2 p-3 rounded-2xl bg-[#ecfdf3] border border-[#86efac] space-y-1 shrink-0" data-ticket={liveDoc.requestId} data-status={st}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#15803d]">✓ {liveDoc.actionType === 'hazard_report' ? 'Incident report sent' : 'Request sent'}</span>
              <button onClick={() => setLiveDoc(null)} className="px-2.5 py-1 rounded-full bg-white text-[#475569] text-[10px] font-bold cursor-pointer shrink-0">Close</button>
            </div>
            <div className="text-[12px] font-bold text-[#0f172a]">{liveDoc.requestId} · {liveDoc.title}</div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] text-[#334155]">Goes to: {to}</span>
              <span className={`vi-request-status text-[10.5px] font-extrabold px-2.5 py-1 rounded-full ${ok ? 'bg-[#16a34a] text-white' : rej ? 'bg-[#dc2626] text-white' : 'bg-[#fef3c7] text-[#92400e]'}`}>
                {ok ? '✓ Approved' : rej ? 'Rejected' : 'Waiting for approval'}
              </span>
            </div>
          </div>
        );
      })()}
      {liveDoc && liveDoc._doc === 'report' && (
        <div className="vi-live-doc mx-3 mb-2 p-3 rounded-2xl bg-white border border-[#d2e3fc] shadow-sm flex items-center justify-between gap-2 shrink-0" data-report={liveDoc.reportId}>
          <div className="min-w-0">
            <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#1a73e8]">📄 {liveDoc.kind || 'Report'} ready</div>
            <div className="text-[12px] font-bold text-[#0f172a] truncate">{liveDoc.reportId}</div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <a href={`/api/reports/${encodeURIComponent(liveDoc.reportId)}.html`} target="_blank" rel="noopener noreferrer" className="px-2.5 py-1 rounded-full bg-[#1a73e8] text-white text-[10px] font-bold">Open</a>
            <button onClick={() => setLiveDoc(null)} className="px-2.5 py-1 rounded-full bg-[#f1f5f9] text-[#475569] text-[10px] font-bold cursor-pointer">Close</button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className={`flex-1 overflow-y-auto px-4 flex flex-col relative z-10 ${drawerView === 'none' ? 'pb-24' : 'pb-4'}`}>
        {drawerView === 'tickets' ? (
          <div className="space-y-2.5 pt-1 flow-card">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-[#0f172a]">{isApprover ? 'Requests to decide' : 'My requests'}</div>
              <button onClick={() => setDrawerView('none')} className="text-xs font-semibold text-[#4285f4] cursor-pointer">Back</button>
            </div>
            {isApprover && (
              <div className="flex items-center gap-2 text-[11px]">
                <label className="flex items-center gap-1.5 flex-1 min-w-0">
                  <span className="text-[#64748b] shrink-0">Approving as</span>
                  <select
                    value={approvingAs}
                    onChange={(e) => { setApprovingAs(e.target.value); localStorage.setItem('vi_role', e.target.value); }}
                    className="vi-approving-as flex-1 min-w-0 rounded-full border border-[#e2e8f0] bg-white px-2 py-1 text-[11px] font-semibold"
                  >
                    <option value="">Any approver (demo console)</option>
                    {Array.from(new Set(tickets.map((t) => t.approver).filter(Boolean))).map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                </label>
                <button
                  onClick={() => {
                    const next = !alertsOn;
                    setAlertsOn(next);
                    localStorage.setItem('vi_alerts', next ? '1' : '0');
                    if (next && 'Notification' in window && Notification.permission === 'default') void Notification.requestPermission();
                  }}
                  className={`vi-alerts shrink-0 px-2.5 py-1 rounded-full text-[10.5px] font-bold cursor-pointer ${alertsOn ? 'bg-[#e8f0fe] text-[#1a73e8]' : 'bg-[#f1f5f9] text-[#64748b]'}`}
                  title="Sound and browser notification when a new request arrives"
                >
                  🔔 {alertsOn ? 'Alerts on' : 'Alerts off'}
                </button>
              </div>
            )}
            {isApprover && (
              <div className="vi-kpis grid grid-cols-4 gap-1.5">
                {[
                  ['Waiting', tickets.filter((t) => t.raw_status === 'pending_approval').length],
                  ['Approved', tickets.filter((t) => t.raw_status === 'approved' || t.raw_status === 'next_step').length],
                  ['Done', tickets.filter((t) => t.raw_status === 'closed').length],
                  ['High', tickets.filter((t) => t.severity === 'HIGH').length],
                ].map(([label, n]) => (
                  <div key={label as string} className="bg-white/95 border border-[#e2e8f0] rounded-2xl py-2 text-center">
                    <div className="text-base font-extrabold text-[#0f172a]">{n}</div>
                    <div className="text-[10px] font-semibold text-[#64748b]">{label}</div>
                  </div>
                ))}
              </div>
            )}
            <button
              onClick={() => openReport('shift')}
              disabled={ticketBusy === 'shift'}
              className="vi-shift-report w-full py-2 rounded-2xl bg-[#e8f0fe] text-[#1a73e8] text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              {ticketBusy === 'shift' ? 'Writing the shift report…' : 'Shift report'}
            </button>
            {isApprover && <MisPanel compact />}
            {ticketNote && <div className="text-[11px] font-semibold text-[#188038] bg-[#e6f4ea] rounded-xl px-3 py-1.5">{ticketNote}</div>}
            {tickets.length === 0 && <div className="text-xs text-[#64748b] text-center py-6">No requests yet.</div>}
            {tickets.map((t) => {
              const st = t.raw_status || '';
              const approved = st === 'approved' || st === 'next_step';
              const tone = st === 'pending_approval' ? 'bg-[#fef3c7] text-[#92400e]' : approved ? 'bg-[#e6f4ea] text-[#188038]' : st === 'rejected' ? 'bg-[#fce8e6] text-[#d93025]' : 'bg-[#e2e8f0] text-[#334155]';
              const busy = ticketBusy === t.ticket_id;
              return (
                <div key={t.ticket_id} data-ticket={t.ticket_id} data-status={st} className="vi-ticket bg-white/95 backdrop-blur border border-[#e2e8f0] rounded-2xl p-3.5 shadow-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#4285f4]">{t.ticket_id} · {t.severity}</span>
                    <span className={`vi-ticket-status text-[10px] font-bold px-2 py-0.5 rounded-full ${tone}`}>{t.status}</span>
                  </div>
                  <div className="text-xs font-bold text-[#0f172a]">{t.title}</div>
                  <div className="text-[11px] text-[#475569] leading-snug">{t.summary}</div>
                  <div className="text-[10.5px] text-[#64748b]">
                    From {t.reporter_name} · Approver: {t.approver || 'Supervisor'}
                    {t.decided_by ? ` · Decided by ${t.decided_by}` : ''}
                    {approved && t.done_label ? ` · ${t.done_label}` : ''}
                  </div>
                  <div className="vi-stepper flex items-center gap-1 text-[9.5px] font-semibold text-[#64748b]">
                    {[
                      ['Sent', true],
                      [st === 'rejected' ? 'Rejected' : 'Approved', st !== 'pending_approval'],
                      [t.done_label || 'Next step', st === 'next_step' || st === 'closed'],
                      ['Done', st === 'closed'],
                    ].map(([label, on], i) => (
                      <React.Fragment key={i}>
                        {i > 0 && <span className={`flex-1 h-0.5 ${on ? 'bg-[#188038]' : 'bg-[#e2e8f0]'}`} />}
                        <span className={`px-1.5 py-0.5 rounded-full ${on ? (label === 'Rejected' ? 'bg-[#fce8e6] text-[#d93025]' : 'bg-[#e6f4ea] text-[#188038]') : 'bg-[#f1f5f9]'}`}>{label as string}</span>
                      </React.Fragment>
                    ))}
                  </div>
                  {t.closure?.fix && <div className="text-[11px] text-[#188038] font-semibold">Fixed: {t.closure.fix}</div>}
                  {isApprover && st === 'pending_approval' && (
                    <div className="flex gap-2 pt-1">
                      <button disabled={busy} onClick={() => runTicketAction(t.ticket_id, async () => { await api.decideTicket(t.ticket_id, 'approve', approvingAs); return `${t.ticket_id} approved.`; })} className="vi-approve flex-1 py-2 rounded-xl bg-[#188038] text-white text-xs font-bold disabled:opacity-50 cursor-pointer">Approve</button>
                      <button disabled={busy} onClick={() => runTicketAction(t.ticket_id, async () => { await api.decideTicket(t.ticket_id, 'reject', approvingAs); return `${t.ticket_id} rejected.`; })} className="vi-reject flex-1 py-2 rounded-xl bg-white border border-[#d93025] text-[#d93025] text-xs font-bold disabled:opacity-50 cursor-pointer">Reject</button>
                    </div>
                  )}
                  {approved && (isApprover || t.user_id === user.user_id || !t.user_id) && (
                    <div className="flex gap-2 pt-1">
                      <input
                        value={closeFix[t.ticket_id] || ''}
                        onChange={(e) => setCloseFix((p) => ({ ...p, [t.ticket_id]: e.target.value }))}
                        placeholder="What fixed it?"
                        dir="auto"
                        className="vi-fix-input flex-1 min-w-0 rounded-xl bg-[#f8fafc] border border-[#e2e8f0] px-3 py-2 text-[11px] focus:outline-none focus:border-[#4285f4]"
                      />
                      <button
                        disabled={busy || (closeFix[t.ticket_id] || '').trim().length < 5}
                        onClick={() => runTicketAction(t.ticket_id, async () => { await api.closeTicket(t.ticket_id, (closeFix[t.ticket_id] || '').trim()); return `${t.ticket_id} closed. The fix is saved for next time.`; })}
                        className="vi-close px-3 py-2 rounded-xl bg-[#188038] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                      >
                        Job done
                      </button>
                    </div>
                  )}
                  <div className="flex gap-3 pt-0.5">
                    {(approved || st === 'closed') && (
                      <button disabled={busy} onClick={() => openReport('wcr', t.ticket_id)} className="vi-wcr inline-flex items-center gap-1 text-[11px] font-semibold text-[#4285f4] cursor-pointer">
                        <FileText className="w-3 h-3" /> Completion report
                      </button>
                    )}
                    {['hazard_report', 'stop_work', 'ground_support_request', 'sick_wagon_request'].includes(t.ticket_type) && (
                    <button disabled={busy} onClick={() => openReport('incident', t.ticket_id)} className="vi-incident inline-flex items-center gap-1 text-[11px] font-semibold text-[#4285f4] cursor-pointer">
                      <FileText className="w-3 h-3" /> Incident report
                    </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : drawerView === 'journey' ? (
          <div className="vi-my-day -mx-4 h-full">
            <div className="px-4 pt-1 pb-1 flex justify-end"><button onClick={() => setDrawerView('none')} className="text-xs font-semibold text-[#4285f4] cursor-pointer">Back</button></div>
            <DemoGuide compact onlyJourney={`J-${user.user_id}`} />
          </div>
        ) : drawerView === 'offline' ? (
          <FieldPackView o={offline} onBack={() => setDrawerView('none')} />
        ) : drawerView === 'library' ? (
          <PastFixLibrary onBack={() => setDrawerView('none')} />
        ) : drawerView === 'handover' ? (
          /* ===== MULTI-SHIFT MEMORY BANK & HANDOVER (INSPIRED BY CONVEYOR AGENT GOLDEN DEMO) ===== */
          <div className="space-y-3 pt-1 flow-card pb-6">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-[#0f172a]">Shift Handover Memory</div>
                <div className="text-[10px] text-[#64748b]">Carries LOTO tags & hazards across shifts</div>
              </div>
              <button onClick={() => setDrawerView('none')} className="text-xs font-semibold text-[#4285f4] cursor-pointer">Back</button>
            </div>

            <form onSubmit={handleSaveHandover} className="bg-white/95 border border-[#e2e8f0] rounded-3xl p-3.5 shadow-xs space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#1a73e8]">Log Outgoing Shift Note</div>
              <textarea
                rows={2}
                value={handoverNote}
                onChange={(e) => setHandoverNote(e.target.value)}
                placeholder="Summarize equipment status, open hazards, or pending workshop work..."
                className="w-full rounded-2xl bg-[#f8fafc] border border-[#e2e8f0] px-3 py-2 text-xs focus:outline-none focus:border-[#4285f4]"
              />
              <input
                type="text"
                value={handoverLoto}
                onChange={(e) => setHandoverLoto(e.target.value)}
                placeholder="LOTO Tag Status"
                className="w-full rounded-2xl bg-[#f8fafc] border border-[#e2e8f0] px-3 py-1.5 text-[11px] focus:outline-none focus:border-[#4285f4]"
              />
              <button
                type="submit"
                disabled={savingHandover || !handoverNote.trim()}
                className="w-full py-2 rounded-2xl bg-[#005298] hover:bg-[#00427a] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {savingHandover ? 'Saving...' : 'Save to Multi-Shift Memory'}
              </button>
            </form>

            <div className="space-y-2">
              {handovers.map((h) => (
                <div key={h.handover_id} className="bg-white/95 border border-[#e2e8f0] rounded-2xl p-3 shadow-2xs space-y-1">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="font-bold text-[#1a73e8]">{h.from_shift} → {h.to_shift}</span>
                    <span className="px-2 py-0.5 rounded-full bg-[#fef3c7] text-[#92400e] font-bold">{h.loto_tags}</span>
                  </div>
                  <div className="text-[11.5px] text-[#0f172a] leading-snug">{h.summary}</div>
                  <div className="text-[10px] text-[#64748b]">By {h.author_name} • {h.site_id}</div>
                </div>
              ))}
            </div>
          </div>
        ) : drawerView === 'profile' ? (
          /* ===== ACTIVE DIRECTORY / EMPLOYEE DIRECTORY PROFILE VIEW (DEMO DATA) ===== */
          <div className="space-y-3 pt-1 flow-card pb-6">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-[#0f172a]">My profile</div>
                <div className="text-[10px] text-[#64748b]">{directoryProfile?.directory_source || 'Demo persona (simulated directory)'}</div>
              </div>
              <button onClick={() => setDrawerView('none')} className="text-xs font-semibold text-[#4285f4] cursor-pointer">Back</button>
            </div>

            <div className="bg-white/95 border border-[#e2e8f0] rounded-3xl p-4 shadow-xs space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#4285f4] via-[#a142f4] to-[#34a853] text-white flex items-center justify-center font-extrabold text-base shadow-sm shrink-0">
                  {user.full_name.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#0f172a] truncate">{directoryProfile?.full_name || user.full_name}</div>
                  <div className="text-[11px] font-semibold text-[#1a73e8]">{directoryProfile?.job_title || user.role}</div>
                  <div className="text-[10px] text-[#64748b]">ID: {directoryProfile?.employee_id || user.user_id}</div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 pt-2 border-t border-[#f1f5f9] text-[11px]">
                <div className="flex items-start gap-2">
                  <Building2 className="w-3.5 h-3.5 text-[#64748b] mt-0.5 shrink-0" />
                  <div>
                    <div className="text-[10px] text-[#94a3b8] uppercase font-bold">Department & Site</div>
                    <div className="font-semibold text-[#0f172a]">{directoryProfile?.department || 'Operations'}</div>
                    <div className="text-[#475569]">{directoryProfile?.site_name || user.site_name} • {directoryProfile?.shift_schedule}</div>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <UserCheck className="w-3.5 h-3.5 text-[#34a853] mt-0.5 shrink-0" />
                  <div>
                    <div className="text-[10px] text-[#94a3b8] uppercase font-bold">Reporting Manager</div>
                    <div className="font-semibold text-[#0f172a]">{directoryProfile?.manager_name}</div>
                    <div className="text-[#475569]">{directoryProfile?.manager_title}</div>
                    <div className="text-[#1a73e8] text-[10.5px]">{directoryProfile?.manager_email}</div>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <Mail className="w-3.5 h-3.5 text-[#4285f4] mt-0.5 shrink-0" />
                  <div>
                    <div className="text-[10px] text-[#94a3b8] uppercase font-bold">Sign-in ID</div>
                    <div className="font-semibold text-[#0f172a]">{directoryProfile?.ad_upn || user.email}</div>
                  </div>
                </div>

                <div className="flex items-start gap-2">
                  <Phone className="w-3.5 h-3.5 text-[#ea4335] mt-0.5 shrink-0" />
                  <div>
                    <div className="text-[10px] text-[#94a3b8] uppercase font-bold">Phone & Emergency Desk</div>
                    <div className="font-semibold text-[#0f172a]">{directoryProfile?.phone}</div>
                    <div className="text-[#475569] text-[10.5px]">{directoryProfile?.emergency_contact}</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-white/95 border border-[#e2e8f0] rounded-3xl p-3.5 shadow-xs space-y-2.5">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#94a3b8] flex items-center gap-1 mb-1.5">
                  <Shield className="w-3 h-3 text-[#4285f4]" /> Groups
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(directoryProfile?.ad_groups || user.sso_groups || []).map((g) => (
                    <span key={g} className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#f1f5f9] text-[#334155]">
                      {g}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-2 border-t border-[#f1f5f9]">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#94a3b8] flex items-center gap-1 mb-1.5">
                  <BadgeCheck className="w-3 h-3 text-[#34a853]" /> Safety Certifications
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(directoryProfile?.certifications || user.certifications || []).map((c) => (
                    <span key={c} className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#e6f4ea] text-[#188038]">
                      {c}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : drawerView === 'history' ? (
          /* ===== CLEAN CHAT HEADING CARDS + DELETE OPTION ===== */
          <div className="space-y-2 pt-1 flow-card">
            <div className="flex items-center justify-between">
              <div className="text-sm font-bold text-[#0f172a]">Conversations</div>
              <button
                onClick={handleStartFresh}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#005298] hover:bg-[#00427a] text-white text-[11px] font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> New
              </button>
            </div>

            {meaningfulSessions.length === 0 ? (
              <div className="bg-white/90 border border-[#e2e8f0] rounded-3xl p-6 text-center space-y-2 mt-4">
                <MessageSquare className="w-7 h-7 text-[#94a3b8] mx-auto" />
                <div className="text-xs font-bold text-[#0f172a]">No past conversations yet</div>
                <div className="text-[11px] text-[#64748b]">Start speaking or type below to begin.</div>
              </div>
            ) : (
              meaningfulSessions.map((sess) => {
                const meta = deriveSessionMeta(sess);
                const isActive = sess.session_id === activeSessionId && visibleMessages.length > 0;
                return (
                  <div
                    key={sess.session_id}
                    onClick={() => handleResumeSession(sess.session_id)}
                    className={`w-full rounded-2xl px-3.5 py-3 border flex items-center justify-between gap-2 transition cursor-pointer group ${
                      isActive
                        ? 'bg-[#f0f6ff] border-[#4285f4] shadow-2xs'
                        : 'bg-white/95 border-[#e2e8f0] hover:border-[#4285f4]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <MessageSquare className="w-4 h-4 text-[#4285f4] shrink-0" />
                      <div className="text-xs font-bold text-[#0f172a] truncate">{meta.title}</div>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSession(sess.session_id);
                      }}
                      className="w-7 h-7 rounded-full flex items-center justify-center text-[#94a3b8] hover:text-[#ea4335] hover:bg-[#fce8e6] transition cursor-pointer shrink-0"
                      title="Delete conversation"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>
        ) : !inJourney ? (
          /* ===== EMPTY PURE VOICE-FIRST LANDING PAGE (GREETING TOP + CAMERA HERO BOTTOM; ORB FLOATS DEAD-CENTER) ===== */
          <div className="flex-1 flex flex-col items-center justify-between pt-4 pb-2 text-center">
            <div className="space-y-1.5">
              <h1 className="text-2xl font-bold tracking-tight text-[#0f172a] mt-3">
                Hi {user.full_name.split(' ')[0]}
              </h1>
              <p className="text-xs text-[#64748b]">Speak naturally or show me what you're looking at</p>
            </div>

            {/* Center Siri / Gemini Voice Orb with Expanding Voice Waves (Mic NEVER rotates!) */}
            <div className="relative flex flex-col items-center my-2">
              <div className="relative flex items-center justify-center w-36 h-36">
                {micActive && (
                  <>
                    <span className="voice-wave-ring" />
                    <span className="voice-wave-ring delay-1" />
                    <span className="voice-wave-ring delay-2" />
                  </>
                )}
                <button
                  onClick={onToggleMic}
                  className={`liquid-orb w-32 h-32 flex items-center justify-center text-white cursor-pointer z-10 ${
                    micActive ? 'listening' : 'hover:scale-105'
                  }`}
                  title={micActive ? 'End live voice' : 'Tap to speak'}
                >
                  {micActive ? (
                    <div className="flex items-center gap-1.5 h-10">
                      <span className="voice-eq-bar h-5" style={{ animationDelay: '0s' }} />
                      <span className="voice-eq-bar h-9" style={{ animationDelay: '0.15s' }} />
                      <span className="voice-eq-bar h-11" style={{ animationDelay: '0.3s' }} />
                      <span className="voice-eq-bar h-8" style={{ animationDelay: '0.45s' }} />
                      <span className="voice-eq-bar h-5" style={{ animationDelay: '0.6s' }} />
                    </div>
                  ) : (
                    <Mic className="w-11 h-11 drop-shadow" />
                  )}
                </button>
              </div>
              <div className="mt-4 text-xs font-bold text-[#0f172a]">
                {micActive ? 'Live. Speak naturally · tap to end' : 'Tap Orb to Speak'}
              </div>
              {micActive && liveCaption ? (
                <div className="mt-2 px-3.5 py-2 rounded-2xl bg-white/95 border border-[#bfdbfe] text-xs font-semibold text-[#003d73] shadow-xs max-w-[290px]">
                  “{liveCaption}”
                </div>
              ) : (
                <div className="vi-home-hint text-[11px] text-[#64748b] mt-0.5 text-center max-w-[280px]">Speak in any Indian language, or tap 📷 below to show Vi a machine, a sound or a hazard</div>
              )}
            </div>

          </div>
        ) : (
          /* ===== PROGRESSIVE CONVERSATION JOURNEY (TEXT & STEPS FIRST -> 3D / ANIMATION ON DEMAND) ===== */
          <div className="space-y-3 pt-1">
            {uploadedPreview && (
              <div className="bg-white/95 backdrop-blur border border-[#e2e8f0] rounded-2xl p-2.5 flex items-center gap-3 shadow-xs flow-card">
                {uploadedPreview.isVideo ? (
                  <video src={uploadedPreview.url} controls muted className="w-20 h-14 rounded-xl object-cover bg-black shrink-0" />
                ) : (
                  <img src={uploadedPreview.url} alt="Field capture" className="w-14 h-14 rounded-xl object-cover shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-[#0f172a] truncate">{uploadedPreview.name}</div>
                  <div className="text-[10.5px] text-[#64748b]">{uploadedPreview.isVideo ? 'Video attached' : 'Photo attached'}</div>
                </div>
              </div>
            )}

            {visibleMessages.map((m, idx) => (
              <div
                key={idx}
                className={`flow-card rounded-3xl p-3.5 text-xs leading-relaxed ${
                  m.sender === 'user'
                    ? 'vi-user-bubble bg-[#e8f0fe] text-[#0f172a] border border-[#d2e3fc] ml-8 shadow-2xs'
                    : 'bg-white/95 backdrop-blur border border-[#e2e8f0] text-[#0f172a] shadow-sm'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5 text-[10px] font-bold opacity-70">
                  <span className="flex items-center gap-1.5">
                    {m.sender === 'user' ? user.full_name.split(' ')[0] : 'Vi'}{m.language && m.language !== 'Live voice' ? ` • ${m.language}` : ''}{m.metadata?.live ? ' · Live' : ''}
                    {m.metadata?.capture?.offline && (
                      <span className="vi-captured-offline px-1.5 py-0.5 rounded-full bg-[#fef7e0] text-[#8a4b00] font-bold opacity-100">
                        {m.sender === 'user'
                          ? `Captured offline ${m.metadata.capture.captured_at ? new Date(m.metadata.capture.captured_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}`
                          : `Checked ${new Date(m.metadata.capture.analysed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · after reconnect`}
                      </span>
                    )}
                    {m.sender === 'assistant' && m.metadata?.grounding === 'sop' && (
                      <span className="vi-grounding px-1.5 py-0.5 rounded-full bg-[#e6f4ea] text-[#188038] font-bold opacity-100">✓ Vedanta SOP</span>
                    )}
                    {m.sender === 'assistant' && m.metadata?.grounding === 'advisory' && (
                      <span className="vi-grounding px-1.5 py-0.5 rounded-full bg-[#fef7e0] text-[#b06000] font-bold">Advisory · not from a Vedanta SOP</span>
                    )}
                  </span>
                  {m.sender === 'assistant' && (
                    <button onClick={() => speakText(m.text)} className="hover:text-[#4285f4] cursor-pointer" title="Listen">
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                  {/* Active Safety Gate Banner (Blocks Work Until All Containment Steps Checked — Inspired by Connected Worker Demo 1747) */}
                  {m.sender === 'assistant' && m.metadata?.safety_gate_blocked && (() => {
                    const steps: string[] = m.metadata?.sop?.steps || [];
                    const gateCleared = steps.length > 0 && steps.every((_, si) => checkedSteps[`${idx}-${si}`]);
                    return (
                      <div
                        className={`mb-2.5 px-3 py-2 rounded-2xl text-[10.5px] font-extrabold flex items-center justify-between gap-2 ${
                          gateCleared
                            ? 'bg-[#dcfce7] text-[#166534] border border-[#86efac]'
                            : 'bg-[#fef2f2] text-[#b91c1c] border border-[#fca5a5]'
                        }`}
                      >
                        <span>
                          {gateCleared ? 'All steps ticked by the worker' : 'Hazard: stop and follow the steps below'}
                        </span>
                        <span className="text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded-full bg-white/70">
                          {gateCleared ? 'TICKED' : 'STOP'}
                        </span>
                      </div>
                    );
                  })()}

                  {m.sender === 'assistant' && m.metadata?.condition && m.metadata?.scope !== 'out_of_scope' && (
                    <div className="vi-condition mb-1.5 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9.5px] font-extrabold uppercase tracking-wide ${
                          m.metadata.condition === 'unsafe'
                            ? 'bg-[#fce8e6] text-[#d93025]'
                            : m.metadata.condition === 'fault'
                              ? 'bg-[#fef7e0] text-[#b06000]'
                              : m.metadata.condition === 'normal'
                                ? 'bg-[#e6f4ea] text-[#188038]'
                                : 'bg-[#f1f5f9] text-[#475569]'
                        }`}
                      >
                        {m.metadata.invoice
                          ? m.metadata.condition === 'normal' ? 'Approve' : 'Hold'
                          : { unsafe: 'Stop · unsafe', fault: 'Fault', normal: 'Normal', uncertain: 'Need better evidence' }[m.metadata.condition as string] || m.metadata.condition}
                      </span>
                      {m.metadata.detected_object && <span className="text-[10px] font-semibold text-[#334155]">{m.metadata.detected_object}</span>}
                      {Array.isArray(m.metadata.identified_by) && m.metadata.identified_by.length > 0 && (
                        <span className="vi-identified px-2 py-0.5 rounded-full bg-[#e8f0fe] text-[#1a73e8] text-[9.5px] font-semibold">
                          🔍 identified by {String(m.metadata.identified_by[0]).slice(0, 48)}
                        </span>
                      )}
                    </div>
                  )}

                  {m.sender === 'assistant' && (m.text || '').length > 220 && !openMore[idx] ? (
                    <div className="vi-clamped">
                      <div style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        <FormattedMessage text={m.text} isUser={false} />
                      </div>
                      <button onClick={() => setOpenMore((p) => ({ ...p, [idx]: true }))} className="vi-more mt-0.5 text-[10.5px] font-bold text-[#1a73e8] cursor-pointer">More ▾</button>
                    </div>
                  ) : (
                    <FormattedMessage text={m.text} isUser={m.sender === 'user'} />
                  )}

                  {/* Second phase of a deep check: what Vi saw / heard and next steps (arrives a few seconds later) */}
                  {m.sender === 'assistant' && m.metadata?.details_id && !m.metadata?.details_ready && !m.metadata?.invoice && (
                    <div className="vi-details-pending mt-2 text-[10.5px] text-[#64748b] flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#1a73e8] animate-ping" /> Adding what I saw and heard, steps and past fixes…
                    </div>
                  )}
                  {m.sender === 'assistant' && ((m.metadata?.seen || []).length > 0 || (m.metadata?.heard || []).length > 0 || (m.metadata?.steps || []).length > 0) && (
                    <div className="vi-details mt-2 rounded-2xl bg-[#f8fafc] border border-[#e2e8f0] px-3 py-2">
                      <button onClick={() => setOpenDetails((p) => ({ ...p, [idx]: !p[idx] }))} className="w-full text-left text-[10.5px] font-bold text-[#005298] cursor-pointer">
                        {openDetails[idx] ? '▾' : '▸'} What I saw and heard{(m.metadata?.steps || []).length ? ' · next steps' : ''}
                      </button>
                      {openDetails[idx] && (
                        <div className="mt-1.5 space-y-1 text-[11px] text-[#334155]">
                          {(m.metadata?.seen || []).map((x: string, i: number) => <div key={`s${i}`}>👁 {x}</div>)}
                          {(m.metadata?.heard || []).map((x: string, i: number) => <div key={`h${i}`}>👂 {x}</div>)}
                          {(m.metadata?.steps || []).map((x: string, i: number) => <div key={`t${i}`}>→ {x}</div>)}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Invoice check (D5): the rules decide; the table shows each check */}
                  {m.sender === 'assistant' && m.metadata?.invoice && (
                    <div className="vi-invoice mt-2.5 rounded-2xl border border-[#e2e8f0] overflow-hidden">
                      <div className="px-3 py-2 bg-[#f8fafc] text-[10.5px] text-[#334155]">
                        <b>{m.metadata.invoice.extracted?.invoiceNo || 'Invoice'}</b>
                        {m.metadata.invoice.extracted?.vendorName ? ` · ${m.metadata.invoice.extracted.vendorName}` : ''}
                        {m.metadata.invoice.poNo ? ` · PO ${m.metadata.invoice.poNo}` : ''}
                        {m.metadata.invoice.extracted?.totalInr ? ` · ₹${Number(m.metadata.invoice.extracted.totalInr).toLocaleString('en-IN')}` : ''}
                      </div>
                      <table className="w-full text-[10.5px]">
                        <thead>
                          <tr className="text-[#64748b] text-left"><th className="px-3 py-1 font-semibold">Check</th><th className="px-2 py-1 font-semibold">Found</th><th className="px-2 py-1 font-semibold">Expected</th></tr>
                        </thead>
                        <tbody>
                          {(m.metadata.invoice.checks || []).map((c: any, ci: number) => (
                            <tr key={ci} className="vi-invoice-row border-t border-[#f1f5f9]" data-ok={c.ok ? 'yes' : 'no'}>
                              <td className="px-3 py-1 font-semibold">{c.ok ? '✓' : '✗'} {c.check}</td>
                              <td className="px-2 py-1">{String(c.found ?? '')}</td>
                              <td className="px-2 py-1">{String(c.expected ?? '')}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {m.metadata.invoice.approverBand && (
                        <div className="px-3 py-1.5 border-t border-[#f1f5f9] text-[10.5px] text-[#334155]">Approval band: {m.metadata.invoice.approverBand.approver || m.metadata.invoice.approverBand.role || ''}</div>
                      )}
                      {m.metadata.invoice.rules_agree === false && (
                        <div className="px-3 py-1.5 border-t border-[#f1f5f9] text-[10px] text-[#b06000]">The rules engine and the model disagreed; the rules decide.</div>
                      )}
                    </div>
                  )}

                  {/* Telemetry / Vision Proof / Modular Skill Badges */}
                  {m.sender === 'assistant' && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {(m.metadata?.identified_brand || m.metadata?.identified_model) && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#e8f0fe] text-[#1a73e8] text-[9.5px] font-bold">
                          🔍 {[m.metadata.identified_brand, m.metadata.identified_model].filter(Boolean).join(' ')}
                        </span>
                      )}
                      {m.metadata?.gauge_reading?.value && (
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[9.5px] font-bold ${
                            m.metadata.gauge_reading.status === 'NORMAL'
                              ? 'bg-[#e6f4ea] text-[#188038]'
                              : 'bg-[#fce8e6] text-[#d93025]'
                          }`}
                        >
                          📟 Gauge: {m.metadata.gauge_reading.value} {m.metadata.gauge_reading.unit} ({m.metadata.gauge_reading.status})
                        </span>
                      )}
                    </div>
                  )}

                  {/* Show Simulated or Captured Field Picture Inside User Chat Bubble */}
                  {m.sender === 'user' && !m.metadata?.photo_url && m.metadata?.media_url && (
                    <div className="vi-user-media mt-2.5 rounded-2xl overflow-hidden border border-[#d2e3fc] bg-white">
                      {String(m.metadata.mime_type || '').startsWith('video/') ? (
                        <video src={m.metadata.media_url} controls playsInline className="w-full max-h-48 bg-black" />
                      ) : String(m.metadata.mime_type || '').startsWith('audio/') ? (
                        <audio src={m.metadata.media_url} controls className="w-full" />
                      ) : (
                        <a href={m.metadata.media_url} target="_blank" rel="noreferrer" className="block px-3 py-2 text-[11px] font-semibold underline">📄 {m.metadata.filename || 'Document'}</a>
                      )}
                    </div>
                  )}
                  {m.sender === 'user' && m.metadata?.sample?.note && (
                    <div className="vi-sample-badge mt-1.5 inline-block text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#fef7e0] text-[#b06000]">{m.metadata.sample.note}</div>
                  )}
                  {m.sender === 'user' && m.metadata?.photo_url && (
                    <div className="mt-2.5 rounded-2xl overflow-hidden border border-[#d2e3fc] bg-white">
                      <img
                        src={m.metadata.photo_url}
                        alt={m.metadata.photo_label || 'Field photo'}
                        className="w-full h-36 object-cover"
                      />
                      <div className="px-2.5 py-1 text-[10px] text-[#475569] flex items-center justify-between">
                        <span>📷 {m.metadata.photo_label || 'Field Capture'}</span>
                      </div>
                    </div>
                  )}

                {/* Grounded Steps (Tap OR Check Off by Voice -> Auto Next Course of Action when All Done!) */}
                {m.metadata?.sop?.steps && (
                  <div className="mt-3 pt-2.5 border-t border-[#f1f5f9] space-y-1.5">
                    <div className="flex items-center justify-between">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#4285f4]">
                        <button onClick={() => setOpenSteps((p) => ({ ...p, [idx]: !p[idx] }))} className="vi-steps-toggle cursor-pointer">
                          {openSteps[idx] ? '▾' : '▸'} 📋 {m.metadata.sop.sop_id} · {m.metadata.sop.steps.length} steps ✓
                        </button>
                      </div>
                      <button
                        onClick={() => setGuideOpen({ sopId: m.metadata!.sop.sop_id, like: m.text.slice(0, 120) })}
                        className="vi-step-by-step text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#e6f4ea] text-[#188038] cursor-pointer"
                      >
                        ▶ Step by step
                      </button>
                      <span className="text-[9.5px] font-semibold text-[#64748b]">
                        {m.metadata.sop.steps.filter((_: string, si: number) => checkedSteps[`${idx}-${si}`]).length}/
                        {m.metadata.sop.steps.length} done
                      </span>
                    </div>
                    {openSteps[idx] && m.metadata.sop.steps.map((st: string, si: number) => {
                      const key = `${idx}-${si}`;
                      return (
                        <label key={key} className="flex items-start gap-2 text-[11.5px] text-[#334155] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={!!checkedSteps[key]}
                            onChange={() => setCheckedSteps((p) => ({ ...p, [key]: !p[key] }))}
                            className="mt-0.5 accent-[#34a853]"
                          />
                          <span className={checkedSteps[key] ? 'line-through text-[#94a3b8]' : ''}>{st}</span>
                        </label>
                      );
                    })}
                    {openSteps[idx] && m.metadata.sop.language && m.metadata.sop.language !== 'English' && (
                      <div className="text-[9.5px] text-[#94a3b8] pt-0.5">Checked translation of the verified SOP lines. Tap a step when it is done.</div>
                    )}

                    {/* Automatic Next Course of Action Card once ALL checkboxes are completed! */}
                    {m.metadata.sop.steps.length > 0 &&
                      m.metadata.sop.steps.every((_: string, si: number) => checkedSteps[`${idx}-${si}`]) && (
                        <div className="mt-2.5 p-3 rounded-2xl bg-[#ecfdf5] border border-[#a7f3d0] space-y-2 flow-card">
                          <div className="text-[10.5px] font-extrabold text-[#065f46] flex items-center gap-1.5">
                            <BadgeCheck className="w-4 h-4 text-[#059669]" /> All Steps Completed — Next Course of Action
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {m.metadata?.proposed_ticket && !confirmedTickets[idx] && (
                              <button
                                onClick={() => handleConfirmProposedTicket(idx, m.metadata!.proposed_ticket)}
                                className="px-3 py-1.5 rounded-full bg-[#059669] text-white text-[10.5px] font-bold hover:bg-[#047857] cursor-pointer"
                              >
                                Send request for approval
                              </button>
                            )}
                            <button
                              onClick={() => setShowCaptureSheet(true)}
                              className="px-3 py-1.5 rounded-full bg-white border border-[#6ee7b7] text-[#065f46] text-[10.5px] font-bold hover:bg-[#d1fae5] cursor-pointer"
                            >
                              📷 Take a photo of the area
                            </button>
                            <button
                              onClick={() => handleSend('I have ticked all the steps. Please draft a short update for my supervisor.')}
                              className="px-3 py-1.5 rounded-full bg-white border border-[#6ee7b7] text-[#065f46] text-[10.5px] font-bold hover:bg-[#d1fae5] cursor-pointer"
                            >
                              Ask Vi to draft an update
                            </button>
                          </div>
                        </div>
                      )}
                  </div>
                )}

                {/* Sent request: the card stays on screen and shows live status (sent → waiting → approved / rejected) */}
                {m.sender === 'assistant' && m.metadata?.proposed_ticket && (() => {
                  const later = visibleMessages.slice(idx + 1);
                  const logAt = later.findIndex((x) => x.intent === 'request_logged');
                  const newerProposal = later.slice(0, logAt < 0 ? later.length : logAt).some((x) => x.metadata?.proposed_ticket); // I-85: the newer card owns the send
                  const sent0 = sentTickets[idx] || (confirmedTickets[idx] === 'confirmed' || newerProposal ? null : later[logAt]?.metadata?.ticket);
                  if (!sent0 || confirmedTickets[idx] === 'dismissed') return null;
                  const live = tickets.find((t) => t.ticket_id === sent0.ticket_id) || sent0;
                  const st = live.raw_status || 'pending_approval';
                  const to = String(live.approver || m.metadata.proposed_ticket.queue_name || 'the approver').replace(/^[A-Z0-9-]+ · /, '');
                  const ok = st === 'approved' || st === 'next_step' || st === 'closed';
                  const rej = st === 'rejected';
                  const nLines = (m.metadata.proposed_ticket.sop_line_ids || []).length;
                  return (
                    <div className="vi-request-sent mt-3 p-3 rounded-2xl bg-[#ecfdf3] border border-[#86efac] space-y-1.5 flow-card" data-ticket={live.ticket_id} data-status={st}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#15803d]">✓ Incident report sent</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white border border-[#bbf7d0] text-[#166534]">{live.ticket_id}</span>
                      </div>
                      <div className="text-[11.5px] font-bold text-[#0f172a]">{live.title || m.metadata.proposed_ticket.title}</div>
                      <div className="text-[10.5px] text-[#166534]">
                        To: <b>{to}</b>
                        {' · includes '}{[m.metadata.proposed_ticket.photo_url ? 'your photo' : '', nLines ? `${nLines} verified SOP line${nLines > 1 ? 's' : ''}` : '', m.metadata.proposed_ticket.asset_id ? `asset ${m.metadata.proposed_ticket.asset_id}` : ''].filter(Boolean).join(', ') || 'the details'}
                      </div>
                      <div className="flex items-center gap-2 pt-0.5">
                        <span className={`vi-request-status text-[10.5px] font-extrabold px-2.5 py-1 rounded-full ${ok ? 'bg-[#16a34a] text-white' : rej ? 'bg-[#dc2626] text-white' : 'bg-[#fef3c7] text-[#92400e]'}`}>
                          {ok ? `✓ Approved${live.decided_by ? ` by ${String(live.decided_by).replace(/^[A-Z0-9-]+ · /, '')}` : ''}` : rej ? 'Rejected' : '⏳ Waiting for approval'}
                        </span>
                        {live.report_html_url && (
                          <a href={live.report_html_url} target="_blank" rel="noreferrer" className="text-[10.5px] font-bold text-[#005298] underline">Open report ↗</a>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Human-in-the-Loop Repair / Incident Approval Card (Agent Auto-Populates Everything — Worker Only Approves!) */}
                {m.sender === 'assistant' && m.metadata?.proposed_ticket && !confirmedTickets[idx] && !visibleMessages.slice(idx + 1).some((x) => x.intent === 'request_logged')
                  && !visibleMessages.slice(idx + 1).some((x) => x.metadata?.proposed_ticket) && !Object.values(sentTickets).length && !liveDoc && (
                  <div className="mt-3 p-3 rounded-2xl bg-[#fffbeb] border border-[#fde68a] space-y-2 flow-card">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#b45309]">
                        {m.metadata.proposed_ticket.ticket_type === 'SAP_PM_REPAIR'
                          ? 'Request ready to send'
                          : 'Request ready to send'}
                      </span>
                      <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#fef3c7] text-[#92400e]">
                        {m.metadata.proposed_ticket.severity}
                      </span>
                    </div>
                    <div className="text-[11.5px] font-bold text-[#0f172a]">{m.metadata.proposed_ticket.title}</div>
                    {m.metadata.proposed_ticket.queue_name && (
                      <div className="text-[10px] text-[#78350f] font-semibold">
                        Goes to: {String(m.metadata.proposed_ticket.queue_name).replace(/^[A-Z0-9-]+ · /, '')}
                      </div>
                    )}
                    <div className="text-[10px] text-[#92400e]">
                      Includes the steps you ticked, the verified SOP lines{m.metadata.proposed_ticket.photo_url ? ' and your photo' : ''}.
                    </div>
                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        disabled={confirmingTicketIdx === idx}
                        onClick={() => handleConfirmProposedTicket(idx, m.metadata!.proposed_ticket)}
                        className="px-3.5 py-1.5 rounded-full bg-[#005298] hover:bg-[#00427a] text-white text-[10.5px] font-bold cursor-pointer disabled:opacity-50"
                      >
                        {confirmingTicketIdx === idx ? 'Sending…' : 'Send for approval'}
                      </button>
                      <button
                        onClick={() => setConfirmedTickets((p) => ({ ...p, [idx]: 'dismissed' }))}
                        className="px-3 py-1.5 rounded-full bg-white border border-[#e2e8f0] text-[#64748b] text-[10.5px] font-semibold hover:text-[#0f172a] cursor-pointer"
                      >
                        Not Now
                      </button>
                    </div>
                  </div>
                )}

                {/* Company Training Video Provision Card (For Procedural / Containment Safety SOPs instead of Unrelated 3D!) */}
                {m.sender === 'assistant' && m.metadata?.training_video && (
                  <div className="mt-3 p-3 rounded-2xl bg-[#f8fafc] border border-[#e2e8f0] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="w-7 h-7 rounded-xl bg-[#e8f0fe] text-[#1a73e8] flex items-center justify-center shrink-0">
                          <Video className="w-3.5 h-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-[#0f172a] truncate">{m.metadata.training_video.title}</div>
                          <div className="text-[9.5px] text-[#64748b]">
                            {m.metadata.training_video.source} • {m.metadata.training_video.duration}
                          </div>
                        </div>
                      </div>
                      <button
                        onClick={() => setExpandedVideoIdx(expandedVideoIdx === idx ? null : idx)}
                        className="px-2.5 py-1 rounded-full bg-[#e8f0fe] text-[#1a73e8] text-[10px] font-bold hover:bg-[#d2e3fc] cursor-pointer shrink-0"
                      >
                        {expandedVideoIdx === idx ? 'Hide' : 'Watch'}
                      </button>
                    </div>
                    {expandedVideoIdx === idx && (
                      <div className="rounded-xl bg-[#f8fafc] border border-[#e2e8f0] text-[#0f172a] p-3 space-y-2 flow-card">
                        {m.metadata.training_video.youtube_id ? (
                          <div className="space-y-1.5">
                            {m.metadata.training_video.searched_query && (
                              <div className="vi-yt-search text-[10.5px] font-semibold text-[#1a73e8]">🔎 Searched YouTube for: “{m.metadata.training_video.searched_query}”</div>
                            )}
                            <div className="relative w-full overflow-hidden rounded-lg bg-black" style={{ paddingTop: '56.25%' }}>
                              <iframe
                                className="vi-youtube absolute inset-0 w-full h-full"
                                src={`https://www.youtube-nocookie.com/embed/${m.metadata.training_video.youtube_id}?start=${m.metadata.training_video.start || 0}${m.metadata.training_video.end ? `&end=${m.metadata.training_video.end}` : ''}&rel=0&modestbranding=1&playsinline=1`}
                                title={m.metadata.training_video.title}
                                allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                                allowFullScreen
                              />
                            </div>
                            <a href={`https://www.youtube.com/watch?v=${m.metadata.training_video.youtube_id}${m.metadata.training_video.start ? `&t=${m.metadata.training_video.start}s` : ''}`} target="_blank" rel="noopener noreferrer" className="vi-yt-open inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#ff0000] text-white text-[10px] font-bold">▶ Open in YouTube ↗</a>
                            {m.metadata.training_video.note && <div className="text-[9.5px] text-[#64748b]">{m.metadata.training_video.note}</div>}
                          </div>
                        ) : m.metadata.training_video.embed_url ? (
                          <video src={m.metadata.training_video.embed_url} controls className="w-full rounded-lg" />
                        ) : (
                          <div className="text-[10.5px] text-[#cbd5e1] space-y-1.5">
                            <div className="text-[10px] font-bold uppercase tracking-wider text-[#93c5fd]">
                              Company Training Video Embed Ready ({m.metadata.training_video.video_id})
                            </div>
                            <ul className="space-y-1">
                              {(m.metadata.training_video.chapters || []).map((ch: string, ci: number) => (
                                <li key={ci} className="text-[10.5px] text-[#e2e8f0]">▶ {ch}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Past fix (Saksham DRONA): how it was fixed before */}
                {m.sender === 'assistant' && m.metadata?.past_fix && (
                  <div className="vi-past-fix mt-2.5 rounded-2xl border border-[#d2e3fc] bg-[#f5f9ff] p-3 space-y-1">
                    <div className="text-[10px] font-bold uppercase tracking-wider text-[#1a73e8]">How it was fixed before · {m.metadata.past_fix.cardId}</div>
                    <div className="text-[11.5px] text-[#0f172a]"><span className="font-bold">Seen:</span> {m.metadata.past_fix.symptom}</div>
                    <div className="text-[11.5px] text-[#0f172a]"><span className="font-bold">Fix:</span> {m.metadata.past_fix.verifiedFix}</div>
                    <div className="text-[10px] text-[#64748b]">{[m.metadata.past_fix.date, m.metadata.past_fix.verifiedBy && `verified by ${m.metadata.past_fix.verifiedBy}`].filter(Boolean).join(' · ')}</div>
                  </div>
                )}

                {/* Guardrail: what Vi can help with (shown for unrelated photos or questions) */}
                {m.sender === 'assistant' && Array.isArray(m.metadata?.capabilities) && m.metadata.capabilities.length > 0 && (
                  <div className="vi-capabilities mt-2.5 flex flex-wrap gap-1.5">
                    {m.metadata.capabilities.map((c: string) => (
                      <span key={c} className="text-[10.5px] font-semibold px-2.5 py-1 rounded-full bg-[#e8f0fe] text-[#1a73e8]">{c}</span>
                    ))}
                  </div>
                )}

                {/* Grounded Enterprise & Live Web Source Citations */}
                {m.sender === 'assistant' && Array.isArray(m.metadata?.sources) && m.metadata.sources.length > 0 && (
                  <div className="mt-2.5 pt-2 border-t border-[#f1f5f9] flex flex-wrap gap-1">
                    {m.metadata.sources.slice(0, 2).map((src: string, si: number) => (
                      <button
                        key={si}
                        onClick={() => { const ps = parseSource(src); if (ps) setSopOpen({ sopId: ps.sopId, n: ps.n }); }}
                        className="vi-source text-[9px] font-semibold px-2 py-0.5 rounded-full bg-[#f1f5f9] text-[#475569] hover:bg-[#e8f0fe] hover:text-[#1a73e8] cursor-pointer"
                        title={parseSource(src) ? 'Open the SOP at this line' : src}
                      >
                        {src.startsWith('Web:') ? `🌐 ${src.slice(5)}` : `📁 ${src}`}
                      </button>
                    ))}
                  </div>
                )}

                {/* Model, time, input (what produced this answer) */}
                {m.sender === 'assistant' && (m.metadata?.analysis_mode || m.metadata?.input) && (
                  <div className="vi-answer-meta mt-1.5 text-[9.5px] text-[#94a3b8]">
                    {[
                      { 'live-capture': 'Live capture', 'ai-sample': 'AI-generated sample', 'sample-document': 'Synthetic demo invoice', 'live-camera': 'Live camera', text: 'Question' }[
                        m.metadata.input as string
                      ] || (m.metadata.input ? String(m.metadata.input) : ''),
                      m.metadata.analysis_mode,
                      m.metadata.latency_ms ? `${(m.metadata.latency_ms / 1000).toFixed(1)} s` : '',
                      (m.metadata.parts || []).length ? `parts: ${(m.metadata.parts || []).map((p: any) => `${p.materialCode}${p.onHand != null ? ` (${p.onHand} on hand)` : ''}`).join(', ')}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                )}

                {/* Give BOTH Buttons (Blueprint Animation + Interactive 3D) ONLY when Physical Machine Controls Apply — User Can Tap OR Say by Voice! */}
                {m.sender === 'assistant' &&
                  idx === visibleMessages.length - 1 &&
                  (m.metadata?.show_visual_actions !== false || m.metadata?.ticket?.report_html_url) && (
                    <div className="mt-3 pt-2.5 border-t border-[#f1f5f9] flex flex-wrap items-center gap-1.5">
                      {m.metadata?.show_visual_actions !== false && (
                        <>
                          <button
                            onClick={() => handleRequestLiveBlueprint(m)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#e8f0fe] text-[#1a73e8] text-[10.5px] font-bold hover:bg-[#d2e3fc] cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3" /> Illustration
                          </button>
                          <button
                            onClick={() => handleRequestLive3D(m)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#f3e8ff] text-[#7c3aed] text-[10.5px] font-bold hover:bg-[#e9d5ff] cursor-pointer"
                          >
                            <Box className="w-3 h-3" /> 3D view
                          </button>
                          {m.metadata?.visual_context?.asset_id && (
                            <button
                              onClick={() => setMachineOpen({ assetId: m.metadata!.visual_context.asset_id, hotspot: m.metadata?.hotspot, fault: ['fault', 'unsafe'].includes(m.metadata?.condition) })}
                              className="vi-machine-btn inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#e6f4ea] text-[#188038] text-[10.5px] font-bold hover:bg-[#ceead6] cursor-pointer"
                            >
                              <FileText className="w-3 h-3" /> Machine &amp; diagram
                            </button>
                          )}
                        </>
                      )}
                      {m.metadata?.ticket?.report_html_url && (
                        <a
                          href={m.metadata.ticket.report_html_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#fce8e6] text-[#ea4335] text-[10.5px] font-bold"
                        >
                          <FileText className="w-3 h-3" /> {m.metadata.ticket.ticket_id} ↗
                        </a>
                      )}
                    </div>
                  )}
              </div>
            ))}

            {/* Optimistic User Bubble Shown IMMEDIATELY While VI Responds (Never a Blank Screen!) */}
            {pendingUserMsg && (
              <div className="vi-user-bubble flow-card rounded-3xl p-3.5 text-xs leading-relaxed bg-[#e8f0fe] text-[#0f172a] border border-[#d2e3fc] ml-8 shadow-2xs">
                <div className="text-[10px] font-bold opacity-70 mb-1">
                  {user.full_name.split(' ')[0]}
                </div>
                <div className="font-medium">{pendingUserMsg}</div>
              </div>
            )}

            <OutboxCards o={offline} firstName={user.full_name.split(' ')[0]} onOpenPack={() => setDrawerView('offline')} />

            {micActive && liveCaption && (
              <div className="flow-card rounded-2xl px-3.5 py-2 bg-[#eff6ff] border border-[#bfdbfe] text-xs text-[#003d73] font-semibold">
                🎙️ “{liveCaption}”
              </div>
            )}

            {sending && (
              <div className="flow-card bg-white/95 border border-[#e2e8f0] rounded-3xl px-4 py-3 text-xs text-[#475569] flex items-center justify-between gap-2 shadow-2xs">
                <span className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-[#00529B] animate-ping" />
                  {sendingKind === 'video' ? 'Vi is watching the video…' : sendingKind === 'photo' ? 'Vi is looking at the photo…' : sendingKind === 'sound' ? 'Vi is listening to the sound…' : sendingKind === 'file' ? 'Vi is reading the document…' : 'Vi is checking…'}
                </span>
                <button
                  onClick={handleStopGenerating}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#fce8e6] text-[#ea4335] text-[10.5px] font-bold hover:bg-[#fad2cf] cursor-pointer"
                >
                  <Square className="w-2.5 h-2.5 fill-current" /> Stop
                </button>
              </div>
            )}

            {voiceFeedback && !sending && (
              <div className="flow-card bg-[#e8f0fe] border border-[#bfdbfe] text-[#1a73e8] rounded-2xl px-3.5 py-2 text-[11px] font-semibold flex items-center justify-between">
                <span>✓ {voiceFeedback}</span>
                <button onClick={() => setVoiceFeedback(null)} className="text-[#64748b] cursor-pointer"><X className="w-3.5 h-3.5" /></button>
              </div>
            )}

            {sendError && !sending && (
              <div className="vi-send-error text-center text-[11.5px] text-[#b91c1c] bg-[#fef2f2] border border-[#fca5a5] rounded-2xl font-semibold py-2 px-3">{sendError}</div>
            )}
            {stoppedNotice && !sending && (
              <div className="text-center text-[11px] text-[#94a3b8] font-medium py-1">
                Response stopped — ask again whenever you're ready.
              </div>
            )}

            {/* Real-Time On-Demand Visuals Anchor */}
            <div ref={visualAnchorRef} />
            {visualError && (
              <div className="flow-card bg-[#fce8e6] text-[#ea4335] rounded-2xl px-3.5 py-2 text-[11px] font-semibold">
                {visualError}
              </div>
            )}
            {generatingVisual !== 'none' && (
              <div className="flow-card bg-white border border-[#e2e8f0] rounded-3xl px-4 py-3.5 text-xs text-[#1a73e8] font-semibold flex items-center gap-2.5 shadow-sm">
                <span className="w-2.5 h-2.5 rounded-full bg-[#7c3aed] animate-ping" />
                {generatingVisual === '3d'
                  ? 'Building the 3D view (AI-generated)…'
                  : 'Drawing the illustration (AI-generated)…'}
              </div>
            )}

            {requestedVisualMode === 'blueprint' && generatingVisual === 'none' && liveBlueprintResult && (
              <div className="flow-card bg-white border border-[#e2e8f0] rounded-3xl p-3 space-y-2.5 shadow-md">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-[#0f172a] truncate">{liveBlueprintResult.title}</div>
                    <div className="text-[9.5px] text-[#1a73e8] font-semibold">
                      {liveBlueprintResult.reused_from_cache ? 'AI-generated illustration (reused), not an OEM drawing' : 'AI-generated illustration, not an OEM drawing'}
                    </div>
                  </div>
                  <button onClick={() => setRequestedVisualMode('none')} className="text-[#94a3b8] hover:text-[#0f172a] cursor-pointer shrink-0">
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="w-full rounded-2xl overflow-hidden border border-[#e2e8f0] bg-white relative">
                  {liveBlueprintResult.image_url ? (
                    <a href={liveBlueprintResult.image_url} target="_blank" rel="noreferrer" title="Open the illustration">
                      <img
                        src={liveBlueprintResult.image_url}
                        alt={liveBlueprintResult.title}
                        className="w-full h-auto object-contain block"
                      />
                    </a>
                  ) : liveBlueprintResult.svg_markup ? (
                    <div dangerouslySetInnerHTML={{ __html: liveBlueprintResult.svg_markup }} />
                  ) : null}
                </div>
                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-[10px] text-[#64748b] truncate">{liveBlueprintResult.caption}</span>
                  {liveBlueprintResult.sourceMsg && (
                    <button
                      onClick={() => handleRequestLive3D(liveBlueprintResult.sourceMsg!)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#f3e8ff] text-[#7c3aed] text-[10px] font-bold hover:bg-[#e9d5ff] cursor-pointer shrink-0"
                    >
                      <Box className="w-3 h-3" /> Open in 3D →
                    </button>
                  )}
                </div>
              </div>
            )}

            {requestedVisualMode === '3d' && generatingVisual === 'none' && (live3DResult || defaultSchematic) && (
              <div className="flow-card space-y-1.5">
                <div className="flex items-center justify-between">
                  <button
                    onClick={() => liveBlueprintResult && setRequestedVisualMode('blueprint')}
                    className="text-[10.5px] font-semibold text-[#4285f4] cursor-pointer"
                  >
                    {liveBlueprintResult ? '← Back to Blueprint' : ''}
                  </button>
                  <button onClick={() => setRequestedVisualMode('none')} className="text-[11px] font-semibold text-[#64748b] cursor-pointer">
                    Close 3D ×
                  </button>
                </div>
                <MachineStudio3D
                  dynamicScene={live3DResult?.scene || null}
                  reusedFromCache={live3DResult?.reused_from_cache}
                  schematic={defaultSchematic}
                  highlightPartId={activeGuide?.micro_gif.payload.highlight_part}
                  compact
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* ===== NATIVE BOTTOM FLOATING GLASS CHAT BAR (VOICE ICON ALIGNED INSIDE RIGHT END OF PILL!) ===== */}
      {drawerView === 'none' && (
        <div className="absolute inset-x-0 bottom-0 px-3 py-2.5 bg-white/95 backdrop-blur-xl border-t border-[#e2e8f0] z-20">
          <div className="flex items-center gap-2 bg-[#f8fafc] border border-[#e2e8f0] focus-within:border-[#4285f4] focus-within:bg-white rounded-full px-1.5 py-1.5 shadow-2xs transition">
            <button
              onClick={() => setShowCaptureSheet(true)}
              className="w-9 h-9 rounded-full bg-white border border-[#e2e8f0] text-[#0f172a] flex items-center justify-center hover:border-[#4285f4] transition cursor-pointer shrink-0"
              title="Camera: live, image, video or upload"
              aria-label="Show Vi something"
            >
              <Camera className="w-4 h-4" />
            </button>
            <input
              ref={searchInputRef}
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              placeholder="Ask Vi anything, in any language…"
              className="flex-1 min-w-0 bg-transparent text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none px-1"
            />
            {sending ? (
              <button
                onClick={handleStopGenerating}
                className="w-9 h-9 rounded-full bg-[#ea4335] text-white flex items-center justify-center hover:bg-[#c5221f] transition cursor-pointer shrink-0 shadow-sm"
                title="Stop generating"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : inputText.trim() ? (
              <button
                onClick={() => handleSend()}
                className="w-9 h-9 rounded-full bg-[#005298] hover:bg-[#00427a] text-white flex items-center justify-center transition cursor-pointer shrink-0"
                title="Send"
              >
                <Send className="w-4 h-4" />
              </button>
            ) : (
              <button
                onClick={onToggleMic}
                className={`w-9 h-9 rounded-full liquid-orb-inline text-white flex items-center justify-center cursor-pointer shrink-0 ${
                  micActive ? 'listening' : 'hover:scale-105'
                }`}
                title={micActive ? 'End live voice' : 'Tap to speak'}
              >
                {micActive ? (
                  <div className="flex items-center gap-[2.5px] h-4">
                    <span className="voice-eq-bar !w-[2.5px] h-2" style={{ animationDelay: '0s' }} />
                    <span className="voice-eq-bar !w-[2.5px] h-4" style={{ animationDelay: '0.18s' }} />
                    <span className="voice-eq-bar !w-[2.5px] h-2.5" style={{ animationDelay: '0.36s' }} />
                  </div>
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Left Slide-Over Frosted Glass Drawer (Opened via Top-Left ☰) */}
      {drawerOpen && (
        <div className="absolute inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex" onClick={() => setDrawerOpen(false)}>
          <div className="w-[82%] h-full bg-white/95 backdrop-blur-xl p-4 flex flex-col justify-between shadow-2xl drawer-in overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="flex-1 flex flex-col min-h-0 space-y-4">
              {/* Clickable Profile Header -> Opens Active Directory / Employee Directory Card */}
              <div className="flex items-center justify-between gap-2 shrink-0">
                <button
                  onClick={() => {
                    setDrawerView('profile');
                    setDrawerOpen(false);
                  }}
                  className="flex-1 flex items-center gap-2.5 p-1.5 -m-1.5 rounded-2xl hover:bg-[#f1f5f9] transition text-left cursor-pointer min-w-0"
                  title="Open Employee Directory Profile"
                >
                  <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-[#4285f4] to-[#a142f4] text-white flex items-center justify-center font-bold text-xs shrink-0">
                    {user.full_name.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-[#0f172a] truncate">{user.full_name}</div>
                    <div className="text-[10px] text-[#1a73e8] font-semibold flex items-center gap-0.5">
                      <span>View Directory Profile</span>
                      <ChevronRight className="w-3 h-3" />
                    </div>
                  </div>
                </button>
                <button onClick={() => setDrawerOpen(false)} className="text-[#94a3b8] hover:text-[#0f172a] cursor-pointer shrink-0"><X className="w-4 h-4" /></button>
              </div>

              {/* Prominent + New Voice Chat CTA */}
              <button
                onClick={handleStartFresh}
                className="w-full py-2.5 px-3.5 rounded-2xl bg-[#005298] hover:bg-[#00427a] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" /> New Voice Chat
              </button>

              {geoContext && (
                <div className="bg-[#f0fdfa] border border-[#99f6e4] rounded-2xl p-2.5 space-y-0.5 text-[10.5px] shrink-0">
                  <div className="font-bold text-[#0f766e] flex items-center justify-between">
                    <span className="flex items-center gap-1"><MapPin className="w-3 h-3" /> {geoContext.state}</span>
                    <button onClick={() => { onUseRealGPS(); setDrawerOpen(false); }} className="text-[#1a73e8] font-bold cursor-pointer">
                      GPS ↻
                    </button>
                  </div>
                  <div className="text-[#334155]">{geoContext.weather.advisory}</div>
                </div>
              )}

              {/* Quick Nav */}
              <nav className="space-y-1 shrink-0">
                <button
                  onClick={() => { setDrawerView('tickets'); setDrawerOpen(false); }}
                  className="vi-nav-tickets w-full text-left px-3 py-2 rounded-2xl hover:bg-[#f1f5f9] text-xs font-semibold flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2.5"><AlertTriangle className="w-4 h-4 text-[#ea4335]" /> {isApprover ? 'Requests to decide' : 'My requests'}</span>
                  <span className="text-[10px] font-bold bg-[#fce8e6] text-[#ea4335] px-2 py-0.5 rounded-full">{tickets.length}</span>
                </button>
                {user?.demo_id && (
                  <button
                    onClick={() => { setDrawerView('journey'); setDrawerOpen(false); }}
                    className="vi-nav-journey w-full text-left px-3 py-2 rounded-2xl hover:bg-[#f1f5f9] text-xs font-semibold flex items-center justify-between cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5"><Sparkles className="w-4 h-4 text-[#e37400]" /> My day</span>
                    <span className="text-[9.5px] font-bold bg-[#fef7e0] text-[#b06000] px-2 py-0.5 rounded-full">Guided</span>
                  </button>
                )}
                <button
                  onClick={() => { setDrawerView('offline'); setDrawerOpen(false); }}
                  className="vi-nav-offline w-full text-left px-3 py-2 rounded-2xl hover:bg-[#f1f5f9] text-xs font-semibold flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2.5"><Shield className="w-4 h-4 text-[#b45309]" /> Offline pack</span>
                  <span className={`text-[9.5px] font-bold px-2 py-0.5 rounded-full ${offline?.offline ? 'bg-[#fef7e0] text-[#8a4b00]' : 'bg-[#e6f4ea] text-[#188038]'}`}>
                    {offline?.offline ? `Offline${offline.outboxCount ? ` · ${offline.outboxCount}` : ''}` : offline?.fieldPack ? 'Saved' : 'Online'}
                  </span>
                </button>
                <button
                  onClick={() => { setDrawerView('library'); setDrawerOpen(false); }}
                  className="vi-nav-library w-full text-left px-3 py-2 rounded-2xl hover:bg-[#f1f5f9] text-xs font-semibold flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2.5"><History className="w-4 h-4 text-[#1a73e8]" /> Past fixes</span>
                  <span className="text-[9.5px] font-bold bg-[#e8f0fe] text-[#1a73e8] px-2 py-0.5 rounded-full">Library</span>
                </button>
                <button
                  onClick={openHandoverView}
                  className="w-full text-left px-3 py-2 rounded-2xl hover:bg-[#f1f5f9] text-xs font-semibold flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2.5"><Shield className="w-4 h-4 text-[#7c3aed]" /> Shift Handover</span>
                  <span className="text-[9.5px] font-bold bg-[#f3e8ff] text-[#7c3aed] px-2 py-0.5 rounded-full">Memory</span>
                </button>
                <button
                  onClick={() => { setDrawerView('history'); setDrawerOpen(false); }}
                  className="w-full text-left px-3 py-2 rounded-2xl hover:bg-[#f1f5f9] text-xs font-semibold flex items-center justify-between cursor-pointer"
                >
                  <span className="flex items-center gap-2.5"><History className="w-4 h-4 text-[#34a853]" /> All Conversations</span>
                  <span className="text-[10px] font-bold bg-[#e6f4ea] text-[#188038] px-2 py-0.5 rounded-full">{meaningfulSessions.length}</span>
                </button>
              </nav>

              {/* Recent Conversations — Clean Heading Only + Delete Button */}
              <div className="flex-1 min-h-0 flex flex-col">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#94a3b8] px-1 mb-2 shrink-0">
                  Recent Chats
                </div>
                <div className="flex-1 overflow-y-auto space-y-1.5 pr-0.5">
                  {meaningfulSessions.length === 0 ? (
                    <div className="text-[11px] text-[#94a3b8] px-2 py-2">No recent chats yet.</div>
                  ) : (
                    meaningfulSessions.map((sess) => {
                      const meta = deriveSessionMeta(sess);
                      const isActive = sess.session_id === activeSessionId && visibleMessages.length > 0;
                      return (
                        <div
                          key={sess.session_id}
                          onClick={() => handleResumeSession(sess.session_id)}
                          className={`w-full rounded-2xl px-3 py-2 border flex items-center justify-between gap-2 transition cursor-pointer ${
                            isActive
                              ? 'bg-[#e8f0fe] border-[#4285f4]'
                              : 'bg-[#f8fafc] border-[#e2e8f0] hover:border-[#4285f4] hover:bg-white'
                          }`}
                        >
                          <span className="text-[11.5px] font-semibold text-[#0f172a] truncate">{meta.title}</span>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteSession(sess.session_id);
                            }}
                            className="w-6 h-6 rounded-full flex items-center justify-center text-[#94a3b8] hover:text-[#ea4335] hover:bg-[#fce8e6] transition cursor-pointer shrink-0"
                            title="Delete chat"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>

            <button
              onClick={() => { setDrawerOpen(false); onLogout(); }}
              className="mt-3 w-full py-2.5 rounded-2xl bg-[#f1f5f9] text-xs font-bold text-[#475569] flex items-center justify-center gap-2 hover:bg-[#e2e8f0] cursor-pointer shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" /> Switch persona
            </button>
          </div>
        </div>
      )}

      {/* Camera (I-48): exactly Live · Image · Video · Upload; samples and example questions below are demo aids */}
      {showCaptureSheet && (
        <div className="absolute inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end" onClick={() => setShowCaptureSheet(false)}>
          <div className="vi-capture-menu w-full bg-white rounded-t-[28px] p-5 space-y-3.5 shadow-2xl flow-card" onClick={(e) => e.stopPropagation()}>
            <div className="w-10 h-1 rounded-full bg-[#cbd5e1] mx-auto" />
            <div className="text-sm font-bold text-[#0f172a] text-center">Camera</div>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={startLiveCamera}
                className="vi-capture-live py-3 rounded-2xl bg-[#f3e8fd] text-[#8430ce] text-xs font-bold flex flex-col items-center gap-1 cursor-pointer"
              >
                <Radio className="w-5 h-5" /> Live
              </button>
              {(
                [
                  ['photo', 'Image', Camera, 'bg-[#e8f0fe] text-[#1a73e8]'],
                  ['video', 'Video', Video, 'bg-[#fce8e6] text-[#ea4335]'],
                ] as const
              ).map(([m, label, Icon, tone]) => (
                <button
                  key={m}
                  onClick={() => { setShowCaptureSheet(false); setCameraMode(m); }}
                  className={`vi-capture-${m} py-3 rounded-2xl ${tone} text-xs font-bold flex flex-col items-center gap-1 cursor-pointer`}
                >
                  <Icon className="w-5 h-5" /> {label}
                </button>
              ))}
              <button
                onClick={() => galleryInputRef.current?.click()}
                className="vi-capture-upload py-3 rounded-2xl bg-[#e6f4ea] text-[#34a853] text-xs font-bold flex flex-col items-center gap-1 cursor-pointer"
              >
                <ImageIcon className="w-5 h-5" /> Upload
              </button>
            </div>
            <div className="text-[10px] text-[#94a3b8] text-center">Live: Vi watches and talks · Upload: photo, video or PDF</div>
            {samples.length > 0 && (
              <div className="vi-samples space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#94a3b8]">Samples for this scenario · AI-generated, for the demo</div>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {samples.slice(0, 10).map((sm) => (
                    <button
                      key={sm.id}
                      onClick={() => void sendSample(sm)}
                      data-sample={sm.id}
                      className="vi-sample shrink-0 w-[92px] text-left rounded-xl border border-[#e2e8f0] bg-white overflow-hidden hover:border-[#005298] cursor-pointer"
                      title={sm.label}
                    >
                      <div className="h-[54px] bg-[#f1f5f9] relative">
                        {(sm.thumbUrl || sm.posterUrl || sm.imageUrl) && <img src={sm.thumbUrl || sm.posterUrl || sm.imageUrl} alt="" className="w-full h-full object-cover" />}
                        <span className="absolute top-1 left-1 text-[8.5px] font-bold px-1 rounded bg-white/90 text-[#334155]">
                          {sm.videoUrl ? '🎥' : sm.is_document ? '📄' : '📷'}
                          {sm.condition === 'fault' || sm.condition === 'unsafe' ? ' ⚠' : sm.condition === 'normal' ? ' ✓' : ''}
                        </span>
                      </div>
                      <div className="px-1.5 py-1 text-[9.5px] font-semibold text-[#334155] leading-tight line-clamp-2">{sm.label}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="pt-1 space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#94a3b8]">Or ask</div>
              {SAMPLE_PROMPTS.map((sp) => (
                <button
                  key={sp.label}
                  onClick={() => handleSend(sp.prompt)}
                  className="w-full text-left px-3 py-1.5 rounded-xl bg-[#f8fafc] border border-[#e2e8f0] hover:border-[#4285f4] cursor-pointer transition"
                >
                  <span className="text-[11px] font-semibold text-[#334155]">{sp.label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {guideOpen && (
        <GuideCard sopId={guideOpen.sopId} lang={activeLanguage} like={guideOpen.like} liveSay={liveSay} onClose={() => setGuideOpen(null)} />
      )}
      {machineOpen && (
        <MachineSheet assetId={machineOpen.assetId} hotspot={machineOpen.hotspot} fault={machineOpen.fault} onClose={() => setMachineOpen(null)} onOpenSop={(id) => setSopOpen({ sopId: id })} />
      )}
      {sopOpen && <SopSheet sopId={sopOpen.sopId} lineN={sopOpen.n} onClose={() => setSopOpen(null)} />}
      {cameraMode && <CameraSheet mode={cameraMode} onClose={() => setCameraMode(null)} onSend={(f, q) => void sendMedia(f, q)} />}
    </div>
  );
};
