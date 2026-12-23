import { useTradingStore } from '@/stores/tradingStore';
import { useShallow } from 'zustand/react/shallow';
import DesktopLayout from '@/components/DesktopLayout';
import BannerAdSlot from '@/components/ads/BannerAdSlot';
import { cryptoStoredPriceToUsd, useCryptoStore } from '@/stores/cryptoStore';
import { useAuth } from '@/contexts/AuthContext';
import { useEffect, useState } from 'react';
import { useSipPlans, useSellSipUnits } from '@/hooks/useSipData';
import { useSipHoldingsLive } from '@/hooks/useSipLivePrices';
import { calculateAvailableCash } from '@/lib/portfolioMath';
import { usePositionPriceRefresh } from '@/hooks/usePositionPriceRefresh';
import {
  TrendingUp, TrendingDown, DollarSign, BarChart3, Bitcoin,
  FlaskConical, ArrowUpRight, ArrowDownRight, ChevronRight,
  Wallet, Target, Trophy, Activity, Calendar, Download,
} from 'lucide-react';
import { exportTradesToCSV } from '@/lib/csvExport';
import { toast } from 'sonner';
import { Link, useNavigate } from 'react-router-dom';
import { useSubscription, PLAN_LIMITS } from '@/hooks/useSubscription';
import TopBar from '@/components/TopBar';
import StockLogo from '@/components/StockLogo';
import CryptoLogo from '@/components/CryptoLogo';
import TradeBottomSheet from '@/components/TradeBottomSheet';
import CryptoTradeBottomSheet from '@/components/CryptoTradeBottomSheet';
import SipSellInlineButton from '@/components/SipSellInlineButton';
import OpenOrders from '@/components/OpenOrders';
import CryptoOpenOrders from '@/components/CryptoOpenOrders';
import FnoPortfolioOrders from '@/components/fno/FnoPortfolioOrders';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { formatINR, formatCompactINR as formatCompact, formatCashINR } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import GlassPopup, { GlassButton } from '@/components/ui/glass-popup';
import { getMarketStatus } from '@/lib/tradingCalendar';
import { isMarketOpenNow, formatSipExecutionLabel, detectSipStockMarket } from '@/lib/sipSchedule';
import { AlertTriangle, Clock, Lock } from 'lucide-react';


