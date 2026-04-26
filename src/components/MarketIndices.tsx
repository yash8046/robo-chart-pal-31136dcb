import { useEffect, useState } from 'react';
import { Activity, ArrowDownRight, ArrowUpRight, BarChart3 } from 'lucide-react';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';

interface MarketIndexData {
  name: string;
  symbol: string;
  value: number;
  change: number;
  open: number;
  high: number;
  low: number;
  previousClose: number;
  volume?: number;
}

const INDEX_PLACEHOLDERS: MarketIndexData[] = [
  { name: 'NIFTY 50', symbol: '^NSEI', value: 23897.95, change: -1.14, open: 24120.4, high: 24210.65, low: 23870.2, previousClose: 24172.55 },
  { name: 'SENSEX', symbol: '^BSESN', value: 76664.21, change: -1.29, open: 77580.6, high: 77802.14, low: 76581.3, previousClose: 77664.38 },
  { name: 'BANK NIFTY', symbol: '^NSEBANK', value: 51200.45, change: 0.45, open: 50982.1, high: 51360.75, low: 50844.25, previousClose: 50971.05 },
];

const formatIndexValue = (value: number) => value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const formatVolume = (value?: number) => value == null ? '—' : value.toLocaleString('en-IN');

export function IndexCard({ index, onClick }: { index: MarketIndexData; onClick: () => void }) {
  const isPositive = index.change >= 0;

  return (
    <button
      type="button"
      onClick={onClick}
      className="min-w-[156px] flex-1 rounded-2xl glass-surface px-3.5 py-3 text-left transition-all duration-200 active:scale-[0.98] hover:bg-accent/60"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold text-foreground truncate">{index.name}</p>
          <p className="mt-1 font-mono text-[13px] font-semibold text-foreground">{formatIndexValue(index.value)}</p>
        </div>
        {isPositive ? <ArrowUpRight className="h-3.5 w-3.5 text-gain" /> : <ArrowDownRight className="h-3.5 w-3.5 text-loss" />}
      </div>
      <p className={`mt-1.5 font-mono text-[12px] font-bold ${isPositive ? 'text-gain' : 'text-loss'}`}>
        {isPositive ? '+' : ''}{index.change.toFixed(2)}%
      </p>
    </button>
  );
}

export default function MarketIndices() {
  const [indices, setIndices] = useState<MarketIndexData[]>(INDEX_PLACEHOLDERS);
  const [selectedIndex, setSelectedIndex] = useState<MarketIndexData | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadIndices() {
      const results = await Promise.allSettled(
        INDEX_PLACEHOLDERS.map(async (item) => {
          const snapshot = await fetchYahooFinanceData(item.symbol, 'SD_1D', false, 'IN', false, true);
          const candles = snapshot.candles || [];
          const latest = candles[candles.length - 1];
          const highs = candles.map((c) => c.high);
          const lows = candles.map((c) => c.low);
          const volumes = candles.map((c) => c.volume);
          const value = snapshot.regularMarketPrice || latest?.close || item.value;
          const previousClose = snapshot.previousClose || item.previousClose;

          return {
            ...item,
            value,
            previousClose,
            change: previousClose > 0 ? ((value - previousClose) / previousClose) * 100 : item.change,
            open: candles[0]?.open || item.open,
            high: highs.length ? Math.max(...highs) : item.high,
            low: lows.length ? Math.min(...lows) : item.low,
            volume: volumes.length ? volumes[volumes.length - 1] : item.volume,
          };
        }),
      );

      if (cancelled) return;
      setIndices((current) => results.map((result, index) => result.status === 'fulfilled' ? result.value : current[index]));
    }

    loadIndices();
    const interval = window.setInterval(loadIndices, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, []);

  const trend = selectedIndex?.change == null ? 'Neutral' : selectedIndex.change > 0.15 ? 'Positive' : selectedIndex.change < -0.15 ? 'Negative' : 'Neutral';

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5">
          <BarChart3 className="h-3.5 w-3.5 text-primary" />
          <h2 className="text-[13px] font-semibold text-foreground">Market Indices</h2>
        </div>
        <span className="text-[10px] font-mono text-muted-foreground">Live ready</span>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-thin">
        {indices.map((index) => <IndexCard key={index.symbol} index={index} onClick={() => setSelectedIndex(index)} />)}
      </div>

      <Drawer open={!!selectedIndex} onOpenChange={(open) => !open && setSelectedIndex(null)}>
        <DrawerContent className="max-h-[82dvh] glass-card-strong border-border/30">
          {selectedIndex && (
            <>
              <DrawerHeader className="text-left">
                <DrawerTitle className="flex items-center justify-between gap-3 text-foreground">
                  <span>{selectedIndex.name}</span>
                  <span className={`font-mono text-sm ${selectedIndex.change >= 0 ? 'text-gain' : 'text-loss'}`}>
                    {selectedIndex.change >= 0 ? '+' : ''}{selectedIndex.change.toFixed(2)}%
                  </span>
                </DrawerTitle>
                <DrawerDescription className="font-mono text-2xl font-bold text-foreground">
                  {formatIndexValue(selectedIndex.value)}
                </DrawerDescription>
              </DrawerHeader>
              <div className="px-4 pb-6 space-y-4 overflow-y-auto">
                <div className="grid grid-cols-2 gap-2">
                  {[
                    ['Open', selectedIndex.open],
                    ['High', selectedIndex.high],
                    ['Low', selectedIndex.low],
                    ['Prev Close', selectedIndex.previousClose],
                  ].map(([label, value]) => (
                    <div key={label} className="rounded-2xl bg-card/40 p-3">
                      <p className="text-[10px] font-semibold text-muted-foreground">{label}</p>
                      <p className="mt-1 font-mono text-sm font-bold text-foreground">{formatIndexValue(value as number)}</p>
                    </div>
                  ))}
                </div>
                <div className="rounded-2xl bg-card/40 p-3 flex items-center justify-between">
                  <div>
                    <p className="text-[10px] font-semibold text-muted-foreground">Volume</p>
                    <p className="mt-1 font-mono text-sm font-bold text-foreground">{formatVolume(selectedIndex.volume)}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Activity className={`h-4 w-4 ${trend === 'Positive' ? 'text-gain' : trend === 'Negative' ? 'text-loss' : 'text-primary'}`} />
                    <span className="text-sm font-semibold text-foreground">{trend}</span>
                  </div>
                </div>
              </div>
            </>
          )}
        </DrawerContent>
      </Drawer>
    </section>
  );
}
