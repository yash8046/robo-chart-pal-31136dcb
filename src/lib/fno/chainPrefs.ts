// Device-local Option Chain preferences (ZeroStake parity).
//   Layout tab:  Greeks switch, Strikes range, Zoom.
//   Columns tab: which columns show, in what order, and the L/Cr unit per column.
// Every open OptionChainTable re-renders through a broadcast when anything changes.

import { useSyncExternalStore } from 'react';

// v2: v1 stored defaults for switches that never did anything, so they are not carried over.
const KEY = 'fno_chain_prefs:v2';
const EVT = 'fno-chain-prefs-changed';

export type OiUnit = 'L' | 'Cr';

export type ChainColumnId =
  | 'oi' | 'delta' | 'gamma' | 'iv' | 'theta' | 'vega'
  | 'ltp_chg' | 'ltp_chg_pct' | 'oi_chg' | 'oi_chg_pct' | 'volume' | 'buildup'
  | 'breakeven' | 'breakeven_pct' | 'intrinsic' | 'pcr' | 'time_value' | 'levels';

export interface ChainColumn { id: ChainColumnId; label: string; greek?: boolean; unit?: boolean }

/** Only columns the live feed or the shared pricing model can really fill. The feed sends no
 *  per-strike bid, ask, high, low or total quantities, so those are not offered. */
export const CHAIN_COLUMN_CATALOG: ChainColumn[] = [
  { id: 'oi', label: 'Open Interest', unit: true },
  { id: 'delta', label: 'Delta', greek: true },
  { id: 'gamma', label: 'Gamma', greek: true },
  { id: 'iv', label: 'Implied Volatility', greek: true },
  { id: 'theta', label: 'Theta', greek: true },
  { id: 'vega', label: 'Vega', greek: true },
  { id: 'ltp_chg', label: 'LTP Chg' },
  { id: 'ltp_chg_pct', label: 'LTP Chg %' },
  { id: 'oi_chg', label: 'OI Chg', unit: true },
  { id: 'oi_chg_pct', label: 'OI Chg %' },
  { id: 'volume', label: 'Volume', unit: true },
  { id: 'buildup', label: 'Buildup 1d' },
  { id: 'breakeven', label: 'Breakeven' },
  { id: 'breakeven_pct', label: 'Breakeven %' },
  { id: 'intrinsic', label: 'Intrinsic Value' },
  { id: 'pcr', label: 'PCR' },
  { id: 'time_value', label: 'Time Value' },
  { id: 'levels', label: 'Support / Resistance' },
];
const COLUMN = new Map(CHAIN_COLUMN_CATALOG.map(c => [c.id, c]));

export const STRIKES_MIN = 5, STRIKES_MAX = 40, ZOOM_MIN = 80, ZOOM_MAX = 130;

export interface ChainPrefs {
  /** Master switch: Greek columns only show while it is on. */
  greeks: boolean;
  /** Strikes on each side of the at-the-money strike. */
  strikes: number;
  /** Table scale in percent. */
  zoom: number;
  /** Mirrored: OI on the outer edge of both sides. Off: same column order on both sides. */
  mirror: boolean;
  /** Every column in the user's order. */
  order: ChainColumnId[];
  /** Columns that are switched on. */
  columns: ChainColumnId[];
  units: Partial<Record<ChainColumnId, OiUnit>>;
}

export const DEFAULT_CHAIN_PREFS: ChainPrefs = {
  greeks: false,
  strikes: 15,
  zoom: 100,
  mirror: true,
  order: CHAIN_COLUMN_CATALOG.map(c => c.id),
  columns: ['oi', 'delta', 'gamma', 'iv'],
  units: {},
};

const clamp = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;
const ids = (v: unknown): ChainColumnId[] | null =>
  Array.isArray(v) ? [...new Set(v)].filter((c): c is ChainColumnId => COLUMN.has(c)) : null;

export function parseChainPrefs(raw: string | null): ChainPrefs {
  if (!raw) return DEFAULT_CHAIN_PREFS;
  try {
    const p = JSON.parse(raw) as Partial<Record<keyof ChainPrefs, unknown>>;
    const order = ids(p.order) ?? [];
    const units: ChainPrefs['units'] = {};
    if (p.units && typeof p.units === 'object') for (const [k, u] of Object.entries(p.units)) if (COLUMN.get(k as ChainColumnId)?.unit && (u === 'L' || u === 'Cr')) units[k as ChainColumnId] = u;
    return {
      greeks: typeof p.greeks === 'boolean' ? p.greeks : DEFAULT_CHAIN_PREFS.greeks,
      mirror: typeof p.mirror === 'boolean' ? p.mirror : DEFAULT_CHAIN_PREFS.mirror,
      strikes: clamp(p.strikes, STRIKES_MIN, STRIKES_MAX, DEFAULT_CHAIN_PREFS.strikes),
      zoom: clamp(p.zoom, ZOOM_MIN, ZOOM_MAX, DEFAULT_CHAIN_PREFS.zoom),
      // Columns added in a later version join the end of a saved order.
      order: [...order, ...DEFAULT_CHAIN_PREFS.order.filter(c => !order.includes(c))],
      columns: ids(p.columns) ?? DEFAULT_CHAIN_PREFS.columns,
      units,
    };
  } catch { return DEFAULT_CHAIN_PREFS; }
}

// One parsed copy per stored string, so every reader gets a stable object.
let cache: { raw: string | null; value: ChainPrefs } | null = null;
let memory: string | null = null;

export const chainPrefsStore = {
  get(): ChainPrefs {
    let raw = memory;
    try { raw = localStorage.getItem(KEY) ?? null; } catch { /* storage blocked: use this session's copy */ }
    if (!cache || cache.raw !== raw) cache = { raw, value: parseChainPrefs(raw) };
    return cache.value;
  },
  set(patch: Partial<ChainPrefs>) {
    memory = JSON.stringify({ ...this.get(), ...patch });
    try { localStorage.setItem(KEY, memory); } catch { /* keep the in-memory copy */ }
    window.dispatchEvent(new Event(EVT));
  },
  toggleColumn(id: ChainColumnId) {
    const { columns } = this.get();
    this.set({ columns: columns.includes(id) ? columns.filter(c => c !== id) : [...columns, id] });
  },
  setUnit(id: ChainColumnId, unit: OiUnit) { this.set({ units: { ...this.get().units, [id]: unit } }); },
  /** Restores the default columns, order and units; layout choices stay. */
  resetColumns() {
    const { order, columns, units } = DEFAULT_CHAIN_PREFS;
    this.set({ order, columns, units });
  },
};

const subscribe = (cb: () => void) => {
  window.addEventListener(EVT, cb);
  return () => window.removeEventListener(EVT, cb);
};

export function useChainPrefs(): [ChainPrefs, (patch: Partial<ChainPrefs>) => void] {
  const prefs = useSyncExternalStore(subscribe, () => chainPrefsStore.get(), () => DEFAULT_CHAIN_PREFS);
  return [prefs, patch => chainPrefsStore.set(patch)];
}

/** Columns to draw next to the price, in the user's order. Greek columns need the master switch. */
export function activeColumns(prefs: ChainPrefs): ChainColumn[] {
  return prefs.order.filter(id => prefs.columns.includes(id)).map(id => COLUMN.get(id)!).filter(c => prefs.greeks || !c.greek);
}

export function moveColumn(order: ChainColumnId[], from: number, to: number): ChainColumnId[] {
  const next = [...order];
  const [item] = next.splice(from, 1);
  if (item === undefined) return order;
  next.splice(Math.max(0, Math.min(next.length, to)), 0, item);
  return next;
}
