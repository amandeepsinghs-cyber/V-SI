import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import type { DataSource, Detection, DronaCard, GuideStep, Report, SopCitation, Verdict } from '../lib/contracts';
import './components.css';

/* ---------------- Orb: the signature "intelligence is on" element ---------------- */
export type OrbState = 'idle' | 'listening' | 'thinking' | 'done';

export function Orb({ state = 'idle', size = 160, onClick, label }: { state?: OrbState; size?: number; onClick?: () => void; label?: string }) {
  return (
    <button
      type="button"
      className={`orb orb-${state}`}
      style={{ width: size, height: size }}
      onClick={onClick}
      aria-label={label ?? 'Talk to V-SI'}
    >
      <span className="orb-core" />
      <span className="orb-ring r1" />
      <span className="orb-ring r2" />
      <span className="orb-glyph">{state === 'done' ? '✓' : state === 'listening' ? '◉' : '🎙'}</span>
    </button>
  );
}

/* ---------------- Buttons & chips ---------------- */
type BtnVariant = 'primary' | 'gradient' | 'ghost' | 'stop' | 'green';

export function Button({ variant = 'primary', block, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; block?: boolean }) {
  return (
    <button type="button" className={`btn btn-${variant}${block ? ' btn-block' : ''} ${className}`} {...rest}>
      {children}
    </button>
  );
}

export function Chip({ active, children, onClick }: { active?: boolean; children: ReactNode; onClick?: () => void }) {
  return (
    <button type="button" className={`chip${active ? ' chip-active' : ''}`} onClick={onClick}>
      {children}
    </button>
  );
}

export function SourceBadge({ source }: { source?: DataSource }) {
  if (!source) return null;
  const label = source === 'seed-placeholder' ? 'Seed placeholder data' : source === 'generated' ? 'Synthetic KB · draft' : 'Live';
  return <span className={`source-badge src-${source}`} title="Data provenance">{label}</span>;
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="section-title">
      <h3>{children}</h3>
      {aside}
    </div>
  );
}

/* ---------------- Verdict & lens ---------------- */
export function VerdictBanner({ verdict, headline, severity }: { verdict: Verdict; headline: string; severity: string }) {
  return (
    <div className={`verdict verdict-${verdict.toLowerCase()}`} role="alert">
      <span className="verdict-icon">{verdict === 'STOP' ? '⛔' : verdict === 'CAUTION' ? '⚠' : '✓'}</span>
      <div>
        <div className="verdict-headline">{headline}</div>
        <div className="verdict-sev mono">{severity}</div>
      </div>
    </div>
  );
}

export function DetectionOverlay({ src, detections = [], scanning, alt, hud }: { src: string; detections?: Detection[]; scanning?: boolean; alt: string; hud?: string }) {
  return (
    <div className={`lens-frame${scanning ? ' is-scanning' : ''}${hud ? ' is-cctv' : ''}`}>
      <img src={src} alt={alt} />
      {hud && <CctvHud cam={hud} />}
      {scanning && <span className="scan-line" />}
      {scanning && <span className="scan-grid" />}
      {!scanning &&
        detections.map((d, i) => (
          <div
            key={i}
            className={`det det-${d.kind}`}
            style={{ left: `${d.box[0]}%`, top: `${d.box[1]}%`, width: `${d.box[2]}%`, height: `${d.box[3]}%`, animationDelay: `${i * 140}ms` }}
          >
            <span className="det-label">{d.label}</span>
          </div>
        ))}
    </div>
  );
}

function CctvHud({ cam }: { cam: string }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="cctv-hud mono" aria-hidden>
      <span className="cctv-rec">● REC</span>
      <span>{cam}</span>
      <span className="cctv-time">{now.toLocaleString('en-IN', { hour12: false })}</span>
    </div>
  );
}

