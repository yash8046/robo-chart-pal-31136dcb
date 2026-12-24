import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { supabase } from '@/integrations/supabase/client';
import { coalesce } from '@/lib/coalesce';
import { currentUser } from '@/lib/currentUser';
import { getActiveCurrency, getCachedUsdToInrRate, getUsdToInrRate, subscribeToRate, VIRTUAL_USD_INR_RATE } from '@/lib/exchangeRate';
import { useTradingStore } from '@/stores/tradingStore';
import { keepNewerPrice } from '@/lib/positionValue';
import { fetchLiveTicker, fetchAllTickers } from '@/lib/binanceApi';
import { logTradePrice } from '@/lib/tradePriceSafety';
import { isFeatureEnabled } from '@/lib/featureFlags';
import { requireAuth } from '@/lib/guestMode';
import { tradingLedger } from '@/lib/localDb/storeAdapter';
import { moveToCloudLedger } from '@/lib/localDb/upgradeSync';
import { paperTrade, isTradeSuccess } from '@/lib/paperTradeApi';
import { placeLocalMarketBuy, placeLocalMarketSell, listLocalPositions, listLocalTrades, getLocalBalance } from '@/lib/localDb/tradingRepo';
import { GUEST_USER_ID } from '@/lib/localDb/schema';

export interface CryptoPosition {
  id: string;
  pair: string;
  side: 'long' | 'short';
  entryPrice: number;
  quantity: number;
  currentPrice: number;
  /** When `currentPrice` was last read from the market. */
  priceAt?: number;
  timestamp: number;
  totalBuyCharges?: number;
  displayCurrency?: 'INR' | 'USD';
}

export interface CryptoTrade {
  id: string;
  pair: string;
  side: 'buy' | 'sell';
  price: number;
  quantity: number;
  total: number;
  timestamp: number;
  pnl?: number;
  charges?: number;
  netAmount?: number;
  mode?: 'regular' | 'sip';
}

export type CryptoOrderCategory = 'limit' | 'bracket' | 'stop_loss' | 'target';

export interface CryptoLimitOrder {
  id: string;
  pair: string;
  side: 'buy' | 'sell';
  limitPriceUsd: number;
  limitPriceInr: number;
  quantity: number;
  status: 'pending' | 'filled' | 'cancelled' | 'expired';
  createdAt: number;
  expiresAt: number;
  filledAt?: number;
  filledPriceUsd?: number;
  cancelReason?: string;
  /** INR cash locked from the simulated balance (buy orders only). */
  lockedAmountInr?: number;
  /** Account-currency value used for fills, separate from live FX market quotes. */
  accountPriceInr?: number;
  displayCurrency?: 'INR' | 'USD';
  /** Bracket-order fields (mirror of stock bracket flow). */
  orderCategory?: CryptoOrderCategory;
  bracketGroupId?: string;
  parentOrderId?: string;
  stopLossPriceUsd?: number;
  targetPriceUsd?: number;
}

interface CryptoExecutionOptions {
  executionPriceUsd?: number;
  executionAccountPriceInr?: number;
  executionDisplayCurrency?: 'INR' | 'USD';
}

function cryptoAccountPriceInr(usdPrice: number, currency: 'INR' | 'USD', usdToInr: number): number {
  return currency === 'USD' ? usdPrice * VIRTUAL_USD_INR_RATE : usdPrice * usdToInr;
}

export function cryptoStoredPriceToUsd(accountPriceInr: number, currency: 'INR' | 'USD' | undefined, usdToInr: number): number {
  return currency === 'USD'
    ? accountPriceInr / VIRTUAL_USD_INR_RATE
    : usdToInr > 0 ? accountPriceInr / usdToInr : 0;
}

function inferCryptoPositionCurrency(position: Pick<CryptoPosition, 'displayCurrency'> | undefined): 'INR' | 'USD' {
  return position?.displayCurrency === 'USD' ? 'USD' : getActiveCurrency();
}



function applyServerBalance(res: Record<string, any>) {
  const balance = Number(res?.balance);
  const locked = Number(res?.locked_balance);
  if (!Number.isFinite(balance)) return;
  const patch: Record<string, number> = { balance };
  if (Number.isFinite(locked)) patch.lockedBalance = locked;
  useTradingStore.setState(patch as any);
  useCryptoStore.setState({ balance });
  window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: patch }));
}

function mapServerCryptoOrder(o: any): CryptoLimitOrder {
  const status = o.status === 'failed' ? 'cancelled' : o.status;
  return {
    id: o.id,
    pair: o.pair,
    side: o.side,
    limitPriceUsd: Number(o.limit_price_usd),
    limitPriceInr: Number(o.account_price_inr),
    quantity: Number(o.quantity),
    status,
    createdAt: new Date(o.created_at).getTime(),
    expiresAt: new Date(o.expires_at).getTime(),
    filledAt: o.filled_at ? new Date(o.filled_at).getTime() : undefined,
    filledPriceUsd: o.fill_price_usd == null ? undefined : Number(o.fill_price_usd),
    cancelReason: o.cancel_reason ?? undefined,
    lockedAmountInr: Number(o.locked_amount) || undefined,
    accountPriceInr: Number(o.account_price_inr),
    displayCurrency: o.display_currency === 'USD' ? 'USD' : 'INR',
    orderCategory: o.order_category,
    bracketGroupId: o.bracket_group_id ?? undefined,
    parentOrderId: o.parent_order_id ?? undefined,
    stopLossPriceUsd: o.stop_loss_price_usd == null ? undefined : Number(o.stop_loss_price_usd),
    targetPriceUsd: o.target_price_usd == null ? undefined : Number(o.target_price_usd),
  };
}

