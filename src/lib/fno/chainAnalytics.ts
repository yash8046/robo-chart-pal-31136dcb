import type { ChainRow } from '../../../supabase/functions/_shared/options/chain';

export interface ChainAnalytics {
  ceOi: number;
  peOi: number;
  pcr: number | null;
  maxPain: number | null;
  hasOi: boolean;
  atm: number | null;
  /** CE side OI change since the previous session (sum of each strike's oiChange). */
  ceOiChange: number;
  /** PE side OI change since the previous session. */
  peOiChange: number;
  /** Total CE / PE traded volume across the visible strikes. */
  ceVol: number;
  peVol: number;
  hasVolume: boolean;
}

/** OI totals, PCR (PE OI / CE OI) and Max Pain (strike minimising total writer payout) from loaded chain rows. */
export function chainAnalytics(rows: ChainRow[]): ChainAnalytics {
  let ceOi = 0, peOi = 0, ceOiChange = 0, peOiChange = 0, ceVol = 0, peVol = 0;
  for (const r of rows) {
    ceOi += r.ce.oi ?? 0;
    peOi += r.pe.oi ?? 0;
    ceOiChange += r.ce.oiChange ?? 0;
    peOiChange += r.pe.oiChange ?? 0;
    ceVol += r.ce.volume ?? 0;
    peVol += r.pe.volume ?? 0;
  }
  const hasOi = ceOi > 0 || peOi > 0;
  const hasVolume = ceVol > 0 || peVol > 0;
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
  return { ceOi, peOi, pcr, maxPain, hasOi, atm, ceOiChange, peOiChange, ceVol, peVol, hasVolume };
}
