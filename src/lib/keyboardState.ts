import { Capacitor } from '@capacitor/core';

/** Marks <html> while the on-screen keyboard is up; index.css then hides the bars that would float above it. */
export async function trackKeyboard(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const { Keyboard } = await import('@capacitor/keyboard');
    const mark = (open: boolean) => document.documentElement.classList.toggle('keyboard-open', open);
    await Keyboard.addListener('keyboardWillShow', () => mark(true));
    await Keyboard.addListener('keyboardWillHide', () => mark(false));
  } catch { /* the bars stay visible, as before */ }
}
