// Mobile-first F&O layout. Rendered only when useIsMobile() is true — the
// desktop implementation in src/pages/FnoMarketPage.tsx stays untouched.
//
// Design direction matches the attached reference:
//   - Dark surface, teal accent, clear green/red for +/- values
//   - Bottom sheets replace button rows (expiry, range, instrument, view)
//   - Progressive disclosure: compact header pills, tap to reveal detail
//   - 44 px touch targets, safe-area insets, 320 → 430 px tested
//
// All business logic (API calls, chain rows, Greeks, trade sheet, replay) is
// reused from existing components. This file is pure UI composition.

import { useMemo, useState } from 'react';
import { ArrowLeft, ChevronDown, Loader2, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import AnimatedNumber from '@/components/AnimatedNumber';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { fmtExpiry, inr, type FnoQuote } from '@/lib/fno/api';
import { isMonthlyExpiry, type FnoInstrument } from '../../../../supabase/functions/_shared/options/instruments';
import type { FnoTicket } from '@/components/fno/FnoTradeSheet';
import FnoMobileFutures from './FnoMobileFutures';
import FnoMobilePositions from './FnoMobilePositions';
import FnoMobileOrders from './FnoMobileOrders';
import FnoMobileStrategy from './FnoMobileStrategy';
import type { LiveChainResult, LiveFuturesResult } from '@/lib/fno/liveChain';
import type { FnoContractItem } from '@/lib/fno/explore';

const IV_LABEL: Record<string, string> = {
  india_vix: 'India VIX', historical_realized: 'Realized σ', fallback: 'Estimate',
};

export interface FnoMobileLayoutProps {
  // Shell state (owned by FnoMarketPage).
  tab: 'futures' | 'positions' | 'orders' | 'strategy' | 'replay';
  onTabChange: (t: string) => void;
  symbol: string;
  onSymbolChange: (sym: string) => void;
  instruments: FnoInstrument[];
  pickerLabel?: string;
  inst: FnoInstrument;
  quote: FnoQuote | undefined;
  isLoading: boolean;
  isFetching: boolean;
  onRefresh: () => void;
  expiry: string;
  onExpiryChange: (e: string) => void;
  // Live chain / futures (from hooks).
  liveChain: LiveChainResult;
  liveFutures: LiveFuturesResult;
  // Replay panel (rendered here).
  replayChildren?: React.ReactNode;
  // Opens the contract quick-action sheet and the existing trade ticket.
  onInspect: (c: FnoContractItem) => void;
  onTrade: (t: FnoTicket) => void;
  // Trading settings pills.
  tradingKill: boolean;
  // Hide / show "MCX" nav link in header.
  showMcxLink?: boolean;
  change: number | null;
  /** Dedicated-screen mode: hides the section tab bar and shows a back link to the F&O overview. */
  onBack?: () => void;
}

export default function FnoMobileLayout(props: FnoMobileLayoutProps) {
  const {
    tab, onTabChange, symbol, onSymbolChange, instruments, pickerLabel,
    inst, quote, isLoading, isFetching, onRefresh,
    expiry, onExpiryChange,
    liveChain, liveFutures, replayChildren, onInspect, onTrade,
    tradingKill, showMcxLink = true, change, onBack,
  } = props;

  const [instSheet, setInstSheet] = useState(false);
  const [expirySheet, setExpirySheet] = useState(false);
  const isReplay = tab === 'replay';
  const activeInstrument = useMemo(() => instruments.find(i => i.symbol === symbol), [instruments, symbol]);

  return (
    <main
      className="fno-mobile relative flex min-h-[100dvh] w-full max-w-full flex-col bg-background text-foreground safe-area-top"
      style={{ paddingBottom: 'calc(var(--app-safe-area-inset-bottom) + 72px)' }}
    >
      <h1 className="sr-only">F&amp;O {tab}</h1>
      {!isReplay && (
        <header className="sticky top-0 z-30 shrink-0 border-b border-border/40 bg-background/95 px-3 pb-2 pt-2 backdrop-blur-xl">
          {/* Row 1: symbol + spot + refresh */}
          <div className="flex items-center gap-2">
            {onBack && <Button variant="ghost" size="icon" aria-label="Back to F&O overview" onClick={onBack} className="min-h-10 min-w-10 shrink-0 rounded-full"><ArrowLeft className="h-4 w-4" /></Button>}
            <button
              type="button"
              onClick={() => setInstSheet(true)}
              aria-label={`Change instrument (currently ${symbol})`}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-xl bg-card/60 px-3 py-1.5 active:scale-[0.98] transition-transform"
            >
              <span className="min-w-0 truncate text-left font-semibold">{symbol}</span>
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
            </button>
            {quote && (
              <div className="flex min-w-0 shrink-0 items-baseline gap-1.5">
                <AnimatedNumber
                  value={quote.spot}
                  cacheKey={`fno-m-spot-${symbol}`}
                  format={v => inr(v)}
                  className="font-mono text-base font-bold tabular-nums"
                />
                {change !== null && (
                  <span className={cn('font-mono text-[11px] tabular-nums', change > 0 ? 'text-gain' : change < 0 ? 'text-loss' : 'text-muted-foreground')}>
                    {change > 0 ? '+' : ''}{change.toFixed(2)}%
                  </span>
                )}
              </div>
            )}
            <Button
              variant="ghost"
              size="icon"
              aria-label="Refresh"
              onClick={onRefresh}
              disabled={isFetching}
              className="min-h-10 min-w-10 shrink-0 rounded-full"
            >
              <RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} />
            </Button>
          </div>

          {/* Row 2: status + MCX link + review pill */}
          <div className="mt-1.5 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
            {quote && (
              <StatusPill
                tone={quote.marketOpen ? 'gain' : 'warning'}
                label={quote.marketOpen ? 'Open' : 'Closed'}
              />
            )}
            {quote && <StatusPill
              tone={liveChain.source === 'live' ? 'gain' : liveChain.source === 'unavailable' ? 'warning' : 'muted'}
              label={liveChain.source === 'live' ? 'Live' : liveChain.source === 'unavailable' ? 'Offline' : 'Model'}
            />}
            {quote && <MetaPill label="Lot" value={String(quote.lotSize ?? inst.lotSize)} />}
            {quote && <MetaPill label="IV" value={IV_LABEL[quote.ivSource] ?? 'IV'} />}
            {expiry && <MetaPill label="Exp" value={fmtExpiry(expiry)} />}
            {tradingKill && <StatusPill tone="warning" label="Orders paused" />}
            {inst.reviewDue && <StatusPill tone="warning" label="Review due" />}
            {showMcxLink && (
              <Button asChild variant="ghost" size="sm" className="ml-auto min-h-8 shrink-0 rounded-full px-3 text-[10px] font-semibold text-primary">
                <Link to="/mcx" aria-label="Open MCX commodities">MCX →</Link>
              </Button>
            )}
          </div>

          {/* Row 3 (strategy only): expiry */}
          {tab === 'strategy' && quote && (
            <div className="mt-2 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setExpirySheet(true)}
                className="flex min-h-9 flex-1 items-center justify-between gap-1 rounded-lg bg-card/60 px-3 py-1.5 text-xs font-semibold active:scale-[0.98] transition-transform"
              >
                <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Expiry</span>
                <span className="font-mono">{expiry ? fmtExpiry(expiry) : '—'} {expiry ? (isMonthlyExpiry(inst, expiry) ? '· M' : '· W') : ''}</span>
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              </button>
            </div>
          )}
        </header>
      )}

      {/* Tabs — horizontally scrollable so 5 tabs fit on a 320 px screen. */}
      <Tabs value={tab} onValueChange={onTabChange} className="flex min-h-0 flex-1 flex-col">
        <div className={cn(onBack && 'hidden', 'sticky top-[var(--mobile-header-h,0px)] z-20 shrink-0 border-b border-border/40 bg-background/95 backdrop-blur-xl')}>
          <TabsList className="grid h-auto w-full grid-cols-5 items-center gap-0 rounded-none bg-transparent px-1 py-1">
            {(
              [
                ['futures', 'Futures'],
                ['positions', 'Positions'],
                ['orders', 'Orders'],
                ['strategy', 'Strategy'],
                ['replay', 'Replay'],
              ] as const
            ).map(([v, label]) => (
              <TabsTrigger
                key={v}
                value={v}
                className={cn(
                  'relative min-h-10 min-w-0 rounded-lg px-0 text-[11px] font-semibold transition-colors',
                  'data-[state=active]:bg-primary/15 data-[state=active]:text-primary',
                  'data-[state=inactive]:text-muted-foreground',
                )}
              >
                <span className="truncate">{label}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {!isReplay && isLoading && (
            <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading {symbol}…
            </p>
          )}

          {quote && (
            <>
              <TabsContent value="futures" className="mt-0">
                <FnoMobileFutures
                  quote={quote}
                  board={liveFutures.board}
                  source={liveFutures.source}
                  sourceMessage={liveFutures.message}
                  onInspect={onInspect}
                  onTrade={onTrade}
                />
              </TabsContent>

              <TabsContent value="strategy" className="mt-0">
                {expiry && <FnoMobileStrategy quote={quote} expiry={expiry} />}
              </TabsContent>
            </>
          )}

          <TabsContent value="positions" className="mt-0">
            <FnoMobilePositions marketOpen={!!quote?.marketOpen} />
          </TabsContent>

          <TabsContent value="orders" className="mt-0">
            <FnoMobileOrders marketOpen={!!quote?.marketOpen} />
          </TabsContent>

          <TabsContent value="replay" className="mt-0">
            {isReplay && replayChildren}
          </TabsContent>
        </div>
      </Tabs>

      {/* Instrument picker — bottom sheet. z-[200] so it sits above the app's
          mobile bottom nav (z-[150]). */}
      <Sheet open={instSheet} onOpenChange={setInstSheet}>
        <SheetContent side="bottom" className="z-[200] max-h-[80dvh] rounded-t-3xl border-t border-border/40 px-0">
          <SheetHeader className="px-5 pb-2">
            <SheetTitle>{pickerLabel ?? 'Choose instrument'}</SheetTitle>
          </SheetHeader>
          <div className="max-h-[65dvh] overflow-y-auto px-2 pb-6">
            <InstrumentList
              instruments={instruments}
              selected={symbol}
              onPick={sym => {
                onSymbolChange(sym);
                setInstSheet(false);
              }}
            />
          </div>
        </SheetContent>
      </Sheet>

      {/* Expiry picker — bottom sheet */}
      <Sheet open={expirySheet} onOpenChange={setExpirySheet}>
        <SheetContent side="bottom" className="z-[200] rounded-t-3xl border-t border-border/40 px-0">
          <SheetHeader className="px-5 pb-2">
            <SheetTitle>Select Expiry</SheetTitle>
          </SheetHeader>
          <div className="max-h-[55dvh] overflow-y-auto px-3 pb-6">
            {quote?.expiries.map(e => {
              const monthly = isMonthlyExpiry(inst, e);
              const selected = e === expiry;
              return (
                <button
                  key={e}
                  type="button"
                  onClick={() => {
                    onExpiryChange(e);
                    setExpirySheet(false);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3.5 text-left active:scale-[0.99] transition-transform',
                    selected ? 'bg-primary/15 text-primary' : 'hover:bg-card/60',
                  )}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={cn(
                        'flex h-5 w-5 items-center justify-center rounded-full border-2',
                        selected ? 'border-primary' : 'border-muted-foreground/30',
                      )}
                    >
                      {selected && <span className="h-2 w-2 rounded-full bg-primary" />}
                    </span>
                    <span className="font-mono text-sm font-semibold">{fmtExpiry(e)}</span>
                  </div>
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider',
                      monthly ? 'bg-primary/15 text-primary' : 'bg-muted-foreground/10 text-muted-foreground',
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
    </main>
  );
}

function StatusPill({ tone, label }: { tone: 'gain' | 'loss' | 'warning' | 'muted'; label: string }) {
  const toneCls =
    tone === 'gain'
      ? 'bg-gain/15 text-gain'
      : tone === 'loss'
      ? 'bg-loss/15 text-loss'
      : tone === 'warning'
      ? 'bg-warning/15 text-warning'
      : 'bg-muted/40 text-muted-foreground';
  return (
    <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold', toneCls)}>
      {label}
    </span>
  );
}

function MetaPill({ label, value }: { label: string; value: string }) {
  return (
    <span className="shrink-0 rounded-full bg-card/60 px-2 py-0.5 text-[10px] text-muted-foreground">
      <span className="opacity-60">{label} </span>
      <span className="font-mono font-semibold text-foreground">{value}</span>
    </span>
  );
}

function InstrumentList({
  instruments,
  selected,
  onPick,
}: {
  instruments: FnoInstrument[];
  selected: string;
  onPick: (sym: string) => void;
}) {
  const grouped = useMemo(() => {
    const order: Record<string, number> = { index: 0, stock: 1, commodity: 2 };
    const label: Record<string, string> = { index: 'Indices', stock: 'Stocks', commodity: 'MCX Commodities' };
    const map = new Map<string, FnoInstrument[]>();
    for (const i of instruments) {
      const k = label[i.kind] ?? 'Other';
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(i);
    }
    return [...map.entries()].sort(
      (a, b) => (order[Object.keys(label).find(k => label[k] === a[0]) ?? ''] ?? 9) -
        (order[Object.keys(label).find(k => label[k] === b[0]) ?? ''] ?? 9),
    );
  }, [instruments]);
  return (
    <div className="space-y-4">
      {grouped.map(([group, items]) => (
        <section key={group}>
          <h3 className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
            {group}
          </h3>
          <div className="space-y-0.5">
            {items.map(i => {
              const active = i.symbol === selected;
              return (
                <button
                  key={i.symbol}
                  type="button"
                  onClick={() => onPick(i.symbol)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-xl px-3 py-3 text-left active:scale-[0.99] transition-transform',
                    active ? 'bg-primary/15 text-primary' : 'hover:bg-card/60',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{i.symbol}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{i.name}</p>
                  </div>
                  {active && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
