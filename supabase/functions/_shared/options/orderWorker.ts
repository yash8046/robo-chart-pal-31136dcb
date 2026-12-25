// Shared execution seam for the foreground checker and the scheduled worker.
// Quotes are supplied only by server adapters; account CAS locks serialize all money moves.
import { runOrderBook, type FnoOrder } from './orders.ts';
import type { FnoAccount } from './ledger.ts';
import type { MarketInputs } from './chain.ts';
import type { FnoSettings } from './settings.ts';
import { isAnyFnoMarketOpen, istDate, sessionCloseMs } from './instruments.ts';
import { isTradingDay } from '../tradingCalendar.ts';

export function canCheckFnoOrders(nowMs: number, settings: FnoSettings): boolean {
  return settings.enabled && !settings.tradingKill && isAnyFnoMarketOpen(nowMs);
}

export function quoteIsFresh(asOf: number, nowMs: number): boolean {
  return Number.isFinite(asOf) && asOf <= nowMs + 5_000 && nowMs - asOf <= 120_000;
}

/** The minute after an exchange closes: day orders end, nothing trades. */
export function isOrderMaintenanceMinute(nowMs: number): boolean {
  if (!isTradingDay(nowMs, 'IN')) return false;
  return (['NSE', 'MCX'] as const).some(exchange => {
    const at = sessionCloseMs({ exchange, kind: 'stock' }, istDate(nowMs));
    return nowMs >= at && nowMs < at + 60_000;
  });
}

export interface OrderAccount { state: FnoAccount; version: number }
export interface OrderRepository {
  commit: (expected: number, result: ReturnType<typeof runOrderBook>) => Promise<number | null>;
}

export async function fnoFillOrder(
  row: OrderAccount, orders: FnoOrder[], settings: FnoSettings,
  nowMs: number, market: (symbol: string) => MarketInputs | null, repository: OrderRepository,
) {
  const result = runOrderBook(row.state, orders, {
    nowMs, market, marginPct: settings.marginPct,
    entriesBlocked: settings.tradingKill || !settings.enabled,
  });
  if (!result.changed.length && !result.trades.length) return { result, version: row.version, conflict: false };
  const version = await repository.commit(row.version, result);
  return { result, version, conflict: version === null };
}