/**
 * Older app versions kept crypto limit orders only on the device. Move any
 * still-pending ones to the server once; the server releases at most the cash
 * those orders really reserved before re-reserving it for the moved order.
 */
async function migrateLegacyDeviceOrders(get: () => CryptoState, set: (p: Partial<CryptoState>) => void) {
  const userId = await getUserId();
  if (!userId) return;
  const flag = `crypto-orders-migrated:${userId}`;
  try { if (localStorage.getItem(flag)) return; } catch { return; }
  const legacy = get().limitOrders.filter((o) => o.status === 'pending');
  for (const o of legacy) {
    try {
      await paperTrade({
        action: 'crypto_place_order', order_id: o.id, pair: o.pair,
        side: o.orderCategory === 'bracket' ? 'buy' : o.side,
        category: o.orderCategory ?? 'limit', limit_price_usd: o.limitPriceUsd, quantity: o.quantity,
        ttl_ms: Math.max(60_000, Math.min(o.expiresAt - Date.now(), 30 * 86400_000)),
        display_currency: o.displayCurrency, stop_loss_price_usd: o.stopLossPriceUsd, target_price_usd: o.targetPriceUsd,
        bracket_group_id: o.orderCategory === 'bracket' ? undefined : o.bracketGroupId,
        legacy_locked_amount: o.side === 'buy' ? (o.lockedAmountInr || 0) : 0,
      });
    } catch (e) {
      console.warn('[crypto] legacy order not migrated', o.id, e);
    }
  }
  set({ limitOrders: [] });
  try { localStorage.setItem(flag, '1'); } catch { /* ignore */ }
}

function notifyCryptoFill(order: CryptoLimitOrder, res: Record<string, any>) {
  getUserId().then((userId) => {
    if (!userId) return;
    const cat = order.orderCategory;
    const eventId = cat === 'stop_loss' ? 'stop_loss_hit' : cat === 'target' ? 'take_profit_hit' : 'limit_executed';
    const label = cat === 'stop_loss' ? 'Stop loss hit' : cat === 'target' ? 'Take profit hit' : 'Limit order executed';
    const pushCategory = cat === 'stop_loss' ? 'stop_loss_hit' : cat === 'target' ? 'take_profit_hit' : 'limit_filled';
    const fillUsd = Number(res.fill_price_usd);
    const fillInr = Number(res.price);
    const usdView = (order.displayCurrency || getActiveCurrency()) === 'USD';
    supabase.functions.invoke('send-push', {
      body: {
        user_ids: [userId],
        title: `${label}: ${order.pair}`,
        body: `${order.side === 'buy' ? 'Bought' : 'Sold'} ${order.quantity} @ ${usdView ? `$${fillUsd.toFixed(2)}` : `₹${fillInr.toFixed(2)}`}`,
        category: pushCategory,
        ignore_quiet_hours: true,
        ignore_daily_cap: true,
        data: {
          type: 'crypto_order_filled', crypto_event: eventId, pair: order.pair, orderId: order.id,
          dedupe_key: `crypto_fill:${order.id}`, url: `/crypto/${encodeURIComponent(order.pair)}`,
        },
      },
    }).catch(() => {});
  }).catch(() => {});
}

export interface CryptoPair {
  symbol: string;
  label: string;
  baseAsset: string;
  quoteAsset: string;
}

