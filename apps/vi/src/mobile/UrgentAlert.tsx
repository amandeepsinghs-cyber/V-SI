// merge.md P5 · urgent request alert for approvers (idea from Zuhaib's "red wake-up alert", rebuilt on our Firestore requests).
// Shown on the approver's / ops head's screen while a HIGH-priority request waits. It is a simulated phone notification:
// "Acknowledge" only records that the supervisor has seen it (timeline); approve / reject still decide the request.
// Nothing is dispatched or sent anywhere from here.
import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import type { TicketRecord, UserProfile } from '../types/saathi';
import { api } from '../platform/api';

const minutesSince = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));

export const UrgentAlert: React.FC<{ user: UserProfile | null; tickets: TicketRecord[]; onOpen: () => void }> = ({ user, tickets, onOpen }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 30000); // refresh "waiting N min"
    return () => window.clearInterval(t);
  }, []);
  if (!user || user.role === 'ground_worker') return null;
  const role = localStorage.getItem('vi_role') || '';
  const urgent = tickets.filter(
    (t: any) => t.raw_status === 'pending_approval' && t.severity === 'HIGH' && !t.acknowledged_by && (!role || role === t.approver),
  );
  if (!urgent.length) return null;
  const t: any = urgent[0];
  const ack = async () => {
    setBusy(t.ticket_id);
    try {
      await api.acknowledgeTicket(t.ticket_id);
      window.dispatchEvent(new Event('vi-refresh'));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="vi-urgent-alert mx-4 mb-2 rounded-2xl border border-[#f5c2c0] bg-[#fdecea] text-[#8c1d18] shadow-sm overflow-hidden shrink-0" role="alert">
      <div className="px-3 py-2 flex items-start gap-2.5">
        <span className="mt-0.5 w-7 h-7 rounded-full bg-[#d93025] text-white flex items-center justify-center shrink-0 animate-pulse">
          <AlertTriangle className="w-4 h-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-extrabold uppercase tracking-wide">
            Urgent request waiting{urgent.length > 1 ? ` · ${urgent.length}` : ''}
          </div>
          <div className="text-[12px] font-bold text-[#5f1410] truncate">{t.ticket_id} · {t.title}</div>
          <div className="text-[10.5px] text-[#8c1d18]">
            From {t.reporter_name || 'a worker'} · waiting {minutesSince(t.created_at)} min · for {t.approver || 'the approver'}
          </div>
          <div className="text-[9.5px] text-[#a1423b] mt-0.5">Simulated phone notification · nothing is dispatched from here</div>
        </div>
      </div>
      <div className="flex border-t border-[#f5c2c0]">
        <button onClick={ack} disabled={busy === t.ticket_id} className="vi-urgent-ack flex-1 py-1.5 text-[11.5px] font-bold hover:bg-[#fad2cf] cursor-pointer inline-flex items-center justify-center gap-1">
          <Check className="w-3.5 h-3.5" /> {busy === t.ticket_id ? 'Saving…' : 'Acknowledge'}
        </button>
        <button onClick={onOpen} className="vi-urgent-open flex-1 py-1.5 text-[11.5px] font-bold border-l border-[#f5c2c0] hover:bg-[#fad2cf] cursor-pointer">
          Open to approve or reject
        </button>
      </div>
    </div>
  );
};
