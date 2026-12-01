// I-30 offline views: the status strip, the waiting-capture cards in the chat, and the worker's offline pack.
import React, { useEffect, useState } from 'react';
import { CloudOff, FileText, Mic, RefreshCw, Trash2, Wifi, Wrench } from 'lucide-react';
import { storageSummary, type FieldPack, type OutboxItem } from '../platform/offline';

export interface OfflineProps {
  offline: boolean;
  simulated: boolean;
  outbox: OutboxItem[]; // waiting captures in this chat
  outboxCount: number; // waiting captures in all chats
  fieldPack?: FieldPack;
  onToggleSimulated: () => void;
  onRetry: (id: string) => void;
  onDiscard: (id: string) => void | Promise<void>;
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** One slim line under the header: offline, or captures being sent. Hidden when online with nothing waiting. */
export const OfflineStrip: React.FC<{ o?: OfflineProps; onOpenPack: () => void }> = ({ o, onOpenPack }) => {
  if (!o || (!o.offline && o.outboxCount === 0)) return null;
  return (
    <div
      className={`vi-offline-strip mx-4 mb-1 px-3 py-1.5 rounded-full text-[10.5px] font-bold flex items-center justify-between gap-2 shrink-0 ${
        o.offline ? 'bg-[#fef7e0] text-[#8a4b00] border border-[#fde68a]' : 'bg-[#e8f0fe] text-[#1a56db] border border-[#bfdbfe]'
      }`}
    >
      <span className="flex items-center gap-1.5 min-w-0">
        {o.offline ? <CloudOff className="w-3.5 h-3.5 shrink-0" /> : <RefreshCw className="w-3.5 h-3.5 shrink-0 animate-spin" />}
        <span className="truncate">
          {o.offline
            ? `Offline${o.simulated ? ' (simulated)' : ''} · ${o.outboxCount ? `${o.outboxCount} saved, sent when online` : 'captures are saved on this phone'}`
            : `Back online · sending ${o.outboxCount}…`}
        </span>
      </span>
      <button onClick={onOpenPack} className="shrink-0 underline cursor-pointer">Offline pack</button>
    </div>
  );
};

/** Captures waiting on this phone, shown in the chat where they were made, plus Vi's fixed offline reply. */
export const OutboxCards: React.FC<{ o?: OfflineProps; firstName: string; onOpenPack: () => void }> = ({ o, firstName, onOpenPack }) => {
  if (!o || o.outbox.length === 0) return null;
  const primary = o.fieldPack?.sops.find((s) => s.primary) || o.fieldPack?.sops[0];
  return (
    <>
      {o.outbox.map((it) => (
        <div key={it.id} className="vi-outbox-card vi-user-bubble flow-card rounded-3xl p-3 text-xs bg-[#e8f0fe] text-[#0f172a] border border-[#d2e3fc] ml-8 shadow-2xs">
          <div className="text-[10px] font-bold opacity-70 mb-1">{firstName} · {hhmm(it.captured_at)}</div>
          <div className="flex items-center gap-2.5">
            {it.kind === 'media' && it.media_kind === 'photo' && it.preview_url && <img src={it.preview_url} alt="Saved capture" className="w-14 h-14 rounded-xl object-cover shrink-0" />}
            {it.kind === 'media' && it.media_kind === 'video' && it.preview_url && <video src={it.preview_url} muted className="w-20 h-14 rounded-xl object-cover bg-black shrink-0" />}
            {(it.kind === 'voice' || it.media_kind === 'sound') && <span className="w-10 h-10 rounded-xl bg-white flex items-center justify-center shrink-0"><Mic className="w-4 h-4 text-[#1a73e8]" /></span>}
            {it.media_kind === 'document' && <span className="w-10 h-10 rounded-xl bg-white flex items-center justify-center shrink-0"><FileText className="w-4 h-4 text-[#1a73e8]" /></span>}
            <div className="min-w-0 flex-1">
              <div className="font-medium break-words">
                {it.message || (it.kind === 'voice' ? 'Voice message' : it.media_kind === 'video' ? 'Video' : it.media_kind === 'sound' ? 'Sound recording' : it.media_kind === 'document' ? 'Document' : 'Photo')}
              </div>
              <div className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                it.status === 'failed' ? 'bg-[#fef2f2] text-[#b91c1c]' : it.status === 'sending' ? 'bg-white text-[#1a56db]' : 'bg-[#fef7e0] text-[#8a4b00]'}`}>
                {it.status === 'failed' ? "Couldn't send" : it.status === 'sending' ? 'Sending to Vi…' : 'Saved offline · sent when online'}
              </div>
            </div>
          </div>
          {it.status === 'failed' && (
            <div className="mt-2 flex gap-2">
              <button onClick={() => o.onRetry(it.id)} className="px-2.5 py-1 rounded-full bg-white text-[#1a56db] text-[10.5px] font-bold cursor-pointer">Try again</button>
              <button onClick={() => void o.onDiscard(it.id)} className="px-2.5 py-1 rounded-full bg-white text-[#b91c1c] text-[10.5px] font-bold cursor-pointer inline-flex items-center gap-1"><Trash2 className="w-3 h-3" /> Remove</button>
            </div>
          )}
        </div>
      ))}
      <div className="vi-offline-reply flow-card rounded-3xl p-3.5 text-xs leading-relaxed bg-white/95 border border-[#fde68a] text-[#0f172a] shadow-sm">
        <div className="text-[10px] font-bold opacity-70 mb-1.5 flex items-center gap-1.5">Vi <span className="px-1.5 py-0.5 rounded-full bg-[#fef7e0] text-[#8a4b00]">Offline · not checked yet</span></div>
        <p className="font-medium">{o.fieldPack?.offline_rule || 'No network: Vi cannot check this now. Stop, make the area safe, follow the verified SOP and ask your supervisor. Your capture is saved and is sent automatically when you are back online.'}</p>
        {primary && (
          <button onClick={onOpenPack} className="mt-2 px-3 py-1.5 rounded-full bg-[#e6f4ea] text-[#188038] text-[11px] font-bold cursor-pointer">
            ✓ Open safety-checked SOP · {primary.title}
          </button>
        )}
      </div>
    </>
  );
};

/** The offline pack: what this worker can look up with no network, and what is waiting to be sent. */
export const FieldPackView: React.FC<{ o?: OfflineProps; onBack: () => void }> = ({ o, onBack }) => {
  const [open, setOpen] = useState<string | null>(null);
  const [store, setStore] = useState<{ usedMb: number; quotaMb: number } | null>(null);
  useEffect(() => { void storageSummary().then(setStore); }, [o?.fieldPack?.version, o?.outboxCount]);
  const p = o?.fieldPack;
  return (
    <div className="vi-fieldpack flex flex-col gap-2.5 pt-1">
      <div className="flex items-center justify-between">
        <div className="text-sm font-bold text-[#0f172a]">Offline pack</div>
        <button onClick={onBack} className="text-xs font-semibold text-[#4285f4] cursor-pointer">Back</button>
      </div>
      <div className="flow-card rounded-2xl p-3 bg-white border border-[#e2e8f0] text-[11px] text-[#334155] flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 font-semibold">
          {o?.offline ? <CloudOff className="w-4 h-4 text-[#b45309]" /> : <Wifi className="w-4 h-4 text-[#188038]" />}
          {o?.offline ? 'Offline' : 'Online'} · {o?.outboxCount ?? 0} waiting
        </span>
        <button onClick={o?.onToggleSimulated} className={`vi-sim-offline px-2.5 py-1 rounded-full text-[10.5px] font-bold cursor-pointer ${o?.simulated ? 'bg-[#fef7e0] text-[#8a4b00]' : 'bg-[#f1f5f9] text-[#334155]'}`}>
          {o?.simulated ? 'Stop simulating offline' : 'Simulate offline'}
        </button>
      </div>
      {!p ? (
        <div className="text-[11px] text-[#64748b]">The pack downloads the next time this phone is online.</div>
      ) : (
        <>
          <div className="text-[10.5px] text-[#64748b]">
            Saved on this phone {p.saved_at ? `at ${hhmm(p.saved_at)}` : ''} · version {p.version.slice(0, 8)}{store ? ` · ${store.usedMb} MB used` : ''}. Only safety-verified SOP lines; Vi's AI checks need a network.
          </div>
          {p.sops.map((s) => (
            <div key={s.sop_id} className="flow-card rounded-2xl bg-white border border-[#e2e8f0] overflow-hidden">
              <button onClick={() => setOpen(open === s.sop_id ? null : s.sop_id)} className="w-full text-left px-3 py-2.5 flex items-center justify-between gap-2 cursor-pointer">
                <span className="min-w-0">
                  <span className="block text-[11.5px] font-bold text-[#0f172a] truncate">{s.title}</span>
                  <span className="block text-[10px] text-[#188038] font-semibold">✓ Safety-verified · {s.sop_id}{s.primary ? ' · your job' : ''}</span>
                </span>
                <span className="text-[10px] text-[#64748b] shrink-0">{open === s.sop_id ? 'Hide' : 'Open'}</span>
              </button>
              {open === s.sop_id && (
                <div className="px-3 pb-3 flex flex-col gap-1">
                  {s.lines.map((ln) => (
                    <div key={ln.line_id} className={`text-[11px] leading-snug ${ln.kind === 'heading' ? 'font-bold text-[#0f172a] mt-1.5' : ln.kind === 'nogo' ? 'text-[#b91c1c] font-semibold' : 'text-[#334155]'}`}>
                      {ln.text}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
          {p.machine && (
            <div className="flow-card rounded-2xl p-3 bg-white border border-[#e2e8f0] text-[11px] text-[#334155]">
              <div className="font-bold text-[#0f172a] flex items-center gap-1.5"><Wrench className="w-3.5 h-3.5" /> {p.machine.name}</div>
              <div className="mt-0.5">{[p.machine.oem, p.machine.model, p.machine.zone].filter(Boolean).join(' · ')}</div>
              {p.machine.last_service && <div>Last service: {p.machine.last_service}</div>}
            </div>
          )}
          {p.past_fixes.length > 0 && (
            <div className="flow-card rounded-2xl p-3 bg-white border border-[#e2e8f0] text-[11px] text-[#334155] flex flex-col gap-1.5">
              <div className="font-bold text-[#0f172a]">Past fixes on this machine</div>
              {p.past_fixes.map((f) => (
                <div key={f.card_id}><b>{f.symptom}</b> — {f.fix}{f.date ? ` (${f.date})` : ''}</div>
              ))}
            </div>
          )}
          {p.approval_route.approver && (
            <div className="text-[10.5px] text-[#64748b]">Requests go to {p.approval_route.approver} when you are back online.</div>
          )}
        </>
      )}
    </div>
  );
};
