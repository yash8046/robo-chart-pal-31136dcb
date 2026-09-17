import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { useLiveCryptoPrice } from '@/hooks/useLivePrice';
import { formatINR, formatCompactINR as formatCompactINRBase, getActiveCurrency } from '@/lib/exchangeRate';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';

function formatCompactINR(val: number) {
  return formatCompactINRBase(val);
}

interface Stats {
  lastPrice: number;
  changePct: number;
  high: number;
  low: number;
  volume: number;
  quoteVolume: number;
}

export default function CryptoFundamentals() {
  const { selectedPair, usdToInr } = useCryptoStore(useShallow((s) => ({ selectedPair: s.selectedPair, usdToInr: s.usdToInr })));
  const pair = CRYPTO_PAIRS.find(p => p.symbol === selectedPair);
  useActiveCurrency();

  const q = useLiveCryptoPrice(selectedPair);
  const stats: Stats | null = useMemo(() => {
    if (!q) return null;
    return {
      lastPrice: q.price * usdToInr,
      changePct: q.changePct,
      high: (q.high ?? 0) * usdToInr,
      low: (q.low ?? 0) * usdToInr,
      volume: q.volume ?? 0,
      quoteVolume: (q.quoteVolume ?? 0) * usdToInr,
    };
  }, [q, usdToInr]);

  if (!stats) return null;

  const items = [
    { label: '24h High', value: formatCompactINR(stats.high) },
    { label: '24h Low', value: formatCompactINR(stats.low) },
    { label: '24h Change', value: `${stats.changePct >= 0 ? '+' : ''}${stats.changePct.toFixed(2)}%`, color: stats.changePct >= 0 ? 'text-gain' : 'text-loss' },
    { label: 'Volume', value: stats.volume.toLocaleString('en-IN', { maximumFractionDigits: 0 }) + ` ${pair?.baseAsset || ''}` },
    { label: 'Quote Vol', value: formatCompactINR(stats.quoteVolume) },
    { label: 'Last Price', value: formatINR(stats.lastPrice) },
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <span className="text-[13px] font-semibold text-foreground/85">{pair?.label || selectedPair} Fundamentals</span>
        <span className="text-[10px] font-mono text-muted-foreground/40">24h</span>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {items.map((it) => (
          <div key={it.label} className="rounded-2xl bg-card/40 p-3 space-y-0.5">
            <p className="text-[9px] text-muted-foreground/40 uppercase tracking-wider">{it.label}</p>
            <p className={`font-mono text-[13px] font-bold ${it.color || 'text-foreground/85'}`}>{it.value}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
