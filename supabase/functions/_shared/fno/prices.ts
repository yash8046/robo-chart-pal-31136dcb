// The `prices` request of fno-live: a few exact contracts instead of a whole chain. Positions, order
// sheets and strategy tools use it, so they show the same price as the chain and the chart.
import { contractKey, type ContractRef } from '../options/chain.ts';
import { isoExpiry, type Snapshot } from './model.ts';

export const MAX_PRICED_CONTRACTS = 40;
export type PricedContract = ContractRef & { expiry: string };
export interface ContractPrice { ltp: number; previousClose: number | null; changePercent: number | null }

/** Checked contracts, or an error text for the caller. */
export function parseContracts(input: unknown): PricedContract[] {
  if (!Array.isArray(input) || !input.length || input.length > MAX_PRICED_CONTRACTS) throw new Error(`Send 1 to ${MAX_PRICED_CONTRACTS} contracts.`);
  return input.map(raw => {
    const row = (raw ?? {}) as Record<string, unknown>;
    const expiry = isoExpiry(row.expiry);
    if (!expiry) throw new Error('Invalid expiry.');
    if (row.kind === 'future') return { kind: 'future', expiry };
    if (row.kind !== 'option' || typeof row.strike !== 'number' || !(row.strike > 0) || (row.optionType !== 'CE' && row.optionType !== 'PE')) throw new Error('Invalid contract.');
    return { kind: 'option', strike: row.strike, optionType: row.optionType, expiry };
  });
}

/** Prices by contract key. A contract the exchange sent no price for is absent. */
export function pickPrices(snapshots: Snapshot[], contracts: PricedContract[]): Record<string, ContractPrice> {
  const wanted = new Set(contracts.map(c => contractKey(c, c.expiry)));
  const out: Record<string, ContractPrice> = {};
  for (const row of snapshots.flatMap(s => s.contracts)) {
    const key = contractKey({ kind: row.kind === 'futures' ? 'future' : 'option', strike: row.strike ?? undefined, optionType: row.optionType ?? undefined }, row.expiry);
    if (wanted.has(key) && row.ltp !== null && row.ltp > 0) out[key] = { ltp: row.ltp, previousClose: row.previousClose, changePercent: row.changePercent };
  }
  return out;
}
