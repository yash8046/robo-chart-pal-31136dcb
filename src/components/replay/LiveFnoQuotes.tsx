import { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AppSelect } from '@/components/ui/app-select';
import { supabase } from '@/integrations/supabase/client';
import type { FnoSnapshot, LiveKind } from '../../../supabase/functions/fno-live/quotes';
import type { FnoLiveResult } from '../../../supabase/functions/fno-live/result';

export default function LiveFnoQuotes({ kind }: { kind: LiveKind }) {
  const [underlying, setUnderlying] = useState('NIFTY');
  const [snapshot, setSnapshot] = useState<FnoSnapshot | null>(null);
  const [expiry, setExpiry] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState('');
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const sequence = useRef(0);
  const load = async () => {
    const token = ++sequence.current;
    setBusy(true); setError(''); setUnavailable(''); setSnapshot(null); setRetryAt(0);
    try {
      const { data, error: failure } = await supabase.functions.invoke('fno-live', { body: { kind, underlying } });
      if (failure) {
        const response = (failure as { context?: Response }).context;
        const payload = response ? await response.json().catch(() => null) : null;
        throw new Error(payload?.error ?? 'Contract data unavailable.');
      }
      if (data?.error) throw new Error(data.error);
      if (token !== sequence.current) return;
      const result = data as FnoLiveResult;
      if (result.status === 'unavailable') {
        setUnavailable(result.message);
        setRetryAt(Date.now() + result.retryAfterSeconds * 1000);
        setNow(Date.now());
        return;
      }
      if (result.status !== 'available' || !Array.isArray(result.snapshot?.quotes)) throw new Error('Contract data unavailable.');
      setSnapshot(result.snapshot); setExpiry(result.snapshot.quotes[0]?.expiry ?? '');
    } catch (failure) { if (token === sequence.current) setError(failure instanceof Error ? failure.message : 'Contract data unavailable.'); }
    finally { if (token === sequence.current) setBusy(false); }
  };
  useEffect(() => {
    void load();
    return () => { sequence.current += 1; };
    // Manual refresh only; never poll or feed live quotes to replay fills.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, underlying]);
  useEffect(() => {
    if (!retryAt) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= retryAt) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);
  const retrySeconds = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const expiries = [...new Set(snapshot?.quotes.map(quote => quote.expiry) ?? [])];
  const rows = useMemo(() => snapshot?.quotes.filter(quote => quote.expiry === expiry).sort((a, b) => (a.strike ?? 0) - (b.strike ?? 0)) ?? [], [snapshot, expiry]);
  return <section className="p-3 sm:p-5">
    <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
      <h2 className="mr-auto text-base font-semibold">{kind === 'options' ? 'Options' : 'Futures'} quotes</h2>
      <AppSelect value={underlying} onChange={setUnderlying} disabled={busy} className="w-36" options={['NIFTY','BANKNIFTY'].map(value => ({ value, label: value }))} />
      <Button variant="outline" size="icon" className="min-h-11 min-w-11" aria-label="Refresh contract quotes" title="Refresh contract quotes" disabled={busy || retrySeconds > 0} onClick={() => void load()}><RefreshCw className={busy ? 'animate-spin' : ''} /></Button>
    </div>
    {busy && <p role="status" className="py-5 text-sm text-muted-foreground">Loading contract quotes…</p>}
    {error && <p role="alert" className="py-5 text-sm text-destructive">{error}</p>}
    {unavailable && <div role="status" className="space-y-3 py-5"><p className="text-sm text-muted-foreground">{unavailable}</p><Button variant="outline" className="min-h-11" disabled={busy || retrySeconds > 0} onClick={() => void load()}><RefreshCw />{retrySeconds > 0 ? `Retry in ${retrySeconds}s` : 'Retry'}</Button><p className="text-xs text-muted-foreground">No contract prices received.</p></div>}
    {snapshot && <>
      <p className="py-3 text-xs text-muted-foreground">{snapshot.source} · As of {snapshot.sourceTimestamp} IST</p>
      <AppSelect value={expiry} onChange={setExpiry} className="mb-3 max-w-56" options={expiries.map(value => ({ value, label: value }))} />
      <div className="overflow-x-auto"><table className="w-full text-right text-xs tabular-nums"><thead><tr className="border-b border-border text-muted-foreground"><th className="py-3 text-left">Contract</th><th className="px-2">Premium / Price ₹</th><th className="px-2">OI</th><th className="px-2">Volume</th></tr></thead><tbody>{rows.map(quote => <tr key={quote.id} className="border-b border-border/50"><td className="py-3 text-left font-medium">{quote.strike === null ? underlying : `${quote.strike} ${quote.optionType}`}</td><td className="px-2">{quote.price.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td><td className="px-2">{quote.openInterest?.toLocaleString('en-IN') ?? '—'}</td><td className="px-2">{quote.volume?.toLocaleString('en-IN') ?? '—'}</td></tr>)}</tbody></table></div>
    </>}
  </section>;
}