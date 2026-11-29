import { useEffect, useState } from 'react';
import { DesktopShell } from '../shell/DesktopShell';
import { MobileShell } from '../shell/MobileShell';
import { DeviceFrame } from '../shell/DeviceFrame';
import { Splash } from '../shell/Splash';
import { Flywheel } from '../shell/Flywheel';
import { isPhoneViewport, resolveView, useUi } from '../state/ui';
import { useSession } from '../state/session';
import '../design-system/screens.css';

const SPLASH_MIN_MS = 900;

export function App() {
  const viewMode = useUi((s) => s.viewMode);
  const theme = useUi((s) => s.theme);
  const init = useSession((s) => s.init);
  const toast = useSession((s) => s.toast);
  const ready = useSession((s) => s.boot !== null || s.bootError !== null);
  const [minElapsed, setMinElapsed] = useState(false);
  const [, forceResize] = useState(0);

  useEffect(() => {
    void init();
    const t = setTimeout(() => setMinElapsed(true), SPLASH_MIN_MS);
    return () => clearTimeout(t);
  }, [init]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const onResize = () => forceResize((n) => n + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  if (!ready || !minElapsed) return <Splash />;

  const view = resolveView(viewMode);
  const body =
    view === 'desktop' ? (
      <DesktopShell />
    ) : isPhoneViewport() ? (
      <MobileShell />
    ) : (
      <DeviceFrame>
        <MobileShell />
      </DeviceFrame>
    );

  return (
    <>
      {body}
      <Flywheel />
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}
