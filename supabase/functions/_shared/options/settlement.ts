// Expiry settlement for F&O practice accounts, shared by the scheduled job (source of
// truth) and the on-load fallback in fno-paper. Options settle at intrinsic value and
// futures at the official close of the actual last trading day. Idempotent: settled
// positions leave the open list, so a re-run finds nothing to do.
import { expiryMs, findInstrument, sessionCloseMs, type FnoInstrument } from './instruments.ts';
import { settlementPrices, closeFnoPosition, type ClosedFnoPosition, type FnoAccount, type FnoPosition } from './ledger.ts';
import { afterPositionsClosed, effectiveExpiryDay, runOrderBook, type FnoOrder, type BookResult } from './orders.ts';

export type CloseLookup = (inst: FnoInstrument, ymd: string, position: Pick<FnoPosition, 'expiry' | 'legs'>) => Promise<number | null>;

export interface SettlementResult extends BookResult {
  settled: { positionId: string; instrument: string; expiry: string; realized: number; settleSpot: number }[];
  changedAny: boolean;
}

export async function settleAccount(account: FnoAccount, orders: FnoOrder[], nowMs: number, closeFor: CloseLookup): Promise<SettlementResult> {
  let next = account;
  const closed: ClosedFnoPosition[] = [];
  const spots: Record<string, number> = {};
  for (const position of account.positions) {
    const day = effectiveExpiryDay(position.expiry);
    const inst = findInstrument(position.instrument);
    if (!inst || sessionCloseMs(inst, day, day) > nowMs) continue;
    const settle = await closeFor(inst, day, position);
    if (!(settle && settle > 0)) continue; // close not published yet: retried next run
    next = closeFnoPosition(next, position.id, settlementPrices(position, settle), 'expiry', expiryMs(day));
    closed.push(next.history[0]);
    spots[position.id] = settle;
  }
  const after = afterPositionsClosed(next, orders, closed, nowMs, spots);
  // Expire DAY orders past their session and reschedule holiday-shifted ones (no fills here).
  const maintained = runOrderBook(after.account, after.orders, { nowMs, market: () => null });
  const changed = new Map<string, FnoOrder>();
  for (const o of [...after.changed, ...maintained.changed]) changed.set(o.id, o);
  return {
    account: maintained.account,
    orders: maintained.orders,
    changed: [...changed.values()],
    trades: after.trades,
    events: maintained.events,
    settled: closed.map(c => ({ positionId: c.id, instrument: c.instrument, expiry: c.expiry, realized: c.realized, settleSpot: spots[c.id] })),
    changedAny: closed.length > 0 || changed.size > 0,
  };
}
