import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Bridge to the native ThemePrefs Capacitor plugin. Persists the user's
 * selected app theme outside web storage so Android and iOS can paint the
 * correct app-owned surface before the WebView renders.
 *
 * No-op on web — only native cold-start handoff needs this bridge.
 */
interface ThemePrefsPlugin {
  set(options: { theme: 'light' | 'dark' | 'system' }): Promise<{ theme: string }>;
  get(): Promise<{ theme: string }>;
}

const ThemePrefs = registerPlugin<ThemePrefsPlugin>('ThemePrefs');

export async function persistNativeTheme(theme: 'light' | 'dark' | 'system'): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await ThemePrefs.set({ theme });
  } catch (e) {
    // Plugin missing on older builds — safe to ignore.
    console.warn('persistNativeTheme failed:', e);
  }
}
