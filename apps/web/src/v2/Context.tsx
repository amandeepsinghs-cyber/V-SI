import { useEffect, useState } from 'react';
import type { AssetCard, Finding, ReqRecord } from './api2';
import { statusLabel, useV2 } from './store2';
import { CloseJob, DiagramModal } from './Ops';

/** Machine diagram with the suspected component highlighted (inline SVG, hotspot by element id). */
export function Diagram({ url, hotspot, fault }: { url: string; hotspot?: string | null; fault: boolean }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    void fetch(url).then((r) => r.text()).then(setSvg);
  }, [url]);
  const css = hotspot
    ? `#${hotspot}{stroke:${fault ? '#FF4D4F' : '#8FD14F'} !important;filter:drop-shadow(0 0 6px ${fault ? '#FF4D4F' : '#8FD14F'});animation:vsi-pulse 1.4s ease-in-out infinite}`
    : '';
  return (
    <div className="diagram">
      <style>{`${css} @keyframes vsi-pulse{50%{opacity:.45}}`}</style>
      <div dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  );
}

function SignalRow({ s }: { s: AssetCard['signals'][number] }) {
  const pct = Math.max(0, Math.min(100, ((s.value - s.min) / (s.max - s.min || 1)) * 100));
  return (
    <div className={`sig${s.alert ? ' alert' : ''}`}>
      <span className="sig-name">{s.signal.replace(/_/g, ' ')}</span>
      <span className="sig-bar"><span style={{ width: `${pct}%` }} /></span>
      <span className="mono sig-val">{s.value} {s.unit}</span>
    </div>
  );
}

