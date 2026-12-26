// Replay mode of the single F&O screen (also mounted by Charts F&O mode). Real past sessions
// replay the underlying's completed candles; futures/option bars come from the shared model
// with live contract specs, so the same OptionChainTable serves live and replay.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, CalendarDays, CandlestickChart, ChevronsUpDown, CircleHelp, ClipboardList, Gauge, GitBranch, History, Loader2, Minus, Pause, Play, Plus, Rewind, Settings2, SkipBack, SkipForward, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { promptAuth } from '@/lib/guestMode';
import { AppSelect } from '@/components/ui/app-select';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Segmented } from '@/components/ui/segmented';
import { Slider } from '@/components/ui/slider';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import ReplayChart, { type ChartFill, type ReplayMarks } from '@/components/replay/ReplayChart';
import ReplayPositions, { replayMoney, replayTime, signedMoney } from '@/components/replay/ReplayPositions';
import ReplaySettingsSheet from '@/components/replay/ReplaySettingsSheet';
import { ReplayContractSheet, ReplayGuideSheet, ReplaySeekSheet, ReplaySessionsSheet, ReplaySpeedSheet } from '@/components/replay/ReplaySheets';
import { haptics } from '@/lib/haptics';
import { changeTone } from '@/lib/change';
import OptionChainTable from '@/components/fno/OptionChainTable';
import '@/components/replay/replay.css';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscription } from '@/hooks/useSubscription';
import { useIsMobile } from '@/hooks/use-mobile';
import { replayInstrumentOptions, useFnoRuntimeConfig } from '@/lib/fno/config';
import { registerOfflineReplay } from '@/lib/replay/offline';
import { appendLocalReplayAction, clampReplayCursor, readLocalReplay, writeLocalReplay, removeLocalReplay, localReplayDays, localReplaySummary, type LocalReplayRecord } from '@/lib/replay/local';
import { applyReplayOverrides, readReplayOverrides, writeReplayOverrides, type ReplayOverrides } from '@/lib/replay/settings';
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
  /** Set where replay is the whole screen: phones then get a back button instead of the tab bar. */
  onBack?: () => void;
}

type OpenSheet = 'positions' | 'contract' | 'seek' | 'speed' | 'sessions' | 'settings' | 'guide' | null;
const compactMoney = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', notation: 'compact', maximumFractionDigits: 2, signDisplay: 'exceptZero' });

const REPLAY_WHITELIST = new Set(['NIFTY', 'BANKNIFTY', 'SENSEX']);

