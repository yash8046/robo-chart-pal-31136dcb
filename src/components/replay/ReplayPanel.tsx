// Replay mode of the single F&O screen (also mounted by Charts F&O mode). Real past sessions
// replay the underlying's completed candles; futures/option bars come from the shared model
// with live contract specs, so the same OptionChainTable serves live and replay.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, ChevronsLeft, Loader2, Pause, Play, RotateCcw, SkipForward, Minus, Plus, Trash2, History, CandlestickChart, GitBranch, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
import { fnoInstrumentOptions, useFnoRuntimeConfig } from '@/lib/fno/config';
import { appendLocalReplayAction, clampReplayCursor, readLocalReplay, writeLocalReplay, removeLocalReplay, ReplayBackgroundSync, type LocalReplayRecord } from '@/lib/replay/local';
import { replayActionPrefix, ReplaySyncConflict, saveReplayCheckpoint, type ReplayCheckpointResult } from '@/lib/replay/sync';
import { cacheReplayDataset, dedupeSessions, loadReplayDataset, replayRequest, ReplayUnavailableError, ReplayRequestError, type ReplayCatalog, type ReplayDatasetSource, type ReplaySavedSession } from '@/lib/replay/repository';
import { exactReplayBar, rebuildReplayLedger, ReplayClock, replayStatistics, replayTimeline, replayUnrealized, REPLAY_SPEEDS, REPLAY_TIMEFRAMES } from '../../../supabase/functions/_shared/replay/engine';
import { fmtReplayExpiry, replayContractLabel, replayMarket, replayStartCursor } from '../../../supabase/functions/_shared/replay/historical';
import { analyticalProvider } from '../../../supabase/functions/_shared/options/chain';
import { findInstrument } from '../../../supabase/functions/_shared/options/instruments';
import type { ReplayAction, ReplayCapabilities, ReplayContract, ReplayDataset, ReplayPosition, ReplaySession } from '../../../supabase/functions/_shared/replay/types';

type Kind = 'futures' | 'options';
const timeframeLabel = (seconds: number) => seconds === 86400 ? '1D' : seconds === 3600 ? '1H' : `${seconds / 60}m`;
const dayLabel = (date: string) => new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
const ymdOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const DEFAULT_CAPS: ReplayCapabilities = { maxSpeed: 1, plan: 'starter', advanced: false };

interface Props {
  symbol: string;
  onSymbolChange: (symbol: string) => void;
  initialKind?: Kind;
  /** Saved session to open once (old /fno/futures?session= links). */
  initialSessionId?: string | null;
}

