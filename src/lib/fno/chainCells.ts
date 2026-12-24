// What each option-chain cell shows. Unknown values are always a dash, never a zero or a stand-in.
import type { ChainRow, OptionQuote } from '../../../supabase/functions/_shared/options/chain';
import type { ChainAnalytics } from './chainAnalytics';
import type { ChainColumn, ChainColumnId, OiUnit } from './chainPrefs';
import type { LiveOptionQuote } from './chainRows';

export type Tone = 'up' | 'down' | null;
export interface Cell { value: string; sub?: string; tone?: Tone; subTone?: Tone }

export const DASH = '—';
const UNIT = { L: 1e5, Cr: 1e7 } as const;

export const price = (v: number, digits = 2) => v.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const known = (v: number | null | undefined): v is number => v != null && Number.isFinite(v);
const toneOf = (v: number | null): Tone => (v === null || v === 0 ? null : v > 0 ? 'up' : 'down');
const signed = (v: number, digits = 2, suffix = '') => `${v > 0 ? '+' : v < 0 ? '−' : ''}${price(Math.abs(v), digits)}${suffix}`;
export const signedPct = (v: number | null) => (v === null ? DASH : signed(v, 2, '%'));

/** 3020000 → "30.2L", 31800000 → "3.18Cr", 47000 → "47.0K". */
export function short(v: number, lakhDigits = 1): string {
  const abs = Math.abs(v);
  if (abs >= 1e7) return `${(v / 1e7).toFixed(2)}Cr`;
  if (abs >= 1e5) return `${(v / 1e5).toFixed(lakhDigits)}L`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  return `${Math.round(v)}`;
}

function inUnit(v: number, unit: OiUnit, sign = false): string {
  const scaled = v / UNIT[unit];
  if (scaled !== 0 && Math.abs(scaled) < 0.005) return `${sign ? (v > 0 ? '+' : '−') : ''}<0.01`;
  return sign ? signed(scaled) : price(scaled);
}

/** Previous-session change implied by the feed's own percentage. */
export function priceChange(q: OptionQuote): number | null {
  if (!(q.ltp > 0) || !known(q.changePct) || q.changePct <= -100) return null;
  return q.ltp - q.ltp / (1 + q.changePct / 100);
}

export function oiChangePct(q: OptionQuote): number | null {
  if (!known(q.oi) || !known(q.oiChange)) return null;
  const before = q.oi - q.oiChange;
  return before > 0 ? (q.oiChange / before) * 100 : null;
}

export function buildup(q: OptionQuote): { label: string; tone: Tone } | null {
  if (!known(q.oiChange) || !known(q.changePct) || !(q.ltp > 0) || q.oiChange === 0 || q.changePct === 0) return null;
  if (q.oiChange > 0) return q.changePct > 0 ? { label: 'Long build', tone: 'up' } : { label: 'Short build', tone: 'down' };
  return q.changePct > 0 ? { label: 'Short cover', tone: 'up' } : { label: 'Long unwind', tone: 'down' };
}

const HEAD: Record<ChainColumnId, string> = {
  oi: 'OI', delta: 'Delta', gamma: 'Gamma', iv: 'IV', theta: 'Theta', vega: 'Vega',
  ltp_chg: 'LTP Chg', ltp_chg_pct: 'LTP %', oi_chg: 'OI Chg', oi_chg_pct: 'OI %', volume: 'Vol', buildup: 'Buildup',
  breakeven: 'Breakeven', breakeven_pct: 'BE %', intrinsic: 'Intrinsic', pcr: 'PCR', time_value: 'Time val', levels: 'S / R',
};
/** Small markets (most commodities) hold far less than a lakh per strike; lakh or crore would
 *  round every row to "<0.01", so those chains show plain numbers and thousands instead. */
