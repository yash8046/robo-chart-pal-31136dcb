import { Capacitor } from '@capacitor/core';

/**
 * Single source of truth for "are we running inside the Capacitor native shell".
 * Evaluated once at module load — value can never change across the session.
 *
 * Use this to gate Android/iOS-only performance fallbacks (e.g. disabling
 * backdrop-blur and heavy shadows that the Android WebView re-rasterizes
 * every frame during animations).
 */
export const IS_NATIVE: boolean = (() => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
})();