export const CRYPTO_PAIRS: CryptoPair[] = [
  { symbol: 'BTCUSDT', label: 'BTC/USDT', baseAsset: 'BTC', quoteAsset: 'USDT' },
  { symbol: 'ETHUSDT', label: 'ETH/USDT', baseAsset: 'ETH', quoteAsset: 'USDT' },
  { symbol: 'BNBUSDT', label: 'BNB/USDT', baseAsset: 'BNB', quoteAsset: 'USDT' },
  { symbol: 'SOLUSDT', label: 'SOL/USDT', baseAsset: 'SOL', quoteAsset: 'USDT' },
  { symbol: 'XRPUSDT', label: 'XRP/USDT', baseAsset: 'XRP', quoteAsset: 'USDT' },
  { symbol: 'DOGEUSDT', label: 'DOGE/USDT', baseAsset: 'DOGE', quoteAsset: 'USDT' },
  { symbol: 'ADAUSDT', label: 'ADA/USDT', baseAsset: 'ADA', quoteAsset: 'USDT' },
  { symbol: 'AVAXUSDT', label: 'AVAX/USDT', baseAsset: 'AVAX', quoteAsset: 'USDT' },
  { symbol: 'DOTUSDT', label: 'DOT/USDT', baseAsset: 'DOT', quoteAsset: 'USDT' },
  { symbol: 'POLUSDT', label: 'POL/USDT', baseAsset: 'POL', quoteAsset: 'USDT' },
  { symbol: 'LINKUSDT', label: 'LINK/USDT', baseAsset: 'LINK', quoteAsset: 'USDT' },
  { symbol: 'LTCUSDT', label: 'LTC/USDT', baseAsset: 'LTC', quoteAsset: 'USDT' },
  { symbol: 'UNIUSDT', label: 'UNI/USDT', baseAsset: 'UNI', quoteAsset: 'USDT' },
  { symbol: 'ATOMUSDT', label: 'ATOM/USDT', baseAsset: 'ATOM', quoteAsset: 'USDT' },
  { symbol: 'NEARUSDT', label: 'NEAR/USDT', baseAsset: 'NEAR', quoteAsset: 'USDT' },
  { symbol: 'APTUSDT', label: 'APT/USDT', baseAsset: 'APT', quoteAsset: 'USDT' },
  { symbol: 'ARBUSDT', label: 'ARB/USDT', baseAsset: 'ARB', quoteAsset: 'USDT' },
  { symbol: 'OPUSDT', label: 'OP/USDT', baseAsset: 'OP', quoteAsset: 'USDT' },
  { symbol: 'SUIUSDT', label: 'SUI/USDT', baseAsset: 'SUI', quoteAsset: 'USDT' },
  { symbol: 'SHIBUSDT', label: 'SHIB/USDT', baseAsset: 'SHIB', quoteAsset: 'USDT' },
  { symbol: 'TRXUSDT', label: 'TRX/USDT', baseAsset: 'TRX', quoteAsset: 'USDT' },
  { symbol: 'PEPEUSDT', label: 'PEPE/USDT', baseAsset: 'PEPE', quoteAsset: 'USDT' },
  { symbol: 'SUSDT', label: 'S/USDT', baseAsset: 'S', quoteAsset: 'USDT' },
  { symbol: 'FILUSDT', label: 'FIL/USDT', baseAsset: 'FIL', quoteAsset: 'USDT' },
  { symbol: 'AAVEUSDT', label: 'AAVE/USDT', baseAsset: 'AAVE', quoteAsset: 'USDT' },
  { symbol: 'INJUSDT', label: 'INJ/USDT', baseAsset: 'INJ', quoteAsset: 'USDT' },
  { symbol: 'RENDERUSDT', label: 'RENDER/USDT', baseAsset: 'RENDER', quoteAsset: 'USDT' },
  { symbol: 'FETUSDT', label: 'FET/USDT', baseAsset: 'FET', quoteAsset: 'USDT' },
  { symbol: 'WIFUSDT', label: 'WIF/USDT', baseAsset: 'WIF', quoteAsset: 'USDT' },
  { symbol: 'JUPUSDT', label: 'JUP/USDT', baseAsset: 'JUP', quoteAsset: 'USDT' },
  { symbol: 'ONDOUSDT', label: 'ONDO/USDT', baseAsset: 'ONDO', quoteAsset: 'USDT' },
  { symbol: 'ENAUSDT', label: 'ENA/USDT', baseAsset: 'ENA', quoteAsset: 'USDT' },
  { symbol: 'TIAUSDT', label: 'TIA/USDT', baseAsset: 'TIA', quoteAsset: 'USDT' },
  { symbol: 'SEIUSDT', label: 'SEI/USDT', baseAsset: 'SEI', quoteAsset: 'USDT' },
  { symbol: 'STXUSDT', label: 'STX/USDT', baseAsset: 'STX', quoteAsset: 'USDT' },
  { symbol: 'IMXUSDT', label: 'IMX/USDT', baseAsset: 'IMX', quoteAsset: 'USDT' },
  { symbol: 'GRTUSDT', label: 'GRT/USDT', baseAsset: 'GRT', quoteAsset: 'USDT' },
  { symbol: 'SANDUSDT', label: 'SAND/USDT', baseAsset: 'SAND', quoteAsset: 'USDT' },
  { symbol: 'MANAUSDT', label: 'MANA/USDT', baseAsset: 'MANA', quoteAsset: 'USDT' },
  { symbol: 'AXSUSDT', label: 'AXS/USDT', baseAsset: 'AXS', quoteAsset: 'USDT' },
  { symbol: 'GALAUSDT', label: 'GALA/USDT', baseAsset: 'GALA', quoteAsset: 'USDT' },
  { symbol: 'CHZUSDT', label: 'CHZ/USDT', baseAsset: 'CHZ', quoteAsset: 'USDT' },
  { symbol: 'FLOWUSDT', label: 'FLOW/USDT', baseAsset: 'FLOW', quoteAsset: 'USDT' },
  { symbol: 'ALGOUSDT', label: 'ALGO/USDT', baseAsset: 'ALGO', quoteAsset: 'USDT' },
  { symbol: 'XLMUSDT', label: 'XLM/USDT', baseAsset: 'XLM', quoteAsset: 'USDT' },
  { symbol: 'VETUSDT', label: 'VET/USDT', baseAsset: 'VET', quoteAsset: 'USDT' },
  { symbol: 'HBARUSDT', label: 'HBAR/USDT', baseAsset: 'HBAR', quoteAsset: 'USDT' },
  { symbol: 'ICPUSDT', label: 'ICP/USDT', baseAsset: 'ICP', quoteAsset: 'USDT' },
  { symbol: 'EGLDUSDT', label: 'EGLD/USDT', baseAsset: 'EGLD', quoteAsset: 'USDT' },
  { symbol: 'XTZUSDT', label: 'XTZ/USDT', baseAsset: 'XTZ', quoteAsset: 'USDT' },
  { symbol: 'THETAUSDT', label: 'THETA/USDT', baseAsset: 'THETA', quoteAsset: 'USDT' },
  { symbol: 'BCHUSDT', label: 'BCH/USDT', baseAsset: 'BCH', quoteAsset: 'USDT' },
  { symbol: 'ETCUSDT', label: 'ETC/USDT', baseAsset: 'ETC', quoteAsset: 'USDT' },
  { symbol: 'NEOUSDT', label: 'NEO/USDT', baseAsset: 'NEO', quoteAsset: 'USDT' },
  { symbol: 'IOTAUSDT', label: 'IOTA/USDT', baseAsset: 'IOTA', quoteAsset: 'USDT' },
  { symbol: 'ZECUSDT', label: 'ZEC/USDT', baseAsset: 'ZEC', quoteAsset: 'USDT' },
  { symbol: 'DASHUSDT', label: 'DASH/USDT', baseAsset: 'DASH', quoteAsset: 'USDT' },
  { symbol: 'COMPUSDT', label: 'COMP/USDT', baseAsset: 'COMP', quoteAsset: 'USDT' },
  { symbol: 'SKYUSDT', label: 'SKY/USDT', baseAsset: 'SKY', quoteAsset: 'USDT' },
  { symbol: 'SNXUSDT', label: 'SNX/USDT', baseAsset: 'SNX', quoteAsset: 'USDT' },
  { symbol: 'CRVUSDT', label: 'CRV/USDT', baseAsset: 'CRV', quoteAsset: 'USDT' },
  { symbol: 'SUSHIUSDT', label: 'SUSHI/USDT', baseAsset: 'SUSHI', quoteAsset: 'USDT' },
  { symbol: '1INCHUSDT', label: '1INCH/USDT', baseAsset: '1INCH', quoteAsset: 'USDT' },
  { symbol: 'YFIUSDT', label: 'YFI/USDT', baseAsset: 'YFI', quoteAsset: 'USDT' },
  { symbol: 'DYDXUSDT', label: 'DYDX/USDT', baseAsset: 'DYDX', quoteAsset: 'USDT' },
  { symbol: 'LDOUSDT', label: 'LDO/USDT', baseAsset: 'LDO', quoteAsset: 'USDT' },
  { symbol: 'RUNEUSDT', label: 'RUNE/USDT', baseAsset: 'RUNE', quoteAsset: 'USDT' },
  { symbol: 'KAVAUSDT', label: 'KAVA/USDT', baseAsset: 'KAVA', quoteAsset: 'USDT' },
  { symbol: 'ZILUSDT', label: 'ZIL/USDT', baseAsset: 'ZIL', quoteAsset: 'USDT' },
  { symbol: 'ENJUSDT', label: 'ENJ/USDT', baseAsset: 'ENJ', quoteAsset: 'USDT' },
  { symbol: 'BATUSDT', label: 'BAT/USDT', baseAsset: 'BAT', quoteAsset: 'USDT' },
  { symbol: 'ZRXUSDT', label: 'ZRX/USDT', baseAsset: 'ZRX', quoteAsset: 'USDT' },
  { symbol: 'QTUMUSDT', label: 'QTUM/USDT', baseAsset: 'QTUM', quoteAsset: 'USDT' },
  { symbol: 'ONTUSDT', label: 'ONT/USDT', baseAsset: 'ONT', quoteAsset: 'USDT' },
  { symbol: 'IOSTUSDT', label: 'IOST/USDT', baseAsset: 'IOST', quoteAsset: 'USDT' },
  { symbol: 'CELOUSDT', label: 'CELO/USDT', baseAsset: 'CELO', quoteAsset: 'USDT' },
  { symbol: 'ROSEUSDT', label: 'ROSE/USDT', baseAsset: 'ROSE', quoteAsset: 'USDT' },
  { symbol: 'ANKRUSDT', label: 'ANKR/USDT', baseAsset: 'ANKR', quoteAsset: 'USDT' },
  { symbol: 'AUDIOUSDT', label: 'AUDIO/USDT', baseAsset: 'AUDIO', quoteAsset: 'USDT' },
  { symbol: 'BLURUSDT', label: 'BLUR/USDT', baseAsset: 'BLUR', quoteAsset: 'USDT' },
  { symbol: 'BONKUSDT', label: 'BONK/USDT', baseAsset: 'BONK', quoteAsset: 'USDT' },
  { symbol: 'FLOKIUSDT', label: 'FLOKI/USDT', baseAsset: 'FLOKI', quoteAsset: 'USDT' },
  { symbol: 'PYTHUSDT', label: 'PYTH/USDT', baseAsset: 'PYTH', quoteAsset: 'USDT' },
  { symbol: 'JTOUSDT', label: 'JTO/USDT', baseAsset: 'JTO', quoteAsset: 'USDT' },
  { symbol: 'TAOUSDT', label: 'TAO/USDT', baseAsset: 'TAO', quoteAsset: 'USDT' },
  { symbol: 'WLDUSDT', label: 'WLD/USDT', baseAsset: 'WLD', quoteAsset: 'USDT' },
  { symbol: 'STRKUSDT', label: 'STRK/USDT', baseAsset: 'STRK', quoteAsset: 'USDT' },
  { symbol: 'PIXELUSDT', label: 'PIXEL/USDT', baseAsset: 'PIXEL', quoteAsset: 'USDT' },
  { symbol: 'PORTALUSDT', label: 'PORTAL/USDT', baseAsset: 'PORTAL', quoteAsset: 'USDT' },
  { symbol: 'AIUSDT', label: 'AI/USDT', baseAsset: 'AI', quoteAsset: 'USDT' },
  { symbol: 'ARKMUSDT', label: 'ARKM/USDT', baseAsset: 'ARKM', quoteAsset: 'USDT' },
  { symbol: 'CYBERUSDT', label: 'CYBER/USDT', baseAsset: 'CYBER', quoteAsset: 'USDT' },
  { symbol: 'MASKUSDT', label: 'MASK/USDT', baseAsset: 'MASK', quoteAsset: 'USDT' },
  { symbol: 'GMTUSDT', label: 'GMT/USDT', baseAsset: 'GMT', quoteAsset: 'USDT' },
  { symbol: 'APEUSDT', label: 'APE/USDT', baseAsset: 'APE', quoteAsset: 'USDT' },
];

