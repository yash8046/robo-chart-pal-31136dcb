/**
 * Single source of truth for "how many trades has this user executed?".
 *
 * Counts EVERY executed order across all books:
 *  - Stock paper trades (buy + sell)
 *  - Crypto paper trades (buy + sell)
 *  - SIP transactions (buys AND sells, stocks and crypto)
 *
 * Used by the profile sidebar stat and by achievement progress
 * (execute 10 / 50 / 100 / 250 / 500 / 1000 trades) so both always agree.
 */

export interface CountableTrade {
  pnl?: number | null;
  timestamp: number;
}

export interface SipTxnLike {
  executed_at: string;
  action?: string | null;
}

export function sipTransactionsToTrades(sipTransactions: SipTxnLike[] = []): CountableTrade[] {
  return sipTransactions.map(t => ({
    pnl: 0,
    timestamp: new Date(t.executed_at).getTime(),
  }));
}

/** Merge all executed trades into one chronologically sorted list. */
export function buildAllTrades(input: {
  stockTrades?: CountableTrade[];
  cryptoTrades?: CountableTrade[];
  sipTransactions?: SipTxnLike[];
}): CountableTrade[] {
  return [
    ...(input.stockTrades || []).map(t => ({ pnl: t.pnl, timestamp: t.timestamp })),
    ...(input.cryptoTrades || []).map(t => ({ pnl: t.pnl, timestamp: t.timestamp })),
    ...sipTransactionsToTrades(input.sipTransactions),
  ].sort((a, b) => a.timestamp - b.timestamp);
}

export function countAllTrades(input: {
  stockTrades?: CountableTrade[];
  cryptoTrades?: CountableTrade[];
  sipTransactions?: SipTxnLike[];
}): number {
  return (input.stockTrades?.length || 0)
    + (input.cryptoTrades?.length || 0)
    + (input.sipTransactions?.length || 0);
}
