// In-place expansion for a watchlist row — matches the ZeroStake watchlist
// sheet. Renders:
//   • "Add note" pill that reveals an inline textarea (per-symbol, local)
//   • Market Depth card (buy/sell totals + proportional bar)
//   • OHLC candle tile (O/H/L/C with a mini inline candlestick)
//   • "Data can sometimes be outdated / incorrect — always do your own research"
//
// OHLC comes from the same stocks-data path StockDetailPage uses, lazy-fetched
// when the row expands so unopened rows don't fan out quote requests.

import { useEffect, useRef, useState } from 'react';
import { NotebookPen, Check } from 'lucide-react';
import { getStockQuote, type StockQuote } from '@/lib/stocks/stocksApi';
import { OrderBookDepth } from '@/components/stocks/OrderBookDepth';

const NOTE_KEY = (symbol: string) => `watchlistNote:v1:${symbol}`;

export function WatchlistExpandedCard({ symbol, isIndex }: { symbol: string; isIndex?: boolean }) {
  // apiSymbol: Groww-style ticker without exchange suffix (RELIANCE, not RELIANCE.NS).
  const apiSymbol = symbol.replace(/\.(NS|BO)$/i, '').toUpperCase();
  const [quote, setQuote] = useState<StockQuote | null>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    // Index tickers (^NSEI etc.) have no cash-segment quote — skip the fetch.
    if (isIndex) return () => { aliveRef.current = false; };
    const tick = async () => {
      try {
        const q = await getStockQuote(apiSymbol, 'NSE');
        if (aliveRef.current && q) setQuote(q);
      } catch { /* leave previous value in place */ }
      if (aliveRef.current) timer = setTimeout(tick, 5_000);
    };
    tick();
    return () => { aliveRef.current = false; if (timer) clearTimeout(timer); };
  }, [apiSymbol, isIndex]);

  const ohlc = quote
    ? { open: quote.open, high: quote.high, low: quote.low, close: quote.close }
    : undefined;

  return (
    <div className="mt-2 space-y-3 pb-3">
      <NoteEditor symbol={symbol} />
      {/* Full 5-level order book — ZeroStake-style bid/ask columns with
          proportional fill bars and a Buy-vs-Sell totals strip. Indices have
          no cash-segment order book so they skip straight to OHLC. */}
      {!isIndex && <OrderBookDepth symbol={apiSymbol} exchange="NSE" />}
      {ohlc && <OhlcOnlyBlock ohlc={ohlc} />}
      <p className="px-2 text-center text-[11px] italic text-muted-foreground/55">
        Data can sometimes be outdated/incorrect — always do your own research.
      </p>
    </div>
  );
}

function NoteEditor({ symbol }: { symbol: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saved, setSaved] = useState('');

  useEffect(() => {
    try {
      const v = localStorage.getItem(NOTE_KEY(symbol)) ?? '';
      setSaved(v);
      setDraft(v);
    } catch { /* localStorage unavailable (private mode) — leave blank */ }
  }, [symbol]);

  const save = () => {
    try { localStorage.setItem(NOTE_KEY(symbol), draft); } catch {}
    setSaved(draft);
    setEditing(false);
  };

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        className="w-full flex items-center justify-center gap-2 rounded-full border border-border bg-card/40 py-2.5 text-[13px] font-medium text-foreground/80 hover:bg-card/60 transition-colors"
      >
        <NotebookPen className="w-3.5 h-3.5" />
        {saved ? 'Edit note' : 'Add note'}
      </button>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-card/40 p-3 space-y-2">
      <textarea aria-label="Watchlist note"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="Why are you watching this? Target, stop, thesis…"
        maxLength={600}
        rows={3}
        className="w-full resize-none rounded-lg bg-muted/30 px-3 py-2 text-[12.5px] text-foreground placeholder:text-muted-foreground/40 outline-none focus:ring-1 focus:ring-primary/40"
      />
      <div className="flex items-center justify-between">
        <span className="text-[10px] text-muted-foreground/50">{draft.length}/600 · saved on this device</span>
        <div className="flex gap-2">
          <button type="button" onClick={() => { setDraft(saved); setEditing(false); }} className="text-[11px] text-muted-foreground/70 px-3 py-1 rounded-full hover:text-foreground">Cancel</button>
          <button type="button" onClick={save} className="flex items-center gap-1 text-[11px] font-semibold text-primary px-3 py-1 rounded-full bg-primary/10 hover:bg-primary/20">
            <Check className="w-3 h-3" /> Save
          </button>
        </div>
      </div>
    </div>
  );
}

// Minimal OHLC card for indices (no market depth; Groww's tr_live_book only
// serves cash equities). Re-uses the same visual as StockMarketDepth's tile.
function OhlcOnlyBlock({ ohlc }: { ohlc: { open: number | null; high: number | null; low: number | null; close: number | null } }) {
  const { open: o, high: h, low: l, close: c } = ohlc;
  const high = h ?? Math.max(o ?? 0, c ?? 0);
  const low = l ?? Math.min(o ?? Infinity, c ?? Infinity);
  const range = Math.max(0.001, high - low);
  const scale = 100 / range;
  const y = (v: number) => Math.max(0, Math.min(100, (high - v) * scale));
  const bullish = (c ?? 0) >= (o ?? 0);
  const bodyTop = y(Math.max(o ?? 0, c ?? 0));
  const bodyBot = y(Math.min(o ?? 0, c ?? 0));
  const fmt = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? '—' : `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  return (
    <div className="rounded-2xl border border-gain/30 bg-card/40 p-4">
      <div className="flex items-center gap-4">
        <div className="flex-1 space-y-2">
          {[['O', o], ['H', h], ['L', l], ['C', c]].map(([k, v]) => (
            <div key={k as string} className="flex items-center gap-3">
              <span className="text-sm font-bold text-foreground/70 w-4">{k as string}:</span>
              <span className="text-sm font-bold tabular-nums text-gain">{fmt(v as number | null | undefined)}</span>
            </div>
          ))}
        </div>
        <svg viewBox="0 0 20 120" width="36" height="140" className="shrink-0">
          <line x1="10" x2="10" y1={10 + y(high)} y2={10 + y(low)} stroke={bullish ? 'hsl(var(--gain))' : 'hsl(var(--loss))'} strokeWidth="1.5" />
          <rect x="4" y={10 + bodyTop} width="12" height={Math.max(2, bodyBot - bodyTop)} fill={bullish ? 'hsl(var(--gain))' : 'hsl(var(--loss))'} rx="1" />
        </svg>
      </div>
    </div>
  );
}
