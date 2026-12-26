// Prices of the indices and metals in the ticker tape. Indian indices arrive in one frame over the
// exchange stream, with the batched HTTP request as a stand-in; US indices and metals come from Yahoo.
import { useCallback, useEffect, useState } from 'react';
import { useLiveCadence } from '@/hooks/useLiveCadence';
import { useSupabaseAccessToken } from '@/hooks/useSupabaseAccessToken';
import { readDevice, writeDevice } from '@/lib/deviceCache';
import { exchangeForIndex, openIndicesStream, type IndicesTick } from '@/lib/stocks/indicesStream';
import { getIndicesBatch } from '@/lib/stocks/marketClient';
import { TICKER_INDICES } from '@/lib/tickerTape';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { isStockSessionOpen } from '../../supabase/functions/_shared/tradingCalendar';

/** In the currency of the source. The change is null when the previous close is unknown. */
export interface TickerQuote { price: number; changePct: number | null }
type Quotes = Record<string, TickerQuote>;

// Yahoo refuses callers that ask more often.
const YAHOO_POLL_MS = 15_000;
const HTTP_POLL_MS = 1_500;
const HTTP_IDLE_MS = 60_000;
// The server holds each plan to its own pace, so asking for more brings nothing.
const FREE_STREAM_MS = 5_000;
const PAID_STREAM_MS = 400;

/** The last prices, so that the strip is filled at once when the app opens. */
const STORE = 'marketIndices:v1';
const SAVE_EVERY_MS = 5_000;
let quotes: Quotes = Object.fromEntries(Object.entries(readDevice<Quotes>(STORE) ?? {}).filter(([, q]) => typeof q?.price === 'number' && q.price > 0));
let saveTimer: number | null = null;
export const lastQuote = (key: string): TickerQuote | undefined => quotes[key];
export function rememberQuotes(next: Quotes) {
  quotes = { ...quotes, ...next };
  // The stream ticks several times a second; the device copy does not need to.
  saveTimer ??= window.setTimeout(() => { saveTimer = null; writeDevice(STORE, quotes); }, SAVE_EVERY_MS);
}

/** False at weekends and on holidays too. */
export const isNseOpen = () => isStockSessionOpen(Date.now(), 'IN');

const FED = TICKER_INDICES.filter(i => i.feed);
const feedNames = (exchange: 'NSE' | 'BSE') => FED.map(i => i.feed!).filter(name => exchangeForIndex(name) === exchange);
const isFed = (symbol: string) => FED.some(i => i.symbol === symbol);

/** Live prices for these symbols of TICKER_INDICES. `answered` turns true once a source has replied. */
export function useIndexQuotes(symbols: readonly string[]): { quotes: Quotes; answered: boolean } {
  const [shown, setShown] = useState(quotes);
  const [answered, setAnswered] = useState(false);
  const put = useCallback((next: Quotes) => { rememberQuotes(next); setShown(quotes); setAnswered(true); }, []);

  const yahoo = symbols.filter(s => !isFed(s)).join();
  useEffect(() => {
    if (!yahoo) return;
    let stopped = false;
    const load = async () => {
      if (document.hidden) return;
      const next: Quotes = {};
      await Promise.allSettled(yahoo.split(',').map(async symbol => {
        const data = await fetchYahooFinanceData(symbol, 'SD_1D', false, 'US', false, true);
        const price = Number(data.regularMarketPrice) || data.candles?.[data.candles.length - 1]?.close || 0;
        const previous = Number(data.previousClose);
        if (price > 0) next[symbol] = { price, changePct: previous > 0 ? ((price - previous) / previous) * 100 : null };
      }));
      if (!stopped) put(next);
    };
    void load();
    const timer = window.setInterval(() => { void load(); }, YAHOO_POLL_MS);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [yahoo, put]);

  const wantsFeed = symbols.some(isFed);
  const { advanced } = useLiveCadence();
  // Browsers cannot send a header with the handshake, so the token goes along here. Without it the
  // server takes a paid account for a guest and slows the stream down.
  const accessToken = useSupabaseAccessToken();
  useEffect(() => {
    if (!wantsFeed) return;
    let stopped = false;
    let timer = 0;

    const take = (values: Record<string, Pick<IndicesTick['values'][string], 'ltp' | 'close' | 'dayChangePerc'>>) => {
      if (stopped) return;
      const next: Quotes = {};
      for (const { symbol, feed } of FED) {
        const row = values[feed!];
        if (!row?.ltp || row.ltp <= 0) continue;
        next[symbol] = { price: row.ltp, changePct: row.dayChangePerc ?? (row.close ? ((row.ltp - row.close) / row.close) * 100 : lastQuote(symbol)?.changePct ?? null) };
      }
      put(next);
    };
    const ask = async () => {
      if (stopped || document.hidden) return;
      const answers = await Promise.allSettled([getIndicesBatch(feedNames('NSE'), 'NSE'), getIndicesBatch(feedNames('BSE'), 'BSE')]);
      take(Object.assign({}, ...answers.map(a => (a.status === 'fulfilled' ? a.value.indices : {}))));
    };
    let polling = false;
    const schedule = () => {
      timer = window.setTimeout(async () => { await ask(); if (polling) schedule(); }, document.hidden || !isNseOpen() ? HTTP_IDLE_MS : HTTP_POLL_MS);
    };
    const poll = () => { if (stopped || polling) return; polling = true; void ask(); schedule(); };
    const stopPolling = () => { polling = false; window.clearTimeout(timer); };

    const stream = openIndicesStream({
      nse: feedNames('NSE'), bse: feedNames('BSE'), cadenceMs: advanced ? PAID_STREAM_MS : FREE_STREAM_MS, accessToken,
      onTick: ({ values }) => { stopPolling(); take(values); },
      onFallback: poll,
    });
    // The first prices do not wait for the stream.
    void ask();
    const onVisible = () => {
      if (document.hidden) { stopPolling(); return; }
      void ask();
      if (!stream.ready()) poll();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => { stopped = true; stopPolling(); stream.close(); document.removeEventListener('visibilitychange', onVisible); };
  }, [wantsFeed, advanced, accessToken, put]);

  return { quotes: shown, answered };
}
