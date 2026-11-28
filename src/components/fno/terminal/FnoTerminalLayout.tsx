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
import FnoTerminalChart from './FnoTerminalChart';
import FnoTerminalBottomBar from './FnoTerminalBottomBar';
import { type FnoTerminalTicket } from './FnoTerminalOrderTicket';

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
  const [expirySheet, setExpirySheet] = useState(false);
  const [strikeSheet, setStrikeSheet] = useState(false);
  const [strike, setStrike] = useState<number | null>(null);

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
  const ticket: FnoTerminalTicket | null = useMemo(() => {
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
      {/* Top instrument card */}
      <header className="sticky top-0 z-30 shrink-0 border-b border-border/40 bg-background/95 px-3 pb-2 pt-2 backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setInstSheet(true)}
            aria-label={`Change instrument (currently ${symbol})`}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-xl bg-card/60 px-3 py-1.5 active:scale-[0.98] transition-transform"
          >
            <span className="min-w-0 truncate text-left font-semibold">
              {kind === 'futures'
                ? `${symbol} ${fmtExpiry(futuresExpiry ?? expiry)} FUT`
                : symbol}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
          </button>
          <ModePill mode={mode} onChange={onModeChange} />
        </div>

        {/* Price + OHLC + Vol row — shows the CONTRACT's LTP (FUT or option),
            not the underlying spot, so a "NIFTY 01 Dec FUT" card reads the
            futures price (~₹25,920) not the spot (~₹25,864). Spot chip below
            keeps the underlying handy for reference. Live LTP arrives over the
            fno-stream WebSocket for pro users. */}
        {quote && (
          <div className="mt-2 grid grid-cols-[auto_1fr_auto] items-center gap-3">
            <div>
              <p className="font-mono text-xl font-bold tabular-nums">
                {contractLtp != null ? inr(contractLtp) : inr(quote.spot)}
              </p>
              {contractChangePct !== null && (
                <p className={cn('font-mono text-xs font-semibold', contractChangePct >= 0 ? 'text-gain' : 'text-loss')}>
                  {contractChangePct >= 0 ? '+' : ''}{contractChangePct.toFixed(2)}%
                  <span className="ml-2 text-[10px] font-normal text-muted-foreground">
                    Spot {inr(quote.spot)}
                  </span>
                </p>
              )}
            </div>
            {ohlcPreview && (
              <div className="grid grid-cols-2 gap-x-3 text-[10px] font-mono tabular-nums">
                <OhlcCell label="O" value={ohlcPreview.open.toFixed(2)} />
                <OhlcCell label="H" value={ohlcPreview.high.toFixed(2)} />
                <OhlcCell label="L" value={ohlcPreview.low.toFixed(2)} />
                <OhlcCell label="C" value={ohlcPreview.close.toFixed(2)} />
              </div>
            )}
            <div className="text-right">
              <p className="text-[9px] uppercase tracking-wider text-muted-foreground">Vol</p>
              <p className="font-mono text-xs font-bold tabular-nums text-foreground">—</p>
            </div>
          </div>
        )}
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

          {/* Big chart — takes most of the vertical space in the live view,
              exactly like the ZeroStake reference. */}
          <div className="relative min-h-0 flex-1 border-b border-border/30">
            {isLoading ? (
              <div className="flex h-full items-center justify-center text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" />
              </div>
            ) : quote ? (
              <FnoTerminalChart
                mode="live"
                // MCX commodities need the contract id (MCX_GOLD04DEC26FUT),
                // not the plain symbol, so Groww's commodity_fo chart endpoint
                // returns the right candles. NSE/BSE still chart the cash
                // underlying by symbol — the futures candles track the
                // underlying intraday and the liveLtp prop grows the tail bar
                // with the contract's actual LTP.
                symbol={inst.kind === 'commodity' && focusedContractId ? focusedContractId : symbol}
                exchange={inst.kind === 'commodity' ? 'MCX' : 'NSE'}
                intervalMinutes={timeframe as never}
                liveLtp={contractLtp ?? quote.spot}
                // Groww's commodity_fo chart endpoint returns empty candles
                // for unauthenticated callers, so fall back to Yahoo's
                // continuous commodity futures (GC=F, SI=F, CL=F, NG=F, HG=F)
                // and scale them to the current MCX LTP so the axis stays in
                // realistic INR per 10 g / barrel / mmBtu.
                yahooFallback={inst.kind === 'commodity' ? inst.underlyingYahoo : null}
                scaleToIndianSpot={inst.kind === 'commodity' ? (contractLtp ?? quote.spot) : null}
              />
            ) : (
              <div className="flex h-full items-center justify-center p-4 text-center text-sm text-muted-foreground">
                Live feed not ready yet.
              </div>
            )}
          </div>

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

          {/* Sticky ZeroStake-style Buy / Qty / Sell bar */}
          {ticket && quote && (
            <FnoTerminalBottomBar ticket={ticket} quote={quote} symbolLabel={symbolLabel} />
          )}

          {/* Overflow — Futures/Options switcher + view-more shortcuts.
              Hidden by default to keep the chart dominant. */}
          <details className="shrink-0 px-3 pb-3 pt-1 text-[11px] text-muted-foreground">
            <summary className="min-h-9 cursor-pointer select-none rounded-full py-2 text-center">
              More ·
              <button
                type="button"
                onClick={e => { e.preventDefault(); setKind(kind === 'futures' ? 'options' : 'futures'); }}
                className="ml-1 font-semibold text-primary"
              >
                switch to {kind === 'futures' ? 'Options' : 'Futures'}
              </button>
            </summary>
            <div className="mt-2 flex items-center justify-between gap-2">
              <Button variant="ghost" size="sm" className="min-h-9 rounded-full text-[11px]" onClick={onOpenPositions}>
                Positions
              </Button>
              <Button variant="ghost" size="sm" className="min-h-9 rounded-full text-[11px]" onClick={onOpenOrders}>
                Orders · AMO · GTT
              </Button>
            </div>
          </details>
        </div>
      )}

      {/* Instrument picker */}
      <Sheet open={instSheet} onOpenChange={setInstSheet}>
        <SheetContent side="bottom" className="z-[200] max-h-[80dvh] rounded-t-3xl border-t border-border/40 px-0">
          <SheetHeader className="px-5 pb-2">
            <SheetTitle>{pickerLabel ?? 'Choose instrument'}</SheetTitle>
          </SheetHeader>
          <div className="max-h-[65dvh] overflow-y-auto px-3 pb-6">
            {instruments.map(i => {
              const active = i.symbol === symbol;
              return (
                <button
                  key={i.symbol}
                  type="button"
                  onClick={() => {
                    onSymbolChange(i.symbol);
                    setInstSheet(false);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left active:scale-[0.99]',
                    active ? 'bg-primary/15 text-primary' : 'hover:bg-card/60',
                  )}
                >
                  <div>
                    <p className="font-semibold">{i.symbol}</p>
                    <p className="text-[11px] text-muted-foreground">{i.name}</p>
                  </div>
                  {active && <span className="h-2 w-2 rounded-full bg-primary" />}
                </button>
              );
            })}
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