export default function ReplayPanel({ symbol, onSymbolChange, initialKind = 'futures', initialSessionId = null }: Props) {
  const { user } = useAuth();
  const { plan } = useSubscription();
  const { instruments } = useFnoRuntimeConfig();
  const [catalog, setCatalog] = useState<ReplayCatalog | null>(null);
  const [dataset, setDataset] = useState<ReplayDataset | null>(null);
  const [session, setSession] = useState<ReplaySession | null>(null);
  const [actions, setActions] = useState<ReplayAction[]>([]);
  const [initialCash, setInitialCash] = useState(0);
  const actionsRef = useRef<ReplayAction[]>([]);
  const local = useRef<LocalReplayRecord | null>(null);
  const sync = useRef<ReplayBackgroundSync<LocalReplayRecord> | null>(null);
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
  const clock = useRef<ReplayClock | null>(null);
  const op = useRef(0);
  const requestBusy = useRef(false);
  const sessionRef = useRef<ReplaySession | null>(null);
  const pendingResume = useRef<string | null>(initialSessionId);
  const syncBlocked = useRef(false);
  const cloudReady = useRef(false);
  sessionRef.current = session;
  actionsRef.current = actions;
  local.current = session ? { v: 1, actions, initialCash, cursor, speed, timeframe, contractId, sessionId: session.id } : null;
  const persist = () => { if (user && dataset && local.current) writeLocalReplay(user.id, dataset.id, local.current); };
  const scheduleSync = () => { persist(); sync.current?.schedule(); };

  const timeline = useMemo(() => dataset ? replayTimeline(dataset) : [], [dataset]);
  const contract = dataset?.contracts.find(item => item.id === contractId);
  const timestamp = timeline[cursor] ?? 0;
  const bar = contract ? exactReplayBar(contract, timestamp) : undefined;
  const sessionId = session?.id;
  const ledger = useMemo(() => sessionId && dataset ? rebuildReplayLedger(initialCash, actions, dataset, cursor) : null, [sessionId, dataset, actions, initialCash, cursor]);
  const stats = useMemo(() => ledger ? replayStatistics(ledger) : null, [ledger]);
  const unrealized = ledger && dataset ? ledger.positions.reduce((sum, position) => sum + (replayUnrealized(position, dataset, timestamp) ?? 0), 0) : 0;
  const days = useMemo(() => catalog?.days ?? [], [catalog]);
  const samples = catalog?.samples ?? [];

  useEffect(() => {
    const next = new ReplayClock(timeline, cursor, index => { if (local.current) local.current.cursor = index; setCursor(index); if (index >= timeline.length - 1) { setPlaying(false); scheduleSync(); } });
    clock.current = next;
    return () => { next.dispose(); if (clock.current === next) clock.current = null; };
    // One clock per dataset, not per candle or control render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeline]);
  // Keep the cursor inside the current timeline when the dataset changes (stale saved cursor, shorter day).
  useEffect(() => { if (timeline.length) setCursor(c => Math.min(Math.max(0, c), timeline.length - 1)); }, [timeline.length]);
  useEffect(() => { if (speed > caps.maxSpeed) { clock.current?.pause(); setPlaying(false); setSpeed(caps.maxSpeed); } }, [caps.maxSpeed, speed]);
  useEffect(() => {
    const stop = () => { if (document.hidden) { clock.current?.pause(); setPlaying(false); scheduleSync(); } };
    document.addEventListener('visibilitychange', stop);
    return () => document.removeEventListener('visibilitychange', stop);
  }, []);
  const pause = () => { clock.current?.pause(); setPlaying(false); };

  useEffect(() => {
    if (!user || !dataset || !session) return;
    const owner = user.id, day = dataset.id, id = session.id;
    let cancelled = false;
    const queue = new ReplayBackgroundSync(() => cloudReady.current && !syncBlocked.current && local.current?.sessionId === id ? { ...local.current, actions: [...local.current.actions] } : null, async snapshot => {
      const current = sessionRef.current;
      if (!current || current.id !== id) return;
      try {
        const result = await saveReplayCheckpoint(current, snapshot.actions, version => replayRequest<ReplayCheckpointResult>({ action: 'checkpoint', sessionId: id, version, cursor: snapshot.cursor, speed: snapshot.speed, timeframe: snapshot.timeframe, contractId: snapshot.contractId, actions: snapshot.actions }), () => !syncBlocked.current && cloudReady.current && sessionRef.current?.id === id && !cancelled);
        if (!result) return;
        sessionRef.current = result;
        // Only advance the persistence version; never reset the local cursor/actions on an acknowledgement.
        setSession(result);
        if (local.current) writeLocalReplay(owner, day, local.current);
      } catch (error) {
        if (cancelled || sessionRef.current?.id !== id) return;
        if (error instanceof ReplaySyncConflict) { syncBlocked.current = true; setError(error.message); return; }
        if (error instanceof ReplayRequestError && error.status === 400 && local.current?.sessionId === id) {
          // Definitive rejection: discard only the rejected snapshot's new actions; keep later local taps.
          const accepted = new Set(current.state.actions.map(a => a.id));
          const rejected = new Set(snapshot.actions.filter(a => !accepted.has(a.id)).map(a => a.id));
          const next = actionsRef.current.filter(a => !rejected.has(a.id));
          try { rebuildReplayLedger(local.current.initialCash, next, dataset, dataset.underlyingReference.length - 1); }
          catch { syncBlocked.current = true; setError('Rejected replay actions need reconciliation. Local progress is retained.'); throw error; }
          local.current.actions = next; actionsRef.current = next; setActions(next); persist(); toast.error(error.message);
        }
        throw error;
      }
    }, () => toast.info('Replay saved on this device. Cloud sync pending.', { id: 'replay-sync' }));
    sync.current = queue;
    const save = () => { if (local.current?.sessionId === id) writeLocalReplay(owner, day, local.current); queue.schedule(); };
    window.addEventListener('online', save); window.addEventListener('pagehide', save);
    queue.schedule();
    return () => { cancelled = true; if (local.current?.sessionId === id) writeLocalReplay(owner, day, local.current); queue.dispose(); if (sync.current === queue) sync.current = null; window.removeEventListener('online', save); window.removeEventListener('pagehide', save); };
    // Queue lifetime belongs to the owner/day/session, not each acknowledgement.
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
    const cached = user ? readLocalReplay(user.id, data) : null;
    const restored = cached && cached.sessionId === saved.id ? cached : null;
    syncBlocked.current = !!restored && !replayActionPrefix(saved.state.actions, restored.actions);
    if (syncBlocked.current) setError('Cloud and device replay differ. Device progress is retained; cloud sync is paused.');
    const currentActions = restored?.actions ?? saved.state.actions;
    const cash = Number(saved.initial_cash);
    setActions(currentActions); actionsRef.current = currentActions; setInitialCash(cash);
    setDataset(data); setSession(saved); sessionRef.current = saved; setCaps(nextCaps);
    const savedContract = data.contracts.find(item => item.id === (restored?.contractId ?? saved.contract_id));
    setContractId(savedContract?.id ?? defaultContract(data, kind, saved.cursor)?.id ?? '');
    if (savedContract) setKind(savedContract.kind);
    // Clamp the restored cursor to the loaded dataset; the [timeline] effect rebuilds the clock at this index.
    setCursor(clampReplayCursor(restored?.cursor ?? saved.cursor, replayTimeline(data).length));
    setSpeed(Math.min(restored?.speed ?? Number(saved.speed), nextCaps.maxSpeed)); setTimeframe(restored?.timeframe ?? saved.timeframe);
  };

  const resumeSession = useCallback(async (id: string) => {
    if (!user || requestBusy.current) return;
    const token = ++op.current;
    cloudReady.current = false;
    pause(); persist(); setDataset(null); requestBusy.current = true; setBusy(true); setError(''); setUnavailable('');
    try {
      const result = await replayRequest<{ session: ReplaySession; capabilities: ReplayCapabilities } & ReplayDatasetSource>({ action: 'resume', sessionId: id });
      if (token !== op.current) return;
      const data = cacheReplayDataset(user.id, result);
      cloudReady.current = true;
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
    syncBlocked.current = false;
    cloudReady.current = false;
    pause(); persist(); setLoading(true); setError(''); setUnavailable(''); setDataset(null); setSession(null); sessionRef.current = null;
    try {
      const data = await loadReplayDataset(user.id, datasetId);
      if (token !== op.current) return;
      const cached = readLocalReplay(user.id, data);
      if (cached) {
        applySession(data, { id: cached.sessionId, dataset_id: data.id, contract_id: cached.contractId, cursor: cached.cursor, speed: cached.speed, timeframe: cached.timeframe, initial_cash: cached.initialCash, version: 0, state: rebuildReplayLedger(cached.initialCash, cached.actions, data, cached.cursor) }, caps);
        setLoading(false);
      } else {
        const start = replayStartCursor(replayTimeline(data).length);
        setDataset(data); setActions([]); actionsRef.current = []; setInitialCash(0);
        setContractId(defaultContract(data, kind, start)?.id ?? ''); setCursor(start); setTimeframe(data.intervalSeconds); setSpeed(1);
      }
      const id = cached?.sessionId ?? existing?.id;
      if (id) {
        try {
          const result = await replayRequest<{ session: ReplaySession; capabilities: ReplayCapabilities }>({ action: 'resume', sessionId: id });
          if (token !== op.current) return;
          // Local hydration is already interactive; remote response only establishes version/caps.
          if (cached) {
            const remote = result.session.state.actions;
            const samePrefix = replayActionPrefix(remote, actionsRef.current);
            if (!samePrefix) { syncBlocked.current = true; setError('Cloud and device replay differ. Device progress is retained; cloud sync is paused.'); }
            sessionRef.current = result.session; setSession(result.session); setCaps(result.capabilities); setInitialCash(Number(result.session.initial_cash));
            cloudReady.current = true; sync.current?.schedule();
          }
          else { cloudReady.current = true; applySession(data, result.session, result.capabilities); }
        } catch (e) { if (!cached) throw e; toast.info('Local replay restored. Cloud sync pending.'); }
      }
    } catch (e) {
      if (token !== op.current) return;
      if (e instanceof ReplayUnavailableError) setUnavailable(e.message); else setError(e instanceof Error ? e.message : 'Replay day unavailable.');
    } finally { if (token === op.current) setLoading(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, kind]);

  const refreshCatalog = useCallback(async () => {
    if (!user) return;
    const token = ++op.current;
    setLoading(true); setError(''); setUnavailable('');
    try {
      const result = await replayRequest<ReplayCatalog>({ action: 'catalog', symbol });
      if (token !== op.current) return;
      setCatalog(result); setCaps(result.capabilities);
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

  /** Server start = resume-or-create for this (user, day); no duplicate rows. */
  const ensureSession = async (): Promise<boolean> => {
    if (sessionRef.current) return true;
    if (!dataset || !contract || requestBusy.current) return false;
    requestBusy.current = true; setBusy(true); setError('');
    const token = op.current;
    try {
      const result = await replayRequest<{ session: ReplaySession; capabilities: ReplayCapabilities }>({ action: 'start', datasetId: dataset.id, contractId: contract.id, cursor });
      if (token !== op.current) return false;
      cloudReady.current = true;
      setSession(result.session); sessionRef.current = result.session; setCaps(result.capabilities);
      setInitialCash(Number(result.session.initial_cash)); setActions(result.session.state.actions); actionsRef.current = result.session.state.actions;
      local.current = { v: 1, actions: result.session.state.actions, initialCash: Number(result.session.initial_cash), cursor: clock.current?.index ?? cursor, speed, timeframe, contractId, sessionId: result.session.id };
      return true;
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not start replay.'); return false; }
    finally { requestBusy.current = false; setBusy(false); }
  };

  const appendAction = (action: ReplayAction) => {
    const current = local.current;
    if (!dataset || !current) return;
    try {
      const next = appendLocalReplayAction(current.initialCash, actionsRef.current, dataset, current.cursor, action);
      actionsRef.current = next; current.actions = next; setActions(next); scheduleSync();
      toast.success(action.type === 'close' ? 'Position closed' : `${action.side === 'buy' ? 'Buy' : 'Sell'} order filled`);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Replay order failed.'); }
  };
  const order = async (side: 'buy' | 'sell') => {
    if (!sessionRef.current && !(await ensureSession())) return;
    const current = local.current;
    if (current) appendAction({ id: crypto.randomUUID(), type: 'open', index: current.cursor, contractId: current.contractId, side, lots });
  };
  const exit = (position: ReplayPosition) => { if (local.current) appendAction({ id: crypto.randomUUID(), type: 'close', index: local.current.cursor, contractId: position.contractId, positionId: position.id }); };
  const seek = (index: number) => { pause(); const next = clampReplayCursor(index, timeline.length); clock.current?.seek(next); setCursor(next); if (local.current) local.current.cursor = next; scheduleSync(); };
  const selectContract = (id: string) => { setContractId(id); if (local.current) local.current.contractId = id; scheduleSync(); };
  const setLocalSpeed = (value: number) => { const next = Math.min(value, caps.maxSpeed); setSpeed(next); if (local.current) local.current.speed = next; if (playing) clock.current?.play(next); scheduleSync(); };
  const setLocalTimeframe = (value: number) => { setTimeframe(value); if (local.current) local.current.timeframe = value; scheduleSync(); };
  const togglePlay = () => {
    if (playing) { pause(); scheduleSync(); return; }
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
    try {
      await replayRequest({ action: 'delete', sessionId: id });
      setCatalog(current => current ? { ...current, sessions: current.sessions.filter(item => item.id !== id) } : current);
      if (sessionRef.current?.id === id) { if (dataset) removeLocalReplay(user.id, dataset.id); setSession(null); sessionRef.current = null; setActions([]); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not delete the saved session.'); }
  };
  const openSaved = (item: ReplaySavedSession) => {
    if (item.underlying && item.underlying !== symbol) { pendingResume.current = item.id; onSymbolChange(item.underlying); return; }
    void resumeSession(item.id);
  };

  // Shared option chain at the replayed bar: same model + inputs that priced the dataset's option bars.
  const optionExpiries = useMemo(() => [...new Set((dataset?.contracts ?? []).filter(item => item.kind === 'options').map(item => item.expiry))], [dataset]);
  const futureContracts = useMemo(() => (dataset?.contracts ?? []).filter(item => item.kind === 'futures'), [dataset]);
  const chainExpiry = contract?.kind === 'options' ? contract.expiry : optionExpiries[0];
  const reference = dataset?.underlyingReference[cursor];
  const chainRows = useMemo(() => {
    if (!dataset?.market || !reference || !chainExpiry || kind !== 'options') return [];
    const inst = findInstrument(dataset.market.symbol);
    if (!inst) return [];
    const strikes = new Set(dataset.contracts.filter(item => item.kind === 'options' && item.expiry === chainExpiry).map(item => Number(item.strike)));
    try { return analyticalProvider.computeChain(inst, chainExpiry, replayMarket(dataset.market, reference.close, reference.time), 40).filter(row => strikes.has(row.strike)); }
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
  const sessions = dedupeSessions(catalog?.sessions ?? []);
  const lotsValid = Number.isInteger(lots) && lots >= 1 && lots <= 100;

  if (!user) return <p className="p-5 text-sm text-muted-foreground">Sign in to replay past F&O sessions.</p>;

  const chooseMode = (next: Kind) => { setShowIntro(false); if (next !== kind) switchKind(next); window.setTimeout(() => setCalendarOpen(true), 180); };

  return <div className="replay-workspace relative min-w-0">
    {showIntro && (
      <div className="absolute inset-0 z-30 flex items-center justify-center bg-background/70 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Choose replay mode">
        <div className="glass-card-strong w-full max-w-sm rounded-3xl p-5">
          <div className="mb-4 flex items-center justify-between">
            <div><h2 className="text-base font-semibold">Replay Mode</h2><p className="text-xs text-muted-foreground">Pick a segment, then a past trading day.</p></div>
            <Button variant="ghost" size="icon" className="min-h-11 min-w-11 rounded-full" aria-label="Close" onClick={() => setShowIntro(false)}><X /></Button>
          </div>
          <div className="grid gap-2.5">
            <Button variant="outline" className="h-auto justify-start gap-3 rounded-2xl p-4" onClick={() => chooseMode('futures')}><CandlestickChart className="!h-7 !w-7 text-primary" /><span className="text-left"><span className="block text-base font-semibold">Futures</span><span className="block text-xs text-muted-foreground">Replay index/stock futures bar-by-bar</span></span></Button>
            <Button variant="outline" className="h-auto justify-start gap-3 rounded-2xl p-4" onClick={() => chooseMode('options')}><GitBranch className="!h-7 !w-7 text-primary" /><span className="text-left"><span className="block text-base font-semibold">Options</span><span className="block text-xs text-muted-foreground">Replay the model option chain and trade strikes</span></span></Button>
          </div>
          <p className="mt-4 text-[11px] text-muted-foreground">Prices are model estimates on real underlying candles. Virtual practice only.</p>
        </div>
      </div>
    )}
    {/* Top row: instrument + date */}
    <div className="replay-glass flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
      <div className="min-w-0 flex-1 basis-36 sm:max-w-56"><AppSelect compact searchable placeholder="F&O instrument" value={symbol} disabled={busy} onChange={value => onSymbolChange(value)} options={fnoInstrumentOptions(instruments)} /></div>
      <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
        <PopoverTrigger asChild><Button variant="outline" aria-label="Replay date" className="min-h-11 shrink-0 justify-start gap-2 text-xs" disabled={busy || loading || !catalog}><CalendarDays />{dataset ? dayLabel(dataset.date) : 'Pick a date'}</Button></PopoverTrigger>
        <PopoverContent align="start" className="w-auto max-w-[min(92vw,340px)] p-0">
          <Calendar mode="single" defaultMonth={dataset ? new Date(`${dataset.date}T12:00:00`) : undefined} selected={dataset && !dataset.synthetic ? new Date(`${dataset.date}T12:00:00`) : undefined}
            disabled={date => !availableDates.has(ymdOf(date))}
            onSelect={date => { if (!date) return; const day = days.find(item => item.trading_date === ymdOf(date)); setCalendarOpen(false); if (day) void openDay(day.id, catalog?.sessions ?? []); }} />
          <p className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">{days.length ? `${dayLabel(days[days.length - 1].trading_date)} – ${dayLabel(days[0].trading_date)} · ${days.filter(day => day.stored).length} verified saved days. Other dates require a successful history load.` : 'No historical dates available.'}</p>
          {samples.length > 0 && <div className="border-t border-border px-3 py-2"><p className="mb-1 text-[11px] font-medium text-warning">Dev fallback · synthetic, not market data</p>{samples.map(day => <Button key={day.id} variant="ghost" size="sm" className="min-h-11 w-full justify-start text-xs" onClick={() => { setCalendarOpen(false); void openDay(day.id, catalog?.sessions ?? []); }}>{dayLabel(day.trading_date)} · Synthetic sample</Button>)}</div>}
        </PopoverContent>
      </Popover>
      {dataset && <span className={cn('shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px]', dataset.synthetic ? 'bg-warning/15 text-warning' : 'bg-gain/15 text-gain')}>{dataset.synthetic ? 'Synthetic sample' : `Real · ${dataset.intervalSeconds / 60}m`}</span>}
    </div>

    {loading && <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="animate-spin" />Loading {symbol} history…</p>}
    {unavailable && <div className="m-3 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm text-warning">{unavailable} <Button variant="link" className="h-auto p-0 text-sm" onClick={() => void refreshCatalog()}>Retry</Button>{samples.length > 0 && <> · <Button variant="link" className="h-auto p-0 text-sm" onClick={() => void openDay(samples[0].id, catalog?.sessions ?? [])}>Open synthetic sample</Button></>}</div>}
    {!loading && catalog && !days.length && !samples.length && <p className="p-4 text-sm text-muted-foreground">No replayable sessions are available for {symbol} yet.</p>}

    {dataset && contract && <>
      <p className={cn('border-b border-border px-3 py-1.5 text-[11px] leading-snug', dataset.synthetic ? 'text-warning' : 'text-muted-foreground')}>
        {dataset.synthetic
          ? 'SYNTHETIC DEV SAMPLE — not market data. Shown only because no real day is saved for this instrument.'
          : `${dataset.source}. Futures/options are model estimates on these candles${dataset.market ? ` (IV ${(dataset.market.iv * 100).toFixed(1)}% ${dataset.market.ivSource === 'india_vix' ? `India VIX ${dataset.market.ivAsOf ?? ''}` : dataset.market.ivSource === 'historical_realized' ? `realized to ${dataset.market.ivAsOf ?? ''}` : 'default'})` : ''}.`}
        {dataset.missingIntervals.length > 0 && <span className="text-warning"> Missing candles: {dataset.missingIntervals.slice(0, 6).join(', ')}{dataset.missingIntervals.length > 6 ? '…' : ''}</span>}
      </p>

      {/* Contract row */}
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <div className="flex rounded-full bg-muted/60 p-1" role="group" aria-label="Contract type">
          {(['futures', 'options'] as const).map(value => <Button variant="ghost" key={value} type="button" aria-pressed={kind === value} onClick={() => switchKind(value)} className={cn('min-h-11 rounded-full px-3 text-xs', kind === value ? 'bg-primary/15 text-primary' : 'text-muted-foreground')}>{value === 'futures' ? 'Futures' : 'Options'}</Button>)}
        </div>
        <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto scrollbar-thin" role="group" aria-label="Expiry">
          {(kind === 'futures' ? futureContracts.map(item => ({ key: item.id, expiry: item.expiry, active: item.id === contractId, onClick: () => selectContract(item.id) }))
            : optionExpiries.map(expiry => ({ key: expiry, expiry, active: chainExpiry === expiry, onClick: () => pickOptionExpiry(expiry) })))
            .map(item => <Button variant="ghost" key={item.key} type="button" aria-pressed={item.active} onClick={item.onClick} className={cn('min-h-11 shrink-0 rounded-full border px-3 text-xs', item.active ? 'border-primary bg-primary/15 text-primary' : 'border-border text-muted-foreground')}>{fmtReplayExpiry(item.expiry)}</Button>)}
        </div>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-2 px-3 pb-2">
        <div className="min-w-0"><h2 className="break-words text-sm font-semibold">{contract.symbol}</h2><p className="text-[11px] text-muted-foreground">Lot {contract.lotSize} · {replayTime(timestamp)} IST · completed bar</p></div>
        <span className="font-mono text-lg font-semibold tabular-nums">{bar ? replayMoney(bar.close) : 'No bar'}</span>
      </div>

      <div className="flex min-w-0 gap-1 overflow-x-auto border-y border-border px-3 py-1">{REPLAY_TIMEFRAMES.filter(value => value >= dataset.intervalSeconds && value % dataset.intervalSeconds === 0).map(value => <Button key={value} variant={timeframe === value ? 'secondary' : 'ghost'} size="sm" className="min-h-11 shrink-0" onClick={() => setLocalTimeframe(value)}>{timeframeLabel(value)}</Button>)}</div>
      <div className="replay-canvas-size"><ReplayChart dataset={dataset} contract={contract} timestamp={timestamp} timeframe={timeframe} userId={user.id} advanced={caps.advanced} positions={chartPositions} pnl={chartPnl} netLots={chartNetLots} fills={chartFills} /></div>

      {/* Scrubber + transport */}
      <div className="replay-glass space-y-2 border-t border-border px-3 py-2">
        <Slider aria-label="Replay position" min={0} max={Math.max(1, timeline.length - 1)} step={1} value={[cursor]} onValueChange={values => seek(values[0])} onValueCommit={values => seek(values[0])} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Reset to session start" aria-label="Reset to session start" onClick={() => seek(replayStartCursor(timeline.length))}><RotateCcw /></Button>
            <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Step back" aria-label="Step back one bar" onClick={() => seek(Math.max(0, cursor - 1))} disabled={cursor === 0}><ChevronsLeft /></Button>
            <Button size="icon" className="min-h-11 min-w-11" title={playing ? 'Pause' : 'Play'} aria-label={playing ? 'Pause replay' : 'Play replay'} onClick={() => void togglePlay()} disabled={(!playing && cursor === timeline.length - 1)}>{playing ? <Pause /> : <Play />}</Button>
            <Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Step forward" aria-label="Step forward one bar" onClick={() => seek(Math.min(timeline.length - 1, cursor + 1))} disabled={cursor === timeline.length - 1}><SkipForward /></Button>
          </div>
          <div className="flex items-center gap-2"><span className="text-[11px] tabular-nums text-muted-foreground">{cursor + 1}/{timeline.length}</span><AppSelect value={String(speed)} onChange={value => setLocalSpeed(Number(value))} options={REPLAY_SPEEDS.filter(value => value <= caps.maxSpeed).map(value => ({ value: String(value), label: `${value}x` }))} className="w-20" disabled={busy} /></div>
        </div>
        {cursor === timeline.length - 1 && <p className="text-xs text-muted-foreground">End of session.</p>}
      </div>

      {/* Order row at the cursor bar */}
      <div className="space-y-2 border-t border-border px-3 py-3">
        <div className="grid grid-cols-[1fr_148px_1fr] items-center gap-2">
          <Button className="replay-buy min-h-12 rounded-full" disabled={busy || !bar || !lotsValid} onClick={() => void order('buy')}>{busy && <Loader2 className="animate-spin" />}Buy</Button>
          <div className="replay-glass flex min-w-0 items-center rounded-full"><Button variant="ghost" size="icon" className="min-h-11 min-w-11 shrink-0 rounded-full" aria-label="Decrease lots" disabled={busy || lots <= 1} onClick={() => setLots(value => Math.max(1, value - 1))}><Minus /></Button><input aria-label="Order lots" type="number" min={1} max={100} step={1} value={lots} onChange={event => setLots(Number(event.target.value))} className="min-h-11 w-full min-w-0 bg-transparent text-center text-sm font-semibold text-foreground" /><Button variant="ghost" size="icon" className="min-h-11 min-w-11 shrink-0 rounded-full" aria-label="Increase lots" disabled={busy || lots >= 100} onClick={() => setLots(value => Math.min(100, value + 1))}><Plus /></Button></div>
          <Button className="replay-sell min-h-12 rounded-full" disabled={busy || !bar || !lotsValid} onClick={() => void order('sell')}>Sell</Button>
        </div>
        <p className="text-center text-[11px] text-muted-foreground">{lotsValid ? lots * contract.lotSize : 0} units · fills at {bar ? replayMoney(bar.close) : '—'} ({replayTime(timestamp)} close) · full-notional virtual collateral</p>
        {session && <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
          <div><span className="text-muted-foreground">Cash</span><p className="mt-0.5 font-semibold tabular-nums">{replayMoney(ledger?.cash ?? 0)}</p></div>
          <div><span className="text-muted-foreground">Realized</span><p className={cn('mt-0.5 font-semibold tabular-nums', (stats?.realized ?? 0) < 0 ? 'text-loss' : 'text-gain')}>{replayMoney(stats?.realized ?? 0)}</p></div>
          <div><span className="text-muted-foreground">Unrealized</span><p className={cn('mt-0.5 font-semibold tabular-nums', unrealized < 0 ? 'text-loss' : 'text-gain')}>{replayMoney(unrealized)}</p></div>
          <Button variant="outline" className="min-h-11 rounded-full" onClick={() => { pause(); setPositionsOpen(true); }}>Positions ({ledger?.positions.length ?? 0} / {ledger?.trades.length ?? 0} closed)</Button>
        </div>}
        <p className="text-[10px] leading-relaxed text-muted-foreground">Completed historical bar close · {replayMoney(dataset.execution.feePerOrder)} practice fee per order · replay cash is separate from your portfolio and live F&O practice.</p>
      </div>

      {kind === 'options' && reference && <section className="border-t border-border" aria-label="Replay option chain">
        <p className="px-3 pt-2 text-[11px] text-muted-foreground">At {replayTime(reference.time)} IST · tap a premium to chart and trade it</p>
        {chainRows.length ? <OptionChainTable rows={chainRows} spot={reference.close} change={dataset.market?.prevClose ? ((reference.close - dataset.market.prevClose) / dataset.market.prevClose) * 100 : null} iv={dataset.market?.iv ?? null} onPick={pickOption} /> : <p className="p-3 text-xs text-muted-foreground">Option chain unavailable for this expiry.</p>}
      </section>}
      {ledger && <ReplayPositions open={positionsOpen} onClose={() => setPositionsOpen(false)} ledger={ledger} dataset={dataset} timestamp={timestamp} onExit={exit} busy={busy} />}
    </>}

    {error && <div role="alert" className="mx-3 my-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"><span>{error}</span><Button variant="outline" size="sm" className="min-h-11" onClick={() => void refreshCatalog()}>Retry</Button></div>}

    {sessions.length > 0 && <section className="border-t border-border px-3 py-3" aria-label="Saved replay sessions">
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
    </section>}
  </div>;
}
