// The one option chain for the phone page, the terminal sheet, desktop and Replay.
// Layout follows ZeroStake: totals card, Call / expiry / Put pills, then a table whose two sides
// scroll sideways together around a pinned strike column, with OI bars growing out from the strike.
// What shows is driven by chainPrefs (⚙ sheet), so every place that mounts it stays in step.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type UIEvent } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { fmtExpiry } from '@/lib/fno/api';
import { chainAnalytics, type ChainAnalytics } from '@/lib/fno/chainAnalytics';
import { activeColumns, useChainPrefs } from '@/lib/fno/chainPrefs';
import { columnCell, columnHead, isThin, ltpCell, price, short, signedPct, type Cell, type CellContext, type Tone } from '@/lib/fno/chainCells';
import type { ChainRow } from '../../../supabase/functions/_shared/options/chain';
import type { OptionType } from '../../../supabase/functions/_shared/options/math';

type View = 'both' | 'calls' | 'puts';

interface Props {
  rows: ChainRow[];
  spot: number;
  onPick: (type: OptionType, strike: number) => void;
  /** Underlying change in percent and in points since the previous close; null when unknown. */
  change?: number | null;
  changePoints?: number | null;
  /** ATM implied volatility, 0–1 (optional). */
  iv?: number | null;
  /** Totals over the whole expiry; falls back to the visible rows. */
  analytics?: ChainAnalytics;
  source?: 'live' | 'model' | 'unavailable' | 'replay';
  sourceMessage?: string;
  /** Exchange prices are on their way: show that instead of estimates that would be replaced a moment later. */
  loading?: boolean;
  /** Contracts → units for the OI columns (lot size on NSE/BSE, 1 on MCX). */
  oiMultiplier?: number;
  /** Shows the expiry pill between Call and Put. */
  expiry?: string;
  onExpiry?: () => void;
  /** Basket mode: Buy / Sell buttons under each price, extra columns hidden on narrow screens. */
  basket?: boolean;
  onQuickAdd?: (type: OptionType, strike: number, side: 'buy' | 'sell', ltp: number) => void;
  /** Fill the parent's height and scroll the strikes inside; totals and headers stay put. */
  fill?: boolean;
  /** With `fill`: let the totals card scroll away with the strikes instead of staying put. */
  unpinned?: boolean;
  /** Re-centres on the money when this changes (symbol + expiry). */
  centerKey?: string;
  footer?: ReactNode;
}

const TONE: Record<'up' | 'down', string> = { up: 'text-gain', down: 'text-loss' };
const toneClass = (tone: Tone | undefined) => (tone ? TONE[tone] : undefined);
const ROW = 60, ROW_BASKET = 84, STRIKE_W = 76, COL_MIN = 74, COL_MIN_PAIR = 60, HEAD_H = 40;

// ── rows ──────────────────────────────────────────────────────────────────

interface SideRowProps {
  type: OptionType;
  strike: number;
  cells: Cell[];
  /** Everything visible in the cells; the row re-renders only when this string changes. */
  sig: string;
  height: number;
  width: number;
  zoom: number;
  atm: boolean;
  basket: boolean;
  align: 'left' | 'center' | 'right';
  /** Index of the price cell, which carries the B / S buttons. */
  ltpAt: number;
}

