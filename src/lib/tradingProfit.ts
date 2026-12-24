import { positionPnl } from '@/lib/positionValue';

export interface ProfitTrade {
  side: 'buy' | 'sell' | string;
  price: number;
  quantity: number;
  pnl?: number | null;
  timestamp?: number;
}

export interface ProfitPosition {
  side?: string;
  entryPrice: number;
  currentPrice: number;
  quantity: number;
}

export interface TradingProfitBreakdown {
  realizedProfit: number;
  unrealizedProfit: number;
  totalProfit: number;
}

const finiteNumber = (value: unknown) => {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : 0;
};

function reconstructRealizedProfit(trades: ProfitTrade[]) {
  const lots: { price: number; quantity: number }[] = [];
  let realized = 0;

  for (const trade of [...trades].sort((a, b) => finiteNumber(a.timestamp) - finiteNumber(b.timestamp))) {
    const quantity = finiteNumber(trade.quantity);
    const price = finiteNumber(trade.price);
    if (quantity <= 0 || price <= 0) continue;

    if (trade.side === 'buy') {
      lots.push({ price, quantity });
      continue;
    }

    if (trade.side !== 'sell') continue;

    let remaining = quantity;
    while (remaining > 0 && lots.length > 0) {
      const lot = lots[0];
      const closedQty = Math.min(remaining, lot.quantity);
      realized += (price - lot.price) * closedQty;
      lot.quantity -= closedQty;
      remaining -= closedQty;
      if (lot.quantity <= 1e-10) lots.shift();
    }
  }

  return realized;
}

export function calculateTradingProfit(trades: ProfitTrade[], positions: ProfitPosition[]): TradingProfitBreakdown {
  // A buy carries a profit too when it closed a short.
  const closingTrades = trades.filter(trade => trade.pnl != null && Number.isFinite(Number(trade.pnl)));
  const realizedProfit = closingTrades.length > 0
    ? closingTrades.reduce((sum, trade) => sum + finiteNumber(trade.pnl), 0)
    : reconstructRealizedProfit(trades);

  const unrealizedProfit = positions.reduce((sum, position) => {
    return sum + positionPnl({
      side: position.side,
      entryPrice: finiteNumber(position.entryPrice), currentPrice: finiteNumber(position.currentPrice), quantity: finiteNumber(position.quantity),
    });
  }, 0);

  return {
    realizedProfit,
    unrealizedProfit,
    totalProfit: realizedProfit + unrealizedProfit,
  };
}