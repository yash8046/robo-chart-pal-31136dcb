import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { supabase } from '@/integrations/supabase/client';
import { getActiveCurrency, getCachedUsdToInrRate, getUsdToInrRate, subscribeToRate, VIRTUAL_USD_INR_RATE } from '@/lib/exchangeRate';
import { useTradingStore } from '@/stores/tradingStore';
import { fetchLiveTicker, fetchAllTickers } from '@/lib/binanceApi';
import { assertFreshCryptoTicker, logTradePrice } from '@/lib/tradePriceSafety';
import { isFeatureEnabled } from '@/lib/featureFlags';
import { calculateCharges, calculateRealizedPnL } from '@/lib/tradingCharges';
import { requireAuth } from '@/lib/guestMode';

export interface CryptoPosition {
  id: string;
  pair: string;
  side: 'long' | 'short';
  entryPrice: number;
  quantity: number;
  currentPrice: number;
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
  { symbol: 'MATICUSDT', label: 'MATIC/USDT', baseAsset: 'MATIC', quoteAsset: 'USDT' },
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
  { symbol: 'FTMUSDT', label: 'FTM/USDT', baseAsset: 'FTM', quoteAsset: 'USDT' },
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
  { symbol: 'EOSUSDT', label: 'EOS/USDT', baseAsset: 'EOS', quoteAsset: 'USDT' },
  { symbol: 'THETAUSDT', label: 'THETA/USDT', baseAsset: 'THETA', quoteAsset: 'USDT' },
  { symbol: 'BCHUSDT', label: 'BCH/USDT', baseAsset: 'BCH', quoteAsset: 'USDT' },
  { symbol: 'ETCUSDT', label: 'ETC/USDT', baseAsset: 'ETC', quoteAsset: 'USDT' },
  { symbol: 'NEOUSDT', label: 'NEO/USDT', baseAsset: 'NEO', quoteAsset: 'USDT' },
  { symbol: 'IOTAUSDT', label: 'IOTA/USDT', baseAsset: 'IOTA', quoteAsset: 'USDT' },
  { symbol: 'ZECUSDT', label: 'ZEC/USDT', baseAsset: 'ZEC', quoteAsset: 'USDT' },
  { symbol: 'DASHUSDT', label: 'DASH/USDT', baseAsset: 'DASH', quoteAsset: 'USDT' },
  { symbol: 'COMPUSDT', label: 'COMP/USDT', baseAsset: 'COMP', quoteAsset: 'USDT' },
  { symbol: 'MKRUSDT', label: 'MKR/USDT', baseAsset: 'MKR', quoteAsset: 'USDT' },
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
  { symbol: 'OMGUSDT', label: 'OMG/USDT', baseAsset: 'OMG', quoteAsset: 'USDT' },
  { symbol: 'QTUMUSDT', label: 'QTUM/USDT', baseAsset: 'QTUM', quoteAsset: 'USDT' },
  { symbol: 'WAVESUSDT', label: 'WAVES/USDT', baseAsset: 'WAVES', quoteAsset: 'USDT' },
  { symbol: 'ICXUSDT', label: 'ICX/USDT', baseAsset: 'ICX', quoteAsset: 'USDT' },
  { symbol: 'ONTUSDT', label: 'ONT/USDT', baseAsset: 'ONT', quoteAsset: 'USDT' },
  { symbol: 'IOSTUSDT', label: 'IOST/USDT', baseAsset: 'IOST', quoteAsset: 'USDT' },
  { symbol: 'CELOUSDT', label: 'CELO/USDT', baseAsset: 'CELO', quoteAsset: 'USDT' },
  { symbol: 'ROSEUSDT', label: 'ROSE/USDT', baseAsset: 'ROSE', quoteAsset: 'USDT' },
  { symbol: 'ANKRUSDT', label: 'ANKR/USDT', baseAsset: 'ANKR', quoteAsset: 'USDT' },
  { symbol: 'OCEANUSDT', label: 'OCEAN/USDT', baseAsset: 'OCEAN', quoteAsset: 'USDT' },
  { symbol: 'STORJUSDT', label: 'STORJ/USDT', baseAsset: 'STORJ', quoteAsset: 'USDT' },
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
  { symbol: 'NTRNUSDT', label: 'NTRN/USDT', baseAsset: 'NTRN', quoteAsset: 'USDT' },
  { symbol: 'AGIXUSDT', label: 'AGIX/USDT', baseAsset: 'AGIX', quoteAsset: 'USDT' },
  { symbol: 'MASKUSDT', label: 'MASK/USDT', baseAsset: 'MASK', quoteAsset: 'USDT' },
  { symbol: 'GMTUSDT', label: 'GMT/USDT', baseAsset: 'GMT', quoteAsset: 'USDT' },
  { symbol: 'APEUSDT', label: 'APE/USDT', baseAsset: 'APE', quoteAsset: 'USDT' },
  { symbol: 'LRCUSDT', label: 'LRC/USDT', baseAsset: 'LRC', quoteAsset: 'USDT' },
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
  const { data } = await supabase.auth.getUser();
  return data.user?.id ?? null;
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
  closePosition: (id: string) => Promise<boolean>;
  updatePositionPrice: (pair: string, price: number) => void;
  loadExchangeRate: () => Promise<void>;
  loadFromDB: () => Promise<void>;
  placeLimitOrder: (pair: string, limitPriceUsd: number, quantity: number, ttlMs?: number, side?: 'buy' | 'sell') => Promise<CryptoLimitOrder | null>;
  placeBracketOrder: (pair: string, entryPriceUsd: number, quantity: number, stopLossPriceUsd: number, targetPriceUsd: number, ttlMs?: number) => Promise<CryptoLimitOrder | null>;
  placeSellBracketOnHolding: (pair: string, quantity: number, stopLossPriceUsd: number, targetPriceUsd: number, ttlMs?: number) => Promise<CryptoLimitOrder | null>;
  cancelLimitOrder: (id: string, reason?: string) => Promise<void>;
  checkLimitOrders: () => Promise<void>;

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