const SideRow = memo(function SideRow({ type, strike, cells, height, width, zoom, atm, basket, align, ltpAt }: SideRowProps) {
  const ltp = cells[ltpAt];
  return (
    <div
      role="button"
      tabIndex={0}
      data-pick={`${type}:${strike}`}
      aria-label={`${strike} ${type === 'CE' ? 'call' : 'put'}, ${ltp.value === '—' ? 'no price' : ltp.value}${ltp.sub ? `, ${ltp.sub}` : ''}`}
      className={cn('flex cursor-pointer items-center outline-none focus-visible:bg-primary/10 active:bg-foreground/5', atm && 'bg-primary/10')}
      style={{ height }}
    >
      {cells.map((c, i) => (
        <span
          key={i}
          className={cn('flex shrink-0 flex-col justify-center tabular-nums', align === 'center' ? 'items-center' : align === 'left' ? 'items-start pl-3' : 'items-end pr-3')}
          style={{ width }}
        >
          <span className={cn('whitespace-nowrap font-medium leading-tight', toneClass(c.tone) ?? 'text-foreground')} style={{ fontSize: 13 * zoom }}>{c.value}</span>
          {c.sub && <span className={cn('whitespace-nowrap leading-tight', toneClass(c.subTone) ?? 'text-muted-foreground')} style={{ fontSize: 10.5 * zoom, marginTop: 2 }}>{c.sub}</span>}
          {basket && i === ltpAt && ltp.value !== '—' && (
            <span className="mt-1 flex gap-1.5">
              {(['buy', 'sell'] as const).map(side => (
                <button
                  key={side}
                  type="button"
                  data-add={`${type}:${strike}:${side}`}
                  aria-label={`Add ${side} ${strike} ${type === 'CE' ? 'call' : 'put'} to basket`}
                  className={cn(
                    // The ::after pad keeps the visual size but gives a comfortable tap target.
                    'relative grid h-7 w-9 place-items-center rounded-lg border text-[11px] font-bold after:absolute after:-inset-1.5 active:scale-95',
                    side === 'buy' ? 'border-gain/50 bg-gain/10 text-gain' : 'border-loss/50 bg-loss/10 text-loss',
                  )}
                >
                  {side === 'buy' ? 'B' : 'S'}
                </button>
              ))}
            </span>
          )}
        </span>
      ))}
    </div>
  );
}, (a, b) => a.sig === b.sig && a.height === b.height && a.width === b.width && a.zoom === b.zoom && a.atm === b.atm && a.basket === b.basket && a.align === b.align && a.ltpAt === b.ltpAt);

const sigOf = (cells: Cell[]) => cells.map(c => `${c.value}|${c.sub ?? ''}|${c.tone ?? ''}|${c.subTone ?? ''}`).join('~');

// ── totals card ───────────────────────────────────────────────────────────

function Totals({ a, spot, change, changePoints, iv, lot }: { a: ChainAnalytics; spot: number; change: number | null; changePoints: number | null; iv: number | null; lot: number }) {
  // The feed sends OI in contracts but volume in units, so volume is brought back to contracts.
  const cePct = a.ceOi + a.peOi > 0 ? (a.ceOi / (a.ceOi + a.peOi)) * 100 : 50;
  const delta = (v: number) => <span className={v >= 0 ? 'text-gain' : 'text-loss'}>Δ {v >= 0 ? '+' : '−'}{short(Math.abs(v))}</span>;
  const points = changePoints === null ? null : `${changePoints > 0 ? '+' : changePoints < 0 ? '−' : ''}${price(Math.abs(changePoints), Math.abs(changePoints) >= 10 ? 0 : 2)}`;
  return (
    <div className="mx-3 mt-2 space-y-2 rounded-2xl border border-border/50 px-2.5 py-2.5 tabular-nums">
      {a.hasOi && (
        <>
          <div className="flex items-center gap-2 text-[11px] font-semibold">
            <span className="text-gain">CE {short(a.ceOi)}</span>
            <span className="flex h-1.5 min-w-0 flex-1 overflow-hidden rounded-full" role="img" aria-label={`Calls hold ${cePct.toFixed(0)}% of open interest`}>
              <span className="bg-gain" style={{ width: `${cePct}%` }} />
              <span className="flex-1 bg-loss" />
            </span>
            <span className="text-loss">PE {short(a.peOi)}</span>
          </div>
          <div className="flex items-center justify-between gap-1 whitespace-nowrap text-[10.5px] text-muted-foreground">
            <span className="flex min-w-0 flex-1 gap-1.5">{delta(a.ceOiChange)}{a.hasVolume && <span>CE Vol {short(a.ceVol / lot, 2)}</span>}</span>
            {a.pcr !== null && <span className={cn('rounded-full border px-2.5 py-0.5 text-[11px] font-semibold', a.pcr > 1 ? 'border-loss/50 text-loss' : 'border-gain/50 text-gain')}>PCR {a.pcr.toFixed(2)}</span>}
            <span className="flex min-w-0 flex-1 justify-end gap-1.5">{a.hasVolume && <span>PE Vol {short(a.peVol / lot, 2)}</span>}{delta(a.peOiChange)}</span>
          </div>
        </>
      )}
      <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-semibold">
        <span className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1">
          <span>₹{price(spot)}</span>
          {change !== null && (
            <span className={cn('border-l border-foreground/15 pl-1.5', change > 0 ? 'text-gain' : change < 0 ? 'text-loss' : 'text-muted-foreground')}>
              {points !== null ? `${points} (${price(Math.abs(change))}%)` : signedPct(change)}
            </span>
          )}
        </span>
        {a.maxPain !== null && <span className="whitespace-nowrap rounded-full border border-border bg-foreground/5 px-2.5 py-1">Max Pain {price(a.maxPain)}</span>}
        {!a.hasOi && iv !== null && <span className="rounded-full border border-border bg-foreground/5 px-3 py-1">IV {(iv * 100).toFixed(1)}%</span>}
      </div>
    </div>
  );
}

