// Global Indices — live snapshot of the main US / Asia / Europe benchmarks.
// Reads Yahoo Finance via the shared yahoo helper (same path StockDetailPage
// uses) with a 60 s refresh, so a weekend tab doesn't hammer the endpoint.

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, Globe, Loader2 } from 'lucide-react';
import ToolLayout from '@/components/tools/ToolLayout';
import { cn } from '@/lib/utils';
import { fetchYahooFinanceData } from '@/lib/yahooFinance';
import { daySnapshot } from '@/lib/tools/dayChange';

interface IndexSpec { group: 'India' | 'US' | 'Asia' | 'Europe'; display: string; yahoo: string; }

const INDICES: IndexSpec[] = [
  { group: 'India',  display: 'NIFTY 50',     yahoo: '^NSEI' },
  { group: 'India',  display: 'BANKNIFTY',    yahoo: '^NSEBANK' },
  { group: 'India',  display: 'SENSEX',       yahoo: '^BSESN' },
  { group: 'India',  display: 'FINNIFTY',     yahoo: '^CNXFIN' },
  { group: 'US',     display: 'S&P 500',      yahoo: '^GSPC' },
  { group: 'US',     display: 'Dow Jones',    yahoo: '^DJI' },
  { group: 'US',     display: 'Nasdaq',       yahoo: '^IXIC' },
  { group: 'US',     display: 'Russell 2000', yahoo: '^RUT' },
  { group: 'Asia',   display: 'Nikkei 225',   yahoo: '^N225' },
  { group: 'Asia',   display: 'Hang Seng',    yahoo: '^HSI' },
  { group: 'Asia',   display: 'Shanghai',     yahoo: '000001.SS' },
  { group: 'Asia',   display: 'Kospi',        yahoo: '^KS11' },
  { group: 'Europe', display: 'FTSE 100',     yahoo: '^FTSE' },
  { group: 'Europe', display: 'DAX',          yahoo: '^GDAXI' },
  { group: 'Europe', display: 'CAC 40',       yahoo: '^FCHI' },
  { group: 'Europe', display: 'STOXX 50',     yahoo: '^STOXX50E' },
];

interface Quote { price: number | null; changePct: number | null; }

export default function GlobalIndicesPage() {
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      // One fetch per symbol — Yahoo is per-symbol anyway. Parallel.
      const results = await Promise.all(
        INDICES.map(async ix => {
          try {
            const d = await fetchYahooFinanceData(ix.yahoo, '1D', false, 'US', false, true);
            return [ix.yahoo, daySnapshot(d)] as const;
          } catch { return [ix.yahoo, { price: null, changePct: null }] as const; }
        }),
      );
      if (cancelled) return;
      // A failed refresh keeps the price already shown.
      setQuotes((shown) => Object.fromEntries(results.map(([symbol, q]) => [symbol, q.price == null && shown[symbol] ? shown[symbol] : q])));
      setLoading(false);
    };
    load();
    const t = setInterval(load, 60_000);
    return () => { cancelled = true; clearInterval(t); };
  }, []);

  const grouped = useMemo(() => {
    const out: Record<string, IndexSpec[]> = { India: [], US: [], Asia: [], Europe: [] };
    for (const ix of INDICES) out[ix.group].push(ix);
    return out;
  }, []);

  return (
    <ToolLayout title="Global Indices">
      {loading && (
        <div className="flex items-center gap-2 px-2 py-3 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading quotes…
        </div>
      )}
      {!loading && INDICES.every((ix) => quotes[ix.yahoo]?.price == null) && (
        <p role="alert" className="px-2 py-3 text-xs text-muted-foreground">Prices are not available right now. The page tries again every minute.</p>
      )}
      {(['India', 'US', 'Asia', 'Europe'] as const).map(region => (
        <section key={region} className="space-y-2">
          <h2 className="flex items-center gap-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            <Globe className="h-3.5 w-3.5" /> {region}
          </h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {grouped[region].map(ix => {
              const q = quotes[ix.yahoo];
              const price = q?.price ?? null;
              const pct = q?.changePct ?? null;
              const positive = (pct ?? 0) >= 0;
              return (
                <Link
                  key={ix.yahoo}
                  to={`/stock/${encodeURIComponent(ix.yahoo)}`}
                  className="glass-card flex items-center justify-between rounded-xl p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{ix.display}</p>
                    <p className="truncate text-[10px] text-muted-foreground">{ix.yahoo}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-sm font-semibold tabular-nums">
                      {price != null ? price.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—'}
                    </p>
                    {pct != null && (
                      <p className={cn('flex items-center justify-end gap-0.5 font-mono text-[11px] tabular-nums', positive ? 'text-gain' : 'text-loss')}>
                        {positive ? <ArrowUpRight className="h-3 w-3" /> : <ArrowDownRight className="h-3 w-3" />}
                        {positive ? '+' : ''}{pct.toFixed(2)}%
                      </p>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </ToolLayout>
  );
}
