// On-device port of pt_market_buy_v2 / pt_market_sell_v2. Keeps the
// same balance-update + short-cover + leverage math the SQL RPCs run
// server-side so a guest's on-device balance after a sequence of
// orders is bit-identical to what the server would compute for the
// same sequence.
//
// Parity is enforced by parityTest.ts: a fixed order script run
// through both this module and the server-side RPC must produce the
// same balance + positions. Any drift breaks the test.
//
// ───── What's deliberately simpler than the SQL ─────
//
//   1. No version-CAS. Local DB is single-writer per browser tab;
//      conflicting writes across tabs are resolved by a Dexie
//      transaction, not a version column.
//   2. No `app.tools_order_margin` config override — intraday
//      leverage is read directly from the input args instead of a
//      session variable.
//   3. No cross-position funding interest (unpledge / stock_interest_pct).
//      Guests don't carry overnight positions long enough for it to
//      matter; the server path keeps that math for real paid users.
//
// Everything else matches 1:1 with the SQL function bodies I inspected
// in prod via pg_get_functiondef (2026-12-13 session notes).

import { calculateCharges } from '@/lib/tradingCharges';
import type { LocalPaperPosition, LocalPortfolioBalance } from './schema';

// ───────────────────────────── Helpers ────────────────────────────

const r2 = (v: number) => Math.round(v * 100) / 100;
const EPS = 1e-9;

export interface PlacedTradeResult {
  trade_id: string;
  total: number;
  charges: number;
  net_amount: number;
  pnl: number | null;
  // Short-side extras from pt_market_sell_v2
  short_qty?: number;
  short_margin?: number;
  // Buy-side cover extras from pt_market_buy_v2
  cover_qty?: number;
  cover_pnl?: number;
  cover_margin_released?: number;
  // Fresh balance after the write
  balance: LocalPortfolioBalance;
  // Mutations the caller should persist. The repo flushes these in one
  // Dexie transaction so a mid-flight failure leaves no partial state.
  mutations: {
    positions_upsert: LocalPaperPosition[];
    positions_delete: string[];
  };
}

export interface MarketBuyInput {
  user_id: string;
  market: 'stock' | 'crypto';
  symbol: string;
  yahoo_symbol?: string | null;
  stock_name?: string | null;
  price: number;
  quantity: number;
  currency: 'INR' | 'USD';
  product: 'delivery' | 'intraday';
  trade_id: string;
  position_id: string;
  balance: LocalPortfolioBalance;
  positions: LocalPaperPosition[];   // candidate long + short rows for this symbol
}

export interface MarketSellInput extends Omit<MarketBuyInput, 'position_id'> {
  position_id?: string | null;       // null → symbol-wide sell path
}

// ─────────────────────────── Charges wrapper ──────────────────────

/** Wrapper matching the server's `charges()` helper — picks the right
 *  market key + product so the intraday STT / stamp discount applies. */
function chargesFor(
  market: 'stock' | 'crypto',
  side: 'buy' | 'sell',
  product: 'delivery' | 'intraday',
  notional: number,
): number {
  if (market === 'crypto') return calculateCharges({ market: 'crypto', notional }).total;
  return calculateCharges({ market: 'in_stock', notional, side, product }).total;
}

// ──────────────────────────── Market BUY ──────────────────────────
// Port of public.pt_market_buy_v2:
//   1. Validate inputs.
//   2. Cover any open short for this symbol FIRST (FIFO) — releases
//      the short's collateral + realises (short_entry − buy_price) × qty.
//   3. Open a long for the remaining quantity using leverage-aware
//      margin (intraday 5× → 20 % of notional; delivery full price).
//   4. Pay for the new long and the charges, add the P&L of the short and
//      unlock its margin. The covered shares cost nothing: opening the
//      short locked margin but never credited the proceeds.

