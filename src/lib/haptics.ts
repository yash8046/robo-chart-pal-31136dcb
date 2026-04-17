import { Capacitor } from '@capacitor/core';

/**
 * Lightweight haptic helper. No-op on web; uses Capacitor Haptics on native.
 * All calls are fire-and-forget; failures are swallowed silently.
 */
const isNative = Capacitor.isNativePlatform();

async function impact(style: 'Light' | 'Medium' | 'Heavy') {
  if (!isNative) return;
  try {
    const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
    await Haptics.impact({ style: ImpactStyle[style] });
  } catch {}
}

async function notify(type: 'SUCCESS' | 'WARNING' | 'ERROR') {
  if (!isNative) return;
  try {
    const { Haptics, NotificationType } = await import('@capacitor/haptics');
    await Haptics.notification({ type: NotificationType[type] });
  } catch {}
}

export const haptics = {
  /** Subtle tap — pin/unpin, toggle */
  light: () => impact('Light'),
  /** Confirm — button press, selection */
  medium: () => impact('Medium'),
  /** Strong — destructive actions */
  heavy: () => impact('Heavy'),
  /** Price alert triggered, mission complete */
  success: () => notify('SUCCESS'),
  warning: () => notify('WARNING'),
  error: () => notify('ERROR'),
  /** Quick selection feedback (Android only — falls back to light tap) */
  selection: async () => {
    if (!isNative) return;
    try {
      const { Haptics } = await import('@capacitor/haptics');
      await Haptics.selectionStart();
      await Haptics.selectionChanged();
      await Haptics.selectionEnd();
    } catch {}
  },
};
