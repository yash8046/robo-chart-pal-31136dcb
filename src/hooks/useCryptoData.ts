import { useState, useEffect, useRef, useCallback } from 'react';
import { fetchKlines, connectKlineWebSocket, type BinanceCandle } from '@/lib/binanceApi';
import { aggregateCandles, cryptoSourceInterval, intradaySeconds } from '@/lib/detailTimeframes';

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
    fetchKlines(symbol, interval, 500).then(data => {
      // fetchKlines already aggregates custom intervals; raw stream ticks are
      // folded into the matching aggregate below, not appended out of order.
      source = data;
      if (sourceInterval !== interval && seconds) {
        ticks.forEach((tick, time) => {
          const bucket = Math.floor(time / seconds) * seconds;
          const last = source[source.length - 1];
          if (last?.time === bucket) source[source.length - 1] = { ...last, high: Math.max(last.high, tick.high), low: Math.min(last.low, tick.low), close: tick.close };
        });
        ticks.clear();
      }
      publish();
    }).catch(e => {
      if (!disposed && revision.current === generation) setError(e instanceof Error ? e.message : 'Failed to load data');
    }).finally(() => {
      if (!disposed && revision.current === generation) setLoading(false);
    });
    const disconnect = connectKlineWebSocket(symbol, sourceInterval, {
      onCandle: candle => {
        if (sourceInterval !== interval && seconds && source.length) {
          const bucket = Math.floor(candle.time / seconds) * seconds;
          const last = source[source.length - 1];
          if (last?.time === bucket) source[source.length - 1] = { ...last, high: Math.max(last.high, candle.high), low: Math.min(last.low, candle.low), close: candle.close };
          else if (!last || bucket > last.time) source.push({ ...candle, time: bucket });
        } else ticks.set(candle.time, candle);
        publish();
      },
    });
    return () => { disposed = true; disconnect(); };
  }, [symbol, interval, activeKey, reloadCount]);

  const candles = snapshot.key === activeKey ? snapshot.candles : [];
  return { candles, livePrice: candles[candles.length - 1]?.close ?? 0, loading, error, reload };
}
