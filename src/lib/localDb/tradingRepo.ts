// Read/write surface over the local trading DB. Shape mirrors the
// paper-trade edge function responses so the store layer (PR 5) can
// swap between Supabase and local with a single branch.
//
// Every write path goes through a Dexie transaction so a mid-flight
// crash leaves no partial state. The math is isolated in
// portfolioMath.ts; this file just orchestrates: load → compute →
// write → return.

import {
  GUEST_USER_ID,
  localDb,
  type LocalPaperPosition,
  type LocalPaperTrade,
  type LocalPortfolioBalance,
  type LocalWatchlistItem,
} from './schema';
import {
  applyMarketBuy,
  applyMarketSell,
  type MarketBuyInput,
  type MarketSellInput,
  type PlacedTradeResult,
} from './portfolioMath';

// Same ₹1 crore the server's pt_ensure_balance grants.
export const DEFAULT_INITIAL_BALANCE_INR = 10_000_000;
// Earlier builds seeded on-device accounts with ₹1 lakh by mistake.
const LEGACY_INITIAL_BALANCE_INR = 100_000;

export function currentUserId(auth: { uid: string | null; isGuest: boolean }): string {
  if (!auth.uid || auth.isGuest) return GUEST_USER_ID;
  return auth.uid;
}

// ─────────────────────────────── Balance ──────────────────────────

/** Ensure a portfolio row exists for the caller. Idempotent; seeds the
 *  starting virtual cash on first access so a brand-new guest can
 *  trade immediately. */
export async function ensureLocalBalance(user_id: string): Promise<LocalPortfolioBalance> {
  const db = localDb();
  const existing = await db.portfolio_balance.get(user_id);
  if (existing) {
    if (existing.initial_balance !== LEGACY_INITIAL_BALANCE_INR) return existing;
    // Add the missing cash to both sides so existing trades and P&L are kept.
    const shortfall = DEFAULT_INITIAL_BALANCE_INR - LEGACY_INITIAL_BALANCE_INR;
    const fixed: LocalPortfolioBalance = {
      ...existing,
      balance: existing.balance + shortfall,
      initial_balance: DEFAULT_INITIAL_BALANCE_INR,
      updated_at: new Date().toISOString(),
    };
    await db.portfolio_balance.put(fixed);
    return fixed;
  }
  const row: LocalPortfolioBalance = {
    user_id,
    market: 'stock',
    balance: DEFAULT_INITIAL_BALANCE_INR,
    locked_balance: 0,
    initial_balance: DEFAULT_INITIAL_BALANCE_INR,
    updated_at: new Date().toISOString(),
  };
  await db.portfolio_balance.put(row);
  return row;
}

export async function getLocalBalance(user_id: string): Promise<LocalPortfolioBalance> {
  return ensureLocalBalance(user_id);
}

// ─────────────────────────────── Positions ────────────────────────

export async function listLocalPositions(user_id: string, market?: 'stock' | 'crypto'): Promise<LocalPaperPosition[]> {
  const db = localDb();
  const query = db.paper_positions.where('user_id').equals(user_id);
  const rows = await query.toArray();
  return market ? rows.filter((r) => r.market === market) : rows;
}

export async function listLocalTrades(user_id: string, market?: 'stock' | 'crypto'): Promise<LocalPaperTrade[]> {
  const db = localDb();
  const rows = await db.paper_trades.where('user_id').equals(user_id).toArray();
  const filtered = market ? rows.filter((r) => r.market === market) : rows;
  return filtered.sort((a, b) => b.executed_at.localeCompare(a.executed_at));
}

// ──────────────────────────── Market orders ───────────────────────

/** Apply a market BUY locally. Loads balance + candidate positions,
 *  computes the result via portfolioMath, writes the trade + balance
 *  + position mutations in a single Dexie transaction. */
export async function placeLocalMarketBuy(
  args: Omit<MarketBuyInput, 'balance' | 'positions'>,
): Promise<PlacedTradeResult> {
  const db = localDb();
  return db.transaction('rw', [db.paper_positions, db.paper_trades, db.portfolio_balance], async () => {
    const balance = await ensureLocalBalance(args.user_id);
    const positions = await listLocalPositions(args.user_id, args.market);
    const result = applyMarketBuy({ ...args, balance, positions });
    await db.portfolio_balance.put(result.balance);
    if (result.mutations.positions_delete.length) {
      await db.paper_positions.bulkDelete(result.mutations.positions_delete);
    }
    if (result.mutations.positions_upsert.length) {
      await db.paper_positions.bulkPut(result.mutations.positions_upsert);
    }
    await db.paper_trades.put({
      id: args.trade_id,
      user_id: args.user_id,
      market: args.market,
      symbol: args.symbol,
      side: 'buy',
      price: args.price,
      quantity: args.quantity,
      total: result.total,
      pnl: result.pnl,
      charges: result.charges,
      charges_breakdown: {
        cover_qty: result.cover_qty ?? 0,
        cover_pnl: result.cover_pnl ?? 0,
        cover_margin_released: result.cover_margin_released ?? 0,
      },
      net_amount: result.net_amount,
      mode: 'regular',
      currency: args.currency,
      executed_at: new Date().toISOString(),
    });
    return result;
  });
}

