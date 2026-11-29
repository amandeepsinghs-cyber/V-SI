import { FEATURES, screenFor } from '../features/registry';
import { t } from '../i18n/strings';
import { useSession } from '../state/session';
import { isPhoneViewport, useUi } from '../state/ui';
import { ViewModeToggle } from './ViewModeToggle';
import './shell.css';

/** Field-worker layout: top bar · content · bottom tab bar with a raised centre mic (→ Ask). */
export function MobileShell() {
  const { active, go, reports, lang } = useSession();
  const online = useUi((s) => s.online);
  const toggleOnline = useUi((s) => s.toggleOnline);
  const mobileIds = FEATURES.filter((f) => f.shells.includes('mobile')).map((f) => f.id);
  const current = mobileIds.includes(active) ? active : 'home';
  const Screen = screenFor(current);
  const pending = reports.filter((r) => r.status === 'pending_approval').length;
  const left = FEATURES.filter((f) => f.id === 'home' || f.id === 'lens');
  const right = FEATURES.filter((f) => f.id === 'guide' || f.id === 'reports');

  const tab = (f: (typeof FEATURES)[number]) => (
    <button key={f.id} type="button" className={`mob-tab${f.id === current ? ' active' : ''}`} onClick={() => go(f.id)}>
      <span aria-hidden style={{ fontSize: 18, position: 'relative' }}>
        {f.icon}
        {f.id === 'reports' && pending > 0 && <span className="tab-dot" />}
      </span>
      <span>{t(lang, `nav.${f.id}`)}</span>
    </button>
  );

  return (
    <div className="mob">
      <header className="mob-top">
        <div className="row" style={{ gap: 8 }}>
          <span className="vsi-mark sm" aria-hidden>V</span>
          <span className="vsi-wordmark" style={{ fontSize: 20 }}>V-SI</span>
        </div>
        <button
          type="button"
          className={`mob-offline mono${online ? '' : ' is-offline'}`}
          onClick={toggleOnline}
          title="Simulate connectivity (demo)"
        >
          {online ? `● ${t(lang, 'status.online')}` : `⚡ ${t(lang, 'status.offline')}`}
        </button>
      </header>
      {!isPhoneViewport() && (
        <div className="mob-toggle">
          <ViewModeToggle compact />
        </div>
      )}
      {!online && <div className="offline-strip">{t(lang, 'status.offlineHint')}</div>}
      <main className="mob-main" key={current}>
        <Screen />
      </main>
      <nav className="mob-tabs" aria-label="Primary">
        {left.map(tab)}
        <div className="mob-tab mic-slot">
          <button
            type="button"
            className={`mob-mic${current === 'ask' ? ' active' : ''}`}
            aria-label="Speak to V-SI"
            onClick={() => go('ask')}
          >
            🎙
          </button>
          <span className={current === 'ask' ? 'mic-label active' : 'mic-label'}>{t(lang, 'nav.ask')}</span>
        </div>
        {right.map(tab)}
      </nav>
    </div>
  );
}
