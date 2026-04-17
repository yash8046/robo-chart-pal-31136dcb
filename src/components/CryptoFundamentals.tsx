import { useEffect, useState } from 'react';
import { useCryptoStore, CRYPTO_PAIRS } from '@/stores/cryptoStore';
import { fetchAllTickers } from '@/lib/binanceApi';
import { formatINR } from '@/lib/exchangeRate';

interface Stats {
  lastPrice: number;
  changePct: number;
  high: number;
  low: number;
  volume: number;
  quoteVolume: number;
}

function formatCompactINR(val: number) {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 10000000) return `${sign}₹${(abs / 10000000).toFixed(2)}Cr`;
  if (abs >= 100000) return `${sign}₹${(abs / 100000).toFixed(2)}L`;
  if (abs >= 1000) return `${sign}₹${(abs / 1000).toFixed(1)}K`;
  return formatINR(val);
}

export default function CryptoFundamentals() {
  const { selectedPair, usdToInr } = useCryptoStore();
  const [stats, setStats] = useState<Stats | null>(null);
  const pair = CRYPTO_PAIRS.find(p => p.symbol === selectedPair);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        const map = await fetchAllTickers([selectedPair]);
        const t = map.get(selectedPair.toUpperCase());
        if (!t || !mounted) return;
        setStats({
          lastPrice: parseFloat(t.lastPrice) * usdToInr,
          changePct: parseFloat(t.priceChangePercent),
          high: parseFloat(t.highPrice) * usdToInr,
          low: parseFloat(t.lowPrice) * usdToInr,
          volume: parseFloat(t.volume),
          quoteVolume: parseFloat(t.quoteVolume) * usdToInr,
        });
      } catch (e) {
        console.warn('CryptoFundamentals fetch error:', e);
      }
    };
    load();
    const interval = setInterval(load, 30_000);
    return () => { mounted = false; clearInterval(interval); };
  }, [selectedPair, usdToInr]);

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
