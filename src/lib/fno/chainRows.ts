// Pure builders for the live option chain: provider contracts → table rows + full-expiry totals.
// Totals always come from EVERY strike of the expiry, never the trimmed on-screen window,
// so PCR and Max Pain do not move when the user drags the Strikes slider.
import type { Contract } from '../../../supabase/functions/_shared/fno/model';
import type { ChainRow, OptionQuote } from '../../../supabase/functions/_shared/options/chain';
import { DEFAULT_RATE, greeks as bsGreeks, impliedVol, intrinsic as bsIntrinsic, yearsTo, type OptionType } from '../../../supabase/functions/_shared/options/math';
import { expiryMs } from '../../../supabase/functions/_shared/options/instruments';
import { totalsFromStrikes, type ChainAnalytics, type StrikeOi } from './chainAnalytics';

/** `ivEstimated` marks quotes whose own volatility could not be worked out from the last price. */
export type LiveOptionQuote = OptionQuote & { ivEstimated?: boolean; /** The feed's own contract code. */ contractId?: string | null };

/** Listed strike closest to spot; the lower one wins a tie. */
export function nearestStrike(strikes: number[], spot: number): number | null {
  let best: number | null = null;
  for (const s of strikes) if (best === null || Math.abs(s - spot) < Math.abs(best - spot)) best = s;
  return best;
}

function moneyness(strike: number, spot: number, atm: number | null, type: OptionType): 'ITM' | 'ATM' | 'OTM' {
  if (strike === atm) return 'ATM';
  if (type === 'CE') return strike < spot ? 'ITM' : 'OTM';
  return strike > spot ? 'ITM' : 'OTM';
}

function optionQuote(contract: Contract | undefined, type: OptionType, strike: number, ctx: { spot: number; atm: number | null; years: number; fallbackIv: number }): LiveOptionQuote {
  const { spot, atm, years, fallbackIv } = ctx;
  // 0 means "no last price" across the F&O UI; it is always rendered as a dash.
  const ltp = contract?.ltp != null && contract.ltp > 0 ? contract.ltp : 0;
  const provided = contract?.iv != null && Number.isFinite(contract.iv) && contract.iv > 0 ? contract.iv : null;
  const solved = provided ?? (ltp > 0 ? impliedVol(type, ltp, spot, strike, years, DEFAULT_RATE) : NaN);
  const known = Number.isFinite(solved) && solved > 0.001 && solved < 4.99;
  const iv = known ? solved : fallbackIv;
  const intrinsic = bsIntrinsic(type, spot, strike);
  return {
    strike, type, ltp, iv, intrinsic,
    ivEstimated: !known,
    contractId: contract?.id ?? null,
    changePct: ltp > 0 ? contract?.changePercent ?? null : null,
    timeValue: Math.max(0, ltp - intrinsic),
    moneyness: moneyness(strike, spot, atm, type),
    ...bsGreeks(type, spot, strike, years, DEFAULT_RATE, iv),
    oi: contract?.oi ?? null,
    oiChange: contract?.oiChange ?? null,
    volume: contract?.volume ?? null,
    bid: contract?.bid ?? null,
    ask: contract?.ask ?? null,
  };
}

export interface BuildChainInput {
  contracts: Contract[];
  expiry: string;
  spot: number;
  nowMs: number;
  fallbackIv: number;
  /** Strikes kept on each side of the at-the-money strike. */
  range: number;
}

export function buildLiveChain({ contracts, expiry, spot, nowMs, fallbackIv, range }: BuildChainInput): { rows: ChainRow[]; analytics: ChainAnalytics } {
  const byStrike = new Map<number, { ce?: Contract; pe?: Contract }>();
  for (const c of contracts) {
    if (c.expiry !== expiry || c.strike === null || (c.optionType !== 'CE' && c.optionType !== 'PE')) continue;
    const entry = byStrike.get(c.strike) ?? {};
    if (c.optionType === 'CE') entry.ce = c; else entry.pe = c;
    byStrike.set(c.strike, entry);
  }
  const strikes = [...byStrike.keys()].sort((a, b) => a - b);
  const atm = nearestStrike(strikes, spot);
  const all: StrikeOi[] = strikes.map(strike => {
    const { ce, pe } = byStrike.get(strike)!;
    return { strike, ce: { oi: ce?.oi, oiChange: ce?.oiChange, volume: ce?.volume }, pe: { oi: pe?.oi, oiChange: pe?.oiChange, volume: pe?.volume } };
  });
  const at = atm === null ? -1 : strikes.indexOf(atm);
  const visible = at < 0 || range <= 0 ? strikes : strikes.slice(Math.max(0, at - range), at + range + 1);
  const ctx = { spot, atm, years: yearsTo(expiryMs(expiry), nowMs), fallbackIv };
  const rows = visible.map(strike => {
    const { ce, pe } = byStrike.get(strike)!;
    return { strike, ce: optionQuote(ce, 'CE', strike, ctx), pe: optionQuote(pe, 'PE', strike, ctx) };
  });
  return { rows, analytics: { ...totalsFromStrikes(all), atm } };
}