export function applyMarketBuy(input: MarketBuyInput): PlacedTradeResult {
  const { market, symbol, price, quantity, product, currency } = input;
  if (price <= 0 || quantity <= 0) throw new Error('invalid_order');

  const total = r2(price * quantity);
  const leverage = product === 'intraday' ? 5 : 1;
  const charges = chargesFor(market, 'buy', product, total);

  // Cover shorts FIFO
  const upserts: LocalPaperPosition[] = [];
  const deletes: string[] = [];
  let long_qty = quantity;
  let cover_qty = 0;
  let cover_release = 0;
  let cover_pnl = 0;

  if (market === 'stock') {
    const shorts = input.positions
      .filter((p) => p.side === 'short' && p.symbol.toUpperCase() === symbol.toUpperCase())
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    for (const s of shorts) {
      if (long_qty <= EPS) break;
      const take = Math.min(s.quantity, long_qty);
      cover_qty += take;
      cover_release += (s.collateral ?? 0) * (take / s.quantity);
      cover_pnl += (s.entry_price - price) * take;
      if (take >= s.quantity - EPS) {
        deletes.push(s.id);
      } else {
        upserts.push({
          ...s,
          quantity: s.quantity - take,
          collateral: Math.max((s.collateral ?? 0) - (s.collateral ?? 0) * (take / s.quantity), 0),
          updated_at: new Date().toISOString(),
        });
      }
      long_qty -= take;
    }
  }

  const opensLong = long_qty > EPS;
  const longTotal = opensLong ? long_qty * price : 0;
  const longCost = longTotal / leverage;
  const cashOut = longCost + charges;

  // Closing a short is always allowed, or a loss could never be ended. New shares need free cash.
  const available = input.balance.balance - input.balance.locked_balance + cover_release;
  const required = r2(cashOut - cover_pnl);
  if (opensLong && required > available + 1e-6) {
    throw Object.assign(new Error('insufficient_balance'), { code: 'insufficient_balance', required, available });
  }

  // Open the long for whatever's left
  if (opensLong) {
    const now = new Date().toISOString();
    upserts.push({
      id: input.position_id,
      user_id: input.user_id,
      market,
      symbol,
      side: 'long',
      entry_price: price,
      quantity: long_qty,
      current_price: price,
      total_buy_charges: r2(charges),
      currency,
      collateral: r2(longCost),
      borrowed_notional: r2(longTotal - longCost),
      margin_settings: product === 'intraday' ? { stock_leverage: leverage, opened_as: 'intraday' } : null,
      unpledge_remaining: 0,
      created_at: now,
      updated_at: now,
      yahoo_symbol: input.yahoo_symbol ?? null,
      stock_name: input.stock_name ?? null,
    });
  }

  const nextBalance: LocalPortfolioBalance = {
    ...input.balance,
    balance: r2(input.balance.balance - cashOut + cover_pnl),
    locked_balance: r2(Math.max(input.balance.locked_balance - cover_release, 0)),
    updated_at: new Date().toISOString(),
  };

  return {
    trade_id: input.trade_id,
    total,
    charges: r2(charges),
    net_amount: r2(cover_qty * price + cashOut),
    pnl: cover_qty > 0 ? r2(cover_pnl) : null,
    cover_qty,
    cover_pnl: r2(cover_pnl),
    cover_margin_released: r2(cover_release),
    balance: nextBalance,
    mutations: { positions_upsert: upserts, positions_delete: deletes },
  };
}

// ──────────────────────────── Market SELL ─────────────────────────
// Port of public.pt_market_sell_v2:
//   1. If quantity ≤ held long for this symbol: close long legs FIFO.
//   2. If quantity > held AND product='intraday' AND market='stock' AND
//      no explicit position_id: open a short for the excess at 25 %
//      margin (matches the server's hardcoded _short_rate).
//   3. Credit cash from long closures (not from short opens — short
//      proceeds are notional against the margin lock, realised only
//      when the short is covered).

const SHORT_MARGIN_RATE = 0.25;    // mirrors pt_market_sell._short_rate

