import { useState } from 'react';
import type { Journey } from './api2';
import { useV2, type Turn } from './store2';

const initials = (s: string) => s.split('·')[0].trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();

export function Avatar({ j, size = 40 }: { j: Pick<Journey, 'avatarUrl' | 'persona'>; size?: number }) {
  return j.avatarUrl ? (
    <img className="pj-avatar" src={j.avatarUrl} alt="" width={size} height={size} />
  ) : (
    <span className="pj-avatar pj-initials" style={{ width: size, height: size, fontSize: size * 0.38 }}>{initials(j.persona)}</span>
  );
}

const ICON: Record<string, string> = { ask: '💬', live: '🎙', sample: '🎥', guide: '🪜', send: '📨', approve: '✅', report: '📄' };

/* §J3: in-session journey bar — beat i/N · time of day · title → ▶ Do it runs the real feature; details expand */
export function JourneyBar() {
  const { journey, journeys, runBeat, stepJourney, endJourney, busy } = useV2();
  const [open, setOpen] = useState(false);
  const j = journey && journeys.find((x) => x.id === journey.id);
  if (!journey || !j) return null;
  const b = j.beats[journey.beat];
  const last = journey.beat === j.beats.length - 1;
  return (
    <div className="pj-bar" role="region" aria-label="Day-in-the-life journey">
      <div className="pj-row">
        <Avatar j={j} size={30} />
        <button type="button" className="pj-title" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          <span className="pj-meta">{j.persona.split('·')[0].trim()} · {b.t} · {journey.beat + 1}/{j.beats.length}</span>
          <span className="pj-beat">{ICON[b.action.type]} {b.title}</span>
        </button>
        <button type="button" className="send-btn pj-do" disabled={busy} onClick={() => void runBeat()}>▶ Do it</button>
        <button type="button" className="ghost-btn pj-next" onClick={() => (last ? endJourney() : stepJourney(1))} aria-label={last ? 'Finish journey' : 'Next beat'}>{last ? '✓' : '›'}</button>
      </div>
      {open && (
        <div className="pj-detail">
          <div className="pj-story">{b.story}</div>
          {(b.action.say || b.action.text) && <div className="pj-say">🗣 Speak or type in any language — for example: “{b.action.say ?? b.action.text}”</div>}
          <div className="pj-expect">Expect: {b.expect}</div>
          <div className="pj-ctl">
            <button type="button" className="ghost-btn" onClick={() => stepJourney(-1)} disabled={journey.beat === 0}>‹ Back</button>
            {(b.action.type === 'live' || b.action.type === 'ask') && (b.action.say || b.action.text) && (
              <button type="button" className="ghost-btn pj-example" onClick={() => void runBeat(true)}>⌨ Use the example</button>
            )}
            <button type="button" className="ghost-btn" onClick={endJourney}>End journey</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* §J2: guided SOP card — one verified step at a time, NO-GO first, spoken in the worker's language */
export function GuideCard({ t }: { t: Turn }) {
  const { guideMove, openDoc } = useV2();
  const g = t.guide!;
  const st = g.steps[g.idx];
  const nogos = g.steps.filter((x) => x.kind === 'nogo').length;
  const label = st.kind === 'nogo' ? `Safety rule ${g.idx + 1} of ${nogos}` : `Step ${g.idx + 1 - nogos} of ${g.steps.length - nogos}`;
  return (
    <div className="bub vsi guide-card">
      <div className="bub-media">🪜 Step by step · {g.sopId} · {g.lang}<span className="g-tag sop">✓ Vedanta SOP</span></div>
      {g.done ? (
        <div className="guide-done">✓ All {g.steps.length - nogos} steps done. Say or type what you see if anything is not as expected.</div>
      ) : (
        <>
          <div className={`guide-step ${st.kind}`}>
            <div className="guide-lbl">{label}</div>
            <div className="guide-text">{st.text}</div>
          </div>
          <div className="guide-ctl">
            <button type="button" className="ghost-btn" onClick={() => guideMove(t.id, -1)} disabled={g.idx === 0}>◀ Back</button>
            <button type="button" className="ghost-btn" onClick={() => guideMove(t.id, 0)}>🔊 Repeat</button>
            <button type="button" className="cite-line guide-cite" onClick={() => openDoc(g.sopId, st.lineId)}><span className="mono">line {st.n}</span></button>
            <button type="button" className="send-btn" onClick={() => guideMove(t.id, 1)}>Done ✓</button>
          </div>
          <div className="guide-prog"><i style={{ width: `${Math.round(((g.idx + 1) / g.steps.length) * 100)}%` }} /></div>
        </>
      )}
    </div>
  );
}

/* §J4 (D39): persona map in the product — the 5 hero personas, their day, pain points, typical questions, approver */
export function PersonasView({ mobile }: { mobile: boolean }) {
  const { journeys, startJourney } = useV2();
  const [sel, setSel] = useState<string | null>(null);
  const cur = journeys.find((j) => j.id === sel);
  return (
    <div className={`pj-view${mobile ? ' m' : ''}`}>
      <div className="pj-head">
        <div className="demo-vert">Persona map · day-in-the-life</div>
        <h2>Five frontline heroes, one day each</h2>
        {!mobile && <a className="ghost-btn" href="/persona-map/" target="_blank" rel="noreferrer">Full persona map ↗</a>}
        <button type="button" className="ghost-btn" onClick={() => useV2.getState().go('library')}>📚 Past fixes</button>
      </div>
      {!cur && (
        <div className="pj-grid">
          {journeys.map((j) => (
            <div key={j.id} className="pj-card">
              <button type="button" className="pj-card-main" onClick={() => setSel(j.id)}>
                <Avatar j={j} size={mobile ? 40 : 52} />
                <div className="pj-card-txt">
                  <div className="pj-name">{j.persona}</div>
                  <div className="pj-site">{j.site}</div>
                  <div className="pj-tags"><span>🗣 any language</span><span>⏱ ~{j.minutes} min</span>{!mobile && <span>→ {j.approver}</span>}</div>
                </div>
              </button>
              <button type="button" className="send-btn pj-start" onClick={() => void startJourney(j.id)}>▶ Start day</button>
            </div>
          ))}
        </div>
      )}
      {cur && (
        <div className="pj-detail-view">
          <button type="button" className="ghost-btn" onClick={() => setSel(null)}>‹ All personas</button>
          <div className="pj-dv-head"><Avatar j={cur} size={56} /><div><div className="pj-name">{cur.persona}</div><div className="pj-site">{cur.role} · {cur.site} · {cur.shift}</div></div></div>
          <div className="pj-cols">
            <div><h4>Pain points today</h4><ul>{cur.painPoints.map((p) => <li key={p}>{p}</li>)}</ul></div>
            <div><h4>Typical questions</h4><ul>{cur.typicalQuestions.map((q) => <li key={q}>“{q}”</li>)}</ul></div>
          </div>
          <h4>The day with V-SI</h4>
          <ol className="pj-timeline">{cur.beats.map((b) => <li key={b.t + b.title}><b>{b.t}</b> {ICON[b.action.type]} {b.title}</li>)}</ol>
          <button type="button" className="send-btn" onClick={() => void startJourney(cur.id)}>▶ Start {cur.persona.split('·')[0].trim()}'s day</button>
        </div>
      )}
    </div>
  );
}
