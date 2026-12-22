// Device-local app preferences — text size + ticker tape settings.
// Plain localStorage so these work without a session and survive sign-out.
// Each preference exposes a getter, a setter, and a React hook that keeps the
// subscribed component in sync when the setter runs from anywhere.

import { useEffect, useState } from 'react';

const TEXT_SIZE_KEY = 'app_text_size:v1';
const TICKER_KEY = 'app_ticker_tape:v2';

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

// ── Ticker tape ──────────────────────────────────────────────────────────
// Preset symbols the user can toggle on/off. These match the six Indian
// indices our MarketIndices helper already knows how to batch-fetch from
// the upstream, so adding/removing one is a one-click flip.
export interface TickerTapeSymbolSpec {
  symbol: string;        // Yahoo-style index symbol, e.g. "^NSEI"
  display: string;       // short label rendered on the ticker, e.g. "NIFTY"
}

export const TICKER_TAPE_PRESETS: TickerTapeSymbolSpec[] = [
  { symbol: '^NSEI',     display: 'NIFTY 50' },
  { symbol: '^BSESN',    display: 'SENSEX' },
  { symbol: '^NSEBANK',  display: 'BANKNIFTY' },
  { symbol: '^CNXFIN',   display: 'FINNIFTY' },
  { symbol: '^NSEMIDCP', display: 'MIDCPNIFTY' },
  { symbol: '^BSEBANK',  display: 'BANKEX' },
];

export interface TickerTapePrefs {
  enabled: boolean;
  /** Which preset indices to include (subset of TICKER_TAPE_PRESETS.symbol). */
  symbols: string[];
  /** Also fold the user's watchlist rows in after the indices. */
  includeWatchlist: boolean;
  /** Scroll speed as duration seconds per full pass; smaller = faster. */
  speedSeconds: number;
}

const DEFAULT_TICKER: TickerTapePrefs = {
  enabled: true,
  // Ship with the three everyone watches; the settings page lets users turn
  // the other three on.
  symbols: ['^NSEI', '^BSESN', '^NSEBANK'],
  includeWatchlist: false,
  speedSeconds: 60,
};

export const tickerTapeStore = {
  get(): TickerTapePrefs {
    try {
      const raw = localStorage.getItem(TICKER_KEY);
      if (!raw) return DEFAULT_TICKER;
      const parsed = JSON.parse(raw) as Partial<TickerTapePrefs>;
      const valid = new Set(TICKER_TAPE_PRESETS.map(p => p.symbol));
      // IMPORTANT: preserve an explicit empty list — a user who turned every
      // index off should see no ticker, not the defaults smuggled back in.
      // Only fall back to defaults when the key has never been written (we
      // can tell because `symbols` isn't an array at all).
      const symbols = Array.isArray(parsed.symbols)
        ? parsed.symbols.filter((s): s is string => typeof s === 'string' && valid.has(s))
        : DEFAULT_TICKER.symbols;
      return {
        enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_TICKER.enabled,
        symbols,
        includeWatchlist: !!parsed.includeWatchlist,
        speedSeconds: Number.isFinite(parsed.speedSeconds) && (parsed.speedSeconds as number) > 0
          ? Math.min(240, Math.max(20, parsed.speedSeconds as number))
          : DEFAULT_TICKER.speedSeconds,
      };
    } catch { return DEFAULT_TICKER; }
  },
  set(next: Partial<TickerTapePrefs>) {
    const curr = this.get();
    const merged: TickerTapePrefs = { ...curr, ...next };
    try { localStorage.setItem(TICKER_KEY, JSON.stringify(merged)); } catch {}
    broadcast(TICKER_KEY);
  },
  toggleSymbol(symbol: string) {
    const curr = this.get();
    const next = curr.symbols.includes(symbol)
      ? curr.symbols.filter(s => s !== symbol)
      : [...curr.symbols, symbol];
    // Keep the preset order so the ticker always reads NIFTY → SENSEX → …
    const ordered = TICKER_TAPE_PRESETS.map(p => p.symbol).filter(s => next.includes(s));
    this.set({ symbols: ordered });
  },
};

export function useTickerTape(): [TickerTapePrefs, (next: Partial<TickerTapePrefs>) => void] {
  const [prefs, setPrefs] = useState<TickerTapePrefs>(() => tickerTapeStore.get());
  useEffect(() => {
    const onChange = (e: Event) => {
      const detail = (e as CustomEvent).detail as { key?: string } | undefined;
      if (!detail || detail.key === TICKER_KEY) setPrefs(tickerTapeStore.get());
    };
    window.addEventListener(PREF_EVENT, onChange);
    return () => window.removeEventListener(PREF_EVENT, onChange);
  }, []);
  return [prefs, patch => tickerTapeStore.set(patch)];
}
