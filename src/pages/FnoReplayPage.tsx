import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFeatureEnabled } from '@/lib/featureFlags';
import FnoDisabled from '@/components/fno/FnoDisabled';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CalendarDays, CandlestickChart, ChevronsLeft, GitBranch, Layers, Loader2, Pause, Play, RotateCcw, Save, SkipForward, SlidersHorizontal, Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/app-select';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Slider } from '@/components/ui/slider';
import DesktopLayout from '@/components/DesktopLayout';
import BrandLogo from '@/components/BrandLogo';
import ReplayChart from '@/components/replay/ReplayChart';
import ReplayPositions, { replayMoney, replayTime } from '@/components/replay/ReplayPositions';
import ReplayOptionChain from '@/components/replay/ReplayOptionChain';
import '@/components/replay/replay.css';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscription } from '@/hooks/useSubscription';
import { loadReplayDataset, replayRequest, type ReplayCatalog } from '@/lib/replay/repository';
import { exactReplayBar, rebuildReplayLedger, ReplayClock, replayStatistics, replayTimeline, replayUnrealized, REPLAY_SPEEDS, REPLAY_TIMEFRAMES } from '../../supabase/functions/_shared/replay/engine';
import type { ReplayAction, ReplayCapabilities, ReplayDataset, ReplayPosition, ReplaySession } from '../../supabase/functions/_shared/replay/types';

const timeframeLabel = (seconds: number) => seconds === 86400 ? '1D' : seconds === 3600 ? '1H' : `${seconds / 60}m`;

export default function FnoReplayPage({ chartMode = false }: { chartMode?: boolean }) {
  const { kind: routeKind } = useParams();
  const [params] = useSearchParams();
  const kind = (chartMode ? params.get('kind') : routeKind) === 'options' ? 'options' : 'futures';
  const base = chartMode ? `/charts?market=fno&kind=${kind}` : `/fno/${kind}`;
  const fnoEnabled = useFeatureEnabled('fno_enabled', true);
  if (!fnoEnabled) return <FnoDisabled />;
  // Old live-quote links open the model option chain (the NSE website feed stays disabled).
  if (params.get('feed') === 'live') return <Navigate to={`/fno/market?tab=${kind === 'options' ? 'chain' : 'futures'}`} replace />;
  return <ReplayWorkspace chartMode={chartMode} />;
}