export function applyMarketSell(input: MarketSellInput): PlacedTradeResult {
  const { market, symbol, price, quantity, product, currency, position_id } = input;
  if (price <= 0 || quantity <= 0) throw new Error('invalid_order');

  const now = new Date().toISOString();
  const upserts: LocalPaperPosition[] = [];
  const deletes: string[] = [];

  const matchingLongs = input.positions
    .filter((p) => p.side === 'long'
      && (position_id ? p.id === position_id : p.symbol.toUpperCase() === symbol.toUpperCase())
      && p.market === market)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));

  const heldQty = matchingLongs.reduce((s, p) => s + p.quantity, 0);
  let short_qty = 0;
  let short_margin = 0;
  const canShort = position_id == null && market === 'stock' && product === 'intraday' && symbol.length > 0;

  if (heldQty + EPS < quantity) {
    if (!canShort) {
      throw Object.assign(new Error('insufficient_quantity'), { code: 'insufficient_quantity', held: heldQty });
    }
    short_qty = quantity - heldQty;
    short_margin = r2(short_qty * price * SHORT_MARGIN_RATE);
    const avail = input.balance.balance - input.balance.locked_balance;
    const sellCharges = chargesFor(market, 'sell', product, price * quantity);
    if (avail < short_margin + sellCharges) {
      throw Object.assign(new Error('insufficient_balance'), { code: 'insufficient_balance', available: avail, needed: short_margin + sellCharges });
    }
  }

  // Close longs FIFO up to heldQty
  let remaining = Math.min(heldQty, quantity);
  let gross = 0;
  let buy_charges_realised = 0;
  let borrowed_repaid = 0;
  for (const pos of matchingLongs) {
    if (remaining <= EPS) break;
    const take = Math.min(pos.quantity, remaining);
    const prorata = pos.quantity > 0 ? (pos.total_buy_charges ?? 0) * (take / pos.quantity) : 0;
    gross += (price - pos.entry_price) * take;
    buy_charges_realised += prorata;
    borrowed_repaid += (pos.borrowed_notional ?? 0) * (take / pos.quantity);
    if (take >= pos.quantity - EPS) {
      deletes.push(pos.id);
    } else {
      upserts.push({
        ...pos,
        quantity: pos.quantity - take,
        total_buy_charges: Math.max((pos.total_buy_charges ?? 0) - prorata, 0),
        collateral: (pos.collateral ?? 0) * (1 - take / pos.quantity),
        borrowed_notional: (pos.borrowed_notional ?? 0) * (1 - take / pos.quantity),
        unpledge_remaining: (pos.unpledge_remaining ?? 0) * (1 - take / pos.quantity),
        updated_at: now,
      });
    }
    remaining -= take;
  }

  // Open / extend short for the excess
  if (short_qty > 0) {
    const existing = input.positions.find((p) =>
      p.side === 'short' && p.market === market && p.symbol.toUpperCase() === symbol.toUpperCase());
    if (existing) {
      const newQty = existing.quantity + short_qty;
      // Four decimals like the server: the cash gained by closing the short depends on this price.
      const newAvg = Math.round(((existing.entry_price * existing.quantity + price * short_qty) / newQty) * 1e4) / 1e4;
      upserts.push({
        ...existing,
        entry_price: newAvg,
        quantity: newQty,
        collateral: r2((existing.collateral ?? 0) + short_margin),
        updated_at: now,
      });
    } else {
      upserts.push({
        id: crypto.randomUUID(),
        user_id: input.user_id,
        market,
        symbol,
        side: 'short',
        entry_price: price,
        quantity: short_qty,
        current_price: price,
        total_buy_charges: 0,
        currency,
        collateral: short_margin,
        borrowed_notional: 0,
        margin_settings: { short_margin_pct: SHORT_MARGIN_RATE * 100, opened_as: 'short' },
        unpledge_remaining: 0,
        created_at: now,
        updated_at: now,
        yahoo_symbol: input.yahoo_symbol ?? null,
        stock_name: input.stock_name ?? null,
      });
    }
  }

  const total = r2(price * quantity);
  const charges = chargesFor(market, 'sell', product, total);
  // The long legs bring in their proceeds minus the part that was borrowed on
  // 5× margin; the short leg brings no cash, it only locks margin. Mirrors
  // "_net := _total - _charges - _borrowed" in pt_market_sell.
  const longCreditQty = quantity - short_qty;
  const net = r2(total - charges - borrowed_repaid);
  const pnl = r2(gross - buy_charges_realised - charges);

  const cashDelta = longCreditQty > 0
    ? r2(net - short_qty * price)
    : -r2(charges);
  const lockDelta = short_margin > 0 ? r2(short_margin) : 0;

  const nextBalance: LocalPortfolioBalance = {
    ...input.balance,
    balance: r2(input.balance.balance + cashDelta),
    locked_balance: r2(input.balance.locked_balance + lockDelta),
    updated_at: now,
  };

  return {
    trade_id: input.trade_id,
    total,
    charges: r2(charges),
    net_amount: net,
    pnl: longCreditQty > 0 ? pnl : null,
    short_qty,
    short_margin,
    balance: nextBalance,
    mutations: { positions_upsert: upserts, positions_delete: deletes },
  };
}
