import { useEffect } from 'react';
import { resolveView, useUi } from '../state/ui';

/** 🖥️ / 📱 switch + "M" shortcut. Hidden on real phones (they are always mobile). */
export function ViewModeToggle({ compact = false }: { compact?: boolean }) {
  const viewMode = useUi((s) => s.viewMode);
  const toggleViewMode = useUi((s) => s.toggleViewMode);
  const theme = useUi((s) => s.theme);
  const toggleTheme = useUi((s) => s.toggleTheme);
  const view = resolveView(viewMode);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'm' || e.key === 'M') toggleViewMode();
      if (e.key === 't' || e.key === 'T') toggleTheme();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleViewMode, toggleTheme]);

  const btn: React.CSSProperties = {
    minHeight: compact ? 36 : 40,
    padding: '0 14px',
    borderRadius: 999,
    border: '1px solid var(--vsi-border)',
    background: 'var(--vsi-surface-2)',
    fontSize: 13,
    fontWeight: 600,
  };

  return (
    <div style={{ display: 'flex', gap: 8 }} role="group" aria-label="Display options">
      <button type="button" style={btn} onClick={toggleViewMode} title="Toggle Web / Mobile view (M)">
        {view === 'mobile' ? '🖥️ Web view' : '📱 Mobile view'}
      </button>
      <button type="button" style={btn} onClick={toggleTheme} title="Toggle theme (T)">
        {theme === 'deep-ore' ? '☀ Daylight' : '◐ Deep Ore'}
      </button>
    </div>
  );
}
