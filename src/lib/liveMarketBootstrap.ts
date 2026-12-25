/**
 * The ONE and ONLY live-market pipeline for the entire app.
 *
 * Started once from App.tsx. Idempotent.
 *
 * - Opens ONE Binance `!miniTicker@arr` WebSocket → writes every subscribed
 *   crypto pair into liveMarketStore.
 * - Runs ONE Yahoo Finance polling loop → each subscribed stock symbol is
 *   fetched at its own cadence (min refreshMs across live subs), with idle
 *   slowdown and off-hours slowdown applied.
 *
 * Only symbols currently subscribed (ref-counted in the store) are fetched.
 * The whole loop pauses when the document is hidden.
 */
import { connectAllMiniTickerWebSocket, fetchAllTickers, type MiniTick } from '@/lib/binanceApi';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { getStockQuote } from '@/lib/stocks/stocksApi';
import {
  useLiveMarketStore,
  getStockRefreshMs,
  DEFAULT_STOCK_REFRESH_MS,
  type LiveQuote,
} from '@/stores/liveMarketStore';
import { isStockMarketOpen, isIndianYahooSymbol } from '@/lib/tradePriceSafety';

let started = false;
let cryptoWsCleanup: (() => void) | null = null;
let stockTimer: number | null = null;
let stockInFlight = new Set<string>();
let visListener: (() => void) | null = null;
let lastInteractionAt = Date.now();
let interactionListenersAttached = false;

// Poll tick cadence — this is only the scheduler tick, not the per-symbol
// fetch cadence. Each symbol is fetched only when its own `nextDueAt` is
// reached, so a 1s tick with a 30s-cadence symbol = 1 fetch every 30s and
// a pro-tier 1s-cadence subscription actually gets its 1s cadence (previously
// the 5s scheduler tick clamped pro users to 5s regardless of their
// per-symbol refreshMs).
const TICK_MS = 1_000;
const IDLE_MS = 2 * 60 * 1000; // 2 minutes of no interaction → slow down
const IDLE_MULTIPLIER = 3;
const OFF_HOURS_MIN_MS = 15 * 60 * 1000; // 15 min when the market is closed
const UNPRICED_RETRY_MS = 10_000;

function noteInteraction() {
  lastInteractionAt = Date.now();
}

function attachInteractionListeners() {
  if (interactionListenersAttached || typeof window === 'undefined') return;
  interactionListenersAttached = true;
  const opts = { passive: true, capture: true } as const;
  window.addEventListener('pointerdown', noteInteraction, opts);
  window.addEventListener('keydown', noteInteraction, opts);
  window.addEventListener('wheel', noteInteraction, opts);
  window.addEventListener('touchstart', noteInteraction, opts);
}

function isIdle(): boolean {
  return Date.now() - lastInteractionAt > IDLE_MS;
}

async function fetchOne(key: string) {
  const state = useLiveMarketStore.getState();
  const sub = state.stockSubs[key];
  if (!sub) return; // unsubscribed mid-flight
  const meta = sub.meta;
  const fetchSym = meta.yahooSymbol || key;
  const isYahoo =
    !!meta.symbolIsYahoo ||
    (!!meta.yahooSymbol && (meta.yahooSymbol.includes('.') || meta.yahooSymbol.startsWith('^')));
  const region = meta.region || (isIndianYahooSymbol(fetchSym) ? 'IN' : undefined);
  // For Indian cash-segment stocks (not indices, not metals) prefer the upstream — same
  // source the ZeroStake APK uses. Yahoo stays the fallback so US/metal/index
  // subs are untouched and transient the upstream failures do not blank the price.
  const isIndexSym = fetchSym.startsWith('^');
  const canUseUpstream = region === 'IN' && !isIndexSym;
  if (canUseUpstream) {
    try {
      const apiSymbol = (meta.yahooSymbol || key).replace(/\.(NS|BO)$/i, '').toUpperCase();
      const q = await getStockQuote(apiSymbol, 'NSE');
      if (q && q.ltp != null && q.ltp > 0) {
        const prev = q.close != null && q.close > 0 ? q.close : undefined;
        const quote: LiveQuote = {
          price: q.ltp,
          changePct: q.dayChangePerc ?? (prev ? ((q.ltp - prev) / prev) * 100 : 0),
          change: q.dayChange ?? (prev ? q.ltp - prev : 0),
          prevClose: prev,
          ts: Date.now(),
        };
        useLiveMarketStore.getState().setStockPrice(key, quote);
        return;
      }
    } catch {
      /* fall through to Yahoo */
    }
  }
  try {
    const data = await fetchYahooFinanceData(
      fetchSym,
      'SD_1D',
      false,
      region,
      true,
      isYahoo,
    );
    const price = Number(data.regularMarketPrice);
    const prev = Number(data.previousClose);
    if (!Number.isFinite(price) || price <= 0) return;
    const changePct = prev > 0 ? ((price - prev) / prev) * 100 : 0;
    const quote: LiveQuote = {
      price,
      changePct,
      change: prev > 0 ? price - prev : 0,
      prevClose: prev > 0 ? prev : undefined,
      ts: Date.now(),
    };
    useLiveMarketStore.getState().setStockPrice(key, quote);
  } catch {
    /* transient; retry next due window */
  }
}