export const isThin = (largest: number) => largest > 0 && largest < 1e5;
export const columnHead = (c: ChainColumn, units: Partial<Record<ChainColumnId, OiUnit>>, thin = false) => (c.unit && !thin ? `${HEAD[c.id]} (${units[c.id] ?? 'L'})` : HEAD[c.id]);

export interface CellContext {
  spot: number;
  units: Partial<Record<ChainColumnId, OiUnit>>;
  analytics: ChainAnalytics;
  /** The feed counts OI in contracts; the row shows units (contracts × lot), as brokers do. */
  oiMultiplier: number;
  /** See isThin. */
  thin?: boolean;
}

export function ltpCell(q: OptionQuote): Cell {
  if (!(q.ltp > 0)) return { value: DASH };
  return { value: `₹${price(q.ltp)}`, sub: signedPct(q.changePct), subTone: toneOf(q.changePct) };
}

export function columnCell(id: ChainColumnId, row: ChainRow, side: 'ce' | 'pe', ctx: CellContext): Cell {
  const q: LiveOptionQuote = row[side];
  const unit = ctx.units[id] ?? 'L';
  const priced = q.ltp > 0;
  const size = (v: number, sign = false) => (ctx.thin ? `${sign && v > 0 ? '+' : ''}${short(v).replace('-', '−')}` : inUnit(v, unit, sign));
  const greek = (v: number, digits: number): Cell => ({ value: priced && known(v) ? v.toFixed(digits) : DASH });
  switch (id) {
    case 'oi': {
      if (!known(q.oi)) return { value: DASH };
      const p = oiChangePct(q);
      return { value: size(q.oi * ctx.oiMultiplier), sub: signedPct(p), subTone: toneOf(p) };
    }
    case 'oi_chg': return known(q.oiChange) ? { value: size(q.oiChange * ctx.oiMultiplier, true), tone: toneOf(q.oiChange) } : { value: DASH };
    case 'oi_chg_pct': { const p = oiChangePct(q); return { value: signedPct(p), tone: toneOf(p) }; }
    case 'volume': return { value: known(q.volume) ? size(q.volume) : DASH };
    case 'delta': return greek(q.delta, 3);
    case 'gamma': return greek(q.gamma, 5);
    case 'theta': return greek(q.theta, 2);
    case 'vega': return greek(q.vega, 2);
    case 'iv': return { value: priced && !q.ivEstimated && known(q.iv) ? `${(q.iv * 100).toFixed(1)}%` : DASH };
    case 'ltp_chg': { const d = priceChange(q); return d === null ? { value: DASH } : { value: signed(d), tone: toneOf(d) }; }
    case 'ltp_chg_pct': return priced ? { value: signedPct(q.changePct), tone: toneOf(q.changePct) } : { value: DASH };
    case 'buildup': { const b = buildup(q); return b ? { value: b.label, tone: b.tone } : { value: DASH }; }
    case 'breakeven': return { value: priced ? price(q.type === 'CE' ? q.strike + q.ltp : q.strike - q.ltp) : DASH };
    case 'breakeven_pct': {
      if (!priced || !(ctx.spot > 0)) return { value: DASH };
      const p = (((q.type === 'CE' ? q.strike + q.ltp : q.strike - q.ltp) - ctx.spot) / ctx.spot) * 100;
      return { value: signedPct(p), tone: toneOf(p) };
    }
    case 'intrinsic': return { value: price(q.intrinsic) };
    case 'time_value': return { value: priced ? price(q.timeValue) : DASH };
    case 'pcr': {
      const ce = row.ce.oi, pe = row.pe.oi;
      return { value: known(ce) && known(pe) && ce > 0 ? (pe / ce).toFixed(2) : DASH };
    }
    case 'levels': {
      const at = (side === 'ce' ? ctx.analytics.resistance : ctx.analytics.support).indexOf(row.strike);
      return at < 0 ? { value: DASH } : { value: `${side === 'ce' ? 'R' : 'S'}${at + 1}`, tone: side === 'ce' ? 'down' : 'up' };
    }
  }
}
