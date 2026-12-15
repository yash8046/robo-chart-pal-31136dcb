// On-device paper-trading store. Mirrors the server-side Supabase tables
// that hold per-user trading state so guests and signed-in free users
// can trade entirely in the browser; a paid upgrade (PR 6) lifts the
// local rows to the cloud.
//
// Shape decisions:
//   - Table names + column names follow the Supabase schema exactly so
//     the sync payload in PR 6 is a 1:1 copy. Field names use the
//     snake_case the server expects.
//   - IDs are UUIDv4 generated via crypto.randomUUID(). Positions carry
//     the same id across local + cloud; sync is idempotent on primary key.
//   - Timestamps are ISO strings (not Date objects) so the stored shape
//     round-trips cleanly to JSON when we POST to the migrate endpoint.
//   - Numeric money fields stay as `number`. JS double precision covers
//     the ₹ amounts we deal with (max turnover ~1e9, 2 decimals).
//
// This file intentionally only defines the Dexie schema + row types.
// Reads / writes live in tradingRepo.ts and fnoRepo.ts. The ledger math
// that ensures parity with the server RPCs lives in portfolioMath.ts.

import Dexie, { type EntityTable } from 'dexie';

// ────────────────────────────── Stock / crypto ──────────────────────────────

export interface LocalPaperPosition {
  id: string;                       // uuid; matches paper_positions.id when synced
  user_id: string;                  // local user_id placeholder ("guest" for guests)
  market: 'stock' | 'crypto';
  symbol: string;
  side: 'long' | 'short';
  entry_price: number;              // avg buy price (long) or avg sell entry (short)
  quantity: number;
  current_price: number;            // last mark-to-market price snap
  total_buy_charges: number;        // accumulated entry charges
  currency: 'INR' | 'USD';
  // Short-position + leverage bookkeeping (parallels pt_market_sell_v2 /
  // pt_market_buy_v2). Longs opened via intraday carry borrowed_notional +
  // collateral; shorts carry collateral only.
  collateral: number;
  borrowed_notional: number;
  margin_settings: Record<string, unknown> | null;
  unpledge_remaining: number;
  created_at: string;
  updated_at: string;
  yahoo_symbol?: string | null;
  stock_name?: string | null;
}

export interface LocalPaperTrade {
  id: string;
  user_id: string;
  market: 'stock' | 'crypto';
  symbol: string;
  side: 'buy' | 'sell';
  price: number;
  quantity: number;
  total: number;                    // price × quantity, pre-charges
  pnl: number | null;               // sell-side realised P&L; null for buys
  charges: number;
  charges_breakdown: Record<string, unknown>;
  net_amount: number;               // debit (buy) / credit (sell)
  mode: 'regular' | 'sip';
  currency: 'INR' | 'USD';
  executed_at: string;
}

export interface LocalPortfolioBalance {
  user_id: string;                  // primary key
  market: 'stock';                  // one shared pool; crypto reads the same row
  balance: number;                  // free cash (INR)
  locked_balance: number;           // reserved for open limit orders + short collateral
  initial_balance: number;          // starting virtual cash for P&L baseline
  updated_at: string;
}

export interface LocalLimitOrder {
  id: string;
  user_id: string;
  symbol: string;
  yahoo_symbol?: string | null;
  stock_name?: string | null;
  side: 'buy' | 'sell';
  order_kind: 'limit' | 'bracket' | 'stop_loss' | 'target' | 'sip_sell';
  limit_price: number;
  stop_loss_price?: number | null;
  target_price?: number | null;
  quantity: number;
  status: 'pending' | 'open' | 'triggered' | 'filled' | 'cancelled' | 'expired';
  time_in_force: 'DAY' | 'GTT' | 'IOC';
  allow_market_fallback: boolean;
  bracket_group_id?: string | null;
  created_at: string;
  expires_at?: string | null;
  // PR 5 note: limit + bracket orders need the server scheduler to fire,
  // so they stay paid-only. The schema row is kept so a guest's queued
  // order survives upgrade sync.
}

export interface LocalWatchlistItem {
  user_id: string;
  symbol: string;                   // composite key (user_id, symbol)
  yahoo_symbol?: string | null;
  stock_name?: string | null;
  added_at: string;
}

// ────────────────────────────────── F&O ────────────────────────────────────

export interface LocalFnoAccount {
  user_id: string;                  // primary key
  cash: number;
  blocked: number;                  // margin locked across open positions + orders
  initial_cash: number;
  version: number;                  // CAS token for sync merge
  updated_at: string;
}

