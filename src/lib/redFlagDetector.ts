import type { BotPortfolioContext } from './algoBotContext';

export type RedFlagSeverity = 'low' | 'medium' | 'high';

export interface RedFlag {
  id: string;
  severity: RedFlagSeverity;
  title: string;
  description: string;
  symbol?: string;
}

export function detectRedFlags(ctx: BotPortfolioContext): RedFlag[] {
  const flags: RedFlag[] = [];

  // Overexposure: any single position > 25%
  ctx.positions.forEach((p) => {
    if (p.weight > 25) {
      flags.push({
        id: `overexposure-${p.symbol}`,
        severity: p.weight > 40 ? 'high' : 'medium',
        title: 'Overexposure Detected',
        description: `${p.symbol} accounts for ${p.weight.toFixed(1)}% of your invested capital. Consider rebalancing to reduce concentration risk.`,
        symbol: p.symbol,
      });
    }
  });

  // Heavy losers
  ctx.positions.forEach((p) => {
    if (p.pnlPct < -15) {
      flags.push({
        id: `loser-${p.symbol}`,
        severity: p.pnlPct < -25 ? 'high' : 'medium',
        title: 'Significant Loss',
        description: `${p.symbol} is down ${Math.abs(p.pnlPct).toFixed(1)}%. Review your thesis and risk plan.`,
        symbol: p.symbol,
      });
    }
  });

  // Low cash
  if (ctx.equity > 0 && ctx.cash / ctx.equity < 0.05 && ctx.positionCount > 0) {
    flags.push({
      id: 'low-cash',
      severity: 'medium',
      title: 'Low Cash Reserve',
      description: `Only ${((ctx.cash / ctx.equity) * 100).toFixed(1)}% of equity is in cash. You may have limited room to average or hedge.`,
    });
  }

  // Low diversification
  if (ctx.positionCount > 0 && ctx.positionCount < 4 && ctx.invested > ctx.equity * 0.5) {
    flags.push({
      id: 'low-diversification',
      severity: 'medium',
      title: 'Low Diversification',
      description: `Holding only ${ctx.positionCount} position${ctx.positionCount === 1 ? '' : 's'} with significant capital exposes you to single-name risk.`,
    });
  }

  // Crypto-heavy
  const cryptoWeight = ctx.positions.filter((p) => p.market === 'crypto').reduce((s, p) => s + p.weight, 0);
  if (cryptoWeight > 50) {
    flags.push({
      id: 'crypto-heavy',
      severity: cryptoWeight > 75 ? 'high' : 'medium',
      title: 'High Crypto Allocation',
      description: `${cryptoWeight.toFixed(0)}% of your invested capital is in crypto, which carries higher volatility.`,
    });
  }

  // Sort by severity
  const order: Record<RedFlagSeverity, number> = { high: 0, medium: 1, low: 2 };
  return flags.sort((a, b) => order[a.severity] - order[b.severity]).slice(0, 6);
}
