import { formatINR, formatMoneyINR, formatCompactINR as formatCompact } from '@/lib/exchangeRate';
import { useShallow } from 'zustand/react/shallow';
import { bumpCounter } from '@/lib/trackCounter';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { useEffect, useMemo, useState, useRef } from 'react';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { fetchKlines } from '@/lib/binanceApi';
import { useLiveCryptoPrices } from '@/hooks/useLivePrice';
import { TrendingUp, TrendingDown } from 'lucide-react';
import CryptoLogo from './CryptoLogo';
import WatchlistStar from '@/components/home/WatchlistStar';
import { Button } from '@/components/ui/button';
import Sparkline from './Sparkline';
import BannerAdSlot from '@/components/ads/BannerAdSlot';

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
  const { setSelectedPair, usdToInr } = useCryptoStore(useShallow((s) => ({ setSelectedPair: s.setSelectedPair, usdToInr: s.usdToInr })));
  const allSymbols = useMemo(() => CRYPTO_PAIRS.map((p) => p.symbol), []);
  const priceMap = useLiveCryptoPrices(allSymbols);

  const [sparks, setSparks] = useState<Record<string, number[]>>(() => {
    const out: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(sparkCache)) out[k] = v.data;
    return out;
  });
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);

  const tickers: TickerInfo[] = useMemo(() => {
    const arr: TickerInfo[] = [];
    for (const p of CRYPTO_PAIRS) {
      const q = priceMap[p.symbol.toUpperCase()];
      if (!q) continue;
      arr.push({
        symbol: p.symbol,
        label: p.baseAsset,
        price: q.price * usdToInr,
        changePercent: q.changePct,
      });
    }
    return arr;
  }, [priceMap, usdToInr]);

  // Persist a snapshot so we have something to paint before the WS warms up.
  useEffect(() => {
    if (tickers.length === 0) return;
    try { localStorage.setItem('crypto-top-movers', JSON.stringify(tickers)); } catch {}
  }, [tickers]);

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
    bumpCounter('mover_taps');
    setSelectedPair(sym);
    onSelect?.(sym);
  };

  const Card = ({ t }: { t: TickerInfo }) => {
    const changeAmount = getChangeAmount(t.price, t.changePercent);
    const spark = sparks[t.symbol];

    return (
      <div className="relative min-w-0">
        <WatchlistStar symbol={t.symbol} name={t.label} crypto />
        <Button variant="ghost" onClick={() => handleClick(t.symbol)}
          className="block h-auto min-h-[110px] w-full whitespace-normal rounded-3xl p-4 text-left glass-surface hover:bg-card">

        <div className="flex items-center gap-2 pr-7">
          <CryptoLogo baseAsset={t.label} size={26} />
          <div className="min-w-0">
            <div className="font-mono text-[12px] font-bold text-foreground/90 truncate">{t.label}</div>
            <div className="text-[10px] text-muted-foreground/50 truncate">USDT</div>
          </div>
        </div>
        <div className="mt-2 flex items-end justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="truncate font-mono text-[16px] font-bold text-foreground">
              {formatMoneyINR(t.price, { decimals: 1 })}
            </div>
            <div className={`truncate font-mono text-[12px] font-semibold mt-1 ${t.changePercent >= 0 ? 'text-gain' : 'text-loss'}`}>
              {t.changePercent >= 0 ? '+' : ''}{t.changePercent.toFixed(2)}%
              {Number.isFinite(changeAmount) && Math.abs(changeAmount) > 0 && (
                <span className="ml-1 text-[10px] font-bold opacity-80">
                  ({changeAmount >= 0 ? '+' : ''}{formatMoneyINR(Math.abs(changeAmount), { decimals: 2 })})
                </span>
              )}
            </div>
          </div>
          {spark && spark.length > 1 && (
            <Sparkline data={spark} positive={t.changePercent >= 0} width={56} height={24} className="hidden md:block shrink-0 opacity-90" />
          )}
        </div>
        </Button>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {gainers.length > 0 && (
        <div className="space-y-3">
          <BannerAdSlot placement="crypto_movers_top" />
          <div className="flex items-center justify-between px-1">
            <div>
              <p className="text-[13px] font-semibold text-foreground/85">Crypto Movers</p>
              <p className="text-[10px] font-mono text-muted-foreground/40">Live</p>
            </div>
          </div>
          <div>
            <div className="flex items-center gap-1.5 px-1 mb-2">
              <TrendingUp className="w-3.5 h-3.5 text-gain/70" />
              <span className="text-[12px] font-semibold text-foreground/80">Top Gainers</span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {gainers.map(t => <Card key={`g-${t.symbol}`} t={t} />)}
            </div>
          </div>
        </div>
      )}
      {losers.length > 0 && (
        <div>
          <BannerAdSlot placement="crypto_losers_top" />
          <div className="flex items-center gap-1.5 px-1 mb-2">
            <TrendingDown className="w-3.5 h-3.5 text-loss/70" />
            <span className="text-[12px] font-semibold text-foreground/80">Top Losers</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {losers.map(t => <Card key={`l-${t.symbol}`} t={t} />)}
          </div>
        </div>
      )}
    </div>
  );
}
