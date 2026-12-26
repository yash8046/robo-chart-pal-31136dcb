export type ReplayKind = 'futures' | 'options';
export interface ReplayBar { time: number; open: number; high: number; low: number; close: number; volume?: number }
export interface ReplayContract {
  id: string; symbol: string; underlying: string; expiry: string; kind: ReplayKind;
  strike?: number; optionType?: 'CE' | 'PE'; lotSize: number; multiplier: number;
  tickSize: number; bars: ReplayBar[];
}
/** Underlying-derived pricing inputs (prior-session volatility, previous close, exchange ticks). */
export interface ReplayMarketMeta {
  symbol: string; prevClose: number | null; iv: number;
  ivSource: 'india_vix' | 'historical_realized' | 'fallback' | 'synthetic'; ivAsOf: string | null;
  optionTick?: number; futureTick?: number;
}
export interface ReplayDataset {
  id: string; version: number; date: string; source: string; synthetic: boolean;
  permission: string; intervalSeconds: number; validatedAt: string;
  contracts: ReplayContract[]; underlyingReference: ReplayBar[];
  missingIntervals: string[];
  // `collateral: 'margin'` blocks `marginPct * notional` per lot (ZeroStake-style);
  // `full_notional` keeps the legacy behaviour so saved sessions replay identically.
  execution: {
    feePerOrder: number;
    slippageBps: number;
    collateral: 'full_notional' | 'margin';
    /** Fraction of notional locked when collateral === 'margin'. 0.12 = 12%. */
    marginPct?: number;
  };
  /** Present on datasets derived from underlying candles (real history and dev samples). */
  market?: ReplayMarketMeta;
}
/** `limit` leaves an order waiting, `cancel` ends it (positionId is the order's id), `protect` sets or clears
 *  the stop-loss and target of what is held in a contract. These three exist on the device only. */
export interface ReplayAction {
  id: string; index: number; type: 'open' | 'close' | 'limit' | 'cancel' | 'protect'; contractId: string;
  side?: 'buy' | 'sell'; lots?: number; positionId?: string;
  /** Limit price of a `limit` action. */
  price?: number;
  /** Levels of a `protect` action; left out means none. */
  stop?: number; target?: number;
  /** Matches lots held on the other side first. Older saved sessions have no flag and replay as they were traded. */
  match?: boolean;
}
export interface ReplayPosition {
  id: string; contractId: string; symbol: string; side: 'buy' | 'sell'; lots: number;
  quantity: number; multiplier: number; entry: number; entryTime: number; entryFee: number; collateral: number;
  stop?: number; target?: number;
}
export interface ReplayTrade extends ReplayPosition {
  exit: number; exitTime: number; exitFee: number; grossPnl: number; netPnl: number;
  /** Set when a level closed the position instead of the user. */
  reason?: 'stop' | 'target';
}
/** A limit order that waits for its price. */
export interface ReplayOrder { id: string; contractId: string; symbol: string; side: 'buy' | 'sell'; lots: number; price: number; index: number; time: number }
export interface ReplayLedger { cash: number; positions: ReplayPosition[]; trades: ReplayTrade[]; actions: ReplayAction[]; orders?: ReplayOrder[] }
export interface ReplaySession {
  id: string; dataset_id: string; contract_id: string; cursor: number; speed: number;
  timeframe: number; version: number; initial_cash: number; state: ReplayLedger;
  updated_at?: string;
}
export interface ReplayCapabilities { maxSpeed: number; plan: string; advanced: boolean }