import type { ChainRow } from '../../../supabase/functions/_shared/options/chain';

export interface ChainAnalytics { ceOi: number; peOi: number; pcr: number | null; maxPain: number | null; hasOi: boolean; atm: number | null }

/** OI totals, PCR (PE OI / CE OI) and Max Pain (strike minimising total writer payout) from loaded chain rows. */
export function chainAnalytics(rows: ChainRow[]): ChainAnalytics {
  let ceOi = 0, peOi = 0;
  for (const r of rows) { ceOi += r.ce.oi ?? 0; peOi += r.pe.oi ?? 0; }
  const hasOi = ceOi > 0 || peOi > 0;
  const pcr = hasOi && ceOi > 0 ? peOi / ceOi : null;
  let maxPain: number | null = null;
  if (hasOi) {
    let best = Infinity;
    for (const c of rows) {
      let pain = 0;
      for (const k of rows) {
        pain += Math.max(0, c.strike - k.strike) * (k.ce.oi ?? 0);
        pain += Math.max(0, k.strike - c.strike) * (k.pe.oi ?? 0);
      }
      if (pain < best) { best = pain; maxPain = c.strike; }
    }
  }
  const atm = rows.find(r => r.ce.moneyness === 'ATM')?.strike ?? null;
  return { ceOi, peOi, pcr, maxPain, hasOi, atm };
}
