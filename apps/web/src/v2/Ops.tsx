import { useEffect, useState } from 'react';
import { api2, type AssetCard, type Drona, type Mis, type ReqRecord } from './api2';
import { Diagram } from './Context';
import { useV2 } from './store2';

/* R1 (D44): close an approved job with what actually fixed it → new verified past fix (Saksham DRONA flywheel) */
export function CloseJob({ r }: { r: ReqRecord }) {
  const { closeJob } = useV2();
  const [open, setOpen] = useState(false);
  const [fix, setFix] = useState('');
  const [mins, setMins] = useState('');
  if (!['approved', 'next_step'].includes(r.status)) return null;
  if (!open) return <button type="button" className="ghost-btn close-job" onClick={() => setOpen(true)}>✓ Close job · record the fix</button>;
  return (
    <div className="close-form">
      <input className="tb-input" placeholder="What fixed it? (any language)" value={fix} onChange={(e) => setFix(e.target.value)} />
      <input className="tb-input mins" placeholder="min" inputMode="numeric" value={mins} onChange={(e) => setMins(e.target.value.replace(/\D/g, ''))} />
      <button type="button" className="send-btn" disabled={fix.trim().length < 5} onClick={() => void closeJob(r.requestId, fix.trim(), mins ? Number(mins) : undefined).then(() => setOpen(false))}>Save</button>
    </div>
  );
}

/* R1: searchable past-fix library (register + cards written back from closed V-SI jobs) */
export function LibraryView({ mobile }: { mobile: boolean }) {
  const [q, setQ] = useState('');
  const [cards, setCards] = useState<(Drona & { source?: string; verifiedBy?: string })[]>([]);
  const [total, setTotal] = useState(0);
  const search = (t: string) => void api2.drona(t).then((r) => { setCards(r.cards); setTotal(r.total); });
  useEffect(() => search(''), []);
  return (
    <div className={`lib${mobile ? ' m' : ''}`}>
      <div className="pj-head">
        <div className="demo-vert">Saksham DRONA · how it was fixed before</div>
        <h2>Past fixes · {total}</h2>
      </div>
      <div className="lib-search">
        <input className="tb-input" placeholder="Search in any language: idler noise, wooden wedge, missing lock…" value={q}
          onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search(q)} />
        <button type="button" className="send-btn" onClick={() => search(q)}>Search</button>
      </div>
      <div className="lib-list">
        {cards.length === 0 && <div className="empty2">No past fix matches.</div>}
        {cards.map((d) => (
          <div key={d.cardId} className={`drona2 lib-card${d.source === 'vsi-closed-job' ? ' new' : ''}`}>
            <div className="mono drona2-id">{d.cardId} · {d.date} · {d.assetId ?? 'general'}{d.source === 'vsi-closed-job' && <span className="g-tag sop">new · from a V-SI job · verified by {d.verifiedBy}</span>}</div>
            <div className="drona2-sym">{d.symptom}</div>
            <div className="drona2-fix">✓ {d.verifiedFix}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* R5 (D48): MIS — per-vertical KPIs from the live request log + deep-check latency */
export function MisPanel() {
  const [m, setM] = useState<Mis | null>(null);
  useEffect(() => {
    const load = () => void api2.mis().then(setM).catch(() => undefined);
    load();
    const iv = window.setInterval(load, 10000);
    return () => window.clearInterval(iv);
  }, []);
  if (!m) return <div className="empty2">Loading MIS…</div>;
  const tot = m.verticals.reduce((a, v) => ({ total: a.total + v.total, pending: a.pending + v.pending, p1: a.p1 + v.p1Open }), { total: 0, pending: 0, p1: 0 });
  return (
    <div className="mis">
      <div className="kpis2">
        <div className="kpi2"><b>{tot.total}</b><span>requests</span></div>
        <div className="kpi2"><b>{tot.pending}</b><span>open</span></div>
        <div className="kpi2"><b>{tot.p1}</b><span>open P1</span></div>
        <div className="kpi2"><b>{m.latency.p50s ?? '—'}{m.latency.p50s != null ? ' s' : ''}</b><span>check p50</span></div>
        <div className="kpi2"><b>{m.writtenBack}/{m.pastFixes}</b><span>new / past fixes</span></div>
      </div>
      <table className="mis-t">
        <thead><tr><th>Vertical</th><th>Total</th><th>Open</th><th>P1 open</th><th>Approved</th><th>Closed</th><th>Median decision</th><th>Oldest open</th></tr></thead>
        <tbody>
          {m.verticals.map((v) => (
            <tr key={v.vertical}><td>{v.vertical}</td><td>{v.total}</td><td>{v.pending}</td><td className={v.p1Open ? 'bad' : ''}>{v.p1Open}</td><td>{v.approved}</td><td>{v.closed}</td>
              <td>{v.medianDecisionMin != null ? `${v.medianDecisionMin} min` : '—'}</td><td>{v.pending ? `${v.oldestPendingMin} min` : '—'}</td></tr>
          ))}
        </tbody>
      </table>
      <div className="vsi-muted mis-note">Live from the request log ({new Date(m.at).toLocaleTimeString()}); latency from the last {m.latency.n} checks on this server. Full history in BigQuery (vsi_gold.approvals_kpi, latency_kpi).</div>
    </div>
  );
}

/* R5: diagram full screen — components, parts, SOP */
export function DiagramModal({ asset, hotspot, fault, onClose }: { asset: AssetCard; hotspot?: string | null; fault: boolean; onClose: () => void }) {
  const { openDoc } = useV2();
  return (
    <div className="doc-back" onClick={onClose}>
      <div className="doc diag-modal" onClick={(e) => e.stopPropagation()}>
        <div className="doc-head"><div><div className="mono">{asset.assetId} · {asset.serialNumber}</div><div className="doc-title">{asset.name}</div></div>
          <button type="button" className="ghost-btn" onClick={onClose}>Close</button></div>
        <div className="doc-body diag-body">
          <Diagram url={asset.diagramUrl} hotspot={hotspot} fault={fault} />
          <div className="diag-side">
            <div className="ctx-sub">Components</div>
            {asset.components.map((c) => (
              <div key={c.id} className={`diag-comp${c.hotspot === hotspot ? ' on' : ''}`}><span className="mono">{c.id}</span> {c.name}{c.partCode ? <span className="mono"> · {c.partCode}</span> : null}</div>
            ))}
            {asset.sop && <button type="button" className="sop-link" onClick={() => openDoc(asset.sop!.sopId)}><span className="mono">{asset.sop.sopId}</span> {asset.sop.title}</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
