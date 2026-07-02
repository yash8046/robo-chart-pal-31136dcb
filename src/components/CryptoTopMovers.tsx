import { formatINR, formatMoneyINR, formatCompactINR as formatCompact } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { useEffect, useState, useRef } from 'react';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { fetchAllTickers, fetchKlines } from '@/lib/binanceApi';
import { TrendingUp, TrendingDown } from 'lucide-react';
import CryptoLogo from './CryptoLogo';
import Sparkline from './Sparkline';
import AssetListRow from '@/components/AssetListRow';


interface TickerInfo {
  symbol: string;
  label: string;
  price: number;
  changePercent: number;
}

const getChangeAmount = (price: number, changePercent: number) => {
  const previousPrice = changePercent <= -100 ? 0 : price / (1 + changePercent / 100);
  return price - previousPrice;
};

const SPARK_TTL = 5 * 60_000;
const sparkCache: Record<string, { data: number[]; ts: number }> = (() => {
  try { return JSON.parse(localStorage.getItem('crypto-spark-cache') || '{}'); } catch { return {}; }
})();
function persistSparkCache() {
  try { localStorage.setItem('crypto-spark-cache', JSON.stringify(sparkCache)); } catch {}
}

export default function CryptoTopMovers({ onSelect }: { onSelect?: (symbol: string) => void }) {
  const { setSelectedPair, usdToInr } = useCryptoStore();
  const [tickers, setTickers] = useState<TickerInfo[]>(() => {
    try {
      const cached = localStorage.getItem('crypto-top-movers');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
  });
  const [sparks, setSparks] = useState<Record<string, number[]>>(() => {
    const out: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(sparkCache)) out[k] = v.data;
    return out;
  });
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const symbols = CRYPTO_PAIRS.map(p => p.symbol);

    const load = async () => {
      try {
        const tickerMap = await fetchAllTickers(symbols);
        if (!mountedRef.current) return;
        const valid: TickerInfo[] = [];
        for (const p of CRYPTO_PAIRS) {
          const data = tickerMap.get(p.symbol.toUpperCase());
          if (data) {
            valid.push({
              symbol: p.symbol,
              label: p.baseAsset,
              price: parseFloat(data.lastPrice) * usdToInr,
              changePercent: parseFloat(data.priceChangePercent),
            });
          }
        }
        if (valid.length > 0) {
          setTickers(valid);
          try { localStorage.setItem('crypto-top-movers', JSON.stringify(valid)); } catch {}
        } else {
          console.warn('CryptoTopMovers: empty ticker response, keeping previous data');
        }
      } catch (e) {
        console.warn('CryptoTopMovers fetch error (keeping cached):', e);
      }
    };

    load();
    const interval = setInterval(load, 60_000);
    return () => {
      mountedRef.current = false;
      clearInterval(interval);
    };
  }, [usdToInr]);

  // Lazy-load sparkline klines for the visible (top gainers + losers) cards.
  const sortedAll = [...tickers].sort((a, b) => b.changePercent - a.changePercent);
  const visibleSymbols = [
    ...sortedAll.filter(t => t.changePercent > 0).slice(0, 4),
    ...[...sortedAll].reverse().filter(t => t.changePercent < 0).slice(0, 4),
  ].map(t => t.symbol);

  useEffect(() => {
    if (visibleSymbols.length === 0) return;
    let cancelled = false;
    (async () => {
      const updates: Record<string, number[]> = {};
      await Promise.allSettled(visibleSymbols.map(async (sym) => {
        const cached = sparkCache[sym];
        if (cached && Date.now() - cached.ts < SPARK_TTL) return;
        try {
          // 24 × 1h candles ≈ last 24 hours
          const klines = await fetchKlines(sym, '1h', 24);
          // fetchKlines returns objects ({ close, open, ... }), not raw arrays.
          const closes = (klines || []).map((k) => k.close).filter((n) => Number.isFinite(n) && n > 0);
          if (closes.length > 1) {
            updates[sym] = closes;
            sparkCache[sym] = { data: closes, ts: Date.now() };
          }
        } catch {}
      }));
      if (!cancelled && Object.keys(updates).length) {
        persistSparkCache();
        setSparks(prev => ({ ...prev, ...updates }));
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleSymbols.join('|')]);

  if (tickers.length === 0) return null;

  const gainers = sortedAll.filter(t => t.changePercent > 0).slice(0, 4);
  const losers = [...sortedAll].reverse().filter(t => t.changePercent < 0).slice(0, 4);

  const handleClick = (sym: string) => {
    setSelectedPair(sym);
    onSelect?.(sym);
  };

  return (
    <div className="space-y-6">
      {gainers.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <div>
              <p className="text-[13px] font-semibold text-foreground/85">Crypto Movers</p>
              <p className="text-[10px] font-mono text-muted-foreground/40">Live · Binance</p>
            </div>
          </div>
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 px-1">
              <TrendingUp className="w-3.5 h-3.5 text-gain/70" />
              <span className="text-[12px] font-semibold text-foreground/80">Top Gainers</span>
            </div>
            <div className="space-y-2">
              {gainers.map(t => (
                <AssetListRow
                  key={`g-${t.symbol}`}
                  asset={{ symbol: t.label, name: `${t.label}/USDT`, price: t.price, changePercent: t.changePercent, kind: 'crypto', baseAsset: t.label }}
                  onClick={() => handleClick(t.symbol)}
                />
              ))}
            </div>
          </div>
        </div>
      )}
      {losers.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-1.5 px-1">
            <TrendingDown className="w-3.5 h-3.5 text-loss/70" />
            <span className="text-[12px] font-semibold text-foreground/80">Top Losers</span>
          </div>
          <div className="space-y-2">
            {losers.map(t => (
              <AssetListRow
                key={`l-${t.symbol}`}
                asset={{ symbol: t.label, name: `${t.label}/USDT`, price: t.price, changePercent: t.changePercent, kind: 'crypto', baseAsset: t.label }}
                onClick={() => handleClick(t.symbol)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

