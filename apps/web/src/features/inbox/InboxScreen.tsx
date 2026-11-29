import { Avatar, Button, Empty, StatusPill } from '../../design-system/components';
import { useSession } from '../../state/session';

export function InboxScreen() {
  const { reports, approve, openReport } = useSession();
  const pending = reports.filter((r) => r.status === 'pending_approval');
  const done = reports.filter((r) => r.status !== 'pending_approval');

  return (
    <div className="stack" style={{ maxWidth: 980 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 24 }}>Approvals</h2>
        <div className="vsi-muted" style={{ fontSize: 14 }}>Human sign-off gates every dispatch. Nothing leaves V-SI without a supervisor.</div>
      </div>
      {pending.length === 0 ? (
        <Empty icon="✓" title="Queue clear">Reports drafted by field workers appear here for sign-off.</Empty>
      ) : (
        pending.map((r) => (
          <div key={r.reportId} className="inbox-item">
            <Avatar personaId={r.personaId} size={44} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="mono" style={{ fontSize: 12, color: 'var(--vsi-brand-blue)' }}>{r.code} · {r.reportId}</div>
              <div style={{ fontWeight: 700 }}>{r.title}</div>
              <div className="vsi-muted" style={{ fontSize: 12.5 }}>{r.site} · {r.severity}</div>
            </div>
            <Button variant="ghost" onClick={() => openReport(r.reportId)}>Review</Button>
            <Button variant="green" onClick={() => void approve(r.reportId)}>Approve &amp; send</Button>
          </div>
        ))
      )}
      {done.length > 0 && (
        <>
          <h3 className="vsi-muted" style={{ fontSize: 13, textTransform: 'uppercase', letterSpacing: '0.08em', margin: '10px 0 0' }}>Processed</h3>
          {done.map((r) => (
            <div key={r.reportId} className="inbox-item muted">
              <div style={{ flex: 1 }}>
                <span className="mono" style={{ fontSize: 12 }}>{r.code} · {r.reportId}</span> · {r.title}
              </div>
              <StatusPill status={r.status} />
            </div>
          ))}
        </>
      )}
    </div>
  );
}