/**
 * Remote catalog support — new coins can be added (or retired) from the backend
 * `crypto_pairs` table without shipping a new Android build. The bundled list
 * above is only the offline fallback; remote rows are merged into the SAME
 * array reference so every existing `CRYPTO_PAIRS` import picks them up.
 */
export interface RemoteCryptoPairRow {
  symbol: string;
  label: string | null;
  base_asset: string | null;
  quote_asset: string | null;
  sort_order?: number | null;
  is_active?: boolean | null;
}

const CRYPTO_PAIRS_CACHE_KEY = 'algoinsight.catalog.crypto_pairs.v1';

export function applyRemoteCryptoPairs(rows: RemoteCryptoPairRow[]) {
  if (!Array.isArray(rows) || rows.length === 0) return;

  const merged = new Map<string, CryptoPair>();
  CRYPTO_PAIRS.forEach(p => merged.set(p.symbol.toUpperCase(), p));

  for (const row of rows) {
    const symbol = String(row?.symbol || '').toUpperCase();
    if (!symbol) continue;
    if (row.is_active === false) { merged.delete(symbol); continue; }
    const quote = (row.quote_asset || 'USDT').toUpperCase();
    const base = (row.base_asset || symbol.replace(new RegExp(`${quote}$`), '')).toUpperCase();
    merged.set(symbol, {
      symbol,
      label: row.label || `${base}/${quote}`,
      baseAsset: base,
      quoteAsset: quote,
    });
  }

  const next = Array.from(merged.values());
  CRYPTO_PAIRS.length = 0;
  CRYPTO_PAIRS.push(...next);
}

