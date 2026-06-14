import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { supabase } from '@/integrations/supabase/client';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { getCachedUsdToInrRate, getUsdToInrRate, VIRTUAL_USD_INR_RATE } from '@/lib/exchangeRate';
import { estimateExitCharges, type ChargeMarket } from '@/lib/tradingCharges';

type DisplayCurrency = 'INR' | 'USD';

export interface BotUserProfile {
  userId: string;
  firstName: string | null;
  fullName: string | null;
  email: string | null;
  country: string | null;
  accountCountry: string | null;
  region: 'IN' | 'US' | null;
  displayCurrency: DisplayCurrency;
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
  currentValue: number;
  totalPnl: number;
  totalPnlPct: number;
  stockHoldings: number;
  cryptoHoldings: number;
  topHoldings: {
    symbol: string;
    assetType: string;
    invested: number;
    qty: number;
    avg: number;
    currentPrice: number;
    currentValue: number;
    pnl: number;
    pnlPct: number;
    charges: number;
  }[];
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

// ---- User profile + SIP context ----

function firstNameFrom(full: string | null | undefined, email: string | null | undefined): string | null {
  const f = (full || '').trim().split(/\s+/)[0];
  if (f) return f;
  if (email) return email.split('@')[0];
  return null;
}

export async function buildUserContext(userId: string): Promise<BotFullUserContext> {
  if (!userId) return { profile: null, sip: null };
  try {
    const [profileRes, subRes, sipPlansRes, sipHoldingsRes] = await Promise.all([
      (supabase as any).from('profiles').select('*').eq('id', userId).maybeSingle(),
      (supabase as any).from('user_subscriptions').select('plan,status').eq('user_id', userId).maybeSingle(),
      (supabase as any).from('sip_plans').select('symbol,asset_type,status,monthly_budget').eq('user_id', userId),
      (supabase as any).from('sip_holdings').select('symbol,asset_type,total_qty,total_invested,avg_price').eq('user_id', userId),
    ]);

    const p = profileRes?.data || null;
    const sub = subRes?.data || null;
    const sipPlans = (sipPlansRes?.data || []) as any[];
    const sipHoldings = (sipHoldingsRes?.data || []) as any[];

    const activePlans = sipPlans.filter((x) => (x.status || 'active') === 'active');
    const monthlyCommitment = activePlans.reduce((s, x) => s + Number(x.monthly_budget || 0), 0);
    const totalInvested = sipHoldings.reduce((s, x) => s + Number(x.total_invested || 0), 0);
    const topHoldings = [...sipHoldings]
      .sort((a, b) => Number(b.total_invested || 0) - Number(a.total_invested || 0))
      .slice(0, 5)
      .map((h) => ({
        symbol: h.symbol,
        assetType: h.asset_type,
        invested: Number(h.total_invested || 0),
        qty: Number(h.total_qty || 0),
        avg: Number(h.avg_price || 0),
      }));

    const joinedAt = p?.created_at || null;
    const accountAgeDays = joinedAt ? Math.max(0, Math.floor((Date.now() - new Date(joinedAt).getTime()) / 86400000)) : 0;

    const profile: BotUserProfile = {
      userId,
      firstName: firstNameFrom(p?.full_name, p?.email),
      fullName: p?.full_name || null,
      email: p?.email || null,
      country: p?.country || p?.account_country || p?.billing_country || null,
      accountCountry: p?.account_country || null,
      region: (p?.user_region as 'IN' | 'US') || null,
      displayCurrency: p?.display_currency || null,
      language: p?.preferred_language || null,
      gender: p?.gender || null,
      interests: Array.isArray(p?.notification_markets) ? p.notification_markets : [],
      plan: (sub?.status === 'active' && sub?.plan) ? sub.plan : 'free',
      accountAgeDays,
      joinedAt,
    };

    const sip: BotSipSummary = {
      activePlans: activePlans.length,
      monthlyCommitment,
      holdingsCount: sipHoldings.length,
      totalInvested,
      topHoldings,
    };

    return { profile, sip };
  } catch {
    return { profile: null, sip: null };
  }
}

export function summarizeUserContextForPrompt(ctx: BotFullUserContext): string {
  const lines: string[] = [];
  const p = ctx.profile;
  if (p) {
    lines.push('USER PROFILE:');
    if (p.firstName) lines.push(`- Name: ${p.firstName}${p.fullName && p.fullName !== p.firstName ? ` (${p.fullName})` : ''}`);
    if (p.country) lines.push(`- Country: ${p.country}`);
    if (p.region) lines.push(`- Active market region: ${p.region === 'IN' ? 'India' : 'United States'}`);
    if (p.displayCurrency) lines.push(`- Display currency: ${p.displayCurrency}`);
    if (p.language) lines.push(`- Preferred language: ${p.language}`);
    if (p.gender) lines.push(`- Gender: ${p.gender}`);
    if (p.interests.length) lines.push(`- Market interests: ${p.interests.join(', ')}`);
    lines.push(`- Plan: ${p.plan.toUpperCase()}`);
    if (p.accountAgeDays >= 0) {
      const tenure = p.accountAgeDays < 7 ? 'brand new (this week)'
        : p.accountAgeDays < 30 ? `${p.accountAgeDays} days (new user)`
        : p.accountAgeDays < 180 ? `${Math.round(p.accountAgeDays / 30)} months`
        : `${(p.accountAgeDays / 365).toFixed(1)} years`;
      lines.push(`- Account age: ${tenure}`);
    }
  }
  const s = ctx.sip;
  if (s) {
    lines.push('');
    lines.push('SIP (Systematic Investment Plan):');
    if (s.activePlans === 0 && s.holdingsCount === 0) {
      lines.push('- No active SIPs and no SIP holdings.');
    } else {
      lines.push(`- Active SIP plans: ${s.activePlans} (monthly commitment ≈ ₹${Math.round(s.monthlyCommitment).toLocaleString('en-IN')})`);
      lines.push(`- SIP holdings: ${s.holdingsCount} (total invested ≈ ₹${Math.round(s.totalInvested).toLocaleString('en-IN')})`);
      if (s.topHoldings.length) {
        lines.push('- Top SIP holdings:');
        s.topHoldings.forEach((h) => {
          lines.push(`  • ${h.symbol} [${h.assetType}] qty=${h.qty} avg=₹${h.avg.toFixed(2)} invested=₹${Math.round(h.invested).toLocaleString('en-IN')}`);
        });
      }
    }
  }
  return lines.join('\n');
}

