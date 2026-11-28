// F&O Trading Terminal — unified LIVE + REPLAY mobile layout.
//
// Design matches the attached ZeroStake-style screenshot: instrument card at
// the top with a LIVE / REPLAY pill, OHLC row, horizontal timeframe strip, a
// large candle+volume chart, Futures / Options toggle, dual CE+PE mini charts
// in Options mode, and an inline Buy/Sell order ticket that stays visible
// below the chart.
//
// This is a UI composition only — every piece of trading logic (chain, quote,
// account, margin, charges, order mutations, replay dataset, playback clock)
// is re-used from the existing hooks and components. Desktop stays on the
// existing FnoMarketPage layout and never renders this terminal.

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarDays,
  ChevronDown,
  Loader2,
  Maximize2,
  Pause,
  Play,
  RefreshCw,
  Settings2,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { atmStrike } from '../../../../supabase/functions/_shared/options/chain';
import { findInstrument, isMonthlyExpiry, type FnoInstrument } from '../../../../supabase/functions/_shared/options/instruments';
import { fmtExpiry, inr, type FnoQuote } from '@/lib/fno/api';
import { useFnoLiveChain, useFnoLiveFutures } from '@/lib/fno/liveChain';
import { useFnoBatchTicks } from '@/lib/fno/batchStream';
import { useSubscription } from '@/hooks/useSubscription';
import FnoTerminalChart, { type LatestBarSummary } from './FnoTerminalChart';
import FnoTerminalOverlay, { FnoTerminalChartToolbar } from './FnoTerminalOverlay';
import FnoTerminalTicket from './FnoTerminalTicket';
import { type FnoTerminalTicket as FnoTerminalTicketType } from './FnoTerminalOrderTicket';

export type TerminalMode = 'live' | 'replay';
export type TerminalKind = 'futures' | 'options';

const TIMEFRAMES = [
  { key: 1, label: '1m' },
  { key: 3, label: '3m' },
  { key: 5, label: '5m' },
  { key: 15, label: '15m' },
  { key: 30, label: '30m' },
  { key: 60, label: '1H' },
  { key: 240, label: '4H' },
  { key: 1440, label: '1D' },
] as const;

type TimeframeMinutes = typeof TIMEFRAMES[number]['key'];

export interface FnoTerminalLayoutProps {
  symbol: string;
  onSymbolChange: (sym: string) => void;
  instruments: FnoInstrument[];
  pickerLabel?: string;
  inst: FnoInstrument;
  quote: FnoQuote | undefined;
  isLoading: boolean;
  isFetching: boolean;
  onRefresh: () => void;
  change: number | null;
  // Mode + handoff to the existing replay panel for REPLAY mode. The caller
  // owns URL state so ?mode=replay keeps working on reload.
  mode: TerminalMode;
  onModeChange: (m: TerminalMode) => void;
  replayChildren: React.ReactNode;
  // Live chain / expiries drive the Options CE+PE mini charts and the ticket.
  expiry: string;
  onExpiryChange: (e: string) => void;
  // Click-through to the full positions / orders screens (uses existing tabs).
  onOpenPositions: () => void;
  onOpenOrders: () => void;
}

