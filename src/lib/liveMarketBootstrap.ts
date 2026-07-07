/**
 * The ONE and ONLY live-market pipeline for the entire app.
 *
 * Started once from App.tsx. Idempotent (safe to call multiple times).
 *
 * - Opens ONE Binance `!miniTicker@arr` WebSocket → writes every subscribed
 *   crypto pair into liveMarketStore.
 * - Runs ONE Yahoo Finance polling loop (5s cadence) → writes every
 *   subscribed stock key into liveMarketStore.
 *
 * Only symbols currently subscribed (ref-counted in the store) are written /
 * fetched. Yahoo polling is paused when the document is hidden and resumes
 * on visibilitychange. Region-aware: IN symbols only fetched during NSE
 * session hours; US symbols always fetched (pre/post-market covered by
 * regularMarketPrice).
 */
import { connectAllMiniTickerWebSocket } from '@/lib/binanceApi';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { useLiveMarketStore, type LiveQuote } from '@/stores/liveMarketStore';
import { isStockMarketOpen, isIndianYahooSymbol } from '@/lib/tradePriceSafety';

let started = false;
let cryptoWsCleanup: (() => void) | null = null;
let stockTimer: number | null = null;
let stockInFlight = false;
let visListener: (() => void) | null = null;

const STOCK_POLL_MS = 5_000;

async function stockTick() {
  if (stockInFlight) return;
  if (typeof document !== 'undefined' && document.hidden) return;

  const subs = useLiveMarketStore.getState().stockSubs;
  const keys = Object.keys(subs);
  console.log('[liveMarket] tick keys=', keys.length, keys);
  if (keys.length === 0) return;

  // Region gate: skip IN symbols outside NSE session.
  const eligible = keys.filter((k) => {
    const meta = subs[k].meta;
    const yahoo = meta.yahooSymbol || k;
    if (meta.region === 'IN' || isIndianYahooSymbol(yahoo)) {
      return isStockMarketOpen(yahoo, 'IN');
    }
    return true;
  });
  console.log('[liveMarket] eligible=', eligible.length, eligible);
  if (eligible.length === 0) return;

  stockInFlight = true;
  try {
    // Fan out with a small concurrency limit to avoid hammering the edge fn.
    const CONCURRENCY = 6;
    for (let i = 0; i < eligible.length; i += CONCURRENCY) {
      const slice = eligible.slice(i, i + CONCURRENCY);
      await Promise.allSettled(
        slice.map(async (key) => {
          const meta = useLiveMarketStore.getState().stockSubs[key]?.meta;
          if (!meta) return; // unsubscribed mid-flight
          const fetchSym = meta.yahooSymbol || key;
          const isYahoo =
            !!meta.symbolIsYahoo ||
            (!!meta.yahooSymbol && (meta.yahooSymbol.includes('.') || meta.yahooSymbol.startsWith('^')));
          const region =
            meta.region ||
            (isIndianYahooSymbol(fetchSym) ? 'IN' : undefined);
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
            console.log('[liveMarket] fetched', key, fetchSym, 'price=', price, 'prev=', prev);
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
            /* transient; retry next tick */
          }
        }),
      );
    }
  } finally {
    stockInFlight = false;
  }
}

function scheduleStockLoop() {
  if (stockTimer != null) return;
  stockTick();
  stockTimer = window.setInterval(stockTick, STOCK_POLL_MS);
}

function stopStockLoop() {
  if (stockTimer != null) {
    window.clearInterval(stockTimer);
    stockTimer = null;
  }
}

export function startLiveMarket() {
  if (started) return;
  started = true;

  // ── Single Binance WebSocket ──
  cryptoWsCleanup = connectAllMiniTickerWebSocket((batch) => {
    const subs = useLiveMarketStore.getState().cryptoSubs;
    if (Object.keys(subs).length === 0) return;
    const updates: Array<[string, LiveQuote]> = [];
    for (const t of batch) {
      if (!subs[t.symbol]) continue; // not subscribed → ignore
      const changePct = t.open > 0 ? ((t.lastPrice - t.open) / t.open) * 100 : 0;
      updates.push([
        t.symbol,
        {
          price: t.lastPrice,
          changePct,
          change: t.lastPrice - t.open,
          open: t.open,
          high: t.high,
          low: t.low,
          volume: t.volume,
          quoteVolume: t.quoteVolume,
          ts: Date.now(),
        },
      ]);
    }
    if (updates.length > 0) {
      useLiveMarketStore.getState().setManyCryptoPrices(updates);
    }
  });

  // ── Single Yahoo polling loop ──
  scheduleStockLoop();
  visListener = () => {
    if (typeof document === 'undefined') return;
    if (document.hidden) stopStockLoop();
    else scheduleStockLoop();
  };
  document.addEventListener('visibilitychange', visListener);
}

export function stopLiveMarket() {
  if (!started) return;
  started = false;
  cryptoWsCleanup?.();
  cryptoWsCleanup = null;
  stopStockLoop();
  if (visListener) {
    document.removeEventListener('visibilitychange', visListener);
    visListener = null;
  }
}
