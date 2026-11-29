import { useEffect, useState } from 'react';
import { Button } from '../../design-system/components';
import { useSession } from '../../state/session';

interface Reading {
  assetId: string;
  signal: string;
  unit: string;
  value: number;
  normal: number;
  min: number;
  max: number;
}
interface Frame {
  personaId: string;
  ts: string;
  readings: Reading[];
  alert: { assetId: string; signal: string; label: string; value: number; unit: string } | null;
  anomalyArmed: boolean;
}

/** Subscribes to /api/live/{persona} (SSE). Returns the latest frame or null. */
export function useLive(personaId: string | null): Frame | null {
  const [frame, setFrame] = useState<Frame | null>(null);
  useEffect(() => {
    if (!personaId || typeof EventSource === 'undefined') return;
    const es = new EventSource(`/api/live/${personaId}`);
    es.onmessage = (e) => setFrame(JSON.parse(e.data) as Frame);
    es.onerror = () => es.close();
    return () => es.close();
  }, [personaId]);
  return frame;
}

const pct = (r: Reading) => Math.max(0, Math.min(100, ((r.value - r.min) / (r.max - r.min || 1)) * 100));
const off = (r: Reading) => Math.abs(r.value - r.normal) > 0.15 * (r.max - r.min);

/** Web view: live telemetry strip for one persona's fleet + "simulate anomaly" control. */
export function LiveStrip({ personaId }: { personaId: string }) {
  const frame = useLive(personaId);
  const { ask, go } = useSession();
  const assets = frame ? [...new Set(frame.readings.map((r) => r.assetId))] : [];
  return (
    <div className="live-strip">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="section-title" style={{ margin: 0 }}>
          <h3>Live telemetry · {personaId}</h3>
        </div>
        <div className="row">
          <span className="live-dot">{frame ? new Date(frame.ts).toLocaleTimeString() : 'connecting…'}</span>
          <Button variant="ghost" onClick={() => void fetch(`/api/live/${personaId}/trigger`, { method: 'POST' })}>⚡ Simulate live event</Button>
        </div>
      </div>
      {frame?.alert && (
        <div className="live-alert">
          <span>⚠ {frame.alert.label}: {frame.alert.value} {frame.alert.unit}</span>
          <Button
            variant="gradient"
            onClick={() => {
              go('ask');
              void ask(`Live alert: ${frame.alert!.label} (${frame.alert!.signal} = ${frame.alert!.value} ${frame.alert!.unit}). What should I do?`);
            }}
          >
            Ask V-SI
          </Button>
        </div>
      )}
      <div className="live-grid">
        {assets.map((a) => (
          <div key={a} className="live-asset">
            <div className="mono" style={{ fontWeight: 700, fontSize: 12 }}>{a}</div>
            {frame!.readings.filter((r) => r.assetId === a).map((r) => (
              <div key={r.signal} className={`live-sig${off(r) ? ' off' : ''}`}>
                <span className="live-sig-name">{r.signal.replace(/_/g, ' ')}</span>
                <span className="live-bar"><span style={{ width: `${pct(r)}%` }} /></span>
                <span className="mono live-val">{r.unit === 'bool' ? (r.value ? 'ON' : 'OFF') : `${r.value} ${r.unit}`}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Mobile view: compact alert card that opens Ask with the live context. */
export function LiveAlertCard({ personaId }: { personaId: string }) {
  const frame = useLive(personaId);
  const { ask, go } = useSession();
  if (!frame?.alert) return null;
  return (
    <button
      type="button"
      className="alert-row live-alert-mobile"
      onClick={() => {
        go('ask');
        void ask(`Live alert: ${frame.alert!.label} (${frame.alert!.value} ${frame.alert!.unit}). What should I do?`);
      }}
    >
      <span>⚠</span>
      <span style={{ flex: 1, textAlign: 'left' }}>Live: {frame.alert.label} · {frame.alert.value} {frame.alert.unit}</span>
      <span>Ask ›</span>
    </button>
  );
}