async function stockTick() {
  if (typeof document !== 'undefined' && document.hidden) return;

  const subs = useLiveMarketStore.getState().stockSubs;
  const keys = Object.keys(subs);
  if (keys.length === 0) return;

  const now = Date.now();
  const idleBoost = isIdle() ? IDLE_MULTIPLIER : 1;

  // Pick everything that is due and not already in flight.
  const due: string[] = [];
  for (const key of keys) {
    const sub = subs[key];
    if (!sub) continue;
    if (stockInFlight.has(key)) continue;

    const yahoo = sub.meta.yahooSymbol || key;
    const isIndian = sub.meta.region === 'IN' || isIndianYahooSymbol(yahoo);
    const marketOpen = isIndian ? isStockMarketOpen(yahoo, 'IN') : isStockMarketOpen(yahoo, 'US');

    // Base cadence: min across subs. Bump when idle or market closed.
    let effective = getStockRefreshMs(sub) * idleBoost;

    // A symbol we have never priced must be fetched even when its market is
    // closed — otherwise watchlists render ₹0 all weekend. Once we hold a
    // quote, closed markets fall back to the slow off-hours cadence.
    // Without one, retry at a steady pace: a symbol that keeps failing used to
    // be asked for again every second.
    const hasQuote = !!useLiveMarketStore.getState().stockPrices[key];
    if (!hasQuote) effective = Math.max(effective, UNPRICED_RETRY_MS);
    else if (!marketOpen) effective = Math.max(effective, OFF_HOURS_MIN_MS);
    if (sub.nextDueAt > now) continue;

    due.push(key);
    // Reserve the next-due slot immediately so we don't double-schedule if
    // the fetch takes longer than one tick.
    useLiveMarketStore.getState().markStockNextDue(key, now + effective);
  }


  if (due.length === 0) return;

  const CONCURRENCY = 6;
  for (let i = 0; i < due.length; i += CONCURRENCY) {
    const slice = due.slice(i, i + CONCURRENCY);
    await Promise.allSettled(
      slice.map(async (key) => {
        stockInFlight.add(key);
        try {
          await fetchOne(key);
        } finally {
          stockInFlight.delete(key);
        }
      }),
    );
  }
}

function scheduleStockLoop() {
  if (stockTimer != null) return;
  stockTick();
  stockTimer = window.setInterval(stockTick, TICK_MS);
}

function stopStockLoop() {
  if (stockTimer != null) {
    window.clearInterval(stockTimer);
    stockTimer = null;
  }
}

/** How long the feed outlives the last coin on screen, so moving between crypto pages does not reconnect. */
const CRYPTO_LINGER_MS = 15_000;
let cryptoLinger: number | null = null;
let cryptoSubsWatch: (() => void) | null = null;

/** Lets a list of coins subscribe before they are asked for in one request. */
const FIRST_PRICE_DELAY_MS = 200;
const FIRST_PRICE_RETRY_MS = 15_000;
let firstPriceTimer: number | null = null;
const firstPriceAskedAt = new Map<string, number>();

/** The feed names a coin only when it trades again, which can take 20 seconds for a quiet one.
 *  Coins on screen without a price are therefore asked for once. */
