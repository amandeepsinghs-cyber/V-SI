import { Avatar, Button, Orb, SourceBadge, StatusPill } from '../../design-system/components';
import { useSession } from '../../state/session';
import { useView } from '../../state/useView';
import { t } from '../../i18n/strings';
import { LiveAlertCard, LiveStrip } from '../live/Live';

export function HomeScreen() {
  return useView() === 'mobile' ? <MobileHome /> : <ControlRoomHome />;
}

function MobileHome() {
  const { boot, personaId, setPersona, go, reports, vision, lang, setLang } = useSession();
  const persona = boot?.personas.find((p) => p.id === personaId);
  const pending = reports.filter((r) => r.status === 'pending_approval').length;

  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row">
        <Avatar personaId={personaId} size={46} />
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="vsi-muted" style={{ fontSize: 12 }}>{t(lang, 'home.greeting')}</div>
          <select className="select persona-select" value={personaId} onChange={(e) => setPersona(e.target.value)} aria-label="Persona">
            {boot?.personas.map((p) => (
              <option key={p.id} value={p.id}>{p.id} · {p.title}</option>
            ))}
          </select>
        </div>
        <select className="select" style={{ maxWidth: 118 }} value={lang} onChange={(e) => setLang(e.target.value as typeof lang)} aria-label="Language">
          {boot?.languages.map((l) => (
            <option key={l.code} value={l.code}>{l.label.split(' · ')[0]}</option>
          ))}
        </select>
      </div>

      <div className="hero-card stack" style={{ justifyItems: 'center', textAlign: 'center' }}>
        <Orb size={150} onClick={() => go('ask')} />
        <div style={{ fontWeight: 800, fontSize: 19 }}>{t(lang, 'home.tagline')}</div>
        <div className="vsi-muted" style={{ fontSize: 13.5 }}>{t(lang, 'home.tapToAsk')}</div>
      </div>

      <div className="tiles">
        <button type="button" className="tile tile-accent" onClick={() => go('lens')}>
          <span className="tile-icon">◎</span>
          <span className="tile-title">{t(lang, 'home.scan')}</span>
          <span className="tile-sub">{t(lang, 'home.scanSub')}</span>
        </button>
        <button type="button" className="tile" onClick={() => go('ask')}>
          <span className="tile-icon">✦</span>
          <span className="tile-title">{t(lang, 'home.ask')}</span>
          <span className="tile-sub">{t(lang, 'home.askSub')}</span>
        </button>
        <button type="button" className="tile" onClick={() => go('reports')}>
          <span className="tile-icon">▤</span>
          <span className="tile-title">{t(lang, 'home.reports')}</span>
          <span className="tile-sub">{pending ? `${pending} awaiting sign-off` : 'All clear'}</span>
        </button>
        <button type="button" className="tile" onClick={() => go('lens')}>
          <span className="tile-icon">⛑</span>
          <span className="tile-title">{t(lang, 'home.preshift')}</span>
          <span className="tile-sub">{t(lang, 'home.preshiftSub')}</span>
        </button>
      </div>

      {boot?.dataSource === 'generated' && <LiveAlertCard personaId={personaId} />}

      {vision && (
        <button type="button" className="alert-row" onClick={() => go('lens')}>
          <span>⛔</span>
          <span style={{ flex: 1, textAlign: 'left' }}>Last scan: {vision.headline}</span>
          <span>›</span>
        </button>
      )}

      {persona && (
        <div className="vsi-card" style={{ fontSize: 13 }}>
          <div className="vsi-muted" style={{ marginBottom: 4 }}>Your context</div>
          <div>{persona.segment}</div>
          <div className="mono vsi-muted" style={{ fontSize: 11.5, marginTop: 6 }}>
            {persona.languages.join(' · ')} · {persona.connectivityZone?.replace(/_/g, ' ')}
          </div>
        </div>
      )}
      <div style={{ textAlign: 'center' }}>
        <SourceBadge source={boot?.dataSource} />
      </div>
    </div>
  );
}

