import { useEffect, useRef, useState } from 'react';
import { attachFile, CaptureStage, TalkBar } from './Capture';
import { ContextPanel, FindingCard } from './Context';
import { GuideCard, JourneyBar } from './Journey';
import { CloseJob, MisPanel } from './Ops';
import { api2, type Report, type SopDocV2 } from './api2';
import { statusLabel, useV2, type CaptureKind, type Turn } from './store2';

/* ------------------------------ Home: Google-like talkable page ------------------------------ */
export function Home({ mobile }: { mobile: boolean }) {
  const { demos, openDemo, go, requests, journeys } = useV2();
  const pending = Object.values(requests).filter((r) => r.status === 'pending_approval').length;
  return (
    <div className={`home2${mobile ? ' m' : ''}`}>
      <div className="home2-hero">
        <div className="home2-mark"><span className="vsi-wordmark">V-SI</span></div>
        <div className="home2-tag">Vedanta Super Intelligence · show it anything, ask in any language</div>
        <div className="home2-bar">
          <TalkBar big onStart={() => {
            const st = useV2.getState();
            if (!st.demoId) void st.openDemo('OPEN');
            else st.go('session');
          }} />
        </div>
        <CaptureRow />
        <button type="button" className="home2-live" onClick={() => void useV2.getState().liveStart()}>
          🎙 Talk to V-SI live <span>a real conversation · any language · sees through your camera · raises requests by voice</span>
        </button>
      </div>
      <div className="home2-demos">
        {demos.map((d) => (
          <button key={d.demoId} type="button" className={`demo-card${mobile ? ' tile' : ''}`} onClick={() => void openDemo(d.demoId)}>
            {d.demoId === 'OPEN' ? <div className="demo-ph live-ph"><span>◎</span><b>LIVE</b></div> : d.samples[0]?.posterUrl ? <img loading="lazy" src={(() => { const x = d.samples.find((s) => s.condition === 'fault') ?? d.samples[0]; return x.thumbUrl ?? x.posterUrl!; })()} alt="" /> : <div className="demo-ph">{d.demoId}</div>}
            <div className="demo-body">
              {journeys.some((j) => j.demoId === d.demoId) && (
                <span role="button" tabIndex={0} className="demo-journey" title="Day-in-the-life journey"
                  onClick={(e) => { e.stopPropagation(); void useV2.getState().startJourney(journeys.find((j) => j.demoId === d.demoId)!.id); }}>▶ Day</span>
              )}
              <div className="demo-vert">{d.vertical} · {d.demoId}</div>
              <div className="demo-title">{d.title}</div>
              <div className="demo-sub">{d.assetName}</div>
              <div className="demo-sub muted">{d.persona} → {d.approver}</div>
            </div>
          </button>
        ))}
        {!mobile && (
          <button type="button" className="demo-card approvals" onClick={() => go('approvals')}>
            <div className="demo-ph big">✓</div>
            <div className="demo-body">
              <div className="demo-vert">Supervisor · MIS</div>
              <div className="demo-title">Approvals</div>
              <div className="demo-sub">{pending} waiting</div>
            </div>
          </button>
        )}
      </div>
      {mobile && <div className="home2-note">Demo data · AI samples labelled · live captures analysed in real time</div>}
    </div>
  );
}

/* M1 (D31): multimedia capture is visible on the first screen. Each button opens the live check and starts that capture. */
function CaptureRow() {
  const fileRef = useRef<HTMLInputElement>(null);
  const start = (k: CaptureKind) => {
    const st = useV2.getState();
    st.setPendingCapture(k);
    void st.openDemo(st.demoId && st.demoId !== 'OPEN' ? st.demoId : 'OPEN');
  };
  return (
    <div className="home2-capture" role="group" aria-label="Show V-SI">
      <button type="button" className="hc-btn" onClick={() => start('video')}><span>🎥</span>Video</button>
      <button type="button" className="hc-btn" onClick={() => start('audio')}><span>🔊</span>Sound</button>
      <button type="button" className="hc-btn" onClick={() => start('photo')}><span>📷</span>Photo</button>
      <button type="button" className="hc-btn" onClick={() => fileRef.current?.click()}><span>📎</span>Upload</button>
      <input ref={fileRef} type="file" hidden accept="image/*,video/*,audio/*,application/pdf" onChange={(e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        const st = useV2.getState();
        void st.openDemo('OPEN');
        attachFile(f, st.setDraft);
        e.target.value = '';
      }} />
    </div>
  );
}