export interface LocalFnoPosition {
  id: string;
  user_id: string;
  instrument: string;               // symbol, e.g. "NIFTY"
  expiry: string;                   // ISO yyyy-mm-dd
  lot_size: number;
  legs: Array<{
    id: string;
    kind: 'future' | 'option';
    optionType?: 'CE' | 'PE';
    strike?: number;
    side: 'buy' | 'sell';
    lots: number;
    entryPrice: number;
  }>;
  strategy_name?: string | null;
  opened_at: number;                // ms since epoch (ledger uses number)
  entry_spot: number;
  margin: number;
  entry_charges: number;
}

export interface LocalFnoOrder {
  id: string;
  user_id: string;
  instrument: string;
  expiry: string;
  leg: LocalFnoPosition['legs'][number];
  limit_price: number;
  status: 'pending' | 'open' | 'triggered' | 'filled' | 'cancelled' | 'expired';
  time_in_force: 'DAY' | 'IOC';
  is_amo: boolean;
  amo_status?: 'queued' | 'released' | null;
  created_at: string;
}

export interface LocalFnoClosedTrade {
  id: string;
  user_id: string;
  instrument: string;
  expiry: string;
  legs: LocalFnoPosition['legs'];
  strategy_name?: string | null;
  opened_at: number;
  closed_at: number;
  entry_charges: number;
  exit_charges: number;
  realized: number;
  reason: 'square_off' | 'expiry' | 'stop_loss' | 'target';
}

// ────────────────────────────────── SIP ────────────────────────────────────
// SIP execution requires the server scheduler, so SIP tables live locally
// only to preserve a guest's configured plans across upgrade. No local
// execution path — the plans sit idle until paid upgrade syncs them up.

export interface LocalSipPlan {
  id: string;
  user_id: string;
  symbol: string;
  yahoo_symbol?: string | null;
  frequency: 'daily' | 'weekly' | 'monthly';
  amount_inr: number;
  day_of_month?: number | null;     // 1-28 for monthly
  day_of_week?: number | null;      // 0-6 for weekly
  active: boolean;
  created_at: string;
}

export interface LocalSipTransaction {
  id: string;
  user_id: string;
  plan_id: string;
  symbol: string;
  side: 'buy' | 'sell';
  price: number;
  quantity: number;
  amount_inr: number;
  executed_at: string;
}

// ─────────────────────────────── Dexie wiring ──────────────────────────────

export class LocalTradingDB extends Dexie {
  paper_positions!: EntityTable<LocalPaperPosition, 'id'>;
  paper_trades!: EntityTable<LocalPaperTrade, 'id'>;
  portfolio_balance!: EntityTable<LocalPortfolioBalance, 'user_id'>;
  limit_orders!: EntityTable<LocalLimitOrder, 'id'>;
  watchlist!: Dexie.Table<LocalWatchlistItem, [string, string]>;
  fno_account!: EntityTable<LocalFnoAccount, 'user_id'>;
  fno_positions!: EntityTable<LocalFnoPosition, 'id'>;
  fno_orders!: EntityTable<LocalFnoOrder, 'id'>;
  fno_closed_trades!: EntityTable<LocalFnoClosedTrade, 'id'>;
  sip_plans!: EntityTable<LocalSipPlan, 'id'>;
  sip_transactions!: EntityTable<LocalSipTransaction, 'id'>;

  constructor() {
    super('algoinsight-local-trading');
    // v1: initial schema. Future versions add fields by migrating here;
    // never mutate an existing version, always .version(N).stores(...).
    // Composite watchlist key [user_id+symbol] prevents dup entries.
    this.version(1).stores({
      paper_positions:   'id, user_id, market, symbol, side, [user_id+market+symbol]',
      paper_trades:      'id, user_id, market, symbol, executed_at',
      portfolio_balance: 'user_id',
      limit_orders:      'id, user_id, symbol, status, [user_id+status]',
      watchlist:         '[user_id+symbol], user_id, symbol, added_at',
      fno_account:       'user_id',
      fno_positions:     'id, user_id, instrument, expiry',
      fno_orders:        'id, user_id, instrument, status',
      fno_closed_trades: 'id, user_id, closed_at, instrument',
      sip_plans:         'id, user_id, symbol, active',
      sip_transactions:  'id, user_id, plan_id, executed_at',
    });
  }
}

// Singleton. Lazy-init so SSR / tests that never trade don't pay the
// IndexedDB open cost.
let _db: LocalTradingDB | null = null;
export function localDb(): LocalTradingDB {
  if (!_db) _db = new LocalTradingDB();
  return _db;
}

/** For tests only — resets the singleton so a fresh Dexie instance is
 *  made on next call. Does NOT delete the underlying IndexedDB store. */
export function _resetLocalDbForTests() {
  _db = null;
}

// Local user-id placeholder for guests. The real auth uid replaces this
// when a free user signs in; upgrade sync (PR 6) rewrites rows keyed on
// "guest" to the real uid in one transaction.
export const GUEST_USER_ID = 'guest';
