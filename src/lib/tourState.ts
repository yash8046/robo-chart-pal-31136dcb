/**
 * Tiny global flag for "the guided tutorial is currently on screen".
 *
 * Other blocking UI (update gate, promo popup) subscribes to this so it never
 * covers the tour spotlight — those prompts simply wait until the tour ends.
 */
let active = false;
const listeners = new Set<(v: boolean) => void>();

export function isTourActive() {
  return active;
}

export function setTourActive(v: boolean) {
  if (active === v) return;
  active = v;
  listeners.forEach((l) => {
    try { l(v); } catch { /* ignore */ }
  });
}

export function subscribeTourActive(cb: (v: boolean) => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
