import { resolveView, useUi } from './ui';

/** Which shell is rendering: screens adapt density and inputs (camera only in mobile). */
export function useView(): 'desktop' | 'mobile' {
  return resolveView(useUi((s) => s.viewMode));
}