export default function Portfolio() {
  const { user } = useAuth();
  const navigate = useNavigate();
  useActiveCurrency();
  const { positions, trades, watchlist, loadFromDB: loadStockDB, balance, initialBalance, limitOrders } = useTradingStore(useShallow((s) => ({ positions: s.positions, trades: s.trades, watchlist: s.watchlist, loadFromDB: s.loadFromDB, balance: s.balance, initialBalance: s.initialBalance, limitOrders: s.limitOrders })));
  const { positions: cryptoPositions, trades: cryptoTrades, loadFromDB: loadCryptoDB, usdToInr, limitOrders: cryptoLimitOrders } = useCryptoStore(useShallow((s) => ({ positions: s.positions, trades: s.trades, loadFromDB: s.loadFromDB, usdToInr: s.usdToInr, limitOrders: s.limitOrders })));
  const [lastUpdated, setLastUpdated] = useState<Date>(new Date());
  const [showAllTrades, setShowAllTrades] = useState(false);
  const { plan: subPlan } = useSubscription();
  const hasFullHistory = PLAN_LIMITS[subPlan]?.fullHistory ?? false;
  const [activeTab, setActiveTab] = useState<'positions' | 'sips'>('positions');
  const [sipView, setSipView] = useState<'value' | 'profit'>('value');
  const [stockTrade, setStockTrade] = useState<{ side: 'buy' | 'sell'; symbol: string; price: number } | null>(null);
  const [cryptoTrade, setCryptoTrade] = useState<{ side: 'buy' | 'sell'; pair: string; priceUsd: number; baseAsset: string } | null>(null);
  const { data: sipPlans } = useSipPlans();
  const { holdings: sipHoldings, totals: sipTotals } = useSipHoldingsLive();
  usePositionPriceRefresh();

  useEffect(() => {
    loadStockDB();
    loadCryptoDB();
  }, [user]);

  // Crypto prices now handled by usePositionPriceRefresh hook

  // Per-symbol reserved quantity from open SELL limit orders (incl. SL/TP legs).
  // We subtract these from the displayed position so a queued sell doesn't
  // appear in both "Open Orders" and active "Holdings".
  const reservedSellBySymbol = limitOrders.reduce<Record<string, number>>((acc, o) => {
    if (o.side !== 'sell') return acc;
    if (o.status !== 'pending' && o.status !== 'open') return acc;
    acc[o.symbol] = (acc[o.symbol] || 0) + (o.quantity || 0);
    return acc;
  }, {});
  const availablePositions = positions
    .map((p) => {
      const reserved = reservedSellBySymbol[p.symbol] || 0;
      return { ...p, displayQuantity: Math.max(0, p.quantity - reserved), reservedQuantity: reserved };
    })
    .filter((p) => p.displayQuantity > 0);

  // Calculations (use full quantity for invested/PnL — reserved shares still belong to the user).
  const stockInvested = positions.reduce((s, p) => s + p.entryPrice * p.quantity, 0);
  const stockCurrent = positions.reduce((s, p) => s + p.currentPrice * p.quantity, 0);
  const stockPnl = stockCurrent - stockInvested;

  const cryptoInvested = cryptoPositions.reduce((s, p) => s + p.entryPrice * p.quantity, 0);
  const cryptoCurrent = cryptoPositions.reduce((s, p) => s + p.currentPrice * p.quantity, 0);
  const cryptoPnl = cryptoCurrent - cryptoInvested;

  const realizedPnl = [...trades, ...cryptoTrades].reduce((s, t) => s + (t.pnl || 0), 0);
  // SIP holdings are tracked separately so they get included in total portfolio (the upstream-style).
  const sipCurrentValue = sipTotals.currentValue;
  const sipPnl = sipTotals.pnl;
  const totalInvested = stockInvested + cryptoInvested + sipTotals.invested;
  const totalPortfolio = stockCurrent + cryptoCurrent + sipCurrentValue;
  const totalPnl = totalPortfolio - totalInvested;
  const totalReturn = totalInvested > 0 ? (totalPnl / totalInvested) * 100 : 0;
  const availableCash = calculateAvailableCash(initialBalance, balance, [...trades, ...cryptoTrades], totalInvested);

  const executedTrades = trades.length + cryptoTrades.length;
  const openPositionsCount = positions.length + cryptoPositions.length;
  const pendingOrdersCount =
    limitOrders.filter((o) => o.status === 'pending' || o.status === 'open').length +
    cryptoLimitOrders.filter((o) => o.status === 'pending').length;
  const totalTrades = executedTrades + openPositionsCount + pendingOrdersCount;
  const winTrades = [...trades, ...cryptoTrades].filter(t => (t.pnl ?? 0) > 0).length;
  const loseTrades = [...trades, ...cryptoTrades].filter(t => (t.pnl ?? 0) < 0).length;
  const winRate = totalTrades > 0 ? ((winTrades / (winTrades + loseTrades || 1)) * 100) : 0;

  // Free plan: only the last 7 days of trades are viewable/exportable (same rule as TradeHistory).
  const historyCutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const allTradesSorted = [...trades.map(t => ({ ...t, market: 'Stock' })), ...cryptoTrades.map(t => ({ ...t, symbol: t.pair, market: 'Crypto' }))]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  const recentTrades = hasFullHistory ? allTradesSorted : allTradesSorted.filter(t => new Date(t.timestamp).getTime() >= historyCutoff);
  const lockedTrades = hasFullHistory ? [] : allTradesSorted.filter(t => new Date(t.timestamp).getTime() < historyCutoff);

  const visibleTrades = showAllTrades ? recentTrades : recentTrades.slice(0, 5);
  const hasOpenOrders = limitOrders.some((o) => o.status === 'pending' || o.status === 'open');
  const hasCryptoLimitOrders = cryptoLimitOrders.some((o) => o.status === 'pending');
  const hasPendingSipPlans = (sipPlans || []).some((p) => p.status === 'active');
  const hasHoldings = availablePositions.length > 0 || cryptoPositions.length > 0 || sipHoldings.length > 0 || hasOpenOrders || hasCryptoLimitOrders || hasPendingSipPlans;

  return (
    <DesktopLayout>
    <div className="flex flex-col h-[100dvh] overflow-hidden bg-background">
      <div className="md:hidden"><TopBar /></div>


      <div className="flex-1 overflow-y-auto pb-36">

        {/* ─── Hero: Total Portfolio ─── */}
        <div className="px-5 pt-6 pb-5">
          <p className="text-[11px] text-muted-foreground/60 font-medium tracking-wider uppercase mb-1">Holdings Value</p>
          <div className="flex items-baseline gap-3">
            <span className={`font-mono text-[32px] font-bold tracking-tight ${totalPnl >= 0 ? 'text-foreground' : 'text-loss'}`}>
              {formatCompact(totalPortfolio)}
            </span>
            <span className={`flex items-center gap-0.5 text-sm font-mono font-semibold ${totalReturn >= 0 ? 'text-gain' : 'text-loss'}`}>
              {totalReturn >= 0 ? <ArrowUpRight className="w-3.5 h-3.5" /> : <ArrowDownRight className="w-3.5 h-3.5" />}
              {totalReturn >= 0 ? '+' : ''}{totalReturn.toFixed(2)}%
            </span>
          </div>
          <p className="text-[10px] text-muted-foreground/50 font-mono mt-1">
            Updated {lastUpdated.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
          </p>
        </div>

        {/* ─── Key Metrics Row ─── */}
        <div className="px-4 pb-5" data-tour="portfolio-metrics">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {/* P&L */}
            <div className="rounded-2xl bg-card/80 p-3.5 space-y-1 border border-border/40">
              <p className="text-[9px] text-muted-foreground/50 font-medium uppercase tracking-wider">P&L</p>
              <p className={`font-mono text-base font-bold ${totalPnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                {totalPnl >= 0 ? '+' : ''}{formatCompact(totalPnl)}
              </p>
            </div>
            {/* Win Rate */}
            <div className="rounded-2xl bg-card/80 p-3.5 space-y-1 border border-border/40">
              <p className="text-[9px] text-muted-foreground/50 font-medium uppercase tracking-wider">Win Rate</p>
              <p className={`font-mono text-base font-bold ${winRate >= 50 ? 'text-gain' : totalTrades > 0 ? 'text-loss' : 'text-muted-foreground'}`}>
                {totalTrades > 0 ? `${winRate.toFixed(0)}%` : '—'}
              </p>
              {totalTrades > 0 && (
                <p className="text-[9px] text-muted-foreground/40 font-mono">{winTrades}W · {loseTrades}L</p>
              )}
            </div>
            {/* Available Cash */}
            <div className="rounded-2xl bg-card/80 p-3.5 space-y-1 border border-border/40">
              <p className="text-[9px] text-muted-foreground/50 font-medium uppercase tracking-wider leading-tight">Cash available</p>
              <p className="font-mono text-base font-bold text-foreground">
                {formatCashINR(availableCash)}
              </p>
            </div>
            {/* Invested */}
            <div className="rounded-2xl bg-card/80 p-3.5 space-y-1 border border-border/40">
              <p className="text-[9px] text-muted-foreground/50 font-medium uppercase tracking-wider">Invested</p>
              <p className="font-mono text-base font-bold text-foreground">
                {formatCompact(totalInvested)}
              </p>
            </div>
          </div>
        </div>

        <div className="px-4 min-w-0"><BannerAdSlot placement="portfolio_holdings" /></div>

        <div className="px-4 pb-5">
          <div className="space-y-2">
            {[
              { title: 'Portfolio Performance', subtitle: 'All holdings, graph and insights', path: '/portfolio/performance', icon: BarChart3 },
            ].map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => navigate(item.path)}
                className="flex min-h-14 w-full items-center justify-between rounded-2xl border border-border/70 bg-card/80 px-4 text-left active:scale-[0.98] transition-transform"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-2xl bg-primary/10">
                    <item.icon className="h-5 w-5 text-primary" />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-black text-foreground">{item.title}</span>
                    <span className="block truncate text-[10px] font-semibold text-muted-foreground/60">{item.subtitle}</span>
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground/50" />
              </button>
            ))}
          </div>
        </div>

        {/* ─── Tab Toggle ─── */}
          <div className="px-4 pb-3 space-y-2">
          <div className="flex gap-1 bg-card/75 rounded-xl p-1 border border-border/50 backdrop-blur-md">
            <button
              onClick={() => setActiveTab('positions')}
              className={`flex-1 py-2.5 rounded-lg text-xs font-semibold transition-all ${
               activeTab === 'positions'
                  ? 'bg-primary/15 text-primary ring-1 ring-primary/25'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Positions
            </button>
            <button
              onClick={() => setActiveTab('sips')}
              className={`flex-1 py-2.5 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                activeTab === 'sips'
                  ? 'bg-primary/15 text-primary ring-1 ring-primary/25'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Calendar className="w-3 h-3" />
              SIPs
              {sipPlans && sipPlans.length > 0 && (
                <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-mono ${
                   activeTab === 'sips' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
                }`}>
                  {sipPlans.filter(p => p.status === 'active').length}
                </span>
              )}
            </button>
          </div>
        </div>

        {activeTab === 'positions' && hasHoldings && (
          <div className="px-4 pb-5 space-y-3">
            {/* Open / Queued Orders — shown before holdings so users always see
                pending limit + queued (after-hours / weekend / holiday) orders
                without having to scroll into a stock page. */}
            {hasOpenOrders && (
              <div>
                <OpenOrders />
              </div>
            )}

            {cryptoLimitOrders.some((o) => o.status === 'pending') && (
              <CryptoOpenOrders />
            )}

            {/* F&O queued activity — AMO (parked for next open), GTT (triggers
                waiting for price). Lives here so users see every parked /
                trigger-waiting order in one place, like ZeroStake's portfolio. */}
            <FnoPortfolioOrders />



            {/* Stock Holdings — quantities reserved by open SELL limit orders
                are subtracted; fully-reserved positions are hidden so the same
                shares never appear in both "Open Orders" and active holdings. */}
            {availablePositions.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-2 px-1">
                  <div className="flex items-center gap-1.5">
                    <BarChart3 className="w-3.5 h-3.5 text-primary/60" />
                    <span className="text-[11px] text-muted-foreground/70 font-semibold uppercase tracking-wider">Stocks</span>
                  </div>
                  <span className={`text-[11px] font-mono font-semibold ${stockPnl >= 0 ? 'text-gain/80' : 'text-loss/80'}`}>
                    {stockPnl >= 0 ? '+' : ''}{formatCompact(stockPnl)}
                  </span>
                </div>
                <div className="rounded-2xl bg-card/75 overflow-hidden divide-y divide-border/50 border border-border/30">
                  {availablePositions.map(pos => {
                    const displayQty = pos.displayQuantity;
                    const reserved = pos.reservedQuantity;
                    const pnl = (pos.currentPrice - pos.entryPrice) * displayQty;
                    const pnlPct = ((pos.currentPrice - pos.entryPrice) / pos.entryPrice) * 100;
                    const pnlPerUnit = pos.currentPrice - pos.entryPrice;
                    return (
                      <div
                        key={pos.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => navigate(`/stock/${encodeURIComponent(pos.symbol)}`, { state: { focus: 'fundamentals' } })}
                        onKeyDown={(event) => event.key === 'Enter' && navigate(`/stock/${encodeURIComponent(pos.symbol)}`, { state: { focus: 'fundamentals' } })}
                        className="cursor-pointer px-4 py-3.5 transition-colors active:bg-card/70 touch-manipulation select-none"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <StockLogo symbol={pos.symbol} name={pos.symbol} size="sm" />
                            <div className="min-w-0">
                              <p className="font-mono text-[13px] font-semibold text-foreground/90 flex items-center gap-1.5">
                                {displayStockSymbol(pos.symbol)}
                                {/* Live-price source badge (ZS parity).
                                    Groww = primary, Yahoo = fallback, —
                                    = neither reachable. */}
                                {pos.priceSource && pos.priceSource !== 'unavailable' && (
                                  <span className={`inline-block rounded-full border px-1.5 py-0.5 text-[8px] font-semibold tracking-wider leading-none ${
                                    pos.priceSource === 'groww-upstream'
                                      ? 'border-primary/40 bg-primary/10 text-primary'
                                      : 'border-warning/40 bg-warning/10 text-warning'
                                  }`} title={`Price feed: ${pos.priceSource === 'groww-upstream' ? 'Groww (primary)' : 'Yahoo Finance (fallback)'}`}>
                                    {pos.priceSource === 'groww-upstream' ? 'G' : 'Y'}
                                  </span>
                                )}
                              </p>
                              <p className="text-[10px] text-muted-foreground/40 mt-0.5 font-mono">
                                Qty {displayQty} · Entry {formatINR(pos.entryPrice)} · {pnlPerUnit >= 0 ? '+' : ''}{formatINR(pnlPerUnit)} / share
                              </p>
                            </div>
                          </div>
                          <div className="text-right">
                            <p className={`font-mono text-[13px] font-bold ${pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                              {pnl >= 0 ? '+' : ''}{formatCompact(pnl)}
                            </p>
                            <p className={`text-[10px] font-mono ${pnlPct >= 0 ? 'text-gain/60' : 'text-loss/60'}`}>
                              {pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(2)}%
                            </p>
                          </div>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setStockTrade({ side: 'buy', symbol: pos.symbol, price: pos.currentPrice }); }} className="min-h-11 rounded-xl bg-gain/10 py-2 text-[11px] font-bold text-gain active:scale-95 transition-transform">Buy more</button>
                          <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setStockTrade({ side: 'sell', symbol: pos.symbol, price: pos.currentPrice }); }} className="min-h-11 rounded-xl bg-loss/10 py-2 text-[11px] font-bold text-loss active:scale-95 transition-transform">Sell</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}


            {/* SIP Stock Holdings */}
            {sipHoldings.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-2 px-1">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-primary/60" />
                    <span className="text-[11px] text-muted-foreground/70 font-semibold uppercase tracking-wider">SIP Holdings</span>
                  </div>
                  <span className={`text-[11px] font-mono font-semibold ${sipPnl >= 0 ? 'text-gain/80' : 'text-loss/80'}`}>
                    {sipPnl >= 0 ? '+' : ''}{formatCompact(sipPnl)}
                  </span>
                </div>
                <div className="rounded-2xl bg-card/75 overflow-hidden divide-y divide-border/50 border border-border/30">
                  {sipHoldings.map(holding => {
                    const hasUnits = holding.total_qty > 0;
                    return (
                      <div
                        key={holding.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => navigate(`/stock/${encodeURIComponent(holding.symbol)}`, { state: { focus: 'fundamentals' } })}
                        onKeyDown={(event) => event.key === 'Enter' && navigate(`/stock/${encodeURIComponent(holding.symbol)}`, { state: { focus: 'fundamentals' } })}
                        className="cursor-pointer px-4 py-3.5 transition-colors active:bg-card/70 touch-manipulation select-none"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <StockLogo symbol={holding.symbol} name={holding.symbol} size="sm" />
                            <div className="min-w-0">
                              <p className="font-mono text-[13px] font-semibold text-foreground/90">{displayStockSymbol(holding.symbol)}</p>
                              <p className="text-[10px] text-muted-foreground/40 mt-0.5 font-mono">
                                {holding.total_qty.toFixed(4)} units · Avg {formatINR(holding.avg_price)}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="text-right">
                              <p className={`font-mono text-[13px] font-bold ${holding.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                                {holding.pnl >= 0 ? '+' : ''}{formatCompact(holding.pnl)}
                              </p>
                              <p className={`text-[10px] font-mono ${holding.pnlPct >= 0 ? 'text-gain/60' : 'text-loss/60'}`}>
                                {holding.pnlPct >= 0 ? '+' : ''}{holding.pnlPct.toFixed(2)}%
                              </p>
                            </div>
                          </div>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={(e) => { e.preventDefault(); e.stopPropagation(); navigate('/sip'); }}
                            className="min-h-11 rounded-xl bg-gain/10 py-2 text-[11px] font-bold text-gain active:scale-95 transition-transform"
                          >
                            Buy more
                          </button>
                          <SipSellInlineButton
                            holdingId={holding.id}
                            quantity={holding.total_qty}
                            price={holding.currentPrice}
                            hasUnits={hasUnits}
                            symbol={holding.symbol}
                            assetType={holding.asset_type as "stock" | "crypto"}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Pending SIP plans (no holdings yet) — mirrors the SIPs tab so
                users always see brand-new / extra SIPs on the Positions tab too. */}
            {(() => {
              const usedPlanIds = new Set(
                sipHoldings
                  .map(h => sipPlans?.find(p => p.symbol === h.symbol && p.asset_type === h.asset_type && p.status === 'active')?.id)
                  .filter(Boolean) as string[]
              );
              const pendingPlans = (sipPlans || []).filter(p => p.status === 'active' && !usedPlanIds.has(p.id));
              if (pendingPlans.length === 0) return null;
              return (
                <div>
                  <div className="flex items-center justify-between mb-2 px-1">
                    <div className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-primary/60" />
                      <span className="text-[11px] text-muted-foreground/70 font-semibold uppercase tracking-wider">Pending SIPs</span>
                    </div>
                    <span className="text-[10px] text-muted-foreground/40 font-mono">{pendingPlans.length} queued</span>
                  </div>
                  <div className="rounded-2xl bg-card/75 overflow-hidden divide-y divide-border/50 border border-border/30">
                    {pendingPlans.map(plan => {
                      const nextRunLabel = plan.next_run_at ? (() => {
                        const region = plan.asset_type === 'crypto'
                          ? 'CRYPTO'
                          : detectSipStockMarket(plan.symbol, undefined, plan.strategy?.includes('market:US') ? 'US' : 'IN');
                        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
                        return formatSipExecutionLabel(new Date(plan.next_run_at), region, tz, { includeUserTime: false, primaryZone: 'user' });
                      })() : 'Scheduling…';
                      return (
                        <div
                          key={plan.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => navigate('/sip')}
                          className="cursor-pointer px-4 py-3.5 transition-colors active:bg-card/70 touch-manipulation select-none"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                              {plan.asset_type === 'crypto'
                                ? <CryptoLogo baseAsset={plan.symbol.replace('USDT', '')} size={32} />
                                : <StockLogo symbol={plan.symbol} name={plan.symbol} size="sm" />}
                              <div className="min-w-0">
                                <p className="font-mono text-[13px] font-semibold text-foreground/90">{displayStockSymbol(plan.symbol)}</p>
                                <p className="text-[10px] text-muted-foreground/40 mt-0.5 font-mono">
                                  ₹{plan.monthly_budget.toLocaleString('en-IN')}/mo
                                </p>
                                <p className="text-[10px] text-primary/70 mt-0.5 font-mono">Next: {nextRunLabel}</p>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="font-mono text-[12px] font-semibold text-primary/80">Queued</p>
                              <p className="text-[10px] text-muted-foreground/40 font-mono">No buys yet</p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* Crypto Holdings */}
            {cryptoPositions.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-2 px-1">
                  <div className="flex items-center gap-1.5">
                    <Bitcoin className="w-3.5 h-3.5 text-warning/60" />
                    <span className="text-[11px] text-muted-foreground/70 font-semibold uppercase tracking-wider">Crypto</span>
                  </div>
                  <span className={`text-[11px] font-mono font-semibold ${cryptoPnl >= 0 ? 'text-gain/80' : 'text-loss/80'}`}>
                    {cryptoPnl >= 0 ? '+' : ''}{formatCompact(cryptoPnl)}
                  </span>
                </div>
                <div className="rounded-2xl bg-card/75 overflow-hidden divide-y divide-border/50 border border-border/30">
                  {cryptoPositions.map(pos => {
                    const pnl = (pos.currentPrice - pos.entryPrice) * pos.quantity;
                    const pnlPct = ((pos.currentPrice - pos.entryPrice) / pos.entryPrice) * 100;
                    const pnlPerUnit = pos.currentPrice - pos.entryPrice;
                    return (
                      <div
                        key={pos.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => navigate(`/crypto/${encodeURIComponent(pos.pair)}`, { state: { focus: 'fundamentals' } })}
                        onKeyDown={(event) => event.key === 'Enter' && navigate(`/crypto/${encodeURIComponent(pos.pair)}`, { state: { focus: 'fundamentals' } })}
                        className="cursor-pointer px-4 py-3.5 transition-colors active:bg-card/70 touch-manipulation select-none"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <CryptoLogo baseAsset={pos.pair.replace('USDT', '')} size={32} />
                            <div className="min-w-0">
                              <p className="font-mono text-[13px] font-semibold text-foreground/90">{pos.pair}</p>
                              <p className="text-[10px] text-muted-foreground/40 mt-0.5 font-mono">
                                Qty {pos.quantity} · Entry {formatINR(pos.entryPrice)} · {pnlPerUnit >= 0 ? '+' : ''}{formatINR(pnlPerUnit)} / unit
                              </p>
                            </div>
                          </div>
                          <div className="text-right">
                            <p className={`font-mono text-[13px] font-bold ${pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                              {pnl >= 0 ? '+' : ''}{formatCompact(pnl)}
                            </p>
                            <p className={`text-[10px] font-mono ${pnlPct >= 0 ? 'text-gain/60' : 'text-loss/60'}`}>
                              {pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(2)}%
                            </p>
                          </div>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setCryptoTrade({ side: 'buy', pair: pos.pair, priceUsd: cryptoStoredPriceToUsd(pos.currentPrice, pos.displayCurrency, usdToInr), baseAsset: pos.pair.replace('USDT', '') }); }} className="min-h-11 rounded-xl bg-gain/10 py-2 text-[11px] font-bold text-gain active:scale-95 transition-transform">Buy more</button>
                          <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); setCryptoTrade({ side: 'sell', pair: pos.pair, priceUsd: cryptoStoredPriceToUsd(pos.currentPrice, pos.displayCurrency, usdToInr), baseAsset: pos.pair.replace('USDT', '') }); }} className="min-h-11 rounded-xl bg-loss/10 py-2 text-[11px] font-bold text-loss active:scale-95 transition-transform">Sell</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ─── SIPs Tab ─── */}
        {activeTab === 'sips' && (
          <div className="px-4 pb-5 space-y-3">
            {(sipHoldings.length > 0 || (sipPlans && sipPlans.filter(p => p.status === 'active').length > 0)) ? (
              <>
                {/* SIP totals + value/profit toggle */}
                <div className="rounded-2xl bg-card/80 p-4 space-y-3 border border-border/40">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-muted-foreground/50 font-semibold">SIP Portfolio</p>
                      <p className="font-mono text-xl font-bold text-foreground mt-0.5">{formatCompact(sipTotals.currentValue)}</p>
                      <p className={`text-[11px] font-mono font-semibold mt-0.5 ${sipTotals.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                        {sipTotals.pnl >= 0 ? '+' : ''}{formatCompact(sipTotals.pnl)}
                        {sipTotals.invested > 0 && (
                          <span className="ml-1 opacity-70">
                            ({sipTotals.pnl >= 0 ? '+' : ''}{((sipTotals.pnl / sipTotals.invested) * 100).toFixed(2)}%)
                          </span>
                        )}
                      </p>
                    </div>
                    <Link to="/sip" className="text-[10px] text-primary/80 font-medium px-2 py-1 rounded-lg bg-primary/10">Manage</Link>
                  </div>
                  <div className="flex gap-1 bg-card/75 rounded-xl p-1 border border-border/50 backdrop-blur-md">
                    <button
                      onClick={() => setSipView('value')}
                      className={`flex-1 py-1.5 rounded-lg text-[10px] font-semibold transition-all ${
                       sipView === 'value'
                          ? 'bg-primary/15 text-primary ring-1 ring-primary/25'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Units & Value
                    </button>
                    <button
                      onClick={() => setSipView('profit')}
                      className={`flex-1 py-1.5 rounded-lg text-[10px] font-semibold transition-all ${
                        sipView === 'profit'
                          ? 'bg-primary/15 text-primary ring-1 ring-primary/25'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Profit / Loss
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between mb-1 px-1 pt-1">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-primary/60" />
                    <span className="text-[11px] text-muted-foreground/70 font-semibold uppercase tracking-wider">SIP Holdings</span>
                  </div>
                </div>
                <div className="rounded-2xl bg-card/75 overflow-hidden divide-y divide-border/50 border border-border/30">
                  {sipHoldings.map(holding => {
                    const plan = sipPlans?.find(p => p.symbol === holding.symbol && p.asset_type === holding.asset_type && p.status === 'active');
                    const hasUnits = holding.total_qty > 0;
                    const nextRunLabel = plan?.next_run_at ? (() => {
                      const region = plan.asset_type === 'crypto'
                        ? 'CRYPTO'
                        : detectSipStockMarket(plan.symbol, undefined, plan.strategy?.includes('market:US') ? 'US' : 'IN');
                      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
                      return formatSipExecutionLabel(new Date(plan.next_run_at), region, tz, { includeUserTime: false, primaryZone: 'user' });
                    })() : null;
                    return (
                      <div key={holding.id} className="px-4 py-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="font-mono text-[13px] font-semibold text-foreground/90">{displayStockSymbol(holding.symbol)}</p>
                            <p className="text-[10px] text-muted-foreground/40 mt-0.5">
                              {plan ? `₹${plan.monthly_budget.toLocaleString('en-IN')}/mo` : 'Plan ended'}
                              {hasUnits && ` · ${holding.total_qty.toFixed(4)} units`}
                            </p>
                            {nextRunLabel && (
                              <p className="text-[10px] text-primary/70 mt-0.5 font-mono">Next: {nextRunLabel}</p>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            {!hasUnits ? (
                              <>
                                <p className="font-mono text-[13px] font-bold text-muted-foreground/60">₹0</p>
                                <p className="text-[10px] text-muted-foreground/40 font-mono">No buys yet</p>
                              </>
                            ) : sipView === 'value' ? (
                              <>
                                <p className="font-mono text-[13px] font-bold text-foreground">{formatCompact(holding.currentValue)}</p>
                                <p className="text-[10px] text-muted-foreground/40 font-mono">
                                  Invested {formatCompact(holding.total_invested)}
                                </p>
                              </>
                            ) : (
                              <>
                                <p className={`font-mono text-[13px] font-bold ${holding.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                                  {holding.pnl >= 0 ? '+' : ''}{formatCompact(holding.pnl)}
                                  <span className={`ml-1 text-[10px] font-mono ${holding.pnlPct >= 0 ? 'text-gain/60' : 'text-loss/60'}`}>
                                    ({holding.pnlPct >= 0 ? '+' : ''}{holding.pnlPct.toFixed(2)}%)
                                  </span>
                                </p>
                                <p className="text-[10px] text-muted-foreground/40 font-mono">
                                  Value {formatCompact(holding.currentValue)}
                                </p>
                              </>
                            )}

                          </div>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (holding.asset_type === 'crypto') {
                                const pair = holding.symbol.endsWith('USDT') ? holding.symbol : holding.symbol + 'USDT';
                                const baseAsset = pair.replace('USDT', '');
                                setCryptoTrade({ side: 'buy', pair, priceUsd: usdToInr > 0 ? holding.currentPrice / usdToInr : 0, baseAsset });
                              } else {
                                setStockTrade({ side: 'buy', symbol: holding.symbol, price: holding.currentPrice });
                              }
                            }}
                            className="min-h-10 rounded-xl bg-gain/10 py-2 text-[11px] font-bold text-gain active:scale-95 transition-transform"
                          >
                            Buy more
                          </button>
                          <SipSellInlineButton
                            holdingId={holding.id}
                            quantity={holding.total_qty}
                            price={holding.currentPrice}
                            hasUnits={hasUnits}
                            symbol={holding.symbol}
                            assetType={holding.asset_type as "stock" | "crypto"}
                          />
                        </div>
                      </div>
                    );
                  })}
                  {/* Active plans not already attached to a rendered holding row
                      (covers brand-new SIPs with no fills yet AND additional
                      SIPs on a symbol that already has another plan+holding). */}
                  {(() => {
                    const usedPlanIds = new Set(
                      sipHoldings
                        .map(h => sipPlans?.find(p => p.symbol === h.symbol && p.asset_type === h.asset_type && p.status === 'active')?.id)
                        .filter(Boolean) as string[]
                    );
                    return sipPlans?.filter(p => p.status === 'active' && !usedPlanIds.has(p.id));
                  })()?.map(plan => {
                    const nextRunLabel = plan.next_run_at ? (() => {
                      const region = plan.asset_type === 'crypto'
                        ? 'CRYPTO'
                        : detectSipStockMarket(plan.symbol, undefined, plan.strategy?.includes('market:US') ? 'US' : 'IN');
                      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
                      return formatSipExecutionLabel(new Date(plan.next_run_at), region, tz, { includeUserTime: false, primaryZone: 'user' });
                    })() : 'Scheduling…';
                    return (
                      <div key={plan.id} className="px-4 py-3.5">
                        <div className="flex items-center justify-between">
                          <div className="min-w-0 flex-1">
                            <p className="font-mono text-[13px] font-semibold text-foreground/90">{displayStockSymbol(plan.symbol)}</p>
                            <p className="text-[10px] text-muted-foreground/40 mt-0.5">
                              ₹{plan.monthly_budget.toLocaleString('en-IN')}/mo
                            </p>
                            <p className="text-[10px] text-primary/70 mt-0.5 font-mono">Next: {nextRunLabel}</p>
                          </div>
                          <div className="text-right">
                            <p className="font-mono text-[13px] font-bold text-muted-foreground/60">₹0</p>
                            <p className="text-[10px] text-muted-foreground/40 font-mono">No buys yet</p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="rounded-2xl bg-card/60 p-8 text-center space-y-3 border border-border/30">
                <Calendar className="w-10 h-10 text-muted-foreground/15 mx-auto" />
                <p className="text-sm font-semibold text-foreground/70">No active SIPs</p>
                <p className="text-[11px] text-muted-foreground/40">Start a SIP to automate your investments</p>
                <Link to="/sip" className="inline-block px-5 py-2.5 text-xs bg-primary/90 text-primary-foreground rounded-xl font-semibold active:scale-95 transition-transform">
                  Create SIP
                </Link>
              </div>
            )}
          </div>
        )}

        {/* ─── Recent Trades ─── */}
        {activeTab === 'positions' && (recentTrades.length > 0 || lockedTrades.length > 0) && (
          <div className="px-4 pb-5">
            <div className="flex items-center justify-between mb-2 px-1">
              <div className="flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-muted-foreground/40" />
                <span className="text-[11px] text-muted-foreground/70 font-semibold uppercase tracking-wider">Recent Trades</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={async () => {
                    try {
                      await exportTradesToCSV(recentTrades as any, 'portfolio_trades.csv');
                      toast.success('CSV saved to Documents folder', { description: 'portfolio_trades.csv' });
                    } catch (err: any) {
                      toast.error('CSV export failed', { description: err?.message || 'Unknown error' });
                    }
                  }}
                  className="inline-flex items-center gap-1 text-[10px] text-primary hover:text-primary/80 px-2.5 py-1 rounded-lg hover:bg-primary/10 transition-colors font-medium"
                >
                  <Download className="w-3 h-3" /> CSV
                </button>
                <span className="text-[10px] text-muted-foreground/40 font-mono">
                  {executedTrades} filled
                  {(openPositionsCount + pendingOrdersCount) > 0 && (
                    <> · {openPositionsCount} open · {pendingOrdersCount} queued</>
                  )}
                </span>
              </div>
            </div>
            {recentTrades.length > 0 && (
            <div className="rounded-2xl bg-card/75 overflow-hidden divide-y divide-border/40 border border-border/30">
              {visibleTrades.map(t => {
                const isCryptoTrade = t.market === 'Crypto';
                const tradeBaseAsset = isCryptoTrade ? t.symbol.replace('USDT', '') : t.symbol;
                return (
                <div
                  key={t.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => navigate(isCryptoTrade ? `/crypto/${encodeURIComponent(t.symbol)}` : `/stock/${encodeURIComponent(t.symbol)}`)}
                  onKeyDown={(e) => { if (e.key === 'Enter') navigate(isCryptoTrade ? `/crypto/${encodeURIComponent(t.symbol)}` : `/stock/${encodeURIComponent(t.symbol)}`); }}
                  className="flex items-center justify-between gap-3 px-4 py-3 active:bg-card/60 transition-colors cursor-pointer"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    {isCryptoTrade ? <CryptoLogo baseAsset={tradeBaseAsset} size={32} /> : <StockLogo symbol={t.symbol} name={t.symbol} size="sm" />}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[12px] font-semibold text-foreground/85">{isCryptoTrade ? t.symbol : displayStockSymbol(t.symbol)}</span>
                        <span className={`text-[8px] px-1.5 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                          t.side === 'buy' ? 'bg-gain/10 text-gain/80' : 'bg-loss/10 text-loss/80'
                        }`}>
                          {t.side === 'buy' ? 'Buy' : 'Sell'}
                        </span>
                      </div>
                      <p className="text-[9px] text-muted-foreground/35 mt-0.5 font-mono">
                        {new Date(t.timestamp).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[12px] font-mono font-medium text-foreground/70">{formatCompact(t.total)}</p>
                    {t.pnl !== undefined && t.pnl !== null && (
                      <p className={`text-[10px] font-mono font-semibold ${t.pnl >= 0 ? 'text-gain' : 'text-loss'}`}>
                        {t.pnl >= 0 ? '+' : ''}{formatINR(Math.abs(t.pnl))}
                      </p>
                    )}
                  </div>
                </div>
              );
              })}
            </div>
            )}
            {lockedTrades.length > 0 && (
              <div className={`rounded-2xl bg-card/75 overflow-hidden divide-y divide-border/40 border border-border/30 relative ${recentTrades.length > 0 ? 'mt-2' : ''}`}>
                {lockedTrades.slice(0, 3).map(t => (
                  <div key={t.id} className="flex items-center justify-between gap-3 px-4 py-3 select-none" aria-hidden>
                    <div className="min-w-0 flex-1 blur-[5px] opacity-50">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[12px] font-semibold text-foreground/85">{t.market === 'Crypto' ? t.symbol : displayStockSymbol(t.symbol)}</span>
                        <span className="text-[8px] px-1.5 py-0.5 rounded-full font-bold uppercase tracking-wider bg-muted/40 text-muted-foreground/60">
                          {t.side === 'buy' ? 'Buy' : 'Sell'}
                        </span>
                      </div>
                      <p className="text-[9px] text-muted-foreground/35 mt-0.5 font-mono">
                        {new Date(t.timestamp).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })}
                      </p>
                    </div>
                    <p className="text-[12px] font-mono font-medium text-foreground/70 blur-[5px] opacity-50">{formatCompact(t.total)}</p>
                  </div>
                ))}
                <Link
                  to="/credits"
                  className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-background/40 backdrop-blur-[1px]"
                >
                  <span className="flex items-center gap-1.5 text-[11px] font-bold text-warning">
                    <Lock className="w-3.5 h-3.5" />
                    {lockedTrades.length} older trades locked
                  </span>
                  <span className="text-[10px] text-muted-foreground/70">Upgrade to view full history</span>
                </Link>
              </div>
            )}
            {recentTrades.length > 5 && (
              <button
                onClick={() => setShowAllTrades(!showAllTrades)}
                className="w-full mt-2 py-2 text-[11px] text-primary/70 font-medium flex items-center justify-center gap-1 active:scale-[0.98]"
              >
                {showAllTrades ? 'Show Less' : `View All ${recentTrades.length} Trades`}
                <ChevronRight className={`w-3 h-3 transition-transform ${showAllTrades ? 'rotate-90' : ''}`} />
              </button>
            )}
          </div>
        )}

        {/* Empty state */}
        {activeTab === 'positions' && !hasHoldings && recentTrades.length === 0 && lockedTrades.length === 0 && (
          <div className="mx-4 mt-4 rounded-2xl bg-card/60 p-8 text-center space-y-4 border border-border/30">
            <Target className="w-14 h-14 text-muted-foreground/15 mx-auto" />
            <div>
              <p className="text-sm font-semibold text-foreground/80">Start Your Trading Journey</p>
              <p className="text-[11px] text-muted-foreground/40 mt-1.5 leading-relaxed">
                Practice with ₹1,00,00,000 virtual cash — zero risk
              </p>
            </div>
            <div className="flex items-center justify-center gap-3 pt-1">
              <Link to="/" className="px-5 py-2.5 text-xs bg-primary/90 text-primary-foreground rounded-xl font-semibold active:scale-95 transition-transform">
                Trade Stocks
              </Link>
              <Link to="/crypto" className="px-5 py-2.5 text-xs bg-warning/10 text-warning/80 rounded-xl font-semibold active:scale-95 transition-transform">
                Trade Crypto
              </Link>
            </div>
          </div>
        )}
      </div>
      <TradeBottomSheet
        open={!!stockTrade}
        onClose={() => setStockTrade(null)}
        side={stockTrade?.side || 'buy'}
        symbol={stockTrade?.symbol || ''}
        price={stockTrade?.price || 0}
        stockName={stockTrade?.symbol || ''}
      />
      <CryptoTradeBottomSheet
        open={!!cryptoTrade}
        onClose={() => setCryptoTrade(null)}
        side={cryptoTrade?.side || 'buy'}
        pair={cryptoTrade?.pair || ''}
        priceUsd={cryptoTrade?.priceUsd || 0}
        cryptoName={cryptoTrade?.baseAsset || ''}
        baseAsset={cryptoTrade?.baseAsset || ''}
      />
    </div>
    </DesktopLayout>
  );
}

function SipSellButton({ holdingId, quantity, price, hasUnits }: { holdingId: string; quantity: number; price: number; hasUnits: boolean }) {
  const sellSipUnits = useSellSipUnits();
  const [confirming, setConfirming] = useState(false);

  if (!hasUnits) return null;

  if (confirming) {
    return (
      <div className="flex items-center gap-1">
        <button
          onClick={() => { sellSipUnits.mutate({ holdingId, quantity, price }); setConfirming(false); }}
          disabled={sellSipUnits.isPending}
          className="px-2 py-1 rounded-lg bg-loss/15 text-[9px] font-bold text-loss active:scale-90 transition-all"
        >
          {sellSipUnits.isPending ? 'Selling…' : 'Confirm'}
        </button>
        <button
          onClick={() => setConfirming(false)}
          className="px-2 py-1 rounded-lg bg-muted/30 text-[9px] font-bold text-muted-foreground active:scale-90 transition-all"
        >
          Cancel
        </button>
      </div>
    );
  }

  return (
    <button
      onClick={() => setConfirming(true)}
      className="px-2.5 py-1.5 rounded-lg bg-loss/10 hover:bg-loss/20 active:scale-90 transition-all duration-150 text-[10px] font-bold text-loss/80"
    >
      Sell
    </button>
  );
}

// SipSellInlineButton moved to src/components/SipSellInlineButton.tsx so the
// SIP-sell popup can be reused on detail pages (it was previously routed
// through TradeBottomSheet, which showed raw USD prices and "no shares to sell").

