export type ReplayKind = 'futures' | 'options';
export interface ReplayBar { time: number; open: number; high: number; low: number; close: number; volume?: number }
export interface ReplayContract {
  id: string; symbol: string; underlying: string; expiry: string; kind: ReplayKind;
  strike?: number; optionType?: 'CE' | 'PE'; lotSize: number; multiplier: number;
  tickSize: number; bars: ReplayBar[];
}
export interface ReplayDataset {
  id: string; version: number; date: string; source: string; synthetic: boolean;
  permission: string; intervalSeconds: number; validatedAt: string;
  contracts: ReplayContract[]; underlyingReference: ReplayBar[];
  missingIntervals: string[];
  execution: { feePerOrder: number; slippageBps: number; collateral: 'full_notional' };
}
export interface ReplayAction {
  id: string; index: number; type: 'open' | 'close'; contractId: string;
  side?: 'buy' | 'sell'; lots?: number; positionId?: string;
}
export interface ReplayPosition {
  id: string; contractId: string; symbol: string; side: 'buy' | 'sell'; lots: number;
  quantity: number; multiplier: number; entry: number; entryTime: number; entryFee: number; collateral: number;
}
export interface ReplayTrade extends ReplayPosition {
  exit: number; exitTime: number; exitFee: number; grossPnl: number; netPnl: number;
}
export interface ReplayLedger { cash: number; positions: ReplayPosition[]; trades: ReplayTrade[]; actions: ReplayAction[] }
export interface ReplaySession {
  id: string; dataset_id: string; contract_id: string; cursor: number; speed: number;
  timeframe: number; version: number; initial_cash: number; state: ReplayLedger;
  updated_at?: string;
}
export interface ReplayCapabilities { maxSpeed: number; plan: string; advanced: boolean }