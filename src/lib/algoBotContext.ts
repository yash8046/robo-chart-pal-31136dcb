import { BINANCE_REST } from '@/lib/binanceApi';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';
import { supabase } from '@/integrations/supabase/client';
import { usesLocalIosPreferences } from '@/lib/iosPrivacy';
import { currencyForRegion, ensureIosRegionImported } from '@/lib/accountCurrency';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { getCachedUsdToInrRate, getUsdToInrRate, VIRTUAL_USD_INR_RATE } from '@/lib/exchangeRate';
import { estimateExitCharges, type ChargeMarket } from '@/lib/tradingCharges';
import { isShort, positionPnl, positionValue } from '@/lib/positionValue';

export type DisplayCurrency = 'INR' | 'USD';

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
  sipCount: number;
  sipInvested: number;
  sipCurrentValue: number;
  sipPnl: number;
}

/**
 * Lightweight SIP slice consumable by `buildPortfolioContext`. Callers can
 * pass the enriched holdings returned by `useSipHoldingsLive` directly.
 */
export interface SipHoldingForCtx {
  symbol: string;
  asset_type: 'stock' | 'crypto' | string;
  total_qty: number;
  total_invested: number;
  avg_price?: number;
  currentPrice?: number;
  currentValue?: number;
  pnl?: number;
}

