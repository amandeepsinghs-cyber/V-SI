import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CheckCircle2,
  Clock,
  FileText,
  MapPin,
  ShieldAlert,
  User,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { playApprovalChime, playUrgentBeep } from '../platform/alertSound';
import { TicketDetailSheet } from '../mobile/TicketDetailSheet';
import type { AndroidNotification, EarlyManagerAlert, TicketRecord } from '../types/saathi';

interface Props {
  onPushNotification?: (n: AndroidNotification | null) => void;
  onManagerDecided?: (ticket: TicketRecord, decision: 'approve' | 'reject') => void;
}

/**
 * Live Shift Supervisor / Manager Phone View (Right-side phone in Worker <-> Manager Demo).
 * Independently authenticates as APPROVER (Vikram Singh · Shift In-Charge) via X-Vi-Persona,
 * listens in real time to /api/v2/requests/stream (SSE), AUDIBLY BEEPS + FLASHES RED POP-UP
 * on BOTH Stage-1 Early Hazard Awareness Alerts AND Stage-4 Formal Dispatch Tickets!
 */
export const ManagerPhonePane: React.FC<Props> = ({ onPushNotification, onManagerDecided }) => {
  const [tickets, setTickets] = useState<TicketRecord[]>([]);
  const [earlyAlerts, setEarlyAlerts] = useState<EarlyManagerAlert[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [incomingAlert, setIncomingAlert] = useState<TicketRecord | null>(null);
  const [flashRed, setFlashRed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [popupCorrective, setPopupCorrective] = useState('');

  const seenIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);
  const soundOnRef = useRef(soundOn);
  soundOnRef.current = soundOn;

  const fetchManagerTickets = async () => {
    try {
      const res = await fetch('/api/tickets', {
        headers: { 'Content-Type': 'application/json', 'X-Vi-Persona': 'APPROVER' },
      });
      if (!res.ok) return;
      const data = await res.json();
      const list: TicketRecord[] = data.tickets || [];

      if (initializedRef.current) {
        const newlyArrived = list.find(
          (t) => !seenIdsRef.current.has(t.ticket_id) && t.raw_status === 'pending_approval',
        );
        if (newlyArrived) {
          setIncomingAlert(newlyArrived);
          setFlashRed(true);
          if (soundOnRef.current) playUrgentBeep();
          onPushNotification?.({
            app: 'Vi Supervisor Alert',
            title: `🚨 ${newlyArrived.severity || 'P1'} URGENT: ${newlyArrived.title}`,
            body: `${newlyArrived.reporter_name} · ${newlyArrived.site_id} · Tap to review & dispatch`,
          });
          window.setTimeout(() => setFlashRed(false), 3500);
        }
      }
      seenIdsRef.current = new Set(list.map((t) => t.ticket_id));
      initializedRef.current = true;
      setTickets(list);
    } catch {
      /* ignore transient fetch */
    }
  };

  useEffect(() => {
    void fetchManagerTickets();
    const timer = window.setInterval(() => void fetchManagerTickets(), 2500);
    const onRefresh = () => void fetchManagerTickets();
    window.addEventListener('vi-refresh', onRefresh);
    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/v2/requests/stream');
      es.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data || '{}');
          if (msg?.type === 'early_alert' && msg.alert) {
            const al = msg.alert as EarlyManagerAlert;
            setEarlyAlerts((prev) => [al, ...prev.filter((x) => x.alert_id !== al.alert_id)].slice(0, 5));
            setFlashRed(true);
            if (soundOnRef.current) playUrgentBeep();
            onPushNotification?.({
              app: 'Vi Live Hazard Alert',
              title: `⚠️ LIVE ${al.severity || 'HIGH'} HAZARD: ${al.title}`,
              body: `${al.reporter_name} (${al.site_id}) · Worker following Vi safety steps`,
            });
            window.setTimeout(() => setFlashRed(false), 3500);
          }
        } catch {
          /* non-JSON ping */
        }
        void fetchManagerTickets();
      };
    } catch {
      es = null;
    }
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('vi-refresh', onRefresh);
      es?.close();
    };
  }, []);

  const handleDecision = async (ticket: TicketRecord, decision: 'approve' | 'reject', correctiveAction = '') => {
    setBusyId(ticket.ticket_id);
    try {
      const res = await fetch(`/api/tickets/${encodeURIComponent(ticket.ticket_id)}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Vi-Persona': 'APPROVER' },
        body: JSON.stringify({
          decision,
          corrective_action: correctiveAction,
          note: decision === 'approve' ? 'Emergency crew dispatched immediately from Shift Control.' : 'Reviewed by Shift In-Charge.',
        }),
      });
      if (res.ok) {
        const out = await res.json();
        const updatedTk: TicketRecord = out.ticket || {
          ...ticket,
          raw_status: decision === 'approve' ? 'approved' : 'rejected',
          status: decision === 'approve' ? 'Approved · Dispatched' : 'Rejected',
        };
        setTickets((prev) => prev.map((x) => (x.ticket_id === ticket.ticket_id ? updatedTk : x)));
        if (incomingAlert?.ticket_id === ticket.ticket_id) setIncomingAlert(null);
        setPopupCorrective('');
        onPushNotification?.(null);
        if (soundOnRef.current) playApprovalChime();
        setStatusMsg(
          decision === 'approve'
            ? `✓ Approved ${ticket.ticket_id} — Team dispatched & worker notified.`
            : `Declined ${ticket.ticket_id}.`,
        );
        onManagerDecided?.(updatedTk, decision);
        window.dispatchEvent(new Event('vi-refresh'));
        await fetchManagerTickets();
      } else {
        setStatusMsg(`Could not update ${ticket.ticket_id} (HTTP ${res.status}).`);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleAck = async (ticket: TicketRecord) => {
    setBusyId(ticket.ticket_id);
    try {
      await fetch(`/api/tickets/${encodeURIComponent(ticket.ticket_id)}/ack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Vi-Persona': 'APPROVER' },
        body: '{}',
      });
      setStatusMsg(`Acknowledged ${ticket.ticket_id} — monitoring live.`);
      window.dispatchEvent(new Event('vi-refresh'));
      await fetchManagerTickets();
    } finally {
      setBusyId(null);
    }
  };

  const pending = tickets.filter((t) => t.raw_status === 'pending_approval');
  const recent = tickets.filter((t) => t.raw_status !== 'pending_approval').slice(0, 8);

  return (
    <div
      className={`h-full flex flex-col bg-gradient-to-b from-[#ffffff] via-[#f8fafc] to-[#f1f5f9] relative overflow-hidden transition-all ${
        flashRed ? 'ring-4 ring-inset ring-[#dc2626]' : ''
      }`}
    >
      {/* Supervisor Phone Header */}
      <div className="px-3.5 py-3 bg-white border-b border-[#e2e8f0] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${pending.length > 0 ? 'bg-[#fee2e2] text-[#dc2626]' : 'bg-[#e8f0fe] text-[#005298]'}`}>
            {pending.length > 0 ? <BellRing className="w-4 h-4 animate-bounce" /> : <Bell className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-[#0f172a] truncate">Shift Supervisor Console</div>
            <div className="text-[10px] text-[#64748b] truncate">Approver · Live Hazard Alerts</div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            onClick={() => {
              setSoundOn((v) => !v);
              if (!soundOn) playUrgentBeep();
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-bold border cursor-pointer ${
              soundOn
                ? 'bg-[#e6f4ea] border-[#a7f3d0] text-[#137333]'
                : 'bg-[#f1f5f9] border-[#cbd5e1] text-[#64748b]'
            }`}
            title="Toggle audible phone alert beep"
          >
            {soundOn ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
            {soundOn ? 'Beep ON' : 'Muted'}
          </button>
          <button
            onClick={() => playUrgentBeep()}
            className="px-2 py-1 rounded-full text-[10px] font-bold bg-[#f8fafc] border border-[#cbd5e1] text-[#334155] hover:border-[#dc2626] hover:text-[#dc2626] cursor-pointer"
            title="Test phone alert beep"
          >
            Test
          </button>
        </div>
      </div>

      {/* Live Status Strip */}
      <div className={`px-3.5 py-2 text-[10.5px] font-bold flex items-center justify-between border-b shrink-0 ${pending.length > 0 ? 'bg-[#fef2f2] text-[#b91c1c] border-[#fecaca]' : 'bg-[#f0fdf4] text-[#166534] border-[#bbf7d0]'}`}>
        <span className="flex items-center gap-1.5">
          <span className={`w-2 h-2 rounded-full ${pending.length > 0 ? 'bg-[#dc2626] animate-ping' : 'bg-[#16a34a]'}`} />
          {pending.length > 0
            ? `${pending.length} urgent request${pending.length > 1 ? 's' : ''} awaiting decision`
            : 'All clear · Listening for field alerts'}
        </span>
        <span className="text-[9.5px] font-mono opacity-80">LIVE SSE</span>
      </div>

      {statusMsg && (
        <div className="mx-3 mt-2 px-3 py-2 rounded-xl bg-[#e6f4ea] border border-[#a7f3d0] text-[#137333] text-[10.5px] font-bold flex items-center justify-between gap-2 shrink-0">
          <span>{statusMsg}</span>
          <button onClick={() => setStatusMsg(null)} className="cursor-pointer"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Pending & Recent Queue */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {/* Stage-1 Live Early-Warning Hazard Awareness Cards (Before formal ticket arrives!) */}
        {earlyAlerts.length > 0 && (
          <div className="space-y-2">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#b45309] px-1">
              ⚠️ Live Hazard In Progress ({earlyAlerts.length})
            </div>
            {earlyAlerts.map((al) => (
              <div
                key={al.alert_id}
                className="bg-[#fffbeb] rounded-2xl border-2 border-[#f59e0b] p-3 shadow-sm space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#d97706] text-white text-[9px] font-extrabold">
                    <AlertTriangle className="w-3 h-3" /> LIVE AWARENESS · {al.severity || 'HIGH'}
                  </span>
                  <button
                    onClick={() => setEarlyAlerts((prev) => prev.filter((x) => x.alert_id !== al.alert_id))}
                    className="text-[#92400e] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-xs font-extrabold text-[#0f172a] leading-snug">{al.title}</div>
                <div className="text-[10.5px] text-[#78350f] leading-snug">{al.summary}</div>
                {al.photo_url && (
                  <img src={al.photo_url} alt="Live hazard" className="w-full h-24 object-cover rounded-xl border border-[#fde68a]" />
                )}
                <div className="text-[9.5px] font-semibold text-[#92400e] flex items-center justify-between">
                  <span>👷 {al.reporter_name} · {al.site_id}</span>
                  <span>Worker following Vi safety steps…</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {pending.length === 0 && recent.length === 0 && earlyAlerts.length === 0 ? (
          <div className="mt-10 text-center px-4 space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-white border border-[#e2e8f0] mx-auto flex items-center justify-center text-[#005298] shadow-2xs">
              <Bell className="w-6 h-6" />
            </div>
            <div className="text-xs font-extrabold text-[#0f172a]">Standing By for Field Escalations</div>
            <p className="text-[11px] text-[#64748b] leading-relaxed">
              The instant a worker reports a Fire or Oil Spill on the left phone, this phone will <strong>beep audibly</strong> with a live awareness banner — and pop open the formal dispatch ticket when they submit.
            </p>
          </div>
        ) : (
          <>
            {pending.length > 0 && (
              <div className="space-y-2">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#dc2626] px-1">
                  Needs Immediate Action ({pending.length})
                </div>
                {pending.map((t) => (
                  <div
                    key={t.ticket_id}
                    onClick={() => setSelectedTicketId(t.ticket_id)}
                    className="bg-white rounded-2xl border-2 border-[#fca5a5] hover:border-[#dc2626] p-3 shadow-sm space-y-2 cursor-pointer transition"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#dc2626] text-white text-[9.5px] font-extrabold">
                        <ShieldAlert className="w-3 h-3" /> {t.priority || t.severity || 'P1'} · {t.ticket_id}
                      </span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedTicketId(t.ticket_id);
                        }}
                        className="text-[10px] font-bold text-[#1a73e8] underline cursor-pointer"
                      >
                        Open Ticket →
                      </button>
                    </div>
                    <div className="text-xs font-extrabold text-[#0f172a] leading-snug">{t.title}</div>
                    <div className="text-[10.5px] text-[#475569] leading-snug">{t.summary}</div>
                    {t.photo_url && (
                      /\.(mp4|webm|mov)(\?|$)/i.test(t.photo_url) ? (
                        <video
                          src={`${t.photo_url}#t=0.5`}
                          controls
                          muted
                          playsInline
                          preload="metadata"
                          onClick={(e) => e.stopPropagation()}
                          className="w-full h-28 object-cover rounded-xl border border-[#e2e8f0] bg-black"
                        />
                      ) : (
                        <img src={t.photo_url} alt="Field hazard" className="w-full h-24 object-cover rounded-xl border border-[#e2e8f0]" />
                      )
                    )}
                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-[#64748b]">
                      <span className="inline-flex items-center gap-1"><User className="w-3 h-3" /> {t.reporter_name}</span>
                      <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" /> {t.site_id}</span>
                      {t.sop_reference && <span className="inline-flex items-center gap-1 font-mono text-[#005298]"><FileText className="w-3 h-3" /> {t.sop_reference}</span>}
                    </div>
                    <div className="flex items-center gap-1.5 pt-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        disabled={busyId === t.ticket_id}
                        onClick={() => handleDecision(t, 'approve')}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-[#16a34a] hover:bg-[#15803d] text-white text-[11px] font-extrabold cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> {busyId === t.ticket_id ? 'Approving…' : 'Approve & Dispatch Team'}
                      </button>
                      <button
                        disabled={busyId === t.ticket_id}
                        onClick={() => handleDecision(t, 'reject')}
                        className="px-3 py-2 rounded-xl bg-[#f1f5f9] text-[#475569] hover:text-[#dc2626] text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                        title="Reject"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {recent.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#64748b] px-1">
                  Handled This Shift ({recent.length})
                </div>
                {recent.map((t) => (
                  <div
                    key={t.ticket_id}
                    onClick={() => setSelectedTicketId(t.ticket_id)}
                    className="bg-white rounded-xl border border-[#e2e8f0] hover:border-[#1a73e8] p-2.5 space-y-1 cursor-pointer transition"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono font-bold text-[#475569]">{t.ticket_id}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold ${
                          t.raw_status === 'approved' || t.raw_status === 'next_step' || t.raw_status === 'closed'
                            ? 'bg-[#e6f4ea] text-[#137333]'
                            : 'bg-[#f1f5f9] text-[#64748b]'
                        }`}
                      >
                        {t.status}
                      </span>
                    </div>
                    <div className="text-[11px] font-bold text-[#0f172a] leading-snug">{t.title}</div>
                    {t.continuous_learning_id && (
                      <div className="text-[9.5px] font-bold text-[#065f46] bg-[#ecfdf5] border border-[#a7f3d0] rounded-lg px-2 py-0.5 inline-block">
                        ✓ Stakeholder Report Ready · Saved to Vi KB ({t.continuous_learning_id})
                      </div>
                    )}
                    <div className="text-[9.5px] text-[#64748b] flex items-center justify-between gap-2">
                      <span>{t.reporter_name}{t.decided_by ? ` · by ${t.decided_by}` : ''}</span>
                      {t.report_html_url ? (
                        <a
                          href={t.report_html_url}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="text-[#1a73e8] font-bold underline"
                        >
                          Report ↗
                        </a>
                      ) : (
                        <span className="text-[#1a73e8] font-bold">Open →</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Full Enterprise Ticket Detail Interface right inside the Manager Phone */}
      {selectedTicketId && (() => {
        const sel = tickets.find((tk) => tk.ticket_id === selectedTicketId);
        if (!sel) return null;
        return (
          <TicketDetailSheet
            ticket={sel}
            isApprover={true}
            busy={busyId === sel.ticket_id}
            onClose={() => setSelectedTicketId(null)}
            onApprove={(tk, action) => void handleDecision(tk, 'approve', action || '')}
            onReject={(tk) => void handleDecision(tk, 'reject')}
            onOpenFormalReport={async (tk) => {
              if (tk.report_html_url) {
                window.open(tk.report_html_url, '_blank', 'noopener,noreferrer');
                return;
              }
              setBusyId(tk.ticket_id);
              const tab = window.open('', '_blank');
              if (tab) {
                tab.document.write(
                  '<!doctype html><html><head><title>Opening Vedanta Report…</title></head><body style="font-family:Inter,system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f8fafc;color:#0f172a;"><div style="text-align:center;"><div style="font-size:18px;font-weight:800;color:#005298;">Opening Vedanta Incident Report…</div><p style="font-size:13px;color:#475569;margin-top:8px;">Compiling evidence and saving to Vi continuous-learning knowledge base.</p></div></body></html>',
                );
              }
              try {
                const res = await fetch('/api/reports/new', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', 'X-Vi-Persona': 'APPROVER' },
                  body: JSON.stringify({ type: 'incident', ticket_id: tk.ticket_id }),
                });
                if (res.ok) {
                  const rep = await res.json();
                  if (tab) tab.location.href = rep.url;
                  else window.location.href = rep.url;
                  setStatusMsg(`✓ Report ${rep.report_id} opened & saved for continuous learning.`);
                  await fetchManagerTickets();
                } else {
                  if (tab) tab.close();
                  setStatusMsg('Could not open report right now — please try again.');
                }
              } catch {
                if (tab) tab.close();
                setStatusMsg('Could not open report right now — please try again.');
              } finally {
                setBusyId(null);
              }
            }}
          />
        );
      })()}

      {/* INCOMING URGENT RED POP-UP ALERT MODAL (INSIDE MANAGER PHONE!) */}
      {incomingAlert && (
        <div className="absolute inset-0 z-50 bg-[#0f172a]/70 backdrop-blur-xs flex items-center justify-center p-3">
          <div className="w-full bg-white rounded-3xl border-2 border-[#dc2626] shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="bg-[#dc2626] text-white px-4 py-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 animate-pulse shrink-0" />
                <div>
                  <div className="text-[10px] font-extrabold uppercase tracking-wider opacity-90">
                    Incoming Field Escalation · {incomingAlert.severity || 'P1'}
                  </div>
                  <div className="text-xs font-extrabold">{incomingAlert.ticket_id}</div>
                </div>
              </div>
              <button
                onClick={() => setIncomingAlert(null)}
                className="w-7 h-7 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3">
              <div className="text-sm font-extrabold text-[#0f172a] leading-snug">{incomingAlert.title}</div>
              <p className="text-[11.5px] text-[#334155] leading-relaxed bg-[#fef2f2] border border-[#fecaca] rounded-xl p-2.5">
                {incomingAlert.summary}
              </p>

              {incomingAlert.photo_url && (
                /\.(mp4|webm|mov)(\?|$)/i.test(incomingAlert.photo_url) ? (
                  <video
                    src={incomingAlert.photo_url}
                    controls
                    playsInline
                    className="w-full max-h-36 rounded-xl border border-[#e2e8f0] bg-black"
                  />
                ) : (
                  <img
                    src={incomingAlert.photo_url}
                    alt="Reported field photo"
                    className="w-full h-32 object-cover rounded-xl border border-[#e2e8f0]"
                  />
                )
              )}

              <div className="grid grid-cols-2 gap-2 text-[10.5px] bg-[#f8fafc] rounded-xl p-2.5 border border-[#e2e8f0]">
                <div>
                  <div className="text-[9px] font-bold uppercase text-[#64748b]">Reported By</div>
                  <div className="font-bold text-[#0f172a]">{incomingAlert.reporter_name}</div>
                </div>
                <div>
                  <div className="text-[9px] font-bold uppercase text-[#64748b]">Location / SOP</div>
                  <div className="font-bold text-[#005298]">{incomingAlert.site_id} · {incomingAlert.sop_reference || 'HSE'}</div>
                </div>
              </div>

              <input
                value={popupCorrective}
                onChange={(e) => setPopupCorrective(e.target.value)}
                placeholder="Corrective Actions / Dispatch Instructions (optional)..."
                className="w-full text-[11px] px-3 py-2 rounded-xl border border-[#fca5a5] bg-[#fffafa] text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none focus:border-[#dc2626]"
              />

              <div className="flex flex-col gap-2 pt-1">
                <button
                  disabled={busyId === incomingAlert.ticket_id}
                  onClick={() => handleDecision(incomingAlert, 'approve', popupCorrective.trim())}
                  className="w-full py-2.5 rounded-2xl bg-[#16a34a] hover:bg-[#15803d] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" /> Approve &amp; Dispatch Team
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    disabled={busyId === incomingAlert.ticket_id}
                    onClick={() => handleDecision(incomingAlert, 'reject')}
                    className="py-2 rounded-xl bg-[#f1f5f9] text-[#dc2626] text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Reject
                  </button>
                  <button
                    onClick={() => playUrgentBeep()}
                    className="py-2 rounded-xl bg-[#f1f5f9] text-[#334155] text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" /> Replay Alert
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
