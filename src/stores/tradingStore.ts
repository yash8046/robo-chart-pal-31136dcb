import { create } from 'zustand';
import { paperTrade, PaperTradeError } from '@/lib/paperTradeApi';
import { persist } from 'zustand/middleware';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { lookupYahooSymbols } from '@/lib/symbolDirectory';
import { loadCanonicalName, resolveDisplayName, firstNameOf } from '@/lib/displayName';
import { getUsdToInrRate, subscribeToRate, formatAccountPriceFromInr, formatInCurrency, getCachedUsdToInrRate } from '@/lib/exchangeRate';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { assertFreshStockQuote, isStockMarketOpen, isLikelyMarketHoliday, lastKnownStockPrice, logTradePrice, getMarketSession } from '@/lib/tradePriceSafety';
import { displayStockSymbol } from '@/lib/displaySymbols';
import { isFeatureEnabled } from '@/lib/featureFlags';
import { calculateCharges, calculateRealizedPnL, setExitChargeUsdInr, type ChargeMarket } from '@/lib/tradingCharges';
import { isGuestMode, requireAuth } from '@/lib/guestMode';
import { isLocalOnlyPlan } from '@/lib/localDb/storeAdapter';
import {
  ensureLocalBalance,
  listLocalPositions,
  listLocalTrades,
  placeLocalMarketBuy,
  placeLocalMarketSell,
  currentUserId as localUserId,
} from '@/lib/localDb/tradingRepo';
import { GUEST_USER_ID } from '@/lib/localDb/schema';

// Notifications/toasts: format amounts in the user's account currency
// (₹ for India accounts, $ for global accounts) instead of always ₹.
const formatINR = (v: number) => formatAccountPriceFromInr(v, { decimals: 2 });
// H1 fix: format a value in an EXPLICIT currency for notifications tied to an
// order placed in a specific currency. Pass the order's `priceCurrency` snapshot
// so the alert always shows the same currency the user saw at placement.
const formatOrderPrice = (inrVal: number, priceCurrency?: 'INR' | 'USD', fxAtPlacement?: number | null) => {
  if (priceCurrency === 'USD' && fxAtPlacement && fxAtPlacement > 0) {
    return formatInCurrency(inrVal / fxAtPlacement, 'USD', { decimals: 2 });
  }
  if (priceCurrency === 'INR') {
    return formatInCurrency(inrVal, 'INR', { decimals: 2 });
  }
  return formatINR(inrVal);
};


async function getFirstName(): Promise<string> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return 'there';
    await loadCanonicalName(user);
    return firstNameOf(resolveDisplayName(user), 'there');
  } catch {
    return 'there';
  }
}

async function sendPush(args: {
  title: string;
  body: string;
  category: string;
  data: Record<string, string>;
}) {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user?.id) return;
    await supabase.functions.invoke('send-push', {
      body: {
        user_ids: [user.id],
        title: args.title,
        body: args.body,
        category: args.category,
        ignore_daily_cap: true,
        data: args.data,
      },
    });
  } catch (e) {
    console.warn('[push] notify failed', e);
  }
}

async function notifyLimitPlaced(args: {
  symbol: string; stockName?: string; side: 'buy' | 'sell';
  quantity: number; limitPrice: number; orderId: string;
}) {
  const { symbol, stockName, side, quantity, limitPrice, orderId } = args;
  const name = await getFirstName();
  const ticker = displayStockSymbol(symbol);
  const sideLabel = side === 'sell' ? 'Sell' : 'Buy';
  const title = `Hi ${name}, limit ${side === 'sell' ? 'sell' : 'buy'} placed: ${ticker}`;
  const body = `${quantity} ${stockName ? `${stockName} ` : ''}${sideLabel} @ ${formatINR(limitPrice)} — waiting for trigger`;
  await sendPush({
    title, body, category: 'price_alert',
    data: {
      type: 'limit_order_placed', symbol, side,
      quantity: String(quantity), limit_price: String(limitPrice),
      dedupe_key: `limit_placed:${orderId}`,
      url: `/#/stocks/${encodeURIComponent(symbol)}`,
    },
  });
}

async function notifyLimitCancelled(args: {
  symbol: string; side: 'buy' | 'sell'; quantity: number;
  limitPrice: number; orderId: string; reason: string; toastMsg?: string;
}) {
  const { symbol, side, quantity, limitPrice, orderId, reason, toastMsg } = args;
  const name = await getFirstName();
  const ticker = displayStockSymbol(symbol);
  const sideLabel = side === 'sell' ? 'Sell' : 'Buy';
  const title = `Hi ${name}, limit order cancelled: ${ticker}`;
  const body = `${toastMsg || 'Your limit order was cancelled'} · ${quantity} ${sideLabel} @ ${formatINR(limitPrice)}`;
  await sendPush({
    title, body, category: 'price_alert',
    data: {
      type: 'limit_order_cancelled', symbol, side,
      quantity: String(quantity), limit_price: String(limitPrice),
      reason, dedupe_key: `limit_cancel:${orderId}`,
      url: `/#/stocks/${encodeURIComponent(symbol)}`,
    },
  });
}

async function notifyLimitFill(args: {
  symbol: string;
  stockName?: string;
  side: 'buy' | 'sell';
  quantity: number;
  limitPrice: number;
  fillPrice: number;
  orderId: string;
  priceCurrency?: 'INR' | 'USD';
  fxRateAtPlacement?: number | null;
}) {
  const { symbol, stockName, side, quantity, limitPrice, fillPrice, orderId, priceCurrency, fxRateAtPlacement } = args;
  const name = await getFirstName();
  const ticker = displayStockSymbol(symbol);
  const sideLabel = side === 'sell' ? 'Sell' : 'Buy';
  const title = `Hi ${name}, limit ${side === 'sell' ? 'sell' : 'buy'} filled: ${ticker}`;
  const fmt = (v: number) => formatOrderPrice(v, priceCurrency, fxRateAtPlacement);
  const body = `${quantity} ${stockName ? `${stockName} ` : ''}${sideLabel} @ ${fmt(fillPrice)} (target ${fmt(limitPrice)})`;
  try { toast.success(title, { description: body }); } catch {}
  await sendPush({
    title, body, category: 'price_alert',
    data: {
      type: 'limit_order_filled', symbol, side,
      quantity: String(quantity),
      limit_price: String(limitPrice),
      fill_price: String(fillPrice),
      price_currency: priceCurrency || 'INR',
      dedupe_key: `limit_fill:${orderId}`,
      url: `/#/stocks/${encodeURIComponent(symbol)}`,
    },
  });
}

async function notifyBracketFill(args: {
  symbol: string; leg: 'stop_loss' | 'target'; quantity: number;
  triggerPrice: number; fillPrice: number; pnl: number; orderId: string;
  priceCurrency?: 'INR' | 'USD';
  fxRateAtPlacement?: number | null;
}) {
  const { symbol, leg, quantity, triggerPrice, fillPrice, pnl, orderId, priceCurrency, fxRateAtPlacement } = args;
  const name = await getFirstName();
  const ticker = displayStockSymbol(symbol);
  const label = leg === 'stop_loss' ? 'Stop Loss' : 'Target Profit';
  const title = `Hi ${name}, ${label} triggered: ${ticker}`;
  const fmt = (v: number) => formatOrderPrice(v, priceCurrency, fxRateAtPlacement);
  const body = `${quantity} share${quantity === 1 ? '' : 's'} exited @ ${fmt(fillPrice)} (trigger ${fmt(triggerPrice)}) · P&L: ${fmt(pnl)}`;
  await sendPush({
    title, body, category: 'price_alert',
    data: {
      type: leg === 'stop_loss' ? 'stop_loss_triggered' : 'target_triggered',
      symbol, quantity: String(quantity),
      trigger_price: String(triggerPrice), fill_price: String(fillPrice),
      pnl: String(pnl),
      price_currency: priceCurrency || 'INR',
      dedupe_key: `bracket_fill:${orderId}`,
      url: `/#/stocks/${encodeURIComponent(symbol)}`,
    },
  });
}





