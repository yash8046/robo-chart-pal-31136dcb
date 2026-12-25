import { useState, useEffect, useRef, useCallback } from 'react';
import { fetchKlines, connectKlineWebSocket, type BinanceCandle } from '@/lib/binanceApi';
import { aggregateCandles, cryptoSourceInterval, intradaySeconds } from '@/lib/detailTimeframes';

/** One empty list, so effects that depend on the candles do not run on every render while loading. */
const NONE: BinanceCandle[] = [];

export function useCryptoData(symbol: string, interval: string) {
  const [snapshot, setSnapshot] = useState<{ key: string; candles: BinanceCandle[] }>({ key: '', candles: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const revision = useRef(0);
  const activeKey = `${symbol}:${interval}`;
  const keyRef = useRef(activeKey);
  keyRef.current = activeKey;
  const [reloadCount, setReloadCount] = useState(0);
  const reload = useCallback(() => setReloadCount(n => n + 1), []);

  useEffect(() => {
    const generation = ++revision.current;
    let disposed = false;
    let source: BinanceCandle[] = [];
    const ticks = new Map<number, BinanceCandle>();
    const sourceInterval = cryptoSourceInterval(interval);
    const seconds = intradaySeconds(interval);
    const publish = () => {
      if (disposed || revision.current !== generation || keyRef.current !== activeKey) return;
      const merged = new Map(source.map(c => [c.time, c]));
      ticks.forEach((c, time) => merged.set(time, c));
      const ordered = [...merged.values()].sort((a, b) => a.time - b.time).slice(-1500);
      const candles = seconds && sourceInterval !== interval ? aggregateCandles(ordered, seconds) : ordered;
      setSnapshot({ key: activeKey, candles });
    };
    setLoading(true);
    setError(null);
    const ratio = seconds && sourceInterval !== interval ? seconds / (intradaySeconds(sourceInterval) || seconds) : 1;
    fetchKlines(symbol, sourceInterval, Math.min(1000, 500 * ratio)).then(data => {
      source = data;
      publish();
    }).catch(e => {
      if (!disposed && revision.current === generation) setError(e instanceof Error ? e.message : 'Failed to load data');
    }).finally(() => {
      if (!disposed && revision.current === generation) setLoading(false);
    });
    const disconnect = connectKlineWebSocket(symbol, sourceInterval, {
      onCandle: candle => {
        ticks.set(candle.time, candle);
        publish();
      },
    });
    return () => { disposed = true; disconnect(); };
  }, [symbol, interval, activeKey, reloadCount]);

  const candles = snapshot.key === activeKey ? snapshot.candles : NONE;
  return { candles, livePrice: candles[candles.length - 1]?.close ?? 0, loading, error, reload };
}
