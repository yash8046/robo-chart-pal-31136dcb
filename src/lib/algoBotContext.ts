import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { supabase } from '@/integrations/supabase/client';

export interface BotUserProfile {
  userId: string;
  firstName: string | null;
  fullName: string | null;
  email: string | null;
  country: string | null;
  accountCountry: string | null;
  region: 'IN' | 'US' | null;
  displayCurrency: string | null;
  language: string | null;
  gender: string | null;
  interests: string[];      // notification_markets e.g. ['indian_stocks','crypto']
  plan: 'free' | 'pro' | string;
  accountAgeDays: number;
  joinedAt: string | null;
}

export interface BotSipSummary {
  activePlans: number;
  monthlyCommitment: number;
  holdingsCount: number;
  totalInvested: number;
  topHoldings: { symbol: string; assetType: string; invested: number; qty: number; avg: number }[];
}

export interface BotFullUserContext {
  profile: BotUserProfile | null;
  sip: BotSipSummary | null;
}


export interface BotPositionSnapshot {
  symbol: string;
  market: 'stock' | 'crypto';
  side: 'long' | 'short';
  qty: number;
  entry: number;
  current: number;
  pnl: number;
  pnlPct: number;
  weight: number;
}

export interface BotPortfolioContext {
  region: 'IN' | 'US';
  cash: number;
  invested: number;
  equity: number;
  totalPnl: number;
  totalPnlPct: number;
  positionCount: number;
  topHoldingPct: number;
  positions: BotPositionSnapshot[];
  watchlistCount: number;
  cryptoCount: number;
  stockCount: number;
}

export function buildPortfolioContext(): BotPortfolioContext {
  const t = useTradingStore.getState();
  const c = useCryptoStore.getState();

  const stockPositions = t.positions.map((p) => {
    const value = p.currentPrice * p.quantity;
    const cost = p.entryPrice * p.quantity;
    const pnl = value - cost;
    return {
      symbol: p.symbol,
      market: 'stock' as const,
      side: p.side,
      qty: p.quantity,
      entry: p.entryPrice,
      current: p.currentPrice,
      pnl,
      pnlPct: cost > 0 ? (pnl / cost) * 100 : 0,
      weight: 0,
      value,
    };
  });

  const cryptoPositions = c.positions.map((p) => {
    const value = p.currentPrice * p.quantity;
    const cost = p.entryPrice * p.quantity;
    const pnl = value - cost;
    return {
      symbol: p.pair,
      market: 'crypto' as const,
      side: p.side,
      qty: p.quantity,
      entry: p.entryPrice,
      current: p.currentPrice,
      pnl,
      pnlPct: cost > 0 ? (pnl / cost) * 100 : 0,
      weight: 0,
      value,
    };
  });

  const all = [...stockPositions, ...cryptoPositions];
  const invested = all.reduce((s, p) => s + p.value, 0);
  const cash = t.balance || c.balance || 0;
  const equity = cash + invested;
  const totalCost = all.reduce((s, p) => s + p.entry * p.qty, 0);
  const totalPnl = all.reduce((s, p) => s + p.pnl, 0);

  const positions: BotPositionSnapshot[] = all
    .map(({ value, ...rest }) => ({ ...rest, weight: invested > 0 ? (value / invested) * 100 : 0 }))
    .sort((a, b) => b.weight - a.weight);

  return {
    region: (t.marketRegion as 'IN' | 'US') || 'IN',
    cash,
    invested,
    equity,
    totalPnl,
    totalPnlPct: totalCost > 0 ? (totalPnl / totalCost) * 100 : 0,
    positionCount: positions.length,
    topHoldingPct: positions[0]?.weight ?? 0,
    positions,
    watchlistCount: t.watchlist?.length ?? 0,
    cryptoCount: cryptoPositions.length,
    stockCount: stockPositions.length,
  };
}

export function summarizeContextForPrompt(ctx: BotPortfolioContext): string {
  const lines: string[] = [];
  lines.push(`Region: ${ctx.region}`);
  lines.push(`Cash: ₹${Math.round(ctx.cash).toLocaleString('en-IN')}`);
  lines.push(`Invested: ₹${Math.round(ctx.invested).toLocaleString('en-IN')}`);
  lines.push(`Equity: ₹${Math.round(ctx.equity).toLocaleString('en-IN')}`);
  lines.push(`Total P&L: ₹${Math.round(ctx.totalPnl).toLocaleString('en-IN')} (${ctx.totalPnlPct.toFixed(2)}%)`);
  lines.push(`Positions: ${ctx.positionCount} (${ctx.stockCount} stocks, ${ctx.cryptoCount} crypto)`);
  if (ctx.positions.length > 0) {
    lines.push('Holdings:');
    ctx.positions.slice(0, 15).forEach((p) => {
      lines.push(
        `  - ${p.symbol} [${p.market}] ${p.side.toUpperCase()} qty=${p.qty} entry=${p.entry.toFixed(2)} now=${p.current.toFixed(2)} pnl=${p.pnl.toFixed(0)} (${p.pnlPct.toFixed(2)}%) weight=${p.weight.toFixed(1)}%`,
      );
    });
  } else {
    lines.push('No open positions.');
  }
  return lines.join('\n');
}
