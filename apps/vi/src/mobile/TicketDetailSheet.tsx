import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  MapPin,
  Shield,
  User,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import type { TicketRecord } from '../types/saathi';

interface Props {
  ticket: TicketRecord;
  isApprover: boolean;
  busy?: boolean;
  onClose: () => void;
  onApprove?: (t: TicketRecord, correctiveAction?: string) => void;
  onAck?: (t: TicketRecord) => void;
  onReject?: (t: TicketRecord) => void;
  onCloseJob?: (t: TicketRecord, fix: string) => void;
  onOpenFormalReport?: (t: TicketRecord) => void;
}

/**
 * Full Enterprise Ticket Detail Interface (distinct from printable Formal Reports):
 * Shows routing queue, dispatch target, live status & timeline, attached evidence photos/videos,
 * worker safety checklist steps completed, SOP citations, and role-based Manager actions.
 */
export const TicketDetailSheet: React.FC<Props> = ({
  ticket,
  isApprover,
  busy = false,
  onClose,
  onApprove,
  onReject,
  onCloseJob,
  onOpenFormalReport,
}) => {
  const [zoomPhoto, setZoomPhoto] = useState<string | null>(null);
  const [fixNote, setFixNote] = useState('');
  const [correctiveNote, setCorrectiveNote] = useState(ticket.corrective_action || '');

  const attachments = (ticket.attachments && ticket.attachments.length > 0
    ? ticket.attachments
    : ticket.photo_url
      ? [ticket.photo_url]
      : []
  ).filter((u) => u && (u.startsWith('/') || u.startsWith('http')));

  const isPending = ticket.raw_status === 'pending_approval';
  const isApproved = ticket.raw_status === 'approved' || ticket.raw_status === 'next_step';
  const isClosed = ticket.raw_status === 'closed';
  const prio = ticket.priority || (ticket.severity === 'HIGH' ? 'P1' : ticket.severity === 'LOW' ? 'P3' : 'P2');

  const statusTone = isPending
    ? 'bg-[#fef3c7] text-[#92400e] border-[#fde68a]'
    : isApproved
      ? 'bg-[#e6f4ea] text-[#137333] border-[#a7f3d0]'
      : isClosed
        ? 'bg-[#e8f0fe] text-[#1a56db] border-[#bfdbfe]'
        : 'bg-[#fee2e2] text-[#b91c1c] border-[#fecaca]';

  const prioTone =
    prio === 'P1'
      ? 'bg-[#dc2626] text-white'
      : prio === 'P2'
        ? 'bg-[#d97706] text-white'
        : 'bg-[#0284c7] text-white';

  return (
    <div className="vi-ticket-detail absolute inset-0 z-50 bg-[#f8fafc] flex flex-col overflow-hidden">
      {/* Header Bar */}
      <div className="px-3.5 py-3 bg-white border-b border-[#e2e8f0] flex items-center justify-between gap-2 shrink-0">
        <button
          onClick={onClose}
          className="inline-flex items-center gap-1 text-xs font-bold text-[#005298] cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Back to Tickets
        </button>
        <span className="text-[11px] font-mono font-extrabold text-[#0f172a]">{ticket.ticket_id}</span>
        <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-extrabold ${prioTone}`}>{prio}</span>
      </div>

      {/* Scrollable Ticket Body */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
        {/* Title + Live Status Card */}
        <div className="bg-white rounded-2xl border border-[#e2e8f0] p-3.5 space-y-2 shadow-2xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold border ${statusTone}`}>
              {isPending
                ? '⏳ PENDING MANAGER APPROVAL'
                : isApproved
                  ? '✓ APPROVED · CREW DISPATCHED'
                  : isClosed
                    ? '✓ CLOSED & VERIFIED'
                    : ticket.status}
            </span>
            <span className="text-[10px] text-[#64748b] font-mono">
              {ticket.created_at ? new Date(ticket.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : 'Just now'}
            </span>
          </div>
          <h3 className="text-sm font-extrabold text-[#0f172a] leading-snug">{ticket.title}</h3>
          <p className="text-xs text-[#334155] leading-relaxed">{ticket.summary}</p>
        </div>

        {/* Routing, Queue & Dispatch Details (Real Ticket Metadata Grid) */}
        <div className="bg-white rounded-2xl border border-[#e2e8f0] p-3.5 space-y-2 shadow-2xs">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#005298]">
            Ticket Routing &amp; Dispatch Details
          </div>
          <div className="grid grid-cols-2 gap-2.5 text-[11px]">
            <div className="bg-[#f8fafc] rounded-xl p-2 border border-[#f1f5f9]">
              <div className="text-[9.5px] font-bold uppercase text-[#64748b]">Assigned Queue</div>
              <div className="font-bold text-[#0f172a] mt-0.5">{ticket.queue_name || ticket.approver || 'HSE & Shift Control'}</div>
            </div>
            <div className="bg-[#f8fafc] rounded-xl p-2 border border-[#f1f5f9]">
              <div className="text-[9.5px] font-bold uppercase text-[#64748b]">Approver / Manager</div>
              <div className="font-bold text-[#0f172a] mt-0.5">{ticket.decided_by || ticket.approver || 'Supervisor on duty'}</div>
            </div>
            <div className="bg-[#f8fafc] rounded-xl p-2 border border-[#f1f5f9]">
              <div className="text-[9.5px] font-bold uppercase text-[#64748b] flex items-center gap-1"><User className="w-3 h-3" /> Raised By</div>
              <div className="font-bold text-[#0f172a] mt-0.5">{ticket.reporter_name || 'Ground Worker'}</div>
            </div>
            <div className="bg-[#f8fafc] rounded-xl p-2 border border-[#f1f5f9]">
              <div className="text-[9.5px] font-bold uppercase text-[#64748b] flex items-center gap-1"><MapPin className="w-3 h-3" /> Site &amp; Asset</div>
              <div className="font-bold text-[#0f172a] mt-0.5">{[ticket.site_id, ticket.asset_id].filter(Boolean).join(' · ') || 'SITE-RA'}</div>
            </div>
            <div className="bg-[#f8fafc] rounded-xl p-2 border border-[#f1f5f9]">
              <div className="text-[9.5px] font-bold uppercase text-[#64748b] flex items-center gap-1"><Wrench className="w-3 h-3" /> Ticket Type</div>
              <div className="font-bold text-[#0f172a] mt-0.5 capitalize">{(ticket.ticket_type || 'hazard_report').replace(/_/g, ' ')}</div>
            </div>
            <div className="bg-[#f8fafc] rounded-xl p-2 border border-[#f1f5f9]">
              <div className="text-[9.5px] font-bold uppercase text-[#64748b] flex items-center gap-1"><Shield className="w-3 h-3" /> Verified SOP</div>
              <div className="font-bold text-[#005298] font-mono mt-0.5">{ticket.sop_reference || 'VSI-HSE-SOP-01'}</div>
            </div>
          </div>

          {(ticket.next || ticket.done_label || ticket.corrective_action) && (
            <div className="rounded-xl bg-[#eef4ff] border border-[#bfdbfe] px-3 py-2 text-[11px] text-[#0b3d91] space-y-1">
              {(ticket.next || ticket.done_label) && (
                <div><strong>Dispatch Status:</strong> {ticket.done_label || ticket.next}</div>
              )}
              {ticket.corrective_action && (
                <div><strong>Corrective Actions / Instructions:</strong> {ticket.corrective_action}</div>
              )}
            </div>
          )}
        </div>

        {/* Role-Based Supervisor Approval & Dispatch Actions (Positioned high for immediate 1-tap dispatch!) */}
        {isApprover && isPending && (
          <div className="bg-[#fef2f2] rounded-2xl border-2 border-[#fca5a5] p-3.5 space-y-2.5 shadow-xs">
            <div className="text-[10.5px] font-extrabold text-[#b91c1c] flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" /> Supervisor Approval &amp; Team Dispatch
            </div>
            <input
              value={correctiveNote}
              onChange={(e) => setCorrectiveNote(e.target.value)}
              placeholder="Corrective Actions / Dispatch Instructions (optional)..."
              className="w-full text-xs px-3 py-2 rounded-xl border border-[#fca5a5] bg-white text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none focus:border-[#dc2626]"
            />
            <div className="flex gap-2">
              {onApprove && (
                <button
                  disabled={busy}
                  onClick={() => onApprove(ticket, correctiveNote.trim())}
                  className="flex-1 py-2.5 rounded-xl bg-[#16a34a] hover:bg-[#15803d] text-white text-xs font-extrabold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" /> Approve &amp; Dispatch Team
                </button>
              )}
              {onReject && (
                <button
                  disabled={busy}
                  onClick={() => onReject(ticket)}
                  className="px-3 py-2.5 rounded-xl bg-white border border-[#e2e8f0] text-[#dc2626] text-xs font-bold flex items-center gap-1 cursor-pointer"
                >
                  <XCircle className="w-4 h-4" /> Reject
                </button>
              )}
            </div>
          </div>
        )}

        {/* Attached Field Evidence Photos & Videos */}
        {attachments.length > 0 && (
          <div className="bg-white rounded-2xl border border-[#e2e8f0] p-3.5 space-y-2 shadow-2xs">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#0f172a] flex items-center gap-1.5">
              <ImageIcon className="w-3.5 h-3.5 text-[#1a73e8]" /> Attached Field Evidence ({attachments.length})
            </div>
            <div className="grid grid-cols-2 gap-2">
              {attachments.map((url, idx) => {
                const isVid = /\.(mp4|webm|mov)(\?|$)/i.test(url);
                return isVid ? (
                  <div
                    key={idx}
                    className="col-span-2 rounded-xl overflow-hidden border border-[#e2e8f0] bg-black"
                  >
                    <video src={url} controls playsInline preload="metadata" className="w-full max-h-52 object-contain" />
                  </div>
                ) : (
                  <button
                    key={idx}
                    onClick={() => setZoomPhoto(url)}
                    className="rounded-xl overflow-hidden border border-[#e2e8f0] bg-[#f8fafc] hover:border-[#1a73e8] cursor-pointer"
                  >
                    <img src={url} alt={`Evidence ${idx + 1}`} className="w-full h-28 object-cover block" />
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Completed Safety Steps Carried Over from Worker Chat */}
        {Array.isArray(ticket.completed_steps) && ticket.completed_steps.length > 0 && (
          <div className="bg-white rounded-2xl border border-[#e2e8f0] p-3.5 space-y-1.5 shadow-2xs">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#137333]">
              ✓ Safety Steps Completed by Worker ({ticket.completed_steps.length})
            </div>
            <ul className="space-y-1">
              {ticket.completed_steps.map((st, idx) => (
                <li key={idx} className="text-[11px] text-[#1e293b] flex items-start gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#16a34a] shrink-0 mt-0.5" />
                  <span>{st}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Live Audit Timeline */}
        <div className="bg-white rounded-2xl border border-[#e2e8f0] p-3.5 space-y-2 shadow-2xs">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-[#475569] flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" /> Ticket Lifecycle &amp; Audit Log
          </div>
          <div className="space-y-2 pl-2 border-l-2 border-[#e2e8f0]">
            {(ticket.timeline && ticket.timeline.length > 0
              ? ticket.timeline
              : [{ at: ticket.created_at, status: ticket.raw_status || 'created', by: ticket.reporter_name, note: 'Ticket submitted to Manager queue' }]
            ).map((ev, i) => (
              <div key={i} className="relative pl-3 text-[11px]">
                <span className="w-2 h-2 rounded-full bg-[#1a73e8] absolute -left-[13px] top-1.5" />
                <div className="font-bold text-[#0f172a] capitalize">
                  {(ev.status || 'update').replace(/_/g, ' ')} {ev.by ? `· ${ev.by}` : ''}
                </div>
                {ev.note && <div className="text-[#475569] text-[10.5px]">{ev.note}</div>}
                {ev.at && <div className="text-[9.5px] text-[#94a3b8] font-mono">{new Date(ev.at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</div>}
              </div>
            ))}
          </div>
        </div>

        {/* Separate Formal Stakeholder Report */}
        <div className="bg-white rounded-2xl border border-[#e2e8f0] p-3 space-y-2 shadow-2xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-[#e8f0fe] text-[#1a73e8] flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-extrabold text-[#0f172a]">Formal Incident &amp; Dispatch Report</div>
                <div className="text-[9.5px] text-[#64748b] truncate">Printable HSE incident report with photo/video evidence &amp; GPS telemetry</div>
              </div>
            </div>
            {ticket.report_html_url ? (
              <a
                href={ticket.report_html_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#005298] text-white text-[10px] font-bold shrink-0"
              >
                Open Report <ExternalLink className="w-3 h-3" />
              </a>
            ) : onOpenFormalReport ? (
              <button
                disabled={busy}
                onClick={() => onOpenFormalReport(ticket)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#005298] text-white text-[10px] font-bold shrink-0 cursor-pointer disabled:opacity-50"
              >
                {busy ? 'Opening…' : 'Open Report'} <ExternalLink className="w-3 h-3" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Close Job & Record Fix (after approved/dispatched) */}
        {isApproved && onCloseJob && (
          <div className="bg-white rounded-2xl border border-[#e2e8f0] p-3.5 space-y-2">
            <div className="text-[10.5px] font-extrabold text-[#0f172a]">Close Ticket &amp; Record Resolution</div>
            <div className="flex gap-2">
              <input
                value={fixNote}
                onChange={(e) => setFixNote(e.target.value)}
                placeholder="What fixed it? (e.g. Fire extinguished with CO2 & panel isolated)"
                className="flex-1 text-xs px-3 py-2 rounded-xl border border-[#dadce0]"
              />
              <button
                disabled={busy || !fixNote.trim()}
                onClick={() => {
                  onCloseJob(ticket, fixNote.trim());
                  setFixNote('');
                }}
                className="px-3.5 py-2 rounded-xl bg-[#005298] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Photo Lightbox */}
      {zoomPhoto && (
        <div
          className="absolute inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setZoomPhoto(null)}
        >
          <button
            onClick={() => setZoomPhoto(null)}
            className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white text-[#0f172a] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
          <img src={zoomPhoto} alt="Field evidence" className="max-w-full max-h-[85vh] rounded-xl object-contain" />
        </div>
      )}
    </div>
  );
};
