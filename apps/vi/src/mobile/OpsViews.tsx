import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

/** Supervisor and machine views restored from the previous Vi (HARMONY_GUIDE W15–W17), in the new light look. */

/** Machine diagram with the suspected component highlighted (inline SVG, hotspot by element id). */
export const Diagram: React.FC<{ url: string; hotspot?: string | null; fault?: boolean }> = ({ url, hotspot, fault }) => {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    void fetch(url)
      .then((r) => (r.ok ? r.text() : ''))
      .then((t) => setSvg(t.startsWith('<svg') || t.includes('<svg') ? t : ''))
      .catch(() => setSvg(''));
  }, [url]);
  const colour = fault ? '#d93025' : '#188038';
  const css = hotspot ? `.vi-diagram #${hotspot}{stroke:${colour} !important;filter:drop-shadow(0 0 6px ${colour});animation:vi-pulse 1.4s ease-in-out infinite}` : '';
  return (
    <div className="vi-diagram rounded-2xl border border-[#e2e8f0] bg-[#f8fafc] p-2">
      <style>{`${css} @keyframes vi-pulse{50%{opacity:.45}} .vi-diagram svg{width:100%;height:auto;max-height:260px}`}</style>
      {svg ? <div dangerouslySetInnerHTML={{ __html: svg }} /> : <div className="text-[11px] text-[#64748b] p-3">Diagram not available.</div>}
    </div>
  );
};

