type CashTrade = {
  side: 'buy' | 'sell' | string;
  total: number;
};

export function calculateAvailableCash(
  initialBalance: number,
  storedBalance: number,
  trades: CashTrade[],
  fallbackInvested: number,
) {
  const safeInitial = Number.isFinite(initialBalance) && initialBalance > 0 ? initialBalance : 1000000;
  const safeStored = Number.isFinite(storedBalance) && storedBalance >= 0 ? storedBalance : null;

  if (safeStored !== null) {
    if (fallbackInvested > 0 && safeStored >= safeInitial) {
      return Math.max(0, safeInitial - fallbackInvested);
    }
    return safeStored;
  }

  const ledgerCash = trades.reduce((cash, trade) => {
    const total = Number(trade.total) || 0;
    if (trade.side === 'buy') return cash - total;
    if (trade.side === 'sell') return cash + total;
    return cash;
  }, safeInitial);

  if (trades.length > 0 && Number.isFinite(ledgerCash)) return Math.max(0, ledgerCash);

  return Math.max(0, fallbackInvested > 0 ? safeInitial - fallbackInvested : safeInitial);
}