export default function FnoTerminalLayout({
  symbol,
  onSymbolChange,
  instruments,
  pickerLabel,
  inst,
  quote,
  isLoading,
  isFetching,
  onRefresh,
  change,
  mode,
  onModeChange,
  replayChildren,
  expiry,
  onExpiryChange,
  onOpenPositions,
  onOpenOrders,
}: FnoTerminalLayoutProps) {
  const [kind, setKind] = useState<TerminalKind>('futures');
  const [timeframe, setTimeframe] = useState<TimeframeMinutes>(5);
  const [instSheet, setInstSheet] = useState(false);
  const [instSearch, setInstSearch] = useState('');
  const [expirySheet, setExpirySheet] = useState(false);
  const [strikeSheet, setStrikeSheet] = useState(false);
  const [strike, setStrike] = useState<number | null>(null);

  // Live IST clock for the chart toolbar. Ticks every second; pauses when
  // the tab is hidden to save CPU.
  const [clockLabel, setClockLabel] = useState(() =>
    new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }),
  );
  useEffect(() => {
    const tick = () => setClockLabel(
      new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }),
    );
    const id = setInterval(() => { if (!document.hidden) tick(); }, 1000);
    return () => clearInterval(id);
  }, []);

  // Latest bar reported by the chart — drives the on-chart overlay's OHLC +
  // volume numbers. Prefer this over the batch stream so values match the
  // candle the user is actually looking at, especially off-hours when the
  // stream has no fresh ticks but the historical bars are valid.
  const [latestBar, setLatestBar] = useState<LatestBarSummary | null>(null);
  useEffect(() => {
    setLatestBar(null);
  }, [symbol, timeframe]);

  // Default the strike to ATM once a quote arrives.
  useEffect(() => {
    if (!quote || strike !== null) return;
    const base = findInstrument(quote.symbol);
    if (!base) return;
    setStrike(atmStrike(quote.spot, quote.strikeStep ?? base.strikeStep));
  }, [quote, strike]);

  // ── Live contract price (not spot) ───────────────────────────────────────
  // The main price card and the chart's liveLtp need to show the LTP of the
  // *contract* the user is looking at (FUT or CE/PE), not the underlying
  // spot. For pro users, useFnoLiveFutures and useFnoLiveChain both open the
  // fno-stream WebSocket at the pro cadence (default 400 ms) — reading them
  // here is what actually puts a WS tick behind the header. Free users fall
  // back to the REST poll these hooks already own.
  const { plan } = useSubscription();
  const advanced = plan === 'pro' || plan === 'trader';
  const liveFutures = useFnoLiveFutures({ symbol, quote, enabled: mode === 'live' });
  const liveChain = useFnoLiveChain({
    symbol,
    expiry,
    quote,
    range: 10,
    enabled: mode === 'live' && kind === 'options',
  });

  // Futures contracts are usually MONTHLY — the chain's weekly `expiry`
  // (e.g. 2026-12-01) won't match a FUT expiry (2026-12-29). Pick the
  // nearest futures expiry at/after the current chain expiry; fall back to
  // the first future on the board.
  //
  // For MCX the board may include variants: MCX_GOLDM (mini), MCX_GOLDGUINEA
  // (guinea), MCX_GOLDTEN etc. Prefer the main contract whose id starts with
  // `MCX_{SYMBOL}` followed by digits (date), not another letter.
  const mainContractPattern = useMemo(() => {
    if (inst.kind !== 'commodity') return null;
    return new RegExp(`^MCX_${symbol}\\d`);
  }, [inst.kind, symbol]);

  const futuresContract = useMemo(() => {
    if (kind !== 'futures' || !liveFutures.board.length) return undefined;
    const main = mainContractPattern
      ? liveFutures.board.filter(f => mainContractPattern.test(f.contractId ?? ''))
      : liveFutures.board;
    const pool = main.length ? main : liveFutures.board;
    return pool.find(f => f.expiry >= expiry) ?? pool[0];
  }, [liveFutures.board, kind, expiry, mainContractPattern]);
  const futuresExpiry = futuresContract?.expiry;

  const [ticketSide, setTicketSide] = useState<'CE' | 'PE'>('CE');
  const ticket: FnoTerminalTicketType | null = useMemo(() => {
    if (kind === 'futures') {
      const fexp = futuresExpiry ?? expiry;
      if (!fexp) return null;
      return { kind: 'future', expiry: fexp };
    }
    if (!expiry || strike == null) return null;
    return { kind: 'option', expiry, strike, optionType: ticketSide };
  }, [kind, expiry, futuresExpiry, strike, ticketSide]);

  const optionRow = useMemo(() => {
    if (kind !== 'options' || strike == null) return null;
    return liveChain.rows.find(r => r.strike === strike) ?? null;
  }, [liveChain.rows, kind, strike]);

  const optionQuote = useMemo(() => {
    if (!optionRow) return null;
    return ticketSide === 'CE' ? optionRow.ce : optionRow.pe;
  }, [optionRow, ticketSide]);

  // ── ZeroStake-style batch tick stream ───────────────────────────────────
  // Subscribe to the EXACT contract ID we're displaying (FUT or CE/PE).
  // Groww's `/latest_prices_batch` returns a ~500 B payload at the
  // configured cadence (400 ms for pro), so the header LTP updates sub-
  // second instead of waiting for the full chain refresh. Pro-only — free
  // users fall back to the REST chain/futures polls already wired above.
  const focusedContractId = useMemo(() => {
    // Reconstruct the Groww contract id from the user's current view.
    //   NSE/BSE Futures: `{SYMBOL}{YY}{MMM}FUT`         e.g. NIFTY26DECFUT
    //   NSE/BSE Options: `{SYMBOL}{YY}{MMM}{STRK}{CE|PE}`
    //   MCX   Futures:   `MCX_{SYMBOL}{DD}{MMM}{YY}FUT` e.g. MCX_GOLD04DEC26FUT
    //   MCX   Options:   `MCX_{SYMBOL}{DD}{MMM}{YY}{STRK}{CE|PE}`
    const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
    const isMcx = inst.kind === 'commodity';
    const build = (exp: string | undefined, suffix: string) => {
      if (!exp || !/^\d{4}-\d{2}-\d{2}$/.test(exp)) return null;
      const [y, m, d] = exp.split('-');
      const mmm = months[Number(m) - 1];
      const yy = y.slice(2);
      return isMcx
        ? `MCX_${symbol}${d}${mmm}${yy}${suffix}`
        : `${symbol}${yy}${mmm}${suffix}`;
    };
    if (kind === 'futures') return build(futuresExpiry ?? expiry, 'FUT');
    if (kind === 'options' && strike != null) return build(expiry, `${strike}${ticketSide}`);
    return null;
  }, [kind, futuresExpiry, expiry, strike, ticketSide, symbol, inst.kind]);

  const batchTicks = useFnoBatchTicks({
    contractIds: focusedContractId ? [focusedContractId] : [],
    exchange: inst.kind === 'commodity' ? 'MCX' : 'NSE',
    cadenceMs: 400,
    enabled: mode === 'live' && advanced && !!focusedContractId,
  });
  const liveTick = focusedContractId ? batchTicks?.[focusedContractId] : undefined;

  const contractLtp = useMemo(() => {
    // Prefer the batch stream (pro, sub-second); otherwise fall back to the
    // chain/futures snapshot the REST poll already builds for free users.
    // Treat a 0 LTP as "no tick yet" — MCX futures published by Groww's
    // chain endpoint come through as 0 for inactive December contracts on
    // early session days — so we fall back to the underlying spot until a
    // real tick lands.
    if (liveTick?.ltp != null && liveTick.ltp > 0) return liveTick.ltp;
    if (!quote) return null;
    if (kind === 'futures') {
      const fltp = futuresContract?.ltp;
      return fltp != null && fltp > 0 ? fltp : null;
    }
    const oltp = optionQuote?.ltp;
    return oltp != null && oltp > 0 ? oltp : null;
  }, [liveTick, kind, futuresContract, optionQuote, quote]);

  const contractChangePct = useMemo(() => {
    if (liveTick?.dayChangePerc != null) return liveTick.dayChangePerc;
    if (kind === 'futures') return futuresContract?.changePct ?? change;
    return optionQuote?.changePct ?? null;
  }, [liveTick, kind, futuresContract, optionQuote, change]);

  // Day range + volume for the header. Prefer the live contract's OHLC when
  // the chain publishes it; otherwise fall back to the underlying quote.
  const ohlcPreview = useMemo(() => {
    const c = contractLtp ?? quote?.spot ?? 0;
    if (!c) return null;
    return {
      open: quote?.prevClose ?? c,
      high: c,
      low: c,
      close: c,
    };
  }, [contractLtp, quote]);

  const symbolLabel =
    ticket?.kind === 'future'
      ? `${symbol} ${fmtExpiry(ticket.expiry)} FUT`
      : ticket?.kind === 'option'
      ? `${symbol} ${fmtExpiry(ticket.expiry)} ${ticket.strike} ${ticket.optionType}`
      : symbol;

  const strikesForPicker = useMemo(() => {
    if (!quote) return [] as number[];
    const base = findInstrument(quote.symbol);
    if (!base) return [];
    const step = quote.strikeStep ?? base.strikeStep;
    const atm = atmStrike(quote.spot, step);
    const list: number[] = [];
    for (let i = -20; i <= 20; i++) list.push(atm + i * step);
    return list;
  }, [quote]);

  return (
    <main
      className="fno-terminal relative flex min-h-[100dvh] w-full max-w-full flex-col bg-background text-foreground safe-area-top"
      style={{ paddingBottom: 'calc(var(--app-safe-area-inset-bottom) + 72px)' }}
    >
      {/* Compact single-row top strip: instrument picker + LIVE/REPLAY. Price,
          OHLC and Vol now live inside the chart as an overlay (ZeroStake-style)
          so the chart owns the hero real estate and the header stays thin. */}
      <header className="sticky top-0 z-30 shrink-0 border-b border-border/40 bg-background/95 px-3 py-1.5 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setInstSheet(true)}
            aria-label={`Change instrument (currently ${symbol})`}
            className="flex min-h-10 min-w-0 flex-1 items-center gap-1.5 rounded-xl bg-card/60 px-3 py-1 active:scale-[0.98] transition-transform"
          >
            <span className="min-w-0 truncate text-left text-sm font-semibold">
              {kind === 'futures'
                ? `${symbol} ${fmtExpiry(futuresExpiry ?? expiry)} FUT`
                : symbol}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
          <ModePill mode={mode} onChange={onModeChange} />
        </div>
      </header>

      {/* Replay mode — delegate to the existing full ReplayPanel which has
          historical chart, playback, dual CE/PE, order controls, positions. */}
      {mode === 'replay' ? (
        <div className="min-h-0 flex-1">{replayChildren}</div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Timeframes */}
          <div className="shrink-0 overflow-x-auto scrollbar-none border-b border-border/30">
            <div className="flex items-center gap-0.5 p-1">
              {TIMEFRAMES.map(t => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTimeframe(t.key)}
                  className={cn(
                    'min-h-9 shrink-0 rounded-lg px-3 text-xs font-bold transition-colors',
                    timeframe === t.key ? 'bg-primary/15 text-primary' : 'text-muted-foreground',
                  )}
                >
                  {t.label}
                </button>
              ))}
              <div className="ml-auto flex items-center gap-0.5 pr-1">
                <Button variant="ghost" size="icon" className="min-h-9 min-w-9 rounded-lg" aria-label="Refresh" onClick={onRefresh} disabled={isFetching}>
                  <RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} />
                </Button>
                <Button variant="ghost" size="icon" className="min-h-9 min-w-9 rounded-lg" aria-label="Fullscreen">
                  <Maximize2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </div>

          {/* Big chart — hero element, takes most of the vertical space in the
              live view with the OHLC / Vol overlay anchored top-left (like
              ZeroStake). The symbol title inside the overlay is the primary
              touch target for switching instruments on tablets; the header
              dropdown above handles the phone case. */}
          <div className="relative min-h-0 flex-1">
            {isLoading ? (
              <div className="flex h-full items-center justify-center text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : quote ? (
              <>
                <FnoTerminalChart
                  mode="live"
                  symbol={inst.kind === 'commodity' && focusedContractId ? focusedContractId : symbol}
                  exchange={inst.kind === 'commodity' ? 'MCX' : 'NSE'}
                  intervalMinutes={timeframe as never}
                  liveLtp={contractLtp ?? quote.spot}
                  yahooFallback={inst.kind === 'commodity' ? inst.underlyingYahoo : null}
                  scaleToIndianSpot={inst.kind === 'commodity' ? (contractLtp ?? quote.spot) : null}
                  onLatestBar={setLatestBar}
                />
                <FnoTerminalOverlay
                  symbolLabel={symbolLabel}
                  timeframe={TIMEFRAMES.find(t => t.key === timeframe)?.label ?? `${timeframe}m`}
                  ltp={contractLtp ?? latestBar?.close ?? quote.spot ?? null}
                  changePct={contractChangePct ?? change ?? null}
                  changeAbs={
                    contractChangePct != null && quote
                      ? ((contractLtp ?? latestBar?.close ?? quote.spot) * contractChangePct) / 100
                      : null
                  }
                  // Prefer the chart's own latest-bar volume — matches the
                  // last visible bar the user sees. Only fall back to the
                  // batch stream (session day total) when the chart has no
                  // bar yet.
                  volume={latestBar?.volume ?? liveTick?.volume ?? null}
                  onPickTimeframe={() => setInstSheet(true)}
                />
              </>
            ) : (
              <div className="flex h-full items-center justify-center p-4 text-center text-sm text-muted-foreground">
                Live feed not ready yet.
              </div>
            )}
          </div>

          {/* Chart toolbar row — clock + Positions + Search + Layout */}
          <FnoTerminalChartToolbar
            clock={clockLabel}
            marketOpen={!!quote?.marketOpen}
            onPositions={onOpenPositions}
            onSearch={() => setInstSheet(true)}
            onLayout={() => setKind(kind === 'futures' ? 'options' : 'futures')}
          />

          {/* Compact Options row — only shown when the user flipped to Options
              mode. Futures mode skips this entirely so the chart fills the
              screen, matching the ZeroStake reference. */}
          {kind === 'options' && (
            <div className="shrink-0 border-b border-border/30 px-3 pb-2 pt-2">
              <div className="grid grid-cols-[1fr_auto_1fr] gap-2">
                <button
                  type="button"
                  onClick={() => setExpirySheet(true)}
                  className="flex min-h-10 items-center justify-between gap-1 rounded-xl bg-card/60 px-3 text-xs font-semibold active:scale-[0.98]"
                >
                  <span className="text-[9px] uppercase text-muted-foreground">Expiry</span>
                  <span className="font-mono">
                    {expiry ? fmtExpiry(expiry) : '—'}
                  </span>
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </button>
                <div className="flex rounded-xl bg-card/60">
                  {(['CE', 'PE'] as const).map(s => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setTicketSide(s)}
                      className={cn(
                        'min-h-10 min-w-11 rounded-xl text-xs font-bold transition-colors',
                        ticketSide === s
                          ? s === 'CE'
                            ? 'bg-gain/15 text-gain'
                            : 'bg-loss/15 text-loss'
                          : 'text-muted-foreground',
                      )}
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setStrikeSheet(true)}
                  className="flex min-h-10 items-center justify-between gap-1 rounded-xl bg-card/60 px-3 text-xs font-semibold active:scale-[0.98]"
                >
                  <span className="text-[9px] uppercase text-muted-foreground">Strike</span>
                  <span className="font-mono">{strike ?? '—'}</span>
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </button>
              </div>
            </div>
          )}

          {/* ZeroStake-style trading ticket: Market/Limit + Intraday/Till
              Expiry + per-side Buy/Sell with required margin on each button. */}
          {ticket && quote && (
            <FnoTerminalTicket
              ticket={ticket}
              quote={quote}
              symbolLabel={symbolLabel}
              liveLtp={contractLtp}
              onFilled={onOpenPositions}
            />
          )}
        </div>
      )}

      {/* Instrument picker — with filter-as-you-type search. The user had
          no way to search through the 20+ MCX contracts; we only had a scroll
          list. Now typing "silver" / "zinc" / "banknifty" narrows the list
          instantly. Match is a case-insensitive substring on both symbol and
          long name so "mini" also finds GOLDMINI / SILVERMINI / NATGASMINI. */}
      <Sheet open={instSheet} onOpenChange={o => { setInstSheet(o); if (!o) setInstSearch(''); }}>
        <SheetContent side="bottom" className="z-[200] max-h-[85dvh] rounded-t-3xl border-t border-border/40 px-0">
          <SheetHeader className="px-5 pb-2">
            <SheetTitle>{pickerLabel ?? 'Search instruments'}</SheetTitle>
          </SheetHeader>
          <div className="px-4 pb-2">
            <label className="flex min-h-11 items-center gap-2 rounded-xl bg-card/60 px-3">
              <SearchIcon />
              <input
                type="text"
                placeholder="NIFTY · GOLD · ZINC · SILVERMINI …"
                value={instSearch}
                onChange={e => setInstSearch(e.target.value)}
                className="w-full bg-transparent py-2 text-sm outline-none"
                autoFocus
                aria-label="Search instruments"
              />
              {instSearch && (
                <button
                  type="button"
                  onClick={() => setInstSearch('')}
                  className="rounded-full p-0.5 text-muted-foreground active:bg-muted/40"
                  aria-label="Clear search"
                >
                  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                    <path d="m3 3 10 10M13 3 3 13" />
                  </svg>
                </button>
              )}
            </label>
          </div>
          <div className="max-h-[65dvh] overflow-y-auto px-3 pb-6">
            {(() => {
              const q = instSearch.trim().toLowerCase();
              const filtered = q
                ? instruments.filter(i =>
                    i.symbol.toLowerCase().includes(q) || i.name.toLowerCase().includes(q),
                  )
                : instruments;
              if (!filtered.length) {
                return (
                  <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                    No match for "{instSearch}". Try NIFTY, BANKNIFTY, GOLD, SILVER, COPPER…
                  </p>
                );
              }
              return filtered.map(i => {
                const active = i.symbol === symbol;
                return (
                  <button
                    key={i.symbol}
                    type="button"
                    onClick={() => {
                      onSymbolChange(i.symbol);
                      setInstSheet(false);
                      setInstSearch('');
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left active:scale-[0.99]',
                      active ? 'bg-primary/15 text-primary' : 'hover:bg-card/60',
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{i.symbol}</p>
                      <p className="truncate text-[11px] text-muted-foreground">{i.name}</p>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wider',
                        i.kind === 'index'
                          ? 'bg-primary/15 text-primary'
                          : i.kind === 'stock'
                          ? 'bg-foreground/10 text-foreground/70'
                          : 'bg-warning/15 text-warning',
                      )}
                    >
                      {i.kind === 'commodity' ? 'MCX' : i.kind === 'index' ? 'Index' : 'Stock'}
                    </span>
                  </button>
                );
              });
            })()}
          </div>
        </SheetContent>
      </Sheet>

      {/* Expiry picker */}
      <Sheet open={expirySheet} onOpenChange={setExpirySheet}>
        <SheetContent side="bottom" className="z-[200] rounded-t-3xl border-t border-border/40 px-0">
          <SheetHeader className="px-5 pb-2">
            <SheetTitle>Select Expiry</SheetTitle>
          </SheetHeader>
          <div className="max-h-[55dvh] overflow-y-auto px-3 pb-6">
            {quote?.expiries.map(e => {
              const selected = e === expiry;
              const monthly = isMonthlyExpiry(inst, e);
              return (
                <button
                  key={e}
                  type="button"
                  onClick={() => {
                    onExpiryChange(e);
                    setExpirySheet(false);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3.5 text-left active:scale-[0.99]',
                    selected ? 'bg-primary/15 text-primary' : 'hover:bg-card/60',
                  )}
                >
                  <span className="font-mono text-sm font-semibold">{fmtExpiry(e)}</span>
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider',
                      monthly ? 'bg-primary/15 text-primary' : 'bg-muted/40 text-muted-foreground',
                    )}
                  >
                    {monthly ? 'Monthly' : 'Weekly'}
                  </span>
                </button>
              );
            })}
          </div>
        </SheetContent>
      </Sheet>

      {/* Strike picker */}
      <Sheet open={strikeSheet} onOpenChange={setStrikeSheet}>
        <SheetContent side="bottom" className="z-[200] max-h-[70dvh] rounded-t-3xl border-t border-border/40 px-0">
          <SheetHeader className="px-5 pb-2">
            <SheetTitle>Select Strike</SheetTitle>
          </SheetHeader>
          <div className="max-h-[55dvh] overflow-y-auto px-3 pb-6">
            <div className="grid grid-cols-4 gap-2">
              {strikesForPicker.map(k => {
                const selected = k === strike;
                const isAtm =
                  quote && Math.abs(k - atmStrike(quote.spot, quote.strikeStep ?? inst.strikeStep)) < 1e-6;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setStrike(k);
                      setStrikeSheet(false);
                    }}
                    className={cn(
                      'flex min-h-11 items-center justify-center rounded-xl text-sm font-bold font-mono transition-colors',
                      selected
                        ? 'bg-primary/20 text-primary'
                        : isAtm
                        ? 'bg-card/60 text-foreground ring-1 ring-primary/40'
                        : 'bg-card/40 text-foreground',
                    )}
                  >
                    {k}
                  </button>
                );
              })}
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </main>
  );
}

function ModePill({ mode, onChange }: { mode: TerminalMode; onChange: (m: TerminalMode) => void }) {
  return (
    <div className="flex shrink-0 rounded-full bg-card/60 p-0.5">
      {(['live', 'replay'] as const).map(m => (
        <button
          key={m}
          type="button"
          onClick={() => onChange(m)}
          className={cn(
            'min-h-9 min-w-14 rounded-full px-3 text-xs font-bold uppercase transition-colors',
            mode === m
              ? m === 'live'
                ? 'bg-gain text-white shadow-sm'
                : 'bg-primary text-primary-foreground shadow-sm'
              : 'text-muted-foreground',
          )}
          aria-pressed={mode === m}
        >
          {m}
        </button>
      ))}
    </div>
  );
}

function OhlcCell({ label, value }: { label: string; value: string }) {
  return (
    <span>
      <span className="text-muted-foreground">{label} </span>
      <span className="text-foreground">{value}</span>
    </span>
  );
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-muted-foreground"
      aria-hidden
    >
      <circle cx="7" cy="7" r="4.25" />
      <path d="m10.5 10.5 3 3" />
    </svg>
  );
}
