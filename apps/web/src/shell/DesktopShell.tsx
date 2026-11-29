import { CitationCard, DronaView, Empty, SectionTitle, SourceBadge, StatusPill } from '../design-system/components';
import { FEATURES, screenFor } from '../features/registry';
import { useSession } from '../state/session';
import { ViewModeToggle } from './ViewModeToggle';
import './shell.css';

/** Supervisor / control-room layout: left nav · workspace · live evidence pane. */
export function DesktopShell() {
  const nav = FEATURES.filter((f) => f.shells.includes('desktop'));
  const { active, go, reports } = useSession();
  const Screen = screenFor(nav.some((f) => f.id === active) ? active : 'home');
  const pending = reports.filter((r) => r.status === 'pending_approval').length;

  return (
    <div className="desk">
      <header className="desk-top">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span className="vsi-mark" aria-hidden>V</span>
          <div>
            <div className="vsi-wordmark" style={{ fontSize: 20, lineHeight: 1 }}>V-SI</div>
            <div className="vsi-muted" style={{ fontSize: 11.5 }}>Vedanta Super Intelligence · Control Room</div>
          </div>
        </div>
        <div className="row">
          <span className="live-dot">Live</span>
          <ViewModeToggle />
        </div>
      </header>
      <nav className="desk-nav" aria-label="Primary">
        {nav.map((f) => (
          <button key={f.id} type="button" className={`desk-nav-item${f.id === active ? ' active' : ''}`} onClick={() => go(f.id)}>
            <span aria-hidden className="nav-icon">{f.icon}</span>
            <span style={{ flex: 1 }}>{f.label}</span>
            {f.id === 'inbox' && pending > 0 && <span className="nav-badge">{pending}</span>}
          </button>
        ))}
        <div style={{ flex: 1 }} />
        <div className="nav-foot vsi-muted">
          <div className="mono" style={{ fontSize: 11 }}>v-si-516005</div>
          <div style={{ fontSize: 11 }}>Powered by Google Cloud</div>
        </div>
      </nav>
      <main className="desk-main">
        <Screen />
      </main>
      <aside className="desk-evidence" aria-label="Evidence">
        <EvidencePane />
      </aside>
    </div>
  );
}

function EvidencePane() {
  const { vision, chat, reports, activeReportId, lang } = useSession();
  const lastResp = [...chat].reverse().find((m) => m.resp)?.resp;
  const citation = vision?.citation ?? lastResp?.citations[0];
  const drona = vision?.drona ?? lastResp?.drona ?? undefined;
  const report = reports.find((r) => r.reportId === activeReportId);

  if (!citation && !report) {
    return (
      <>
        <SectionTitle>Evidence</SectionTitle>
        <Empty icon="⌖" title="Nothing cited yet">Every V-SI answer shows its SOP line and past fix here.</Empty>
      </>
    );
  }
  return (
    <div className="stack">
      <SectionTitle aside={<SourceBadge source={vision?.dataSource ?? lastResp?.dataSource} />}>Evidence</SectionTitle>
      {citation && <CitationCard c={citation} />}
      {drona && <DronaView d={drona} lang={lang} />}
      {report && (
        <div className="vsi-card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="mono" style={{ fontSize: 12 }}>{report.code}</span>
            <StatusPill status={report.status} />
          </div>
          <div style={{ fontWeight: 700, fontSize: 13.5, marginTop: 6 }}>{report.title}</div>
          <div className="vsi-muted" style={{ fontSize: 12 }}>To {report.recipient}</div>
        </div>
      )}
    </div>
  );
}
