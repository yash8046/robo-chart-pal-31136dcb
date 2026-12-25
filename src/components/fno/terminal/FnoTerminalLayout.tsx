// F&O Trading Terminal — responsive layout.
//
// Mobile: single column. Instrument header → thin timeframe strip → chart →
// chart toolbar → compact expiry/strike row → order ticket pinned near the
// bottom. Positions open as a bottom Sheet over the chart.
//
// Desktop (md+): two columns. Chart dominates the viewport on the left, the
// order ticket sits as a fixed-width right rail (~380 px) that fills the
// column so there is no empty bottom space. Positions use the same Sheet.
//
// All trading logic (chain / quote / account / margin / orders / replay) is
// re-used from the existing hooks and components; this file is UI composition.

import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  ChevronsUpDown,
  ChevronUp,
  LineChart as LineChartIcon,
  Loader2,
  Magnet as MagnetIcon,
  Search as SearchIcon,
  Settings2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useIsMobile } from '@/hooks/use-mobile';
import { atmStrike } from '../../../../supabase/functions/_shared/options/chain';
import { findInstrument, isMonthlyExpiry, type FnoInstrument } from '../../../../supabase/functions/_shared/options/instruments';
import { fmtExpiry, inr, marketInputs, type FnoQuote, useFnoAccount, type FnoOrder } from '@/lib/fno/api';
import { instrumentForExpiry } from '../../../../supabase/functions/_shared/options/instruments';
import { positionMtm, priceLeg } from '../../../../supabase/functions/_shared/options/ledger';
import { toast } from 'sonner';
import type { ChartPositionLine, LimitOrderLine } from './FnoTerminalChart';
import { absChange, contractKey, futureContract as futureContractHelper, isWatched, toggleWatch, type FnoContractItem } from '@/lib/fno/explore';
import { useFnoLiveChain, useFnoLiveFutures } from '@/lib/fno/liveChain';
import { useFnoBatchTicks } from '@/lib/fno/batchStream';
import { changeAtLastTrade } from '@/lib/fno/terminalFormat';
import { useCadencePolicy } from '@/lib/useCadencePolicy';
import { useSubscription } from '@/hooks/useSubscription';
import FnoPositions from '../FnoPositions';
import FnoTradeSheet, { type FnoTicket } from '../FnoTradeSheet';
import FnoTerminalChart, { type FnoChartSource, type LatestBarSummary } from './FnoTerminalChart';
import FnoTerminalOverlay, { FnoTerminalChartToolbar } from './FnoTerminalOverlay';
import FnoChartAiInsight from './FnoChartAiInsight';
import FnoTerminalTicket, { type OrderType, type TicketPayload } from './FnoTerminalTicket';
import FnoChartLayoutSheet, { isChartLayoutMode, type ChartLayoutMode } from './FnoChartLayoutSheet';
import FnoTimeframeSheet from './FnoTimeframeSheet';
import FnoChainSheet from './FnoChainSheet';
import { useChainPrefs } from '@/lib/fno/chainPrefs';
import type { LiveOptionQuote } from '@/lib/fno/chainRows';
import { fnoContractCode } from '@/lib/fno/contractCode';
import IndicatorManagerModal from '@/components/IndicatorManagerModal';
import ChartSettingsSheet from '@/components/chart/ChartSettingsSheet';
import { chartScope, useChartSettings } from '@/lib/chartSettings';
import ChartDrawingTools from '@/components/ChartDrawingTools';
import { useChartIndicators } from '@/hooks/useChartIndicators';
import { useChartDrawings } from '@/hooks/useChartDrawings';
import { useIndicatorTemplates } from '@/hooks/useIndicatorTemplates';

const CHART_LAYOUT_STORAGE_KEY = 'fno_chart_layout_mode:v1';
const loadStoredLayout = (): ChartLayoutMode | null => {
  try {
    const v = localStorage.getItem(CHART_LAYOUT_STORAGE_KEY);
    return isChartLayoutMode(v) ? v : null;
  } catch { return null; }
};

export type TerminalMode = 'live' | 'replay';
export type TerminalKind = 'futures' | 'options';

const TIMEFRAMES = [
  { key: 1, label: '1m' },
  { key: 2, label: '2m' },
  { key: 3, label: '3m' },
  { key: 5, label: '5m' },
  { key: 10, label: '10m' },
  { key: 15, label: '15m' },
  { key: 30, label: '30m' },
  { key: 60, label: '1H' },
  { key: 240, label: '4H' },
  { key: 1440, label: '1D' },
] as const;

type TimeframeMinutes = typeof TIMEFRAMES[number]['key'];

// Device-local timeframe favourites — ZeroStake-style. The chip bar shows
// only starred TFs; the dropdown shows all and toggles the stars. Default is
// the small set that was previously hard-coded, so existing users see no
// visual change until they curate the list.
const TF_FAVS_KEY = 'fno_tf_favs:v1';
const DEFAULT_TF_FAVS: TimeframeMinutes[] = [1, 3, 5, 15];
const loadTfFavs = (): TimeframeMinutes[] => {
  try {
    const raw = localStorage.getItem(TF_FAVS_KEY);
    if (!raw) return DEFAULT_TF_FAVS;
    const parsed = JSON.parse(raw) as number[];
    const ok = parsed.filter(n => TIMEFRAMES.some(t => t.key === n)) as TimeframeMinutes[];
    return ok.length ? ok : DEFAULT_TF_FAVS;
  } catch { return DEFAULT_TF_FAVS; }
};

export interface FnoTerminalLayoutProps {
  symbol: string;
  onSymbolChange: (sym: string) => void;
  instruments: FnoInstrument[];
  /** Unfiltered list (index + stock + commodity) used only by the search
   *  sheet, so NIFTY 50 and BANKNIFTY stay findable when the user is
   *  currently on the MCX commodity view, and vice-versa. */
  searchInstruments?: FnoInstrument[];
  pickerLabel?: string;
  inst: FnoInstrument;
  quote: FnoQuote | undefined;
  isLoading: boolean;
  isFetching: boolean;
  onRefresh: () => void;
  change: number | null;
  mode: TerminalMode;
  onModeChange: (m: TerminalMode) => void;
  replayChildren: React.ReactNode;
  expiry: string;
  onExpiryChange: (e: string) => void;
  onOpenPositions: () => void;
  onOpenOrders: () => void;
  initialKind?: TerminalKind;
  /** Deep-link preselects from the search sheet: "NIFTY 25700 CE" opens
   *  the chain with strike 25700 and side CE already picked. */
  initialStrike?: number | null;
  initialSide?: 'CE' | 'PE';
  /** Open the FnoContractSheet for a specific contract. Wired from the
   *  parent (FnoMarketPage.inspect). When a plain-symbol search result
   *  is tapped, the terminal composes a nearest-expiry FUT contract and
   *  calls this to open the popup instead of redirecting. */
  onInspect?: (contract: import('@/lib/fno/explore').FnoContractItem) => void;
}

// Scoped palette — applied as CSS variables on the terminal root so existing
// `bg-background`, `bg-card`, `text-foreground`, `text-muted-foreground`,
// `border-border` utility classes locally pick up the darker trading theme
// without touching the global theme (which other screens rely on).
const SCOPED_PALETTE: React.CSSProperties = {
  // #080A0C
  ['--background' as string]: '210 20% 4%',
  ['--chart-bg' as string]: '0 0% 0%',
  // #111418
  ['--card' as string]: '210 14% 8%',
  ['--popover' as string]: '210 14% 8%',
  ['--muted' as string]: '210 14% 10%',
  ['--secondary' as string]: '210 14% 10%',
  // #20262B
  ['--border' as string]: '207 15% 15%',
  ['--input' as string]: '207 15% 15%',
  // #F1F3F5
  ['--foreground' as string]: '210 14% 95%',
  ['--card-foreground' as string]: '210 14% 95%',
  ['--popover-foreground' as string]: '210 14% 95%',
  // #858D96
  ['--muted-foreground' as string]: '213 7% 55%',
};

