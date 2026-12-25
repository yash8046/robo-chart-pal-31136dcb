import { Capacitor } from '@capacitor/core';
import { hapticsStore } from './appPreferences';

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
let lastFiredAt = 0;
const MIN_GAP_MS = 45; // suppress rapid double-taps that stack into a buzz
let hapticsModulePromise: Promise<typeof import('@capacitor/haptics')> | null = null;

function canUseNativeHaptics() {
  return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable?.('Haptics') !== false && hapticsStore.get();
}

function loadHaptics() {
  hapticsModulePromise ||= import('@capacitor/haptics');
  return hapticsModulePromise;
}

function shouldFire() {
  const now = performance.now();
  if (now - lastFiredAt < MIN_GAP_MS) return false;
  lastFiredAt = now;
  return true;
}

async function tick() {
  if (!canUseNativeHaptics() || !shouldFire()) return;
  try {
    const { Haptics, ImpactStyle } = await loadHaptics();
    // Light impact is the most reliable cross-platform tactile response.
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch { /* noop */ }
}

async function doubleTick() {
  if (!canUseNativeHaptics()) return;
  await tick();
  // Slight gap so the two ticks read as a confirmation, not a buzz.
  await new Promise((r) => setTimeout(r, 65));
  lastFiredAt = 0; // allow the second tick through
  await tick();
}

async function successTick() {
  if (!canUseNativeHaptics() || !shouldFire()) return;
  try {
    const { Haptics, NotificationType } = await loadHaptics();
    await Haptics.notification({ type: NotificationType.Success });
  } catch {
    lastFiredAt = 0;
    await doubleTick();
  }
}

export const haptics = {
  /** Warm native plugin import after a screen opens so first real tap is instant. */
  prepare: () => { if (canUseNativeHaptics()) void loadHaptics(); },
  /** Subtle tap — pin/unpin, toggle, swipe between items. */
  light: () => tick(),
  /** Confirm — button press, selection. Same crisp tick (no buzz). */
  medium: () => tick(),
  /** Strong / destructive — two crisp ticks instead of a long motor buzz. */
  heavy: () => doubleTick(),
  /** Order filled, mission complete, price alert. */
  success: () => successTick(),
  warning: () => tick(),
  error: () => doubleTick(),
  /** Quick selection feedback while scrolling pickers. */
  selection: () => tick(),
};
