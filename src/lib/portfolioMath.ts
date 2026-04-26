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
  const ledgerCash = trades.length > 0
    ? trades.reduce((cash, trade) => {
        const total = Number(trade.total) || 0;
        if (trade.side === 'buy') return cash - total;
        if (trade.side === 'sell') return cash + total;
        return cash;
      }, safeInitial)
    : null;

  if (ledgerCash !== null) return Math.max(0, ledgerCash);

  const investedCash = fallbackInvested > 0 ? safeInitial - fallbackInvested : storedBalance;
  return Math.max(0, Math.min(storedBalance, investedCash));
}