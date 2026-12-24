// What stock and crypto positions are worth. A short gains when the price falls: its value is the
// amount it was opened for plus its profit. Screens use these functions and never calculate this
// themselves, so they all show the same result.

interface PricedPosition {
  side?: string;
  entryPrice: number;
  currentPrice: number;
  quantity: number;
}

export const isShort = (p: { side?: string }) => p.side === 'short';

/** Profit or loss of one share. */
export const unitPnl = (p: Omit<PricedPosition, 'quantity'>) =>
  isShort(p) ? p.entryPrice - p.currentPrice : p.currentPrice - p.entryPrice;

export const positionPnl = (p: PricedPosition) => unitPnl(p) * p.quantity;

export const positionValue = (p: PricedPosition) => p.entryPrice * p.quantity + positionPnl(p);

export function positionTotals(positions: PricedPosition[]) {
  const invested = positions.reduce((sum, p) => sum + p.entryPrice * p.quantity, 0);
  const pnl = positions.reduce((sum, p) => sum + positionPnl(p), 0);
  return { invested, pnl, value: invested + pnl };
}

/** The shares of a symbol that can be sold. */
export const heldPosition = <T extends { symbol: string; side?: string }>(positions: T[], symbol: string) =>
  positions.find((p) => p.symbol === symbol && !isShort(p));

/** A buy closes an open short of the symbol first. Those shares cost nothing, because opening the short
 *  never credited the sale: they bring their profit or loss and free their margin. Same rule as pt_market_buy. */
export function shortCover(positions: Array<PricedPosition & { symbol: string; collateral?: number }>, symbol: string, quantity: number, price: number) {
  const short = positions.find((p) => p.symbol === symbol && isShort(p) && p.quantity > 0);
  const qty = short ? Math.min(Math.max(quantity, 0), short.quantity) : 0;
  return {
    qty,
    pnl: short ? (short.entryPrice - price) * qty : 0,
    margin: short ? (short.collateral ?? 0) * (qty / short.quantity) : 0,
  };
}

/** Holdings without the shares that waiting sell orders already hold, so none is shown twice. */
export function withoutReservedShares<T extends { symbol: string; side?: string; quantity: number }>(
  positions: T[], orders: Array<{ symbol: string; side: string; status: string; quantity: number }>,
) {
  const reserved: Record<string, number> = {};
  for (const o of orders) {
    if (o.side === 'sell' && (o.status === 'pending' || o.status === 'open')) reserved[o.symbol] = (reserved[o.symbol] || 0) + (o.quantity || 0);
  }
  return positions
    .map((p) => {
      const reservedQuantity = isShort(p) ? 0 : Math.min(p.quantity, reserved[p.symbol] || 0);
      if (reservedQuantity) reserved[p.symbol] -= reservedQuantity;
      return { ...p, reservedQuantity, displayQuantity: p.quantity - reservedQuantity };
    })
    .filter((p) => p.displayQuantity > 0);
}

/** On the device the stored price only changes with a trade. Loading the account again would put that old
 *  price back on screen, so a newer one that is already shown stays. */
export function keepNewerPrice<T extends { id: string; currentPrice: number; priceAt?: number }>(stored: T, storedAt: string, shown: readonly T[]): T {
  const seen = shown.find((p) => p.id === stored.id);
  return seen?.priceAt && seen.priceAt > Date.parse(storedAt) ? { ...stored, currentPrice: seen.currentPrice, priceAt: seen.priceAt } : stored;
}
