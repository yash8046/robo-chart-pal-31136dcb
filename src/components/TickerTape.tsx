// Scrolling ticker tape — ZeroStake-style live price band pinned to the top
// of the app shell under the header. Reads live index prices directly from
// the same batched upstream endpoint MarketIndices uses, so it keeps working
// even for a user with an empty watchlist. Opt-out via Tools → Ticker Tape;
// users there also pick WHICH indices to include and whether to append their
// watchlist.

import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Link } from 'react-router-dom';
import { useTradingStore } from '@/stores/tradingStore';
import { useActiveCurrency } from '@/hooks/useActiveCurrency';
import { formatPrice as formatActivePrice } from '@/lib/exchangeRate';
import { getIndicesBatch, type IndexQuote } from '@/lib/stocks/marketClient';
import {
  TICKER_TAPE_PRESETS,
  useTickerTape,
} from '@/lib/appPreferences';

interface Row {
  key: string;
  symbol: string;        // display label (e.g. "NIFTY 50")
  price: number;
  changePct: number | null;
  href: string;
  nativeCcy: 'INR' | 'USD';
}

const INDEX_REFRESH_MS = 20000;
// How many consecutive fetch failures we tolerate before pausing the fetch
// loop for a minute — stops wedged screens from hammering the endpoint.
const FETCH_BACKOFF_FAILS = 3;

export default function TickerTape() {
  const [prefs] = useTickerTape();
  const currency = useActiveCurrency();
  const watchlist = useTradingStore(useShallow(s => s.watchlist));

  // Live index map from the upstream batched endpoint. Only fetches the
  // symbols the user has enabled; refreshes every 20 s while the page is
  // visible so the band stays within a minute of truth.
  const [indexMap, setIndexMap] = useState<Record<string, IndexQuote | null>>({});
  useEffect(() => {
    if (!prefs.enabled || prefs.symbols.length === 0) return;
    let cancelled = false;
    let fails = 0;
    const load = async () => {
      // Split into NSE vs BSE so each exchange gets its own batched call,
      // matching marketClient.getIndicesBatch's one-exchange-per-call API.
      const nse = prefs.symbols.filter(s => !s.startsWith('^BSE'));
      const bse = prefs.symbols.filter(s => s.startsWith('^BSE'));
      try {
        const [nseRes, bseRes] = await Promise.all([
          nse.length ? getIndicesBatch(nse, 'NSE') : Promise.resolve({ indices: {} as Record<string, IndexQuote>, missing: [] }),
          bse.length ? getIndicesBatch(bse, 'BSE') : Promise.resolve({ indices: {} as Record<string, IndexQuote>, missing: [] }),
        ]);
        if (cancelled) return;
        fails = 0;
        setIndexMap(prev => ({ ...prev, ...nseRes.indices, ...bseRes.indices }));
      } catch {
        fails += 1;
      }
    };
    load();
    const t = setInterval(() => {
      if (fails >= FETCH_BACKOFF_FAILS) { fails = 0; return; } // skip one cycle
      load();
    }, INDEX_REFRESH_MS);
    return () => { cancelled = true; clearInterval(t); };
  }, [prefs.enabled, prefs.symbols]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const preset of TICKER_TAPE_PRESETS) {
      if (!prefs.symbols.includes(preset.symbol)) continue;
      const ix = indexMap[preset.symbol];
      if (!ix || typeof ix.ltp !== 'number') continue;
      out.push({
        key: `ix-${preset.symbol}`,
        symbol: preset.display,
        price: ix.ltp,
        changePct: typeof ix.dayChangePerc === 'number' ? ix.dayChangePerc : null,
        href: '/',
        nativeCcy: 'INR',
      });
    }
    if (prefs.includeWatchlist) {
      for (const w of watchlist) {
        if (!w || typeof w.price !== 'number') continue;
        if (TICKER_TAPE_PRESETS.some(p => p.symbol === w.symbol)) continue;
        const isUs = !w.yahooSymbol?.endsWith('.NS') && !w.yahooSymbol?.endsWith('.BO') && !w.symbol.startsWith('^NSE') && !w.symbol.startsWith('^BSE');
        out.push({
          key: `w-${w.symbol}`,
          symbol: w.symbol,
          price: w.price,
          changePct: typeof w.changePercent === 'number' ? w.changePercent : null,
          href: `/stocks/${encodeURIComponent(w.symbol)}`,
          nativeCcy: isUs ? 'USD' : 'INR',
        });
      }
    }
    return out;
  }, [prefs.symbols, prefs.includeWatchlist, indexMap, watchlist]);

  if (!prefs.enabled || rows.length === 0) return null;

  const fmtPrice = (v: number, nativeCcy: 'INR' | 'USD') => formatActivePrice(v, nativeCcy, { decimals: 2 });

  // Duplicate the row list so the CSS translate from -50% loops seamlessly.
  const doubled = [...rows, ...rows];

  return (
    <div
      aria-label="Market ticker"
      className="pointer-events-auto relative isolate z-[55] w-full overflow-hidden border-b border-border/40 bg-background/85 py-1.5 backdrop-blur-xl"
      style={{
        maskImage: 'linear-gradient(to right, transparent, black 32px, black calc(100% - 32px), transparent)',
        WebkitMaskImage: 'linear-gradient(to right, transparent, black 32px, black calc(100% - 32px), transparent)',
      }}
    >
      <div
        className="flex min-w-[200%] gap-6 whitespace-nowrap"
        style={{ animation: `ticker-tape ${prefs.speedSeconds}s linear infinite` }}
      >
        {doubled.map((row, i) => {
          const pct = row.changePct;
          const positive = (pct ?? 0) >= 0;
          void currency;
          return (
            <Link
              key={`${row.key}-${i}`}
              to={row.href}
              className="flex items-baseline gap-1.5 font-mono text-[11px] text-foreground/90"
            >
              <span className="font-semibold">{row.symbol}</span>
              <span className="tabular-nums text-foreground">{fmtPrice(row.price, row.nativeCcy)}</span>
              {pct != null && (
                <span className={`tabular-nums ${positive ? 'text-gain' : 'text-loss'}`}>
                  {positive ? '+' : ''}{pct.toFixed(2)}%
                </span>
              )}
            </Link>
          );
        })}
      </div>
      <style>{`
        @keyframes ticker-tape {
          from { transform: translateX(0); }
          to { transform: translateX(-50%); }
        }
      `}</style>
    </div>
  );
}
