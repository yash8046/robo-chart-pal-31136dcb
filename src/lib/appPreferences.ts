// Device-local app preferences — text size and haptics.
// Plain localStorage so these work without a session and survive sign-out.
// Each preference exposes a getter, a setter, and a React hook that keeps the
// subscribed component in sync when the setter runs from anywhere.

import { useEffect, useState } from 'react';

const TEXT_SIZE_KEY = 'app_text_size:v1';
const HAPTICS_KEY = 'app_haptics:v1';

/** Vibration on touch, on unless the person turned it off on this device. */
export const hapticsStore = {
  get(): boolean { try { return localStorage.getItem(HAPTICS_KEY) !== '0'; } catch { return true; } },
  set(on: boolean) { try { localStorage.setItem(HAPTICS_KEY, on ? '1' : '0'); } catch { /* stays on for this visit */ } },
};

export const DEFAULT_TEXT_SIZE = 100;
export const MIN_TEXT_SIZE = 70;
export const MAX_TEXT_SIZE = 140;

// Changes are broadcast via a window event so other open components refresh.
const PREF_EVENT = 'app-preferences-changed';
const broadcast = (key: string) => {
  try { window.dispatchEvent(new CustomEvent(PREF_EVENT, { detail: { key } })); } catch {}
};

const readNum = (key: string, fallback: number, min: number, max: number): number => {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const n = Number(raw);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, Math.round(n)));
  } catch { return fallback; }
};

export const textSizeStore = {
  get(): number {
    return readNum(TEXT_SIZE_KEY, DEFAULT_TEXT_SIZE, MIN_TEXT_SIZE, MAX_TEXT_SIZE);
  },
  set(pct: number) {
    const clamped = Math.min(MAX_TEXT_SIZE, Math.max(MIN_TEXT_SIZE, Math.round(pct)));
    try { localStorage.setItem(TEXT_SIZE_KEY, String(clamped)); } catch {}
    this.apply(clamped);
    broadcast(TEXT_SIZE_KEY);
  },
  reset() { this.set(DEFAULT_TEXT_SIZE); },
  apply(pct = this.get()) {
    try {
      // Tailwind/shadcn pin everything off html rem. Scaling the root font
      // size scales the whole app proportionally — same mechanism iOS /
      // Android accessibility sliders use.
      document.documentElement.style.setProperty('font-size', `${(pct / 100) * 16}px`);
    } catch {}
  },
};

export function useTextSize(): [number, (pct: number) => void] {
  const [size, setSize] = useState<number>(() => textSizeStore.get());
  useEffect(() => {
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent).detail as { key?: string } | undefined;
      if (!detail || detail.key === TEXT_SIZE_KEY) setSize(textSizeStore.get());
    };
    window.addEventListener(PREF_EVENT, onChange);
    return () => window.removeEventListener(PREF_EVENT, onChange);
  }, []);
  return [size, pct => textSizeStore.set(pct)];
}
