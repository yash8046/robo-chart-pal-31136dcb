import { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/app-select';
import { supabase } from '@/integrations/supabase/client';
import type { Contract, ContractKind, DataResult, Instrument } from '../../../supabase/functions/_shared/fno/model';

type ViewResult = DataResult & { expiries?: string[]; pagination?: { nextOffset: number | null } };
const number = (value: number | null | undefined) => value == null ? '—' : value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const timestamp = (value: string) => new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: false });
function Leg({ contract }: { contract?: Contract }) {
  return <div className="space-y-1"><div className="font-medium">{number(contract?.ltp)}</div><div className="text-muted-foreground">Δ {number(contract?.change)} · {number(contract?.changePercent)}%</div><div>OI {number(contract?.oi)} · ΔOI {number(contract?.oiChange)}</div><div className="text-muted-foreground">Vol {number(contract?.volume)} · IV {number(contract?.iv)}</div><div className="text-muted-foreground">Bid {number(contract?.bid)} / Ask {number(contract?.ask)}</div></div>;
}
export default function LiveFnoQuotes({ kind }: { kind: ContractKind }) {
  const [underlying, setUnderlying] = useState('NIFTY');
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [result, setResult] = useState<ViewResult | null>(null);
  const [expiry, setExpiry] = useState('');
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const sequence = useRef(0);
  const request = async (body: Record<string, unknown>) => {
    const { data, error: failure } = await supabase.functions.invoke('fno-live', { body });
    if (failure) {
      const response = (failure as { context?: Response }).context;
      const payload = response ? await response.json().catch(() => null) : null;
      throw new Error(payload?.error ?? 'Contract data unavailable.');
    }
    if (data?.error) throw new Error(data.error);
    return data;
  };
  useEffect(() => {
    let active = true;
    void request({ operation: 'underlyings' }).then(data => { if (active) setInstruments(Array.isArray(data.instruments) ? data.instruments : []); }).catch(() => {});
    return () => { active = false; };
  }, []);
  const load = async () => {
    const token = ++sequence.current;
    setBusy(true); setError('');
    try {
      const data = await request({ operation: kind === 'options' ? 'option-chain' : 'futures', kind, underlying, ...(expiry ? { expiry } : {}), offset, limit: 50 }) as ViewResult;
      if (token !== sequence.current) return;
      if (!['available','degraded','unavailable'].includes(data?.status)) throw new Error('Contract response unavailable.');
      setResult(data); setNow(Date.now());
      setRetryAt(Date.now() + data.retryAfterSeconds * 1000);
    } catch (failure) { if (token === sequence.current) setError(failure instanceof Error ? failure.message : 'Contract data unavailable.'); }
    finally { if (token === sequence.current) setBusy(false); }
  };
  useEffect(() => {
    setResult(null);
    void load();
    return () => { sequence.current += 1; };
    // Cached views refresh on demand; no per-second backend or upstream polling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, underlying, expiry, offset]);
  useEffect(() => {
    if (!retryAt) return;
    const timer = window.setInterval(() => {
      const current = Date.now(); setNow(current);
      if (current >= retryAt) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);
  const retrySeconds = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const snapshot = result && 'snapshot' in result ? result.snapshot : null;
  const expiries = result?.expiries ?? [];
  const groups = useMemo(() => {
    const map = new Map<number, { CE?: Contract; PE?: Contract }>();
    for (const row of snapshot?.contracts ?? []) {
      if (row.strike === null || !row.optionType || row.expiry !== (expiry || expiries[0])) continue;
      map.set(row.strike, { ...map.get(row.strike), [row.optionType]: row });
    }
    return [...map.entries()].sort((a,b) => a[0] - b[0]);
  }, [snapshot, expiry, expiries]);
  const options = instruments.length ? instruments.map(row => ({ value: row.symbol, label: row.name })) : ['NIFTY','HDFCBANK'].map(value => ({ value, label: value }));
  return <section className="p-3 sm:p-5">
    <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
      <h2 className="mr-auto text-base font-semibold">{kind === 'options' ? 'Options' : 'Futures'} quotes</h2>
      <AppSelect value={underlying} onChange={value => { setUnderlying(value); setExpiry(''); setOffset(0); }} disabled={busy} className="w-36" options={options} />
      <Button variant="outline" size="icon" className="min-h-11 min-w-11" aria-label="Refresh contract quotes" title="Refresh contract quotes" disabled={busy || retrySeconds > 0} onClick={() => void load()}><RefreshCw className={busy ? 'animate-spin' : ''} /></Button>
    </div>
    {busy && <p role="status" className="py-5 text-sm text-muted-foreground">Loading contract quotes…</p>}
    {error && <p role="alert" className="py-5 text-sm text-destructive">{error}</p>}
    {result?.status === 'unavailable' && <div role="status" className="space-y-3 py-5"><p className="text-sm text-muted-foreground">{result.message}</p><Button variant="outline" className="min-h-11" disabled={busy || retrySeconds > 0} onClick={() => void load()}><RefreshCw />{retrySeconds > 0 ? `Retry in ${retrySeconds}s` : 'Retry'}</Button><p className="text-xs text-muted-foreground">No contract prices received.</p></div>}
    {snapshot && result && 'freshness' in result && <>
      <div className="space-y-1 py-3 text-xs text-muted-foreground"><p>{snapshot.source} · {result.freshness.stale ? 'Stale' : result.freshness.delayed ? 'Delayed' : 'Snapshot'}{result.freshness.marketClosed ? ' · Market closed' : ''}{snapshot.quality === 'partial' ? ' · Partial data' : ''}</p><p>Exchange: {timestamp(snapshot.exchangeAt)} IST</p><p>Received: {timestamp(snapshot.ingestedAt)} IST · Age {Math.floor((now - Date.parse(snapshot.exchangeAt)) / 60000)} min</p>{result.status === 'degraded' && result.message && <p role="status">{result.message}</p>}</div>
      <AppSelect value={expiry || expiries[0] || ''} onChange={value => { setExpiry(value); setOffset(0); }} className="mb-3 max-w-56" options={expiries.map(value => ({ value, label: value }))} />
      <div className="overflow-x-auto"><table className="w-full text-right text-xs tabular-nums"><thead><tr className="border-b border-border text-muted-foreground">{kind === 'options' ? <><th className="py-3 text-left">CE · ₹</th><th className="px-2">Strike</th><th className="px-2">PE · ₹</th></> : <><th className="py-3 text-left">Contract</th><th className="px-2">Price / Statistics</th></>}</tr></thead><tbody>
      {kind === 'options' ? groups.map(([strike, legs]) => <tr key={strike} className="border-b border-border/50"><td className="min-w-32 py-3 text-left"><Leg contract={legs.CE} /></td><td className="px-2 font-semibold">{number(strike)}</td><td className="min-w-32 py-3"><Leg contract={legs.PE} /></td></tr>) : snapshot.contracts.filter(row => !expiry || row.expiry === expiry).map(row => <tr key={row.id} className="border-b border-border/50"><td className="max-w-40 break-words py-3 text-left">{row.id}<div className="text-muted-foreground">{row.expiry} · Lot {number(row.lotSize)}</div></td><td className="px-2 py-3"><Leg contract={row} /></td></tr>)}
      </tbody></table></div>
      {snapshot.contracts.length === 0 && <p role="status" className="py-5 text-sm text-muted-foreground">No available contracts for this expiry.</p>}
      <div className="flex justify-end gap-2 py-3"><Button variant="outline" size="icon" aria-label="Previous strikes" disabled={busy || offset === 0} onClick={() => setOffset(Math.max(0, offset - 50))}><ChevronLeft /></Button><Button variant="outline" size="icon" aria-label="Next strikes" disabled={busy || result.pagination?.nextOffset == null} onClick={() => { const next = result.pagination?.nextOffset; if (next != null) setOffset(next); }}><ChevronRight /></Button></div>
    </>}
  </section>;
}