/* ------------------------------ Session: capture + conversation + context ------------------------------ */
export function Session({ mobile }: { mobile: boolean }) {
  const { demos, demoId, turns, busy, ask, asset } = useV2();
  const journeyOn = useV2((st) => !!st.journey);
  const demo = demos.find((d) => d.demoId === demoId);
  const [sampleId, setSampleId] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const sample = demo?.samples.find((s) => s.id === sampleId);
  const lastFinding = [...turns].reverse().find((t) => t.finding)?.finding;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns.length, busy]);

  const samples = demo && demo.samples.length > 0 && (
    <div className="samples">
      <span className="samples-lbl">{demo.demoId === 'D5' ? 'Sample invoices' : demo.demoId === 'OPEN' ? 'Sample scenes' : 'Sample clips'}</span>
      {demo.samples.map((s) => (
        <button key={s.id} type="button" className={`chip${s.id === sampleId ? ' chip-active' : ''}`} onClick={() => setSampleId(s.id)}>
          {s.kind === 'document' ? '📄 ' : s.kind === 'photo' ? '📷 ' : s.condition === 'fault' || s.condition === 'unsafe' ? '⚠ ' : '✓ '}{s.label.slice(0, 38)}
        </button>
      ))}
      {sample && (
        <button type="button" className="cap-btn primary" disabled={busy}
          onClick={() => void ask({ text: demo.prompt, sampleId: sample.id, mediaLabel: `${sample.kind === 'document' ? '📄' : sample.kind === 'photo' ? '📷' : '🎥'} ${sample.label}` })}>
          {sample.kind === 'document' ? 'Check this invoice' : sample.kind === 'photo' ? 'Check this photo' : 'Ask V-SI about this clip'}
        </button>
      )}
    </div>
  );

  const convo = (
    <div className="convo">
      {turns.map((t) =>
        t.role === 'worker' ? (
          <div key={t.id} className="bub worker">{t.mediaLabel && <div className="bub-media">{t.mediaLabel}</div>}{t.text}</div>
        ) : t.live ? (
          <div key={t.id} className="bub vsi live-bub"><div className="bub-media">🔊 V-SI · Gemini Live</div>{t.text}</div>
        ) : t.finding ? (
          <FindingCard key={t.id} f={t.finding} />
        ) : t.guide ? (
          <GuideCard key={t.id} t={t} />
        ) : t.report ? (
          <ReportBubble key={t.id} r={t.report} />
        ) : t.welcome || t.chat ? (
          <ChatBubble key={t.id} t={t} />
        ) : (
          <div key={t.id} className="bub err">V-SI couldn't analyse that: {t.error}</div>
        ),
      )}
      {busy && <div className="bub vsi thinking"><span className="dots"><i /><i /><i /></span> Looking, listening, checking SOPs and past fixes…</div>}
      <div ref={endRef} />
    </div>
  );

  if (mobile) {
    // One-screen mobile layout (no page scroll): camera · controls · sample picker · context chip · chat (fills) · ask bar.
    const ctxTitle = asset ? `${asset.assetId} · ${asset.name}` : demo?.demoId === 'D5' ? 'Invoice checks · AP SOP' : 'Live check · HSE SOP';
    const mSamples = demo && demo.samples.length > 0 && (
      <div className="m-samples">
        <select className="select m-sample-select" value={sampleId ?? ''} onChange={(e) => setSampleId(e.target.value || null)}
          aria-label={demo.demoId === 'D5' ? 'Sample invoice' : 'Sample clip'}>
          <option value="">{demo.demoId === 'D5' ? '📄 Pick a sample invoice…' : demo.demoId === 'OPEN' ? '📷 Pick a sample scene…' : '🎥 Pick a sample clip…'}</option>
          {demo.samples.map((x) => (
            <option key={x.id} value={x.id}>{x.kind === 'document' ? '📄 ' : x.kind === 'photo' ? '📷 ' : x.condition === 'fault' || x.condition === 'unsafe' ? '⚠ ' : '✓ '}{x.label.slice(0, 44)}</option>
          ))}
        </select>
        <button type="button" className="cap-btn primary" disabled={busy || !sample}
          onClick={() => sample && void ask({ text: demo.prompt, sampleId: sample.id, mediaLabel: `${sample.kind === 'document' ? '📄' : sample.kind === 'photo' ? '📷' : '🎥'} ${sample.label}` })}>
          {sample?.kind === 'document' ? 'Check' : 'Ask'}
        </button>
      </div>
    );
    return (
      <div className="sess m">
        <div className="m-top">
          <CaptureStage sampleUrl={sample?.videoUrl} sampleImage={sample?.imageUrl} />
          {!journeyOn && mSamples}
        </div>
        <JourneyBar />
        <button type="button" className={`m-ctx-chip${lastFinding && lastFinding.condition !== 'normal' ? ' alert' : ''}`} onClick={() => setSheet(true)}>
          <span>{ctxTitle}</span><b>Details ▸</b>
        </button>
        <div className="m-convo">{convo}</div>
        <div className="sess-bar"><TalkBar /></div>
        {sheet && (
          <div className="m-sheet" role="dialog" aria-label="Details">
            <div className="m-sheet-head"><b>{ctxTitle}</b><button type="button" className="ghost-btn" onClick={() => setSheet(false)}>Close</button></div>
            <div className="m-sheet-body"><ContextPanel finding={lastFinding} compact /></div>
          </div>
        )}
      </div>
    );
  }
  return (
    <div className="sess">
      <div className="sess-main">
        <div className="sess-title">
          <div>
            <div className="demo-vert">{demo?.vertical} · {demo?.demoId}</div>
            <h2>{demo?.title}</h2>
          </div>
          <select className="select" value={demoId ?? ''} onChange={(e) => void useV2.getState().openDemo(e.target.value)}>
            {demos.map((d) => <option key={d.demoId} value={d.demoId}>{d.demoId} · {d.title}</option>)}
          </select>
        </div>
        <JourneyBar />
        <div className="sess-scroll">
          <CaptureStage sampleUrl={sample?.videoUrl} sampleImage={sample?.imageUrl} />
          {samples}
          {convo}
        </div>
        <div className="sess-bar"><TalkBar /></div>
      </div>
      <aside className="sess-side"><ContextPanel finding={lastFinding} /></aside>
    </div>
  );
}