export async function placeLocalMarketSell(
  args: Omit<MarketSellInput, 'balance' | 'positions'>,
): Promise<PlacedTradeResult> {
  const db = localDb();
  return db.transaction('rw', [db.paper_positions, db.paper_trades, db.portfolio_balance], async () => {
    const balance = await ensureLocalBalance(args.user_id);
    const positions = await listLocalPositions(args.user_id, args.market);
    const result = applyMarketSell({ ...args, balance, positions });
    await db.portfolio_balance.put(result.balance);
    if (result.mutations.positions_delete.length) {
      await db.paper_positions.bulkDelete(result.mutations.positions_delete);
    }
    if (result.mutations.positions_upsert.length) {
      await db.paper_positions.bulkPut(result.mutations.positions_upsert);
    }
    await db.paper_trades.put({
      id: args.trade_id,
      user_id: args.user_id,
      market: args.market,
      symbol: args.symbol,
      side: 'sell',
      price: args.price,
      quantity: args.quantity,
      total: result.total,
      pnl: result.pnl,
      charges: result.charges,
      charges_breakdown: {
        short_qty: result.short_qty ?? 0,
        short_margin: result.short_margin ?? 0,
      },
      net_amount: result.net_amount,
      mode: 'regular',
      currency: args.currency,
      executed_at: new Date().toISOString(),
    });
    return result;
  });
}

// ────────────────────────────── Watchlist ─────────────────────────

export async function listLocalWatchlist(user_id: string): Promise<LocalWatchlistItem[]> {
  const db = localDb();
  return db.watchlist.where('user_id').equals(user_id).toArray();
}

export async function addLocalWatchlistItem(item: LocalWatchlistItem): Promise<void> {
  await localDb().watchlist.put(item);
}

export async function removeLocalWatchlistItem(user_id: string, symbol: string): Promise<void> {
  await localDb().watchlist.delete([user_id, symbol]);
}

// ──────────────────────── Upgrade-sync export ─────────────────────

/** Dump every row under a user_id into a single JSON payload. Used by
 *  PR 6's upgrade sync to POST the local state to migrate-local-data
 *  after a user upgrades to paid. Guest rows are keyed on
 *  GUEST_USER_ID; sync passes the real auth uid separately. */
export async function exportLocalStateForSync(user_id: string): Promise<{
  balance: LocalPortfolioBalance | null;
  positions: LocalPaperPosition[];
  trades: LocalPaperTrade[];
  watchlist: LocalWatchlistItem[];
}> {
  const db = localDb();
  const [balance, positions, trades, watchlist] = await Promise.all([
    db.portfolio_balance.get(user_id),
    db.paper_positions.where('user_id').equals(user_id).toArray(),
    db.paper_trades.where('user_id').equals(user_id).toArray(),
    db.watchlist.where('user_id').equals(user_id).toArray(),
  ]);
  return { balance: balance ?? null, positions, trades, watchlist };
}

/** Mark a user_id's rows as migrated by rewriting the key. After PR 6
 *  posts the sync payload successfully, the caller rewrites
 *  user_id='guest' rows to the real auth uid so subsequent reads find
 *  the same history. Idempotent.  */
export async function rewriteLocalUserId(fromId: string, toId: string): Promise<number> {
  const db = localDb();
  let changed = 0;
  await db.transaction('rw', [db.paper_positions, db.paper_trades, db.portfolio_balance, db.watchlist], async () => {
    const [positions, trades, balance, watch] = await Promise.all([
      db.paper_positions.where('user_id').equals(fromId).toArray(),
      db.paper_trades.where('user_id').equals(fromId).toArray(),
      db.portfolio_balance.get(fromId),
      db.watchlist.where('user_id').equals(fromId).toArray(),
    ]);
    for (const p of positions) { p.user_id = toId; await db.paper_positions.put(p); changed++; }
    for (const t of trades) { t.user_id = toId; await db.paper_trades.put(t); changed++; }
    if (balance) {
      await db.portfolio_balance.delete(fromId);
      await db.portfolio_balance.put({ ...balance, user_id: toId });
      changed++;
    }
    for (const w of watch) {
      await db.watchlist.delete([fromId, w.symbol]);
      await db.watchlist.put({ ...w, user_id: toId });
      changed++;
    }
  });
  return changed;
}