export function cacheRemoteCryptoPairs(rows: RemoteCryptoPairRow[]) {
  try { localStorage.setItem(CRYPTO_PAIRS_CACHE_KEY, JSON.stringify(rows)); } catch { /* ignore */ }
}

// Apply the last known remote catalog synchronously at module load so the very
// first render (even offline) already includes newly added coins.
try {
  const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CRYPTO_PAIRS_CACHE_KEY) : null;
  if (raw) applyRemoteCryptoPairs(JSON.parse(raw));
} catch { /* ignore */ }



async function getUserId(): Promise<string | null> {
  return (await currentUser())?.id ?? null;
}

const SIMULATION_INITIAL_BALANCE = 10000000;

interface CryptoState {
  balance: number;
  initialBalance: number;
  selectedPair: string;
  selectedInterval: string;
  positions: CryptoPosition[];
  trades: CryptoTrade[];
  limitOrders: CryptoLimitOrder[];
  usdToInr: number;
  setSelectedPair: (pair: string) => void;
  setSelectedInterval: (interval: string) => void;
  executeTrade: (pair: string, side: 'buy' | 'sell', price: number, quantity: number, options?: CryptoExecutionOptions) => Promise<boolean>;
  updatePositionPrice: (pair: string, price: number) => void;
  loadExchangeRate: () => Promise<void>;
  loadFromDB: () => Promise<void>;
  placeLimitOrder: (pair: string, limitPriceUsd: number, quantity: number, ttlMs?: number, side?: 'buy' | 'sell') => Promise<CryptoLimitOrder | null>;
  placeBracketOrder: (pair: string, entryPriceUsd: number, quantity: number, stopLossPriceUsd: number, targetPriceUsd: number, ttlMs?: number) => Promise<CryptoLimitOrder | null>;
  placeSellBracketOnHolding: (pair: string, quantity: number, stopLossPriceUsd: number, targetPriceUsd: number, ttlMs?: number) => Promise<CryptoLimitOrder | null>;
  cancelLimitOrder: (id: string, reason?: string) => Promise<void>;
  checkLimitOrders: () => Promise<void>;
  loadLimitOrders: () => Promise<void>;

}

let cryptoCheckInFlight: Promise<void> | null = null;

