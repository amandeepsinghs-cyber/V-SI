import { useEffect, useState } from 'react';
import { DeviceFrame } from '../shell/DeviceFrame';
import { isPhoneViewport, resolveView, useUi } from '../state/ui';
import { Approvals, DocViewer, Home, ReportView, Session } from './Screens';
import { PersonasView } from './Journey';
import { LibraryView } from './Ops';
import { useV2 } from './store2';
import './v2.css';

function TopBar({ mobile }: { mobile: boolean }) {
  const { view, go, requests, speak, toggleSpeak } = useV2();
  const toggleViewMode = useUi((s) => s.toggleViewMode);
  const toggleTheme = useUi((s) => s.toggleTheme);
  const theme = useUi((s) => s.theme);
  const pending = Object.values(requests).filter((r) => r.status === 'pending_approval').length;
  return (
    <header className={`top2${mobile ? ' m' : ''}`}>
      <button type="button" className="top2-brand" onClick={() => go('home')}>
        <span className="vsi-mark sm" aria-hidden>V</span>
        <span className="vsi-wordmark" style={{ fontSize: mobile ? 18 : 20 }}>V-SI</span>
        {!mobile && <span className="top2-sub">Vedanta Super Intelligence</span>}
      </button>
      <nav className="top2-nav">
        {!mobile && (
          <>
            <button type="button" className={view === 'home' ? 'on' : ''} onClick={() => go('home')}>Home</button>
            <button type="button" className={view === 'personas' ? 'on' : ''} onClick={() => go('personas')}>Personas</button>
            <button type="button" className={view === 'session' ? 'on' : ''} onClick={() => go('session')}>Session</button>
            <button type="button" className={view === 'library' ? 'on' : ''} onClick={() => go('library')}>Past fixes</button>
            <button type="button" className={view === 'approvals' ? 'on' : ''} onClick={() => go('approvals')}>
              Approvals{pending > 0 && <span className="nav-badge">{pending}</span>}
            </button>
          </>
        )}
        <button type="button" className="icon2" onClick={toggleSpeak} title="Spoken replies">{speak ? '🔈' : '🔇'}</button>
        <button type="button" className="icon2" onClick={toggleTheme} title="Theme (T)">{theme === 'deep-ore' ? '☀' : '◐'}</button>
        {!isPhoneViewport() && (
          <button type="button" className="toggle2" onClick={toggleViewMode} title="Toggle Web / Mobile (M)">
            {mobile ? '🖥️ Web' : '📱 Mobile'}
          </button>
        )}
      </nav>
    </header>
  );
}

function Body({ mobile }: { mobile: boolean }) {
  const view = useV2((s) => s.view);
  return (
    <div className={`v2${mobile ? ' m' : ''}`}>
      <TopBar mobile={mobile} />
      <main className="v2-main">
        {view === 'home' && <Home mobile={mobile} />}
        {view === 'home' && (
          <div className="demo-notice">Demo environment · synthetic Vedanta-style records · sample clips are AI-generated · live captures are analysed in real time</div>
        )}
        {view === 'session' && <Session mobile={mobile} />}
        {view === 'approvals' && <Approvals mobile={mobile} />}
        {view === 'personas' && <PersonasView mobile={mobile} />}
        {view === 'library' && <LibraryView mobile={mobile} />}
      </main>
      {mobile && (
        <nav className="v2-tabs">
          <button type="button" className={view === 'home' ? 'on' : ''} onClick={() => useV2.getState().go('home')}>◉<span>Home</span></button>
          <button type="button" className={view === 'personas' ? 'on' : ''} onClick={() => useV2.getState().go('personas')}>👷<span>Personas</span></button>
          <button type="button" className={view === 'session' ? 'on' : ''} onClick={() => useV2.getState().go('session')}>◎<span>Session</span></button>
          <button type="button" className={view === 'approvals' ? 'on' : ''} onClick={() => useV2.getState().go('approvals')}>✓<span>Approvals</span></button>
        </nav>
      )}
      <DocViewer />
      <ReportView />
    </div>
  );
}

export function V2App() {
  const viewMode = useUi((s) => s.viewMode);
  const theme = useUi((s) => s.theme);
  const toggleViewMode = useUi((s) => s.toggleViewMode);
  const toggleTheme = useUi((s) => s.toggleTheme);
  const { init, toast } = useV2();
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [, force] = useState(0);

  useEffect(() => {
    init().then(() => setReady(true)).catch((e: Error) => setErr(e.message));
    const onResize = () => force((n) => n + 1);
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'm' || e.key === 'M') toggleViewMode();
      if (e.key === 't' || e.key === 'T') toggleTheme();
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
    };
  }, [init, toggleViewMode, toggleTheme]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  if (err) return <div className="splash"><div className="vsi-wordmark" style={{ fontSize: 40 }}>V-SI</div><div className="vsi-muted">API offline: {err}</div></div>;
  if (!ready) return <div className="splash"><div className="splash-orb" /><div className="vsi-wordmark" style={{ fontSize: 44 }}>V-SI</div><div>Vedanta Super Intelligence</div></div>;

  const mobileView = resolveView(viewMode) === 'mobile';
  const body = !mobileView ? <Body mobile={false} /> : isPhoneViewport() ? <Body mobile /> : <DeviceFrame><Body mobile /></DeviceFrame>;
  return (
    <>
      {body}
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}
