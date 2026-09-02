import { Capacitor } from '@capacitor/core';

/**
 * iOS-only WebView shell tuning. Mirrors what MainActivity does natively on
 * Android (keyboard behaviour, status-bar glyphs, safe-area insets) but from
 * JS, because on iOS all of it is exposed through Capacitor plugins.
 *
 * Everything here is best-effort and wrapped in try/catch: a missing plugin or
 * an older build must never break app boot.
 */

let started = false;

export async function initIosShell(): Promise<void> {
  if (started) return;
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'ios') return;
  started = true;

  await setupKeyboard();
  setupStatusBarThemeSync();
}

async function setupKeyboard(): Promise<void> {
  try {
    const { Keyboard, KeyboardResize } = await import('@capacitor/keyboard');

    // `native` resizes the whole WebView frame when the keyboard appears, so
    // fixed bottom bars/buttons stay above the keyboard instead of being
    // covered by it (the Android build achieves this with adjustResize).
    try { await Keyboard.setResizeMode({ mode: KeyboardResize.Native }); } catch {}
    // Keep the Done/prev/next accessory bar — iOS users expect a way to
    // dismiss the keyboard from inside numeric/decimal inputs.
    try { await Keyboard.setAccessoryBarVisible({ isVisible: true }); } catch {}
    // Let the page (not WKWebView) own scrolling while the keyboard is up.
    try { await Keyboard.setScroll({ isDisabled: true }); } catch {}

    // Guarantee the focused input is visible once the keyboard finished
    // animating in. Works for inputs inside modals/bottom sheets too.
    Keyboard.addListener('keyboardDidShow', () => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return;
      const tag = el.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && !el.isContentEditable) return;
      try {
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch {}
    }).catch(() => {});

    // Reset any residual scroll offset left behind by the keyboard dismissal.
    Keyboard.addListener('keyboardDidHide', () => {
      try { window.scrollTo({ top: 0 }); } catch {}
    }).catch(() => {});
  } catch {
    /* plugin unavailable — ignore */
  }
}

/**
 * The status-bar glyph color must follow the IN-APP theme (user toggleable),
 * not the OS appearance, otherwise light mode renders white glyphs on the
 * light cream surface.
 */
function setupStatusBarThemeSync(): void {
  const apply = async () => {
    try {
      const { StatusBar, Style } = await import('@capacitor/status-bar');
      const isDark = document.documentElement.classList.contains('dark');
      await StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light });
    } catch {}
  };
  void apply();
  try {
    const observer = new MutationObserver(() => { void apply(); });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  } catch {}
}
