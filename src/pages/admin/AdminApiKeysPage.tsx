import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Eye, Loader2 } from 'lucide-react';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { useConfirm } from '@/components/admin/useConfirm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { adminFunction, errorMessage, savedRows } from '@/lib/adminRequests';
import { cn } from '@/lib/utils';

type Confirm = ReturnType<typeof useConfirm>['confirm'];
type Env = Record<string, { has_env: boolean; masked: string }>;
/** `saved` has the value only when it is no secret; secrets are read one at a time when an admin asks. */
type Saved = Record<string, { value: string | null; at: string }>;
type Setting = { key: string; label: string; hint: string; secret?: boolean; category: string; check?: (v: string) => string | null };
type Check = { name: string; status: 'ok' | 'fail' | 'skipped'; latency_ms: number; http_status?: number; detail?: string; raw_body?: string };

const https = (v: string) => (/^https:\/\/[^\s/]+/.test(v) ? null : 'The address must start with https://');
// Only settings the server really reads from the table. The table holds more rows that nothing uses.
const EDITABLE: [title: string, settings: Setting[]][] = [
  ['Website payments', [
    { key: 'RAZORPAY_KEY_ID', category: 'razorpay', label: 'Razorpay key ID', hint: 'Starts with rzp_live_ or rzp_test_. It decides if payments are real or a test.', check: (v) => (/^rzp_(live|test)_\w+$/.test(v) ? null : 'A Razorpay key ID starts with rzp_live_ or rzp_test_.') },
    { key: 'RAZORPAY_KEY_SECRET', category: 'razorpay', label: 'Razorpay key secret', hint: 'Must belong to the key ID above.', secret: true },
    { key: 'RAZORPAY_WEBHOOK_SECRET', category: 'razorpay', label: 'Razorpay webhook secret', hint: 'The same text as in the webhook settings of Razorpay.', secret: true },
  ]],
  ['Market data', [
    { key: 'YAHOO_FINANCE_BASE', category: 'market', label: 'Yahoo Finance address', hint: 'Change it to https://query2.finance.yahoo.com if the first one is down.', check: https },
    { key: 'BINANCE_BASE', category: 'market', label: 'Binance address', hint: 'For example https://api1.binance.com if the first one is down.', check: https },
  ]],
  ['Scheduled jobs', [
    { key: 'cron_secret', category: 'cron', label: 'Job secret', hint: 'Lets the scheduled jobs call the server. A new value works for all jobs at once.', secret: true, check: (v) => (v.length >= 24 ? null : 'Use at least 24 characters.') },
  ]],
];
const SERVER_ONLY: [label: string, keys: string[]][] = [
  ['Google Play purchases', ['GOOGLE_PLAY_SERVICE_ACCOUNT_JSON']],
  ['Google Play renewal messages', ['GOOGLE_PLAY_PUBSUB_AUDIENCE', 'GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT']],
  ['Apple purchases', ['APPLE_BUNDLE_ID', 'APPLE_ISSUER_ID', 'APPLE_KEY_ID', 'APPLE_PRIVATE_KEY']],
  ['Push notifications', ['FIREBASE_SERVICE_ACCOUNT_JSON']],
  ['Emails', ['RESEND_API_KEY']],
  ['Stock logos', ['FIRECRAWL_API_KEY']],
];
const GATEWAYS = [
  { id: 'lovable', label: 'Lovable (normal)', url: 'https://ai.gateway.lovable.dev/v1' },
  { id: 'openrouter', label: 'OpenRouter', url: 'https://openrouter.ai/api/v1' },
  { id: 'custom', label: 'Another gateway', url: '' },
] as const;

const setting = (key: string, value: string | null, category: string, secret: boolean) => ({ key, value, category, is_secret: secret });
const saveSettings = (rows: ReturnType<typeof setting>[]) => savedRows(supabase.from('api_settings').upsert(rows, { onConflict: 'key' }).select('key'));

