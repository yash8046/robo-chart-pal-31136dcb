// Device-local Option Chain preferences — ZeroStake parity.
// Controls the Layout tab (Greeks toggle, Strikes range, Zoom) and the
// Columns tab (which optional columns render + OI/volume display unit).
//
// Backed by plain localStorage with the same broadcast-on-change pattern
// used by appPreferences, so every open OptionChainTable re-renders when
// a setting changes from anywhere.

import { useEffect, useState } from 'react';

const KEY = 'fno_chain_prefs:v1';
const EVT = 'fno-chain-prefs-changed';
const broadcast = () => { try { window.dispatchEvent(new CustomEvent(EVT)); } catch {} };

export type OiUnit = 'L' | 'Cr';

export type ChainColumnId =
  | 'oi'
  | 'oi_chg'
  | 'oi_chg_pct'
  | 'volume'
  | 'ltp_chg'
  | 'ltp_chg_pct'
  | 'bid'
  | 'ask'
  | 'high'
  | 'low'
  | 'buildup'
  | 'breakeven'
  | 'breakeven_pct'
  | 'intrinsic'
  | 'pcr';

export const CHAIN_COLUMN_CATALOG: Array<{ id: ChainColumnId; label: string; group: 'liquidity' | 'change' | 'levels' | 'analytics' }> = [
  { id: 'oi',             label: 'Open Interest',    group: 'liquidity' },
  { id: 'oi_chg',         label: 'OI Chg',           group: 'change' },
  { id: 'oi_chg_pct',     label: 'OI Chg %',         group: 'change' },
  { id: 'volume',         label: 'Volume',           group: 'liquidity' },
  { id: 'ltp_chg',        label: 'LTP Chg',          group: 'change' },
  { id: 'ltp_chg_pct',    label: 'LTP Chg %',        group: 'change' },
  { id: 'bid',            label: 'Bid',              group: 'liquidity' },
  { id: 'ask',            label: 'Ask',              group: 'liquidity' },
  { id: 'high',           label: 'High',             group: 'levels' },
  { id: 'low',            label: 'Low',              group: 'levels' },
  { id: 'buildup',        label: 'Buildup',          group: 'analytics' },
  { id: 'breakeven',      label: 'Breakeven',        group: 'analytics' },
  { id: 'breakeven_pct',  label: 'Breakeven %',      group: 'analytics' },
  { id: 'intrinsic',      label: 'Intrinsic Value',  group: 'analytics' },
  { id: 'pcr',            label: 'PCR',              group: 'analytics' },
];

export interface ChainPrefs {
  greeks: boolean;
  /** Strike radius around the ATM. Range 5–40, matches ZS 'Strikes' slider. */
  strikes: number;
  /** Row density — purely cosmetic; 80–130 (%). */
  zoom: number;
  /** Display unit for Open Interest / Volume compact values. */
  oiUnit: OiUnit;
  /** Column ids that are currently ON. Order mirrors catalog for now. */
  columns: ChainColumnId[];
}

export const DEFAULT_CHAIN_PREFS: ChainPrefs = {
  greeks: true,
  strikes: 10,
  zoom: 100,
  oiUnit: 'L',
  columns: ['oi', 'oi_chg_pct', 'volume', 'ltp_chg_pct'],
};

export const chainPrefsStore = {
  get(): ChainPrefs {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return DEFAULT_CHAIN_PREFS;
      const parsed = JSON.parse(raw) as Partial<ChainPrefs>;
      const validCols = new Set(CHAIN_COLUMN_CATALOG.map(c => c.id));
      const columns = Array.isArray(parsed.columns)
        ? (parsed.columns as string[]).filter((c): c is ChainColumnId => validCols.has(c as ChainColumnId))
        : DEFAULT_CHAIN_PREFS.columns;
      return {
        greeks: typeof parsed.greeks === 'boolean' ? parsed.greeks : DEFAULT_CHAIN_PREFS.greeks,
        strikes: Number.isFinite(parsed.strikes) && (parsed.strikes as number) >= 5
          ? Math.min(40, Math.max(5, parsed.strikes as number))
          : DEFAULT_CHAIN_PREFS.strikes,
        zoom: Number.isFinite(parsed.zoom) && (parsed.zoom as number) >= 80
          ? Math.min(130, Math.max(80, parsed.zoom as number))
          : DEFAULT_CHAIN_PREFS.zoom,
        oiUnit: parsed.oiUnit === 'Cr' ? 'Cr' : 'L',
        columns,
      };
    } catch { return DEFAULT_CHAIN_PREFS; }
  },
  set(patch: Partial<ChainPrefs>) {
    const merged = { ...this.get(), ...patch };
    try { localStorage.setItem(KEY, JSON.stringify(merged)); } catch {}
    broadcast();
  },
  toggleColumn(id: ChainColumnId) {
    const curr = this.get();
    const next = curr.columns.includes(id)
      ? curr.columns.filter(c => c !== id)
      : [...curr.columns, id];
    this.set({ columns: next });
  },
  reset() {
    try { localStorage.removeItem(KEY); } catch {}
    broadcast();
  },
};

export function useChainPrefs(): [ChainPrefs, (patch: Partial<ChainPrefs>) => void] {
  const [prefs, setPrefs] = useState<ChainPrefs>(() => chainPrefsStore.get());
  useEffect(() => {
    const onChange = () => setPrefs(chainPrefsStore.get());
    window.addEventListener(EVT, onChange);
    return () => window.removeEventListener(EVT, onChange);
  }, []);
  return [prefs, patch => chainPrefsStore.set(patch)];
}

// Compact formatter honouring the user's OI unit choice. L (lakh) = 1e5,
// Cr (crore) = 1e7. Numbers under the unit threshold fall through to a
// comma-grouped integer so "9,300" still reads cleanly next to "12.45L".
export function compactOi(v: number | null | undefined, unit: OiUnit): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  if (unit === 'Cr') {
    if (abs >= 1e7) return `${(v / 1e7).toFixed(2)}Cr`;
    if (abs >= 1e5) return `${(v / 1e5).toFixed(2)}L`;
    return Math.round(v).toLocaleString('en-IN');
  }
  if (abs >= 1e5) return `${(v / 1e5).toFixed(2)}L`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  return Math.round(v).toLocaleString('en-IN');
}