export default function ReplayPanel({ symbol, onSymbolChange, initialKind = 'futures', initialSessionId = null, onBack }: Props) {
  const { user } = useAuth();
  const { plan } = useSubscription();
  const isMobile = useIsMobile();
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
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [orderType, setOrderType] = useState<'market' | 'limit'>('market');
  const [limitText, setLimitText] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState('');
  const [calendarOpen, setCalendarOpen] = useState(false);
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
  // The whole screen on phones, like the live terminal: the tab bar and the floating assistant step aside.
  const wholeScreen = isMobile && !!user && !!onBack;
  useEffect(() => {
    if (!wholeScreen) return;
    document.body.classList.add('fno-terminal-open');
    return () => document.body.classList.remove('fno-terminal-open');
  }, [wholeScreen]);
  const clock = useRef<ReplayClock | null>(null);
  const openDate = useRef<string | null>(null);
  if (dataset) openDate.current = dataset.date;
  const op = useRef(0);
  const requestBusy = useRef(false);
  const sessionRef = useRef<ReplaySession | null>(null);
  const catalogRef = useRef<ReplayCatalog | null>(null);
  catalogRef.current = catalog;
  const pendingResume = useRef<string | null>(initialSessionId);
  sessionRef.current = session;
  actionsRef.current = actions;
  local.current = session ? { v: 1, actions, initialCash, cursor, speed, timeframe, contractId, sessionId: session.id, ...(note ? { note } : {}) } : null;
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
    setNote(restored?.note ?? '');
    // Clamp the restored cursor to the loaded dataset; the [timeline] effect rebuilds the clock at this index.
    setCursor(clampReplayCursor(restored?.cursor ?? saved.cursor, replayTimeline(data).length));
    const nextCursor = clampReplayCursor(restored?.cursor ?? saved.cursor, replayTimeline(data).length);
    const nextContract = savedContract?.id ?? defaultContract(data, kind, nextCursor)?.id ?? '';
    const record: LocalReplayRecord = { v: 1, actions: currentActions, initialCash: cash, cursor: nextCursor, speed: Math.min(restored?.speed ?? Number(saved.speed), nextCaps.maxSpeed), timeframe: restored?.timeframe ?? saved.timeframe, contractId: nextContract, sessionId: activeSession.id, ...(restored?.note ? { note: restored.note } : {}) };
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
      // Another index is shown on the day that was open, when that day is there.
      const first = result.days.find(day => day.trading_date === openDate.current) ?? result.days.find(day => day.stored) ?? result.days[0] ?? result.samples[0];
      if (first) await openDay(first.id, result.sessions);
      else { setDataset(null); setSession(null); }
    } catch (e) { if (token === op.current) { setError(e instanceof Error ? e.message : 'Replay catalog unavailable.'); setLoading(false); } }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, symbol]);
  useEffect(() => { void refreshCatalog(); }, [refreshCatalog, plan]);

  const appendAction = (action: ReplayAction, message?: string): boolean => {
    const current = local.current;
    if (!dataset || !tunedDataset || !current) return false;
    try {
      // Use the tuned dataset so the fill is priced with the user's brokerage
      // and (for margin) their locked collateral — the ledger stays consistent
      // with what the UI shows.
      const next = appendLocalReplayAction(current.initialCash, actionsRef.current, tunedDataset, current.cursor, action);
      actionsRef.current = next; current.actions = next; setActions(next); saveDevice();
      if (message !== undefined) { if (message) toast.success(message); return true; }
      if (action.type === 'limit' && rebuildReplayLedger(current.initialCash, next, tunedDataset, current.cursor).orders?.some(o => o.id === action.id)) {
        toast.success(`${action.side === 'buy' ? 'Buy' : 'Sell'} limit order placed`, { description: `It waits for ${replayMoney(action.price ?? 0)}.` });
        return true;
      }
      const heldLots = (l: typeof ledger) => (l?.positions ?? []).filter(p => p.contractId === action.contractId).reduce((sum, p) => sum + (p.side === 'buy' ? p.lots : -p.lots), 0);
      const before = heldLots(ledger), sent = (action.side === 'buy' ? 1 : -1) * (action.lots ?? 0), after = before + sent;
      const matched = action.type !== 'close' && before * sent < 0;
      toast.success(action.type === 'close' || (matched && after === 0) ? 'Position closed'
        : !matched ? `${action.side === 'buy' ? 'Buy' : 'Sell'} order filled`
        : after * before > 0 ? `${Math.abs(sent)} lot${Math.abs(sent) === 1 ? '' : 's'} closed, ${Math.abs(after)} still open`
        : `Position closed, ${Math.abs(after)} lot${Math.abs(after) === 1 ? '' : 's'} ${after > 0 ? 'bought' : 'sold'}`);
      return true;
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Replay order failed.'); return false; }
  };
  const limitPrice = Number(limitText) > 0 ? Number(limitText) : null;
  const order = (side: 'buy' | 'sell') => {
    const current = local.current;
    if (!current) return;
    const base = { id: crypto.randomUUID(), index: current.cursor, contractId: current.contractId, side, lots };
    if (orderType === 'market') { appendAction({ ...base, type: 'open', match: true }); return; }
    if (limitPrice === null) { toast.error('Enter a limit price.'); return; }
    appendAction({ ...base, type: 'limit', price: limitPrice });
  };
  const exit = (position: ReplayPosition) => { if (local.current) appendAction({ id: crypto.randomUUID(), type: 'close', index: local.current.cursor, contractId: position.contractId, positionId: position.id }); };
  const exitAll = (positions: ReplayPosition[]) => {
    const closed = positions.filter(p => local.current && appendAction({ id: crypto.randomUUID(), type: 'close', index: local.current.cursor, contractId: p.contractId, positionId: p.id }, '')).length;
    if (closed) toast.success(closed === 1 ? 'Position closed' : `${closed} positions closed`);
  };
  const cancelOrder = (id: string, orderContract: string) => { if (local.current) appendAction({ id: crypto.randomUUID(), type: 'cancel', index: local.current.cursor, contractId: orderContract, positionId: id }, 'Order cancelled'); };
  const protect = (protectedContract: string, stop: number | undefined, target: number | undefined) => { if (local.current) appendAction({ id: crypto.randomUUID(), type: 'protect', index: local.current.cursor, contractId: protectedContract, stop, target }, stop || target ? 'Levels saved' : 'Levels removed'); };
  const changeNote = (text: string) => { setNote(text); if (local.current) { local.current.note = text; saveDevice(); } };
  const restartDay = () => {
    const current = local.current;
    if (!current) return;
    pause(); actionsRef.current = []; current.actions = []; setActions([]);
    seek(replayStartCursor(timeline.length));
  };

  // Tells when a candle has filled a waiting order or reached a level, also while other sheets are open.
  const before = useRef<{ cursor: number; ledger: typeof ledger; session?: string }>({ cursor: 0, ledger: null });
  useEffect(() => {
    const last = before.current;
    before.current = { cursor: safeCursor, ledger, session: sessionId };
    if (!ledger || !last.ledger || last.session !== sessionId || safeCursor !== last.cursor + 1) return;
    for (const t of ledger.trades) {
      if (!t.reason || t.exitTime !== timestamp) continue;
      haptics.success();
      toast(t.reason === 'stop' ? 'Stop-loss reached' : 'Target reached', { description: `${t.symbol} closed at ${replayMoney(t.exit)}, ${signedMoney(t.netPnl)}.` });
    }
    for (const o of last.ledger.orders ?? []) {
      if (ledger.orders?.some(x => x.id === o.id)) continue;
      const filled = ledger.positions.some(p => p.contractId === o.contractId && p.side === o.side) || ledger.trades.some(t => t.contractId === o.contractId && t.exitTime === timestamp);
      if (filled) { haptics.success(); toast.success('Limit order filled', { description: `${o.side === 'buy' ? 'Bought' : 'Sold'} ${o.lots} lot${o.lots === 1 ? '' : 's'} of ${o.symbol}.` }); }
      else toast.error('Limit order ended', { description: `There was not enough cash for ${o.symbol}.` });
    }
  }, [ledger, safeCursor, sessionId, timestamp]);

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
    setError('');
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

  const held = useMemo(() => (ledger && contract ? ledger.positions.filter(p => p.contractId === contract.id) : []), [ledger, contract]);
  const chartNetLots = held.reduce((sum, p) => sum + (p.side === 'buy' ? p.lots : -p.lots), 0);
  const chartPnl = useMemo(() => (dataset ? held.reduce((sum, p) => sum + (replayUnrealized(p, tunedDataset ?? dataset, timestamp) ?? 0), 0) : 0), [held, dataset, tunedDataset, timestamp]);
  const openPnl = useMemo(() => (ledger && dataset ? ledger.positions.reduce((sum, p) => sum + (replayUnrealized(p, tunedDataset ?? dataset, timestamp) ?? 0), 0) : 0), [ledger, dataset, tunedDataset, timestamp]);
  const marks: ReplayMarks = {
    position: held.length && chartNetLots ? {
      netLots: chartNetLots, avgPrice: held.reduce((sum, p) => sum + p.entry * p.lots, 0) / held.reduce((sum, p) => sum + p.lots, 0),
      pnlLabel: signedMoney(chartPnl), profit: chartPnl >= 0, onExit: () => exitAll(held),
    } : null,
    lines: contract ? [
      ...(ledger?.orders ?? []).filter(o => o.contractId === contract.id).map(o => ({ id: o.id, side: o.side, price: o.price, lots: o.lots })),
      ...(held[0]?.stop ? [{ id: 'stop', side: 'sell' as const, price: held[0].stop, lots: held[0].lots, label: 'SL' }] : []),
      ...(held[0]?.target ? [{ id: 'target', side: 'buy' as const, price: held[0].target, lots: held[0].lots, label: 'Target' }] : []),
    ] : [],
    onMove: (id, price) => {
      if (id === 'stop') protect(contractId, price, held[0]?.target);
      else if (id === 'target') protect(contractId, held[0]?.stop, price);
      else {
        const waiting = ledger?.orders?.find(o => o.id === id);
        if (!waiting || !local.current) return;
        if (appendAction({ id: crypto.randomUUID(), type: 'cancel', index: local.current.cursor, contractId, positionId: id }, '')) appendAction({ id: crypto.randomUUID(), type: 'limit', index: local.current.cursor, contractId, side: waiting.side, lots: waiting.lots, price }, 'Limit price changed');
      }
    },
    onRemove: id => { if (id === 'stop') protect(contractId, undefined, held[0]?.target); else if (id === 'target') protect(contractId, held[0]?.stop, undefined); else cancelOrder(id, contractId); },
    draftLimit: orderType === 'limit' ? limitPrice : null,
    onDraftLimit: price => setLimitText(price.toFixed(2)),
  };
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

  const back = onBack && <button type="button" onClick={onBack} aria-label="Back" className="grid h-11 w-11 shrink-0 place-items-center rounded-full active:scale-95"><ArrowLeft className="h-5 w-5" /></button>;

  if (!user) return (
    <div className="flex min-h-[60dvh] flex-col">
      <div className="px-2 pt-1">{back}</div>
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-5 text-center text-sm text-muted-foreground">
        <p>Sign in to replay past F&O sessions.</p>
        <Button className="min-h-11" onClick={() => promptAuth()}>Sign in</Button>
      </div>
    </div>
  );

  const chooseMode = (next: Kind) => { setShowIntro(false); if (next !== kind) switchKind(next); window.setTimeout(() => setCalendarOpen(true), 180); };
  const atEnd = timeline.length > 0 && safeCursor === timeline.length - 1;
  const nextDay = dataset && atEnd ? days.filter(d => !d.synthetic && d.trading_date > dataset.date).sort((x, y) => x.trading_date.localeCompare(y.trading_date))[0] : undefined;
  const openNextDay = () => { if (nextDay) void openDay(nextDay.id, catalog?.sessions ?? []); };

  const pillClass = 'flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border/50 bg-card/80 px-3.5 text-[13px] font-medium tabular-nums text-foreground active:scale-[0.98] disabled:opacity-50';
  const dateText = dataset ? new Date(`${dataset.date}T12:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'Pick a day';
  const datePicker = (
      <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
        <PopoverTrigger asChild><button type="button" aria-label={`Replay date, ${dateText}`} className={pillClass} disabled={busy || loading || !catalog}><CalendarDays className="h-4 w-4 text-muted-foreground" aria-hidden />{dateText}</button></PopoverTrigger>
        <PopoverContent align="start" className="w-auto max-w-[96vw] rounded-2xl p-0">
          <Calendar mode="single" defaultMonth={dataset ? new Date(`${dataset.date}T12:00:00`) : undefined} selected={dataset && !dataset.synthetic ? new Date(`${dataset.date}T12:00:00`) : undefined}
            captionLayout="dropdown-buttons" fromYear={2024} toYear={new Date().getFullYear()}
            classNames={{ cell: 'h-11 w-11 relative p-0 text-center', day: 'h-11 w-11 rounded-md p-0 text-sm', head_cell: 'w-11 text-xs text-muted-foreground', nav_button: 'h-11 w-11 inline-flex items-center justify-center rounded-md border border-border', vhidden: 'sr-only', caption_dropdowns: 'flex items-center justify-center gap-2 px-11', dropdown_month: 'relative', dropdown_year: 'relative', dropdown: 'absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0', caption_label: 'flex min-h-11 items-center gap-1 text-sm font-medium', dropdown_icon: 'h-3 w-3' }}
            disabled={date => !completedReplayDate(ymdOf(date), Date.now(), days.some(d => d.trading_date === ymdOf(date) && d.stored)) || (!caps.advanced && !availableDates.has(ymdOf(date)))}
            onSelect={date => { if (!date) return; const day = days.find(item => item.trading_date === ymdOf(date)); setCalendarOpen(false); void openDay(day?.id ?? historicalDatasetId(symbol, ymdOf(date)), catalog?.sessions ?? []); }} />
          <p className="border-t border-border px-3 py-2 text-[11px] text-muted-foreground">{caps.advanced ? 'Completed trading days. Very old days may not be available.' : 'Your plan includes the most recent trading days.'}</p>
          {samples.length > 0 && <div className="border-t border-border px-3 py-2"><p className="mb-1 text-[11px] font-medium text-warning">Made-up sample, not market data</p>{samples.map(day => <Button key={day.id} variant="ghost" size="sm" className="min-h-11 w-full justify-start text-xs" onClick={() => { setCalendarOpen(false); void openDay(day.id, catalog?.sessions ?? []); }}>{dayLabel(day.trading_date)} · Sample</Button>)}</div>}
        </PopoverContent>
      </Popover>
  );

  const instrumentPicker = <AppSelect compact placeholder="Index" value={symbol} disabled={busy} onChange={value => onSymbolChange(value)} options={replayInstrumentOptions(instruments)} />;
  const introDialog = showIntro && (
        <div className="fixed inset-0 z-[190] flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Choose replay mode">
          <div className="w-full max-w-sm rounded-3xl border border-border/60 bg-card p-5 shadow-2xl">
            <div className="mb-3 flex items-start justify-between">
              <div>
                <h1 className="text-base font-semibold">Replay trading</h1>
                <p className="mt-0.5 text-[12px] text-muted-foreground">What do you want to practise?</p>
              </div>
              <Button variant="ghost" size="icon" className="min-h-10 min-w-10 rounded-full" aria-label="Close" onClick={() => setShowIntro(false)}><X className="h-4 w-4" /></Button>
            </div>
            <div className="grid gap-2">
              {([['futures', CandlestickChart, 'Futures', 'Trade the index future of a past day.'], ['options', GitBranch, 'Options', 'Trade calls and puts from the option chain.']] as const).map(([value, Icon, title, text]) => (
                <button key={value} type="button" className="flex min-h-16 items-center gap-3 rounded-2xl border border-border/60 bg-background/60 px-4 text-left transition-colors hover:border-primary/40 hover:bg-primary/5 active:scale-[0.99]" onClick={() => chooseMode(value)}>
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary"><Icon className="h-5 w-5" /></span>
                  <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-foreground">{title}</span><span className="block text-[12px] text-muted-foreground">{text}</span></span>
                </button>
              ))}
            </div>
            <p className="mt-4 rounded-xl bg-muted/40 px-3 py-2 text-[11px] leading-snug text-muted-foreground">The index candles are real. Futures and option prices are calculated from them and are not exchange trades.</p>
          </div>
        </div>
      );
  const statusMessages = <>
    {loading && <p className="flex items-center gap-2 p-4 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />Loading {symbol} history…</p>}
    {unavailable && <div className="m-3 rounded-2xl border border-warning/40 bg-warning/10 p-3 text-sm text-warning">{unavailable} <Button variant="link" className="h-auto p-0 text-sm" onClick={() => void refreshCatalog()}>Retry</Button>{samples.length > 0 && <> · <Button variant="link" className="h-auto p-0 text-sm" onClick={() => void openDay(samples[0].id, catalog?.sessions ?? [])}>Open a sample</Button></>}</div>}
    {!loading && catalog && !days.length && !samples.length && <p className="p-4 text-sm text-muted-foreground">There are no days to replay for {symbol} yet.</p>}
  </>;
  const errorAlert = error && <div role="alert" className="mx-3 my-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"><span>{error}</span><Button variant="outline" size="sm" className="min-h-11" onClick={() => void refreshCatalog()}>Retry</Button></div>;
  const orderPrice = orderType === 'limit' ? limitPrice : bar?.close ?? null;
  const required = orderPrice && lotsValid ? orderPrice * lots * (contract?.lotSize ?? 0) * (tunedDataset?.execution.collateral === 'margin' ? (tunedDataset.execution.marginPct ?? 0.12) : 1) : null;
  const canOrder = !!session && !!bar && lotsValid && (orderType === 'market' || limitPrice !== null);

  const expiries = kind === 'futures' ? futureContracts.map(c => c.expiry) : optionExpiries;
  const activeExpiry = kind === 'futures' ? contract?.expiry : chainExpiry;
  const pickExpiry = (expiry: string) => { if (kind === 'options') pickOptionExpiry(expiry); else { const target = futureContracts.find(c => c.expiry === expiry); if (target) selectContract(target.id); } };
  const prevClose = dataset?.market?.prevClose;
  const chain = reference ? {
    rows: chainRows, spot: reference.close, iv: dataset?.market?.iv ?? null, onPick: pickOption,
    change: prevClose ? ((reference.close - prevClose) / prevClose) * 100 : null, changePoints: prevClose ? reference.close - prevClose : null,
  } : null;
  const source = dataset && (dataset.synthetic
    ? 'This is a made-up sample day, not market data. It is only shown because no real day is saved for this index.'
    : <>{dataset.source}. Futures and options are calculated from these candles{dataset.market ? ` with ${(dataset.market.iv * 100).toFixed(1)}% volatility (${dataset.market.ivSource === 'india_vix' ? 'India VIX' : dataset.market.ivSource === 'historical_realized' ? 'from past prices' : 'standard value'}${dataset.market.ivAsOf ? `, ${dataset.market.ivAsOf}` : ''})` : ''}.{dataset.missingIntervals.length > 0 && <span className="text-warning"> Missing candles: {dataset.missingIntervals.slice(0, 6).join(', ')}{dataset.missingIntervals.length > 6 ? '…' : ''}</span>}</>);
  const openCount = ledger?.positions.length ?? 0;
  const sessionLine = ledger ? [dataset?.date && replayTime(timestamp), `${openCount} open`, `${ledger.trades.length} closed`, signedMoney((stats?.realized ?? 0) + openPnl)].filter(Boolean).join(' · ') : '';

  const sheets = dataset && contract && ledger && <>
    <ReplayPositions open={sheet === 'positions'} onClose={() => setSheet(null)} title={`${symbol}, ${dayLabel(dataset.date)}`} ledger={ledger} dataset={tunedDataset ?? dataset} timestamp={timestamp} onExit={exit} onExitAll={() => exitAll(ledger.positions)} onProtect={protect} onCancelOrder={cancelOrder} note={note} onNote={changeNote} />
    <ReplayContractSheet open={sheet === 'contract'} onClose={() => setSheet(null)} symbols={replayInstrumentOptions(instruments)} symbol={symbol} onSymbol={value => { if (value !== symbol) onSymbolChange(value); }} kind={kind} onKind={switchKind} expiries={expiries} expiry={activeExpiry} onExpiry={pickExpiry} chain={kind === 'options' ? chain : null} />
    <ReplaySeekSheet open={sheet === 'seek'} onClose={() => setSheet(null)} index={safeCursor} count={timeline.length} time={replayTime(timestamp)} onSeek={index => seek(index, false)} onCommit={index => seek(index)} onStart={() => seek(replayStartCursor(timeline.length))} />
    <ReplaySpeedSheet open={sheet === 'speed'} onClose={() => setSheet(null)} speeds={REPLAY_SPEEDS.filter(value => value <= caps.maxSpeed)} speed={speed} limited={!caps.advanced} onSpeed={setLocalSpeed} />
    <ReplaySettingsSheet open={sheet === 'settings'} onOpenChange={open => setSheet(open ? 'settings' : null)} value={overrides} onChange={next => { writeReplayOverrides(next); setOverrides(next); }} />
    <ReplayGuideSheet open={sheet === 'guide'} onClose={() => setSheet(null)} source={source} />
  </>;
  const sessionsSheet = <ReplaySessionsSheet open={sheet === 'sessions'} onClose={() => setSheet(null)} sessions={sessions} openId={session?.id} openSummary={sessionLine} busy={busy} onOpen={openSaved} onDelete={id => void deleteSession(id)} onPickDay={() => window.setTimeout(() => setCalendarOpen(true), 250)} onRestart={restartDay} />;

  const contractButton = contract && (
    <button type="button" onClick={() => setSheet('contract')} aria-label={`${contract.symbol}, change contract`} className="flex min-h-11 min-w-0 items-center gap-1 text-[14px] font-semibold">
      <span className="truncate">{contract.symbol}</span><ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  );
  const playPill = nextDay
    ? <button type="button" className={cn(pillClass, 'border-primary/30 bg-primary/15 text-primary')} disabled={loading} onClick={openNextDay}><SkipForward className="h-4 w-4" aria-hidden />Next day</button>
    : <button type="button" className={cn(pillClass, 'border-primary/30 bg-primary/15 text-primary')} disabled={!playing && atEnd} onClick={togglePlay}>{playing ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}{playing ? 'Pause' : 'Play'}</button>;
  const pills = (
    <>
      {datePicker}
      <button type="button" className={cn(pillClass, openCount > 0 && (openPnl < 0 ? 'border-loss/40 text-loss' : openPnl > 0 ? 'border-gain/40 text-gain' : ''))} onClick={() => setSheet('positions')} aria-label={`Positions, ${openCount} open`}><ClipboardList className="h-4 w-4" aria-hidden />{openCount ? compactMoney.format(openPnl) : 'Positions'}</button>
      <button type="button" className={pillClass} onClick={() => setSheet('speed')} aria-label={`Speed, ${speed}x`}><Gauge className="h-4 w-4 text-muted-foreground" aria-hidden />{speed}x</button>
      <button type="button" className={pillClass} onClick={() => { pause(); setSheet('seek'); }}><Rewind className="h-4 w-4 text-muted-foreground" aria-hidden />Go to candle</button>
      <button type="button" className={pillClass} onClick={() => setSheet('sessions')}><History className="h-4 w-4 text-muted-foreground" aria-hidden />Sessions</button>
      <button type="button" className={pillClass} onClick={() => setSheet('settings')}><Settings2 className="h-4 w-4 text-muted-foreground" aria-hidden />Settings</button>
    </>
  );

  const pickOrderType = (type: 'market' | 'limit') => { setOrderType(type); if (type === 'limit' && !limitPrice && bar) setLimitText(bar.close.toFixed(2)); };
  const nudge = (by: number) => { if (contract) setLimitText(Math.max(contract.tickSize, (limitPrice ?? bar?.close ?? 0) + by * contract.tickSize * (contract.kind === 'futures' ? 20 : 5)).toFixed(2)); };
  const ticket = contract && (
    <div className="space-y-2">
      <div className="flex min-h-9 items-center justify-between gap-2 text-[12px] tabular-nums">
        <button type="button" onClick={() => setSheet('positions')} className="min-h-9 shrink-0 text-muted-foreground">Net <span className={cn('font-semibold', changeTone(chartNetLots))}>{chartNetLots > 0 ? '+' : ''}{chartNetLots} lot{Math.abs(chartNetLots) === 1 ? '' : 's'}</span></button>
        <button type="button" onClick={() => setSheet('positions')} className="min-h-9 min-w-0 truncate text-muted-foreground">P&L <span className={cn('font-semibold', changeTone(chartPnl))}>{held.length ? signedMoney(chartPnl) : '—'}</span></button>
        <Segmented compact label="Order type" value={orderType} onChange={pickOrderType} options={[{ key: 'market', label: 'Market' }, { key: 'limit', label: 'Limit' }]} className="w-[148px] shrink-0" />
      </div>
      {orderType === 'limit' && (
        <div className="flex h-11 items-center rounded-2xl border border-border/60 bg-card/70">
          <button type="button" aria-label="Lower the limit price" onClick={() => nudge(-1)} className="grid h-11 w-12 place-items-center text-muted-foreground"><Minus className="h-4 w-4" /></button>
          <label className="flex min-w-0 flex-1 items-center justify-center gap-1.5 text-[12px] text-muted-foreground">Limit ₹<input inputMode="decimal" aria-label="Limit price" value={limitText} onChange={e => setLimitText(e.target.value.replace(/[^0-9.]/g, ''))} className="w-24 bg-transparent text-[15px] font-semibold tabular-nums text-foreground outline-none" /></label>
          <button type="button" aria-label="Raise the limit price" onClick={() => nudge(1)} className="grid h-11 w-12 place-items-center text-muted-foreground"><Plus className="h-4 w-4" /></button>
        </div>
      )}
      <div className="replay-trade-strip grid grid-cols-[minmax(0,1fr)_132px_minmax(0,1fr)] items-stretch gap-2">
        <Button variant="outline" className="replay-buy h-14 flex-col gap-0 rounded-2xl px-1" disabled={!canOrder} onClick={() => order('buy')}>
          <span className="text-[15px] font-semibold">Buy</span>
          <span className="text-[11px] font-normal tabular-nums opacity-80">{required !== null ? `Needs ${wholeRupees(required)}` : 'Replay'}</span>
        </Button>
        <div className="replay-quantity grid grid-cols-[40px_minmax(0,1fr)_40px] items-center rounded-2xl border border-border bg-card">
          <button type="button" className="grid h-full w-full place-items-center text-muted-foreground disabled:opacity-40" aria-label="Decrease lots" disabled={lots <= 1} onClick={() => setLots(value => Math.max(1, value - 1))}><Minus className="h-4 w-4" /></button>
          <div className="min-w-0 text-center">
            <span className="block truncate text-[17px] font-semibold leading-6 tabular-nums">{lotsValid ? lots * contract.lotSize : 0}</span>
            <label className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
              <input aria-label="Order lots" type="number" inputMode="numeric" min={1} max={100} step={1} value={lots} onChange={event => setLots(Number(event.target.value))} className="h-5 w-6 bg-transparent p-0 text-right text-[11px] tabular-nums" />
              {lots === 1 ? 'lot' : 'lots'}
            </label>
          </div>
          <button type="button" className="grid h-full w-full place-items-center text-muted-foreground disabled:opacity-40" aria-label="Increase lots" disabled={lots >= 100} onClick={() => setLots(value => Math.min(100, value + 1))}><Plus className="h-4 w-4" /></button>
        </div>
        <Button variant="outline" className="replay-sell h-14 flex-col gap-0 rounded-2xl px-1" disabled={!canOrder} onClick={() => order('sell')}>
          <span className="text-[15px] font-semibold">Sell</span>
          <span className="text-[11px] font-normal tabular-nums opacity-80">{required !== null ? `Needs ${wholeRupees(required)}` : 'Replay'}</span>
        </Button>
      </div>
    </div>
  );

  const dayOpen = contract?.bars[0]?.open;
  const dayChange = bar && dayOpen ? bar.close - dayOpen : null;
  const chartHeader = isMobile && contract && (
    <div className="pointer-events-none text-[12px] leading-4">
      <button type="button" onClick={() => setSheet('contract')} aria-label={`${contract.symbol}, change contract`} className="pointer-events-auto flex min-h-7 max-w-full items-center gap-1 text-[14px] font-semibold text-foreground"><span className="truncate">{contract.symbol}</span><ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden /><span className="shrink-0 font-normal text-muted-foreground">{timeframeLabel(timeframe)}</span></button>
      <p className="tabular-nums"><span className="font-semibold text-foreground">{bar ? replayMoney(bar.close) : '—'}</span>{dayChange !== null && dayOpen && <span className={changeTone(dayChange)}> {signedMoney(dayChange)} ({((dayChange / dayOpen) * 100).toFixed(2)}%)</span>} <span className="text-muted-foreground">{replayTime(timestamp)}</span>{dataset?.synthetic && <span className="text-warning"> Sample</span>}</p>
    </div>
  );
  const replayChart = dataset && contract && (
    <div className="replay-canvas-size"><ReplayChart dataset={dataset} contract={contract} timestamp={timestamp} timeframe={timeframe} userId={user.id} advanced={caps.advanced} marks={marks} fills={chartFills} contextBars={contextBars} timeframeControls={isMobile ? timeframeStrip : undefined} header={chartHeader || undefined} /></div>
  );

  // Phones: one screen. The chart takes what the pinned pills and order ticket leave; everything
  // else (contract, option chain, sessions, positions) opens as a sheet over it.
  if (isMobile) return (
    <div className="replay-workspace replay-phone relative min-w-0">
      {introDialog}
      {replayChart || <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex items-center gap-2 px-2 pt-1">{back}<h1 className="text-[15px] font-semibold">Replay trading</h1></div>
        {statusMessages}{errorAlert}
        {!loading && catalog && <div className="flex flex-wrap gap-2 px-3 pt-2">{datePicker}{sessions.length > 0 && <button type="button" className={pillClass} onClick={() => setSheet('sessions')}><History className="h-4 w-4 text-muted-foreground" aria-hidden />Sessions</button>}</div>}
      </div>}
      {dataset && contract && <div className="replay-dock border-t border-border/60">
        {errorAlert}
        <div className="flex items-center gap-2 pb-1 pl-3 pt-2.5">{playPill}<div className="replay-pills flex min-w-0 flex-1 gap-2 overflow-x-auto pr-3 scrollbar-none">{pills}</div></div>
        <div className="px-3">
          <div className="flex items-center justify-between gap-1">
            {back ? <span className="-ml-2">{back}</span> : <span className="w-9" />}
            {contractButton}
            <button type="button" onClick={() => setSheet('guide')} aria-label="How replay works" className="-mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted-foreground active:scale-95"><CircleHelp className="h-5 w-5" /></button>
          </div>
          {ticket}
        </div>
      </div>}
      {sheets}{sessionsSheet}
    </div>
  );

  return <div className="replay-workspace relative min-w-0">
    {introDialog}
    <div className="replay-glass flex flex-wrap items-center gap-2 border-b border-border/60 px-3 py-2">
      <div className="w-56">{instrumentPicker}</div>
      {dataset && contract ? contractButton : datePicker}
      {contract && <span className="ml-auto text-xl font-semibold tabular-nums">{bar ? replayMoney(bar.close) : '—'}</span>}
      {contract && <span className="text-[12px] tabular-nums text-muted-foreground">Lot {contract.lotSize} · {replayTime(timestamp)} IST{dataset?.synthetic && <span className="text-warning"> · Sample</span>}</span>}
    </div>
    {statusMessages}
    {errorAlert}

    {dataset && contract && <>
      {timeframeStrip}
      {replayChart}
      <div className="replay-dock replay-glass space-y-3 border-y border-border px-4 py-3">
        <div className="flex items-center gap-3 text-[12px] tabular-nums text-muted-foreground"><span>{replayTime(timestamp)}</span><Slider aria-label="Replay position" min={0} max={Math.max(1, timeline.length - 1)} step={1} value={[safeCursor]} onValueChange={values => seek(values[0], false)} onValueCommit={values => seek(values[0])} /><span className="shrink-0">{atEnd ? 'End of the day' : `${safeCursor + 1}/${timeline.length}`}</span></div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="icon" className="min-h-10 min-w-10 rounded-full" aria-label="Step back one candle" disabled={safeCursor === 0} onClick={() => seek(Math.max(0, safeCursor - 1))}><SkipBack /></Button>
          {playPill}
          <Button variant="ghost" size="icon" className="min-h-10 min-w-10 rounded-full" aria-label="Step forward one candle" disabled={atEnd} onClick={() => seek(Math.min(timeline.length - 1, safeCursor + 1))}><SkipForward /></Button>
          {pills}
          <button type="button" onClick={() => setSheet('guide')} className={cn(pillClass, 'ml-auto')}><CircleHelp className="h-4 w-4 text-muted-foreground" aria-hidden />Guide</button>
        </div>
        <div className="mx-auto w-full max-w-xl">{ticket}</div>
      </div>
      {kind === 'options' && chain && <section className="border-t border-border" aria-label="Replay option chain">
        <p className="px-3 pt-2 text-[12px] text-muted-foreground">Prices at {replayTime(timestamp)} IST. Tap one to chart and trade it.</p>
        {chainRows.length ? <OptionChainTable rows={chain.rows} spot={chain.spot} change={chain.change} changePoints={chain.changePoints} iv={chain.iv} source="replay" onPick={pickOption} /> : <p className="p-3 text-xs text-muted-foreground">There are no option prices for this expiry.</p>}
      </section>}
    </>}
    {sheets}{sessionsSheet}
  </div>;
}