export default function AdminApiKeysPage() {
  const { confirm, dialog } = useConfirm();
  const [saved, setSaved] = useState<Saved | null>(null);
  const [env, setEnv] = useState<Env | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [open, secret, server] = await Promise.all([
        supabase.from('api_settings').select('key,value,updated_at').eq('is_secret', false),
        supabase.from('api_settings').select('key,updated_at').eq('is_secret', true).not('value', 'is', null).neq('value', ''),
        adminFunction<{ env: Env }>('admin-api-settings-env'),
      ]);
      if (open.error || secret.error) throw open.error ?? secret.error;
      const next: Saved = {};
      for (const r of open.data ?? []) if (r.value) next[r.key] = { value: r.value, at: r.updated_at };
      for (const r of secret.data ?? []) next[r.key] = { value: null, at: r.updated_at };
      setSaved(next); setEnv(server.env); setError(null);
    } catch (e) { setError(errorMessage(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-4">
      <AdminPageHeader title="API keys" description="A key saved here is used within a minute and replaces the one stored on the server.">
        <RefreshButton onClick={load} loading={loading} />
      </AdminPageHeader>
      <AdminError message={error} onRetry={load} />
      <Health />
      {saved && env && <>
        <Gateway key={saved.AI_GATEWAY_BASE_URL?.value ?? ''} saved={saved} confirm={confirm} onSaved={load} />
        {EDITABLE.map(([title, settings]) => (
          <Section key={title} title={title}>{settings.map((s) => <SettingRow key={`${s.key}${saved[s.key]?.at}`} setting={s} saved={saved[s.key]} env={env[s.key]} confirm={confirm} onSaved={load} />)}</Section>
        ))}
        <Section title="Stored only on the server">
          {SERVER_ONLY.map(([label, keys]) => {
            const missing = keys.filter((k) => !env[k]?.has_env);
            return <div key={label} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 text-sm"><span>{label}</span><span className={cn('text-xs', missing.length ? 'text-warning' : 'text-muted-foreground')}>{missing.length ? <>Missing: <span className="break-all font-mono">{missing.join(', ')}</span></> : 'Set'}</span></div>;
          })}
          <p className="px-4 py-3 text-xs text-muted-foreground">Change these in Lovable, under Cloud and then Secrets.</p>
        </Section>
      </>}
      {dialog}
    </div>
  );
}

function SettingRow({ setting: s, saved, env, confirm, onSaved }: { setting: Setting; saved?: Saved[string]; env?: Env[string]; confirm: Confirm; onSaved: () => void }) {
  const [text, setText] = useState(saved?.value ?? '');
  const [busy, setBusy] = useState(false);
  const value = text.trim();
  const problem = value && s.check ? s.check(value) : null;
  const changed = !!value && value !== (saved?.value ?? '');

  const run = async (work: () => Promise<void>, failed: string) => {
    setBusy(true);
    try { await work(); } catch (e) { toast({ title: failed, description: errorMessage(e), variant: 'destructive' }); }
    setBusy(false);
  };
  const save = async () => {
    if (await confirm({ title: `Use this ${s.label}?`, description: 'The server uses it within a minute. A wrong value stops everything that needs it.', confirmLabel: 'Save and use it' }) === null) return;
    void run(async () => { await saveSettings([setting(s.key, value, s.category, !!s.secret)]); toast({ title: 'Saved', description: s.label }); onSaved(); }, 'Not saved');
  };
  const clear = async () => {
    if (await confirm({ title: `Go back to the server's ${s.label}?`, description: 'The value saved here is deleted.', confirmLabel: 'Use the server value' }) === null) return;
    void run(async () => { await saveSettings([setting(s.key, null, s.category, !!s.secret)]); toast({ title: 'Server value in use', description: s.label }); onSaved(); }, 'Not changed');
  };
  const show = async () => {
    if (await confirm({ title: `Show the ${s.label}?`, description: 'It becomes readable on this screen. Make sure nobody else can see it.', confirmLabel: 'Show it' }) === null) return;
    void run(async () => {
      if (!saved) { setText((await adminFunction<{ value: string }>('admin-api-settings-env', { reveal: s.key })).value); return; }
      const { data, error } = await supabase.from('api_settings').select('value').eq('key', s.key).single();
      if (error) throw error;
      setText(data.value ?? '');
    }, 'Could not read it');
  };

  return (
    <div className="space-y-2 px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Label htmlFor={s.key}>{s.label}</Label>
        <span className={cn('text-xs', saved || env?.has_env ? 'text-muted-foreground' : 'text-warning')}>{saved ? `Saved here on ${new Date(saved.at).toLocaleDateString('en-GB', { dateStyle: 'medium' })}` : env?.has_env ? `From the server${s.secret ? '' : `: ${env.masked}`}` : 'Not set'}</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Input id={s.key} value={text} onChange={(e) => setText(e.target.value)} placeholder={s.secret ? 'Paste a new value' : ''} autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby={`${s.key}-hint`} className="min-w-0 flex-1 basis-56 font-mono text-xs" />
        {s.secret && (saved || env?.has_env) && <Button variant="outline" disabled={busy} onClick={show} aria-label={`Show the ${s.label}`}><Eye className="h-4 w-4" /></Button>}
        <Button disabled={busy || !changed || !!problem} onClick={save}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save</Button>
      </div>
      <p id={`${s.key}-hint`} className={cn('text-xs', problem ? 'text-warning' : 'text-muted-foreground')}>{problem ?? s.hint}{saved && env?.has_env && <> <button type="button" disabled={busy} onClick={clear} className="text-primary hover:underline">Use the server value</button></>}</p>
    </div>
  );
}

function Gateway({ saved, confirm, onSaved }: { saved: Saved; confirm: Confirm; onSaved: () => void }) {
  const current = saved.AI_GATEWAY_BASE_URL?.value ?? GATEWAYS[0].url;
  const active = GATEWAYS.find((g) => g.url === current) ?? GATEWAYS[2];
  const [choice, setChoice] = useState<string>(active.id);
  const [address, setAddress] = useState(active.id === 'custom' ? current : '');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const url = (choice === 'custom' ? address.trim() : GATEWAYS.find((g) => g.id === choice)!.url).replace(/\/+$/, '');
  const normal = choice === 'lovable';
  const moved = url !== current;
  const problem = !normal && https(url) ? https(url) : !normal && moved && !key.trim() ? 'Another gateway needs its own key. The old key is never sent there.' : null;

  const apply = async () => {
    if (await confirm({
      title: normal ? 'Go back to the Lovable gateway?' : 'Send all AI requests to this gateway?',
      description: normal ? 'The address and key saved here are deleted and the server key is used again.' : `All AI features then use ${url}. It must offer the model google/gemini-3.1-flash-lite. Run the connection test afterwards.`,
      confirmLabel: normal ? 'Use Lovable' : 'Switch gateway',
    }) === null) return;
    setBusy(true);
    try {
      await saveSettings([
        setting('AI_GATEWAY_BASE_URL', normal ? null : url, 'ai', false),
        ...(normal || key.trim() ? [setting('LOVABLE_API_KEY', normal ? null : key.trim(), 'ai', true)] : []),
      ]);
      toast({ title: 'Gateway saved', description: 'New AI requests use it within a minute.' });
      setKey('');
      onSaved();
    } catch (e) { toast({ title: 'Not saved', description: errorMessage(e), variant: 'destructive' }); }
    setBusy(false);
  };

  return (
    <Section title="AI gateway">
      <div className="space-y-3 px-4 py-3">
        <p className="text-xs text-muted-foreground">All AI features send their requests to <span className="break-all font-mono">{current}</span>. Switch only if it is down for long.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5"><Label htmlFor="gateway">Gateway</Label>
            <Select value={choice} onValueChange={setChoice}><SelectTrigger id="gateway"><SelectValue /></SelectTrigger><SelectContent>{GATEWAYS.map((g) => <SelectItem key={g.id} value={g.id}>{g.label}</SelectItem>)}</SelectContent></Select>
          </div>
          {choice === 'custom' && <div className="space-y-1.5"><Label htmlFor="gateway-url">Address</Label><Input id="gateway-url" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://example.com/v1" className="font-mono text-xs" autoCapitalize="none" /></div>}
          {!normal && <div className="space-y-1.5"><Label htmlFor="gateway-key">Key</Label><Input id="gateway-key" type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={moved ? '' : 'Leave empty to keep the saved key'} autoComplete="off" className="font-mono text-xs" /></div>}
        </div>
        {problem && <p role="status" className="text-xs text-warning">{problem}</p>}
        <Button onClick={apply} disabled={busy || !!problem || (normal ? !saved.AI_GATEWAY_BASE_URL && !saved.LOVABLE_API_KEY : !moved && !key.trim())}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Save</Button>
      </div>
    </Section>
  );
}

function Health() {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const run = async () => {
    setLoading(true);
    try { setChecks((await adminFunction<{ checks: Check[] }>('admin-api-health')).checks); setError(null); } catch (e) { setError(errorMessage(e)); }
    setLoading(false);
  };
  const STATUS = { ok: ['Works', 'text-gain'], fail: ['Failed', 'text-destructive'], skipped: ['Not set', 'text-muted-foreground'] } as const;
  return (
    <Section title="Connections" action={<Button size="sm" variant="outline" disabled={loading} onClick={run}>{loading && <Loader2 className="h-4 w-4 animate-spin" />} {checks ? 'Test again' : 'Test all'}</Button>}>
      {error && <p role="alert" className="px-4 py-3 text-sm text-destructive">{error}</p>}
      {!checks && !error && <p className="px-4 py-3 text-sm text-muted-foreground">Calls every service once with the key in use.</p>}
      {checks?.map((c) => (
        <div key={c.name} className="px-4 py-3 text-sm">
          <div className="flex items-baseline justify-between gap-3"><span>{c.name}</span><Badge variant="outline" className={cn('font-normal', STATUS[c.status][1])}>{STATUS[c.status][0]}{c.http_status && c.status === 'fail' ? ` (${c.http_status})` : ''}</Badge></div>
          <p className="break-words text-xs text-muted-foreground">{c.detail}{c.status === 'ok' && c.latency_ms > 0 && `, ${(c.latency_ms / 1000).toFixed(1)} s`}</p>
          {c.raw_body && <details className="mt-1 text-xs"><summary className="cursor-pointer text-primary">Full answer</summary><pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-md bg-muted/40 p-2 font-mono text-[11px]">{c.raw_body}</pre></details>}
        </div>
      ))}
    </Section>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Card className="divide-y divide-border/50 border-border/50 bg-muted/30">
      <div className="flex items-center justify-between gap-3 px-4 py-3"><h2 className="text-sm font-semibold">{title}</h2>{action}</div>
      {children}
    </Card>
  );
}
