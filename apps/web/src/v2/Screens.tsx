import { useEffect, useRef, useState } from 'react';
import { CaptureStage, TalkBar } from './Capture';
import { ContextPanel, FindingCard } from './Context';
import { api2, type SopDocV2 } from './api2';
import { statusLabel, useV2 } from './store2';

/* ------------------------------ Home: Google-like talkable page ------------------------------ */
export function Home({ mobile }: { mobile: boolean }) {
  const { demos, openDemo, go, requests } = useV2();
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
        <button type="button" className="home2-live" onClick={() => { useV2.getState().setAutoLive(true); void openDemo('OPEN'); }}>
          🎙 Talk to V-SI live <span>sees through your camera · answers in your language · raises requests by voice</span>
        </button>
        <div className="home2-hint">🎙 speak · 🎥 record the machine · 🔊 record a sound · 📷 photo · ⇪ upload</div>
      </div>
      <div className="home2-demos">
        {demos.map((d) => (
          <button key={d.demoId} type="button" className="demo-card" onClick={() => void openDemo(d.demoId)}>
            {d.demoId === 'OPEN' ? <div className="demo-ph live-ph"><span>◎</span><b>LIVE</b></div> : d.samples[0]?.posterUrl ? <img src={d.samples.find((s) => s.condition === 'fault')?.posterUrl ?? d.samples[0].posterUrl!} alt="" /> : <div className="demo-ph">{d.demoId}</div>}
            <div className="demo-body">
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
    </div>
  );
}

/* ------------------------------ Session: capture + conversation + context ------------------------------ */
export function Session({ mobile }: { mobile: boolean }) {
  const { demos, demoId, turns, busy, ask, asset } = useV2();
  const demo = demos.find((d) => d.demoId === demoId);
  const [sampleId, setSampleId] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const sample = demo?.samples.find((s) => s.id === sampleId);
  const lastFinding = [...turns].reverse().find((t) => t.finding)?.finding;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns.length, busy]);

  const samples = demo && demo.samples.length > 0 && (
    <div className="samples">
      <span className="samples-lbl">{demo.demoId === 'D5' ? 'Sample invoices' : 'Sample clips'}</span>
      {demo.samples.map((s) => (
        <button key={s.id} type="button" className={`chip${s.id === sampleId ? ' chip-active' : ''}`} onClick={() => setSampleId(s.id)}>
          {s.kind === 'document' ? '📄 ' : s.condition === 'fault' ? '⚠ ' : '✓ '}{s.label.slice(0, 38)}
        </button>
      ))}
      {sample && (
        <button type="button" className="cap-btn primary" disabled={busy}
          onClick={() => void ask({ text: demo.prompt, sampleId: sample.id, mediaLabel: `${sample.kind === 'document' ? '📄' : '🎥'} ${sample.label}` })}>
          {sample.kind === 'document' ? 'Check this invoice' : 'Ask V-SI about this clip'}
        </button>
      )}
    </div>
  );

  const convo = (
    <div className="convo">
      {turns.length === 0 && demo && (
        <div className="convo-hint">
          <div className="convo-hint-title">{demo.title}</div>
          <div>{demo.demoId === 'D5'
            ? <>Take a <b>📷 Photo</b> of a printed invoice, or pick a sample invoice, then ask, e.g. <i>“{demo.prompt}”</i></>
            : demo.demoId === 'OPEN'
            ? <>Tap <b>◎ Camera</b>, point at anything around you (a spill, a cable, a walkway) and ask by voice or text, e.g. <i>“{demo.prompt}”</i>. The live frame is sent with your question.</>
            : <>Record the {asset?.assetClass === 'stope' ? 'brow and back' : 'machine'} (video + sound), or pick a sample clip, then ask, e.g. <i>“{demo.prompt}”</i></>}</div>
        </div>
      )}
      {turns.map((t) =>
        t.role === 'worker' ? (
          <div key={t.id} className="bub worker">{t.mediaLabel && <div className="bub-media">{t.mediaLabel}</div>}{t.text}</div>
        ) : t.live ? (
          <div key={t.id} className="bub vsi live-bub"><div className="bub-media">🔊 V-SI · Gemini Live</div>{t.text}</div>
        ) : t.finding ? (
          <FindingCard key={t.id} f={t.finding} />
        ) : (
          <div key={t.id} className="bub err">V-SI couldn't analyse that: {t.error}</div>
        ),
      )}
      {busy && <div className="bub vsi thinking"><span className="dots"><i /><i /><i /></span> Looking, listening, checking SOPs and past fixes…</div>}
      <div ref={endRef} />
    </div>
  );

  if (mobile) {
    return (
      <div className="sess m">
        <div className="sess-scroll">
          <CaptureStage sampleUrl={sample?.videoUrl} sampleImage={sample?.imageUrl} />
          {samples}
          {convo}
          <ContextPanel finding={lastFinding} compact />
        </div>
        <div className="sess-bar"><TalkBar /></div>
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

/* ------------------------------ Approvals (supervisor / MIS) ------------------------------ */
export function Approvals() {
  const { requests, decide, openDoc, demos } = useV2();
  const all = Object.values(requests).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const vert = (id: string) => demos.find((d) => d.demoId === id)?.vertical.split(/[ /·&]+/)[0] ?? id;
  const byVert = Object.entries(all.reduce<Record<string, number>>((m, r) => ({ ...m, [vert(r.demoId)]: (m[vert(r.demoId)] ?? 0) + 1 }), {}));
  const pending = all.filter((r) => r.status === 'pending_approval');
  const done = all.filter((r) => r.status !== 'pending_approval');
  return (
    <div className="appr">
      <div className="appr-head">
        <div>
          <div className="demo-vert">Supervisor · MIS</div>
          <h2>Approvals · HZL Rampura Agucha</h2>
        </div>
        <div className="kpis2">
          <div className="kpi2"><b>{pending.length}</b><span>waiting</span></div>
          <div className="kpi2"><b>{all.filter((r) => r.status !== 'pending_approval' && r.status !== 'rejected').length}</b><span>approved today</span></div>
          {byVert.slice(0, 4).map(([v, n]) => <div key={v} className="kpi2"><b>{n}</b><span>{v.toLowerCase()}</span></div>)}
        </div>
      </div>
      {pending.length === 0 && <div className="empty2">No requests waiting. Field findings sent by workers appear here instantly.</div>}
      {pending.map((r) => (
        <div key={r.requestId} className="appr-item">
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
      {done.length > 0 && <div className="ctx-sub" style={{ marginTop: 18 }}>Processed</div>}
      {done.map((r) => (
        <div key={r.requestId} className="appr-item muted">
          <div className="appr-l"><span className="mono">{r.requestId}</span> · {r.title}</div>
          <div className="appr-r"><b>{statusLabel(r.status, r)}</b></div>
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