export interface Position {
  id: string;
  symbol: string;
  yahooSymbol?: string;
  side: 'long' | 'short';
  entryPrice: number;
  quantity: number;
  currentPrice: number;
  timestamp: number;
  /** Buy-side charges still allocated to the held quantity. */
  totalBuyCharges?: number;
  /** Where the LIVE price came from on the last refresh. 'groww-upstream' is
   *  the preferred Groww batch endpoint; 'yahoo-finance' means the Groww
   *  response was missing/empty and we fell back; 'unavailable' when both
   *  fail. Shown next to the price in the portfolio for ZS-parity
   *  provenance. */
  priceSource?: 'groww-upstream' | 'yahoo-finance' | 'cache' | 'unavailable';
  /** Timestamp (ms) of the last price refresh. */
  priceAt?: number;
}

export interface Trade {
  id: string;
  symbol: string;
  side: 'buy' | 'sell';
  price: number;
  quantity: number;
  total: number;
  timestamp: number;
  pnl?: number;
  /** Total fees charged on this fill (₹). */
  charges?: number;
  /** Net debit (buy) or credit (sell) after charges. */
  netAmount?: number;
  /** `'regular'` for normal orders, `'sip'` for scheduled SIP executions. */
  mode?: 'regular' | 'sip';
}

export interface WatchlistItem {
  symbol: string;
  name: string;
  price: number;
  change: number;
  changePercent: number;
  volume: string;
  type: 'stock' | 'crypto';
  yahooSymbol: string;
  /** Last-refresh price provenance — same tags as Position.priceSource. */
  priceSource?: 'groww-upstream' | 'yahoo-finance' | 'cache' | 'unavailable';
  priceAt?: number;
}

export type OrderStatus = 'pending' | 'open' | 'filled' | 'partially_filled' | 'cancelled' | 'rejected' | 'executed';

export interface LimitOrder {
  id: string;
  symbol: string;
  yahooSymbol?: string;
  stockName: string;
  side: 'buy' | 'sell';
  limitPrice: number;
  quantity: number;
  lockedAmount: number;
  executedPrice?: number;
  avgFillPrice?: number;
  filledQuantity: number;
  remainingQuantity: number;
  status: OrderStatus;
  timeInForce: 'DAY' | 'IOC';
  allowMarketFallback: boolean;
  expiresAt?: number;
  timeoutAt?: number;
  lastStatusReason?: string;
  createdAt: number;
  // Bracket order fields
  orderCategory?: 'limit' | 'market' | 'stop_loss' | 'target' | 'bracket';
  stopLossPrice?: number;
  targetPrice?: number;
  parentOrderId?: string;
  bracketGroupId?: string;
  // C2/H1: snapshots captured at placement time so fills + notifications never
  // drift with later FX or display-currency changes.
  priceCurrency?: 'INR' | 'USD';
  fxRateAtPlacement?: number | null;
}



const INDIAN_INDICES = ['^NSEI', '^BSESN', '^NSEBANK'];
const isIndianYahooSymbol = (yahooSymbol?: string) =>
  !!yahooSymbol && (yahooSymbol.endsWith('.NS') || yahooSymbol.endsWith('.BO') || INDIAN_INDICES.includes(yahooSymbol));
const inferYahooSymbol = (symbol: string, state: Pick<TradingState, 'watchlist' | 'positions' | 'marketRegion'>) => {
  const exact = state.watchlist.find((item) => item.symbol === symbol)?.yahooSymbol
    || state.positions.find((item) => item.symbol === symbol)?.yahooSymbol;
  if (exact) return exact;
  if (symbol.includes('.') || symbol.startsWith('^')) return symbol;
  return state.marketRegion === 'US' ? symbol : `${symbol}.NS`;
};
// BUG-01 fix: removed the absolute `value < 5000` heuristic that miscategorized
// high-priced US stocks (e.g. BRK.A at ~$620k) as INR-stored and mangled them.
// We now only normalize when we have a live INR reference price to compare
// against; if the stored value is dramatically smaller than the live INR price
// (ratio < 0.2), it's almost certainly a legacy USD value and we convert it.
// Without a reference price, we trust the stored value as-is — going forward,
// all paper-position prices are written in INR (account currency).
const normalizeStoredStockPrice = (value: number, yahooSymbol?: string, referenceInrPrice?: number) => {
  if (!Number.isFinite(value) || value <= 0) return value;
  const isUSStock = !!yahooSymbol && !isIndianYahooSymbol(yahooSymbol);
  if (!isUSStock) return value;
  if (referenceInrPrice && referenceInrPrice > 0 && value < referenceInrPrice * 0.2) {
    return value * latestUsdToInr;
  }
  return value;
};

// L1 FIX: seed from the shared FX cache instead of a stale 85.5 constant so
// first-paint price normalization uses the freshest known rate.
let latestUsdToInr = getCachedUsdToInrRate();
getUsdToInrRate().then((rate) => { latestUsdToInr = rate; setExitChargeUsdInr(rate); }).catch(() => {});
subscribeToRate((rate) => { latestUsdToInr = rate; setExitChargeUsdInr(rate); });

const SIMULATION_INITIAL_BALANCE = 10000000;



interface TradingState {
  balance: number;
  lockedBalance: number;
  initialBalance: number;
  positions: Position[];
  trades: Trade[];
  limitOrders: LimitOrder[];
  selectedSymbol: string;
  selectedTimeframe: string;
  watchlist: WatchlistItem[];
  watchlistLoaded: boolean;
  currentChartPrice: number;
  currentChartPriceUpdatedAt: number;
  marketRegion: 'IN' | 'US';
  /** Outcome of the most recent executeTrade / closePosition call. UI reads this
   * to differentiate between an immediate fill and a queued-for-next-session
   * order (e.g. weekend, after-hours, public holiday). Cleared at the start of
   * every trade attempt. */
  lastTradeOutcome: null | { ok: boolean; queued: boolean; reason?: 'closed' | 'holiday' | 'weekend' };
  setSelectedSymbol: (symbol: string) => void;
  setSelectedTimeframe: (tf: string) => void;
  setMarketRegion: (region: 'IN' | 'US', opts?: { convertBalance?: boolean }) => void;
  executeTrade: (symbol: string, side: 'buy' | 'sell', price: number, quantity: number, yahooSymbol?: string, product?: 'intraday' | 'delivery') => Promise<boolean>;
  placeLimitBuyOrder: (symbol: string, yahooSymbol: string | undefined, stockName: string, limitPrice: number, quantity: number, options?: { timeInForce?: 'DAY' | 'IOC'; allowMarketFallback?: boolean; expiresAtOverride?: string | null; timeoutAtOverride?: string | null }) => Promise<boolean>;
  placeLimitSellOrder: (symbol: string, yahooSymbol: string | undefined, stockName: string, limitPrice: number, quantity: number, options?: { timeInForce?: 'DAY' | 'IOC'; allowMarketFallback?: boolean; expiresAtOverride?: string | null; timeoutAtOverride?: string | null }) => Promise<boolean>;
  cancelLimitOrder: (orderId: string) => Promise<boolean>;
  checkLimitOrders: () => Promise<void>;
  closePosition: (positionId: string) => Promise<boolean>;
  placeBracketOrder: (symbol: string, yahooSymbol: string | undefined, stockName: string, entryPrice: number, quantity: number, stopLossPrice: number, targetPrice: number) => Promise<boolean>;
  modifySlTp: (orderId: string, newPrice: number) => Promise<boolean>;
  updatePrice: (symbol: string, price: number, prevClose: number, source?: 'groww-upstream' | 'yahoo-finance' | 'cache' | 'unavailable') => void;
  loadWatchlistFromDB: () => Promise<void>;
  loadUserWatchlist: () => Promise<void>;
  loadFromDB: () => Promise<void>;
}