function ControlRoomHome() {
  const { boot, reports, go, selectScene, openReport, bootError, sceneId } = useSession();
  const livePersona = boot?.scenes.find((x) => x.sceneId === sceneId)?.personaId ?? boot?.scenes[0]?.personaId ?? 'P02';
  const pending = reports.filter((r) => r.status === 'pending_approval');

  if (bootError) {
    return (
      <div className="vsi-card">
        <strong style={{ color: 'var(--vsi-caution)' }}>API offline</strong>
        <div className="vsi-muted">{bootError}. Start it with <span className="mono">make api</span>.</div>
      </div>
    );
  }

  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div>
          <div className="vsi-muted" style={{ fontSize: 13 }}>Control room · all sites</div>
          <h1 style={{ margin: '2px 0 0', fontSize: 30, letterSpacing: '-0.01em' }}>
            One unified brain for <span className="vsi-wordmark">every site and every shift</span>
          </h1>
        </div>
        <SourceBadge source={boot?.dataSource} />
      </div>

      <div className="kpis">
        <Kpi label="Personas mapped" value={boot ? String(boot.personas.length) : '…'} sub="canonical roles" />
        <Kpi label="Demo scenes" value={boot ? String(boot.scenes.length) : '…'} sub={boot?.dataSource === 'generated' ? 'Zinc · Aluminium · Power' : 'Mining · Rail · O&G'} />
        <Kpi label="Awaiting sign-off" value={String(pending.length)} sub="human-gated" accent={pending.length > 0} />
        <Kpi label="Languages" value={boot ? String(boot.languages.length) : '…'} sub="voice + text" />
      </div>

      {boot?.dataSource === 'generated' && <LiveStrip personaId={livePersona} />}

      <div>
        <div className="section-title"><h3>Live field scenes</h3></div>
        <div className="scene-grid">
          {boot?.scenes.map((s) => (
            <button
              key={s.sceneId}
              type="button"
              className="scene-card"
              onClick={() => {
                selectScene(s.sceneId);
                go('lens');
              }}
            >
              <img src={s.photoUrl} alt="" />
              <div className="scene-card-body">
                <div className="mono" style={{ fontSize: 11, color: 'var(--vsi-brand-blue)', textTransform: 'uppercase' }}>{s.domain}</div>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{s.title.replace(/^.*?·\s*/, '')}</div>
                <div className="vsi-muted" style={{ fontSize: 12 }}>{s.site}</div>
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="two-col">
        <div>
          <div className="section-title"><h3>Approval queue</h3><Button variant="ghost" onClick={() => go('inbox')}>Open</Button></div>
          {pending.length === 0 ? (
            <div className="vsi-muted vsi-card" style={{ fontSize: 14 }}>No reports waiting. Field workers&apos; drafts land here.</div>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              {pending.slice(0, 4).map((r) => (
                <button key={r.reportId} type="button" className="report-row" onClick={() => openReport(r.reportId)}>
                  <div style={{ textAlign: 'left' }}>
                    <div className="mono" style={{ fontSize: 12, color: 'var(--vsi-brand-blue)' }}>{r.code}</div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{r.title}</div>
                  </div>
                  <StatusPill status={r.status} />
                </button>
              ))}
            </div>
          )}
        </div>
        <div>
          <div className="section-title"><h3>Frontline roster</h3></div>
          <div className="roster">
            {boot?.personas.slice(0, 12).map((p) => (
              <div key={p.id} className="roster-item" title={p.title}>
                <Avatar personaId={p.id} size={44} />
                <span className="roster-name">{p.title}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Kpi({ label, value, sub, accent }: { label: string; value: string; sub: string; accent?: boolean }) {
  return (
    <div className={`kpi${accent ? ' kpi-accent' : ''}`}>
      <div className="vsi-muted" style={{ fontSize: 12.5 }}>{label}</div>
      <div className="kpi-value">{value}</div>
      <div className="vsi-muted mono" style={{ fontSize: 11 }}>{sub}</div>
    </div>
  );
}