export default function FnoTerminalLayout({
  symbol,
  onSymbolChange,
  instruments,
  searchInstruments,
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
  onOpenPositions: _onOpenPositions, // positions now open as a local sheet
  onOpenOrders: _onOpenOrders,
  initialKind = 'futures',
  initialStrike = null,
  initialSide = 'CE',
  onInspect,
}: FnoTerminalLayoutProps) {
  const isMobile = useIsMobile();
  const [kind, setKind] = useState<TerminalKind>(initialKind);
  const [timeframe, setTimeframe] = useState<TimeframeMinutes>(5);
  const [instSheet, setInstSheet] = useState(false);
  const [instSearch, setInstSearch] = useState('');
  const [expirySheet, setExpirySheet] = useState(false);
  const [strikeSheet, setStrikeSheet] = useState(false);
  const [positionsSheet, setPositionsSheet] = useState(false);
  const [strike, setStrike] = useState<number | null>(initialStrike);
  const [layoutSheet, setLayoutSheet] = useState(false);
  // Device-local per src/AGENTS.md ("chart UI stays device-local"). Default to
  // 'index-option' (underlying + contract, ZS-style two-pane) when the user
  // hasn't picked a layout — matches the ZeroStake "View Chart" default which
  // stacks the underlying on top of the traded contract. Falls back to the
  // single-pane 'index' when there's no option strike to chart.
  const [chartLayoutMode, setChartLayoutMode] = useState<ChartLayoutMode>(() => loadStoredLayout() ?? 'index-option');
  useEffect(() => {
    try { localStorage.setItem(CHART_LAYOUT_STORAGE_KEY, chartLayoutMode); } catch {}
  }, [chartLayoutMode]);

  // Device-local chart indicators + drawings — reuses the same hooks the main
  // TradingChart/CryptoChart use, so the F&O terminal inherits the entire
  // 581-indicator library (lib/indicatorLibrary.ts) and the full drawing
  // toolkit (ChartDrawingTools) without a parallel codepath. Chart UI stays
  // device-local per src/AGENTS.md.
  const [indicatorsSheet, setIndicatorsSheet] = useState(false);
  const {
    indicators: activeIndicators,
    favorites: indicatorFavs,
    recent: indicatorRecents,
    addIndicator,
    toggleIndicator,
    removeIndicator,
    updateIndicatorParams,
    toggleFavorite: toggleIndicatorFavorite,
    replaceAll: replaceIndicators,
  } = useChartIndicators();
  const { templates, save: templateSave, remove: templateRemove } = useIndicatorTemplates();
  const saveTemplate = (name: string) => templateSave(name, activeIndicators);
  const applyTemplate = (id: string) => {
    const tpl = templates.find(t => t.id === id);
    if (tpl) replaceIndicators(tpl.items);
  };
  const deleteTemplate = (id: string) => templateRemove(id);
  // Per-underlying drawings (prefixed so NIFTY in /fno doesn't collide with
  // NIFTY on the stock chart). We key on the underlying symbol, not the live
  // contract id — drawings on NIFTY spot stay visible when the user flips
  // between monthly expiries of the same underlying.
  const {
    drawingMode, setDrawingMode, drawingModeRef,
    drawings, addDrawing, removeDrawing, updateDrawing, commitDragUndo, clearAllDrawings, finishDrawing,
    undo, redo, canUndo, canRedo,
  } = useChartDrawings(`fno:${symbol}`);
  const [magnetMode, setMagnetMode] = useState(false);
  const account = useFnoAccount();
  const [tfSheet, setTfSheet] = useState(false);
  const [chainSheet, setChainSheet] = useState(false);
  const [chromeCollapsed, setChromeCollapsed] = useState(false);
  // Mobile: tapping the chart slides the order hub away, the tab brings it back.
  const [hubHidden, setHubHidden] = useState(false);
  const [orderType, setOrderType] = useState<OrderType>('market');
  const [limit, setLimit] = useState('');
  const navigate = useNavigate();
  // The terminal is a full-screen workspace on phones with its own back button.
  useEffect(() => {
    if (!isMobile || mode !== 'live') return;
    document.body.classList.add('fno-terminal-open');
    return () => document.body.classList.remove('fno-terminal-open');
  }, [isMobile, mode]);
  const [tfFavs, setTfFavs] = useState<TimeframeMinutes[]>(() => loadTfFavs());
  useEffect(() => { try { localStorage.setItem(TF_FAVS_KEY, JSON.stringify(tfFavs)); } catch {} }, [tfFavs]);
  const visibleTimeframes = useMemo(
    () => TIMEFRAMES.filter(t => tfFavs.includes(t.key)),
    [tfFavs],
  );
  const toggleTfFav = (key: TimeframeMinutes) => {
    setTfFavs(prev => {
      const next = prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key];
      // Keep natural (shortest → longest) order so the chip bar reads left→right.
      return TIMEFRAMES.filter(t => next.includes(t.key)).map(t => t.key);
    });
  };

  // Live IST clock for the chart toolbar.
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

  const chartPrefs = useChartSettings();
  const [settingsSheet, setSettingsSheet] = useState(false);
  const [latestBar, setLatestBar] = useState<LatestBarSummary | null>(null);
  const [optionBar, setOptionBar] = useState<LatestBarSummary | null>(null);
  const [chartSource, setChartSource] = useState<FnoChartSource>(null);
  useEffect(() => { setLatestBar(null); setOptionBar(null); }, [symbol, timeframe, kind]);

  useEffect(() => {
    if (!quote || strike !== null) return;
    const base = findInstrument(quote.symbol);
    if (!base) return;
    setStrike(atmStrike(quote.spot, quote.strikeStep ?? base.strikeStep));
  }, [quote, strike]);

  // ── Live contract price (not spot) ───────────────────────────────────────
  const { plan: _plan } = useSubscription();
  const liveFutures = useFnoLiveFutures({ symbol, quote, enabled: mode === 'live' });
  const [chainPrefs] = useChainPrefs();
  const liveChain = useFnoLiveChain({
    symbol,
    expiry,
    quote,
    range: chainPrefs.strikes,
    enabled: mode === 'live' && kind === 'options',
  });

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

  const [ticketSide, setTicketSide] = useState<'CE' | 'PE'>(initialSide);
  const ticket: TicketPayload | null = useMemo(() => {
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

  // The feed's own code when the row is loaded. Weekly and monthly options are coded differently,
  // so a rebuilt code has to know which one this expiry is.
  const focusedContractId = useMemo(() => {
    const mcx = inst.exchange === 'MCX';
    if (kind === 'futures') return futuresContract?.contractId ?? fnoContractCode({ symbol, type: 'FUT', expiry: futuresExpiry ?? expiry, mcx });
    if (!expiry || strike == null) return null;
    return (optionQuote as LiveOptionQuote | null)?.contractId ?? fnoContractCode({ symbol, type: ticketSide, expiry, strike, mcx, monthly: isMonthlyExpiry(inst, expiry) });
  }, [kind, futuresContract?.contractId, futuresExpiry, expiry, strike, ticketSide, symbol, inst, optionQuote]);

  // ── Chart-mounted limit-order lines ─────────────────────────────────────
  // ZeroStake surfaces every open limit / AMO as a draggable price line on
  // the chart. We filter the user's own open orders down to the active
  // contract so lines on NIFTY don't bleed into BANKNIFTY, then hand them
  // to FnoTerminalChart along with modify / cancel mutations.
  const activeOrderLines: LimitOrderLine[] = useMemo(() => {
    const orders = account.data?.orders ?? [];
    return orders
      .filter((o: FnoOrder) => {
        if (o.status !== 'pending' && o.status !== 'open') return false;
        if (o.order_category !== 'limit') return false;
        if (o.instrument !== symbol) return false;
        if (o.expiry !== ticket?.expiry) return false;
        if (kind === 'futures') return o.kind === 'future';
        return o.strike === strike && o.option_type === ticketSide;
      })
      .map((o: FnoOrder) => ({
        id: o.id,
        side: o.side,
        price: o.limit_price ?? 0,
        lots: o.lots,
        isAmo: !!o.is_amo,
      }))
      .filter(x => x.price > 0);
  }, [account.data?.orders, symbol, kind, strike, ticketSide, ticket?.expiry]);
  const modifyLimit = (orderId: string, newPrice: number) => {
    account.modifyAmo.mutate({ orderId, limitPrice: newPrice }, {
      onSuccess: () => toast.success(`Limit moved to ₹${newPrice.toFixed(2)}`),
      onError: e => toast.error(e instanceof Error ? e.message : 'Modify failed'),
    });
  };
  const cancelLimit = (orderId: string) => {
    account.cancelOrder.mutate(orderId, {
      onSuccess: () => toast.success('Order cancelled'),
      onError: e => toast.error(e instanceof Error ? e.message : 'Cancel failed'),
    });
  };

  // Cadence driven by the server-authoritative user-cadence-policy:
  // guest / free → 5000 ms HTTP poll (no WS), pro / elite → 400 ms with
  // streaming allowed. The fno-stream server enforces the same floor,
  // so a tampered client can't bypass it by sending a smaller cadenceMs.
  const cadencePolicy = useCadencePolicy();
  const batchTicks = useFnoBatchTicks({
    contractIds: focusedContractId ? [focusedContractId] : [],
    exchange: inst.exchange,
    cadenceMs: quote?.marketOpen === false ? 30_000 : cadencePolicy.quoteIntervalMs,
    enabled: mode === 'live' && !!focusedContractId,
  });
  const liveTick = focusedContractId ? batchTicks?.[focusedContractId] : undefined;

  const feedLtp = useMemo(() => {
    if (liveTick?.ltp != null && liveTick.ltp > 0) return liveTick.ltp;
    if (!quote) return null;
    if (kind === 'futures') {
      const fltp = futuresContract?.ltp;
      return fltp != null && fltp > 0 ? fltp : null;
    }
    const oltp = optionQuote?.ltp;
    return oltp != null && oltp > 0 ? oltp : null;
  }, [liveTick, kind, futuresContract, optionQuote, quote]);

  const feedChangePct = useMemo(() => {
    if (liveTick?.dayChangePerc != null && liveTick.dayChangePerc !== 0) return liveTick.dayChangePerc;
    if (kind === 'futures') return futuresContract?.changePct ?? change;
    return optionQuote?.changePct ?? null;
  }, [liveTick, kind, futuresContract, optionQuote, change]);

  // After the close the chart's last candle is the last trade, for every strike. The feed looks that up
  // only around the money and sends the exchange's closing average for the rest.
  const lastCandle = quote?.marketOpen === false && inst.exchange !== 'MCX' && Number(timeframe) < 1440 ? (kind === 'futures' ? latestBar : optionBar)?.close ?? null : null;
  const contractLtp = lastCandle ?? feedLtp;
  const contractChangePct = lastCandle ? changeAtLastTrade(feedLtp, feedChangePct, lastCandle) : feedChangePct;

  const tickSize = (kind === 'futures' ? quote?.futureTick : quote?.optionTick) ?? inst.tickSize ?? 0.05;
  const draftLimit = orderType === 'limit' && Number(limit) > 0 ? Number(limit) : null;
  const setDraftLimit = (price: number) => setLimit(price.toFixed(2));

  // Open position in this exact contract, drawn at its average price. Legs that
  // belong to a multi-leg strategy are left to the Positions sheet.
  const heldPositions = useMemo(() => (account.data?.account.positions ?? []).filter(p => {
    const leg = p.legs[0];
    return p.legs.length === 1 && p.instrument === symbol && p.expiry === ticket?.expiry
      && (ticket?.kind === 'future' ? leg.kind === 'future' : leg.kind === 'option' && leg.optionType === ticket?.optionType && Number(leg.strike) === ticket?.strike);
  }), [account.data?.account.positions, symbol, ticket]);
  const [exiting, setExiting] = useState(false);
  const [moreTicket, setMoreTicket] = useState<FnoTicket | null>(null);
  const positionLine: ChartPositionLine | null = useMemo(() => {
    if (!quote || !heldPositions.length) return null;
    let net = 0, pnl = 0, value = 0;
    for (const p of heldPositions) {
      const leg = p.legs[0];
      const signed = leg.lots * (leg.side === 'buy' ? 1 : -1);
      net += signed;
      value += signed * leg.entryPrice;
      const mark = contractLtp ?? priceLeg(leg, instrumentForExpiry(inst, p.expiry), p.expiry, marketInputs(quote));
      pnl += positionMtm(p, [mark]) ?? 0;
    }
    if (net === 0) return null;
    return {
      netLots: net,
      avgPrice: value / net,
      pnlLabel: `${pnl < 0 ? '-' : '+'}${inr(Math.abs(pnl), 2)}`,
      profit: pnl >= 0,
      exiting,
      onExit: async () => {
        setExiting(true);
        try {
          for (const p of heldPositions) await account.close.mutateAsync({ positionId: p.id });
          toast.success('Position closed');
        } catch (e) {
          toast.error(e instanceof Error ? e.message : 'Could not close the position');
        } finally { setExiting(false); }
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heldPositions, quote, contractLtp, inst, exiting]);

  // Watchlist chip, on the same device list Explore uses.
  const watchItem: FnoContractItem | null = useMemo(() => {
    if (!ticket || contractLtp == null) return null;
    if (ticket.kind === 'future') return futuresContract ? futureContractHelper(symbol, futuresContract) : null;
    const type = ticket.optionType ?? 'CE';
    return { key: contractKey(symbol, type, ticket.expiry, ticket.strike), symbol, type, strike: ticket.strike, expiry: ticket.expiry, ltp: contractLtp, changePct: contractChangePct };
  }, [ticket, contractLtp, contractChangePct, futuresContract, symbol]);
  const [, bumpWatch] = useState(0);
  const inWatchlist = !!watchItem && isWatched(watchItem.key);

  const symbolLabel =
    ticket?.kind === 'future'
      ? `${symbol} ${fmtExpiry(ticket.expiry)} FUT`
      : ticket?.kind === 'option'
      ? `${symbol} ${fmtExpiry(ticket.expiry)} ${ticket.strike} ${ticket.optionType}`
      : symbol;

  // The opposite option contract id (CE ↔ PE) for the current expiry/strike.
  // Only used by the 'option-option' chart layout.
  const otherSide: 'CE' | 'PE' = ticketSide === 'CE' ? 'PE' : 'CE';
  const otherQuote = optionRow ? (otherSide === 'CE' ? optionRow.ce : optionRow.pe) : null;
  const otherLtp = otherQuote && otherQuote.ltp > 0 ? otherQuote.ltp : null;
  const otherSideContractId = useMemo(() => {
    if (kind !== 'options' || !expiry || strike == null) return null;
    return (otherQuote as LiveOptionQuote | null)?.contractId ?? fnoContractCode({ symbol, type: otherSide, expiry, strike, mcx: inst.exchange === 'MCX', monthly: isMonthlyExpiry(inst, expiry) });
  }, [kind, expiry, strike, symbol, otherSide, otherQuote, inst]);

  // Short labels shown on the chart-layout sheet cards. We expose the
  // option labels whenever a strike is available (it's auto-seeded to
  // ATM by the effect above), so the Layout picker offers Index+Option
  // and Option+Option in futures mode too. ZS always surfaces these
  // layouts; we previously gated them on kind === 'options', which
  // made the picker effectively useless in futures view.
  const indexCardLabel = symbol;
  const optionCardLabel = strike != null ? `${strike} ${ticketSide}` : null;
  const otherOptionCardLabel = strike != null ? `${strike} ${otherSide}` : null;

  // Effective layout mode. If the user previously picked an option mode but
  // switched to futures / hasn't picked a strike yet, fall back to 'index'
  // so the pane is never empty.
  //
  // For options views with a selected strike, promote any single-pane
  // historical choice ('index' or 'option') to ZeroStake-parity dual-pane
  // 'index-option' automatically — ZS always shows the underlying above the
  // traded contract and that context is the whole point of the options
  // workflow. Users who explicitly pick a dual mode ('index-option' or
  // 'option-option') stay on their choice. This override only widens the
  // view; a user who wants a single pane can still pick it from the layout
  // sheet (we treat that explicit pick as sticky when they commit it).
  const effectiveLayoutMode: ChartLayoutMode = (() => {
    if (kind === 'options' && strike != null && (chartLayoutMode === 'index' || chartLayoutMode === 'option')) return 'index-option';
    if (chartLayoutMode === 'index') return 'index';
    if (kind !== 'options' || strike == null) return 'index';
    if (chartLayoutMode === 'option-option' && !otherSideContractId) return 'option';
    return chartLayoutMode;
  })();
  const showIndexPanel = effectiveLayoutMode === 'index' || effectiveLayoutMode === 'index-option';
  const showOptionPanel = effectiveLayoutMode === 'option' || effectiveLayoutMode === 'index-option' || effectiveLayoutMode === 'option-option';
  const showPairPanel = effectiveLayoutMode === 'option-option';
  const dualLayout = effectiveLayoutMode === 'index-option' || effectiveLayoutMode === 'option-option';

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

  // Wrap the whole terminal with the scoped palette so existing utility
  // classes pick up the darker trading theme locally.
  const rootStyle: React.CSSProperties = {
    ...SCOPED_PALETTE,
    // Replay keeps the app's bottom nav; the live terminal hides it.
    paddingBottom: isMobile && mode === 'replay' ? 'calc(var(--app-safe-area-inset-bottom) + 72px)' : undefined,
  };

  const chartCommon = {
    marketOpen: !!quote?.marketOpen,
    tickSize,
    onChartTap: isMobile ? () => setHubHidden(h => !h) : undefined,
  };
  const tradeOverlay = { draftLimit, onDraftLimitChange: setDraftLimit, position: positionLine };

  // Contract name in the mobile order hub. Each part opens its own picker.
  const partBtn = 'min-h-9 shrink-0 underline decoration-foreground/60 underline-offset-4 active:text-primary';
  const hubTitle = (
    <div className="flex items-center gap-1.5 overflow-x-auto whitespace-nowrap text-[13px] font-semibold scrollbar-none">
      <button type="button" className={partBtn} onClick={() => setInstSheet(true)} aria-label={`Change symbol (currently ${symbol})`}>{symbol}</button>
      <button type="button" className={partBtn} onClick={() => setExpirySheet(true)} aria-label="Change expiry">{ticket ? fmtExpiry(ticket.expiry) : 'Expiry'}</button>
      {kind === 'options' && (
        <>
          <button type="button" className={partBtn} onClick={() => setStrikeSheet(true)} aria-label="Change strike">{strike ?? 'Strike'}</button>
          <button
            type="button"
            className={cn(partBtn, ticketSide === 'CE' ? 'text-gain' : 'text-loss')}
            onClick={() => setTicketSide(otherSide)}
            aria-label={`Switch to ${otherSide}`}
          >
            {ticketSide}
          </button>
        </>
      )}
      <button
        type="button"
        className="flex min-h-9 shrink-0 items-center gap-0.5 active:text-primary"
        onClick={() => setKind(kind === 'futures' ? 'options' : 'futures')}
        aria-label={kind === 'futures' ? 'Switch to options' : 'Switch to futures'}
      >
        {kind === 'futures' ? 'Fut' : 'Opt'}<ChevronsUpDown className="h-3 w-3 text-muted-foreground" aria-hidden />
      </button>
    </div>
  );

  const chartPane = (
    <>
      {/* Timeframe strip. Active state is a subtle underline + color shift —
          not a filled pill — so the chrome stays out of the way. Divider is
          a faint 1-px shadow instead of a hard border so the surface reads
          like a continuous piece of glass with the header. Hidden when the
          user collapses chart controls (ZeroStake-style "Hide chart
          controls" toggle). */}
      <div
        className={cn(
          'flex shrink-0 items-center gap-0 overflow-x-auto scrollbar-none bg-background/50',
          chromeCollapsed && 'hidden',
        )}
        style={{ boxShadow: '0 1px 0 0 hsl(var(--border) / 0.4)' }}
      >
        {visibleTimeframes.map(t => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTimeframe(t.key)}
            className={cn(
              'relative min-h-9 shrink-0 px-3 font-mono text-[11px] font-semibold uppercase tabular-nums tracking-wide transition-colors',
              timeframe === t.key
                ? 'text-foreground after:absolute after:inset-x-2.5 after:bottom-0 after:h-[2px] after:rounded-full after:bg-primary'
                : 'text-muted-foreground/70 hover:text-foreground',
            )}
            aria-pressed={timeframe === t.key}
          >
            {t.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setTfSheet(true)}
          className="relative min-h-9 shrink-0 px-2 text-muted-foreground/70 hover:text-foreground"
          aria-label="Choose timeframe"
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </button>
        <div className="ml-auto flex items-center gap-0.5 pr-1.5">
          {/* AI Insight — opens the chain-structure bias + observations
              inline. Credit-gated like the Explore sheet. Falls back to
              the futures expiry when a futures-only view is open (the
              options `expiry` prop is empty in that case, which used to
              hide the pill entirely — visible in the user's NIFTY 29 Dec
              FUT screenshot). */}
          {mode === 'live' && (expiry || futuresExpiry) && (
            <FnoChartAiInsight symbol={symbol} expiry={(kind === 'futures' ? (futuresExpiry ?? expiry) : expiry)!} />
          )}
          {/* Layout picker — always visible so the user can switch kind
              (futures <-> options) and chart layout from the toolbar.
              Earlier we gated it on `kind === 'options' && strike != null`
              which meant it vanished entirely on futures-only views. */}
          <IconBtn label="Indicators" onClick={() => setIndicatorsSheet(true)}>
            <span className="relative inline-flex">
              <LineChartIcon className="h-3.5 w-3.5" />
              {activeIndicators.length > 0 && (
                <span className="pointer-events-none absolute -right-1 -top-1 flex h-3 min-w-[12px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-primary-foreground">
                  {activeIndicators.length}
                </span>
              )}
            </span>
          </IconBtn>
          {/* Drawings — reuses ChartDrawingTools (same catalog, undo/redo,
           *  magnet, lock, clear-all) that stock/crypto charts use. */}
          <div className="relative inline-flex">
            <ChartDrawingTools
              activeMode={drawingMode}
              onModeChange={setDrawingMode}
              drawings={drawings}
              onClearAll={clearAllDrawings}
              onUndo={undo}
              onRedo={redo}
              canUndo={canUndo}
              canRedo={canRedo}
            />
          </div>
          {/* Only while drawing: the magnet does nothing else, and the settings need the room on a phone. */}
          {(drawingMode !== 'none' || magnetMode) && (
            <IconBtn
              label={magnetMode ? 'Magnet on' : 'Magnet off'}
              onClick={() => setMagnetMode(m => !m)}
            >
              <MagnetIcon className={cn('h-3.5 w-3.5', magnetMode ? 'text-primary' : 'text-muted-foreground')} />
            </IconBtn>
          )}
          <IconBtn label="Chart settings" onClick={() => setSettingsSheet(true)}>
            <Settings2 className="h-3.5 w-3.5" />
          </IconBtn>
        </div>
      </div>

      {/* Chart — hero element. `min-h-0 flex-1` lets it absorb all free
          vertical space in the column. */}
      <div style={chartScope(chartPrefs)} className="relative min-h-[240px] flex-1 overflow-hidden bg-[hsl(var(--chart-bg))] max-md:mx-1 max-md:rounded-2xl">
        <button
          type="button"
          onClick={() => setChromeCollapsed(c => !c)}
          aria-label={chromeCollapsed ? 'Show chart controls' : 'Hide chart controls'}
          aria-expanded={!chromeCollapsed}
          className="absolute right-20 top-0 z-30 flex h-6 w-11 items-center justify-center rounded-b-xl bg-card text-muted-foreground"
        >
          {chromeCollapsed ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
        </button>
        {isMobile && hubHidden && (
          <button
            type="button"
            onClick={() => setHubHidden(false)}
            aria-label="Show order panel"
            className="absolute bottom-0 left-1/2 z-30 flex h-7 w-14 -translate-x-1/2 items-center justify-center rounded-t-xl bg-card text-foreground"
          >
            <ChevronUp className="h-4 w-4" />
          </button>
        )}
        {isLoading ? (
          <div className="flex h-full items-center justify-center text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : quote ? (
          <div className={cn('absolute inset-0 flex', dualLayout ? 'flex-col divide-y divide-border/50' : '')}>
            {/* Index / underlying panel */}
            {showIndexPanel && (
              <div className="relative min-h-0 flex-1 bg-background">
                <FnoTerminalChart
                  // Key by effective layout + symbol so the chart library is
                  // torn down and re-created cleanly whenever the user flips
                  // between modes. Without this the lightweight-charts instance
                  // held over from a prior mode keeps a stale container ref
                  // and the chart renders blank after a mode transition.
                  key={`index-${effectiveLayoutMode}-${kind === 'futures' ? (focusedContractId ?? symbol) : symbol}`}
                  mode="live"
                  // Underlying chart: just the index/futures symbol, no contract id.
                  symbol={kind === 'futures' ? (focusedContractId ?? symbol) : symbol}
                  exchange={inst.exchange === 'BSE' ? 'BSE' : inst.kind === 'commodity' ? 'MCX' : 'NSE'}
                  intervalMinutes={timeframe as never}
                  liveLtp={kind === 'futures' ? (contractLtp ?? null) : (quote.spot ?? null)}
                  yahooFallback={inst.kind === 'commodity' ? inst.underlyingYahoo : null}
                  scaleToIndianSpot={inst.kind === 'commodity' ? (contractLtp ?? quote.spot) : null}
                  onLatestBar={setLatestBar}
                  onSourceChange={setChartSource}
                  resolveHint={
                    kind === 'futures' && (futuresExpiry ?? expiry)
                      ? { symbol, kind: 'futures', expiry: futuresExpiry ?? expiry }
                      : undefined
                  }
                  indicators={activeIndicators}
                  drawingMode={drawingMode}
                  drawingModeRef={drawingModeRef}
                  drawings={drawings}
                  onAddDrawing={addDrawing}
                  onFinishDrawing={finishDrawing}
                  onRemoveDrawing={removeDrawing}
                  onUpdateDrawing={updateDrawing}
                  onCommitDragUndo={commitDragUndo}
                  magnetMode={magnetMode}
                  {...chartCommon}
                  {...(kind === 'futures' ? tradeOverlay : {})}
                  limitOrderLines={kind === 'futures' ? activeOrderLines : undefined}
                  onModifyLimit={modifyLimit}
                  onCancelLimit={cancelLimit}
                />
                <FnoTerminalOverlay
                  symbolLabel={kind === 'futures' ? symbolLabel : `${symbol} Spot`}
                  symbolParts={{
                    symbol,
                    expiry: kind === 'futures' ? fmtExpiry(futuresExpiry ?? expiry) : undefined,
                    kindLabel: kind === 'futures' ? 'Fut' : 'Spot',
                    onPickSymbol: () => setInstSheet(true),
                    onPickExpiry: kind === 'futures' ? () => setExpirySheet(true) : undefined,
                    onToggleKind: () => setKind(kind === 'futures' ? 'options' : 'futures'),
                  }}
                  timeframe={TIMEFRAMES.find(t => t.key === timeframe)?.label ?? `${timeframe}m`}
                  ltp={kind === 'futures' ? (contractLtp ?? latestBar?.close ?? null) : (quote.spot ?? null)}
                  changePct={kind === 'futures' ? (contractChangePct ?? change ?? null) : (change ?? null)}
                  changeAbs={
                    kind === 'futures' && contractChangePct != null && contractLtp != null
                      ? absChange(contractLtp, contractChangePct)
                      : null
                  }
                  volume={latestBar?.volume ?? null}
                  volumeUp={!latestBar || latestBar.close >= latestBar.open}
                  source={chartSource}
                  indicatorCount={activeIndicators.length}
                  onPickTimeframe={() => setTfSheet(true)}
                />
              </div>
            )}

            {/* Option panel — current CE or PE. */}
            {showOptionPanel && focusedContractId && expiry && strike != null && (
              <div className="relative min-h-0 flex-1 bg-background">
                <FnoTerminalChart
                  key={`option-${effectiveLayoutMode}-${focusedContractId}`}
                  mode="live"
                  symbol={focusedContractId}
                  exchange={inst.exchange === 'BSE' ? 'BSE' : inst.kind === 'commodity' ? 'MCX' : 'NSE'}
                  intervalMinutes={timeframe as never}
                  liveLtp={contractLtp ?? null}
                  yahooFallback={null}
                  scaleToIndianSpot={null}
                  resolveHint={{ symbol, kind: 'options', expiry, strike, side: ticketSide }}
                  indicators={activeIndicators}
                  drawingMode={drawingMode}
                  drawingModeRef={drawingModeRef}
                  drawings={drawings}
                  onAddDrawing={addDrawing}
                  onFinishDrawing={finishDrawing}
                  onRemoveDrawing={removeDrawing}
                  onUpdateDrawing={updateDrawing}
                  onCommitDragUndo={commitDragUndo}
                  magnetMode={magnetMode}
                  onLatestBar={setOptionBar}
                  {...chartCommon}
                  {...(kind === 'options' ? tradeOverlay : {})}
                  limitOrderLines={kind === 'options' ? activeOrderLines : undefined}
                  onModifyLimit={modifyLimit}
                  onCancelLimit={cancelLimit}
                />
                <FnoTerminalOverlay
                  symbolLabel={symbolLabel}
                  timeframe={TIMEFRAMES.find(t => t.key === timeframe)?.label ?? `${timeframe}m`}
                  ltp={contractLtp ?? null}
                  changePct={contractChangePct ?? null}
                  changeAbs={contractLtp != null ? absChange(contractLtp, contractChangePct) : null}
                  volume={optionBar?.volume ?? null}
                  volumeUp={!optionBar || optionBar.close >= optionBar.open}
                  source={null}
                />
              </div>
            )}

            {/* Paired option — the opposite side (CE↔PE) at the same strike/expiry. */}
            {showPairPanel && otherSideContractId && expiry && strike != null && (
              <div className="relative min-h-0 flex-1 bg-background">
                <FnoTerminalChart
                  key={`pair-${effectiveLayoutMode}-${otherSideContractId}`}
                  mode="live"
                  symbol={otherSideContractId}
                  exchange={inst.exchange === 'BSE' ? 'BSE' : inst.kind === 'commodity' ? 'MCX' : 'NSE'}
                  intervalMinutes={timeframe as never}
                  liveLtp={otherLtp}
                  yahooFallback={null}
                  scaleToIndianSpot={null}
                  resolveHint={{ symbol, kind: 'options', expiry, strike, side: otherSide }}
                  indicators={activeIndicators}
                  drawingMode={drawingMode}
                  drawingModeRef={drawingModeRef}
                  drawings={drawings}
                  onAddDrawing={addDrawing}
                  onFinishDrawing={finishDrawing}
                  onRemoveDrawing={removeDrawing}
                  onUpdateDrawing={updateDrawing}
                  onCommitDragUndo={commitDragUndo}
                  magnetMode={magnetMode}
                  {...chartCommon}
                />
                <FnoTerminalOverlay
                  symbolLabel={`${symbol} ${fmtExpiry(expiry)} ${strike} ${otherSide}`}
                  timeframe={TIMEFRAMES.find(t => t.key === timeframe)?.label ?? `${timeframe}m`}
                  ltp={otherLtp}
                  changePct={otherQuote?.changePct ?? null}
                  changeAbs={null}
                  volume={null}
                  source={null}
                />
              </div>
            )}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center p-4 text-center text-sm text-muted-foreground">
            Live feed not ready yet.
          </div>
        )}
      </div>

      {/* Chart toolbar: clock + Fut/Opt + Positions + Search. One thin row
          with minimal chrome — no pills, no icons bigger than 14 px. */}
      {!(isMobile && hubHidden) && <FnoTerminalChartToolbar
        clock={clockLabel}
        marketOpen={!!quote?.marketOpen}
        onPositions={() => setPositionsSheet(true)}
        onSearch={() => setInstSheet(true)}
        onLayout={() => setLayoutSheet(true)}
        onChain={() => setChainSheet(true)}
        mode={mode}
        onModeChange={onModeChange}
        inWatchlist={inWatchlist}
        onToggleWatchlist={watchItem ? () => { toggleWatch(watchItem); bumpWatch(x => x + 1); } : undefined}
      />}

    </>
  );

  const ticketPane = ticket && quote ? (
    <FnoTerminalTicket
      orderType={orderType}
      onOrderTypeChange={setOrderType}
      limit={limit}
      onLimitChange={setLimit}
      title={hubTitle}
      onBack={() => { if (window.history.state?.idx > 0) navigate(-1); else navigate(inst.kind === 'commodity' ? '/mcx' : '/fno'); }}
      onOpenPositions={() => setPositionsSheet(true)}
      onMoreOrders={() => setMoreTicket({ kind: ticket.kind, optionType: ticket.optionType, strike: ticket.strike, expiry: ticket.expiry, side: 'buy', type: 'bracket' })}
      ticket={ticket}
      quote={quote}
      symbolLabel={symbolLabel}
      liveLtp={contractLtp}
      onFilled={() => setPositionsSheet(true)}
      // On desktop the ticket lives in the right rail; it renders a stacked
      // layout with the full expiry/strike controls inside. On mobile it
      // stays as the compact bottom strip.
      layout={isMobile ? 'bottom' : 'rail'}
      ticketSide={ticketSide}
      onTicketSideChange={setTicketSide}
      kind={kind}
      onKindChange={setKind}
      strike={strike}
      onOpenExpiry={() => setExpirySheet(true)}
      onOpenStrike={() => setStrikeSheet(true)}
      expiryLabel={
        (kind === 'futures' ? (futuresExpiry ?? expiry) : expiry)
          ? fmtExpiry(kind === 'futures' ? (futuresExpiry ?? expiry) : expiry)
          : '—'
      }
    />
  ) : null;

  return (
    <main
      className={cn(
        'fno-terminal relative flex w-full max-w-full flex-col overflow-x-hidden bg-background text-foreground safe-area-top',
        // Phones get exactly one screen; short screens can still scroll.
        isMobile ? 'h-[100dvh] overflow-y-auto overscroll-contain' : 'min-h-[100dvh]',
      )}
      style={rootStyle}
    >
      {/* Top strip — desktop only. On mobile the chart overlay owns the
          symbol/expiry/kind picker and the footer strip carries LIVE/REPLAY,
          so a dedicated header bar would just duplicate chrome and steal
          vertical pixels from the chart. */}
      {!isMobile && (
        <header
          className="sticky top-0 z-30 shrink-0 bg-background/60 px-3 py-2 backdrop-blur-xl backdrop-saturate-150"
          style={{ boxShadow: '0 1px 0 0 hsl(var(--border) / 0.4)' }}
        >
          <div className="mx-auto flex max-w-[1600px] items-center gap-2">
            <button
              type="button"
              onClick={() => setInstSheet(true)}
              aria-label={`Change instrument (currently ${symbol})`}
              className="flex min-h-10 min-w-0 items-center gap-2 rounded-2xl border border-white/5 bg-card/60 px-3.5 text-left shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)] transition-colors active:bg-card/80"
            >
              <span className="min-w-0 truncate text-[13.5px] font-semibold tracking-tight">
                {kind === 'futures'
                  ? `${symbol} ${fmtExpiry(futuresExpiry ?? expiry)} FUT`
                  : symbol}
              </span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </button>
            {quote && mode === 'live' && (
              <span className="hidden min-w-0 items-baseline gap-2 text-[11px] text-muted-foreground md:flex">
                <span className="uppercase tracking-wider text-muted-foreground/60">Spot</span>
                <span className="font-mono text-[13px] tabular-nums text-foreground">{quote.spot.toFixed(2)}</span>
                {change != null && (
                  <span className={cn('font-mono text-[11px] tabular-nums', change >= 0 ? 'text-gain' : 'text-loss')}>
                    {change >= 0 ? '+' : ''}{change.toFixed(2)}%
                  </span>
                )}
              </span>
            )}
            <div className="ml-auto flex items-center gap-2">
              <ModePill mode={mode} onChange={onModeChange} />
            </div>
          </div>
        </header>
      )}

      {mode === 'replay' ? (
        <div className="min-h-0 flex-1">{replayChildren}</div>
      ) : (
        <div className="min-h-0 flex-1">
          {/* Responsive: single column on mobile, two columns on md+ with a
              fixed ~380 px right rail for the order ticket. The chart and
              toolbar live in the left column; the ticket fills the full
              rail height so there is no empty bottom space. */}
          <div className="mx-auto grid h-full min-h-0 w-full max-w-[1600px] grid-cols-[minmax(0,1fr)] grid-rows-[1fr_auto] md:grid-cols-[minmax(0,1fr)_380px] md:grid-rows-[1fr]">
            <div className="flex min-h-0 flex-col md:border-r md:border-border/60">
              {chartPane}
            </div>
            {/* Order ticket. Pinned bottom on mobile (part of the normal flow,
                the chart above expands). On desktop it's a sticky right rail
                that fills the full viewport height of the terminal. */}
            <aside className={cn(isMobile && hubHidden && 'hidden', 'w-full min-w-0 flex-col overflow-x-hidden bg-background md:min-h-0 md:overflow-y-auto', !(isMobile && hubHidden) && 'flex')}>
              {ticketPane}
            </aside>
          </div>
        </div>
      )}

      {/* Instrument picker */}
      <Sheet open={instSheet} onOpenChange={o => { setInstSheet(o); if (!o) setInstSearch(''); }}>
        <SheetContent side="bottom" className="z-[200] max-h-[85dvh] rounded-t-2xl border-t border-border/60 px-0">
          <SheetHeader className="px-5 pb-2"><SheetTitle>{pickerLabel ?? 'Search instruments'}</SheetTitle></SheetHeader>
          <div className="px-4 pb-2">
            <label className="flex min-h-11 items-center gap-2 rounded-md border border-border/60 bg-card px-3">
              <SearchIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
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
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </label>
          </div>
          <div className="max-h-[65dvh] overflow-y-auto px-3 pb-6">
            {(() => {
              // Search the UNFILTERED list so NIFTY / BANKNIFTY / SENSEX
              // show up on the commodity page and MCX commodities show
              // up on the index page. Token-split the query so multi-word
              // searches like "nifty 50" or "nifty bank" still hit.
              const pool = searchInstruments ?? instruments;
              const raw = instSearch.trim().toLowerCase();
              const tokens = raw.split(/\s+/).filter(Boolean);

              // Contract shorthand matcher. Produces up to TWO result cards
              // so the user can pick either side with one tap:
              //   "<SYMBOL> <STRIKE> <CE|PE>" / "<SYMBOL> <STRIKE>CE"
              //     → single card for that explicit side.
              //   "<SYMBOL> <STRIKE>" (no side)
              //     → two cards (CE + PE) for the same strike, so MCX
              //       and NSE searches surface both legs at once —
              //       matches the user's "search both CE and PE with
              //       strike prices" ask.
              const contractMatches = (() => {
                if (tokens.length < 2) return [] as Array<{ inst: typeof pool[number]; strike: number; side: 'CE' | 'PE' }>;
                const sideFromTok = (t: string | undefined): 'CE' | 'PE' | null => {
                  if (!t) return null;
                  if (t === 'ce' || t === 'call' || t === 'c') return 'CE';
                  if (t === 'pe' || t === 'put' || t === 'p') return 'PE';
                  return null;
                };
                const sideFromSuffix = (t: string): { strike: number; side: 'CE' | 'PE' } | null => {
                  const m = /^(\d{2,6})(ce|pe|c|p|call|put)$/.exec(t);
                  if (!m) return null;
                  const n = Number(m[1]);
                  const s = sideFromTok(m[2]);
                  return s ? { strike: n, side: s } : null;
                };
                const last = tokens[tokens.length - 1];
                const prev = tokens[tokens.length - 2];
                let symbolTokens: string[];
                let strike: number;
                let sides: Array<'CE' | 'PE'>;
                const suffix = sideFromSuffix(last);
                if (suffix) {
                  symbolTokens = tokens.slice(0, -1);
                  strike = suffix.strike;
                  sides = [suffix.side];
                } else {
                  const sideTok = sideFromTok(last);
                  if (sideTok) {
                    const parsedStrike = /^\d{2,6}$/.test(prev) ? Number(prev) : null;
                    if (parsedStrike == null) return [];
                    symbolTokens = tokens.slice(0, -2);
                    strike = parsedStrike;
                    sides = [sideTok];
                  } else {
                    // No side token: last must itself be a strike → show
                    // both CE and PE for it.
                    const parsedStrike = /^\d{2,6}$/.test(last) ? Number(last) : null;
                    if (parsedStrike == null) return [];
                    symbolTokens = tokens.slice(0, -1);
                    strike = parsedStrike;
                    sides = ['CE', 'PE'];
                  }
                }
                if (!symbolTokens.length) return [];
                const match = pool.find(i => {
                  const hay = `${i.symbol} ${i.name}`.toLowerCase();
                  return symbolTokens.every(t => hay.includes(t));
                }) ?? pool.find(i => i.symbol.toLowerCase() === symbolTokens[0]);
                if (!match) return [];
                const step = match.strikeStep || 50;
                const snapped = Math.round(strike / step) * step;
                return sides.map(side => ({ inst: match, strike: snapped, side }));
              })();

              const filtered = tokens.length === 0
                ? pool
                : pool.filter(i => {
                    const hay = `${i.symbol} ${i.name}`.toLowerCase();
                    return tokens.every(t => hay.includes(t));
                  });

              const results = [];
              for (const cm of contractMatches) {
                const { inst: ci, strike: cs, side: cside } = cm;
                results.push(
                  <button
                    key={`__ctr_${ci.symbol}_${cs}_${cside}`}
                    type="button"
                    onClick={() => {
                      // Land on the chain view with the contract pre-picked.
                      const sp = new URLSearchParams();
                      sp.set('symbol', ci.symbol);
                      sp.set('tab', 'chain');
                      sp.set('kind', 'options');
                      sp.set('strike', String(cs));
                      sp.set('side', cside);
                      const base = ci.exchange === 'MCX' ? '/mcx' : '/fno';
                      navigate(`${base}?${sp.toString()}`);
                      setInstSheet(false);
                      setInstSearch('');
                    }}
                    className="mb-2 flex w-full items-center justify-between gap-3 rounded-md border border-primary/40 bg-primary/5 px-3 py-3 text-left"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {ci.symbol} <span className="font-mono">{cs}</span> {cside}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        Open {ci.name} chain at {cside === 'CE' ? 'Call' : 'Put'} ₹{cs.toLocaleString('en-IN')}
                      </p>
                    </div>
                    <span className={cn('shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold', cside === 'CE' ? 'bg-gain/15 text-gain' : 'bg-loss/15 text-loss')}>{cside}</span>
                  </button>
                );
              }
              if (!filtered.length && !contractMatches.length) {
                return (
                  <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                    No match for "{instSearch}". Try NIFTY, BANKNIFTY, GOLD, SILVER, or <span className="font-mono">NIFTY 25700 CE</span>…
                  </p>
                );
              }
              // When the user picks a bare underlying (NIFTY, GOLD …)
              // and the instrument shares the current symbol's quote,
              // open the contract sheet for its nearest-expiry FUT so
              // the user sees Buy/Sell/Depth/View Chart right away —
              // matching the user's expectation from the Explore hub.
              // If it's a cross-symbol pick we still have to navigate
              // (we don't have the other symbol's quote loaded).
              const pickFromSearch = (i: typeof filtered[number]) => {
                setInstSheet(false);
                setInstSearch('');
                if (onInspect && quote && i.symbol === symbol && quote.futuresExpiries?.length) {
                  const nearest = liveFutures.board?.[0] ?? null;
                  if (nearest) {
                    const contract = futureContractHelper(symbol, nearest);
                    if (contract) { onInspect(contract); return; }
                  }
                }
                onSymbolChange(i.symbol);
              };
              results.push(...filtered.map(i => {
                const active = i.symbol === symbol;
                return (
                  <button
                    key={i.symbol}
                    type="button"
                    onClick={() => pickFromSearch(i)}
                    className={cn(
                      'flex w-full items-center justify-between gap-3 rounded-md px-3 py-3 text-left',
                      active ? 'bg-primary/10 text-primary' : 'hover:bg-card',
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{i.symbol}</p>
                      <p className="truncate text-[11px] text-muted-foreground">{i.name}</p>
                    </div>
                    <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                      {i.kind === 'commodity' ? 'MCX' : i.kind === 'index' ? 'IDX' : 'EQ'}
                    </span>
                  </button>
                );
              }));
              return results;
            })()}
          </div>
        </SheetContent>
      </Sheet>

      {/* Expiry + contract-kind picker */}
      <Sheet open={expirySheet} onOpenChange={setExpirySheet}>
        <SheetContent side="bottom" className="z-[200] rounded-t-2xl border-t border-border/60 px-0">
          <SheetHeader className="px-5 pb-2"><SheetTitle>Select Contract</SheetTitle></SheetHeader>
          <div className="max-h-[70dvh] overflow-y-auto px-3 pb-6">
            {(() => {
              const futExpiries = Array.from(new Set((liveFutures.board ?? []).map(f => f.expiry))).sort();
              const chainOptExpiries = (quote?.expiries ?? []).slice().sort();
              const activeExp = kind === 'futures' ? (futuresExpiry ?? expiry) : expiry;

              const Section = ({ label, items, active }: { label: string; items: string[]; active: 'futures' | 'options' }) => (
                items.length ? (
                  <div className="mb-4">
                    <div className="px-3 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      {label}
                    </div>
                    {items.map(e => {
                      const selected = active === kind && e === activeExp;
                      const monthly = isMonthlyExpiry(inst, e);
                      return (
                        <button
                          key={`${active}-${e}`}
                          type="button"
                          onClick={() => {
                            if (active !== kind) setKind(active);
                            onExpiryChange(e);
                            setExpirySheet(false);
                          }}
                          className={cn(
                            'flex w-full items-center justify-between gap-3 rounded-md px-3 py-3 text-left',
                            selected ? 'bg-primary/10 text-primary' : 'hover:bg-card',
                          )}
                        >
                          <span className="font-mono text-sm font-semibold tabular-nums">{fmtExpiry(e)}</span>
                          <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                            {monthly ? 'Monthly' : 'Weekly'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : null
              );

              if (!futExpiries.length && !chainOptExpiries.length) {
                return <p className="px-3 py-6 text-center text-sm text-muted-foreground">No contracts available yet.</p>;
              }
              return (
                <>
                  <Section label="Futures" items={futExpiries} active="futures" />
                  <Section label="Options" items={chainOptExpiries} active="options" />
                </>
              );
            })()}
          </div>
        </SheetContent>
      </Sheet>

      {/* Strike picker */}
      <Sheet open={strikeSheet} onOpenChange={setStrikeSheet}>
        <SheetContent side="bottom" className="z-[200] max-h-[70dvh] rounded-t-2xl border-t border-border/60 px-0">
          <SheetHeader className="px-5 pb-2"><SheetTitle>Select Strike</SheetTitle></SheetHeader>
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
                    onClick={() => { setStrike(k); setStrikeSheet(false); }}
                    className={cn(
                      'flex min-h-11 items-center justify-center rounded-md border font-mono text-sm font-bold tabular-nums transition-colors',
                      selected
                        ? 'border-primary/50 bg-primary/10 text-primary'
                        : isAtm
                        ? 'border-primary/30 bg-card text-foreground'
                        : 'border-border/60 bg-card text-foreground',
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

      {/* Positions bottom sheet — opens over the chart on tap. On mobile it
          takes 65 % of the screen; on desktop it caps at 70 % so the chart
          still shows above. Dismiss on swipe-down / outside tap / X. */}
      <Sheet open={positionsSheet} onOpenChange={setPositionsSheet}>
        <SheetContent side="bottom" className="z-[200] mx-auto flex max-h-[80dvh] w-full max-w-2xl flex-col gap-0 rounded-t-3xl border-x border-border/60 p-0">
          <SheetHeader className="px-5 pb-3 pt-5 text-left"><SheetTitle>Positions</SheetTitle></SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-[calc(var(--app-safe-area-inset-bottom)+16px)]">
            <FnoPositions />
          </div>
        </SheetContent>
      </Sheet>

      <FnoTradeSheet ticket={moreTicket} quote={quote} onClose={() => setMoreTicket(null)} />

      {/* Chart layout picker — ZeroStake-equivalent sheet with 4 modes.
          Picking a mode dismisses the sheet; selection is persisted to
          localStorage per the device-local chart-UI rule.

          If the user is in futures view and picks an option-involving mode
          (option / index-option / option-option), auto-switch kind to
          'options' so the downstream focusedContractId and effectiveLayoutMode
          actually resolve — otherwise effectiveLayoutMode collapses back to
          'index' and the second chart never appears. */}
      <FnoChartLayoutSheet
        open={layoutSheet}
        onOpenChange={setLayoutSheet}
        mode={chartLayoutMode}
        onModeChange={next => {
          const needsOption = next === 'option' || next === 'index-option' || next === 'option-option';
          if (needsOption && kind !== 'options') setKind('options');
          setChartLayoutMode(next);
        }}
        indexLabel={indexCardLabel}
        optionLabel={optionCardLabel}
        otherOptionLabel={otherOptionCardLabel}
      />
      <FnoChainSheet
        open={chainSheet}
        onOpenChange={setChainSheet}
        rows={liveChain.rows}
        analytics={liveChain.analytics}
        spot={liveChain.spot ?? quote?.spot ?? 0}
        change={change ?? null}
        changePoints={quote?.prevClose ? (liveChain.spot ?? quote.spot) - quote.prevClose : null}
        iv={quote?.iv ?? null}
        oiMultiplier={inst.exchange === 'MCX' ? 1 : quote?.lotSizesByExpiry?.[expiry] ?? quote?.lotSize ?? inst.lotSize}
        source={liveChain.source}
        sourceMessage={liveChain.message}
        loading={liveChain.loading}
        symbol={symbol}
        expiry={expiry}
        onChangeExpiry={() => setExpirySheet(true)}
        onPick={(type, strikeNext) => {
          if (kind !== 'options') setKind('options');
          setStrike(strikeNext);
          setTicketSide(type as 'CE' | 'PE');
        }}
      />
      <FnoTimeframeSheet
        open={tfSheet}
        onOpenChange={setTfSheet}
        timeframes={TIMEFRAMES}
        active={timeframe}
        favourites={tfFavs}
        onPick={next => setTimeframe(next as TimeframeMinutes)}
        onToggleFav={toggleTfFav}
      />
      <ChartSettingsSheet open={settingsSheet} onClose={() => setSettingsSheet(false)} />
      <IndicatorManagerModal
        open={indicatorsSheet}
        onClose={() => setIndicatorsSheet(false)}
        indicators={activeIndicators}
        favorites={indicatorFavs}
        recent={indicatorRecents}
        onAdd={addIndicator}
        onUpdateParams={updateIndicatorParams}
        onToggleFavorite={toggleIndicatorFavorite}
        onToggle={toggleIndicator}
        onRemove={removeIndicator}
        templates={templates}
        onSaveTemplate={saveTemplate}
        onApplyTemplate={applyTemplate}
        onDeleteTemplate={deleteTemplate}
      />
    </main>
  );
}

function IconBtn({ children, label, onClick, disabled }: { children: React.ReactNode; label: string; onClick?: () => void; disabled?: boolean }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      className="min-h-9 min-w-9 rounded-full text-muted-foreground/80 hover:bg-card/70 hover:text-foreground"
      aria-label={label}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </Button>
  );
}

/** iOS-style segmented control. The active pill floats inside a glass track
 *  with its own soft shadow so the state reads at a glance without a loud
 *  colour fill on the track itself. */
function ModePill({ mode, onChange }: { mode: TerminalMode; onChange: (m: TerminalMode) => void }) {
  return (
    <div className="flex shrink-0 rounded-full border border-white/5 bg-card/60 p-0.5 shadow-[0_1px_0_0_hsl(var(--foreground)/0.04)_inset,0_1px_2px_0_rgba(0,0,0,0.3)]">
      {(['live', 'replay'] as const).map(m => (
        <button
          key={m}
          type="button"
          onClick={() => onChange(m)}
          className={cn(
            'min-h-8 min-w-14 rounded-full px-3 text-[11px] font-bold uppercase tracking-wider transition-all',
            mode === m
              ? m === 'live'
                ? 'bg-gain/20 text-gain shadow-[0_1px_3px_0_rgba(0,0,0,0.25)]'
                : 'bg-primary/20 text-primary shadow-[0_1px_3px_0_rgba(0,0,0,0.25)]'
              : 'text-muted-foreground/70 hover:text-foreground',
          )}
          aria-pressed={mode === m}
        >
          {m}
        </button>
      ))}
    </div>
  );
}
