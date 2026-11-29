import { useState } from 'react';
import { Button, CitationCard, Empty, SourceBadge, StepList } from '../../design-system/components';
import { useSession } from '../../state/session';

export function GuideScreen() {
  const { vision, chat, go, generateReport } = useSession();
  const lastChat = [...chat].reverse().find((m) => m.resp?.steps.length)?.resp;
  const steps = vision?.steps ?? lastChat?.steps ?? [];
  const citation = vision?.citation ?? lastChat?.citations[0];
  const [done, setDone] = useState<number[]>([]);

  if (!steps.length) {
    return (
      <Empty icon="☰" title="No active procedure">
        Scan a scene in Lens or ask V-SI a question to load step-by-step guidance.
        <div style={{ marginTop: 12 }}>
          <Button variant="gradient" onClick={() => go('lens')}>Open Lens</Button>
        </div>
      </Empty>
    );
  }

  const pct = Math.round((done.length / steps.length) * 100);
  const toggle = (n: number) => setDone((d) => (d.includes(n) ? d.filter((x) => x !== n) : [...d, n]));

  return (
    <div className="stack" style={{ maxWidth: 900 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 24 }}>Guided procedure</h2>
          <div className="vsi-muted" style={{ fontSize: 14 }}>Tick each step as the crew completes it. Every step is traceable to its clause.</div>
        </div>
        <SourceBadge source={vision?.dataSource ?? lastChat?.dataSource} />
      </div>
      <div className="progress"><span style={{ width: `${pct}%` }} /></div>
      <div className="mono vsi-muted" style={{ fontSize: 12 }}>{done.length}/{steps.length} steps · {pct}%</div>
      <StepList steps={steps} done={done} onToggle={toggle} />
      {citation && <CitationCard c={citation} />}
      <div className="row">
        <Button variant="green" disabled={pct < 100 || !vision} onClick={() => void generateReport()}>
          ✓ Close out &amp; generate report
        </Button>
        {pct < 100 && <span className="vsi-muted" style={{ fontSize: 13 }}>Complete all steps to close out</span>}
      </div>
    </div>
  );
}