const pill = 'flex min-h-10 items-center gap-1.5 rounded-full bg-foreground/[0.07] px-4 text-[13px] font-medium text-foreground transition-transform active:scale-95';

// ── table ─────────────────────────────────────────────────────────────────

const NO_ROWS: Props['rows'] = [];

function OptionChainTable({
  rows: given, spot, onPick, change = null, changePoints = null, iv = null, analytics: totals, source = 'model', sourceMessage, loading = false,
  oiMultiplier = 1, expiry, onExpiry, basket = false, onQuickAdd, fill = false, unpinned = false, centerKey = '', footer,
}: Props) {
  const rows = loading ? NO_ROWS : given;
  const [prefs, setPrefs] = useChainPrefs();
  const [view, setView] = useState<View>('both');
  const zoom = prefs.zoom / 100;
  const adding = basket && !!onQuickAdd;

  // Column widths come from the real width of the table, not the window: it also lives in sheets.
  const tableRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(() => (typeof window === 'undefined' ? 360 : Math.min(window.innerWidth, 1280)));
  useLayoutEffect(() => {
    const el = tableRef.current;
    if (!el) return;
    const read = () => { if (el.clientWidth > 0) setWidth(el.clientWidth); };
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [rows.length > 0]); // the table is not on screen while prices load

  const analytics = useMemo(() => totals ?? chainAnalytics(rows), [totals, rows]);
  const columns = useMemo(() => (adding && width < 640 ? [] : activeColumns(prefs)), [prefs, adding, width]);
  const rowH = Math.round((adding ? ROW_BASKET : ROW) * zoom);
  const strikeW = Math.round(STRIKE_W * zoom);
  const paneW = view === 'both' ? (width - strikeW) / 2 : width - strikeW;
  // Price and one more column must fit a narrow phone without sideways scrolling.
  const colMin = (columns.length <= 1 ? COL_MIN_PAIR : COL_MIN) * zoom;
  const colW = Math.max(colMin, paneW / (columns.length + 1));
  const align = adding && columns.length === 0;

  const atmAt = rows.findIndex(r => r.ce.moneyness === 'ATM');
  const above = rows.findIndex(r => r.strike > spot);
  const spotAt = spot > 0 && rows.length ? (above < 0 ? rows.length : above) : -1;
  const maxOi = rows.reduce((m, r) => Math.max(m, r.ce.oi ?? 0, r.pe.oi ?? 0), 0);
  const thin = isThin(maxOi * oiMultiplier);
  const ctx: CellContext = { spot, units: prefs.units, analytics, oiMultiplier, thin };

  // Price first, then the chosen columns; the left side is flipped in mirror mode.
  const side = (type: OptionType, flip: boolean) => rows.map((row, i) => {
    const s = type === 'CE' ? 'ce' : 'pe';
    const cells = [ltpCell(row[s]), ...columns.map(c => columnCell(c.id, row, s, ctx))];
    if (flip) cells.reverse();
    return (
      <SideRow
        key={row.strike} type={type} strike={row.strike} cells={cells} sig={sigOf(cells)} height={rowH} width={colW} zoom={zoom}
        atm={i === atmAt} basket={adding} ltpAt={flip ? cells.length - 1 : 0} align={align ? (type === 'CE' && view === 'both' ? 'left' : 'right') : 'center'}
      />
    );
  });
  const head = (type: OptionType, flip: boolean) => {
    const labels = [`${type === 'CE' ? 'Call' : 'Put'} LTP`, ...columns.map(c => columnHead(c, prefs.units, thin))];
    if (flip) labels.reverse();
    return labels.map((label, i) => (
      <span key={`${label}${i}`} className={cn('flex shrink-0 items-center', align ? (type === 'CE' && view === 'both' ? 'justify-start pl-3' : 'justify-end pr-3') : 'justify-center')} style={{ width: colW }}>{label}</span>
    ));
  };

  // ── sideways scroll: both sides and their headers move as one ──
  const leftRef = useRef<HTMLDivElement>(null), rightRef = useRef<HTMLDivElement>(null);
  const leftHead = useRef<HTMLDivElement>(null), rightHead = useRef<HTMLDivElement>(null);
  const flipLeft = prefs.mirror && view === 'both';
  const syncTo = useCallback((fromStrike: number, skip?: HTMLElement | null) => {
    const put = (el: HTMLElement | null, flip: boolean) => {
      if (!el || el === skip) return;
      const x = flip ? el.scrollWidth - el.clientWidth - fromStrike : fromStrike;
      if (Math.abs(el.scrollLeft - x) > 0.5) el.scrollLeft = x;
    };
    put(leftRef.current, flipLeft); put(rightRef.current, false);
    put(leftHead.current, flipLeft); put(rightHead.current, false);
  }, [flipLeft]);
  const onSide = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const x = el === leftRef.current && flipLeft ? el.scrollWidth - el.clientWidth - el.scrollLeft : el.scrollLeft;
    syncTo(x, el);
  };
  useLayoutEffect(() => { syncTo(0); }, [syncTo, colW, columns.length, view, rows.length > 0]);

  // ── at-the-money: centre once per chain, offer the way back when scrolled off ──
  const scrollRef = useRef<HTMLDivElement>(null), atmRef = useRef<HTMLDivElement>(null);
  const [atmDir, setAtmDir] = useState<'up' | 'down' | null>(null);
  const recenter = useCallback((behavior: ScrollBehavior) => {
    const row = atmRef.current, box = scrollRef.current;
    if (!row) return;
    if (!fill || !box) { row.scrollIntoView({ block: 'center', behavior }); return; }
    const r = row.getBoundingClientRect(), b = box.getBoundingClientRect();
    box.scrollTo({ top: box.scrollTop + r.top - b.top - (b.height - r.height + HEAD_H) / 2, behavior });
  }, [fill]);
  const ready = rows.length > 0 && atmAt >= 0;
  useLayoutEffect(() => { if (fill && ready) recenter('auto'); }, [fill, ready, centerKey, prefs.strikes, rowH, recenter]);
  useEffect(() => {
    const el = atmRef.current;
    if (!ready || !el || typeof IntersectionObserver === 'undefined') { setAtmDir(null); return; }
    const io = new IntersectionObserver(([entry]) => {
      const root = entry.rootBounds;
      setAtmDir(entry.isIntersecting || !root ? null : entry.boundingClientRect.top < root.top ? 'up' : 'down');
    }, { root: fill ? scrollRef.current : null, rootMargin: `-${HEAD_H}px 0px 0px 0px` });
    io.observe(el);
    return () => io.disconnect();
  }, [ready, fill, atmAt, rowH]);

  // One click handler for the whole table, so memoised rows never hold a stale callback.
  const act = (target: Element): boolean => {
    const add = target.closest('[data-add]')?.getAttribute('data-add')?.split(':');
    if (add) {
      const row = rows.find(r => r.strike === Number(add[1]));
      const ltp = row ? (add[0] === 'CE' ? row.ce : row.pe).ltp : 0;
      if (row && ltp > 0) onQuickAdd?.(add[0] as OptionType, row.strike, add[2] as 'buy' | 'sell', ltp);
      return true;
    }
    const pick = target.closest('[data-pick]')?.getAttribute('data-pick')?.split(':');
    if (pick) onPick(pick[0] as OptionType, Number(pick[1]));
    return !!pick;
  };
  const onClick = (e: MouseEvent) => { act(e.target as Element); };
  const onKeyDown = (e: KeyboardEvent) => {
    if ((e.key !== 'Enter' && e.key !== ' ') || (e.target as Element).tagName === 'BUTTON') return;
    if (act(e.target as Element)) e.preventDefault();
  };

  const single: OptionType | null = view === 'calls' ? 'CE' : view === 'puts' ? 'PE' : null;
  const centre = view === 'both' ? 50 : 0;
  const bar = (oi: number | null | undefined) => (maxOi > 0 && oi ? Math.max(0.6, (oi / maxOi) * (view === 'both' ? 50 : 100)) : 0);

  const totalsCard = <Totals a={analytics} spot={spot} change={change} changePoints={changePoints} iv={iv} lot={oiMultiplier} />;
  const strikes = (
    <div
      className="sticky z-[2] shrink-0 bg-background"
      style={{ width: strikeW, left: 0 }}
    >
      {rows.map((row, i) => (
        <div key={row.strike} className={cn('flex items-center justify-center font-semibold tabular-nums', i === atmAt ? 'bg-primary/25' : 'bg-foreground/[0.09]')} style={{ height: rowH, fontSize: 14 * zoom }}>
          {row.strike}
        </div>
      ))}
    </div>
  );
  const scroller = 'min-w-0 flex-1 overflow-x-auto overscroll-x-contain scrollbar-none';

  const table = (
    <div ref={tableRef} onClick={onClick} onKeyDown={onKeyDown}>
      <div className="sticky top-0 z-10 flex border-b border-border/50 bg-background text-[11px] font-semibold text-muted-foreground" style={{ height: HEAD_H }}>
        {view === 'both' && <div ref={leftHead} className="flex min-w-0 flex-1 overflow-hidden">{head('CE', flipLeft)}</div>}
        <div className="flex shrink-0 items-center justify-center gap-0.5 bg-foreground/[0.09]" style={{ width: strikeW }}>
          Strike
          {view === 'both' && columns.length > 0 && (
            <button
              type="button"
              aria-pressed={prefs.mirror}
              aria-label="Mirror calls and puts"
              onClick={e => { e.stopPropagation(); setPrefs({ mirror: !prefs.mirror }); }}
              className="relative grid h-7 w-6 place-items-center text-foreground/70 after:absolute after:-inset-y-1.5 after:-inset-x-1 active:scale-90"
            >
              <MirrorIcon on={prefs.mirror} />
            </button>
          )}
        </div>
        <div ref={rightHead} className="flex min-w-0 flex-1 overflow-hidden">{head(single ?? 'PE', false)}</div>
      </div>

      <div className="relative flex">
        {view === 'both' && <div ref={leftRef} onScroll={onSide} className={scroller}><div style={{ width: 'max-content' }}>{side('CE', flipLeft)}</div></div>}
        {strikes}
        <div ref={rightRef} onScroll={onSide} className={scroller}><div style={{ width: 'max-content' }}>{side(single ?? 'PE', false)}</div></div>

        {/* OI bars and the spot marker sit above the columns and never move sideways. */}
        <div className="pointer-events-none absolute inset-0 z-[3] overflow-hidden" aria-hidden>
          {maxOi > 0 && rows.map((row, i) => {
            const top = rowH * (i + 1) - 3;
            return (
              <div key={row.strike}>
                {single !== 'PE' && <span className="absolute h-[3px] rounded-full bg-loss" style={view === 'both' ? { top, right: `calc(${centre}% + 1.5px)`, width: `${bar(row.ce.oi)}%` } : { top, left: 0, width: `${bar(row.ce.oi)}%` }} />}
                {single !== 'CE' && <span className="absolute h-[3px] rounded-full bg-gain" style={{ top, left: view === 'both' ? `calc(${centre}% + 1.5px)` : 0, width: `${bar(row.pe.oi)}%` }} />}
              </div>
            );
          })}
        </div>
        {ready && <div ref={atmRef} className="pointer-events-none absolute inset-x-0" style={{ top: atmAt * rowH, height: rowH }} aria-hidden />}
        {spotAt >= 0 && (
          <div className={cn('pointer-events-none absolute inset-x-0 z-[4] flex -translate-y-1/2 items-center', view === 'both' ? 'justify-center' : 'pl-1')} style={{ top: Math.min(Math.max(spotAt * rowH, 12), rows.length * rowH - 12) }}>
            <span className="flex items-center gap-1.5 whitespace-nowrap rounded-full border border-foreground/15 bg-background px-2 py-0.5 font-semibold tabular-nums text-foreground shadow-md" style={{ fontSize: 10.5 * zoom }} aria-label={`Spot price ${price(spot)}`}>
              ₹{price(spot)}
              <span className={cn('h-1.5 w-1.5 rounded-full', change === null || change === 0 ? 'bg-muted-foreground' : change > 0 ? 'bg-gain' : 'bg-loss')} />
            </span>
          </div>
        )}
      </div>
    </div>
  );

  const note = loading || source === 'live' || source === 'replay'
    ? null
    : source === 'unavailable'
      ? sourceMessage ?? 'Live feed unavailable.'
      : `Model prices, not exchange quotes.${sourceMessage ? ` ${sourceMessage}` : ''}`;

  return (
    <div className={cn('relative', fill && 'flex h-full min-h-0 flex-col')}>
      {!(fill && unpinned) && totalsCard}
      {note && <p role="status" className="mx-3 mt-2 rounded-xl bg-warning/10 px-3 py-1.5 text-center text-[11px] leading-snug text-warning">{note}</p>}

      <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-2">
        {view === 'both' ? (
          <>
            <button type="button" className={pill} onClick={() => setView('calls')} aria-label="Show only calls"><ChevronLeft className="h-4 w-4 text-muted-foreground" />Call</button>
            {expiry && <button type="button" className={pill} onClick={onExpiry} disabled={!onExpiry} aria-label={`Expiry ${fmtExpiry(expiry)}, change it`}>{fmtExpiry(expiry)}{onExpiry && <ChevronDown className="h-4 w-4 text-muted-foreground" />}</button>}
            <button type="button" className={pill} onClick={() => setView('puts')} aria-label="Show only puts">Put<ChevronRight className="h-4 w-4 text-muted-foreground" /></button>
          </>
        ) : (
          <div className="flex items-center gap-2">
            {expiry && <button type="button" className={pill} onClick={onExpiry} disabled={!onExpiry} aria-label={`Expiry ${fmtExpiry(expiry)}, change it`}>{fmtExpiry(expiry)}{onExpiry && <ChevronDown className="h-4 w-4 text-muted-foreground" />}</button>}
            <button type="button" className={pill} onClick={() => setView('both')} aria-label={`Showing ${view} only, show both sides`}>{view === 'calls' ? 'Calls' : 'Puts'} only<X className="h-4 w-4 text-muted-foreground" /></button>
          </div>
        )}
      </div>

      {rows.length === 0 ? (
        <p role="status" className="flex items-center justify-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">{loading ? <><Loader2 className="h-4 w-4 animate-spin" />Loading prices…</> : sourceMessage ?? 'No strikes for this expiry yet.'}</p>
      ) : fill ? (
        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {unpinned && <div className="pb-2">{totalsCard}</div>}
          {table}
          {footer}
        </div>
      ) : (
        <>{table}{footer}</>
      )}

      {atmDir && (
        <div className={cn('pointer-events-none z-20 flex justify-end pr-4', fill ? 'absolute inset-x-0 bottom-5' : 'sticky bottom-5 -mt-12 h-12')} style={fill ? { paddingBottom: 'var(--chain-inset-bottom, 0px)' } : undefined}>
          <button type="button" onClick={() => recenter('smooth')} aria-label="Recenter to the at-the-money strike" className="pointer-events-auto grid h-12 w-12 place-items-center rounded-full bg-foreground text-background shadow-lg active:scale-95">
            {atmDir === 'up' ? <ArrowUp className="h-5 w-5" /> : <ArrowDown className="h-5 w-5" />}
          </button>
        </div>
      )}
    </div>
  );
}

/** Two sails facing each other when mirrored, two equal bars when both sides share one order. */
function MirrorIcon({ on }: { on: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden>
      {on ? <><path d="M6.5 2.5v11h-5z" /><path d="M9.5 2.5v11h5z" /></> : <><path d="M3 2.5h3.5v11H3z" /><path d="M9.5 2.5H13v11H9.5z" /></>}
    </svg>
  );
}

export default memo(OptionChainTable);
