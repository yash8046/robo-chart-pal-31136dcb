/** Cash that can still be spent. `locked` is held for waiting orders, open shorts and F&O margin;
 *  the server refuses orders that need it. */
export const freeCash = (balance: number, locked: number) => Math.max(0, balance - (locked || 0));

type CashTrade = {
  side: 'buy' | 'sell' | string;
  total: number;
};

export function calculateAvailableCash(
  initialBalance: number,
  storedBalance: number,
  trades: CashTrade[],
  fallbackInvested: number,
  locked: number,
) {
  const safeInitial = Number.isFinite(initialBalance) && initialBalance > 0 ? initialBalance : 1000000;

  // A loss can take the stored cash below zero. Then nothing is available; it is not "unknown".
  if (Number.isFinite(storedBalance)) return freeCash(storedBalance, locked);

  const ledgerCash = trades.reduce((cash, trade) => {
    const total = Number(trade.total) || 0;
    if (trade.side === 'buy') return cash - total;
    if (trade.side === 'sell') return cash + total;
    return cash;
  }, safeInitial);

  if (trades.length > 0 && Number.isFinite(ledgerCash)) return Math.max(0, ledgerCash);

  return Math.max(0, fallbackInvested > 0 ? safeInitial - fallbackInvested : safeInitial);
}