/* ---------------- Grounding ---------------- */
export function CitationCard({ c, compact }: { c: SopCitation; compact?: boolean }) {
  const [lineTag, ...rest] = c.quote.split(':');
  const hasTag = /^Line \d+/i.test(lineTag) && rest.length > 0;
  return (
    <article className="cite">
      <header className="cite-head">
        <span className="cite-id mono">{c.sopId}</span>
        <span className="cite-lines mono">{c.lineRange}</span>
      </header>
      {!compact && <div className="cite-title">{c.title}</div>}
      <div className="cite-section vsi-muted">{c.section}</div>
      <blockquote className="cite-quote">
        {hasTag && <span className="cite-line-tag mono">{lineTag}</span>}
        <span className="cite-hl">{hasTag ? rest.join(':').trim() : c.quote}</span>
      </blockquote>
      {c.criticalRisk && !compact && <div className="cite-risk mono">{c.criticalRisk}</div>}
    </article>
  );
}

export function DronaView({ d, lang }: { d: DronaCard; lang?: string }) {
  const vern = lang && lang !== 'en' ? d.vernacular[lang] : undefined;
  return (
    <article className="drona">
      <header className="drona-head">
        <span className="drona-tag">SAKSHAM DRONA · Verified fix</span>
        <span className="mono drona-id">{d.cardId}</span>
      </header>
      <div className="drona-site">{d.site}</div>
      <p className="drona-fix">{d.verifiedFix}</p>
      {d.outcome && <p className="drona-outcome">↗ {d.outcome}</p>}
      {vern && <p className="drona-vern">{vern}</p>}
    </article>
  );
}

export function StepList({ steps, done = [], onToggle }: { steps: GuideStep[]; done?: number[]; onToggle?: (n: number) => void }) {
  return (
    <ol className="steps">
      {steps.map((s) => {
        const isDone = done.includes(s.n);
        return (
          <li key={s.n} className={isDone ? 'done' : ''}>
            <button type="button" className="step-n" onClick={() => onToggle?.(s.n)} aria-label={`Mark step ${s.n}`}>
              {isDone ? '✓' : s.n}
            </button>
            <div>
              <div className="step-text">{s.text}</div>
              <div className="step-ref mono">{s.sopRef}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/* ---------------- Reports ---------------- */
export function StatusPill({ status }: { status: Report['status'] }) {
  const map: Record<Report['status'], string> = {
    draft: 'Draft',
    pending_approval: 'Pending approval',
    sent: 'Sent',
    sent_dry_run: 'Approved · dry run',
  };
  return <span className={`status status-${status}`}>{map[status]}</span>;
}

export function ReportPaper({ r }: { r: Report }) {
  return (
    <div className="paper">
      <header className="paper-head">
        <div>
          <div className="paper-brand">vedanta <span>· V-SI</span></div>
          <div className="paper-code mono">{r.code} · {r.reportId}</div>
        </div>
        <StatusPill status={r.status} />
      </header>
      <h2 className="paper-title">{r.title}</h2>
      <div className="paper-meta mono">
        <span>{r.site}</span>
        <span>{new Date(r.createdAt).toLocaleString()}</span>
        <span>Persona {r.personaId}</span>
      </div>
      <div className="paper-sev">{r.severity}</div>
      <img className="paper-photo" src={r.photoUrl} alt="Captured field evidence" />
      {r.sections.map((s) => (
        <section key={s.heading} className="paper-sec">
          <h4>{s.heading}</h4>
          {s.body && <p style={{ whiteSpace: 'pre-line' }}>{s.body}</p>}
          {s.items.length > 0 && (
            <ul>
              {s.items.map((it) => (
                <li key={it}>{it}</li>
              ))}
            </ul>
          )}
        </section>
      ))}
      <footer className="paper-foot mono">To: {r.recipient} · Generated by V-SI · {r.dataSource}</footer>
    </div>
  );
}

/* ---------------- Misc ---------------- */
export function Empty({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <div className="empty-title">{title}</div>
      {children && <div className="vsi-muted">{children}</div>}
    </div>
  );
}

export function Avatar({ personaId, size = 40 }: { personaId: string; size?: number }) {
  return (
    <span className="avatar" style={{ width: size, height: size }}>
      <img
        src={`/avatars/${personaId}_thumb.jpg`}
        alt=""
        onError={(e) => {
          (e.currentTarget as HTMLImageElement).style.display = 'none';
        }}
      />
      <span className="avatar-fallback mono">{personaId}</span>
    </span>
  );
}