function ReplayWorkspace({ chartMode = false }: { chartMode?: boolean }) {
  const { kind: routeKind } = useParams();
  const [searchParams] = useSearchParams();
  const kind = chartMode ? (searchParams.get('kind') === 'options' ? 'options' : 'futures') : routeKind;
  const resumeId = searchParams.get('session');
  const mode = kind === 'options' ? 'options' : 'futures';
  const { user } = useAuth();
  const { plan } = useSubscription();
  const [catalog, setCatalog] = useState<ReplayCatalog | null>(null);
  const [dataset, setDataset] = useState<ReplayDataset | null>(null);
  const [session, setSession] = useState<ReplaySession | null>(null);
  const [caps, setCaps] = useState<ReplayCapabilities>({ maxSpeed: 1, plan: 'starter', advanced: false });
  const [selectedDataset, setSelectedDataset] = useState('');
  const [contractId, setContractId] = useState('');
  const [cursor, setCursor] = useState(0);
  const [timeframe, setTimeframe] = useState(60);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [lots, setLots] = useState(1);
  const [positionsOpen, setPositionsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const clock = useRef<ReplayClock | null>(null);
  const operation = useRef(0);
  const requestBusy = useRef(false);
  const sessionRef = useRef<ReplaySession | null>(null);
  const resumedId = useRef('');
  const restoredDataset = useRef('');
  sessionRef.current = session;

  const refreshCatalog = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    setLoading(true); setError('');
    try { const result = await replayRequest<ReplayCatalog>({ action: 'catalog' }); setCatalog(result); setCaps(result.capabilities); setSelectedDataset(current => current || result.datasets[0]?.id || ''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Replay catalog unavailable.'); }
    finally { setLoading(false); }
  }, [user]);
  useEffect(() => { refreshCatalog(); }, [refreshCatalog, plan]);
  useEffect(() => {
    if (!kind || !selectedDataset || !user) return;
    if (restoredDataset.current === selectedDataset) { restoredDataset.current = ''; return; }
    const token = ++operation.current;
    clock.current?.pause(); setPlaying(false); setSession(null); setDataset(null); setLoading(true); setError('');
    loadReplayDataset(user.id, selectedDataset).then(data => {
      if (token !== operation.current) return;
      const contract = data.contracts.find(item => item.kind === mode);
      if (!contract) throw new Error('No supported contracts are available for this date.');
      setDataset(data); setContractId(contract.id); setCursor(0); setTimeframe(data.intervalSeconds); setSpeed(1);
    }).catch(e => { if (token === operation.current) setError(e.message); }).finally(() => { if (token === operation.current) setLoading(false); });
    return () => { operation.current += 1; };
  }, [kind, mode, selectedDataset, user]);

  const timeline = useMemo(() => dataset ? replayTimeline(dataset) : [], [dataset]);
  const contract = dataset?.contracts.find(item => item.id === contractId);
  const timestamp = timeline[cursor] ?? 0;
  const bar = contract ? exactReplayBar(contract, timestamp) : undefined;
  const ledger = useMemo(() => session && dataset ? rebuildReplayLedger(Number(session.initial_cash), session.state.actions, dataset, cursor) : null, [session, dataset, cursor]);
  const stats = ledger ? replayStatistics(ledger) : null;
  const unrealized = ledger && dataset ? ledger.positions.reduce((sum, position) => sum + (replayUnrealized(position, dataset, timestamp) ?? 0), 0) : 0;

  useEffect(() => {
    const next = new ReplayClock(timeline, cursor, index => { setCursor(index); if (index >= timeline.length - 1) setPlaying(false); });
    clock.current = next;
    return () => { next.dispose(); if (clock.current === next) clock.current = null; };
    // One clock per dataset, not per candle or control render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timeline]);
  useEffect(() => { if (speed > caps.maxSpeed) { clock.current?.pause(); setPlaying(false); setSpeed(caps.maxSpeed); } }, [caps.maxSpeed, speed]);
  const pause = () => { clock.current?.pause(); setPlaying(false); };

  const checkpoint = async (changes: { index?: number; speed?: number; contractId?: string; timeframe?: number; order?: ReplayAction } = {}): Promise<boolean> => {
    if (!dataset || !sessionRef.current || requestBusy.current) return false;
    pause(); requestBusy.current = true; setBusy(true); setError('');
    const current = sessionRef.current;
    const index = changes.index ?? cursor;
    try {
      const result = await replayRequest<{ session: ReplaySession; capabilities: ReplayCapabilities }>({ action: 'checkpoint', sessionId: current.id, version: current.version, cursor: index, speed: changes.speed ?? speed, timeframe: changes.timeframe ?? timeframe, contractId: changes.contractId ?? contractId, order: changes.order });
      setSession(result.session); sessionRef.current = result.session; setCaps(result.capabilities); setCursor(index); clock.current?.seek(index); setSpeed(Number(result.session.speed)); setTimeframe(result.session.timeframe); setContractId(result.session.contract_id);
      return true;
    } catch (e) { setError(e instanceof Error ? e.message : 'Replay action failed.'); return false; }
    finally { requestBusy.current = false; setBusy(false); }
  };

  const start = async () => {
    if (!dataset || !contract || requestBusy.current) return;
    requestBusy.current = true; setBusy(true); setError(''); pause();
    try { const result = await replayRequest<{ session: ReplaySession; capabilities: ReplayCapabilities }>({ action: 'start', datasetId: dataset.id, contractId: contract.id, cursor }); setSession(result.session); sessionRef.current = result.session; setCaps(result.capabilities); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not start replay.'); }
    finally { requestBusy.current = false; setBusy(false); }
  };

  const resumeSession = async (id: string) => {
    if (requestBusy.current) return;
    pause(); requestBusy.current = true; setBusy(true); setError('');
    try { const result = await replayRequest<{ session: ReplaySession; dataset: ReplayDataset; capabilities: ReplayCapabilities }>({ action: 'resume', sessionId: id });
      // Cancel any normal date load before restoring the checkpoint.
      operation.current += 1;
      if (selectedDataset !== result.dataset.id) { restoredDataset.current = result.dataset.id; setSelectedDataset(result.dataset.id); }
      setLoading(false);
      setDataset(result.dataset); setContractId(result.session.contract_id); setSession(result.session); sessionRef.current = result.session; setCaps(result.capabilities); setCursor(result.session.cursor); clock.current?.seek(result.session.cursor); setSpeed(Number(result.session.speed)); setTimeframe(result.session.timeframe);
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Saved session unavailable.'); }
    finally { requestBusy.current = false; setBusy(false); }
  };

  useEffect(() => {
    if (!resumeId || !dataset || loading || resumedId.current === resumeId) return;
    resumedId.current = resumeId;
    void resumeSession(resumeId);
    // Resume only once after the initial dataset has settled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeId, dataset, loading]);

  const seek = (index: number) => { pause(); if (session) void checkpoint({ index }); else { clock.current?.seek(index); setCursor(index); } };
  const selectContract = (id: string) => { pause(); if (session) void checkpoint({ contractId: id }); else setContractId(id); };
  const order = (side: 'buy' | 'sell') => void checkpoint({ order: { id: crypto.randomUUID(), type: 'open', index: cursor, contractId, side, lots } });
  const exit = (position: ReplayPosition) => void checkpoint({ contractId: position.contractId, order: { id: crypto.randomUUID(), type: 'close', index: cursor, contractId: position.contractId, positionId: position.id } });
  const togglePlay = async () => {
    if (playing) { pause(); if (session) await checkpoint(); return; }
    if (session && !(await checkpoint())) return;
    if (cursor < timeline.length - 1) { clock.current?.seek(cursor); clock.current?.play(speed); setPlaying(true); }
  };
  useEffect(() => {
    const stop = () => { if (document.hidden) { clock.current?.pause(); setPlaying(false); } };
    document.addEventListener('visibilitychange', stop);
    return () => document.removeEventListener('visibilitychange', stop);
  }, []);

  const contracts = dataset?.contracts.filter(item => item.kind === mode) ?? [];
  const matching = contracts.filter(item => item.underlying === contract?.underlying);
  const expiries = [...new Set(matching.map(item => item.expiry))];
  const strikes = [...new Set(matching.filter(item => item.expiry === contract?.expiry).map(item => item.strike))].filter((strike): strike is number => strike !== undefined);
  const changeSpec = (field: 'underlying' | 'expiry' | 'strike' | 'optionType', value: string) => {
    const chosen = contracts.find(item => item[field] === (field === 'strike' ? Number(value) : value) && (field === 'underlying' || item.underlying === contract?.underlying) && (field === 'underlying' || field === 'expiry' || item.expiry === contract?.expiry) && (field !== 'optionType' || item.strike === contract?.strike) && (field !== 'strike' || item.optionType === contract?.optionType));
    if (chosen) selectContract(chosen.id);
  };

  return <DesktopLayout><main className="replay-workspace flex h-[100dvh] min-w-0 flex-col bg-background safe-area-top pb-[calc(var(--app-safe-area-inset-bottom)+88px)] md:pb-0">
    <header className="replay-glass flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
      <div className="flex min-w-0 items-center gap-2"><Button asChild variant="ghost" size="icon" className="min-h-11 min-w-11" aria-label="Back"><Link to={chartMode ? '/charts' : kind ? '/fno' : '/'}><ArrowLeft /></Link></Button><BrandLogo className="h-7 w-7 shrink-0" /><div className="min-w-0"><h1 className="text-base font-semibold">{kind ? `${mode === 'options' ? 'Options' : 'Futures'} Replay` : 'Futures & Options'}</h1><p className="text-[10px] text-muted-foreground">Algo Insight · Virtual practice</p></div></div>
      {kind ? <Button variant="ghost" size="icon" className="min-h-11 min-w-11 md:hidden" aria-label="Replay settings" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(value => !value)}><SlidersHorizontal /></Button> : <span className="text-xs text-primary">Replay</span>}
    </header>
    {chartMode && <nav aria-label="Chart market" className="replay-glass flex shrink-0 gap-1 border-b border-border px-3 py-1"><Button asChild variant="ghost" className="min-h-11"><Link to="/charts">Stocks / Crypto</Link></Button>{['futures','options'].map(value => <Button key={value} asChild variant={mode === value ? 'secondary' : 'ghost'} className="min-h-11 flex-1"><Link to={`/charts?market=fno&kind=${value}`}>{value === 'futures' ? 'Futures' : 'Options'}</Link></Button>)}</nav>}
    <nav aria-label="F&O data mode" className="flex shrink-0 gap-2 border-b border-border px-3 py-1"><Button variant="secondary" className="min-h-11 flex-1" disabled>Replay</Button><Button asChild variant="ghost" className="min-h-11 flex-1"><Link to={`/fno/market?tab=${mode === 'options' ? 'chain' : 'futures'}`}>Option chain</Link></Button></nav>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      {!kind ? <div className="mx-auto max-w-4xl px-5 py-8"><h2 className="mb-6 text-2xl font-semibold">Futures & Options</h2><Button asChild variant="outline" className="replay-glass mb-4 h-auto w-full justify-start rounded-2xl p-6"><Link to="/fno/market"><Layers className="!h-8 !w-8 text-primary" /><span className="flex-1 text-left"><span className="block text-lg">Option Chain & Practice</span><span className="block text-xs font-normal text-muted-foreground">Live index · model premiums · strategy builder</span></span><ArrowRight /></Link></Button><div className="grid gap-4 sm:grid-cols-2">{([{ to: 'futures', title: 'Futures Replay', icon: CandlestickChart }, { to: 'options', title: 'Options Replay', icon: GitBranch }]).map(item => <Button key={item.to} asChild variant="outline" className="replay-glass h-auto justify-start rounded-lg p-6"><Link to={`/fno/${item.to}`}><item.icon className="!h-8 !w-8 text-primary" /><span className="flex-1 text-left text-lg">{item.title}</span><ArrowRight /></Link></Button>)}</div><p className="mt-5 text-sm text-warning">Production F&O history is not connected. Sample sessions use synthetic prices and illustrative contract specifications.</p><p className="mt-3 text-xs text-muted-foreground">Virtual practice only. Not financial advice. No real-money orders.</p>{catalog?.sessions.length ? <section className="mt-8"><h3 className="mb-3 font-semibold">Recent sessions</h3>{[...new Map([...catalog.sessions].sort((a,b)=>(a.updated_at ?? '').localeCompare(b.updated_at ?? '')).map(item => [item.contract_id, item] as const)).values()].sort((a,b)=>(b.updated_at ?? '').localeCompare(a.updated_at ?? '')).map(item => <Button key={item.id} asChild variant="ghost" className="mb-2 h-auto w-full justify-start whitespace-normal py-3"><Link to={`/fno/${item.contract_id.includes('FUT') ? 'futures' : 'options'}?session=${item.id}`}>{item.contract_id} · bar {item.cursor+1}<ArrowRight /></Link></Button>)}</section> : null}</div> : <div className="mx-auto max-w-[1600px]">
        {loading && <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="animate-spin" />Loading historical replay…</div>}
        {catalog && <div className={`${settingsOpen ? 'grid' : 'hidden'} replay-glass grid-cols-2 gap-2 border-b border-border p-3 md:grid md:grid-cols-4 lg:grid-cols-6`}>
          <div><span className="mb-1 block text-[10px] text-muted-foreground">Dataset</span><AppSelect value={selectedDataset} onChange={id => { pause(); setSelectedDataset(id); }} disabled={busy} options={catalog.datasets.map(item => ({ value: item.id, label: `${item.trading_date} · ${item.synthetic ? 'Sample' : 'Historical'}` }))} /></div>
          <div><span className="mb-1 block text-[10px] text-muted-foreground">Trading date</span><Popover open={calendarOpen} onOpenChange={setCalendarOpen}><PopoverTrigger asChild><Button variant="outline" className="min-h-11 w-full text-xs"><CalendarDays />{dataset?.date ?? 'Select date'}</Button></PopoverTrigger><PopoverContent className="w-auto p-0"><Calendar mode="single" defaultMonth={new Date('2026-10-28T12:00:00')} selected={dataset ? new Date(`${dataset.date}T12:00:00`) : undefined} disabled={date => !catalog.datasets.some(item => item.trading_date === `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`)} onSelect={date => { if (!date) return; const key = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; const item = catalog.datasets.find(row => row.trading_date === key); if (item) setSelectedDataset(item.id); setCalendarOpen(false); }} /></PopoverContent></Popover></div>
          <div><span className="mb-1 block text-[10px] text-muted-foreground">Underlying</span><AppSelect value={contract?.underlying ?? ''} onChange={value => changeSpec('underlying', value)} disabled={busy} options={[...new Set(contracts.map(item => item.underlying))].map(value => ({ value, label: value }))} /></div>
          <div><span className="mb-1 block text-[10px] text-muted-foreground">Expiry</span><AppSelect value={contract?.expiry ?? ''} onChange={value => changeSpec('expiry', value)} disabled={busy} options={expiries.map(value => ({ value, label: value }))} /></div>
          {mode === 'options' && <><div><span className="mb-1 block text-[10px] text-muted-foreground">Strike</span><AppSelect value={String(contract?.strike ?? '')} onChange={value => changeSpec('strike', value)} disabled={busy} options={strikes.map(value => ({ value: String(value), label: String(value) }))} /></div><div className="flex items-end gap-1">{(['CE','PE'] as const).map(value => <Button key={value} variant={contract?.optionType === value ? 'secondary' : 'outline'} className="min-h-11 flex-1" onClick={() => changeSpec('optionType', value)} disabled={busy}>{value === 'CE' ? 'Call' : 'Put'}</Button>)}</div></>}
        </div>}
        {dataset && contract && user && <>
          <div className="border-b border-border px-3 py-1 text-[10px] text-warning">{dataset.synthetic ? 'SYNTHETIC SAMPLE · Prices, expiry and lots are illustrative.' : `${dataset.source} · Validated ${dataset.validatedAt}`}</div>
          {dataset.missingIntervals.length > 0 && <p className="px-4 py-2 text-xs text-warning">Missing intervals: {dataset.missingIntervals.join(', ')}</p>}
          <div className="grid min-w-0 lg:grid-cols-[minmax(0,1fr)_340px]">
            <section className="min-w-0 border-border lg:border-r">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"><div className="min-w-0"><h2 className="break-words text-sm font-semibold">{contract.symbol}</h2><p className="text-[11px] text-muted-foreground">Lot {contract.lotSize} · Multiplier {contract.multiplier} · {replayTime(timestamp)} IST · Completed source bar</p></div><span className="text-lg font-semibold tabular-nums">{bar ? replayMoney(bar.close) : 'Price unavailable'}</span></div>
              <div className="flex gap-1 overflow-x-auto border-y border-border px-3 py-1">{REPLAY_TIMEFRAMES.filter(value => value >= dataset.intervalSeconds && value % dataset.intervalSeconds === 0).map(value => <Button key={value} variant={timeframe === value ? 'secondary' : 'ghost'} size="sm" className="min-h-11 shrink-0" disabled={busy} onClick={() => { pause(); if (session) void checkpoint({ timeframe: value }); else setTimeframe(value); }}>{timeframeLabel(value)}</Button>)}</div>
              <div className="replay-canvas-size"><ReplayChart dataset={dataset} contract={contract} timestamp={timestamp} timeframe={timeframe} userId={user.id} advanced={caps.advanced} /></div>
              <div className="replay-glass space-y-2 border-t border-border px-3 py-2">
                <Slider aria-label="Replay bar" min={0} max={Math.max(1,timeline.length-1)} step={1} value={[cursor]} disabled={busy} onValueChange={values => { pause(); setCursor(values[0]); }} onValueCommit={values => seek(values[0])} />
                <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-1"><Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Reset replay" aria-label="Reset replay" onClick={() => seek(0)} disabled={busy}><RotateCcw /></Button><Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Rewind one bar" aria-label="Rewind one bar" onClick={() => seek(Math.max(0,cursor-1))} disabled={busy || cursor===0}><ChevronsLeft /></Button><Button size="icon" className="min-h-11 min-w-11" title={playing ? 'Pause replay' : 'Play replay'} aria-label={playing ? 'Pause replay' : 'Play replay'} onClick={() => void togglePlay()} disabled={busy || (!playing && cursor===timeline.length-1)}>{playing ? <Pause /> : <Play />}</Button><Button variant="ghost" size="icon" className="min-h-11 min-w-11" title="Next bar" aria-label="Next bar" onClick={() => seek(Math.min(timeline.length-1,cursor+1))} disabled={busy || cursor===timeline.length-1}><SkipForward /></Button></div><div className="flex items-center gap-2"><span className="text-[11px] text-muted-foreground">{cursor+1}/{timeline.length}</span><AppSelect value={String(speed)} onChange={value => { pause(); if (session) void checkpoint({ speed: Number(value) }); else setSpeed(Number(value)); }} options={REPLAY_SPEEDS.filter(value => value<=caps.maxSpeed).map(value => ({ value: String(value), label: `${value}x` }))} className="w-20" disabled={busy} /></div></div>
                {cursor===timeline.length-1 && <p className="text-xs text-muted-foreground">End of historical session.</p>}
              </div>
            </section>
            <aside className="replay-glass space-y-3 border-t border-border p-3 lg:border-t-0 lg:p-4">
              {mode==='options' && <ReplayOptionChain dataset={dataset} contract={contract} timestamp={timestamp} onSelect={selectContract} />}
              <div className="flex items-center justify-between"><h2 className="font-semibold">Virtual order</h2><span className="text-xs text-muted-foreground">{caps.advanced ? 'Pro / Elite' : 'Free / Basic'} · {caps.maxSpeed}x</span></div>
              {!session ? <Button className="min-h-11 w-full" disabled={busy} onClick={() => void start()}>{busy && <Loader2 className="animate-spin" />}Start practice session</Button> : <>
                <div className="grid grid-cols-2 gap-3 text-xs"><div><span className="text-muted-foreground">Available cash</span><p className="mt-1 font-semibold tabular-nums">{replayMoney(ledger?.cash ?? 0)}</p></div><div><span className="text-muted-foreground">Realized P&L</span><p className={`mt-1 font-semibold tabular-nums ${(stats?.realized ?? 0)<0 ? 'text-loss' : 'text-gain'}`}>{replayMoney(stats?.realized ?? 0)}</p></div><div><span className="text-muted-foreground">Unrealized P&L</span><p className={`mt-1 font-semibold tabular-nums ${unrealized<0 ? 'text-loss' : 'text-gain'}`}>{replayMoney(unrealized)}</p></div><div><span className="text-muted-foreground">Open positions</span><p className="mt-1 font-semibold">{ledger?.positions.length ?? 0}</p></div></div>
                <div className="grid grid-cols-[1fr_1.35fr_1fr] items-center gap-2"><Button className="replay-buy min-h-12 rounded-full" disabled={busy || !bar || !Number.isInteger(lots) || lots<1 || lots>100} onClick={() => order('buy')}>Buy</Button><div className="replay-glass flex min-w-0 items-center rounded-full"><Button variant="ghost" size="icon" className="min-h-11 min-w-11 shrink-0 rounded-full" aria-label="Decrease lots" disabled={busy || lots<=1} onClick={() => setLots(value => Math.max(1,value-1))}><Minus /></Button><input aria-label="Order lots" type="number" min={1} max={100} step={1} value={lots} onChange={event => setLots(Number(event.target.value))} className="min-h-11 w-full min-w-0 bg-transparent text-center text-sm font-semibold text-foreground" /><Button variant="ghost" size="icon" className="min-h-11 min-w-11 shrink-0 rounded-full" aria-label="Increase lots" disabled={busy || lots>=100} onClick={() => setLots(value => Math.min(100,value+1))}><Plus /></Button></div><Button variant="destructive" className="replay-sell min-h-12 rounded-full" disabled={busy || !bar || !Number.isInteger(lots) || lots<1 || lots>100} onClick={() => order('sell')}>Sell</Button></div><p className="text-center text-[10px] text-muted-foreground">{Number.isFinite(lots) ? lots*contract.lotSize : 0} units · {lots} lots · Full-notional virtual collateral</p>
                <div className="flex gap-2"><Button variant="outline" className="min-h-11 flex-1 rounded-full" onClick={() => { pause(); setPositionsOpen(true); }}>Replay Positions</Button><Button variant="ghost" size="icon" className="min-h-11 min-w-11 rounded-full" aria-label="Save checkpoint" title="Save checkpoint" disabled={busy} onClick={() => void checkpoint()}><Save /></Button></div>
              </>}
              <p className="text-[10px] leading-relaxed text-muted-foreground">Fills use the last completed source-bar close. Practice fees: {replayMoney(dataset.execution.feePerOrder)} per order; slippage {dataset.execution.slippageBps} bps. Not exchange execution or exchange margin. Regular portfolio cash is unchanged.</p>
              {(() => { const rows = (catalog?.sessions ?? []).filter(item => item.dataset_id===dataset.id && (mode==='futures' ? item.contract_id.includes('FUT') : !item.contract_id.includes('FUT'))); const latest = new Map<string, typeof rows[number]>(); for (const item of rows) { const prev = latest.get(item.contract_id); if (!prev || (item.updated_at ?? '') > (prev.updated_at ?? '')) latest.set(item.contract_id, item); } return [...latest.values()].sort((a,b)=>(b.updated_at ?? '').localeCompare(a.updated_at ?? '')).slice(0,3).map(item => <Button key={item.id} variant="ghost" className="h-auto min-h-11 w-full justify-start whitespace-normal text-left text-xs" disabled={busy} onClick={() => void resumeSession(item.id)}>Resume · {item.contract_id} · bar {item.cursor+1}</Button>); })()}
            </aside>
          </div>
          {ledger && <ReplayPositions open={positionsOpen} onClose={() => setPositionsOpen(false)} ledger={ledger} dataset={dataset} timestamp={timestamp} onExit={exit} busy={busy} />}
        </>}
      </div>}
      {error && <div role="alert" className="mx-4 my-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive"><span>{error}</span><Button variant="outline" size="sm" onClick={() => void refreshCatalog()}>Retry</Button></div>}
      {!user && <p className="p-5 text-sm text-muted-foreground">Sign in to start historical replay trading.</p>}
    </div>
  </main></DesktopLayout>;
}