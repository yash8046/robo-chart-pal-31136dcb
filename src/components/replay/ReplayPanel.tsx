// Replay mode of the single F&O screen (also mounted by Charts F&O mode). Real past sessions
// replay the underlying's completed candles; futures/option bars come from the shared model
// with live contract specs, so the same OptionChainTable serves live and replay.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ChevronDown, Loader2, Pause, Play, RotateCcw, SkipBack, SkipForward, Minus, Plus, Trash2, History, ClipboardList, CandlestickChart, GitBranch, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { promptAuth } from '@/lib/guestMode';
import { AppSelect } from '@/components/ui/app-select';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import ReplayChart, { type ChartFill, type ChartPosition } from '@/components/replay/ReplayChart';
import ReplayPositions, { replayMoney, replayTime } from '@/components/replay/ReplayPositions';
import OptionChainTable from '@/components/fno/OptionChainTable';
import '@/components/replay/replay.css';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscription } from '@/hooks/useSubscription';
import { useIsMobile } from '@/hooks/use-mobile';
import { replayInstrumentOptions, useFnoRuntimeConfig } from '@/lib/fno/config';
import { registerOfflineReplay } from '@/lib/replay/offline';
import { appendLocalReplayAction, clampReplayCursor, readLocalReplay, writeLocalReplay, removeLocalReplay, localReplayDays, localReplaySummary, type LocalReplayRecord } from '@/lib/replay/local';
import { applyReplayOverrides, readReplayOverrides, type ReplayOverrides } from '@/lib/replay/settings';
import { cacheReplayDataset, dedupeSessions, loadReplayDataset, replayRequest, ReplayUnavailableError, type ReplayCatalog, type ReplayDatasetSource, type ReplaySavedSession } from '@/lib/replay/repository';
import { exactReplayBar, rebuildReplayLedger, ReplayClock, replayStatistics, replayTimeline, replayUnrealized, visibleReplayBars, REPLAY_SPEEDS, REPLAY_TIMEFRAMES } from '../../../supabase/functions/_shared/replay/engine';
import { historicalDatasetId, parseReplayDatasetId, fmtReplayExpiry, replayContractLabel, replayMarket, replayStartCursor } from '../../../supabase/functions/_shared/replay/historical';
import { completedReplayDate } from '../../../supabase/functions/_shared/replay/calendar';
import { chainForStrikes } from '../../../supabase/functions/_shared/options/chain';
import { findInstrument } from '../../../supabase/functions/_shared/options/instruments';
import type { ReplayAction, ReplayCapabilities, ReplayContract, ReplayDataset, ReplayPosition, ReplaySession } from '../../../supabase/functions/_shared/replay/types';

type Kind = 'futures' | 'options';
const timeframeLabel = (seconds: number) => seconds === 86400 ? '1D' : seconds === 3600 ? '1H' : `${seconds / 60}m`;
const dayLabel = (date: string) => new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
const ymdOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const wholeRupees = (value: number) => `₹${Math.round(value).toLocaleString('en-IN')}`;
const DEFAULT_CAPS: ReplayCapabilities = { maxSpeed: 1, plan: 'starter', advanced: false };

interface Props {
  symbol: string;
  onSymbolChange: (symbol: string) => void;
  initialKind?: Kind;
  /** Saved session to open once (old /fno/futures?session= links). */
  initialSessionId?: string | null;
}

const REPLAY_WHITELIST = new Set(['NIFTY', 'BANKNIFTY', 'SENSEX']);