/** Machine sheet: card, live signals (synthetic), diagram with hotspot, governing SOP, past fixes, spares. */
export const MachineSheet: React.FC<{ assetId: string; hotspot?: string | null; fault?: boolean; onClose: () => void; onOpenSop?: (sopId: string) => void }> = ({
  assetId,
  hotspot,
  fault,
  onClose,
  onOpenSop,
}) => {
  const [a, setA] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    fetch(`/api/v2/assets/${encodeURIComponent(assetId)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setA)
      .catch(() => setErr('This machine could not be opened right now.'));
  }, [assetId]);
  const row = (k: string, v: any) =>
    v ? (
      <div className="flex justify-between gap-3 py-0.5">
        <span className="text-[#64748b]">{k}</span>
        <span className="font-semibold text-right">{String(v)}</span>
      </div>
    ) : null;
  return (
    <div className="vi-machine-sheet absolute inset-0 z-[70] bg-black/40 flex items-end" onClick={onClose}>
      <div className="w-full max-h-[90%] bg-white rounded-t-[24px] flex flex-col shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="px-4 pt-3 pb-2 border-b border-[#e2e8f0] flex items-start justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#005298]">Machine · {assetId}</div>
            <div className="text-sm font-bold text-[#0f172a] leading-snug">{a?.name || 'Opening…'}</div>
            <div className="text-[10px] text-[#64748b]">Demo data (synthetic asset register)</div>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-[#f1f5f9] flex items-center justify-center cursor-pointer shrink-0" aria-label="Close machine">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-4 py-3 space-y-3 text-[11.5px] text-[#334155]">
          {err && <div className="text-[#b91c1c]">{err}</div>}
          {a && (
            <>
              {a.diagramUrl && <Diagram url={a.diagramUrl} hotspot={hotspot} fault={fault} />}
              {hotspot && <div className="text-[10.5px] text-[#64748b]">Highlighted: {(a.components || []).find((c: any) => c.hotspot === hotspot)?.name || hotspot}</div>}
              <div className="rounded-2xl border border-[#e2e8f0] p-3">
                {row('Criticality', a.criticality)}
                {row('Model', a.model)}
                {row('Serial', a.serialNumber)}
                {row('Location', a.zone || a.site)}
                {row('Last service', a.lastService)}
                {(a.openWorkOrders || []).map((w: string) => row('Open work order', w))}
              </div>
              {(a.signals || []).length > 0 && (
                <div className="rounded-2xl border border-[#e2e8f0] p-3 space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748b]">Signals (synthetic)</div>
                  {(a.signals || []).map((s: any) => {
                    const pct = Math.max(0, Math.min(100, ((s.value - s.min) / (s.max - s.min || 1)) * 100));
                    return (
                      <div key={s.signal} className="flex items-center gap-2">
                        <span className="w-28 shrink-0">{s.signal.replace(/_/g, ' ')}</span>
                        <span className="flex-1 h-1.5 rounded-full bg-[#e2e8f0] overflow-hidden">
                          <span className={`block h-full ${s.alert ? 'bg-[#d93025]' : 'bg-[#1a73e8]'}`} style={{ width: `${pct}%` }} />
                        </span>
                        <span className={`w-20 text-right font-mono text-[10.5px] ${s.alert ? 'text-[#d93025] font-bold' : ''}`}>
                          {s.value} {s.unit}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
              {a.sop?.sopId && (
                <button onClick={() => onOpenSop?.(a.sop.sopId)} className="w-full text-left rounded-2xl border border-[#e2e8f0] p-3 hover:border-[#005298] cursor-pointer">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748b]">Governing SOP</div>
                  <div className="font-semibold text-[#005298]">{a.sop.sopId}</div>
                  <div className="text-[10.5px]">{a.sop.title} · ✓ safety-verified</div>
                </button>
              )}
              {(a.pastFixes || []).length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748b]">How it was fixed before</div>
                  {(a.pastFixes || []).map((d: any) => (
                    <div key={d.cardId} className="rounded-2xl border border-[#d2e3fc] bg-[#f5f9ff] p-2.5">
                      <div className="text-[10px] font-bold text-[#1a73e8]">{d.cardId} · {d.date}</div>
                      <div><b>Seen:</b> {d.symptom}</div>
                      <div><b>Fix:</b> {d.verifiedFix}</div>
                    </div>
                  ))}
                </div>
              )}
              {(a.parts || []).length > 0 && (
                <div className="rounded-2xl border border-[#e2e8f0] p-3 space-y-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#64748b]">Spares (synthetic stock)</div>
                  {(a.parts || []).map((p: any) => (
                    <div key={p.materialCode}>
                      <b>{p.materialCode}</b> · {p.description} · bin {p.binLocation} · {p.onHand} on hand
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

/** Past-fix library (Saksham DRONA): search in any language; fixes from closed Vi jobs are tagged and not yet verified. */
export const PastFixLibrary: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<{ cards: any[]; total: number } | null>(null);
  useEffect(() => {
    const t = window.setTimeout(() => {
      fetch(`/api/v2/drona?q=${encodeURIComponent(q)}`)
        .then((r) => r.json())
        .then(setRes)
        .catch(() => setRes({ cards: [], total: 0 }));
    }, 250);
    return () => window.clearTimeout(t);
  }, [q]);
  return (
    <div className="vi-library space-y-2.5 pt-1 flow-card pb-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-sm font-bold text-[#0f172a]">Past fixes</div>
          <div className="text-[10px] text-[#64748b]">How it was fixed before · {res?.total ?? '…'} in the library</div>
        </div>
        <button onClick={onBack} className="text-xs font-semibold text-[#4285f4] cursor-pointer">Back</button>
      </div>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        dir="auto"
        placeholder="Search in any language (e.g. lagging, ऑयल लीक)…"
        className="vi-library-search w-full rounded-2xl bg-white border border-[#e2e8f0] px-3 py-2 text-xs focus:outline-none focus:border-[#4285f4]"
      />
      {(res?.cards || []).map((d) => (
        <div key={d.cardId} className="vi-library-card bg-white border border-[#e2e8f0] rounded-2xl p-3 space-y-1 text-[11.5px] text-[#334155]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-bold text-[#1a73e8]">{d.cardId}</span>
            {d.source === 'vsi-closed-job' ? (
              <span className="text-[9.5px] font-bold px-2 py-0.5 rounded-full bg-[#fef7e0] text-[#b06000]">new · from a Vi job · not yet verified</span>
            ) : (
              <span className="text-[9.5px] text-[#64748b]">{d.date}</span>
            )}
          </div>
          <div><b>Seen:</b> {d.symptom}</div>
          {d.rootCause && <div><b>Cause:</b> {d.rootCause}</div>}
          <div><b>Fix:</b> {d.verifiedFix}</div>
          {d.outcome && <div className="text-[10.5px] text-[#64748b]">{d.outcome}</div>}
        </div>
      ))}
      {res && res.cards.length === 0 && <div className="text-xs text-[#64748b] text-center py-4">No past fix found.</div>}
    </div>
  );
};

/** MIS per vertical (D48), from the live request log. */
export const MisPanel: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const [m, setM] = useState<any>(null);
  useEffect(() => {
    const load = () =>
      fetch('/api/v2/mis')
        .then((r) => r.json())
        .then(setM)
        .catch(() => undefined);
    load();
    const t = window.setInterval(load, 10000);
    return () => window.clearInterval(t);
  }, []);
  if (!m) return null;
  const v = m.verticals || [];
  const tot = (k: string) => v.reduce((a: number, x: any) => a + (x[k] || 0), 0);
  return (
    <div className="vi-mis bg-white border border-[#e2e8f0] rounded-2xl p-3 space-y-2 text-[11px] text-[#334155]">
      <div className="flex items-center justify-between">
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#005298]">MIS · from the live request log</div>
        <div className="text-[10px] text-[#64748b]">past fixes {m.pastFixes}{m.writtenBack ? ` (+${m.writtenBack} new)` : ''}{m.latency?.p50s ? ` · check p50 ${m.latency.p50s} s` : ''}</div>
      </div>
      <div className="grid grid-cols-4 gap-1.5 text-center">
        {[
          ['Total', tot('total')],
          ['Waiting', tot('pending')],
          ['P1 open', tot('p1Open')],
          ['Closed', tot('closed')],
        ].map(([k, n]) => (
          <div key={k as string} className="rounded-xl bg-[#f8fafc] py-1.5">
            <div className="text-sm font-extrabold text-[#0f172a]">{n as number}</div>
            <div className="text-[9.5px] text-[#64748b]">{k}</div>
          </div>
        ))}
      </div>
      {!compact && (
        <table className="w-full text-[10.5px]">
          <thead>
            <tr className="text-left text-[#64748b]">
              <th className="py-1">Vertical</th><th>Total</th><th>Waiting</th><th>P1 open</th><th>Approved</th><th>Closed</th><th>Median decision</th>
            </tr>
          </thead>
          <tbody>
            {v.map((x: any) => (
              <tr key={x.vertical || x.demoId} className="vi-mis-row border-t border-[#f1f5f9]">
                <td className="py-1 font-semibold">{x.vertical || x.demoId}</td>
                <td>{x.total}</td>
                <td>{x.pending}</td>
                <td>{x.p1Open}</td>
                <td>{x.approved}</td>
                <td>{x.closed}</td>
                <td>{x.medianDecisionMin != null ? `${x.medianDecisionMin} min` : '—'}</td>
              </tr>
            ))}
            {v.length === 0 && (
              <tr>
                <td colSpan={7} className="py-2 text-center text-[#64748b]">No requests yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  );
};
