// Build-time injected version/build constants. These are baked into the bundle
// by Vite (`define.__APP_VERSION__` / `__BUILD_NUMBER__`). They are **read-only**
// and represent the version of the code the user actually loaded. The backend
// is the sole source of truth for whether this version is still supported — these
// constants are only sent on every outbound API call so the server can decide.
import { Capacitor } from '@capacitor/core';

declare const __APP_VERSION__: string;
declare const __BUILD_NUMBER__: number;
declare const __IOS_APP_VERSION__: string;
declare const __IOS_BUILD_NUMBER__: number;

export type AppPlatform = 'android' | 'ios' | 'web';

export const PLATFORM: AppPlatform = (() => {
  try {
    const p = Capacitor.getPlatform();
    if (p === 'android') return 'android';
    if (p === 'ios') return 'ios';
  } catch {
    /* fall through */
  }
  return 'web';
})();

export const APP_VERSION: string =
  PLATFORM === 'ios' && typeof __IOS_APP_VERSION__ !== 'undefined' ? __IOS_APP_VERSION__
    : typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.0.0';

export const BUILD_NUMBER: number =
  PLATFORM === 'ios' && typeof __IOS_BUILD_NUMBER__ !== 'undefined' ? __IOS_BUILD_NUMBER__
    : typeof __BUILD_NUMBER__ !== 'undefined' ? __BUILD_NUMBER__ : 0;

export const ENVIRONMENT: string = import.meta.env.MODE || 'production';

export function appVersionHeaders(): Record<string, string> {
  return {
    'x-app-version': APP_VERSION,
    'x-app-build': String(BUILD_NUMBER),
    'x-app-platform': PLATFORM,
    'x-app-env': ENVIRONMENT,
  };
}