async function getUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
}

export const useTradingStore = create<TradingState>()(persist((set, get) => ({
  balance: SIMULATION_INITIAL_BALANCE,
  lockedBalance: 0,
  initialBalance: SIMULATION_INITIAL_BALANCE,
  positions: [],
  trades: [],
  limitOrders: [],
  selectedSymbol: 'NIFTY 50',
  selectedTimeframe: '5m',
  watchlist: [],
  watchlistLoaded: false,
  currentChartPrice: 0,
  currentChartPriceUpdatedAt: 0,
  marketRegion: 'IN',
  lastTradeOutcome: null,

  setSelectedSymbol: (symbol) => set({ selectedSymbol: symbol, currentChartPrice: 0, currentChartPriceUpdatedAt: 0 }),
  setSelectedTimeframe: (tf) => set({ selectedTimeframe: tf }),
  setMarketRegion: (region, opts) => {
    const prev = get().marketRegion;
    if (prev === region) return;
    set({ marketRegion: region });
    // NOTE: cash balance is stored internally in INR and DISPLAYED through the
    // fixed 1 USD = 100 INR peg via formatCashINR — switching region does NOT
    // need to physically convert the stored balance. Holdings/P&L/prices use
    // the live FX rate via formatCompactINR/formatMoneyINR, so they reflect
    // real market value automatically on region change.
    if (opts?.convertBalance) {
      const bal = Number(get().balance) || 0;
      try {
        const formatted = region === 'US'
          ? `$${(bal / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
          : formatINR(bal);
        toast.success('Region updated', { description: `Cash available: ${formatted}` });
      } catch {}
    }
  },

  loadWatchlistFromDB: async () => {
    try {
      const { data, error } = await supabase
        .from('watchlist_stocks')
        .select('*')
        .eq('is_active', true)
        .order('symbol');
      if (error) throw error;
      if (data) {
        const watchlist: WatchlistItem[] = data.map((d: any) => ({
          symbol: d.symbol,
          name: d.name,
          price: 0,
          change: 0,
          changePercent: 0,
          volume: '—',
          type: d.stock_type as 'stock' | 'crypto',
          yahooSymbol: d.yahoo_symbol,
        }));
        set({ watchlist, watchlistLoaded: true });
      }
    } catch (e) {
      console.error('Failed to load watchlist from DB:', e);
    }
  },

  loadUserWatchlist: async () => {
    try {
      const userId = await getUserId();
      if (!userId) return;

      // Get user's personal watchlist symbols ordered by sort_order
      const { data: userItems, error: uwError } = await supabase
        .from('user_watchlist')
        .select('symbol, sort_order')
        .eq('user_id', userId)
        .order('sort_order', { ascending: true })
        .order('added_at', { ascending: true });
      if (uwError) throw uwError;

      if (!userItems || userItems.length === 0) {
        set({ watchlist: [], watchlistLoaded: true });
        return;
      }

      const symbols = userItems.map(u => u.symbol);

      // Get stock details from master list
      const { data: stocks, error: sError } = await supabase
        .from('watchlist_stocks')
        .select('*')
        .in('symbol', symbols)
        .eq('is_active', true);
      if (sError) throw sError;

      const stockMap = new Map((stocks || []).map((d: any) => [d.symbol, d]));
      const watchlist: WatchlistItem[] = symbols
        .map(s => stockMap.get(s))
        .filter(Boolean)
        .map((d: any) => ({
          symbol: d.symbol,
          name: d.name,
          price: 0,
          change: 0,
          changePercent: 0,
          volume: '—',
          type: d.stock_type as 'stock' | 'crypto',
          yahooSymbol: d.yahoo_symbol,
        }));
      set({ watchlist, watchlistLoaded: true });
    } catch (e) {
      console.error('Failed to load user watchlist:', e);
    }
  },

  loadFromDB: async () => {
    try {
      const { data: authData } = await supabase.auth.getUser();
      const authedUid = authData.user?.id ?? null;
      let planForBranch: string | null = null;
      if (authedUid) {
        try {
          const { data: subData } = await supabase.from('user_subscriptions').select('plan').eq('user_id', authedUid).maybeSingle();
          planForBranch = (subData?.plan as string | null) ?? null;
        } catch {}
      }
      const localMode = !authedUid || isGuestMode() || isLocalOnlyPlan(planForBranch);
      if (localMode) {
        const localUid = authedUid ?? GUEST_USER_ID;
        const [bal, positions, trades] = await Promise.all([
          ensureLocalBalance(localUid),
          listLocalPositions(localUid, 'stock'),
          listLocalTrades(localUid, 'stock'),
        ]);
        set({
          balance: bal.balance,
          lockedBalance: bal.locked_balance,
          initialBalance: bal.initial_balance,
          positions: positions.map(p => ({
            id: p.id,
            symbol: p.symbol,
            yahooSymbol: p.yahoo_symbol ?? undefined,
            side: p.side,
            entryPrice: p.entry_price,
            quantity: p.quantity,
            currentPrice: p.current_price > 0 ? p.current_price : p.entry_price,
            timestamp: new Date(p.created_at).getTime(),
            totalBuyCharges: p.total_buy_charges,
          })),
          trades: trades.map(t => ({
            id: t.id,
            symbol: t.symbol,
            side: t.side,
            price: t.price,
            quantity: t.quantity,
            total: t.total,
            timestamp: new Date(t.executed_at).getTime(),
            pnl: t.pnl ?? undefined,
            charges: t.charges,
            netAmount: t.net_amount,
            mode: t.mode,
          })),
        });
        return;
      }

      const userId = authedUid;
      if (!userId) return;

      const { data: balData } = await supabase
        .from('portfolio_balance')
        .select('*')
        .eq('market', 'stock')
        .eq('user_id', userId)
        .single();
      if (balData) {
        set({
          balance: Number(balData.balance),
          lockedBalance: Number((balData as any).locked_balance || 0),
          initialBalance: Number(balData.initial_balance),
        });
      }

      const { data: posData } = await supabase
        .from('paper_positions')
        .select('*')
        .eq('market', 'stock')
        .eq('user_id', userId);
      if (posData) {
        const symbols = Array.from(new Set(posData.map((p: any) => p.symbol).filter(Boolean)));
        // Cached symbol directory — position refreshes (every 30s) no longer
        // re-query the stock master list.
        const yahooBySymbol = await lookupYahooSymbols(symbols as string[]);
        set({
          positions: posData.map((p: any) => {
            const yahooSymbol = yahooBySymbol.get(p.symbol) as string | undefined;
            const rawEntryPrice = Number(p.entry_price);
            const rawCurrentPrice = Number(p.current_price) > 0 ? Number(p.current_price) : rawEntryPrice;
            const entryPrice = normalizeStoredStockPrice(rawEntryPrice, yahooSymbol);
            return {
              id: p.id,
              symbol: p.symbol,
              yahooSymbol,
              side: p.side as 'long' | 'short',
              entryPrice,
              quantity: Number(p.quantity),
              currentPrice: normalizeStoredStockPrice(rawCurrentPrice, yahooSymbol, entryPrice),
              timestamp: new Date(p.created_at).getTime(),
              totalBuyCharges: Number(p.total_buy_charges ?? 0),
            };
          }),
        });
      }

      const [{ data: tradeData }, { data: sipTxData }] = await Promise.all([
        supabase
          .from('paper_trades')
          .select('*')
          .eq('market', 'stock')
          .eq('user_id', userId)
          .order('created_at', { ascending: false }),
        supabase
          .from('sip_transactions')
          .select('*')
          .eq('user_id', userId)
          .eq('status', 'success')
          .order('executed_at', { ascending: false }),
      ]);

      const baseTrades = (tradeData ?? []).map((t: any) => ({
        id: t.id,
        symbol: t.symbol,
        side: t.side as 'buy' | 'sell',
        price: Number(t.price),
        quantity: Number(t.quantity),
        total: Number(t.total),
        timestamp: new Date(t.created_at).getTime(),
        pnl: t.pnl === null ? undefined : Number(t.pnl),
        charges: t.charges === null ? 0 : Number(t.charges ?? 0),
        netAmount: t.net_amount === null ? undefined : Number(t.net_amount),
        mode: (t.mode as 'regular' | 'sip') ?? 'regular',
      }));

      // Merge SIP transactions (stock-side) — historical SIPs that aren't mirrored in paper_trades.
      const sipTrades = (sipTxData ?? [])
        .filter((s: any) => {
          const m = (s.metadata?.market || s.metadata?.asset_type || 'stock').toString();
          return m === 'stock';
        })
        .map((s: any) => {
          const m = (s.metadata && typeof s.metadata === 'object') ? s.metadata : {};
          const charges = Number(m.charges ?? 0);
          const netAmount = m.net_amount != null ? Number(m.net_amount) : undefined;
          return {
            id: `sip-${s.id}`,
            symbol: s.symbol,
            side: s.action as 'buy' | 'sell',
            price: Number(s.price),
            quantity: Number(s.quantity),
            total: Number(s.total),
            timestamp: new Date(s.executed_at).getTime(),
            pnl: undefined,
            charges,
            netAmount,
            mode: 'sip' as const,
          };
        });

      // De-duplicate: a paper_trade row with mode='sip' for the same symbol within ±5s of a sip_transaction is the same event.
      const merged = [...baseTrades];
      for (const st of sipTrades) {
        const dup = merged.find(
          (t) =>
            t.mode === 'sip' &&
            t.symbol === st.symbol &&
            t.side === st.side &&
            Math.abs(t.timestamp - st.timestamp) < 5000,
        );
        if (!dup) merged.push(st);
      }
      merged.sort((a, b) => b.timestamp - a.timestamp);
      set({ trades: merged });


      const { data: orderData } = await supabase
        .from('limit_orders' as any)
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false });
      if (orderData) {
        const mappedOrders = (orderData as any[]).map((o: any): LimitOrder => ({
            id: o.id,
            symbol: o.symbol,
            yahooSymbol: o.yahoo_symbol || undefined,
            stockName: o.stock_name,
            side: (o.side === 'sell' ? 'sell' : 'buy') as 'buy' | 'sell',
            limitPrice: Number(o.limit_price),
            quantity: Number(o.quantity),
            lockedAmount: Number(o.locked_amount),
            executedPrice: o.executed_price == null ? undefined : Number(o.executed_price),
            avgFillPrice: o.avg_fill_price == null ? undefined : Number(o.avg_fill_price),
            filledQuantity: Number(o.filled_quantity ?? 0),
            remainingQuantity: Number(o.remaining_quantity ?? o.quantity),
            status: (o.status === 'executed' ? 'filled' : o.status) as OrderStatus,
            timeInForce: (o.time_in_force === 'IOC' ? 'IOC' : 'DAY'),
            allowMarketFallback: !!o.allow_market_fallback,
            expiresAt: o.expires_at ? new Date(o.expires_at).getTime() : undefined,
            timeoutAt: o.timeout_at ? new Date(o.timeout_at).getTime() : undefined,
            lastStatusReason: o.last_status_reason || undefined,
            createdAt: new Date(o.created_at).getTime(),
            orderCategory: o.order_category || 'limit',
            stopLossPrice: o.stop_loss_price == null ? undefined : Number(o.stop_loss_price),
            targetPrice: o.target_price == null ? undefined : Number(o.target_price),
            parentOrderId: o.parent_order_id || undefined,
            bracketGroupId: o.bracket_group_id || undefined,
            priceCurrency: (o.price_currency === 'USD' ? 'USD' : o.price_currency === 'INR' ? 'INR' : undefined),
            fxRateAtPlacement: o.fx_rate_at_placement == null ? null : Number(o.fx_rate_at_placement),
        }));

        // Recalculate locked balance from actual pending orders to fix stale values
        const actualLocked = mappedOrders
          .filter(o => o.status === 'pending')
          .reduce((sum, o) => sum + o.lockedAmount, 0);
        const currentLocked = get().lockedBalance;
        set({ limitOrders: mappedOrders });

        if (Math.abs(actualLocked - currentLocked) > 0.01) {
          // Server recomputes the reserve from open orders (stocks + crypto).
          (supabase as any).rpc('pt_resync_locked_balance', {}).then(({ data }: any) => {
            const locked = Number(data?.locked_balance);
            if (Number.isFinite(locked)) set({ lockedBalance: locked });
          });
        }
      }
    } catch (e) {
      console.error('Failed to load from DB:', e);
    }
  },

  updatePrice: (symbol, price, prevClose, source) => {
    const state = get();
    const asset = state.watchlist.find((item) => item.symbol === symbol);
    // Bail out if nothing meaningful changed to prevent effect/render loops.
    const EPS = 1e-6;
    const nextChange = price - prevClose;
    const nextChangePct = prevClose ? ((price - prevClose) / prevClose) * 100 : 0;
    const positionForSymbol = state.positions.find(p => p.symbol === symbol);
    const fallbackIsUS = state.marketRegion === 'US' || (asset ? !isIndianYahooSymbol(asset.yahooSymbol) : false);
    const posIsUS = positionForSymbol
      ? (positionForSymbol.yahooSymbol ? !isIndianYahooSymbol(positionForSymbol.yahooSymbol) : fallbackIsUS)
      : false;
    const nextPosPrice = posIsUS ? price * latestUsdToInr : price;
    const sourceChanged = !!source && (asset?.priceSource !== source || positionForSymbol?.priceSource !== source);
    const assetUnchanged = !asset
      || (Math.abs((asset.price ?? 0) - price) < EPS
          && Math.abs((asset.change ?? 0) - nextChange) < EPS
          && Math.abs((asset.changePercent ?? 0) - nextChangePct) < EPS);
    const posUnchanged = !positionForSymbol
      || Math.abs((positionForSymbol.currentPrice ?? 0) - nextPosPrice) < EPS;
    const chartUnchanged = symbol !== state.selectedSymbol
      || Math.abs((state.currentChartPrice ?? 0) - price) < EPS;
    if (assetUnchanged && posUnchanged && chartUnchanged && !sourceChanged) return;

    const nowMs = Date.now();
    const updates: any = {
      watchlist: state.watchlist.map(item =>
        item.symbol === symbol
          ? {
              ...item,
              price,
              change: nextChange,
              changePercent: nextChangePct,
              ...(source ? { priceSource: source, priceAt: nowMs } : {}),
            }
          : item
      ),
      positions: state.positions.map(pos => {
        if (pos.symbol !== symbol) return pos;
        const isUS = pos.yahooSymbol ? !isIndianYahooSymbol(pos.yahooSymbol) : fallbackIsUS;
        return {
          ...pos,
          currentPrice: isUS ? price * latestUsdToInr : price,
          ...(source ? { priceSource: source, priceAt: nowMs } : {}),
        };
      }),
    };
    if (symbol === state.selectedSymbol) {
      updates.currentChartPrice = price;
      updates.currentChartPriceUpdatedAt = Date.now();
    }
    set(updates);
  },

  executeTrade: async (symbol, side, price, quantity, yahooSymbol, product = 'delivery') => {
    // Reset outcome tracker so UI can read the result of THIS attempt.
    set({ lastTradeOutcome: null });
    if (isFeatureEnabled('paper_trading_kill', false)) throw new Error('Paper trading is temporarily disabled');

    // Guest + free paths run entirely on-device via the Dexie repo.
    // Paid plans continue to use the Supabase paper-trade edge function
    // for cloud-synced state. Plan check uses the cached subscription
    // row via usePaperTradingPlan() mirror (isLocalOnlyPlan accepts
    // null and treats it as free).
    const { data: authData } = await supabase.auth.getUser();
    const authedUid = authData.user?.id ?? null;
    // Resolve plan once per call; the sync-guard is intentionally
    // optimistic — a stale 'free' verdict routes to local (safe to
    // migrate up on next upgrade sync), a stale 'paid' verdict routes
    // to server (safe, worst case the user re-trades after an outage).
    let planForBranch: string | null = null;
    if (authedUid) {
      try {
        const { data: subData } = await supabase.from('user_subscriptions').select('plan').eq('user_id', authedUid).maybeSingle();
        planForBranch = (subData?.plan as string | null) ?? null;
      } catch { planForBranch = null; }
    }
    const localMode = !authedUid || isGuestMode() || isLocalOnlyPlan(planForBranch);

    if (localMode) {
      // On-device path: skip auth gate, run live price through Yahoo
      // (public endpoint), apply math via placeLocalMarketBuy/Sell,
      // hydrate the store from the local repo.
      const localUid = authedUid ?? GUEST_USER_ID;
      const state0 = get();
      const asset0 = state0.watchlist.find((item) => item.symbol === symbol);
      const inferredYahoo0 = yahooSymbol || inferYahooSymbol(symbol, state0);
      const fetchSymbol0 = asset0?.yahooSymbol || inferredYahoo0;
      const isYahoo0 = !!fetchSymbol0 && (fetchSymbol0.includes('.') || fetchSymbol0.startsWith('^') || state0.marketRegion === 'US');
      const quote0 = await fetchYahooFinanceData(fetchSymbol0, 'SD_1D', false, isIndianYahooSymbol(fetchSymbol0) ? 'IN' : 'US', true, isYahoo0);
      const livePrice = lastKnownStockPrice(quote0);
      if (!livePrice) throw new Error('Last price unavailable. Please refresh and try again.');
      const priceInr = isIndianYahooSymbol(fetchSymbol0) ? livePrice.price : livePrice.price * latestUsdToInr;
      try {
        const common = {
          user_id: localUid,
          market: 'stock' as const,
          symbol,
          yahoo_symbol: fetchSymbol0 || null,
          stock_name: asset0?.name || null,
          price: priceInr,
          quantity,
          currency: 'INR' as const,
          product,
          trade_id: crypto.randomUUID(),
        };
        if (side === 'buy') {
          await placeLocalMarketBuy({ ...common, position_id: crypto.randomUUID() });
        } else {
          await placeLocalMarketSell({ ...common, position_id: null });
        }
      } catch (e: any) {
        if (e?.code === 'insufficient_balance' || e?.code === 'insufficient_quantity') return false;
        throw e;
      }
      logTradePrice({ market: 'stock', symbol, side, price: priceInr, timestamp: Date.now(), source: 'live-api' });
      await get().loadFromDB();
      set({ lastTradeOutcome: { ok: true, queued: false } });
      return true;
    }

    if (!requireAuth('Paper Trading', 'Sign in to place paper trades and track your portfolio.')) return false;
    const userId = authedUid;
    if (!userId) return false;

    const state = get();
    const asset = state.watchlist.find((item) => item.symbol === symbol);
    const inferredYahoo = yahooSymbol || inferYahooSymbol(symbol, state);
    const fetchSymbol = asset?.yahooSymbol || inferredYahoo;
    const isYahooSymbol = !!fetchSymbol && (fetchSymbol.includes('.') || fetchSymbol.startsWith('^') || state.marketRegion === 'US');
    const liveQuote = await fetchYahooFinanceData(fetchSymbol, 'SD_1D', false, isIndianYahooSymbol(fetchSymbol) ? 'IN' : 'US', true, isYahooSymbol);
    const isUS = !isIndianYahooSymbol(fetchSymbol);

    // Resolve region from the actual symbol — NOT the UI's selected marketRegion.
    // Otherwise a US trade placed while India region is active (or vice versa)
    // gets evaluated against the wrong session and incorrectly queued.
    const resolvedYahoo = fetchSymbol || liveQuote.symbol;
    const resolvedRegion: 'IN' | 'US' | undefined = resolvedYahoo
      ? undefined // let isStockMarketOpen infer from the yahoo suffix
      : state.marketRegion;

    // After-hours OR market holiday: queue as a pending limit order at the last known close price.
    // Holiday detection: weekday/hours say "open" but Yahoo's latest tick is from a previous session.
    const sessionOpen = isStockMarketOpen(resolvedYahoo, resolvedRegion);
    const isHoliday = sessionOpen && isLikelyMarketHoliday(liveQuote, resolvedYahoo, resolvedRegion);
    const marketClosed = !sessionOpen || isHoliday;
    if (marketClosed) {
      const last = lastKnownStockPrice(liveQuote);
      if (!last) throw new Error('Last price unavailable. Please refresh and try again.');
      const lastInr = isUS ? last.price * latestUsdToInr : last.price;
      // Note: the limit price stored is in the native quote currency for buys, INR for sells/buys via RPC.
      // place_limit_buy_order locks `_limit_price * _quantity` against INR balance, so pass INR price.
      const placed = side === 'buy'
        ? await get().placeLimitBuyOrder(symbol, fetchSymbol, asset?.name || symbol, lastInr, quantity, { expiresAtOverride: null, timeoutAtOverride: null })
        : await get().placeLimitSellOrder(symbol, fetchSymbol, asset?.name || symbol, lastInr, quantity, { expiresAtOverride: null, timeoutAtOverride: null });
      // Tell the UI this was queued (and why) instead of executed.
      const reason: 'holiday' | 'weekend' | 'closed' = isHoliday
        ? 'holiday'
        : (() => {
            // Distinguish weekend vs after-hours so toasts can be specific.
            const d = new Date();
            const wk = d.toLocaleString('en-US', { weekday: 'short', timeZone: isIndianYahooSymbol(resolvedYahoo) ? 'Asia/Kolkata' : 'America/New_York' });
            return (wk === 'Sat' || wk === 'Sun') ? 'weekend' : 'closed';
          })();
      set({ lastTradeOutcome: { ok: placed, queued: placed, reason } });
      return placed;
    }

    // The server fetches the live price, re-checks market hours and available
    // cash (excluding cash reserved for pending orders) and records the trade.
    // Intraday sells may exceed held quantity (short-sell via pt_market_sell
    // which opens a short at 25% margin); delivery sells still block on
    // insufficient holdings client-side so the user gets instant feedback.
    const pos = side === 'sell' ? state.positions.find(p => p.symbol === symbol) : undefined;
    if (side === 'sell' && product === 'delivery' && (!pos || quantity > pos.quantity)) return false;
    // Short-sell path: no position_id so the server opens a new short row
    // (pt_market_sell requires a symbol + null position_id for the short
    // branch). A partial sell of held + short is handled server-side.
    const willShort = side === 'sell' && product === 'intraday' && (!pos || quantity > pos.quantity);
    let res;
    try {
      res = await paperTrade({
        action: 'stock_market', side, symbol, yahoo_symbol: fetchSymbol || null, quantity,
        position_id: willShort ? null : (pos?.id ?? null), trade_id: crypto.randomUUID(),
        product,
      });
    } catch (e) {
      if (e instanceof PaperTradeError && (e.code === 'insufficient_balance' || e.code === 'insufficient_quantity')) return false;
      throw e;
    }
    logTradePrice({ market: 'stock', symbol, side, price: Number(res.price), timestamp: Date.now(), source: 'live-api' });
    window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: Number(res.balance) } }));
    await get().loadFromDB();
    set({ lastTradeOutcome: { ok: true, queued: false } });
    return true;
  },

  placeLimitBuyOrder: async (symbol, yahooSymbol, stockName, limitPrice, quantity, options) => {
    if (!requireAuth('Limit Orders', 'Sign in to place limit orders.')) return false;
    if (isFeatureEnabled('paper_trading_kill', false)) throw new Error('Paper trading is temporarily disabled');
    const userId = await getUserId();
    if (!userId) return false;

    const tif = options?.timeInForce || 'DAY';
    const fallback = !!options?.allowMarketFallback;
    // Resolve session from the asset's yahoo suffix, not the UI region.
    const session = getMarketSession(yahooSymbol, yahooSymbol ? undefined : get().marketRegion);
    // Market fallback only triggers ~10 minutes before this asset's session
    // closes (e.g. 3:20 PM IST for NSE, 3:50 PM ET for US markets). The
    // session close is derived from getMarketSession — never hardcoded — so
    // it stays correct for the user's locale/DST. Before that window, the
    // order behaves as a pure limit order.
    const FALLBACK_LEAD_MS = 10 * 60_000;
    const fallbackTriggerAt = fallback && session.nextClose
      ? new Date(session.nextClose - FALLBACK_LEAD_MS).toISOString()
      : null;
    const timeoutAt = options?.timeoutAtOverride !== undefined
      ? options.timeoutAtOverride
      : fallbackTriggerAt;
    const expiresAt = options?.expiresAtOverride !== undefined
      ? options.expiresAtOverride
      : (tif === 'DAY' ? new Date(session.nextClose).toISOString() : null);

    const { data, error } = await (supabase as any).rpc('place_limit_buy_order', {
      _user_id: userId,
      _symbol: symbol,
      _yahoo_symbol: yahooSymbol || '',
      _stock_name: stockName || symbol,
      _limit_price: limitPrice,
      _quantity: quantity,
      _time_in_force: tif,
      _allow_market_fallback: fallback,
      _timeout_at: timeoutAt,
      _expires_at: expiresAt,
    });
    if (error) throw error;
    if (data?.error) throw new Error(String(data.error).replace(/_/g, ' '));

    // BUG-12/13 fix: snapshot the FX rate active when the user placed this
    // order, so when it fills the edge function can format the notification
    // in the EXACT currency the user saw at placement — even if they switch
    // region or USD/INR drifts before the fill.
    const orderIdForSnapshot = data?.order_id || data?.id;
    if (orderIdForSnapshot) {
      const placementCcy: 'INR' | 'USD' = isIndianYahooSymbol(yahooSymbol || symbol) ? 'INR' : 'USD';
      // M1 fix: await the snapshot write so the cron (60s tick) can never
      // race-fill the order before its price_currency/fx_rate are persisted.
      try {
        await (supabase as any).rpc('record_limit_order_currency', {
          _user_id: userId,
          _order_id: orderIdForSnapshot,
          _price_currency: placementCcy,
          _fx_rate: latestUsdToInr || null,
        });
      } catch (e) {
        console.warn('[placeLimitBuyOrder] currency snapshot failed', e);
      }
    }


    await get().loadFromDB();
    window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: get().balance, lockedBalance: get().lockedBalance } }));
    notifyLimitPlaced({
      symbol, stockName, side: 'buy', quantity, limitPrice,
      orderId: String(data?.order_id || data?.id || `${symbol}-${Date.now()}`),
    });
    await get().checkLimitOrders();
    return true;
  },


  placeLimitSellOrder: async (symbol, yahooSymbol, stockName, limitPrice, quantity, options) => {
    if (!requireAuth('Limit Orders', 'Sign in to place limit orders.')) return false;
    if (isFeatureEnabled('paper_trading_kill', false)) throw new Error('Paper trading is temporarily disabled');
    const userId = await getUserId();
    if (!userId) return false;

    const tif = options?.timeInForce || 'DAY';
    const fallback = !!options?.allowMarketFallback;
    // Resolve session from the asset's yahoo suffix, not the UI region.
    const session = getMarketSession(yahooSymbol, yahooSymbol ? undefined : get().marketRegion);
    // See placeLimitBuyOrder: fallback fires ~10 min before session close only.
    const FALLBACK_LEAD_MS = 10 * 60_000;
    const fallbackTriggerAt = fallback && session.nextClose
      ? new Date(session.nextClose - FALLBACK_LEAD_MS).toISOString()
      : null;
    const timeoutAt = options?.timeoutAtOverride !== undefined
      ? options.timeoutAtOverride
      : fallbackTriggerAt;
    const expiresAt = options?.expiresAtOverride !== undefined
      ? options.expiresAtOverride
      : (tif === 'DAY' ? new Date(session.nextClose).toISOString() : null);

    const { data, error } = await (supabase as any).rpc('place_limit_sell_order', {
      _user_id: userId,
      _symbol: symbol,
      _yahoo_symbol: yahooSymbol || '',
      _stock_name: stockName || symbol,
      _limit_price: limitPrice,
      _quantity: quantity,
      _time_in_force: tif,
      _allow_market_fallback: fallback,
      _timeout_at: timeoutAt,
      _expires_at: expiresAt,
    });
    if (error) throw error;
    if (data?.error) throw new Error(String(data.error).replace(/_/g, ' '));

    // BUG-12/13 + M1 fix: see placeLimitBuyOrder above.
    const orderIdForSnapshot = data?.order_id || data?.id;
    if (orderIdForSnapshot) {
      const placementCcy: 'INR' | 'USD' = isIndianYahooSymbol(yahooSymbol || symbol) ? 'INR' : 'USD';
      try {
        await (supabase as any).rpc('record_limit_order_currency', {
          _user_id: userId,
          _order_id: orderIdForSnapshot,
          _price_currency: placementCcy,
          _fx_rate: latestUsdToInr || null,
        });
      } catch (e) {
        console.warn('[placeLimitSellOrder] currency snapshot failed', e);
      }
    }


    await get().loadFromDB();
    notifyLimitPlaced({
      symbol, stockName, side: 'sell', quantity, limitPrice,
      orderId: String(data?.order_id || data?.id || `${symbol}-${Date.now()}`),
    });
    await get().checkLimitOrders();
    return true;
  },


  cancelLimitOrder: async (orderId) => {
    const userId = await getUserId();
    if (!userId) return false;

    const order = get().limitOrders.find((o) => o.id === orderId);

    const { data, error } = await (supabase as any).rpc('cancel_limit_order', {
      _user_id: userId,
      _order_id: orderId,
    });
    if (error) throw error;
    if (data?.error) throw new Error(String(data.error).replace(/_/g, ' '));

    await get().loadFromDB();
    window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: get().balance, lockedBalance: get().lockedBalance } }));
    if (order && order.orderCategory !== 'stop_loss' && order.orderCategory !== 'target') {
      notifyLimitCancelled({
        symbol: order.symbol, side: order.side, quantity: order.quantity,
        limitPrice: order.limitPrice, orderId: order.id, reason: 'user_cancelled',
        toastMsg: 'You cancelled this limit order',
      });
    }
    return true;
  },


  checkLimitOrders: async () => {
    const userId = await getUserId();
    if (!userId) return;
    const pending = get().limitOrders.filter((order) => order.status === 'pending' || order.status === 'open');
    if (pending.length === 0) return;

    const now = Date.now();
    const expireOrder = async (order: LimitOrder, reason: string, toastMsg?: string) => {
      const { error } = await (supabase as any).rpc('expire_limit_order', {
        _user_id: userId, _order_id: order.id, _reason: reason,
      });
      if (error) throw error;
      if (toastMsg) {
        try { toast.info(toastMsg, { description: `${displayStockSymbol(order.symbol)} · ${order.side === 'sell' ? 'Sell' : 'Buy'} ${order.quantity}` }); } catch {}
      }
      // Skip notification for bracket legs (parent fill auto-cancels the other leg).
      if (order.orderCategory !== 'stop_loss' && order.orderCategory !== 'target') {
        notifyLimitCancelled({
          symbol: order.symbol, side: order.side, quantity: order.quantity,
          limitPrice: order.limitPrice, orderId: order.id, reason, toastMsg,
        });
      }
      return true;
    };


    // Real brokerages keep DAY orders alive across non-trading days (holidays
    // and unscheduled closures) by deferring the EOD reaper. We mirror that by
    // clearing both deadlines on the order — the watcher will pick it up again
    // on the next real trading session and either fill it or set fresh
    // deadlines via a re-place flow.
    const rescheduleToNextSession = async (order: LimitOrder, reason: 'holiday') => {
      const { error } = await (supabase as any).rpc('reschedule_limit_order', {
        _user_id: userId,
        _order_id: order.id,
        _expires_at: null,
        _timeout_at: null,
      });
      if (error) {
        console.warn('[checkLimitOrders] reschedule failed', { orderId: order.id, error });
        return false;
      }
      try {
        toast.info('Order kept open — market closed today', {
          description: `${displayStockSymbol(order.symbol)} · ${order.side === 'sell' ? 'Sell' : 'Buy'} ${order.quantity} — will execute on next trading day (${reason})`,
        });
      } catch {}
      return true;
    };

    const results = await Promise.allSettled(pending.map(async (order) => {
      // Skip bracket parent orders (already filled at market) and child legs
      // that belong to a bracket — they use a separate trigger path below.
      const isBracketLeg = order.orderCategory === 'stop_loss' || order.orderCategory === 'target';

      const fetchSymbol = order.yahooSymbol || order.symbol;
      const marketOpen = isStockMarketOpen(order.yahooSymbol || fetchSymbol);

      // IOC: only valid during live market; otherwise cancel immediately.
      // (IOC has no holiday grace — it's a same-instant-or-cancel order.)
      if (order.timeInForce === 'IOC' && !marketOpen) {
        return expireOrder(order, 'ioc_market_closed', 'IOC order cancelled — market not open');
      }

      // Hard expiry handling. Critical edge case: an order placed Wed evening
      // when Thursday turns out to be a holiday will have expiresAt = Thu close.
      // Without this guard the watcher would cancel it Thursday EOD without any
      // chance to fill. So before reaping, peek at the live quote — if today is
      // a holiday, defer the deadline to the next session instead of cancelling.
      //
      // BUG FIX: DAY orders that opted into "fill at market if limit not hit"
      // (allowMarketFallback) must NOT be expired here — they should fall
      // through to the trigger branch below so the market-fallback path can
      // execute the fill at the last live price. Bracket legs (SL/TP) still
      // expire because they have no fallback semantics.
      const isBracketLegOrder = isBracketLeg;
      const canMarketFallback = !!order.allowMarketFallback && !isBracketLegOrder;
      if (order.expiresAt && now >= order.expiresAt && !canMarketFallback) {
        if (marketOpen) {
          // Inside theoretical market hours but past expiry: this is the normal
          // EOD case → cancel with the standard reason.
          return expireOrder(order, 'expired_eod', 'Order cancelled — expired at market close');
        }
        // Market currently closed (weekend / after-hours / holiday). Probe the
        // live quote to distinguish "expired during a real trading session that
        // we missed" from "expired during a non-trading day".
        try {
          const probe = await fetchYahooFinanceData(fetchSymbol, 'SD_1D', false, undefined, true, !!order.yahooSymbol);
          if (isLikelyMarketHoliday(probe, order.yahooSymbol || probe.symbol)) {
            // Today was a non-trading day → keep the order alive for the next session.
            return rescheduleToNextSession(order, 'holiday');
          }
        } catch (err) {
          // If the probe fails (network down, etc.) prefer NOT to cancel — the
          // watcher will retry shortly. Better to leave funds locked than to
          // wrongly cancel a legitimate order.
          console.warn('[checkLimitOrders] expiry probe failed; deferring', { orderId: order.id, err });
          return false;
        }
        return expireOrder(order, 'expired_eod', 'Order cancelled — expired at market close');
      }

      // Market is closed and not yet expired → wait for next open.
      if (!marketOpen) return false;

      // Fetch live price.
      const data = await fetchYahooFinanceData(fetchSymbol, 'SD_1D', false, undefined, true, !!order.yahooSymbol);
      if (!isStockMarketOpen(order.yahooSymbol || data.symbol)) return false;
      // Holiday guard: weekday/hours say "open" but Yahoo's latest tick is from
      // a previous session (e.g. NSE closed for Maharashtra Day). Roll the
      // deadlines forward so the watcher doesn't cancel later today, and skip
      // execution — wait for next real session.
      if (isLikelyMarketHoliday(data, order.yahooSymbol || data.symbol)) {
        // Only reschedule if we still have a same-day deadline that would
        // otherwise reap us. Avoid unnecessary writes if already null.
        if (order.expiresAt != null || order.timeoutAt != null) {
          await rescheduleToNextSession(order, 'holiday');
        }
        return false;
      }
      const fresh = assertFreshStockQuote(data, order.yahooSymbol || data.symbol);
      const isUS = order.yahooSymbol ? !isIndianYahooSymbol(order.yahooSymbol) : false;
      // BUG-C2 fix: for USD-priced orders, convert the live USD fill price to
      // INR using the FX rate captured at placement time, NOT the live rate.
      // Otherwise FX drift between placement and fill can push the INR-converted
      // fill cost ABOVE the INR-locked amount, producing a negative refund and
      // silently over-debiting the user.
      const placementFx = (order.priceCurrency === 'USD' && order.fxRateAtPlacement && order.fxRateAtPlacement > 0)
        ? order.fxRateAtPlacement
        : latestUsdToInr;
      let currentPriceInr = isUS ? fresh.price * placementFx : fresh.price;
      if (currentPriceInr <= 0) return false;


      // ── Bracket SL/TP legs use different trigger logic ──
      if (isBracketLeg) {
        // Stop-loss (sell) triggers when price drops TO or BELOW the SL level
        // Take-profit (sell) triggers when price rises TO or ABOVE the TP level
        const bracketTriggered = order.orderCategory === 'stop_loss'
          ? currentPriceInr <= order.limitPrice   // SL: price fell to SL
          : currentPriceInr >= order.limitPrice;  // TP: price rose to TP

        if (!bracketTriggered) return false;

        logTradePrice({ market: 'stock', symbol: order.symbol, side: order.side, price: currentPriceInr, timestamp: fresh.timestamp, source: fresh.source });

        const result = await paperTrade({ action: 'stock_fill_order', order_id: order.id });
        if (result?.fill_price) currentPriceInr = Number(result.fill_price);
        const filled = result?.result === 'success';
        if (filled) {
          const label = order.orderCategory === 'stop_loss' ? 'Stop Loss' : 'Target Profit';
          try {
            toast.info(`${label} triggered`, {
              description: `${displayStockSymbol(order.symbol)} exited at ${formatINR(currentPriceInr)} · P&L: ${formatINR(result.pnl)}`,
            });
          } catch {}
          notifyBracketFill({
            symbol: order.symbol,
            leg: order.orderCategory === 'stop_loss' ? 'stop_loss' : 'target',
            quantity: order.quantity,
            triggerPrice: order.limitPrice,
            fillPrice: currentPriceInr,
            pnl: Number(result?.pnl ?? 0),
            orderId: order.id,
            priceCurrency: order.priceCurrency,
            fxRateAtPlacement: order.fxRateAtPlacement,
          });
        }
        return filled;

      }

      // ── Regular limit orders ──
      const limitTriggered = order.side === 'sell'
        ? currentPriceInr >= order.limitPrice
        : currentPriceInr <= order.limitPrice;

      // Also treat expiresAt as an implicit timeout when the order opted into
      // market fallback — otherwise DAY orders would just sit idle until EOD
      // and never get the fallback fill they were promised.
      const expiresAtReached = !!order.expiresAt && now >= order.expiresAt;
      const timedOut = (!!order.timeoutAt && now >= order.timeoutAt) || (expiresAtReached && !!order.allowMarketFallback);
      const isIOC = order.timeInForce === 'IOC';

      // Decide if we should execute (limit hit, IOC immediate, or timeout w/ fallback).
      const useFallback = !limitTriggered && (timedOut || isIOC) && order.allowMarketFallback;
      const shouldExecute = limitTriggered || useFallback;

      if (!shouldExecute) {
        // IOC never waits — cancel right away if not triggered.
        if (isIOC) {
          return expireOrder(order, 'ioc_not_triggered', 'IOC order cancelled — limit not reached');
        }
        // DAY orders without fallback keep waiting until expires_at (market close).
        // The expiry branch above handles EOD cancellation with the proper reason.
        return false;
      }

      const reason = useFallback ? (timedOut ? 'timeout_market_fill' : 'market_fallback') : 'limit_triggered';
      // The server re-fetches the price and re-checks the trigger before filling.
      const result = await paperTrade({ action: 'stock_fill_order', order_id: order.id });
      if (result?.fill_price) currentPriceInr = Number(result.fill_price);
      logTradePrice({ market: 'stock', symbol: order.symbol, side: order.side, price: currentPriceInr, timestamp: fresh.timestamp, source: fresh.source, reason } as any);
      const filled = result?.result === 'success';
      if (filled) {
        if (useFallback) {
          try { toast.success(`Order modified to market price`, { description: `${displayStockSymbol(order.symbol)} filled at ${formatINR(currentPriceInr)}` }); } catch {}
        }
        notifyLimitFill({
          symbol: order.symbol, stockName: order.stockName, side: order.side,
          quantity: order.quantity, limitPrice: order.limitPrice,
          fillPrice: currentPriceInr, orderId: order.id,
          priceCurrency: order.priceCurrency,
          fxRateAtPlacement: order.fxRateAtPlacement,
        });
      }
      return filled;
    }));

    if (results.some((result) => result.status === 'fulfilled' && result.value)) {
      await get().loadFromDB();
      window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: get().balance, lockedBalance: get().lockedBalance } }));
    }
  },

  closePosition: async (positionId) => {
    set({ lastTradeOutcome: null });
    const userId = await getUserId();
    if (!userId) return false;

    const state = get();
    const pos = state.positions.find(p => p.id === positionId);
    if (!pos) return false;
    const data = await fetchYahooFinanceData(pos.yahooSymbol || pos.symbol, 'SD_1D', false, undefined, true, !!pos.yahooSymbol);
    const sessionOpen = isStockMarketOpen(pos.yahooSymbol || data.symbol);
    const isHoliday = sessionOpen && isLikelyMarketHoliday(data, pos.yahooSymbol || data.symbol);
    if (!sessionOpen || isHoliday) {
      const last = lastKnownStockPrice(data);
      if (!last) throw new Error('Last price unavailable. Please refresh and try again.');
      const isUS = pos.yahooSymbol ? !isIndianYahooSymbol(pos.yahooSymbol) : false;
      const lastInr = isUS ? last.price * latestUsdToInr : last.price;
      const placed = await get().placeLimitSellOrder(pos.symbol, pos.yahooSymbol, pos.symbol, lastInr, pos.quantity, { expiresAtOverride: null, timeoutAtOverride: null });
      const reason: 'holiday' | 'weekend' | 'closed' = isHoliday
        ? 'holiday'
        : (() => {
            const wk = new Date().toLocaleString('en-US', { weekday: 'short', timeZone: isIndianYahooSymbol(pos.yahooSymbol) ? 'Asia/Kolkata' : 'America/New_York' });
            return (wk === 'Sat' || wk === 'Sun') ? 'weekend' : 'closed';
          })();
      set({ lastTradeOutcome: { ok: placed, queued: placed, reason } });
      return placed;
    }
    const res = await paperTrade({ action: 'stock_close', position_id: positionId, trade_id: crypto.randomUUID() });
    logTradePrice({ market: 'stock', symbol: pos.symbol, side: 'sell', price: Number(res.price), timestamp: Date.now(), source: 'live-api' });
    window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: Number(res.balance) } }));
    await get().loadFromDB();
    set({ lastTradeOutcome: { ok: true, queued: false } });
    return true;
  },

  placeBracketOrder: async (symbol, yahooSymbol, stockName, _entryPrice, quantity, stopLossPrice, targetPrice) => {
    if (!requireAuth('Bracket Orders', 'Sign in to place bracket orders.')) return false;
    const userId = await getUserId();
    if (!userId) return false;
    // Server prices the entry itself; only the user's SL/TP levels are sent.
    await paperTrade({
      action: 'stock_bracket', symbol, yahoo_symbol: yahooSymbol || null, stock_name: stockName || symbol,
      quantity, stop_loss_price: stopLossPrice, target_price: targetPrice,
    });
    await get().loadFromDB();
    window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: get().balance, lockedBalance: get().lockedBalance } }));
    return true;
  },

  modifySlTp: async (orderId, newPrice) => {
    const userId = await getUserId();
    if (!userId) return false;

    const { data, error } = await (supabase as any).rpc('modify_sl_tp', {
      _user_id: userId,
      _order_id: orderId,
      _new_price: newPrice,
    });
    if (error) throw error;
    if (data?.error) throw new Error(String(data.error).replace(/_/g, ' '));

    await get().loadFromDB();
    return true;
  },
}), {
  name: 'trading-store',
  version: 2,
  migrate: (persistedState: any) => {
    const state = persistedState as Partial<TradingState>;
    const previousInitial = Number(state.initialBalance);
    const previousBalance = Number(state.balance);
    const excessInitial = Number.isFinite(previousInitial) && previousInitial > SIMULATION_INITIAL_BALANCE
      ? previousInitial - SIMULATION_INITIAL_BALANCE
      : 0;

    const adjustedBalance = Number.isFinite(previousBalance) && excessInitial > 0
      ? Math.max(previousBalance - excessInitial, 0)
      : previousBalance;

    return {
      ...state,
      initialBalance: SIMULATION_INITIAL_BALANCE,
      lockedBalance: Number(state.lockedBalance || 0),
      limitOrders: Array.isArray(state.limitOrders) ? state.limitOrders : [],
      balance: Number.isFinite(adjustedBalance)
        ? Math.min(adjustedBalance, SIMULATION_INITIAL_BALANCE)
        : state.balance,
    };
  },
  partialize: (state) => ({
    balance: state.balance,
    lockedBalance: state.lockedBalance,
    initialBalance: state.initialBalance,
    positions: state.positions,
    trades: state.trades,
    limitOrders: state.limitOrders,
    selectedSymbol: state.selectedSymbol,
    selectedTimeframe: state.selectedTimeframe,
    watchlist: state.watchlist,
    watchlistLoaded: state.watchlistLoaded,
    marketRegion: state.marketRegion,
  }),
}));

if (typeof window !== 'undefined') {
  window.addEventListener('portfolio-balance-updated', ((event: CustomEvent<{ balance: number }>) => {
    const balance = event.detail?.balance;
    const lockedBalance = (event.detail as any)?.lockedBalance;
    if (typeof balance === 'number' || typeof lockedBalance === 'number') {
      useTradingStore.setState({
        ...(typeof balance === 'number' ? { balance } : {}),
        ...(typeof lockedBalance === 'number' ? { lockedBalance } : {}),
      });
    }
  }) as EventListener);
}