/* ------------------------------ Conversation reply (D28) ------------------------------ */
function welcomeHint(demo: ReturnType<typeof useV2.getState>['demos'][number] | undefined, assetClass?: string): string {
  if (!demo) return 'Speak or type in any language, or show me a machine, a sound or a document.';
  if (demo.demoId === 'D5') return `Photograph an invoice or pick a sample, then ask: “${demo.prompt}”`;
  if (demo.demoId === 'OPEN') return `Tap 🎙 and speak in any language, or point the camera at anything (a spill, a cable) or pick a sample scene.`;
  return `Record the ${assetClass === 'stope' ? 'brow and back' : 'machine'} (video + sound) or pick a sample clip, then ask in any language: “${demo.prompt}”`;
}

function ChatBubble({ t }: { t: Turn }) {
  const { openDoc, sendProposal, requests, demos, demoId, asset } = useV2();
  const demo = demos.find((d) => d.demoId === demoId);
  const c = t.chat;
  const sent = t.requestSent ? requests[t.requestSent] : undefined;
  return (
    <div className={`bub vsi chat-bub${t.welcome ? ' welcome' : ''}`}>
      <div className="bub-media">
        🔊 V-SI{c?.language && c.language !== 'English' ? ` · ${c.language}` : ''}
        {c?.grounding === 'sop' && <span className="g-tag sop">✓ Vedanta SOP</span>}
        {c?.grounding === 'advisory' && <span className="g-tag adv">Advisory · not from a Vedanta SOP</span>}
      </div>
      <div className="chat-text">{t.text}</div>
      {t.welcome && <div className="chat-sub">{welcomeHint(demo, asset?.assetClass)}</div>}
      {c && c.citations.length > 0 && (
        <div className="chat-cites">
          {c.citations.map((x) => (
            <button key={x.lineId} type="button" className="cite-line" onClick={() => openDoc(x.sopId, x.lineId)} title={x.text}>
              <span className="mono">{x.sopId} · line {x.n}</span>
            </button>
          ))}
        </div>
      )}
      {c?.drona && (
        <div className="chat-drona">
          <div className="chat-drona-h">📚 Past fix · <span className="mono">{c.drona.cardId}</span> · {c.drona.date}</div>
          <div className="chat-drona-t"><b>Seen:</b> {c.drona.symptom}</div>
          <div className="chat-drona-t"><b>Fixed by:</b> {c.drona.verifiedFix}</div>
        </div>
      )}
      {c?.request && (
        <div className="chat-req">
          <div className="chat-req-t"><b>{c.request.priority}</b> {c.request.title}</div>
          {t.requestSent ? (
            <div className="chat-req-s">{t.requestSent} · {sent ? statusLabel(sent.status, sent) : 'sent'}</div>
          ) : (
            <button type="button" className="send-btn" onClick={() => void sendProposal(t.id)}>Send request</button>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------ Report (V05 · G4) ------------------------------ */
function emailLinks(r: Report) {
  const url = `${window.location.origin}/?report=${r.reportId}`;
  const open = r.requests.filter((x) => x.status === 'pending_approval').map((x) => `${x.requestId} ${x.title}`);
  const body = [`${r.title} · ${r.site}`, `${r.date} · Shift ${r.shift} · ${r.scope}`, '', r.summary, '',
    `Requests ${r.kpis.requests} · approved ${r.kpis.approved} · waiting ${r.kpis.pending} · rejected ${r.kpis.rejected} · P1 ${r.kpis.p1}`,
    ...(open.length ? ['', 'Still open:', ...open.map((x) => `• ${x}`)] : []), '', `Full report: ${url}`, '', `Prepared by ${r.preparedBy}. ${r.dataNote}`].join('\n');
  const q = (s: string) => encodeURIComponent(s);
  return {
    url,
    mailto: `mailto:${r.email.to}?subject=${q(r.email.subject)}&body=${q(body)}`,
    gmail: `https://mail.google.com/mail/?view=cm&fs=1&to=${q(r.email.to)}&su=${q(r.email.subject)}&body=${q(body)}`,
  };
}

function ReportBubble({ r }: { r: Report }) {
  const { openReport } = useV2();
  const e = emailLinks(r);
  return (
    <div className="bub vsi chat-bub report-bub">
      <div className="bub-media">📄 {r.title} · {r.reportId}</div>
      <div className="chat-text">{r.summary}</div>
      <div className="report-actions">
        <button type="button" className="send-btn" onClick={() => openReport(r.reportId)}>Open report</button>
        <a className="ghost-btn" href={e.gmail} target="_blank" rel="noreferrer">✉ Email {r.email.to.split('@')[0]}</a>
      </div>
    </div>
  );
}

export function ReportView() {
  const { reportId, openReport, openDoc, notify } = useV2();
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!reportId) return;
    setR(null);
    setErr(null);
    void api2.report(reportId).then(setR, (e: Error) => setErr(e.message));
  }, [reportId]);
  if (!reportId) return null;
  const e = r ? emailLinks(r) : null;
  return (
    <div className="doc-back" onClick={() => openReport(null)}>
      <div className="doc report" onClick={(ev) => ev.stopPropagation()}>
        <div className="doc-head no-print">
          <div className="mono">{reportId}</div>
          <div className="report-actions">
            {e && <a className="send-btn" href={e.gmail} target="_blank" rel="noreferrer">✉ Email</a>}
            {e && <a className="ghost-btn" href={e.mailto}>Mail app</a>}
            {e && <button type="button" className="ghost-btn" onClick={() => void navigator.clipboard?.writeText(e.url).then(() => notify('Link copied'))}>Copy link</button>}
            <button type="button" className="ghost-btn" onClick={() => window.print()}>Print / PDF</button>
            <button type="button" className="ghost-btn" onClick={() => openReport(null)}>Close</button>
          </div>
        </div>
        <div className="doc-body report-body">
          {err && <div className="bub err">{err}</div>}
          {!r && !err && <div>Loading…</div>}
          {r && (
            <article className="a4">
              <header className="a4-head">
                <div><span className="vsi-wordmark">V-SI</span> <b>{r.title}</b><div className="a4-sub">{r.kind} · {r.site}</div></div>
                <div className="a4-meta"><div>{r.date} · Shift {r.shift}</div><div>Scope: {r.scope}</div><div>To: {r.recipient}</div></div>
              </header>
              <section><h4>Summary</h4><p>{r.summary}</p></section>
              <section className="a4-kpis">
                {[['Requests', r.kpis.requests], ['Approved', r.kpis.approved], ['Waiting', r.kpis.pending], ['Rejected', r.kpis.rejected], ['P1', r.kpis.p1],
                  ['Avg. decision', r.kpis.avgMinutesToDecision != null ? `${r.kpis.avgMinutesToDecision} min` : '—']].map(([k, v]) => (
                  <div key={String(k)} className="kpi2"><b>{v}</b><span>{k}</span></div>
                ))}
              </section>
              {r.byVertical.length > 0 && (
                <section><h4>By vertical</h4>
                  <table className="a4-t"><thead><tr><th>Vertical</th><th>Total</th><th>Approved</th><th>Waiting</th><th>Rejected</th></tr></thead>
                    <tbody>{r.byVertical.map((v) => <tr key={v.vertical}><td>{v.vertical}</td><td>{v.total}</td><td>{v.approved}</td><td>{v.pending}</td><td>{v.rejected}</td></tr>)}</tbody></table>
                </section>
              )}
              <section><h4>Requests and approvals</h4>
                {r.requests.length === 0 && <p className="muted">No requests raised yet this shift.</p>}
                {r.requests.map((x) => (
                  <div key={x.requestId} className="a4-req">
                    <div className="a4-req-h"><span className="mono">{x.requestId}</span> · {x.priority} · {x.vertical} · <b>{x.statusLabel}</b></div>
                    <div className="a4-req-t">{x.title}</div>
                    <div className="a4-req-f">{x.finding}</div>
                    <div className="a4-req-m">From {x.requestedBy} → {x.approver}{x.decidedBy ? ` · decided by ${x.decidedBy}` : ''}{x.minutesToDecision != null ? ` in ${x.minutesToDecision} min` : ''}</div>
                    {x.citations.map((c) => (
                      <button key={c.lineId} type="button" className="cite-line" onClick={() => openDoc(c.sopId, c.lineId)}>
                        <span className="mono">{c.sopId} · line {c.n}</span> {c.text.slice(0, 120)}
                      </button>
                    ))}
                  </div>
                ))}
              </section>
              {r.findings.length > 0 && (
                <section><h4>Findings this session</h4>
                  <ul>{r.findings.map((f, i) => <li key={i}><b>{f.condition}</b> · {f.area || f.assetId} · {f.finding}</li>)}</ul>
                </section>
              )}
              <footer className="a4-foot">Prepared by {r.preparedBy} · {new Date(r.createdAt).toLocaleString()} · {r.dataNote} · {r.email.note}</footer>
            </article>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ Approvals (supervisor / MIS) ------------------------------ */
export function Approvals({ mobile = false }: { mobile?: boolean }) {
  const { requests, decide, openDoc, demos, makeReport, approverRole, setApproverRole, alerts, enableAlerts } = useV2();
  const [more, setMore] = useState(false);
  const [tab, setTab] = useState<'queue' | 'mis'>('queue');
  const roles = [...new Set(Object.values(requests).map((r) => r.approver).concat(demos.map((d) => d.approver)).filter(Boolean))];
  const [idx, setIdx] = useState(0);
  const all = Object.values(requests).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const vert = (id: string) => demos.find((d) => d.demoId === id)?.vertical.split(/[ /·&]+/)[0] ?? id;
  const byVert = Object.entries(all.reduce<Record<string, number>>((m, r) => ({ ...m, [vert(r.demoId)]: (m[vert(r.demoId)] ?? 0) + 1 }), {}));
  const pending = all.filter((r) => r.status === 'pending_approval' && (!approverRole || r.approver === approverRole || r.approver?.startsWith(approverRole.split(' ')[0])));
  const done = all.filter((r) => r.status !== 'pending_approval');
  return (
    <div className={`appr${mobile ? ' m' : ''}`}>
      <div className="appr-head">
        <div>
          <div className="demo-vert">Supervisor · MIS</div>
          <h2>Approvals · HZL Rampura Agucha</h2>
          <div className="appr-tools">
            <select className="select appr-role" value={approverRole} onChange={(e) => setApproverRole(e.target.value)} aria-label="Approving as">
              <option value="">Approving as: any role (demo)</option>
              {roles.map((r) => <option key={r} value={r}>Approving as: {r}</option>)}
            </select>
            <button type="button" className={`ghost-btn${alerts ? ' on' : ''}`} onClick={() => void enableAlerts()} title="Sound + notification on new requests">{alerts ? '🔔 Alerts on' : '🔕 Alerts'}</button>
            <button type="button" className="ghost-btn" onClick={() => void makeReport('all')}>📄 Shift report</button>
            {!mobile && <button type="button" className={`ghost-btn${tab === 'mis' ? ' on' : ''}`} onClick={() => setTab(tab === 'mis' ? 'queue' : 'mis')}>{tab === 'mis' ? '☰ Queue' : '📊 MIS'}</button>}
          </div>
        </div>
        <div className="kpis2">
          <div className="kpi2"><b>{pending.length}</b><span>waiting</span></div>
          <div className="kpi2"><b>{all.filter((r) => r.status !== 'pending_approval' && r.status !== 'rejected').length}</b><span>approved today</span></div>
          {byVert.slice(0, 4).map(([v, n]) => <div key={v} className="kpi2"><b>{n}</b><span>{v.toLowerCase()}</span></div>)}
        </div>
      </div>
      {tab === 'mis' && <MisPanel />}
      {tab === 'queue' && pending.length === 0 && <div className="empty2">No requests waiting{approverRole ? ` for ${approverRole}` : ''}. Field findings sent by workers appear here instantly.</div>}
      {mobile && !more && pending.length > 1 && (
        <div className="appr-pager">
          <button type="button" className="ghost-btn" onClick={() => setIdx((i) => (i - 1 + pending.length) % pending.length)} aria-label="Previous">‹</button>
          <span>{(idx % pending.length) + 1} / {pending.length} waiting</span>
          <button type="button" className="ghost-btn" onClick={() => setIdx((i) => (i + 1) % pending.length)} aria-label="Next">›</button>
        </div>
      )}
      {(tab === 'mis' ? [] : mobile && !more ? pending.slice(idx % Math.max(1, pending.length), (idx % Math.max(1, pending.length)) + 1) : pending).map((r) => (
        <div key={r.requestId} className={`appr-item${mobile ? ' compact' : ''}`}>
          <div className="appr-l">
            <div className="mono appr-id">{r.requestId} · {r.priority} · {vert(r.demoId)} · {new Date(r.createdAt).toLocaleTimeString()}</div>
            <div className="appr-title">{r.title}</div>
            <div className="appr-find">{r.finding}</div>
            {r.evidence && <div className="appr-ev">Evidence: {r.evidence}</div>}
            <div className="appr-meta">From {r.requestedBy} · {r.assetId}{r.partCodes.length ? ` · parts ${r.partCodes.join(', ')}` : ''}</div>
            {r.sopLineIds.length > 0 && (
              <button type="button" className="cite-line" onClick={() => openDoc(r.sopLineIds[0].replace(/-L\d+$/, ''), r.sopLineIds[0])}>
                <span className="mono">{r.sopLineIds.join(', ')}</span>
              </button>
            )}
          </div>
          <div className="appr-r">
            <button type="button" className="send-btn" onClick={() => void decide(r.requestId, 'approve')}>Approve</button>
            <button type="button" className="ghost-btn" onClick={() => void decide(r.requestId, 'reject')}>Reject</button>
          </div>
        </div>
      ))}
      {mobile && !more && done.length > 0 && (
        <button type="button" className="ghost-btn appr-more" onClick={() => setMore(true)}>
          {done.length} processed · show all
        </button>
      )}
      {(!mobile || more) && done.length > 0 && <div className="ctx-sub" style={{ marginTop: 18 }}>Processed</div>}
      {(tab === 'mis' ? [] : !mobile || more ? done : []).map((r) => (
        <div key={r.requestId} className="appr-item muted">
          <div className="appr-l"><span className="mono">{r.requestId}</span> · {r.title}
            {r.closure && <div className="trk-closure">📚 {r.closure.dronaId}: {r.closure.fix}</div>}
            <CloseJob r={r} />
          </div>
          <div className="appr-r"><b>{statusLabel(r.status, r)}</b>
            {r.status !== 'rejected' && <button type="button" className="ghost-btn" onClick={() => void makeReport('session', 'wcr', r.requestId)}>📄 WCR</button>}
            {['hazard_report', 'stop_work', 'ground_support_request', 'sick_wagon_request'].includes(r.actionType ?? '') && <button type="button" className="ghost-btn" onClick={() => void makeReport('session', 'incident', r.requestId)}>📄 Incident</button>}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------ Document viewer ------------------------------ */
export function DocViewer() {
  const { docSopId, docLine, closeDoc } = useV2();
  const [doc, setDoc] = useState<SopDocV2 | null>(null);
  useEffect(() => {
    if (!docSopId) return;
    setDoc(null);
    void api2.sop(docSopId).then((d) => {
      setDoc(d);
      setTimeout(() => document.getElementById(`ln-${docLine}`)?.scrollIntoView({ block: 'center' }), 60);
    });
  }, [docSopId, docLine]);
  if (!docSopId) return null;
  return (
    <div className="doc-back" onClick={closeDoc}>
      <div className="doc" onClick={(e) => e.stopPropagation()}>
        <div className="doc-head">
          <div>
            <div className="mono">{docSopId} {doc && <span className={`rv rv-${doc.reviewStatus}`}>{doc.reviewStatus === 'verified' ? '✓ safety-verified (Gemini 4 Carbon)' : doc.reviewStatus}</span>}</div>
            <div className="doc-title">{doc?.title ?? 'Loading…'}</div>
          </div>
          <button type="button" className="ghost-btn" onClick={closeDoc}>Close</button>
        </div>
        <div className="doc-body">
          {doc?.lines.map((l) => (
            <div key={l.lineId} id={`ln-${l.lineId}`} className={`dl dl-${l.kind}${l.lineId === docLine ? ' hl' : ''}`}>
              <span className="mono dl-n">{l.n}</span><span>{l.text}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
