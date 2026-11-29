import { useEffect, useState } from 'react';
import { useSession } from '../state/session';

/** Knowledge-flywheel moment after a supervisor approval (F-48). Simulated in Stage A. */
export function Flywheel() {
  const report = useSession((s) => s.flywheel);
  const dismiss = useSession((s) => s.dismissFlywheel);
  const [stage, setStage] = useState(0);

  useEffect(() => {
    if (!report) return;
    setStage(0);
    const timers = [1, 2, 3].map((n) => setTimeout(() => setStage(n), n * 650));
    const close = setTimeout(dismiss, 6500);
    return () => {
      timers.forEach(clearTimeout);
      clearTimeout(close);
    };
  }, [report, dismiss]);

  if (!report) return null;
  const steps = [
    { icon: '✓', label: 'Approved by supervisor', sub: report.reportId },
    { icon: '⇣', label: 'Indexed to lakehouse', sub: 'bronze → silver → gold' },
    { icon: '✦', label: 'New DRONA memory', sub: report.site.split('—')[0].trim() },
    { icon: '◉', label: 'Next worker inherits this fix', sub: 'every site · every shift' },
  ];

  return (
    <div className="flywheel-backdrop" onClick={dismiss} role="dialog" aria-label="Knowledge flywheel">
      <div className="flywheel" onClick={(e) => e.stopPropagation()}>
        <div className="vsi-wordmark" style={{ fontSize: 13, letterSpacing: '0.12em' }}>KNOWLEDGE FLYWHEEL</div>
        <h3 style={{ margin: '6px 0 16px', fontSize: 20 }}>Today&apos;s fix becomes tomorrow&apos;s instinct</h3>
        <ol className="fly-steps">
          {steps.map((s, i) => (
            <li key={s.label} className={i <= stage ? 'on' : ''}>
              <span className="fly-icon">{s.icon}</span>
              <div>
                <div style={{ fontWeight: 700 }}>{s.label}</div>
                <div className="mono vsi-muted" style={{ fontSize: 11.5 }}>{s.sub}</div>
              </div>
            </li>
          ))}
        </ol>
        <div className="vsi-muted" style={{ fontSize: 11.5, marginTop: 14 }}>Simulated write-back · real lakehouse in Stage B</div>
      </div>
    </div>
  );
}
