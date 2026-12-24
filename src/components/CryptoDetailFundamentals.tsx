import { useMemo } from 'react';
import { TrendingUp, TrendingDown, Activity, Layers, DollarSign, BarChart3, Coins, Gauge } from 'lucide-react';
import { formatPrice } from '@/lib/exchangeRate';

/** Fundamentals for a crypto pair. Any missing metric is silently hidden. */
export function CryptoDetailFundamentals({
  pair,
  baseAsset,
  lastPrice,
  changePct,
  high24h,
  low24h,
  volume,
  quoteVolume,
  weekHigh52,
  weekLow52,
  // CoinGecko-style optional extras (pass any subset).
  marketCap,
  circulatingSupply,
  totalSupply,
  maxSupply,
  fullyDilutedValuation,
  ath,
  atl,
  athChangePercent,
  atlChangePercent,
}: {
  pair: string;
  baseAsset: string;
  lastPrice?: number | null;
  changePct?: number | null;
  high24h?: number | null;
  low24h?: number | null;
  volume?: number | null;
  quoteVolume?: number | null;
  weekHigh52?: number | null;
  weekLow52?: number | null;
  marketCap?: number | null;
  circulatingSupply?: number | null;
  totalSupply?: number | null;
  maxSupply?: number | null;
  fullyDilutedValuation?: number | null;
  ath?: number | null;
  atl?: number | null;
  athChangePercent?: number | null;
  atlChangePercent?: number | null;
}) {
  const items = useMemo(() => {
    const rows: { icon: any; label: string; value: string }[] = [];
    const push = (icon: any, label: string, ok: boolean, value: string) => {
      if (ok) rows.push({ icon, label, value });
    };
    const fmtSupply = (n: number) => `${n.toLocaleString('en-US', { maximumFractionDigits: 0 })} ${baseAsset}`;

    push(DollarSign, 'Last Price', lastPrice != null, formatPrice(lastPrice ?? 0, 'USD'));
    push(BarChart3, '24h Change', changePct != null,
      `${(changePct ?? 0) >= 0 ? '+' : ''}${(changePct ?? 0).toFixed(2)}%`);
    push(TrendingUp, '24h High', high24h != null && high24h > 0, formatPrice(high24h ?? 0, 'USD'));
    push(TrendingDown, '24h Low', low24h != null && low24h > 0, formatPrice(low24h ?? 0, 'USD'));
    push(Activity, '24h Volume', volume != null && volume > 0, fmtSupply(volume ?? 0));
    push(Layers, 'Quote Volume', quoteVolume != null && quoteVolume > 0, formatPrice(quoteVolume ?? 0, 'USD'));
    push(TrendingUp, '52w High', weekHigh52 != null && weekHigh52 > 0, formatPrice(weekHigh52 ?? 0, 'USD'));
    push(TrendingDown, '52w Low', weekLow52 != null && weekLow52 > 0, formatPrice(weekLow52 ?? 0, 'USD'));

    push(Gauge, 'Market Cap', marketCap != null && marketCap > 0, formatPrice(marketCap ?? 0, 'USD'));
    push(Gauge, 'Fully Diluted Val.', fullyDilutedValuation != null && fullyDilutedValuation > 0,
      formatPrice(fullyDilutedValuation ?? 0, 'USD'));
    push(Coins, 'Circulating Supply', circulatingSupply != null && circulatingSupply > 0,
      fmtSupply(circulatingSupply ?? 0));
    push(Coins, 'Total Supply', totalSupply != null && totalSupply > 0, fmtSupply(totalSupply ?? 0));
    push(Coins, 'Max Supply', maxSupply != null && maxSupply > 0, fmtSupply(maxSupply ?? 0));

    push(TrendingUp, 'All-Time High', ath != null && ath > 0, formatPrice(ath ?? 0, 'USD'));
    push(BarChart3, 'From ATH', athChangePercent != null,
      `${(athChangePercent ?? 0) >= 0 ? '+' : ''}${(athChangePercent ?? 0).toFixed(2)}%`);
    push(TrendingDown, 'All-Time Low', atl != null && atl > 0, formatPrice(atl ?? 0, 'USD'));
    push(BarChart3, 'From ATL', atlChangePercent != null,
      `${(atlChangePercent ?? 0) >= 0 ? '+' : ''}${(atlChangePercent ?? 0).toFixed(2)}%`);

    return rows;
  }, [pair, baseAsset, lastPrice, changePct, high24h, low24h, volume, quoteVolume, weekHigh52, weekLow52,
      marketCap, circulatingSupply, totalSupply, maxSupply, fullyDilutedValuation, ath, atl, athChangePercent, atlChangePercent]);

  if (items.length === 0) {
    return (
      <div className="rounded-2xl bg-card/40 p-6 text-center">
        <p className="text-xs text-muted-foreground/50">Fundamentals unavailable for this pair.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs font-bold text-foreground/70 uppercase tracking-wider px-1">Market Fundamentals</p>
      <div className="grid grid-cols-2 gap-2.5">
        {items.map((item) => (
          <div key={item.label} className="rounded-2xl bg-card/40 p-3.5 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <item.icon className="w-3 h-3 text-muted-foreground/40" />
              <p className="text-[10px] text-muted-foreground/50 uppercase tracking-wider font-semibold">{item.label}</p>
            </div>
            <p className="font-mono text-sm font-bold text-foreground">{item.value}</p>
          </div>
        ))}
      </div>
      <p className="text-[10px] text-muted-foreground/50 leading-snug px-1">
        Values shown in USD. Metrics are hidden when the exchange doesn't publish them.
      </p>
    </div>
  );
}