/** Right panel (Web) / tabbed sheet (Mobile): machine card, diagram, signals, SOP, past fix, parts, request tracker. */
export function ContextPanel({ finding, compact = false }: { finding?: Finding; compact?: boolean }) {
  const { asset, openDoc, requests, myRequestIds, demoId } = useV2();
  const [tab, setTab] = useState<'machine' | 'diagram' | 'sop' | 'history'>('machine');
  const [diagOpen, setDiagOpen] = useState(false);
  if (!asset && demoId === 'D5') return <InvoicePanel finding={finding} compact={compact} />;
  if (!asset) {
    const myOpen = myRequestIds.map((id) => requests[id]).filter(Boolean) as ReqRecord[];
    return (
      <div className={`ctx${compact ? ' compact' : ''}`}>
        {myOpen.length > 0 && (
          <section className="ctx-card tracker">
            <div className="ctx-sub">Your reports</div>
            {myOpen.map((r) => (
              <div key={r.requestId} className={`trk trk-${r.status}`}>
                <div className="trk-top"><span className="mono">{r.requestId}</span><b>{statusLabel(r.status, r)}</b></div>
                <div className="trk-title">{r.title}</div>
              </div>
            ))}
          </section>
        )}
        <section className="ctx-card">
          <div className="ctx-kicker">Live check · real world</div>
          <div className="ctx-title">{finding?.area || 'Point the camera at anything'}</div>
          <div className="vsi-muted" style={{ fontSize: 13 }}>
            Spills, trailing cables, blocked walkways, missing PPE, unsafe stacking: turn on the camera and ask
            “Do you see any hazard?”. The current frame is sent with your question.
          </div>
          <button type="button" className="sop-link" onClick={() => openDoc('VSI-HSE-SOP-01', finding?.sopLineIds[0])}>
            <span className="mono">VSI-HSE-SOP-01</span> General hazard spotting: spills, cables, obstructions, housekeeping, PPE
          </button>
          {finding?.citations.map((c) => (
            <button key={c.lineId} type="button" className="cite-line" onClick={() => openDoc(c.sopId, c.lineId)}>
              <span className="mono">Line {c.n}</span> {c.text}
            </button>
          ))}
        </section>
      </div>
    );
  }
  const fault = finding ? finding.condition === 'fault' || finding.condition === 'unsafe' : asset.signals.some((s) => s.alert);
  const myReqs = myRequestIds.map((id) => requests[id]).filter(Boolean) as ReqRecord[];

  const machine = (
    <section className="ctx-card">
      <div className="ctx-head">
        <div>
          <div className="ctx-kicker">{asset.assetClass === 'stope' ? 'Excavation' : 'Machine'} · identified</div>
          <div className="ctx-title">{asset.name}</div>
        </div>
        <span className={`crit crit-${asset.criticality}`}>Crit {asset.criticality}</span>
      </div>
      <dl className="ctx-dl">
        <dt>Serial / ID</dt><dd className="mono">{asset.serialNumber}</dd>
        <dt>Model</dt><dd>{asset.model}</dd>
        <dt>Location</dt><dd>{asset.zone}</dd>
        <dt>Last service</dt><dd>{asset.lastService}</dd>
        {asset.openWorkOrders.length > 0 && (<><dt>Open WO</dt><dd>{asset.openWorkOrders[0]}</dd></>)}
      </dl>
      {asset.geotech && (
        <div className="geo">
          <div className="geo-row"><span>Rock mass</span><b>{asset.geotech.rockMassClass}</b></div>
          <div className="geo-row"><span>Support std</span><b>{asset.geotech.supportStandard}</b></div>
          <div className="geo-row">
            <span>Convergence</span>
            <b className={asset.geotech.convergence.at(-1)!.mm > asset.geotech.convergenceTriggerMm ? 'bad' : ''}>
              {asset.geotech.convergence.map((c) => `${c.mm}`).join(' → ')} mm (trigger {asset.geotech.convergenceTriggerMm})
            </b>
          </div>
          <div className="geo-row"><span>Seismic (7 d)</span><b>{asset.geotech.seismicEvents7d.map((e) => `ML ${e.ml} @ ${e.distanceM} m`).join(' · ')}</b></div>
        </div>
      )}
      <div className="ctx-sub">Live signals</div>
      {asset.signals.map((s) => <SignalRow key={s.signal} s={s} />)}
    </section>
  );

  const diagram = (
    <section className="ctx-card">
      <div className="ctx-sub">Diagram{finding?.componentId ? ` · ${asset.components.find((c) => c.id === finding.componentId)?.name}` : ''}
        <button type="button" className="ghost-btn diag-open" onClick={() => setDiagOpen(true)}>⤢ Open</button></div>
      <button type="button" className="diag-click" onClick={() => setDiagOpen(true)} aria-label="Open diagram full screen"><Diagram url={asset.diagramUrl} hotspot={finding?.hotspot} fault={fault} /></button>
      {diagOpen && <DiagramModal asset={asset} hotspot={finding?.hotspot} fault={fault} onClose={() => setDiagOpen(false)} />}
    </section>
  );

  const sop = (
    <section className="ctx-card">
      <div className="ctx-sub">Governing SOP</div>
      {asset.sop && (
        <button type="button" className="sop-link" onClick={() => openDoc(asset.sop!.sopId, finding?.sopLineIds[0])}>
          <span className="mono">{asset.sop.sopId}</span> {asset.sop.title}
          <span className={`rv rv-${asset.sop.reviewStatus}`}>{asset.sop.reviewStatus === 'verified' ? '✓ safety-verified' : asset.sop.reviewStatus}</span>
        </button>
      )}
      {finding?.citations.map((c) => (
        <button key={c.lineId} type="button" className="cite-line" onClick={() => openDoc(c.sopId, c.lineId)}>
          <span className="mono">Line {c.n}</span> {c.text}
        </button>
      ))}
    </section>
  );

  const history = (
    <section className="ctx-card">
      <div className="ctx-sub">How it was fixed before (SAKSHAM DRONA)</div>
      {(finding?.drona ? [finding.drona] : asset.pastFixes).slice(0, 2).map((d) => (
        <div key={d.cardId} className="drona2">
          <div className="mono drona2-id">{d.cardId} · {d.date}</div>
          <div className="drona2-sym">{d.symptom}</div>
          <div className="drona2-fix">✓ {d.verifiedFix}</div>
          <div className="drona2-out">↗ {d.outcome}</div>
        </div>
      ))}
      {asset.parts.length > 0 && (
        <>
          <div className="ctx-sub">Spares</div>
          {asset.parts.map((p) => (
            <div key={p.materialCode} className="part">
              <span className="mono">{p.materialCode}</span> {p.description}
              <span className={p.onHand > 0 ? 'stock ok' : 'stock no'}>{p.onHand > 0 ? `${p.onHand} in ${p.binLocation}` : 'out of stock'}</span>
            </div>
          ))}
        </>
      )}
    </section>
  );

  const tracker = myReqs.length > 0 && (
    <section className="ctx-card tracker">
      <div className="ctx-sub">Your requests</div>
      {myReqs.map((r) => (
        <div key={r.requestId} className={`trk trk-${r.status}`}>
          <div className="trk-top"><span className="mono">{r.requestId}</span><b>{statusLabel(r.status, r)}</b></div>
          <div className="trk-title">{r.title}</div>
          <ol className="trk-steps">
            {['pending_approval', 'approved', 'next_step'].map((st) => {
              const done = r.timeline.some((t) => t.status === st || (st === 'next_step' && (t.status === 'eptw_issued' || t.status === 'crew_dispatched')));
              return <li key={st} className={done ? 'done' : ''}>{st === 'next_step' ? r.doneLabel ?? 'Next step' : statusLabel(st)}</li>;
            })}
          </ol>
          <CloseJob r={r} />
          {r.closure && <div className="trk-closure">📚 {r.closure.dronaId}: {r.closure.fix}</div>}
        </div>
      ))}
    </section>
  );

  if (compact) {
    return (
      <div className="ctx compact">
        {tracker}
        <div className="ctx-tabs">
          {(['machine', 'diagram', 'sop', 'history'] as const).map((t) => (
            <button key={t} type="button" className={tab === t ? 'on' : ''} onClick={() => setTab(t)}>
              {{ machine: 'Machine', diagram: 'Diagram', sop: 'SOP', history: 'History' }[t]}
            </button>
          ))}
        </div>
        {{ machine, diagram, sop, history }[tab]}
      </div>
    );
  }
  return (
    <div className="ctx">
      {tracker}
      {machine}
      {diagram}
      {sop}
      {history}
    </div>
  );
}

