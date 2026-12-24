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
  /** Total CE / PE traded volume across the supplied strikes. */
  ceVol: number;
  peVol: number;
  hasVolume: boolean;
  /** Strikes with the heaviest call OI, strongest first (R1, R2, R3). */
  resistance: number[];
  /** Strikes with the heaviest put OI, strongest first (S1, S2, S3). */
  support: number[];
}

interface SideOi { oi?: number | null; oiChange?: number | null; volume?: number | null }
export interface StrikeOi { strike: number; ce: SideOi; pe: SideOi }

const heaviest = (rows: StrikeOi[], side: 'ce' | 'pe') => rows
  .filter(r => (r[side].oi ?? 0) > 0)
  .sort((a, b) => (b[side].oi ?? 0) - (a[side].oi ?? 0))
  .slice(0, 3)
  .map(r => r.strike);

/** OI totals, PCR (PE OI / CE OI) and Max Pain (strike minimising total writer payout). */
export function totalsFromStrikes(rows: StrikeOi[]): Omit<ChainAnalytics, 'atm'> {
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
  return {
    ceOi, peOi, pcr: ceOi > 0 ? peOi / ceOi : null, maxPain, hasOi, ceOiChange, peOiChange, ceVol, peVol, hasVolume,
    resistance: heaviest(rows, 'ce'), support: heaviest(rows, 'pe'),
  };
}

/** Totals from already-built rows (model prices, replay): covers only the rows supplied. */
export function chainAnalytics(rows: ChainRow[]): ChainAnalytics {
  return { ...totalsFromStrikes(rows), atm: rows.find(r => r.ce.moneyness === 'ATM')?.strike ?? null };
}