export default function ReplayPanel({ symbol, onSymbolChange, initialKind = 'futures', initialSessionId = null }: Props) {
  const { user } = useAuth();
  const { plan } = useSubscription();
  const isMobile = useIsMobile();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [belowChart, setBelowChart] = useState(false);
  const { instruments } = useFnoRuntimeConfig();

  // Replay runs only on the 3 indices with reliable backfilled minute history
  // (NIFTY / BANKNIFTY / SENSEX — ZeroStake parity). If the user lands here
  // with another symbol (e.g. navigated from a stock F&O detail page),
  // auto-redirect to NIFTY so the panel always has usable data.
  useEffect(() => {
    if (!REPLAY_WHITELIST.has(symbol)) onSymbolChange('NIFTY');
  }, [symbol, onSymbolChange]);
  const [catalog, setCatalog] = useState<ReplayCatalog | null>(null);
  const [dataset, setDataset] = useState<ReplayDataset | null>(null);
  const [previousDataset, setPreviousDataset] = useState<ReplayDataset | null>(null);
  const [session, setSession] = useState<ReplaySession | null>(null);
  const [actions, setActions] = useState<ReplayAction[]>([]);
  const [initialCash, setInitialCash] = useState(0);
  const actionsRef = useRef<ReplayAction[]>([]);
  const local = useRef<LocalReplayRecord | null>(null);
  const localOwner = useRef<string | null>(null);
  const [caps, setCaps] = useState<ReplayCapabilities>(DEFAULT_CAPS);
  const [kind, setKind] = useState<Kind>(initialKind);
  // One-time "Replay Mode" chooser (Futures / Options), then prompt for a date. Skipped when resuming a link.
  const [showIntro, setShowIntro] = useState(!initialSessionId);
  const [contractId, setContractId] = useState('');
  const [cursor, setCursor] = useState(0);
  const [timeframe, setTimeframe] = useState(60);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [lots, setLots] = useState(1);
  const [positionsOpen, setPositionsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState('');
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState('');
  // Settings live under Tools → Custom Margin now (persisted to localStorage
  // from there). Re-read on focus so changes made in Tools apply without a
  // page reload.
  const [overrides, setOverrides] = useState<ReplayOverrides>(() => readReplayOverrides());
  useEffect(() => {
    const refresh = () => setOverrides(readReplayOverrides());
    window.addEventListener('focus', refresh);
    window.addEventListener('replay-overrides-changed', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('replay-overrides-changed', refresh);
    };
  }, []);
  const clock = useRef<ReplayClock | null>(null);
  const op = useRef(0);
  const requestBusy = useRef(false);
  const sessionRef = useRef<ReplaySession | null>(null);
  const catalogRef = useRef<ReplayCatalog | null>(null);
  catalogRef.current = catalog;
  const pendingResume = useRef<string | null>(initialSessionId);
  sessionRef.current = session;
  actionsRef.current = actions;
  local.current = session ? { v: 1, actions, initialCash, cursor, speed, timeframe, contractId, sessionId: session.id } : null;
  const persist = () => { if (user && localOwner.current === user.id && dataset && local.current) writeLocalReplay(user.id, dataset.id, local.current); };
  const saveDevice = () => { persist(); };

  const timeline = useMemo(() => dataset ? replayTimeline(dataset) : [], [dataset]);
  const contract = dataset?.contracts.find(item => item.id === contractId);
  const safeCursor = clampReplayCursor(cursor, timeline.length);
  const timestamp = timeline[safeCursor] ?? 0;
  const bar = contract ? exactReplayBar(contract, timestamp) : undefined;
  const sessionId = session?.id;
  // Apply the user's brokerage + margin preferences to the dataset before every
  // ledger evaluation — the shipped dataset stays untouched on disk, only the
  // in-memory copy picks up the override. All existing actions replay against
  // the tuned fee/margin because applyReplayAction reads execution each call.
  const tunedDataset = useMemo(() => dataset ? applyReplayOverrides(dataset, overrides) : null, [dataset, overrides]);
  const ledger = useMemo(() => sessionId && tunedDataset ? rebuildReplayLedger(initialCash, actions, tunedDataset, safeCursor) : null, [sessionId, tunedDataset, actions, initialCash, safeCursor]);
  const stats = useMemo(() => ledger ? replayStatistics(ledger) : null, [ledger]);
  const days = useMemo(() => catalog?.days ?? [], [catalog]);
  const samples = catalog?.samples ?? [];
  useEffect(() => { if (dataset && session) return registerOfflineReplay(); }, [dataset?.id, session?.id]);
  useEffect(() => {
    setPreviousDataset(null);
    if (!user || !dataset || dataset.synthetic) return;
    const prior = days.filter(d => d.stored && !d.synthetic && d.trading_date < dataset.date).sort((a, b) => b.trading_date.localeCompare(a.trading_date))[0];
    if (!prior) return;
    let cancelled = false;
    void loadReplayDataset(user.id, prior.id).then(data => { if (!cancelled) setPreviousDataset(data); }).catch(() => { /* Optional context remains absent on unavailable history. */ });
    return () => { cancelled = true; };
  }, [user?.id, dataset?.id, days]);
  const contextBars = useMemo(() => {
    const prior = previousDataset?.contracts.find(c => c.id === contractId);
    if (!prior || !previousDataset) return [];
    return visibleReplayBars(prior, prior.bars.at(-1)?.time ?? 0, timeframe, previousDataset.intervalSeconds).slice(-80);
  }, [previousDataset, contractId, timeframe]);

  useEffect(() => {
    const next = new ReplayClock(timeline, cursor, index => { if (local.current) local.current.cursor = index; setCursor(index); if (index >= timeline.length - 1) { setPlaying(false); saveDevice(); } });
    clock.current = next;
    return () => { next.dispose(); if (clock.current === next) clock.current = null; };
    // One clock per dataset, not per candle or control render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeline]);
  // Keep the cursor inside the current timeline when the dataset changes (stale saved cursor, shorter day).
  useEffect(() => { if (timeline.length) setCursor(c => Math.min(Math.max(0, c), timeline.length - 1)); }, [timeline.length]);
  useEffect(() => { if (speed > caps.maxSpeed) { clock.current?.pause(); setPlaying(false); setSpeed(caps.maxSpeed); } }, [caps.maxSpeed, speed]);
  useEffect(() => {
    const stop = () => { if (document.hidden) { clock.current?.pause(); setPlaying(false); saveDevice(); } };
    document.addEventListener('visibilitychange', stop);
    return () => document.removeEventListener('visibilitychange', stop);
  }, []);
  const pause = () => { clock.current?.pause(); setPlaying(false); };

  useEffect(() => {
    const save = () => persist();
    const timer = window.setInterval(save, 5000);
    window.addEventListener('pagehide', save);
    return () => { clearInterval(timer); window.removeEventListener('pagehide', save); };
    // Save the matching owner/day before switching; never upload replay activity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, dataset?.id, session?.id]);

  const defaultContract = (data: ReplayDataset, wanted: Kind, at: number): ReplayContract | undefined => {
    if (wanted === 'futures') return data.contracts.find(item => item.kind === 'futures') ?? data.contracts[0];
    const options = data.contracts.filter(item => item.kind === 'options');
    const expiry = options[0]?.expiry;
    const spot = data.underlyingReference[at]?.close ?? data.underlyingReference[0]?.close ?? 0;
    const calls = options.filter(item => item.expiry === expiry && item.optionType === 'CE');
    return calls.reduce<ReplayContract | undefined>((best, item) => !best || Math.abs(Number(item.strike) - spot) < Math.abs(Number(best.strike) - spot) ? item : best, undefined) ?? data.contracts[0];
  };

  const applySession = (data: ReplayDataset, saved: ReplaySession, nextCaps: ReplayCapabilities) => {
    localOwner.current = user?.id ?? null;
    const cached = user ? readLocalReplay(user.id, data) : null;
    const restored = cached;
    const currentActions = restored?.actions ?? saved.state.actions;
    const cash = restored?.initialCash ?? Number(saved.initial_cash);
    setActions(currentActions); actionsRef.current = currentActions; setInitialCash(cash);
    const activeSession = { ...saved, id: restored?.sessionId ?? saved.id };
    setDataset(data); setSession(activeSession); sessionRef.current = activeSession; setCaps(nextCaps);
    const savedContract = data.contracts.find(item => item.id === (restored?.contractId ?? saved.contract_id));
    setContractId(savedContract?.id ?? defaultContract(data, kind, saved.cursor)?.id ?? '');
    if (savedContract) setKind(savedContract.kind);
    // Clamp the restored cursor to the loaded dataset; the [timeline] effect rebuilds the clock at this index.
    setCursor(clampReplayCursor(restored?.cursor ?? saved.cursor, replayTimeline(data).length));
    const nextCursor = clampReplayCursor(restored?.cursor ?? saved.cursor, replayTimeline(data).length);
    const nextContract = savedContract?.id ?? defaultContract(data, kind, nextCursor)?.id ?? '';
    const record: LocalReplayRecord = { v: 1, actions: currentActions, initialCash: cash, cursor: nextCursor, speed: Math.min(restored?.speed ?? Number(saved.speed), nextCaps.maxSpeed), timeframe: restored?.timeframe ?? saved.timeframe, contractId: nextContract, sessionId: activeSession.id };
    local.current = record;
    if (user) writeLocalReplay(user.id, data.id, record);
    setSpeed(record.speed); setTimeframe(record.timeframe);
  };

  const resumeSession = useCallback(async (id: string) => {
    if (!user || requestBusy.current) return;
    const token = ++op.current;
    pause(); persist(); setDataset(null); requestBusy.current = true; setBusy(true); setError(''); setUnavailable('');
    try {
      const result = await replayRequest<{ session: ReplaySession; capabilities: ReplayCapabilities } & ReplayDatasetSource>({ action: 'resume', sessionId: id });
      if (token !== op.current) return;
      const data = cacheReplayDataset(user.id, result);
      applySession(data, result.session, result.capabilities);
    } catch (e) { if (token === op.current) setError(e instanceof Error ? e.message : 'Saved session unavailable.'); }
    finally { requestBusy.current = false; setBusy(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, kind]);

  /** Opens a day: resumes the saved session for it when one exists, otherwise starts after the warm-up block. */
  const openDay = useCallback(async (datasetId: string, saved: ReplaySavedSession[]) => {
    if (!user) return;
    const existing = dedupeSessions(saved.filter(item => item.dataset_id === datasetId && !item.retired))[0];
    const token = ++op.current;
    pause(); persist(); setLoading(true); setError(''); setUnavailable(''); setDataset(null); setSession(null); sessionRef.current = null;
    try {
      const data = await loadReplayDataset(user.id, datasetId);
      if (token !== op.current) return;
      const cached = readLocalReplay(user.id, data);
      if (cached) {
        applySession(data, { id: cached.sessionId, dataset_id: data.id, contract_id: cached.contractId, cursor: cached.cursor, speed: cached.speed, timeframe: cached.timeframe, initial_cash: cached.initialCash, version: 0, state: rebuildReplayLedger(cached.initialCash, cached.actions, data, cached.cursor) }, catalogRef.current?.capabilities ?? caps);
      } else if (existing) {
        const result = await replayRequest<{ session: ReplaySession; capabilities: ReplayCapabilities }>({ action: 'resume', sessionId: existing.id });
        if (token !== op.current) return;
        applySession(data, result.session, result.capabilities);
      } else {
        const start = replayStartCursor(replayTimeline(data).length);
        const selected = defaultContract(data, kind, start);
        if (!selected) throw new Error('No replay contracts available.');
        const cash = catalogRef.current?.initialCash;
        if (!cash || cash <= 0) throw new Error('Practice starting cash is unavailable. Retry account setup.');
        applySession(data, { id: crypto.randomUUID(), dataset_id: data.id, contract_id: selected.id, cursor: start, speed: 1, timeframe: data.intervalSeconds, initial_cash: cash, version: 0, state: rebuildReplayLedger(cash, [], data, start) }, catalogRef.current?.capabilities ?? caps);
      }
    } catch (e) {
      if (token !== op.current) return;
      if (e instanceof ReplayUnavailableError) setUnavailable(e.message); else setError(e instanceof Error ? e.message : 'Replay day unavailable.');
    } finally { if (token === op.current) setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, kind]);

  const refreshCatalog = useCallback(async () => {
    if (!user) return;
    if (localOwner.current !== user.id) { setDataset(null); setSession(null); local.current = null; }
    const token = ++op.current;
    setLoading(true); setError(''); setUnavailable('');
    try {
      const result = await replayRequest<ReplayCatalog>({ action: 'catalog', symbol });
      if (token !== op.current) return;
      catalogRef.current = result; setCatalog(result); setCaps(result.capabilities);
      const resumeId = pendingResume.current;
      pendingResume.current = null;
      setLoading(false);
      if (resumeId) { await resumeSession(resumeId); return; }
      // Most recent saved real day first, then the latest fetchable day; samples only as fallback.
      const first = result.days.find(day => day.stored) ?? result.days[0] ?? result.samples[0];
      if (first) await openDay(first.id, result.sessions);
      else { setDataset(null); setSession(null); }
    } catch (e) { if (token === op.current) { setError(e instanceof Error ? e.message : 'Replay catalog unavailable.'); setLoading(false); } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, symbol]);
  useEffect(() => { void refreshCatalog(); }, [refreshCatalog, plan]);

  const appendAction = (action: ReplayAction) => {
    const current = local.current;
    if (!dataset || !tunedDataset || !current) return;
    try {
      // Use the tuned dataset so the fill is priced with the user's brokerage
      // and (for margin) their locked collateral — the ledger stays consistent
      // with what the UI shows.
      const next = appendLocalReplayAction(current.initialCash, actionsRef.current, tunedDataset, current.cursor, action);
      actionsRef.current = next; current.actions = next; setActions(next); saveDevice();
      const heldLots = (l: typeof ledger) => (l?.positions ?? []).filter(p => p.contractId === action.contractId).reduce((sum, p) => sum + (p.side === 'buy' ? p.lots : -p.lots), 0);
      const before = heldLots(ledger), sent = (action.side === 'buy' ? 1 : -1) * (action.lots ?? 0), after = before + sent;
      const matched = action.type === 'open' && before * sent < 0;
      toast.success(action.type === 'close' || (matched && after === 0) ? 'Position closed'
        : !matched ? `${action.side === 'buy' ? 'Buy' : 'Sell'} order filled`
        : after * before > 0 ? `${Math.abs(sent)} lot${Math.abs(sent) === 1 ? '' : 's'} closed, ${Math.abs(after)} still open`
        : `Position closed, ${Math.abs(after)} lot${Math.abs(after) === 1 ? '' : 's'} ${after > 0 ? 'bought' : 'sold'}`);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Replay order failed.'); }
  };
  const order = (side: 'buy' | 'sell') => {
    const current = local.current;
    if (current) appendAction({ id: crypto.randomUUID(), type: 'open', index: current.cursor, contractId: current.contractId, side, lots, match: true });
  };
  const exit = (position: ReplayPosition) => { if (local.current) appendAction({ id: crypto.randomUUID(), type: 'close', index: local.current.cursor, contractId: position.contractId, positionId: position.id }); };
  const seek = (index: number, save = true) => { pause(); const next = clampReplayCursor(index, timeline.length); clock.current?.seek(next); setCursor(next); if (local.current) local.current.cursor = next; if (save) saveDevice(); };
  const selectContract = (id: string) => { setContractId(id); if (local.current) local.current.contractId = id; saveDevice(); };
  const setLocalSpeed = (value: number) => { const next = Math.min(value, caps.maxSpeed); setSpeed(next); if (local.current) local.current.speed = next; if (playing) clock.current?.play(next); saveDevice(); };
  const setLocalTimeframe = (value: number) => { setTimeframe(value); if (local.current) local.current.timeframe = value; saveDevice(); };
  const togglePlay = () => {
    if (playing) { pause(); saveDevice(); return; }
    if (cursor < timeline.length - 1) { clock.current?.seek(cursor); clock.current?.play(speed); setPlaying(true); }
  };
  const switchKind = (next: Kind) => {
    setKind(next);
    if (!dataset) return;
    const target = next === contract?.kind ? contract : defaultContract(dataset, next, cursor);
    if (target && target.id !== contractId) selectContract(target.id);
  };

  const deleteSession = async (id: string) => {
    if (confirmDelete !== id) { setConfirmDelete(id); return; }
    setConfirmDelete(''); setError('');
    const item = sessions.find(s => s.id === id);
    const isCloudOnly = !!item && !deviceDays.has(item.dataset_id);
    // Cloud sessions must be deleted server-side or they reappear on the next catalog refresh.
    // Local-only sessions have no server row; a failed request (offline) must not block deleting them.
    try { await replayRequest({ action: 'delete', sessionId: id }); }
    catch (e) {
      if (isCloudOnly) { setError(e instanceof Error ? e.message : 'Could not delete the saved session.'); return; }
    }
    try {
      if (user && item) removeLocalReplay(user.id, item.dataset_id);
      setCatalog(current => current ? { ...current, sessions: current.sessions.filter(item => item.id !== id) } : current);
      if (sessionRef.current?.id === id) { if (dataset) removeLocalReplay(user.id, dataset.id); setSession(null); sessionRef.current = null; setActions([]); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not delete the saved session.'); }
  };
  const openSaved = (item: ReplaySavedSession) => {
    if (item.underlying && item.underlying !== symbol) { pendingResume.current = item.id; onSymbolChange(item.underlying); return; }
    void openDay(item.dataset_id, catalog?.sessions ?? []);
  };

  // Shared option chain at the replayed bar: same model + inputs that priced the dataset's option bars.
  const optionExpiries = useMemo(() => [...new Set((dataset?.contracts ?? []).filter(item => item.kind === 'options').map(item => item.expiry))], [dataset]);
  const futureContracts = useMemo(() => (dataset?.contracts ?? []).filter(item => item.kind === 'futures'), [dataset]);
  const chainExpiry = contract?.kind === 'options' ? contract.expiry : optionExpiries[0];
  const reference = dataset?.underlyingReference[safeCursor];
  const chainRows = useMemo(() => {
    if (!dataset?.market || !reference || !chainExpiry || kind !== 'options') return [];
    const inst = findInstrument(dataset.market.symbol);
    if (!inst) return [];
    const strikes = new Set(dataset.contracts.filter(item => item.kind === 'options' && item.expiry === chainExpiry).map(item => Number(item.strike)));
    try { return chainForStrikes(inst, chainExpiry, replayMarket(dataset.market, reference.close, reference.time), [...strikes]); }
    catch { return []; }
  }, [dataset, reference, chainExpiry, kind]);
  const pickOption = (type: 'CE' | 'PE', strike: number) => {
    const target = dataset?.contracts.find(item => item.kind === 'options' && item.expiry === chainExpiry && item.strike === strike && item.optionType === type);
    if (target) selectContract(target.id);
  };
  const pickOptionExpiry = (expiry: string) => {
    if (!dataset) return;
    const spot = reference?.close ?? 0;
    const type = contract?.optionType ?? 'CE';
    const candidates = dataset.contracts.filter(item => item.kind === 'options' && item.expiry === expiry && item.optionType === type);
    const target = candidates.reduce<ReplayContract | undefined>((best, item) => !best || Math.abs(Number(item.strike) - spot) < Math.abs(Number(best.strike) - spot) ? item : best, undefined);
    if (target) selectContract(target.id);
  };

  // On-chart entry lines + badge: open positions on the charted contract, and net lots / live P&L there.
  const chartPositions = useMemo<ChartPosition[]>(() => (ledger && contract ? ledger.positions.filter(p => p.contractId === contract.id).map(p => ({ id: p.id, side: p.side, lots: p.lots, entry: p.entry })) : []), [ledger, contract]);
  const chartNetLots = chartPositions.reduce((sum, p) => sum + (p.side === 'buy' ? p.lots : -p.lots), 0);
  const chartPnl = useMemo(() => (ledger && dataset && contract ? ledger.positions.filter(p => p.contractId === contract.id).reduce((sum, p) => sum + (replayUnrealized(p, dataset, timestamp) ?? 0), 0) : null), [ledger, dataset, contract, timestamp]);
  // Entry/exit markers for every ledger action on the charted contract (exits show realized P&L).
  const chartFills = useMemo<ChartFill[]>(() => {
    if (!ledger || !contract) return [];
    const fills: ChartFill[] = [];
    for (const p of ledger.positions.filter(item => item.contractId === contract.id)) fills.push({ time: p.entryTime, side: p.side, kind: 'entry', lots: p.lots });
    for (const t of ledger.trades.filter(item => item.contractId === contract.id)) {
      fills.push({ time: t.entryTime, side: t.side, kind: 'entry', lots: t.lots });
      fills.push({ time: t.exitTime, side: t.side === 'buy' ? 'sell' : 'buy', kind: 'exit', lots: t.lots, pnl: t.netPnl });
    }
    return fills;
  }, [ledger, contract]);

  const availableDates = useMemo(() => new Set(days.map(day => day.trading_date)), [days]);
  const deviceSessions: ReplaySavedSession[] = user ? localReplayDays(user.id).flatMap(id => {
    const record = localReplaySummary(user.id, id), meta = parseReplayDatasetId(id);
    if (!record || !meta) return [];
    const count = dataset?.id === id ? timeline.length : 0;
    return [{ id: record.sessionId, dataset_id: id, contract_id: record.contractId, cursor: record.cursor, date: meta.date, underlying: meta.symbol, synthetic: meta.kind === 'sample', total: count, progress: count > 1 ? Math.round(record.cursor / (count - 1) * 100) : null, retired: false }];
  }) : [];
  const deviceDays = new Set(deviceSessions.map(s => s.dataset_id));
  const sessions = [...deviceSessions, ...dedupeSessions(catalog?.sessions ?? []).filter(s => !deviceDays.has(s.dataset_id))];
  const lotsValid = Number.isInteger(lots) && lots >= 1 && lots <= 100;

  // Phones put this strip in the chart's own tool row; memoised so ReplayChart stays memoised.
  const timeframeStrip = useMemo(() => {
    if (!dataset) return null;
    return <div role="group" aria-label="Chart timeframe" className={cn('flex min-w-0 items-center overflow-x-auto scrollbar-none', isMobile ? 'flex-1' : 'gap-0.5 border-y border-border/50 bg-background/40 px-2 py-0.5')}>
      {REPLAY_TIMEFRAMES.filter(value => value >= dataset.intervalSeconds && value % dataset.intervalSeconds === 0).map(value => (
        <button
          key={value}
          type="button"
          onClick={() => setLocalTimeframe(value)}
          aria-pressed={timeframe === value}
          className={cn(
            'relative shrink-0 font-mono text-[11px] font-semibold uppercase tabular-nums tracking-wide transition-colors',
            isMobile ? 'min-h-11 min-w-9 px-1.5' : 'min-h-9 px-3',
            timeframe === value
              ? 'text-primary after:absolute after:inset-x-2.5 after:bottom-0 after:h-[2px] after:rounded-full after:bg-primary'
              : 'text-muted-foreground/70 hover:text-foreground',
          )}
        >
          {timeframeLabel(value)}
        </button>
      ))}
    </div>;
    // setLocalTimeframe only reads refs plus the owner and dataset listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dataset, user?.id, timeframe, isMobile]);

  if (!user) return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 p-5 text-center text-sm text-muted-foreground">
      <p>Sign in to replay past F&O sessions.</p>
      <Button className="min-h-11" onClick={() => promptAuth()}>Sign in</Button>
    </div>
  );

  const chooseMode = (next: Kind) => { setShowIntro(false); if (next !== kind) switchKind(next); window.setTimeout(() => setCalendarOpen(true), 180); };

  const datePicker = (
      <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
        <PopoverTrigger asChild><Button variant="outline" aria-label="Replay date" className="min-h-11 shrink-0 justify-start gap-1.5 px-2.5 text-xs lg:gap-2 lg:px-4" disabled={busy || loading || !catalog}><CalendarDays /><span className="replay-date">{dataset ? new Date(`${dataset.date}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'Date'}</span></Button></PopoverTrigger>
        <PopoverContent align="start" className="w-auto max-w-[96vw] p-0">
          <Calendar mode="single" defaultMonth={dataset ? new Date(`${dataset.date}T12:00:00`) : undefined} selected={dataset && !dataset.synthetic ? new Date(`${dataset.date}T12:00:00`) : undefined}
            captionLayout="dropdown-buttons" fromYear={2024} toYear={new Date().getFullYear()}
            classNames={{ cell: 'h-11 w-11 relative p-0 text-center', day: 'h-11 w-11 rounded-md p-0 text-sm', head_cell: 'w-11 text-xs text-muted-foreground', nav_button: 'h-11 w-11 inline-flex items-center justify-center rounded-md border border-border', vhidden: 'sr-only', caption_dropdowns: 'flex items-center justify-center gap-2 px-11', dropdown_month: 'relative', dropdown_year: 'relative', dropdown: 'absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0', caption_label: 'flex min-h-11 items-center gap-1 text-sm font-medium', dropdown_icon: 'h-3 w-3' }}
            disabled={date => !completedReplayDate(ymdOf(date), Date.now(), days.some(d => d.trading_date === ymdOf(date) && d.stored)) || (!caps.advanced && !availableDates.has(ymdOf(date)))}
            onSelect={date => { if (!date) return; const day = days.find(item => item.trading_date === ymdOf(date)); setCalendarOpen(false); void openDay(day?.id ?? historicalDatasetId(symbol, ymdOf(date)), catalog?.sessions ?? []); }} />
          <p className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">{caps.advanced ? 'Completed trading days · older dates require verified archive data.' : 'Your plan includes the most recent eligible trading days.'}</p>
          {samples.length > 0 && <div className="border-t border-border px-3 py-2"><p className="mb-1 text-[11px] font-medium text-warning">Dev fallback · synthetic, not market data</p>{samples.map(day => <Button key={day.id} variant="ghost" size="sm" className="min-h-11 w-full justify-start text-xs" onClick={() => { setCalendarOpen(false); void openDay(day.id, catalog?.sessions ?? []); }}>{dayLabel(day.trading_date)} · Synthetic sample</Button>)}</div>}
        </PopoverContent>
      </Popover>
  );

  const instrumentPicker = <AppSelect compact placeholder="Index" value={symbol} disabled={busy} onChange={value => onSymbolChange(value)} options={replayInstrumentOptions(instruments)} />;
  const modeBadge = dataset && (
    <span className={cn('inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums', dataset.synthetic ? 'border-warning/50 bg-warning/10 text-warning' : 'border-primary/50 bg-primary/10 text-primary')}>
      {dataset.synthetic ? 'SAMPLE' : 'MODEL'} · {dataset.intervalSeconds / 60}m
    </span>
  );
  const introDialog = showIntro && (
        <div className="fixed inset-0 z-[190] flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Choose replay mode">
          <div className="replay-mode-dialog w-full max-w-sm rounded-3xl border border-border/60 bg-card p-5 shadow-2xl">
            <div className="mb-3 flex items-start justify-between">
              <div>
                <h1 className="text-base font-bold">Replay Mode</h1>
                <p className="mt-0.5 text-[11px] text-muted-foreground">Pick what you want to practice on.</p>
              </div>
              <Button variant="ghost" size="icon" className="min-h-10 min-w-10 rounded-full" aria-label="Close" onClick={() => setShowIntro(false)}><X className="h-4 w-4" /></Button>
            </div>
            <div className="grid gap-2">
              <button type="button" className="group flex min-h-16 items-center gap-3 rounded-2xl border border-border/60 bg-background/60 px-4 text-left transition-colors hover:border-primary/40 hover:bg-primary/5 active:scale-[0.99]" onClick={() => chooseMode('futures')}>
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/15 text-primary"><CandlestickChart className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">Futures</span>
                  <span className="block text-[11px] text-muted-foreground">Trade the index future with real OHLC bars.</span>
                </span>
              </button>
              <button type="button" className="group flex min-h-16 items-center gap-3 rounded-2xl border border-border/60 bg-background/60 px-4 text-left transition-colors hover:border-primary/40 hover:bg-primary/5 active:scale-[0.99]" onClick={() => chooseMode('options')}>
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-primary/15 text-primary"><GitBranch className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">Options</span>
                  <span className="block text-[11px] text-muted-foreground">Build strategies on a model-priced chain.</span>
                </span>
              </button>
            </div>
            <p className="mt-4 rounded-lg bg-muted/30 px-3 py-2 text-[10.5px] leading-snug text-muted-foreground">
              Underlying candles are real. Futures and option prices are Black-Scholes model estimates, not exchange trade records. Virtual practice only.
            </p>
          </div>
        </div>
      );
  const statusMessages = <>
    {loading && <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="animate-spin" />Loading {symbol} history…</p>}
    {unavailable && <div className="m-3 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-warning">{unavailable} <Button variant="link" className="h-auto p-0 text-sm" onClick={() => void refreshCatalog()}>Retry</Button>{samples.length > 0 && <> · <Button variant="link" className="h-auto p-0 text-sm" onClick={() => void openDay(samples[0].id, catalog?.sessions ?? [])}>Open synthetic sample</Button></>}</div>}
    {!loading && catalog && !days.length && !samples.length && <p className="p-4 text-sm text-muted-foreground">No replayable sessions are available for {symbol} yet.</p>}
  </>;
  const errorAlert = error && <div role="alert" className="mx-3 my-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"><span>{error}</span><Button variant="outline" size="sm" className="min-h-11" onClick={() => void refreshCatalog()}>Retry</Button></div>;
  const savedSessions = sessions.length > 0 && <section className="border-t border-border px-3 py-3" aria-label="Saved replay sessions">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold"><History className="h-4 w-4" />Saved sessions</h3>
      <ul className="space-y-1">{sessions.map(item => {
        const label = `${item.date ? dayLabel(item.date) : 'Unknown date'} · ${replayContractLabel(item.contract_id)} · ${item.progress === null ? '—' : `${item.progress}%`}`;
        return <li key={item.id} className={cn('flex items-center gap-1 rounded-md', session?.id === item.id && 'bg-primary/10')}>
          <Button variant="ghost" className="h-auto min-h-11 flex-1 justify-start whitespace-normal text-left text-xs" disabled={busy || item.retired} onClick={() => openSaved(item)}>
            {label}{item.synthetic && <span className="ml-1 text-warning">· Synthetic</span>}{item.retired && <span className="ml-1 text-muted-foreground">· Retired data</span>}
          </Button>
          <Button variant="ghost" size={confirmDelete === item.id ? 'sm' : 'icon'} className={cn('min-h-11 shrink-0', confirmDelete === item.id ? 'text-destructive' : 'min-w-11 text-muted-foreground')} aria-label={`Delete saved session ${label}`} onClick={() => void deleteSession(item.id)} onBlur={() => setConfirmDelete(current => current === item.id ? '' : current)}>{confirmDelete === item.id ? 'Delete?' : <Trash2 />}</Button>
        </li>;
      })}</ul>
    </section>;
  const required = bar && lotsValid ? bar.close * lots * (contract?.lotSize ?? 0) * (tunedDataset?.execution.collateral === 'margin' ? (tunedDataset.execution.marginPct ?? 0.12) : 1) : null;

  const provenance = dataset && (
    <details className="replay-provenance border-b border-border text-muted-foreground"><summary className="flex min-h-11 cursor-pointer items-center justify-between px-3 text-[11px]"><span>{dataset.synthetic ? 'Synthetic sample' : 'Historical candles · model premiums'}</span><span>Source details</span></summary>      <div className={cn('border-b border-border px-3 py-1.5 text-[11px] leading-snug', dataset.synthetic ? 'text-warning' : 'text-muted-foreground')}>
      {dataset.synthetic
        ? 'SYNTHETIC DEV SAMPLE — not market data. Shown only because no real day is saved for this instrument.'
        : `${dataset.source}. Futures/options are model estimates on these candles${dataset.market ? ` (IV ${(dataset.market.iv * 100).toFixed(1)}% ${dataset.market.ivSource === 'india_vix' ? `India VIX ${dataset.market.ivAsOf ?? ''}` : dataset.market.ivSource === 'historical_realized' ? `realized to ${dataset.market.ivAsOf ?? ''}` : 'default'})` : ''}.`}
      {dataset.missingIntervals.length > 0 && <span className="text-warning"> Missing candles: {dataset.missingIntervals.slice(0, 6).join(', ')}{dataset.missingIntervals.length > 6 ? '…' : ''}</span>}
    </div>

    </details>
  );
  const kindToggle = (
    <div className="flex shrink-0 gap-0.5 rounded-full border border-border bg-card/40 p-0.5" role="group" aria-label="Contract type">
      {(['futures', 'options'] as const).map(value => (
        <Button
          variant="ghost"
          key={value}
          type="button"
          aria-pressed={kind === value}
          onClick={() => switchKind(value)}
          className={cn('min-h-9 rounded-full px-2.5 text-[11px] font-semibold lg:px-3', kind === value ? 'bg-primary/15 text-primary' : 'text-muted-foreground')}
        >
          {value === 'futures' ? 'Futures' : 'Options'}
        </Button>
      ))}
    </div>
  );
  const expiryChips = (
    <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto scrollbar-none" role="group" aria-label="Expiry">
      {(kind === 'futures'
        ? futureContracts.map(item => ({ key: item.id, expiry: item.expiry, active: item.id === contractId, onClick: () => selectContract(item.id) }))
        : optionExpiries.map(expiry => ({ key: expiry, expiry, active: chainExpiry === expiry, onClick: () => pickOptionExpiry(expiry) }))
      ).map(item => (
        <Button
          variant="ghost"
          key={item.key}
          type="button"
          aria-pressed={item.active}
          onClick={item.onClick}
          className={cn('min-h-9 shrink-0 rounded-full border px-2.5 text-[11px] font-semibold tabular-nums', item.active ? 'border-primary bg-primary/15 text-primary' : 'border-border/60 text-muted-foreground')}
        >
          {fmtReplayExpiry(item.expiry)}
        </Button>
      ))}
    </div>
  );
  const transport = (
    <div className="replay-transport flex items-center gap-1">
      {datePicker}
      <Button variant="ghost" size="icon" className="min-h-11 min-w-11 rounded-full" title="Reset to session start" aria-label="Reset to session start" onClick={() => seek(replayStartCursor(timeline.length))}><RotateCcw /></Button>
      <Button variant="ghost" size="icon" className="min-h-11 min-w-11 rounded-full" title="Step back" aria-label="Step back one bar" onClick={() => seek(Math.max(0, safeCursor - 1))} disabled={safeCursor === 0}><SkipBack /></Button>
      <Button className="min-h-11 min-w-12 flex-1 rounded-full" title={playing ? 'Pause' : 'Play'} aria-label={playing ? 'Pause replay' : 'Play replay'} onClick={togglePlay} disabled={!playing && safeCursor === timeline.length - 1}>{playing ? <Pause /> : <Play />}</Button>
      <Button variant="ghost" size="icon" className="min-h-11 min-w-11 rounded-full" title="Step forward" aria-label="Step forward one bar" onClick={() => seek(Math.min(timeline.length - 1, safeCursor + 1))} disabled={safeCursor === timeline.length - 1}><SkipForward /></Button>
      {!isMobile && <Button variant="ghost" size="icon" className="min-h-11 min-w-11 rounded-full" title="Replay positions" aria-label="Replay positions" onClick={() => setPositionsOpen(true)}><ClipboardList /></Button>}
      <AppSelect value={String(speed)} onChange={value => setLocalSpeed(Number(value))} options={REPLAY_SPEEDS.filter(value => value <= caps.maxSpeed).map(value => ({ value: String(value), label: `${value}x` }))} className="replay-speed w-16 shrink-0" />
    </div>
  );
  const tradeStrip = contract && (
    <div className="replay-trade-strip grid grid-cols-[minmax(0,1fr)_132px_minmax(0,1fr)] items-stretch gap-2 lg:grid-cols-[minmax(0,1fr)_minmax(132px,1.1fr)_minmax(0,1fr)]">
      <Button variant="outline" className="replay-buy h-14 flex-col gap-0 rounded-2xl px-1 lg:h-16" disabled={!session || !bar || !lotsValid} onClick={() => order('buy')}>
        <span className="flex items-center gap-1 text-sm font-semibold"><Plus className="h-4 w-4" />Buy</span>
        {required !== null && <span className="text-[10px] font-normal tabular-nums text-muted-foreground">Req. {wholeRupees(required)}</span>}
      </Button>
      <div className="replay-quantity grid grid-cols-[40px_minmax(0,1fr)_40px] items-center rounded-2xl border border-border bg-card">
        <Button variant="ghost" size="icon" className="h-full w-full rounded-2xl" aria-label="Decrease lots" disabled={lots <= 1} onClick={() => setLots(value => Math.max(1, value - 1))}><Minus /></Button>
        <div className="min-w-0 text-center">
          <span className="block truncate text-lg font-bold leading-6 tabular-nums">{lotsValid ? lots * contract.lotSize : 0}</span>
          <label className="flex items-center justify-center gap-1 text-[10px] text-muted-foreground">
            <input aria-label="Order lots" type="number" inputMode="numeric" min={1} max={100} step={1} value={lots} onChange={event => setLots(Number(event.target.value))} className="h-5 w-5 bg-transparent p-0 text-right text-[10px]" />
            {lots === 1 ? 'lot' : 'lots'}
          </label>
        </div>
        <Button variant="ghost" size="icon" className="h-full w-full rounded-2xl" aria-label="Increase lots" disabled={lots >= 100} onClick={() => setLots(value => Math.min(100, value + 1))}><Plus /></Button>
      </div>
      <Button variant="outline" className="replay-sell h-14 flex-col gap-0 rounded-2xl px-1 lg:h-16" disabled={!session || !bar || !lotsValid} onClick={() => order('sell')}>
        <span className="flex items-center gap-1 text-sm font-semibold"><Minus className="h-4 w-4" />Sell</span>
        {required !== null && <span className="text-[10px] font-normal tabular-nums text-muted-foreground">Req. {wholeRupees(required)}</span>}
      </Button>
    </div>
  );
  const practiceNote = dataset && (
    <p className="replay-note px-3 py-2 text-[10px] leading-snug text-muted-foreground">
      Virtual practice · {tunedDataset?.execution.collateral === 'margin' ? `margin ${((tunedDataset?.execution.marginPct ?? 0.12) * 100).toFixed(0)}%` : 'full-notional'} · {replayMoney(tunedDataset?.execution.feePerOrder ?? dataset.execution.feePerOrder)} fee · <Link to="/tools/margin" className="font-semibold text-primary">Tools → Custom Margin</Link> to change
    </p>
  );
  const optionChain = kind === 'options' && reference && <section className="replay-chain border-t border-border" aria-label="Replay option chain">
        <p className="px-3 pt-2 text-[11px] text-muted-foreground">At {replayTime(reference.time)} IST · tap a premium to chart and trade it</p>
        {chainRows.length ? <OptionChainTable rows={chainRows} spot={reference.close} change={dataset?.market?.prevClose ? ((reference.close - dataset.market.prevClose) / dataset.market.prevClose) * 100 : null} changePoints={dataset?.market?.prevClose ? reference.close - dataset.market.prevClose : null} iv={dataset?.market?.iv ?? null} source="replay" onPick={pickOption} /> : <p className="p-3 text-xs text-muted-foreground">Option chain unavailable for this expiry.</p>}
      </section>;
  const positionsSheet = dataset && ledger && <ReplayPositions open={positionsOpen} onClose={() => setPositionsOpen(false)} ledger={ledger} dataset={dataset} timestamp={timestamp} onExit={exit} busy={busy} />;
  const scrubber = (
    <Slider aria-label="Replay position" min={0} max={Math.max(1, timeline.length - 1)} step={1} value={[safeCursor]} onValueChange={values => seek(values[0], false)} onValueCommit={values => seek(values[0])} />
  );
  const replayChart = dataset && contract && (
    <div className="replay-canvas-size"><ReplayChart dataset={dataset} contract={contract} timestamp={timestamp} timeframe={timeframe} userId={user.id} advanced={caps.advanced} positions={chartPositions} pnl={chartPnl} netLots={chartNetLots} fills={chartFills} contextBars={contextBars} timeframeControls={isMobile ? timeframeStrip : undefined} /></div>
  );

  // Phones: one screen. The chart fills whatever the pinned trade dock leaves, and the
  // option chain / saved sessions scroll underneath while Buy and Sell stay in reach.
  if (isMobile) {
    const toggleBelowChart = () => {
      const scroller = scrollRef.current;
      if (!scroller) return;
      const top = belowChart ? 0 : (scroller.firstElementChild as HTMLElement).offsetHeight;
      scroller.scrollTo({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    };
    return <div className="replay-workspace replay-phone relative min-w-0">
      {introDialog}
      <div ref={scrollRef} className="replay-scroll" onScroll={event => setBelowChart(event.currentTarget.scrollTop > 24)}>
        <div className={cn(contract && 'replay-stage')}>
          <div className="replay-glass flex items-center gap-1.5 border-b border-border/60 px-2 py-0.5">
            <div className="replay-symbol min-w-0 shrink-0">{instrumentPicker}</div>
            {dataset && contract ? <>{kindToggle}{expiryChips}</> : datePicker}
          </div>
          {statusMessages}
          {errorAlert}
          {dataset && contract && <div className="flex items-center justify-between gap-2 px-3 py-1">
            <div className="min-w-0">
              <h2 className="truncate text-[13px] font-bold leading-5 text-foreground">{contract.symbol}</h2>
              <p className="mt-0.5 flex items-center gap-1.5 whitespace-nowrap text-[10px] tabular-nums text-muted-foreground">
                {modeBadge}
                <span className="truncate">Lot {contract.lotSize} · {replayTime(timestamp)} IST<span className="hidden min-[400px]:inline"> · completed bar</span></span>
              </p>
            </div>
            <span className="shrink-0 font-mono text-lg font-bold tabular-nums text-foreground">{bar ? replayMoney(bar.close) : '—'}</span>
          </div>}
          {replayChart}
        </div>
        {dataset && contract && <button type="button" onClick={toggleBelowChart} className="replay-more flex w-full items-center justify-center gap-1.5 border-y border-border text-xs font-semibold text-muted-foreground">
          {belowChart ? 'Back to chart' : kind === 'options' ? 'Option chain' : 'Sessions and details'}
          <ChevronDown className={cn('h-4 w-4', belowChart && 'rotate-180')} />
        </button>}
        {contract && optionChain}
        {contract && practiceNote}
        {contract && provenance}
        {savedSessions}
      </div>

      {dataset && contract && <div className="replay-dock replay-glass border-t border-border px-3">
        <div className="flex h-8 items-center gap-2.5 whitespace-nowrap text-[10px] tabular-nums text-muted-foreground">
          <span>{replayTime(timestamp)}</span>
          {scrubber}
          <span>{safeCursor === timeline.length - 1 ? 'Session end' : `${safeCursor + 1}/${timeline.length}`}</span>
        </div>
        {transport}
        <div className="flex items-center gap-2 py-1.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-semibold leading-4">{contract.symbol}</p>
            <p className="flex items-center gap-1.5 whitespace-nowrap text-[10px] leading-4 text-muted-foreground">
              Market order · P&L
              <span className={cn('font-mono font-semibold tabular-nums', (chartPnl ?? 0) < 0 ? 'text-loss' : 'text-gain')}>{replayMoney(chartPnl ?? 0)}</span>
            </p>
          </div>
          <Button variant="outline" className="min-h-9 shrink-0 gap-1.5 rounded-full px-3 text-[11px]" onClick={() => setPositionsOpen(true)}><ClipboardList className="h-4 w-4" />Positions{ledger?.positions.length ? ` (${ledger.positions.length})` : ''}</Button>
        </div>
        {tradeStrip}
      </div>}
      {positionsSheet}
    </div>;
  }

  return <div className="replay-workspace relative min-w-0">
    {introDialog}
    {/* Top row: instrument + date + mode badge — ZS-parity tight pill row. */}
    <div className="replay-glass flex items-center gap-2 border-b border-border/60 px-3 py-1.5">
      <div className="min-w-0 flex-1 sm:max-w-56">{instrumentPicker}</div>
      {!dataset && datePicker}
      {modeBadge}
    </div>
    {statusMessages}

    {dataset && contract && <>
      {provenance}

      {/* Contract row — Futures / Options toggle + scrollable expiry chips.
          Pill-on-pill style mirrors the live chain/terminal chrome so moving
          between live and replay reads as the same surface. */}
      <div className="flex items-center gap-2 px-3 pt-2 pb-1.5">
        {kindToggle}
        {expiryChips}
      </div>
      {/* Contract header: underlined symbol (tappable feel) + big LTP + lot
          tag line (ZS-parity "SENSEX Spot⇅ · 5m / 82831.39" grammar). */}
      <div className="replay-contract-header flex items-end justify-between gap-2 px-3 pb-2">
        <div className="min-w-0">
          <h2 className="truncate text-[13px] font-bold decoration-dotted underline-offset-4 text-foreground underline">{contract.symbol}</h2>
          <p className="mt-0.5 text-[10px] font-mono text-muted-foreground tabular-nums">
            Lot {contract.lotSize} · {replayTime(timestamp)} IST · completed bar
          </p>
        </div>
        <span className="shrink-0 font-mono text-xl font-bold tabular-nums text-foreground">
          {bar ? replayMoney(bar.close) : '—'}
        </span>
      </div>

      {timeframeStrip}
      {replayChart}

      <div className="replay-dock replay-glass border-y border-border px-3 py-2">
        {scrubber}
        <div className="mt-2">{transport}</div>
        <div className="replay-cursor-row mt-1 text-center text-[10px] text-muted-foreground">
          {safeCursor + 1}/{timeline.length} · {replayTime(timestamp)} IST{safeCursor === timeline.length - 1 ? ' · End of session' : ''}
        </div>

        {/* ZS-parity ticket: symbol header, P&L row, order-mode chips, then Buy / qty / Sell. */}
        <div className="border-t border-border pt-2.5">
          <p className="truncate text-center text-xs font-semibold">{contract.symbol}</p>
          <div className="my-1 flex items-baseline justify-center gap-2 text-xs">
            <span className="text-muted-foreground">P&L</span>
            <span className={cn('font-mono font-semibold tabular-nums', (chartPnl ?? 0) < 0 ? 'text-loss' : 'text-gain')}>{replayMoney(chartPnl ?? 0)}</span>
            {chartNetLots !== 0 && (
              <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-semibold', chartNetLots < 0 ? 'bg-loss/15 text-loss' : 'bg-gain/15 text-gain')}>
                {chartNetLots > 0 ? '+' : ''}{chartNetLots} lot{Math.abs(chartNetLots) === 1 ? '' : 's'}
              </span>
            )}
          </div>
          {/* Market / Limit · Intraday / Till Expiry — replay fills are always market orders. */}
          <div className="mt-1 grid grid-cols-2 gap-2">
            <div className="flex rounded-full border border-border bg-card/40 p-0.5" role="group" aria-label="Order type">
              <span className="min-h-9 flex-1 rounded-full bg-primary/15 px-2 text-center text-[11px] font-semibold leading-9 text-primary">Market</span>
              <span className="min-h-9 flex-1 px-2 text-center text-[11px] font-medium leading-9 text-muted-foreground/60">Limit</span>
            </div>
            <div className="flex rounded-full border border-border bg-card/40 p-0.5" role="group" aria-label="Validity">
              <span className="min-h-9 flex-1 rounded-full bg-primary/15 px-2 text-center text-[11px] font-semibold leading-9 text-primary">Intraday</span>
              <span className="min-h-9 flex-1 px-2 text-center text-[11px] font-medium leading-9 text-muted-foreground/60">Till Expiry</span>
            </div>
          </div>
          <div className="mt-2">{tradeStrip}</div>
          <p className="replay-dock-footer mt-2 text-center text-[10px] text-muted-foreground">Cash {replayMoney(ledger?.cash ?? 0)} · Realized {replayMoney(stats?.realized ?? 0)}</p>
        </div>
      </div>
      {practiceNote}
      {optionChain}
      {positionsSheet}
    </>}

    {errorAlert}
    {savedSessions}
  </div>;
}
