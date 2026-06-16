import { Capacitor } from '@capacitor/core';

/**
 * Premium, subtle haptic helper.
 *
 * Design goal: feel like a single crisp "tick" — never a motor buzz.
 * On Android most devices have a basic vibrator (no haptic actuator), so
 * Medium/Heavy ImpactStyle just runs the motor for ~40–60ms which feels
 * cheap. We route everything through `selectionChanged` (Android renders
 * this as HapticFeedbackConstants.CLOCK_TICK / VIRTUAL_KEY — a single
 * snappy tick) and fall back to a very short Light impact otherwise.
 *
 * All calls are fire-and-forget and throttled to prevent stacking buzzes
 * when the same action fires multiple times in quick succession.
 */
const isNative = Capacitor.isNativePlatform();
const platform = isNative ? Capacitor.getPlatform() : 'web';

let lastFiredAt = 0;
const MIN_GAP_MS = 35; // suppress rapid double-taps that stack into a buzz

function shouldFire() {
  const now = performance.now();
  if (now - lastFiredAt < MIN_GAP_MS) return false;
  lastFiredAt = now;
  return true;
}

async function tick() {
  if (!isNative || !shouldFire()) return;
  try {
    const mod = await import('@capacitor/haptics');
    const { Haptics, ImpactStyle } = mod;
    // Android: selectionChanged → CLOCK_TICK (single snappy tick, no buzz).
    // iOS: Light impact via the Taptic Engine (subtle, premium).
    if (platform === 'android') {
      await Haptics.selectionChanged();
    } else {
      await Haptics.impact({ style: ImpactStyle.Light });
    }
  } catch { /* noop */ }
}

async function doubleTick() {
  if (!isNative) return;
  await tick();
  // Slight gap so the two ticks read as a confirmation, not a buzz.
  await new Promise((r) => setTimeout(r, 70));
  lastFiredAt = 0; // allow the second tick through
  await tick();
}

export const haptics = {
  /** Subtle tap — pin/unpin, toggle, swipe between items. */
  light: () => tick(),
  /** Confirm — button press, selection. Same crisp tick (no buzz). */
  medium: () => tick(),
  /** Strong / destructive — two crisp ticks instead of a long motor buzz. */
  heavy: () => doubleTick(),
  /** Order filled, mission complete, price alert. */
  success: () => doubleTick(),
  warning: () => tick(),
  error: () => doubleTick(),
  /** Quick selection feedback while scrolling pickers. */
  selection: () => tick(),
};
