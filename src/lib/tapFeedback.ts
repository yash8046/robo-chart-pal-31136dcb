import { haptics } from './haptics';

/** Controls where a tap changes a selection. Plain buttons stay silent; orders have their own, stronger feedback. */
const SELECTION = '[role="tab"],[role="switch"],[role="radio"],[role="checkbox"],[role="menuitemradio"],[aria-pressed],[data-mobile-bottom-nav] a';

/** The control that a tap on `target` changes, or null when the tap changes nothing. */
export function changedControl(target: EventTarget | null): Element | null {
  const el = target instanceof Element ? target.closest(SELECTION) : null;
  if (!el || el.matches(':disabled,[aria-disabled="true"],[data-disabled]')) return null;
  const already = el.getAttribute('aria-selected') === 'true'
    || el.getAttribute('aria-current') === 'page'
    || (el.getAttribute('role') === 'radio' && el.getAttribute('aria-checked') === 'true');
  return already ? null : el;
}

let installed = false;

/** One listener for the whole app, so every tab, switch and toggle feels the same without code in each screen. */
export function initTapFeedback() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  // Capture: read the state before the tap changes it, and before a screen stops the event.
  document.addEventListener('click', e => { if (changedControl(e.target)) haptics.selection(); }, { capture: true, passive: true });
  // iOS shows `:active` styles only when the page listens for touches.
  document.addEventListener('touchstart', () => {}, { passive: true });
}
