import { create } from 'zustand';

/** auto = pick by viewport; desktop = supervisor multi-pane; mobile = field worker (camera) view. */
export type ViewMode = 'auto' | 'desktop' | 'mobile';
export type Theme = 'deep-ore' | 'daylight';

const MOBILE_BREAKPOINT = 768;
const LS_VIEW = 'vsi.viewMode';
const LS_THEME = 'vsi.theme';

function readInitialView(): ViewMode {
  const fromUrl = new URLSearchParams(window.location.search).get('view');
  if (fromUrl === 'desktop' || fromUrl === 'mobile' || fromUrl === 'auto') return fromUrl;
  const stored = localStorage.getItem(LS_VIEW);
  return stored === 'desktop' || stored === 'mobile' ? stored : 'auto';
}

function readInitialTheme(): Theme {
  return localStorage.getItem(LS_THEME) === 'daylight' ? 'daylight' : 'deep-ore';
}

export const isPhoneViewport = () => {
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const shortSide = Math.min(window.innerWidth, window.innerHeight);
  return window.innerWidth < MOBILE_BREAKPOINT || (coarse && shortSide < 600);
};

interface UiState {
  viewMode: ViewMode;
  theme: Theme;
  /** Simulated connectivity for the demo (F-10); real offline sync is Stage B+. */
  online: boolean;
  setViewMode: (m: ViewMode) => void;
  toggleViewMode: () => void;
  toggleTheme: () => void;
  toggleOnline: () => void;
}

function syncUrl(mode: ViewMode) {
  const url = new URL(window.location.href);
  if (mode === 'auto') url.searchParams.delete('view');
  else url.searchParams.set('view', mode);
  window.history.replaceState(null, '', url);
}

export const useUi = create<UiState>((set, get) => ({
  viewMode: readInitialView(),
  theme: readInitialTheme(),
  online: true,
  toggleOnline: () => set({ online: !get().online }),
  setViewMode: (viewMode) => {
    localStorage.setItem(LS_VIEW, viewMode);
    syncUrl(viewMode);
    set({ viewMode });
  },
  toggleViewMode: () => {
    const current = resolveView(get().viewMode);
    get().setViewMode(current === 'mobile' ? 'desktop' : 'mobile');
  },
  toggleTheme: () => {
    const theme: Theme = get().theme === 'deep-ore' ? 'daylight' : 'deep-ore';
    localStorage.setItem(LS_THEME, theme);
    set({ theme });
  },
}));

/** Real phones always get the mobile shell; wide screens honour the toggle. */
export function resolveView(mode: ViewMode): 'desktop' | 'mobile' {
  if (isPhoneViewport()) return 'mobile';
  return mode === 'mobile' ? 'mobile' : 'desktop';
}
