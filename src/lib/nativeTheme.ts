import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Bridge to the native ThemePrefs Capacitor plugin. Persists the user's
 * selected app theme into Android SharedPreferences so MainActivity can read
 * it BEFORE super.onCreate on the next cold start and paint the correct
 * brand surface as the first window/WebView frame.
 *
 * No-op on web — only the native cold-start flicker needs this bridge.
 */
interface ThemePrefsPlugin {
  set(options: { theme: 'light' | 'dark' | 'system' }): Promise<{ theme: string }>;
  get(): Promise<{ theme: string }>;
}

const ThemePrefs = registerPlugin<ThemePrefsPlugin>('ThemePrefs');

export async function persistNativeTheme(theme: 'light' | 'dark' | 'system'): Promise<void> {
  // ThemePrefs is an Android-only plugin (cold-start theme paint).
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return;
  try {
    await ThemePrefs.set({ theme });
  } catch (e) {
    // Plugin missing on older builds — safe to ignore.
    console.warn('persistNativeTheme failed:', e);
  }
}
