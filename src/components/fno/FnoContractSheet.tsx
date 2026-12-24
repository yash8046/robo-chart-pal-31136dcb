import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { BarChart3, BellRing, Check, ChevronDown, ChevronRight, FileText, Layers, ListOrdered, Star, TrendingDown, TrendingUp, X } from 'lucide-react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { absChange, contractName, isWatched, readContractNote, toggleWatch, writeContractNote, type FnoContractItem } from '@/lib/fno/explore';
import { fmtExpiry, inr } from '@/lib/fno/api';
import { fnoContractCode } from '@/lib/fno/contractCode';
import { findInstrument, isMonthlyExpiry } from '../../../supabase/functions/_shared/options/instruments';
import FnoDepthInline from './FnoDepthInline';
import type { FnoDepthExchange } from '@/lib/stocks/stocksApi';
import type { FnoTicket } from './FnoTradeSheet';
import { nseLogoPath, symbolLogoUrl } from '@/lib/tools/symbolLogo';

// Which F&O underlyings are index products (no stock logo). Falls back to
// the colored type pill (CALL/PUT/FUT/IDX).
const INDEX_UNDERLYINGS = new Set(['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'SENSEX', 'BANKEX']);

function UnderlyingLogo({ symbol, type }: { symbol: string; type: FnoContractItem['type'] }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [symbol]);
  const isIndex = INDEX_UNDERLYINGS.has(symbol.toUpperCase());
  const logo = isIndex ? null : symbolLogoUrl(nseLogoPath(symbol));
  if (!logo || failed) {
    return (
      <span className={cn(
        'grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-[11px] font-bold',
        type === 'CE' ? 'bg-gain/10 text-gain' : type === 'PE' ? 'bg-loss/10 text-loss' : 'bg-primary/10 text-primary',
      )}>
        {symbol.slice(0, 3)}
      </span>
    );
  }
  return (
    <img
      src={logo}
      alt=""
      width={44}
      height={44}
      loading="lazy"
      className="h-11 w-11 shrink-0 rounded-2xl bg-muted/40 object-contain p-1"
      onError={() => setFailed(true)}
    />
  );
}

interface Props {
  contract: FnoContractItem | null;
  source?: 'live' | 'model' | 'unavailable';
  sourceMessage?: string;
  onClose: () => void;
  onTrade: (ticket: FnoTicket) => void;
  /** Left out on the chain itself, where the button would lead nowhere. */
  onOpenChain?: () => void;
  onViewChart: () => void;
}

const compact = (value: number | null | undefined) => value == null || !Number.isFinite(value)
  ? null
  : Math.abs(value) >= 1e7
    ? `${(value / 1e7).toFixed(2)}Cr`
    : Math.abs(value) >= 1e5
    ? `${(value / 1e5).toFixed(2)}L`
    : Math.abs(value) >= 1000
      ? `${(value / 1000).toFixed(2)}K`
      : value.toLocaleString('en-IN', { maximumFractionDigits: 2 });

const pct = (value: number | null) => value == null ? '—' : `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
const typeLabel = (type: FnoContractItem['type']) => type === 'FUT' ? 'Future' : type === 'CE' ? 'Call' : type === 'PE' ? 'Put' : 'Index';

/** Contract quick actions. Prices remain owned by the existing live/model feed; notes and bookmarks stay on-device. */
export default function FnoContractSheet({ contract: selected, source, sourceMessage, onClose, onTrade, onOpenChain, onViewChart }: Props) {
  const lastContract = useRef<FnoContractItem | null>(null);
  if (selected) lastContract.current = selected;
  const contract = selected ?? lastContract.current;
  const [expanded, setExpanded] = useState(false);
  const [dragOffset, setDragOffset] = useState(0);
  const [watched, setWatched] = useState(false);
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState('');
  const [editingNote, setEditingNote] = useState(false);
  // Open from the start: the order book is what a tapped premium is checked against.
  const [depthOpen, setDepthOpen] = useState(true);
  const drag = useRef<{ startY: number; lastY: number; moved: boolean } | null>(null);

  useEffect(() => {
    if (!selected) return;
    setExpanded(false);
    setDragOffset(0);
    setWatched(isWatched(selected.key));
    setNote(readContractNote(selected.key));
    setEditingNote(false);
    document.body.classList.add('sheet-open');
    return () => document.body.classList.remove('sheet-open');
  }, [selected?.key]);

  if (!contract) return null;
  const absolute = absChange(contract.ltp, contract.changePct);
  const positive = (contract.changePct ?? 0) > 0;
  const negative = (contract.changePct ?? 0) < 0;
  const live = source === 'live';
  const title = contract.type === 'FUT'
    ? `${contract.symbol} ${contract.expiry ? fmtExpiry(contract.expiry) : ''} FUT`
    : contractName(contract);

  const trade = (side: 'buy' | 'sell') => {
    if (!contract.expiry || contract.type === 'IDX') return;
    onClose();
    onTrade(contract.type === 'FUT'
      ? { kind: 'future', expiry: contract.expiry, side }
      : { kind: 'option', optionType: contract.type, strike: contract.strike, expiry: contract.expiry, side });
  };

  const saveNote = () => {
    writeContractNote(contract.key, draft);
    setNote(draft.trim());
    setEditingNote(false);
  };

  const pointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    drag.current = { startY: event.clientY, lastY: event.clientY, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const pointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const delta = event.clientY - drag.current.startY;
    drag.current.lastY = event.clientY;
    drag.current.moved ||= Math.abs(delta) > 5;
    if (delta < -42) setExpanded(true);
    setDragOffset(Math.max(0, delta));
  };
  const pointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const delta = event.clientY - drag.current.startY;
    if (delta > 120) onClose();
    else if (delta < -48) setExpanded(true);
    else if (delta > 42) setExpanded(false);
    drag.current = null;
    setDragOffset(0);
  };

  const inst = findInstrument(contract.symbol);
  // The feed's own code first. The rebuilt one is for saved contracts whose chain is not loaded,
  // and must know a monthly expiry: those are coded by month name, weeklies by date.
  const depthContractId = contract.expiry && contract.type !== 'IDX'
    ? contract.contractId ?? fnoContractCode({
        symbol: contract.symbol,
        type: contract.type,
        expiry: contract.expiry,
        strike: contract.strike ?? null,
        monthly: !!inst && isMonthlyExpiry(inst, contract.expiry),
        mcx: inst?.exchange === 'MCX',
      })
    : null;
  const depthExchange: FnoDepthExchange = (() => {
    if (inst?.exchange === 'MCX') return 'MCX';
    if (inst?.exchange === 'BSE') return 'BSE';
    return 'NSE';
  })();

  return (
    <>
    <Sheet open={!!selected} onOpenChange={open => { if (!open) onClose(); }}>
      <SheetContent
        side="bottom"
        style={dragOffset > 0 ? { translate: `0 ${dragOffset}px` } : undefined}
        className={cn(
          'fno-contract-sheet z-[200] flex flex-col overflow-hidden rounded-t-[28px] border-x-0 border-t border-white/5 bg-background/95 p-0 shadow-2xl backdrop-blur-2xl backdrop-saturate-150 transition-[height,transform] duration-200',
          expanded ? 'h-[94dvh]' : 'h-[78dvh] max-h-[720px]',
          'sm:right-auto sm:left-[calc(50%_-_260px)] sm:w-[520px] sm:max-w-[calc(100vw-32px)]',
          '[&>button:last-child]:right-3 [&>button:last-child]:top-3 [&>button:last-child]:h-11 [&>button:last-child]:w-11 [&>button:last-child]:rounded-full',
        )}
      >
        <div
          role="button"
          tabIndex={0}
          aria-label={expanded ? 'Collapse contract details' : 'Expand contract details'}
          className="flex min-h-8 shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerEnd}
          onPointerCancel={pointerEnd}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowUp') { event.preventDefault(); setExpanded(true); }
            if (event.key === 'ArrowDown') { event.preventDefault(); setExpanded(false); }
          }}
        >
          <span className="h-1.5 w-12 rounded-full bg-muted-foreground/25" />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
          <SheetHeader className="space-y-3 pr-12 text-left">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1 flex items-start gap-3">
                {/* Underlying logo — ZS parity. Shown for stock & commodity F&O;
                    indices keep the CALL/PUT/FUT colored type badge. */}
                <UnderlyingLogo symbol={contract.symbol} type={contract.type} />
                <div className="min-w-0 flex-1">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className={cn('rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.12em]', contract.type === 'CE' ? 'bg-gain/12 text-gain' : contract.type === 'PE' ? 'bg-loss/12 text-loss' : 'bg-primary/12 text-primary')}>{typeLabel(contract.type)}</span>
                    <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', live ? 'bg-gain/10 text-gain' : 'bg-muted/60 text-muted-foreground')}>{live ? 'Live price' : source === 'model' ? 'Model value' : source === 'unavailable' ? 'Feed unavailable' : 'Saved price'}</span>
                  </div>
                  <SheetTitle className="truncate text-[17px] font-semibold tracking-tight">{title}</SheetTitle>
                  <SheetDescription className="mt-1 text-[11px]">
                    {contract.expiry ? `${fmtExpiry(contract.expiry)} expiry` : contract.symbol}{contract.strike != null && contract.type !== 'FUT' ? ` · Strike ${contract.strike}` : ''}
                  </SheetDescription>
                </div>
              </div>
              <Button
                variant="ghost"
                size="icon"
                aria-label={watched ? `Remove ${title} from watchlist` : `Add ${title} to watchlist`}
                aria-pressed={watched}
                onClick={() => { toggleWatch(contract); setWatched(value => !value); }}
                className={cn(
                  'mt-8 min-h-11 min-w-11 shrink-0 rounded-full border border-white/5 shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)] transition-all',
                  watched ? 'bg-primary/15 text-primary' : 'bg-card/50 text-muted-foreground',
                )}
              >
                <Star className={cn('h-5 w-5', watched && 'fill-current')} />
              </Button>
            </div>
          </SheetHeader>

          <div className="mt-4 flex items-end justify-between gap-3 rounded-2xl bg-card/50 p-4 shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)] ring-1 ring-white/5">
            <div>
              <p className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground/70">{live ? 'Last traded price' : 'Contract price'}</p>
              <p className="mt-1 font-mono text-[32px] font-semibold leading-none tabular-nums tracking-tight text-foreground">{contract.ltp > 0 ? inr(contract.ltp) : '—'}</p>
            </div>
            <div className={cn('flex items-center gap-1.5 rounded-full px-2.5 py-1.5 font-mono text-[11px] font-semibold tabular-nums', positive ? 'bg-gain/15 text-gain' : negative ? 'bg-loss/15 text-loss' : 'bg-muted/50 text-muted-foreground')}>
              {positive ? <TrendingUp className="h-3.5 w-3.5" /> : negative ? <TrendingDown className="h-3.5 w-3.5" /> : null}
              <span>{absolute == null ? '' : `${absolute > 0 ? '+' : ''}${absolute.toFixed(2)} · `}{pct(contract.changePct)}</span>
            </div>
          </div>

          {(contract.bid != null || contract.ask != null) && <div className="mt-3 grid grid-cols-2 gap-2">
            <DepthCard label="Bid" price={contract.bid} quantity={contract.bidQuantity} tone="gain" />
            <DepthCard label="Ask" price={contract.ask} quantity={contract.askQuantity} tone="loss" />
          </div>}

          <div className="mt-3 grid grid-cols-2 gap-2">
            {contract.type !== 'FUT' && onOpenChain && <ActionButton icon={ListOrdered} label="Option Chain" onClick={() => { onClose(); onOpenChain(); }} />}
            <ActionButton icon={BarChart3} label="View Chart" onClick={() => { onClose(); onViewChart(); }} />
            {contract.type !== 'IDX' && contract.expiry && (
              <button
                type="button"
                onClick={() => setDepthOpen(o => !o)}
                aria-expanded={depthOpen}
                aria-controls="fno-depth-section"
                className="flex min-h-12 items-center gap-2.5 rounded-2xl bg-card/50 px-3 text-left text-xs font-semibold text-foreground shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)] ring-1 ring-white/5 transition-all active:scale-[0.98]"
              >
                <Layers className="h-4 w-4 text-primary" />Depth
                <ChevronDown className={cn('ml-auto h-3.5 w-3.5 text-muted-foreground transition-transform', depthOpen && 'rotate-180')} />
              </button>
            )}
            <ActionButton icon={FileText} label={note ? 'Edit Note' : 'Add Note'} onClick={() => { setDraft(note); setEditingNote(true); }} />
          </div>

          {depthOpen && contract.type !== 'IDX' && contract.expiry && (
            <div
              id="fno-depth-section"
              className="mt-3 rounded-2xl bg-card/50 p-3 shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)] ring-1 ring-white/5"
            >
              <FnoDepthInline contractId={depthContractId} exchange={depthExchange} />
            </div>
          )}

          {editingNote && (
            <div className="mt-3 rounded-2xl border border-primary/20 bg-primary/5 p-3">
              <label htmlFor="fno-contract-note" className="text-xs font-semibold text-foreground">Private contract note</label>
              <Textarea id="fno-contract-note" value={draft} onChange={event => setDraft(event.target.value)} maxLength={400} rows={3} autoFocus placeholder="Write an observation for your own reference…" className="mt-2 resize-none rounded-xl bg-background/70 text-sm" />
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-[10px] text-muted-foreground">Saved only on this device · {draft.length}/400</span>
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" aria-label="Cancel note" onClick={() => setEditingNote(false)} className="min-h-10 rounded-full"><X className="h-4 w-4" /></Button>
                  <Button variant="ghost" size="sm" onClick={saveNote} className="min-h-10 rounded-full bg-primary/15 px-4 text-primary"><Check className="h-4 w-4" />Save</Button>
                </div>
              </div>
            </div>
          )}
          {!editingNote && note && <button type="button" onClick={() => { setDraft(note); setEditingNote(true); }} className="mt-3 w-full rounded-2xl bg-card/50 p-3 text-left shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)] ring-1 ring-white/5"><span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">Your note</span><p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-foreground">{note}</p></button>}

          <ContractFacts contract={contract} />
          {sourceMessage && <p className="mt-3 text-[11px] leading-relaxed text-warning">{sourceMessage}</p>}
          <p className="mt-3 flex items-start gap-2 text-[10px] leading-relaxed text-muted-foreground"><BellRing className="mt-0.5 h-3 w-3 shrink-0" />{live ? 'Contract values update with the existing provider feed. Quantities appear only when supplied.' : 'Model values are clearly marked and are not exchange quotes. Practice orders remain server-priced.'}</p>
        </div>

        {contract.type !== 'IDX' && (
          <div
            className="grid shrink-0 grid-cols-2 gap-2 bg-background/70 px-4 pb-[calc(var(--app-safe-area-inset-bottom)+16px)] pt-3 backdrop-blur-xl"
            style={{ boxShadow: '0 -1px 0 0 hsl(var(--border) / 0.4)' }}
          >
            <button
              type="button"
              onClick={() => trade('buy')}
              className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-gain/20 text-sm font-bold tracking-tight text-gain shadow-[0_1px_0_0_hsl(var(--foreground)/0.08)_inset,0_6px_14px_-8px_hsl(var(--gain)/0.6)] transition-transform active:scale-[0.98]"
            >
              Buy<ChevronRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => trade('sell')}
              className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-loss/20 text-sm font-bold tracking-tight text-loss shadow-[0_1px_0_0_hsl(var(--foreground)/0.08)_inset,0_6px_14px_-8px_hsl(var(--loss)/0.6)] transition-transform active:scale-[0.98]"
            >
              Sell<ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}
      </SheetContent>
    </Sheet>
    </>
  );
}

function DepthCard({ label, price, quantity, tone }: { label: string; price?: number | null; quantity?: number | null; tone: 'gain' | 'loss' }) {
  return <div className="rounded-2xl bg-card/50 p-3 shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)] ring-1 ring-white/5"><div className="flex items-center justify-between"><span className={cn('text-[10px] font-semibold uppercase tracking-wider', tone === 'gain' ? 'text-gain' : 'text-loss')}>{label}</span><span className="text-[10px] text-muted-foreground/70">Qty {quantity == null ? '—' : compact(quantity)}</span></div><p className="mt-1.5 font-mono text-base font-semibold tabular-nums text-foreground">{price != null && price > 0 ? inr(price) : '—'}</p></div>;
}

function ActionButton({ icon: Icon, label, onClick }: { icon: typeof BarChart3; label: string; onClick: () => void }) {
  return <button type="button" onClick={onClick} className="flex min-h-12 items-center gap-2.5 rounded-2xl bg-card/50 px-3 text-left text-xs font-semibold text-foreground shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)] ring-1 ring-white/5 transition-all active:scale-[0.98]"><Icon className="h-4 w-4 text-primary" />{label}<ChevronRight className="ml-auto h-3.5 w-3.5 text-muted-foreground" /></button>;
}

function ContractFacts({ contract }: { contract: FnoContractItem }) {
  const facts = [
    { label: 'OI, contracts', value: compact(contract.oi) },
    { label: 'Volume, units', value: compact(contract.volume) },
    { label: 'Lot size', value: compact(contract.lotSize) },
    { label: 'IV', value: contract.iv == null ? null : `${(contract.iv * 100).toFixed(1)}%` },
    { label: 'Delta', value: contract.delta == null ? null : contract.delta.toFixed(2) },
    { label: 'Theta', value: contract.theta == null ? null : contract.theta.toFixed(2) },
    { label: 'Moneyness', value: contract.moneyness ?? null },
    { label: 'Basis', value: contract.basis == null ? null : `${contract.basis > 0 ? '+' : ''}${contract.basis.toFixed(2)}` },
  ].filter((fact): fact is { label: string; value: string } => fact.value != null);
  if (!facts.length) return null;
  return <div className="mt-4"><h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground/70">Contract details</h3><dl className="grid grid-cols-3 gap-2">{facts.map(fact => <div key={fact.label} className="rounded-xl bg-card/40 p-2.5 ring-1 ring-white/5"><dt className="text-[10px] text-muted-foreground/70">{fact.label}</dt><dd className="mt-1 truncate font-mono text-xs font-semibold tabular-nums text-foreground">{fact.value}</dd></div>)}</dl></div>;
}