export const useCryptoStore = create<CryptoState>()(persist((set, get) => ({
  balance: SIMULATION_INITIAL_BALANCE,
  initialBalance: SIMULATION_INITIAL_BALANCE,
  selectedPair: 'BTCUSDT',
  selectedInterval: '5m',
  positions: [],
  trades: [],
  limitOrders: [],
  // BUG-02 fix: share the single cached FX fallback with exchangeRate.ts
  // (was 84.5, drifted from the 85.5 in exchangeRate.ts and caused tiny but
  // consistent P&L mismatches between stock and crypto stores on cold start).
  usdToInr: getCachedUsdToInrRate(),

  setSelectedPair: (pair) => set({ selectedPair: pair }),
  setSelectedInterval: (interval) => set({ selectedInterval: interval }),

  loadExchangeRate: async () => {
    const rate = await getUsdToInrRate();
    set({ usdToInr: rate });
    // Subscribe to live rate updates
    subscribeToRate((newRate) => set({ usdToInr: newRate }));
  },

  loadFromDB: coalesce(async () => {
    try {
      const userId = await getUserId();
      if (await tradingLedger(userId) === 'device') {
        const localUid = userId ?? GUEST_USER_ID;
        const bal = await getLocalBalance(localUid);
        const sharedBalance = Number(bal.balance);
        const sharedInitialBalance = Number(bal.initial_balance);
        const sharedLocked = Number(bal.locked_balance || 0);
        set({ balance: sharedBalance, initialBalance: sharedInitialBalance });
        useTradingStore.setState({ balance: sharedBalance, initialBalance: sharedInitialBalance, lockedBalance: sharedLocked });
        const localPos = await listLocalPositions(localUid, 'crypto');
        const localTrades = await listLocalTrades(localUid, 'crypto');
        set({
          positions: localPos.map((p: any) => keepNewerPrice<CryptoPosition>({
            id: p.id,
            pair: p.symbol,
            side: 'long' as const,
            entryPrice: Number(p.entry_price ?? p.price ?? 0),
            quantity: Number(p.quantity ?? 0),
            currentPrice: Number(p.entry_price ?? p.price ?? 0),
            timestamp: new Date(p.created_at ?? Date.now()).getTime(),
            totalBuyCharges: Number((p as any).total_buy_charges ?? 0),
            displayCurrency: p.currency === 'USD' ? 'USD' : 'INR',
          }, p.updated_at, get().positions)),
          trades: localTrades.map((x) => ({
            id: x.id,
            pair: x.symbol,
            side: x.side,
            price: x.price,
            quantity: x.quantity,
            total: x.total,
            timestamp: new Date(x.executed_at).getTime(),
            pnl: x.pnl ?? undefined,
            charges: x.charges,
            netAmount: x.net_amount,
            mode: x.mode,
          })),
          limitOrders: [],
        });
        return;
      }

      const { data: balData, error: balError } = await supabase
        .from('portfolio_balance')
        .select('*')
        .eq('market', 'stock')
        .eq('user_id', userId)
        .maybeSingle();
      if (balError) throw balError;
      if (balData) {
        const sharedBalance = Number(balData.balance);
        const sharedInitialBalance = Number(balData.initial_balance);
        const sharedLocked = Number((balData as any).locked_balance || 0);
        set({ balance: sharedBalance, initialBalance: sharedInitialBalance });
        useTradingStore.setState({ balance: sharedBalance, initialBalance: sharedInitialBalance, lockedBalance: sharedLocked });
      }

      const { data: posData } = await supabase
        .from('paper_positions')
        .select('*')
        .eq('market', 'crypto')
        .eq('user_id', userId);
      if (posData) {
        set({
          positions: posData.map((p: any) => ({
            id: p.id,
            pair: p.symbol,
            side: p.side as 'long' | 'short',
            entryPrice: Number(p.entry_price),
            quantity: Number(p.quantity),
            currentPrice: Number(p.current_price) || Number(p.entry_price),
            timestamp: new Date(p.created_at).getTime(),
            totalBuyCharges: Number(p.total_buy_charges ?? 0),
            displayCurrency: p.currency === 'USD' ? 'USD' : 'INR',
          })),
        });
      }

      const [{ data: tradeData, error: tradeError }, { data: sipTxData, error: sipError }] = await Promise.all([
        supabase
          .from('paper_trades')
          .select('*')
          .eq('market', 'crypto')
          .eq('user_id', userId)
          .order('created_at', { ascending: false }),
        supabase
          .from('sip_transactions')
          .select('*')
          .eq('user_id', userId)
          .eq('status', 'success')
          .order('executed_at', { ascending: false }),
      ]);

      if (tradeError || sipError) throw tradeError ?? sipError;

      const baseTrades = (tradeData ?? []).map((t: any) => ({
        id: t.id,
        pair: t.symbol,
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

      const sipTrades = (sipTxData ?? [])
        .filter((s: any) => {
          const m = (s.metadata?.market || s.metadata?.asset_type || '').toString();
          return m === 'crypto';
        })
        .map((s: any) => {
          const m = (s.metadata && typeof s.metadata === 'object') ? s.metadata : {};
          const charges = Number(m.charges ?? 0);
          const netAmount = m.net_amount != null ? Number(m.net_amount) : undefined;
          return {
            id: `sip-${s.id}`,
            pair: s.symbol,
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

      const merged = [...baseTrades];
      for (const st of sipTrades) {
        const dup = merged.find(
          (t) =>
            t.mode === 'sip' &&
            t.pair === st.pair &&
            t.side === st.side &&
            Math.abs(t.timestamp - st.timestamp) < 5000,
        );
        if (!dup) merged.push(st);
      }
      merged.sort((a, b) => b.timestamp - a.timestamp);
      set({ trades: merged });
      await get().loadLimitOrders();

    } catch (e) {
      console.error('Failed to load crypto data from DB:', e);
    }
  }),

  updatePositionPrice: (pair, price) => {
    const { usdToInr } = get();
    set((s) => ({
      positions: s.positions.map((p) =>
        p.pair === pair
          ? { ...p, currentPrice: cryptoAccountPriceInr(price, inferCryptoPositionCurrency(p), usdToInr), timestamp: Date.now(), priceAt: Date.now() }
          : p
      ),
    }));
  },

  executeTrade: async (pair, side, _price, quantity, options) => {
    if (!isFeatureEnabled('crypto_enabled', true) || isFeatureEnabled('paper_trading_kill', false)) return false;
    const state = get();
    const pos = side === 'sell' ? state.positions.find((p) => p.pair === pair) : undefined;
    if (side === 'sell' && (!pos || quantity > pos.quantity)) return false;
    const displayCurrency = options?.executionDisplayCurrency ?? inferCryptoPositionCurrency(pos);

    // On-device path: fetch the live Binance price on-device,
    // write through the same Dexie tables that drive the stocks local
    // path. One shared balance row (market='stock') backs both markets
    // per the comment in src/lib/localDb/schema.ts.
    const userId = await getUserId();
    if (await tradingLedger(userId) === 'device') {
      const ticker = await fetchLiveTicker(pair).catch(() => null);
      if (!ticker?.price) return false;
      const rate = get().usdToInr || getCachedUsdToInrRate() || VIRTUAL_USD_INR_RATE;
      const priceInr = ticker.price * rate;
      try {
        const common = {
          user_id: userId ?? GUEST_USER_ID,
          market: 'crypto' as const,
          symbol: pair,
          yahoo_symbol: null,
          stock_name: pair,
          price: priceInr,
          quantity,
          currency: (displayCurrency === 'USD' ? 'USD' : 'INR') as 'INR' | 'USD',
          product: 'delivery' as const,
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
      logTradePrice({ market: 'crypto', symbol: pair, side, price: priceInr, timestamp: Date.now(), source: 'live-api' });
      await get().loadFromDB();
      return true;
    }

    // The server fetches the live price and checks available cash / holdings.
    const res = await paperTrade({
      action: 'crypto_market', side, pair, quantity,
      display_currency: displayCurrency,
      position_id: pos?.id ?? null,
      trade_id: crypto.randomUUID(),
    });
    if (!isTradeSuccess(res)) return false;
    logTradePrice({ market: 'crypto', symbol: pair, side, price: Number(res.price), timestamp: Date.now(), source: 'live-api' });
    applyServerBalance(res);
    await get().loadFromDB();
    return true;
  },

  placeLimitOrder: async (pair, limitPriceUsd, quantity, ttlMs = 7 * 24 * 60 * 60 * 1000, side = 'buy') => {
    if (!requireAuth('Limit Orders', 'Sign in to place crypto limit orders.')) return null;
    if (!(limitPriceUsd > 0) || !(quantity > 0)) return null;
    const id = crypto.randomUUID();
    const userId = await getUserId();
    if (!userId) return null;
    await moveToCloudLedger(userId);
    try {
      const res = await paperTrade({
        action: 'crypto_place_order', order_id: id, pair, side, category: 'limit',
        limit_price_usd: limitPriceUsd, quantity, ttl_ms: ttlMs, display_currency: getActiveCurrency(),
      });
      if (!isTradeSuccess(res)) return null;
      applyServerBalance(res);
    } catch (e) {
      console.warn('[crypto] limit order rejected', e);
      return null;
    }
    await get().loadLimitOrders();
    setTimeout(() => { get().checkLimitOrders().catch(() => {}); }, 50);
    return get().limitOrders.find((o) => o.id === id) ?? null;
  },

  placeBracketOrder: async (pair, entryPriceUsd, quantity, stopLossPriceUsd, targetPriceUsd, ttlMs = 7 * 24 * 60 * 60 * 1000) => {
    if (!requireAuth('Bracket Orders', 'Sign in to place crypto bracket orders.')) return null;
    if (!(entryPriceUsd > 0) || !(quantity > 0) || !(stopLossPriceUsd > 0) || !(targetPriceUsd > 0)) return null;
    if (!(stopLossPriceUsd < entryPriceUsd && entryPriceUsd < targetPriceUsd)) return null;
    const id = crypto.randomUUID();
    const userId = await getUserId();
    if (!userId) return null;
    await moveToCloudLedger(userId);
    try {
      const res = await paperTrade({
        action: 'crypto_place_order', order_id: id, pair, side: 'buy', category: 'bracket',
        limit_price_usd: entryPriceUsd, quantity, ttl_ms: ttlMs, display_currency: getActiveCurrency(),
        stop_loss_price_usd: stopLossPriceUsd, target_price_usd: targetPriceUsd,
      });
      if (!isTradeSuccess(res)) return null;
      applyServerBalance(res);
    } catch (e) {
      console.warn('[crypto] bracket order rejected', e);
      return null;
    }
    await get().loadLimitOrders();
    setTimeout(() => { get().checkLimitOrders().catch(() => {}); }, 50);
    return get().limitOrders.find((o) => o.id === id) ?? null;
  },

  // SL+TP exit on an existing held position: two pending sell legs sharing one group (OCO).
  placeSellBracketOnHolding: async (pair, quantity, stopLossPriceUsd, targetPriceUsd, ttlMs = 7 * 24 * 60 * 60 * 1000) => {
    if (!requireAuth('Bracket Orders', 'Sign in to place crypto bracket orders.')) return null;
    if (!(quantity > 0) || !(stopLossPriceUsd > 0) || !(targetPriceUsd > 0)) return null;
    const pos = get().positions.find((p) => p.pair === pair);
    if (!pos || pos.quantity < quantity) return null;
    const userId = await getUserId();
    if (!userId) return null;
    await moveToCloudLedger(userId);
    const groupId = crypto.randomUUID();
    const tpId = crypto.randomUUID();
    try {
      const base = { action: 'crypto_place_order', pair, side: 'sell', quantity, ttl_ms: ttlMs, bracket_group_id: groupId };
      const sl = await paperTrade({ ...base, category: 'stop_loss', limit_price_usd: stopLossPriceUsd });
      if (!isTradeSuccess(sl)) return null;
      await paperTrade({ ...base, order_id: tpId, category: 'target', limit_price_usd: targetPriceUsd });
    } catch (e) {
      console.warn('[crypto] sell bracket rejected', e);
      await get().loadLimitOrders();
      return null;
    }
    await get().loadLimitOrders();
    setTimeout(() => { get().checkLimitOrders().catch(() => {}); }, 50);
    return get().limitOrders.find((o) => o.id === tpId) ?? null;
  },

  cancelLimitOrder: async (id, reason) => {
    const userId = await getUserId();
    if (!userId) return;
    const { data, error } = await (supabase as any).rpc('pt_crypto_cancel_order', {
      _user_id: userId, _order_id: id, _reason: reason ?? 'user_cancelled', _status: 'cancelled',
    });
    if (error) throw error;
    if (Number(data?.released) > 0) await useTradingStore.getState().loadFromDB();
    await get().loadLimitOrders();
  },

  loadLimitOrders: async () => {
    const userId = await getUserId();
    if (!userId) return;
    await migrateLegacyDeviceOrders(get, set);
    const { data, error } = await (supabase as any)
      .from('crypto_limit_orders')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(200);
    if (error || !data) return;
    set({ limitOrders: (data as any[]).map(mapServerCryptoOrder) });
  },

  checkLimitOrders: async () => {
    // Serialize overlapping triggers (timer, post-place, manual refresh).
    if (cryptoCheckInFlight) return cryptoCheckInFlight;
    cryptoCheckInFlight = (async () => {
      const pending = get().limitOrders.filter((o) => o.status === 'pending');
      if (pending.length === 0) return;
      const now = Date.now();
      // Expired orders: the server releases reserved cash when asked to fill an expired order.
      const due: CryptoLimitOrder[] = pending.filter((o) => o.expiresAt <= now);
      const active = pending.filter((o) => o.expiresAt > now);
      if (active.length > 0) {
        let tickers: Map<string, any> | null = null;
        try { tickers = await fetchAllTickers(Array.from(new Set(active.map((o) => o.pair)))); } catch { tickers = null; }
        if (tickers) {
          for (const order of active) {
            const last = Number(tickers.get(order.pair.toUpperCase())?.lastPrice);
            if (!Number.isFinite(last) || last <= 0) continue;
            // Cheap local pre-check so we only ask the server when a trigger looks likely.
            const hit = order.orderCategory === 'stop_loss' ? last <= order.limitPriceUsd
              : order.side === 'sell' ? last >= order.limitPriceUsd : last <= order.limitPriceUsd;
            if (hit) due.push(order);
          }
        }
      }
      let changed = false;
      for (const order of due) {
        try {
          const res = await paperTrade({ action: 'crypto_fill_order', order_id: order.id });
          if (res?.result === 'success' && res?.order_id) {
            changed = true;
            notifyCryptoFill(order, res);
          } else if (res?.released !== undefined || res?.result === 'already_final_or_not_found') {
            changed = true;
          }
        } catch {
          // Skip; retried on the next tick.
        }
      }
      if (changed) {
        await Promise.all([get().loadLimitOrders(), get().loadFromDB(), useTradingStore.getState().loadFromDB()]);
      }
    })().finally(() => { cryptoCheckInFlight = null; });
    return cryptoCheckInFlight;
  },


}), {
  name: 'crypto-store',
  version: 3,
  migrate: (persistedState: any) => {
    const state = persistedState as Partial<CryptoState>;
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
      limitOrders: state.limitOrders ?? [],
      initialBalance: SIMULATION_INITIAL_BALANCE,
      balance: Number.isFinite(adjustedBalance)
        ? Math.min(adjustedBalance, SIMULATION_INITIAL_BALANCE)
        : state.balance,
    };
  },
  partialize: (state) => ({
    balance: state.balance,
    initialBalance: state.initialBalance,
    selectedPair: state.selectedPair,
    selectedInterval: state.selectedInterval,
    positions: state.positions,
    trades: state.trades,
    limitOrders: state.limitOrders,
    usdToInr: state.usdToInr,
  }),
}));

if (typeof window !== 'undefined') {
  window.addEventListener('portfolio-balance-updated', ((event: CustomEvent<{ balance: number }>) => {
    const balance = event.detail?.balance;
    if (typeof balance === 'number') {
      useCryptoStore.setState({ balance });
    }
  }) as EventListener);
}
