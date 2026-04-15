import { useEffect, useState, useRef } from 'react';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { fetchAllTickers } from '@/lib/binanceApi';
import { TrendingUp, TrendingDown } from 'lucide-react';

interface TickerInfo {
  symbol: string;
  label: string;
  price: number;
  changePercent: number;
}

export default function CryptoTopMovers() {
  const { setSelectedPair, usdToInr } = useCryptoStore();
  const [tickers, setTickers] = useState<TickerInfo[]>(() => {
    try {
      const cached = localStorage.getItem('crypto-top-movers');
      return cached ? JSON.parse(cached) : [];
    } catch { return []; }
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
        setTickers(valid);
        try { localStorage.setItem('crypto-top-movers', JSON.stringify(valid)); } catch {}
      } catch (e) {
        console.warn('CryptoTopMovers fetch error:', e);
      }
    };

    load();
    const interval = setInterval(load, 60_000);
    return () => {
      mountedRef.current = false;
      clearInterval(interval);
    };
  }, [usdToInr]);

  if (tickers.length === 0) return null;

  const sorted = [...tickers].sort((a, b) => b.changePercent - a.changePercent);
  const gainers = sorted.filter(t => t.changePercent > 0).slice(0, 8);
  const losers = [...sorted].reverse().filter(t => t.changePercent < 0).slice(0, 8);

  return (
    <div className="space-y-3">
      {gainers.length > 0 && (
        <div>
          <div className="flex items-center justify-between px-1 mb-2">
            <div className="flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5 text-gain/70" />
              <span className="text-[12px] font-semibold text-foreground/80">Top Gainers</span>
            </div>
          </div>
          <div className="flex gap-2 overflow-x-auto scrollbar-thin pb-1">
            {gainers.map(t => (
              <button
                key={t.symbol}
                onClick={() => setSelectedPair(t.symbol)}
                className="flex-shrink-0 bg-gain/5 hover:bg-gain/8 rounded-2xl px-3.5 py-2.5 min-w-[95px] text-left active:scale-95 transition-all duration-150"
              >
                <div className="font-mono text-[11px] font-bold text-foreground/90">{t.label}</div>
                <div className="font-mono text-[13px] font-bold text-foreground mt-0.5">₹{t.price.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
                <div className="font-mono text-[11px] font-semibold text-gain mt-0.5">+{t.changePercent.toFixed(2)}%</div>
              </button>
            ))}
          </div>
        </div>
      )}
      {losers.length > 0 && (
        <div>
          <div className="flex items-center justify-between px-1 mb-2">
            <div className="flex items-center gap-1.5">
              <TrendingDown className="w-3.5 h-3.5 text-loss/70" />
              <span className="text-[12px] font-semibold text-foreground/80">Top Losers</span>
            </div>
          </div>
          <div className="flex gap-2 overflow-x-auto scrollbar-thin pb-1">
            {losers.map(t => (
              <button
                key={t.symbol}
                onClick={() => setSelectedPair(t.symbol)}
                className="flex-shrink-0 bg-loss/5 hover:bg-loss/8 rounded-2xl px-3.5 py-2.5 min-w-[95px] text-left active:scale-95 transition-all duration-150"
              >
                <div className="font-mono text-[11px] font-bold text-foreground/90">{t.label}</div>
                <div className="font-mono text-[13px] font-bold text-foreground mt-0.5">₹{t.price.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
                <div className="font-mono text-[11px] font-semibold text-loss mt-0.5">{t.changePercent.toFixed(2)}%</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}