export function buildPortfolioContext(sipHoldings: SipHoldingForCtx[] = []): BotPortfolioContext {
  const t = useTradingStore.getState();
  const c = useCryptoStore.getState();

  const stockPositions = t.positions.map((p) => {
    const value = positionValue(p);
    const cost = p.entryPrice * p.quantity;
    const pnl = positionPnl(p);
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
    const value = positionValue(p);
    const cost = p.entryPrice * p.quantity;
    const pnl = positionPnl(p);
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

  // Fold SIP holdings into the position list so Equity, Invested, P&L,
  // diversification weights and the position count all reflect the user's
  // full simulated portfolio (direct trades + SIP). Each SIP holding is
  // surfaced as a synthetic "SIP · SYMBOL" position so the algo bot can
  // mention it by name without confusing it with a direct trade.
  const sipPositions = sipHoldings.map((h) => {
    const qty = Number(h.total_qty) || 0;
    const cost = Number(h.total_invested) || 0;
    const avg = qty > 0 ? cost / qty : Number(h.avg_price) || 0;
    const currentPrice = Number(h.currentPrice ?? h.avg_price) || avg;
    const value = Number(h.currentValue ?? currentPrice * qty);
    const pnl = Number(h.pnl ?? value - cost);
    const market: 'stock' | 'crypto' = h.asset_type === 'crypto' ? 'crypto' : 'stock';
    return {
      symbol: `SIP · ${h.symbol}`,
      market,
      side: 'long' as const,
      qty,
      entry: avg,
      current: currentPrice,
      pnl,
      pnlPct: cost > 0 ? (pnl / cost) * 100 : 0,
      weight: 0,
      value,
    };
  });

  const all = [...stockPositions, ...cryptoPositions, ...sipPositions];
  const invested = all.reduce((s, p) => s + p.value, 0);
  const cash = t.balance || c.balance || 0;
  // Opening a short paid nothing into the cash, so only its profit or loss counts here.
  const equity = cash + all.reduce((s, p) => s + (isShort(p) ? p.pnl : p.value), 0);
  const totalCost = all.reduce((s, p) => s + p.entry * p.qty, 0);
  const totalPnl = all.reduce((s, p) => s + p.pnl, 0);

  const positions: BotPositionSnapshot[] = all
    .map(({ value, ...rest }) => ({ ...rest, weight: invested > 0 ? (value / invested) * 100 : 0 }))
    .sort((a, b) => b.weight - a.weight);

  const sipInvested = sipPositions.reduce((s, p) => s + p.entry * p.qty, 0);
  const sipCurrentValue = sipPositions.reduce((s, p) => s + p.value, 0);
  const sipPnl = sipPositions.reduce((s, p) => s + p.pnl, 0);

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
    sipCount: sipPositions.length,
    sipInvested,
    sipCurrentValue,
    sipPnl,
  };
}


export function summarizeContextForPrompt(ctx: BotPortfolioContext, currency: DisplayCurrency = ctx.region === 'US' ? 'USD' : 'INR'): string {
  const lines: string[] = [];
  lines.push(`Region: ${ctx.region}`);
  lines.push(`Display currency: ${currency}`);
  lines.push(`Cash: ${money(ctx.cash, currency, 0, 'cash')}`);
  lines.push(`Invested: ${money(ctx.invested, currency)}`);
  lines.push(`Equity: ${money(ctx.equity, currency)}`);
  lines.push(`Total P&L: ${money(ctx.totalPnl, currency)} (${ctx.totalPnlPct.toFixed(2)}%)`);
  lines.push(`Positions: ${ctx.positionCount} (${ctx.stockCount} stocks, ${ctx.cryptoCount} crypto, ${ctx.sipCount} SIP)`);
  if (ctx.sipCount > 0) {
    lines.push(`SIP holdings: invested=${money(ctx.sipInvested, currency)} value=${money(ctx.sipCurrentValue, currency)} pnl=${money(ctx.sipPnl, currency)}`);
  }
  if (ctx.positions.length > 0) {
    lines.push('Holdings:');
    ctx.positions.slice(0, 15).forEach((p) => {
      lines.push(
        `  - ${p.symbol} [${p.market}] ${p.side.toUpperCase()} qty=${p.qty} entry=${money(p.entry, currency, 2)} now=${money(p.current, currency, 2)} pnl=${money(p.pnl, currency)} (${p.pnlPct.toFixed(2)}%) weight=${p.weight.toFixed(1)}%`,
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

function normalizeProfileRegion(raw: unknown): 'IN' | 'US' | null {
  const value = String(raw || '').toUpperCase();
  if (value === 'GLOBAL' || value === 'US' || value === 'USA' || value === 'UNITED_STATES') return 'US';
  if (value === 'INDIA' || value === 'IN') return 'IN';
  return null;
}

function displayCurrencyFor(region: 'IN' | 'US' | null, raw?: unknown): DisplayCurrency {
  const value = String(raw || '').toUpperCase();
  if (value === 'USD' || region === 'US') return 'USD';
  return 'INR';
}

function money(valueInInr: number, currency: DisplayCurrency, decimals = 0, kind: 'market' | 'cash' = 'market'): string {
  const safe = Number.isFinite(valueInInr) ? valueInInr : 0;
  if (currency === 'USD') {
    const usd = safe / (kind === 'cash' ? VIRTUAL_USD_INR_RATE : getCachedUsdToInrRate());
    const sign = usd < 0 ? '-' : '';
    return `${sign}$${Math.abs(usd).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
  }
  const sign = safe < 0 ? '-' : '';
  return `${sign}₹${Math.abs(safe).toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}

function inferSipMarket(symbol: string, assetType: string, plans: any[], profileRegion: 'IN' | 'US' | null): 'IN' | 'US' {
  if (assetType === 'crypto') return 'US';
  const plan = plans.find((p) => p.symbol === symbol && (p.asset_type || 'stock') === assetType);
  const strategy = String(plan?.strategy || '');
  if (strategy.includes('market:US')) return 'US';
  if (strategy.includes('market:IN')) return 'IN';
  if (symbol.includes('.NS') || symbol.includes('.BO') || symbol.startsWith('^')) return 'IN';
  return profileRegion === 'US' ? 'US' : 'IN';
}

async function fetchSipCurrentPriceInr(symbol: string, assetType: string, market: 'IN' | 'US'): Promise<number> {
  try {
    if (assetType === 'crypto') {
      const pair = symbol.endsWith('USDT') ? symbol : `${symbol}USDT`;
      const r = await fetch(`${BINANCE_REST}/ticker/price?symbol=${pair}`);
      if (!r.ok) return 0;
      const d = await r.json();
      const usdPrice = Number(d.price) || 0;
      if (usdPrice <= 0) return 0;
      const usdToInr = await getUsdToInrRate().catch(() => getCachedUsdToInrRate());
      return usdPrice * usdToInr;
    }

    const yahooSymbol = symbol.includes('.') || symbol.startsWith('^') ? symbol : market === 'US' ? symbol : `${symbol}.NS`;
    const data = await fetchYahooFinanceData(yahooSymbol, '1D', false, market, true, true);
    const live = Number(data.regularMarketPrice || data.candles?.[data.candles.length - 1]?.close || 0);
    if (live <= 0) return 0;
    const sourceCurrency = String(data.currency || '').toUpperCase();
    if (sourceCurrency === 'USD' || market === 'US') {
      const usdToInr = await getUsdToInrRate().catch(() => getCachedUsdToInrRate());
      return live * usdToInr;
    }
    return live;
  } catch {
    return 0;
  }
}

async function buildSipSummary(sipPlans: any[], sipHoldings: any[], profileRegion: 'IN' | 'US' | null): Promise<BotSipSummary> {
  const activePlans = sipPlans.filter((x) => (x.status || 'active') === 'active');
  const monthlyCommitment = activePlans.reduce((s, x) => s + Number(x.monthly_budget || 0), 0);
  const rawHoldings = await Promise.all(sipHoldings.map(async (h) => {
    const assetType = h.asset_type === 'crypto' ? 'crypto' : 'stock';
    const market = inferSipMarket(h.symbol, assetType, sipPlans, profileRegion);
    const invested = Number(h.total_invested || 0);
    const storedQty = Number(h.total_qty || 0);
    const storedAvg = Number(h.avg_price || 0);
    const currentPrice = await fetchSipCurrentPriceInr(h.symbol, assetType, market);
    const fx = getCachedUsdToInrRate();
    const avgLooksUsd = assetType === 'stock' && market === 'US' && currentPrice > 0 && storedAvg > 0 && storedAvg < currentPrice * 0.2;
    const avg = avgLooksUsd ? storedAvg * fx : storedAvg;
    const qty = avgLooksUsd && invested > 0 && avg > 0 ? invested / avg : storedQty;
    const effectivePrice = currentPrice > 0 ? currentPrice : avg;
    const currentValue = effectivePrice * qty;
    const chargeMarket: ChargeMarket = assetType === 'crypto' ? 'crypto' : market === 'US' ? 'us_stock' : 'in_stock';
    const exitFee = estimateExitCharges(chargeMarket, currentValue);
    const pnl = currentValue - invested - exitFee;
    const pnlPct = invested > 0 ? (pnl / invested) * 100 : 0;
    return {
      symbol: h.symbol,
      assetType,
      invested,
      qty,
      avg,
      currentPrice: effectivePrice,
      currentValue,
      pnl,
      pnlPct,
      charges: exitFee,
    };
  }));

  const totalInvested = rawHoldings.reduce((s, h) => s + h.invested, 0);
  const currentValue = rawHoldings.reduce((s, h) => s + h.currentValue, 0);
  const totalPnl = rawHoldings.reduce((s, h) => s + h.pnl, 0);
  return {
    activePlans: activePlans.length,
    monthlyCommitment,
    holdingsCount: sipHoldings.length,
    totalInvested,
    currentValue,
    totalPnl,
    totalPnlPct: totalInvested > 0 ? (totalPnl / totalInvested) * 100 : 0,
    stockHoldings: rawHoldings.filter((h) => h.assetType === 'stock').length,
    cryptoHoldings: rawHoldings.filter((h) => h.assetType === 'crypto').length,
    topHoldings: rawHoldings.sort((a, b) => Math.abs(b.pnl) - Math.abs(a.pnl)).slice(0, 5),
  };
}

export async function buildUserContext(userId: string): Promise<BotFullUserContext> {
  if (!userId) return { profile: null, sip: null };
  try {
    const [profileRes, subRes, sipPlansRes, sipHoldingsRes] = await Promise.all([
      (supabase as any).from('profiles').select('*').eq('id', userId).maybeSingle(),
      (supabase as any).from('user_subscriptions').select('plan,billing_cycle_end,razorpay_subscription_status').eq('user_id', userId).maybeSingle(),
      (supabase as any).from('sip_plans').select('symbol,asset_type,status,monthly_budget,strategy').eq('user_id', userId),
      (supabase as any).from('sip_holdings').select('symbol,asset_type,total_qty,total_invested,avg_price').eq('user_id', userId),
    ]);

    const p = profileRes?.data || null;
    const sub = subRes?.data || null;
    const sipPlans = (sipPlansRes?.data || []) as any[];
    const sipHoldings = (sipHoldingsRes?.data || []) as any[];
    // iOS keeps the chosen region on the device; follow it so the assistant
    // matches the currency shown everywhere else in the app.
    const iosRegion = usesLocalIosPreferences() ? (await ensureIosRegionImported(userId)).user_region : undefined;
    const region = normalizeProfileRegion(iosRegion ?? p?.user_region);
    const displayCurrency = displayCurrencyFor(region, iosRegion ? currencyForRegion(iosRegion) : p?.display_currency);
    const sip = await buildSipSummary(sipPlans, sipHoldings, region);

    const joinedAt = p?.created_at || null;
    const accountAgeDays = joinedAt ? Math.max(0, Math.floor((Date.now() - new Date(joinedAt).getTime()) / 86400000)) : 0;

    const profile: BotUserProfile = {
      userId,
      firstName: firstNameFrom(p?.full_name, p?.email),
      fullName: p?.full_name || null,
      email: p?.email || null,
      country: p?.country || p?.account_country || p?.billing_country || null,
      accountCountry: p?.account_country || null,
      region,
      displayCurrency,
      language: p?.preferred_language || null,
      gender: p?.gender || null,
      interests: Array.isArray(p?.notification_markets) ? p.notification_markets : [],
      plan: (() => {
        const planName = sub?.plan;
        if (!planName || planName === 'free') return 'free';
        const cycleEnd = sub?.billing_cycle_end ? new Date(sub.billing_cycle_end).getTime() : null;
        if (cycleEnd && cycleEnd < Date.now()) return 'free';
        return planName;
      })(),
      accountAgeDays,
      joinedAt,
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
      const currency = p?.displayCurrency || 'INR';
      lines.push(`- Active SIP plans: ${s.activePlans} (monthly commitment ≈ ${money(s.monthlyCommitment, currency)})`);
      lines.push(`- SIP holdings: ${s.holdingsCount} (${s.stockHoldings} stock, ${s.cryptoHoldings} crypto)`);
      lines.push(`- SIP invested: ${money(s.totalInvested, currency)}; current value: ${money(s.currentValue, currency)}; unrealized P&L: ${money(s.totalPnl, currency)} (${s.totalPnlPct.toFixed(2)}%)`);
      if (s.topHoldings.length) {
        lines.push('- Top SIP holdings by P&L impact:');
        s.topHoldings.forEach((h) => {
          lines.push(`  • ${h.symbol} [${h.assetType}] qty=${h.qty} avg=${money(h.avg, currency, 2)} now=${money(h.currentPrice, currency, 2)} invested=${money(h.invested, currency)} value=${money(h.currentValue, currency)} P&L=${money(h.pnl, currency)} (${h.pnlPct.toFixed(2)}%)`);
        });
      }
    }
  }
  return lines.join('\n');
}

