// Device-local app preferences — text size + ticker tape settings.
// Plain localStorage so these work without a session and survive sign-out.
// Each preference exposes a getter, a setter, and a React hook that keeps the
// subscribed component in sync when the setter runs from anywhere.

import { useEffect, useState } from 'react';

const TEXT_SIZE_KEY = 'app_text_size:v1';
const TICKER_KEY = 'app_ticker_tape:v3';
// v2 only knew the Indian indices; US indices and metals start switched on.
const TICKER_KEY_V2 = 'app_ticker_tape:v2';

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

// ── Ticker tape ──────────────────────────────────────────────────────────
// Controls the index strip on the Stocks and F&O home pages (MarketIndices).
export interface TickerTapeSymbolSpec {
  symbol: string;        // Yahoo-style symbol, the strip's own key
  display: string;
  group: 'india' | 'us' | 'metals';
}

export const TICKER_TAPE_PRESETS: TickerTapeSymbolSpec[] = [
  { symbol: '^NSEI',     display: 'NIFTY 50',     group: 'india' },
  { symbol: '^BSESN',    display: 'SENSEX',       group: 'india' },
  { symbol: '^NSEBANK',  display: 'BANK NIFTY',   group: 'india' },
  { symbol: '^CNXFIN',   display: 'FINNIFTY',     group: 'india' },
  { symbol: '^NSEMIDCP', display: 'MIDCPNIFTY',   group: 'india' },
  { symbol: '^BSEBANK',  display: 'BANKEX',       group: 'india' },
  { symbol: '^GSPC',     display: 'S&P 500',      group: 'us' },
  { symbol: '^IXIC',     display: 'NASDAQ',       group: 'us' },
  { symbol: '^DJI',      display: 'DOW JONES',    group: 'us' },
  { symbol: '^RUT',      display: 'RUSSELL 2000', group: 'us' },
  { symbol: '^VIX',      display: 'VIX',          group: 'us' },
  { symbol: 'GC=F',      display: 'GOLD',         group: 'metals' },
  { symbol: 'SI=F',      display: 'SILVER',       group: 'metals' },
  { symbol: 'PA=F',      display: 'PALLADIUM',    group: 'metals' },
  { symbol: 'PL=F',      display: 'PLATINUM',     group: 'metals' },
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
  // Everything the strip has always shown; the other three are opt-in.
  symbols: TICKER_TAPE_PRESETS.map(p => p.symbol).filter(s => !['^CNXFIN', '^NSEMIDCP', '^BSEBANK'].includes(s)),
  includeWatchlist: false,
  speedSeconds: 60,
};

export const tickerTapeStore = {
  get(): TickerTapePrefs {
    try {
      const current = localStorage.getItem(TICKER_KEY);
      const raw = current ?? localStorage.getItem(TICKER_KEY_V2);
      if (!raw) return DEFAULT_TICKER;
      const parsed = JSON.parse(raw) as Partial<TickerTapePrefs>;
      if (current === null && Array.isArray(parsed.symbols)) {
        parsed.symbols = [...parsed.symbols, ...TICKER_TAPE_PRESETS.filter(p => p.group !== 'india').map(p => p.symbol)];
      }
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