function askFirstPrices() {
  if (firstPriceTimer != null) return;
  firstPriceTimer = window.setTimeout(async () => {
    firstPriceTimer = null;
    const now = Date.now();
    const { cryptoSubs, cryptoPrices } = useLiveMarketStore.getState();
    const missing = Object.keys(cryptoSubs).filter(pair => !cryptoPrices[pair] && now - (firstPriceAskedAt.get(pair) ?? -Infinity) > FIRST_PRICE_RETRY_MS);
    if (!missing.length || document.hidden) return;
    missing.forEach(pair => firstPriceAskedAt.set(pair, now));
    const tickers = await fetchAllTickers(missing).catch(() => null);
    if (!tickers) return;
    // The feed is newer than this answer, so a price that arrived meanwhile stays.
    const { cryptoPrices: arrived } = useLiveMarketStore.getState();
    applyCryptoBatch([...tickers.values()].filter(t => !arrived[t.symbol]).map(t => ({
      symbol: t.symbol, lastPrice: Number(t.lastPrice), open: Number(t.openPrice), high: Number(t.highPrice),
      low: Number(t.lowPrice), volume: Number(t.volume), quoteVolume: Number(t.quoteVolume),
    })));
  }, FIRST_PRICE_DELAY_MS);
}

function closeCryptoFeed() {
  if (firstPriceTimer != null) { window.clearTimeout(firstPriceTimer); firstPriceTimer = null; }
  if (cryptoLinger != null) { window.clearTimeout(cryptoLinger); cryptoLinger = null; }
  cryptoWsCleanup?.();
  cryptoWsCleanup = null;
}

/** One Binance socket for the whole app. It carries every coin on the exchange each second, so it is open
 *  only while a coin is on screen and the app is in the foreground. */
function syncCryptoFeed() {
  const wanted = Object.keys(useLiveMarketStore.getState().cryptoSubs).length > 0;
  if (document.hidden) return closeCryptoFeed();
  if (!wanted) {
    if (cryptoWsCleanup && cryptoLinger == null) cryptoLinger = window.setTimeout(closeCryptoFeed, CRYPTO_LINGER_MS);
    return;
  }
  if (cryptoLinger != null) { window.clearTimeout(cryptoLinger); cryptoLinger = null; }
  if (!cryptoWsCleanup) cryptoWsCleanup = connectAllMiniTickerWebSocket(applyCryptoBatch, undefined, symbol => !!useLiveMarketStore.getState().cryptoSubs[symbol]);
  askFirstPrices();
}

function applyCryptoBatch(batch: MiniTick[]) {
  if (!batch.length) return;
  useLiveMarketStore.getState().setManyCryptoPrices(batch.map((t): [string, LiveQuote] => {
    const change = t.lastPrice - t.open;
    return [t.symbol, {
      price: t.lastPrice,
      changePct: t.open > 0 ? (change / t.open) * 100 : 0,
      change,
      open: t.open,
      high: t.high,
      low: t.low,
      volume: t.volume,
      quoteVolume: t.quoteVolume,
      ts: Date.now(),
    }];
  }));
}

export function startLiveMarket() {
  if (started) return;
  started = true;
  attachInteractionListeners();

  cryptoSubsWatch = useLiveMarketStore.subscribe((state, prev) => { if (state.cryptoSubs !== prev.cryptoSubs) syncCryptoFeed(); });
  syncCryptoFeed();

  // ── Single Yahoo polling loop ──
  scheduleStockLoop();
  visListener = () => {
    if (typeof document === 'undefined') return;
    syncCryptoFeed();
    if (document.hidden) {
      stopStockLoop();
    } else {
      // Mark all subs due immediately on resume so users see fresh data.
      const subs = useLiveMarketStore.getState().stockSubs;
      const now = Date.now();
      for (const key of Object.keys(subs)) {
        useLiveMarketStore.getState().markStockNextDue(key, now);
      }
      scheduleStockLoop();
    }
  };
  document.addEventListener('visibilitychange', visListener);
}

export function stopLiveMarket() {
  if (!started) return;
  started = false;
  cryptoSubsWatch?.();
  cryptoSubsWatch = null;
  closeCryptoFeed();
  stopStockLoop();
  if (visListener) {
    document.removeEventListener('visibilitychange', visListener);
    visListener = null;
  }
}

export { DEFAULT_STOCK_REFRESH_MS };