/** Finding card in the conversation: what Vi saw/heard, confidence, why, steps, and the action offer. */
export function FindingCard({ f }: { f: Finding }) {
  const { send, requests, myRequestIds, openDoc } = useV2();
  const sent = myRequestIds.map((id) => requests[id]).find((r) => r && r.title === (f.action.title || f.finding));
  const tone = f.condition === 'normal' ? 'ok' : f.condition === 'uncertain' ? 'warn' : 'bad';
  if (f.scope === 'out_of_scope') {
    // D51 guardrail: unrelated media → what Vi can help with (no finding, no request, nothing about people)
    return (
      <div className="finding f-scope">
        <div className="bub-media">🙂 Vi · not a work item</div>
        <div className="f-scope-text">{f.spokenReply}</div>
        <div className="f-scope-caps">{(f.capabilities ?? []).map((c) => <span key={c} className="chip">{c}</span>)}</div>
      </div>
    );
  }
  return (
    <div className={`finding f-${tone}`}>
      <div className="f-top">
        <span className={`f-badge b-${tone}`}>{{ normal: 'NORMAL', fault: 'FAULT', unsafe: 'STOP · UNSAFE', uncertain: 'NEED BETTER EVIDENCE' }[f.condition]}</span>
        <span className="f-conf">Confidence <span className="meter"><span style={{ width: `${Math.round((f.confidence || 0) * 100)}%` }} /></span> {Math.round((f.confidence || 0) * 100)}%</span>
      </div>
      <div className="f-head">{f.finding}</div>
      <div className="f-say">{f.spokenReply}</div>
      {f.invoice && <InvoiceChecks f={f} />}
      <div className="f-ev">
        {f.seen.length > 0 && <div><b>👁 Seen</b><ul>{f.seen.map((x) => <li key={x}>{x}</li>)}</ul></div>}
        {f.heard.length > 0 && <div><b>👂 Heard</b><ul>{f.heard.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      </div>
      {f.citations.length > 0 && (
        <div className="f-why">
          <b>Why: per SOP</b>
          {f.citations.slice(0, 2).map((c) => (
            <button key={c.lineId} type="button" className="cite-line" onClick={() => openDoc(c.sopId, c.lineId)}>
              <span className="mono">{c.sopId} · Line {c.n}</span> {c.text}
            </button>
          ))}
        </div>
      )}
      {f.detailsPending && <div className="f-pending">Adding evidence, steps and past fixes…</div>}
      {f.steps.length > 0 && (
        <ol className="f-steps">{f.steps.slice(0, 5).map((s) => <li key={s}>{s}</li>)}</ol>
      )}
      {f.action && f.action.type !== 'none' && (
        <div className="f-action">
          <div className="f-q">{f.action.question || `Send a request: ${f.action.title}?`}</div>
          {f.parts.length > 0 && <div className="f-parts">Parts: {f.parts.map((p) => `${p.materialCode} (${p.onHand} in stock)`).join(' · ')}</div>}
          {sent ? (
            <div className="f-sent">✓ {sent.requestId} · {statusLabel(sent.status)}</div>
          ) : (
            <button type="button" className="send-btn" onClick={() => void send(f)}>Send request ➜</button>
          )}
        </div>
      )}
      <div className="f-meta mono">{f.input === 'ai-sample' ? 'AI sample clip' : f.input === 'sample-document' ? 'Synthetic sample invoice' : f.input === 'live-capture' ? 'Live capture' : 'Question'} · {f.model} · {f.source === 'live' ? `${(f.latencyMs / 1000).toFixed(1)} s` : 'cached sample result'} · identified via {f.identifiedBy.join(', ') || 'context'}{f.retrieval?.used ? ` · Vector Search ${f.retrieval.hits.length} hits ${((f.retrieval.totalMs ?? 0) / 1000).toFixed(1)} s` : ''}</div>
    </div>
  );
}

/** D5: what Vi read from the invoice vs the records (rules engine is authoritative for the hold / approve decision). */
export function InvoiceChecks({ f }: { f: Finding }) {
  const inv = f.invoice!;
  const ex = inv.extracted;
  return (
    <div className="inv-checks">
      <div className="inv-read mono">
        {[ex.invoiceNo, ex.vendorName, ex.poNo, ex.period].filter(Boolean).join(' · ')}
        {ex.totalInr != null && ` · ₹${Number(ex.totalInr).toLocaleString('en-IN')}`}
      </div>
      <table>
        <tbody>
          {inv.checks.map((c) => (
            <tr key={c.check} className={c.ok ? 'ok' : 'bad'}>
              <td>{c.ok ? '✓' : '✗'}</td>
              <td>{c.check}</td>
              <td className="mono">{c.found}</td>
              <td className="mono muted">{c.expected}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {f.rulesAgree === false && <div className="inv-note">The rules check disagreed with the model's reading, so the rules decision is shown.</div>}
      {inv.approverBand && <div className="inv-note">Approval band {inv.approverBand.band} → {inv.approverBand.approver}</div>}
    </div>
  );
}

function InvoicePanel({ finding, compact }: { finding?: Finding; compact?: boolean }) {
  const { openDoc, requests, myRequestIds } = useV2();
  const mine = myRequestIds.map((id) => requests[id]).filter(Boolean) as ReqRecord[];
  return (
    <div className={`ctx${compact ? ' compact' : ''}`}>
      {mine.length > 0 && (
        <section className="ctx-card tracker">
          <div className="ctx-sub">Your requests</div>
          {mine.map((r) => (
            <div key={r.requestId} className={`trk trk-${r.status}`}>
              <div className="trk-top"><span className="mono">{r.requestId}</span><b>{statusLabel(r.status, r)}</b></div>
              <div className="trk-title">{r.title}</div>
              <ol className="trk-steps">
                {['pending_approval', 'approved', 'next_step'].map((st) => (
                  <li key={st} className={r.timeline.some((t) => t.status === st) ? 'done' : ''}>{st === 'next_step' ? r.doneLabel ?? 'Next step' : statusLabel(st)}</li>
                ))}
              </ol>
            </div>
          ))}
        </section>
      )}
      <section className="ctx-card">
        <div className="ctx-kicker">Commercial · contractor invoice</div>
        <div className="ctx-title">{finding?.invoice?.extracted.invoiceNo ? `Invoice ${finding.invoice.extracted.invoiceNo}` : 'Show Vi an invoice'}</div>
        <div className="vsi-muted" style={{ fontSize: 13 }}>
          Photograph a printed invoice, upload a scan, or pick a sample. Vi reads it and checks it against the contract rate, the PO,
          the service entry sheet, the PF/ESI challan for the month and the register of invoices already paid.
        </div>
        {finding?.invoice && <InvoiceChecks f={finding} />}
        <button type="button" className="sop-link" onClick={() => openDoc('VSI-AP-SOP-01', finding?.sopLineIds[0])}>
          <span className="mono">VSI-AP-SOP-01</span> Contractor invoice verification &amp; payment hold
        </button>
        {finding?.citations.map((c) => (
          <button key={c.lineId} type="button" className="cite-line" onClick={() => openDoc(c.sopId, c.lineId)}>
            <span className="mono">Line {c.n}</span> {c.text}
          </button>
        ))}
      </section>
    </div>
  );
}