  loadFromDB: async () => {
    try {
      const userId = await getUserId();
      if (!userId) return;

      const { data: balData } = await supabase
        .from('portfolio_balance')
        .select('*')
        .eq('market', 'stock')
        .eq('user_id', userId)
        .single();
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

      const [{ data: tradeData }, { data: sipTxData }] = await Promise.all([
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

    } catch (e) {
      console.error('Failed to load crypto data from DB:', e);
    }
  },

  updatePositionPrice: (pair, price) => {
    const { usdToInr } = get();
    set((s) => ({
      positions: s.positions.map((p) =>
        p.pair === pair
          ? { ...p, currentPrice: cryptoAccountPriceInr(price, inferCryptoPositionCurrency(p), usdToInr), timestamp: Date.now() }
          : p
      ),
    }));
  },

  executeTrade: async (pair, side, price, quantity, options) => {
    if (!requireAuth('Crypto Trading', 'Sign in to place crypto paper trades.')) return false;
    if (!isFeatureEnabled('crypto_enabled', true) || isFeatureEnabled('paper_trading_kill', false)) return false;
    const userId = await getUserId();
    if (!userId) return false;

    const state = get();
    const sharedBalance = useTradingStore.getState().balance;
    const displayCurrency = options?.executionDisplayCurrency ?? inferCryptoPositionCurrency(state.positions.find((p) => p.pair === pair));
    const forcedPrice = Number(options?.executionPriceUsd);
    const fresh = Number.isFinite(forcedPrice) && forcedPrice > 0
      ? { price: forcedPrice, timestamp: Date.now(), source: 'live-api' as const }
      : await fetchLiveTicker(pair)
        .then(assertFreshCryptoTicker)
        .catch((err) => {
          if (Number.isFinite(price) && price > 0) {
            console.warn('[TradeExecutionPrice] live crypto ticker unavailable, using current UI live price', { pair, err });
            return { price, timestamp: Date.now(), source: 'live-websocket' as const };
          }
          throw err;
        });
    const accountPrice = Number(options?.executionAccountPriceInr);
    const inrPrice = Number.isFinite(accountPrice) && accountPrice > 0
      ? accountPrice
      : cryptoAccountPriceInr(fresh.price, displayCurrency, state.usdToInr);
    logTradePrice({ market: 'crypto', symbol: pair, side, price: inrPrice, timestamp: fresh.timestamp, source: fresh.source });
    const total = inrPrice * quantity;
    const charges = calculateCharges({ market: 'crypto', notional: total, mode: 'regular' });
    if (side === 'buy' && total + charges.total > sharedBalance) return false;

    const trade: CryptoTrade = {
      id: crypto.randomUUID(),
      pair, side, price: inrPrice, quantity, total,
      timestamp: Date.now(),
      charges: charges.total,
      netAmount: side === 'buy' ? total + charges.total : total - charges.total,
      mode: 'regular',
    };

    const chargeCols = {
      charges: charges.total,
      charges_breakdown: { brokerage: charges.brokerage, exchange: charges.exchange, gst: charges.gst, slippage: charges.slippage },
      mode: 'regular',
    } as any;

    if (side === 'buy') {
      const pos: CryptoPosition = {
        id: crypto.randomUUID(),
        pair, side: 'long', entryPrice: inrPrice, quantity, currentPrice: inrPrice,
        timestamp: Date.now(),
        totalBuyCharges: charges.total,
        displayCurrency,
      };
      const newBalance = sharedBalance - (total + charges.total);
      set({
        balance: newBalance,
        positions: [...state.positions, pos],
        trades: [trade, ...state.trades],
      });

      const results = await Promise.all([
        supabase.from('paper_trades').insert({ id: trade.id, symbol: pair, side, price: inrPrice, quantity, total, net_amount: trade.netAmount, market: 'crypto', currency: displayCurrency, user_id: userId, ...chargeCols } as any),
        supabase.from('paper_positions').insert({ id: pos.id, symbol: pair, side: 'long', entry_price: inrPrice, quantity, current_price: inrPrice, total_buy_charges: charges.total, market: 'crypto', currency: displayCurrency, user_id: userId } as any),
        supabase.from('portfolio_balance').update({ balance: newBalance, updated_at: new Date().toISOString() }).eq('market', 'stock').eq('user_id', userId),
      ]);
      const failed = results.find(r => r.error);
      if (failed?.error) throw failed.error;
      window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: newBalance } }));
      await get().loadFromDB();
      return true;
    } else {
      const pos = state.positions.find((p) => p.pair === pair);
      if (!pos) return false;
      if (quantity > pos.quantity) return false;

      const sellTotal = inrPrice * quantity;
      const proRataBuyCharges = pos.totalBuyCharges ? pos.totalBuyCharges * (quantity / pos.quantity) : 0;
      const pnl = calculateRealizedPnL({
        quantity, avgBuyPrice: pos.entryPrice, sellPrice: inrPrice,
        proRataBuyCharges, sellCharges: charges.total,
      });
      const netCredit = sellTotal - charges.total;
      trade.pnl = pnl;
      trade.total = sellTotal;
      trade.netAmount = netCredit;
      const remainingQty = pos.quantity - quantity;
      const remainingBuyCharges = pos.totalBuyCharges ? pos.totalBuyCharges - proRataBuyCharges : 0;
      const newBalance = sharedBalance + netCredit;
      const tradeRow = { id: trade.id, symbol: pair, side, price: inrPrice, quantity, total: sellTotal, pnl, net_amount: netCredit, market: 'crypto', currency: displayCurrency, user_id: userId, ...chargeCols } as any;

      if (remainingQty <= 0) {
        set({
          balance: newBalance,
          positions: state.positions.filter((p) => p.id !== pos.id),
          trades: [trade, ...state.trades],
        });
        const results = await Promise.all([
          supabase.from('paper_trades').insert(tradeRow),
          supabase.from('paper_positions').delete().eq('id', pos.id),
          supabase.from('portfolio_balance').update({ balance: newBalance, updated_at: new Date().toISOString() }).eq('market', 'stock').eq('user_id', userId),
        ]);
        const failed = results.find(r => r.error);
        if (failed?.error) throw failed.error;
        window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: newBalance } }));
      } else {
        set({
          balance: newBalance,
          positions: state.positions.map(p => p.id === pos.id ? { ...p, quantity: remainingQty, totalBuyCharges: remainingBuyCharges } : p),
          trades: [trade, ...state.trades],
        });
        const results = await Promise.all([
          supabase.from('paper_trades').insert(tradeRow),
          supabase.from('paper_positions').update({ quantity: remainingQty, total_buy_charges: remainingBuyCharges } as any).eq('id', pos.id),
          supabase.from('portfolio_balance').update({ balance: newBalance, updated_at: new Date().toISOString() }).eq('market', 'stock').eq('user_id', userId),
        ]);
        const failed = results.find(r => r.error);
        if (failed?.error) throw failed.error;
        window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: newBalance } }));
      }
      await get().loadFromDB();
      return true;
    }
  },

  closePosition: async (id) => {
    if (!isFeatureEnabled('crypto_enabled', true) || isFeatureEnabled('paper_trading_kill', false)) return false;
    const userId = await getUserId();
    if (!userId) return false;

    const state = get();
    const pos = state.positions.find((p) => p.id === id);
    if (!pos) return false;
    const displayCurrency = inferCryptoPositionCurrency(pos);
    const fresh = await fetchLiveTicker(pos.pair)
      .then(assertFreshCryptoTicker)
      .catch((err) => {
        const fallbackUsdPrice = displayCurrency === 'USD'
          ? pos.currentPrice / VIRTUAL_USD_INR_RATE
          : state.usdToInr > 0 ? pos.currentPrice / state.usdToInr : 0;
        if (Date.now() - pos.timestamp <= 60_000 && fallbackUsdPrice > 0) {
          console.warn('[TradeExecutionPrice] live crypto ticker unavailable, using recent position price', { pair: pos.pair, err });
          return { price: fallbackUsdPrice, timestamp: pos.timestamp, source: 'live-websocket' as const };
        }
        throw err;
      });
    const exitPrice = cryptoAccountPriceInr(fresh.price, displayCurrency, state.usdToInr);
    logTradePrice({ market: 'crypto', symbol: pos.pair, side: 'sell', price: exitPrice, timestamp: fresh.timestamp, source: fresh.source });
    const pnl = (exitPrice - pos.entryPrice) * pos.quantity;
    const trade: CryptoTrade = {
      id: crypto.randomUUID(),
      pair: pos.pair, side: 'sell',
      price: exitPrice, quantity: pos.quantity,
      total: exitPrice * pos.quantity,
      timestamp: Date.now(), pnl,
    };
    const sharedBalance = useTradingStore.getState().balance;
    const newBalance = sharedBalance + trade.total;
    set({
      balance: newBalance,
      positions: state.positions.filter((p) => p.id !== id),
      trades: [trade, ...state.trades],
    });

    const results = await Promise.all([
      supabase.from('paper_trades').insert({ id: trade.id, symbol: pos.pair, side: 'sell', price: exitPrice, quantity: pos.quantity, total: trade.total, pnl, market: 'crypto', currency: displayCurrency, user_id: userId }),
      supabase.from('paper_positions').delete().eq('id', id),
      supabase.from('portfolio_balance').update({ balance: newBalance, updated_at: new Date().toISOString() }).eq('market', 'stock').eq('user_id', userId),
    ]);
    const failed = results.find(r => r.error);
    if (failed?.error) throw failed.error;
    window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: newBalance } }));
    await get().loadFromDB();
    return true;
  },

  placeLimitOrder: async (pair, limitPriceUsd, quantity, ttlMs = 7 * 24 * 60 * 60 * 1000, side = 'buy') => {
    if (!requireAuth('Limit Orders', 'Sign in to place crypto limit orders.')) return null;
    if (!(limitPriceUsd > 0) || !(quantity > 0)) return null;
    const state = get();
    const displayCurrency = getActiveCurrency();
    const limitPriceInr = limitPriceUsd * state.usdToInr;
    const accountPriceInr = displayCurrency === 'USD' ? limitPriceUsd * VIRTUAL_USD_INR_RATE : limitPriceInr;
    const orderValueInr = accountPriceInr * quantity;
    const estimatedCharges = side === 'buy'
      ? calculateCharges({ market: 'crypto', notional: orderValueInr, mode: 'regular' }).total
      : 0;
    const lockedAmountInr = side === 'buy' ? orderValueInr + estimatedCharges : 0;

    // Cash-lock for BUY limit orders: deduct from shared trading balance AND
    // bump the locked-cash counter so the Portfolio "Locked" tile reflects it.
    // Mirrors the stock RPC `place_limit_buy_order` (balance ↓, locked ↑).
    if (side === 'buy') {
      const userId = await getUserId();
      const sharedBalance = useTradingStore.getState().balance;
      if (lockedAmountInr > sharedBalance) return null;
      const newBalance = sharedBalance - lockedAmountInr;
      const newLocked = useTradingStore.getState().lockedBalance + lockedAmountInr;
      set({ balance: newBalance });
      useTradingStore.setState({ balance: newBalance, lockedBalance: newLocked });
      window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: newBalance, lockedBalance: newLocked } }));
      if (userId) {
        await supabase.from('portfolio_balance')
          .update({ balance: newBalance, locked_balance: newLocked, updated_at: new Date().toISOString() } as any)
          .eq('market', 'stock').eq('user_id', userId);
      }
    }

    const order: CryptoLimitOrder = {
      id: crypto.randomUUID(),
      pair,
      side,
      limitPriceUsd,
      limitPriceInr,
      quantity,
      status: 'pending',
      createdAt: Date.now(),
      expiresAt: Date.now() + ttlMs,
      lockedAmountInr: lockedAmountInr || undefined,
      accountPriceInr,
      displayCurrency,
      orderCategory: 'limit',
    };
    set({ limitOrders: [order, ...get().limitOrders] });
    // Kick off an immediate check so orders fire instantly if the limit
    // is already satisfied at placement time.
    setTimeout(() => { get().checkLimitOrders().catch(() => {}); }, 50);
    return order;
  },

  placeBracketOrder: async (pair, entryPriceUsd, quantity, stopLossPriceUsd, targetPriceUsd, ttlMs = 7 * 24 * 60 * 60 * 1000) => {
    if (!requireAuth('Bracket Orders', 'Sign in to place crypto bracket orders.')) return null;
    if (!(entryPriceUsd > 0) || !(quantity > 0)) return null;
    if (!(stopLossPriceUsd > 0) || !(targetPriceUsd > 0)) return null;
    // Bracket invariants (BUY entry only): SL < entry < TP.
    if (!(stopLossPriceUsd < entryPriceUsd && entryPriceUsd < targetPriceUsd)) return null;

    const state = get();
    const displayCurrency = getActiveCurrency();
    const limitPriceInr = entryPriceUsd * state.usdToInr;
    const accountPriceInr = displayCurrency === 'USD' ? entryPriceUsd * VIRTUAL_USD_INR_RATE : limitPriceInr;
    const lockedAmountInr = accountPriceInr * quantity;

    const userId = await getUserId();
    const sharedBalance = useTradingStore.getState().balance;
    if (lockedAmountInr > sharedBalance) return null;
    const newBalance = sharedBalance - lockedAmountInr;
    const newLocked = useTradingStore.getState().lockedBalance + lockedAmountInr;
    set({ balance: newBalance });
    useTradingStore.setState({ balance: newBalance, lockedBalance: newLocked });
    window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: newBalance, lockedBalance: newLocked } }));
    if (userId) {
      await supabase.from('portfolio_balance')
        .update({ balance: newBalance, locked_balance: newLocked, updated_at: new Date().toISOString() } as any)
        .eq('market', 'stock').eq('user_id', userId);
    }

    const bracketGroupId = crypto.randomUUID();
    const order: CryptoLimitOrder = {
      id: crypto.randomUUID(),
      pair,
      side: 'buy',
      limitPriceUsd: entryPriceUsd,
      limitPriceInr,
      quantity,
      status: 'pending',
      createdAt: Date.now(),
      expiresAt: Date.now() + ttlMs,
      lockedAmountInr,
      accountPriceInr,
      displayCurrency,
      orderCategory: 'bracket',
      bracketGroupId,
      stopLossPriceUsd,
      targetPriceUsd,
    };
    set({ limitOrders: [order, ...get().limitOrders] });
    setTimeout(() => { get().checkLimitOrders().catch(() => {}); }, 50);
    return order;
  },

  // SL+TP exit on an existing held position. Mirrors the stock sell-bracket:
  // spawns two pending sell children (stop_loss + target) sharing a bracket
  // group id. checkLimitOrders already handles OCO between them.
  placeSellBracketOnHolding: async (pair, quantity, stopLossPriceUsd, targetPriceUsd, ttlMs = 7 * 24 * 60 * 60 * 1000) => {
    if (!requireAuth('Bracket Orders', 'Sign in to place crypto bracket orders.')) return null;
    if (!(quantity > 0) || !(stopLossPriceUsd > 0) || !(targetPriceUsd > 0)) return null;
    const state = get();
    const pos = state.positions.find((p) => p.pair === pair);
    if (!pos || pos.quantity < quantity) return null;
    const bracketGroupId = crypto.randomUUID();
    const now = Date.now();
    const expiresAt = now + ttlMs;
    const slChild: CryptoLimitOrder = {
      id: crypto.randomUUID(), pair, side: 'sell',
      limitPriceUsd: stopLossPriceUsd, limitPriceInr: stopLossPriceUsd * state.usdToInr,
      quantity, status: 'pending', createdAt: now, expiresAt,
      orderCategory: 'stop_loss', bracketGroupId,
    };
    const tpChild: CryptoLimitOrder = {
      id: crypto.randomUUID(), pair, side: 'sell',
      limitPriceUsd: targetPriceUsd, limitPriceInr: targetPriceUsd * state.usdToInr,
      quantity, status: 'pending', createdAt: now, expiresAt,
      orderCategory: 'target', bracketGroupId,
    };
    set({ limitOrders: [slChild, tpChild, ...state.limitOrders] });
    setTimeout(() => { get().checkLimitOrders().catch(() => {}); }, 50);
    return tpChild;
  },

  cancelLimitOrder: async (id, reason) => {

    const order = get().limitOrders.find((o) => o.id === id);
    if (!order || order.status !== 'pending') {
      set((s) => ({
        limitOrders: s.limitOrders.map((o) =>
          o.id === id && o.status === 'pending'
            ? { ...o, status: 'cancelled', cancelReason: reason }
            : o,
        ),
      }));
      return;
    }
    // Refund locked cash for BUY orders (incl. bracket parents).
    if (order.side === 'buy' && (order.lockedAmountInr || 0) > 0) {
      const userId = await getUserId();
      const sharedBalance = useTradingStore.getState().balance;
      const newBalance = sharedBalance + (order.lockedAmountInr || 0);
      const newLocked = Math.max(0, useTradingStore.getState().lockedBalance - (order.lockedAmountInr || 0));
      set({ balance: newBalance });
      useTradingStore.setState({ balance: newBalance, lockedBalance: newLocked });
      window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: newBalance, lockedBalance: newLocked } }));
      if (userId) {
        await supabase.from('portfolio_balance')
          .update({ balance: newBalance, locked_balance: newLocked, updated_at: new Date().toISOString() } as any)
          .eq('market', 'stock').eq('user_id', userId);
      }
    }
    // Cancel ALL pending siblings in the same bracket group (OCO).
    const groupId = order.bracketGroupId;
    set((s) => ({
      limitOrders: s.limitOrders.map((o) => {
        if (o.id === id) return { ...o, status: 'cancelled', cancelReason: reason };
        if (groupId && o.bracketGroupId === groupId && o.status === 'pending') {
          return { ...o, status: 'cancelled', cancelReason: reason || 'bracket_sibling_cancelled' };
        }
        return o;
      }),
    }));
  },

  checkLimitOrders: async () => {
    // BUG-08 fix: serialize concurrent checkLimitOrders invocations.
    // Multiple triggers (timer + post-place setTimeout + manual refresh) could
    // overlap and race on the same `pending` order, causing double-fills.
    // We use a module-level in-flight promise as a mutex.
    if (cryptoCheckInFlight) return cryptoCheckInFlight;
    cryptoCheckInFlight = (async () => {
    const state = get();
    const pending = state.limitOrders.filter((o) => o.status === 'pending');
    if (pending.length === 0) return;

    const now = Date.now();
    const expired = pending.filter((o) => o.expiresAt <= now);
    if (expired.length > 0) {
      // Refund cash + decrement locked counter for expired BUY orders.
      for (const o of expired) {
        if (o.side === 'buy' && (o.lockedAmountInr || 0) > 0) {
          const userId = await getUserId();
          const sharedBalance = useTradingStore.getState().balance;
          const newBalance = sharedBalance + (o.lockedAmountInr || 0);
          const newLocked = Math.max(0, useTradingStore.getState().lockedBalance - (o.lockedAmountInr || 0));
          set({ balance: newBalance });
          useTradingStore.setState({ balance: newBalance, lockedBalance: newLocked });
          window.dispatchEvent(new CustomEvent('portfolio-balance-updated', { detail: { balance: newBalance, lockedBalance: newLocked } }));
          if (userId) {
            await supabase.from('portfolio_balance')
              .update({ balance: newBalance, locked_balance: newLocked, updated_at: new Date().toISOString() } as any)
              .eq('market', 'stock').eq('user_id', userId);
          }
        }
      }
      const expiredIds = expired.map((o) => o.id);
      set((s) => ({
        limitOrders: s.limitOrders.map((o) =>
          expiredIds.includes(o.id) ? { ...o, status: 'expired' } : o,
        ),
      }));
    }
    const active = pending.filter((o) => o.expiresAt > now);
    if (active.length === 0) return;

    const pairs = Array.from(new Set(active.map((o) => o.pair)));
    let tickers: Map<string, any>;
    try {
      tickers = await fetchAllTickers(pairs);
    } catch {
      return;
    }

    for (const order of active) {
      // Skip if this order was cancelled by a sibling earlier in the loop.
      const live = get().limitOrders.find((o) => o.id === order.id);
      if (!live || live.status !== 'pending') continue;

      const ticker = tickers.get(order.pair.toUpperCase());
      const lastPriceUsd = ticker ? Number(ticker.lastPrice) : NaN;
      if (!Number.isFinite(lastPriceUsd) || lastPriceUsd <= 0) continue;

      // Trigger rules:
      //   BUY limit / bracket parent: market <= entry → fill
      //   SELL limit (incl. TP child):  market >= limit → fill
      //   SL child (sell stop):         market <= limit → fill
      let triggered: boolean;
      if (order.orderCategory === 'stop_loss') {
        triggered = lastPriceUsd <= order.limitPriceUsd;
      } else if (order.side === 'sell') {
        triggered = lastPriceUsd >= order.limitPriceUsd;
      } else {
        triggered = lastPriceUsd <= order.limitPriceUsd;
      }
      if (!triggered) continue;

      try {
        // Refund locked cash BEFORE executeTrade so the buy can debit cleanly.
        if (order.side === 'buy' && (order.lockedAmountInr || 0) > 0) {
          const userId = await getUserId();
          const sharedBalance = useTradingStore.getState().balance;
          const refundedBalance = sharedBalance + (order.lockedAmountInr || 0);
          const newLocked = Math.max(0, useTradingStore.getState().lockedBalance - (order.lockedAmountInr || 0));
          set({ balance: refundedBalance });
          useTradingStore.setState({ balance: refundedBalance, lockedBalance: newLocked });
          if (userId) {
            await supabase.from('portfolio_balance')
              .update({ balance: refundedBalance, locked_balance: newLocked, updated_at: new Date().toISOString() } as any)
              .eq('market', 'stock').eq('user_id', userId);
          }
        }
        // Fill at the actual market price when it is BETTER than (or equal to)
        // the limit — never worse. Sell limit @10 while market trades at 11 →
        // fills at 11. Buy limit @10 while market trades at 9 → fills at 9.
        // Stop-loss (sell stop) fills at market too, capped at the trigger.
        const fillPriceUsd = order.orderCategory === 'stop_loss'
          ? Math.min(order.limitPriceUsd, lastPriceUsd)
          : order.side === 'sell'
            ? Math.max(order.limitPriceUsd, lastPriceUsd)
            : Math.min(order.limitPriceUsd, lastPriceUsd);
        // Scale the snapshotted account-currency price by the same improvement
        // ratio so INR/USD account math stays consistent with the fill.
        const improvement = order.limitPriceUsd > 0 ? fillPriceUsd / order.limitPriceUsd : 1;
        const snapshotAccountInr = order.accountPriceInr
          || (order.side === 'buy' && order.lockedAmountInr && order.quantity > 0 ? order.lockedAmountInr / order.quantity : 0);
        const fillAccountPriceInr = snapshotAccountInr
          ? snapshotAccountInr * improvement
          : (order.side === 'buy'
            ? cryptoAccountPriceInr(fillPriceUsd, order.displayCurrency === 'USD' ? 'USD' : 'INR', get().usdToInr)
            : cryptoAccountPriceInr(fillPriceUsd, inferCryptoPositionCurrency(get().positions.find((p) => p.pair === order.pair)), get().usdToInr));

        const ok = await get().executeTrade(order.pair, order.side, fillPriceUsd, order.quantity, {
          executionPriceUsd: fillPriceUsd,
          executionAccountPriceInr: fillAccountPriceInr,
          executionDisplayCurrency: order.side === 'buy' ? order.displayCurrency : undefined,
        });
        if (ok) {
          set((s) => ({
            limitOrders: s.limitOrders.map((o) =>
              o.id === order.id ? { ...o, status: 'filled', filledAt: Date.now(), filledPriceUsd: fillPriceUsd } : o,
            ),
          }));

          // Fire an event-driven push notification (limit / SL / TP fill).
          // Gated server-side by user preferences in send-push.
          try {
            const userId = await getUserId();
            if (userId) {
              const cat = order.orderCategory;
              const eventId = cat === 'stop_loss' ? 'stop_loss_hit'
                : cat === 'target' ? 'take_profit_hit'
                : 'limit_executed';
              const label = cat === 'stop_loss' ? 'Stop loss hit'
                : cat === 'target' ? 'Take profit hit'
                : 'Limit order executed';
              const fillInr = fillAccountPriceInr;
              // Map to the user-facing preference column so each Settings
              // toggle ("Limit order filled" / "Stop loss" / "Take profit")
              // independently gates delivery.
              const pushCategory =
                cat === 'stop_loss' ? 'stop_loss_hit'
                  : cat === 'target' ? 'take_profit_hit'
                  : 'limit_filled';
              supabase.functions.invoke('send-push', {
                body: {
                  user_ids: [userId],
                  title: `${label}: ${order.pair}`,
                  body: `${order.side === 'buy' ? 'Bought' : 'Sold'} ${order.quantity} @ ${(order.displayCurrency || getActiveCurrency()) === 'USD' ? `$${fillPriceUsd.toFixed(2)}` : `₹${fillInr.toFixed(2)}`}`,
                  category: pushCategory,
                  ignore_quiet_hours: true,
                  ignore_daily_cap: true,
                  data: {
                    type: 'crypto_order_filled',
                    crypto_event: eventId,
                    pair: order.pair,
                    orderId: order.id,
                    dedupe_key: `crypto_fill:${order.id}`,
                    url: `/crypto/${encodeURIComponent(order.pair)}`,
                  },
                },
              }).catch(() => {});
            }
          } catch { /* best-effort */ }



          // Bracket parent just filled → spawn SL + TP children.
          // H3 FIX: snapshot the parent's FX ratio + displayCurrency into each child
          // so their eventual fill math + notification currency don't drift with live FX.
          if (order.orderCategory === 'bracket' && order.bracketGroupId && order.stopLossPriceUsd && order.targetPriceUsd) {
            const ttl = order.expiresAt - order.createdAt;
            const expiresAt = Date.now() + ttl;
            // Derive parent's locked FX ratio: accountPriceInr / limitPriceUsd. Falls back
            // to live rate only if the parent somehow lacks the snapshot.
            const parentFxRate = (order.accountPriceInr && order.limitPriceUsd > 0)
              ? order.accountPriceInr / order.limitPriceUsd
              : get().usdToInr;
            const slAccountInr = order.stopLossPriceUsd * parentFxRate;
            const tpAccountInr = order.targetPriceUsd * parentFxRate;
            const slChild: CryptoLimitOrder = {
              id: crypto.randomUUID(),
              pair: order.pair,
              side: 'sell',
              limitPriceUsd: order.stopLossPriceUsd,
              limitPriceInr: slAccountInr,
              quantity: order.quantity,
              status: 'pending',
              createdAt: Date.now(),
              expiresAt,
              orderCategory: 'stop_loss',
              bracketGroupId: order.bracketGroupId,
              parentOrderId: order.id,
              accountPriceInr: slAccountInr,
              displayCurrency: order.displayCurrency,
            };
            const tpChild: CryptoLimitOrder = {
              id: crypto.randomUUID(),
              pair: order.pair,
              side: 'sell',
              limitPriceUsd: order.targetPriceUsd,
              limitPriceInr: tpAccountInr,
              quantity: order.quantity,
              status: 'pending',
              createdAt: Date.now(),
              expiresAt,
              orderCategory: 'target',
              bracketGroupId: order.bracketGroupId,
              parentOrderId: order.id,
              accountPriceInr: tpAccountInr,
              displayCurrency: order.displayCurrency,
            };
            set((s) => ({ limitOrders: [slChild, tpChild, ...s.limitOrders] }));
          }

          // OCO: a bracket child just filled → cancel its sibling.
          if ((order.orderCategory === 'stop_loss' || order.orderCategory === 'target') && order.bracketGroupId) {
            const groupId = order.bracketGroupId;
            set((s) => ({
              limitOrders: s.limitOrders.map((o) =>
                o.bracketGroupId === groupId && o.id !== order.id && o.status === 'pending'
                  ? { ...o, status: 'cancelled', cancelReason: 'bracket_sibling_filled' }
                  : o,
              ),
            }));
          }
        } else if (order.side === 'buy' && (order.lockedAmountInr || 0) > 0) {
          // Trade failed — re-lock.
          const userId = await getUserId();
          const sharedBalance = useTradingStore.getState().balance;
          const reLocked = sharedBalance - (order.lockedAmountInr || 0);
          const newLocked = useTradingStore.getState().lockedBalance + (order.lockedAmountInr || 0);
          set({ balance: reLocked });
          useTradingStore.setState({ balance: reLocked, lockedBalance: newLocked });
          if (userId) {
            await supabase.from('portfolio_balance')
              .update({ balance: reLocked, locked_balance: newLocked, updated_at: new Date().toISOString() } as any)
              .eq('market', 'stock').eq('user_id', userId);
          }
        }
      } catch (e) {
        // Skip; will retry on next tick.
      }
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
