import { Button, Empty, ReportPaper, StatusPill } from '../../design-system/components';
import { useSession } from '../../state/session';
import { useView } from '../../state/useView';

export function ReportsScreen() {
  const view = useView();
  const { reports, activeReportId, openReport, approve, go, vision, generateReport } = useSession();
  const active = reports.find((r) => r.reportId === activeReportId) ?? reports[0];

  if (!reports.length) {
    return (
      <Empty icon="▤" title="No reports yet">
        Scan a hazard in Lens, then let V-SI draft the statutory report for you.
        <div className="row" style={{ marginTop: 12, justifyContent: 'center' }}>
          {vision ? (
            <Button variant="green" onClick={() => void generateReport()}>Generate {vision.scene.reportCode}</Button>
          ) : (
            <Button variant="gradient" onClick={() => go('lens')}>Open Lens</Button>
          )}
        </div>
      </Empty>
    );
  }

  const list = (
    <div className="stack" style={{ gap: 8 }}>
      {reports.map((r) => (
        <button
          key={r.reportId}
          type="button"
          className={`report-row${r.reportId === active?.reportId ? ' active' : ''}`}
          onClick={() => openReport(r.reportId)}
        >
          <div>
            <div className="mono" style={{ fontSize: 12, color: 'var(--vsi-brand-blue)' }}>{r.code} · {r.reportId}</div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{r.title}</div>
            <div className="vsi-muted" style={{ fontSize: 12 }}>{r.site}</div>
          </div>
          <StatusPill status={r.status} />
        </button>
      ))}
    </div>
  );

  if (view === 'mobile') {
    return (
      <div className="stack">
        <h2 style={{ margin: 0, fontSize: 22 }}>My reports</h2>
        {list}
        {active && (
          <>
            <div className="paper-mobile">
              <ReportPaper r={active} />
            </div>
            {active.status === 'pending_approval' && (
              <div className="vsi-muted" style={{ fontSize: 13, textAlign: 'center' }}>
                Sent to your Shift Mine Captain for sign-off. You&apos;ll be notified on approval.
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  return (
    <div className="reports-split">
      <div className="stack">
        <h2 style={{ margin: 0, fontSize: 24 }}>Reports</h2>
        {list}
      </div>
      {active && (
        <div className="stack">
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button variant="ghost" onClick={() => window.print()}>⎙ Print / PDF</Button>
            <Button variant="green" disabled={active.status !== 'pending_approval'} onClick={() => void approve(active.reportId)}>
              ✓ Approve &amp; send
            </Button>
          </div>
          <ReportPaper r={active} />
        </div>
      )}
    </div>
  );
}
