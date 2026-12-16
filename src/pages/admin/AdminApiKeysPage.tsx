import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAdminRole } from '@/hooks/useAdminRole';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Eye, EyeOff, Save, ShieldAlert, KeyRound, Brain, LineChart, Bell, Loader2, Mail, Download, Activity, CheckCircle2, XCircle, MinusCircle, RefreshCw, ChevronDown, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { formatDistanceToNow } from 'date-fns';

interface ApiSetting {
  key: string;
  value: string | null;
  category: string;
  description: string | null;
  is_secret: boolean;
  updated_at: string;
  updated_by: string | null;
}

const CATEGORY_META: Record<string, { label: string; icon: React.ComponentType<{ className?: string }>; description: string }> = {
  razorpay: { label: 'Razorpay', icon: KeyRound, description: 'Payment gateway credentials. Switch test/live mode without redeploying.' },
  ai: { label: 'AI Providers', icon: Brain, description: 'Keys for Lovable AI Gateway, Gemini, OpenAI used by analysis & chat.' },
  market: { label: 'Market Data', icon: LineChart, description: 'Market-data feeds and rate-limit configuration.' },
  push: { label: 'Push & FCM', icon: Bell, description: 'Firebase Cloud Messaging and Web Push (VAPID) keys.' },
  email: { label: 'Email (Resend)', icon: Mail, description: 'Transactional email keys and From address.' },
};

export default function AdminApiKeysPage() {
  const { has, loading: roleLoading } = useAdminRole();
  const isSuperAdmin = has('super_admin');
  const [rows, setRows] = useState<ApiSetting[]>([]);
  const [envFallback, setEnvFallback] = useState<Record<string, { has_env: boolean; masked: string; length: number }>>({});
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState<string | null>(null);

  useEffect(() => {
    if (!isSuperAdmin) return;
    let cancelled = false;
    (async () => {
      const [settingsRes, envRes] = await Promise.all([
        supabase.from('api_settings').select('*').order('category').order('key'),
        supabase.functions.invoke('admin-api-settings-env'),
      ]);
      if (cancelled) return;
      if (settingsRes.error) {
        toast.error(`Failed to load: ${settingsRes.error.message}`);
      } else {
        setRows((settingsRes.data || []) as ApiSetting[]);
      }
      if (!envRes.error && envRes.data?.env) {
        setEnvFallback(envRes.data.env);
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [isSuperAdmin]);

  const grouped = useMemo(() => {
    const out: Record<string, ApiSetting[]> = {};
    for (const r of rows) {
      (out[r.category] ||= []).push(r);
    }
    return out;
  }, [rows]);

  const handleSave = async (key: string) => {
    const newValue = drafts[key];
    if (newValue === undefined) return;
    setSaving(key);
    const { data: userData } = await supabase.auth.getUser();
    const { error } = await supabase
      .from('api_settings')
      .update({ value: newValue || null, updated_by: userData.user?.id || null })
      .eq('key', key);
    if (error) {
      toast.error(`Save failed: ${error.message}`);
    } else {
      // Audit log (best-effort, don't log the actual value)
      await supabase.from('admin_audit_logs').insert({
        action: 'api_settings.update',
        target_type: 'api_setting',
        target_id: key,
        actor_id: userData.user?.id,
        metadata: { has_value: !!newValue },
      } as any);
      setRows((prev) => prev.map((r) => (r.key === key ? { ...r, value: newValue, updated_at: new Date().toISOString() } : r)));
      setDrafts((d) => { const n = { ...d }; delete n[key]; return n; });
      toast.success(`Saved ${key}`);
    }
    setSaving(null);
  };

  const [loadingEnv, setLoadingEnv] = useState<string | null>(null);
  const handleLoadFromEnv = async (key: string) => {
    setLoadingEnv(key);
    try {
      const session = (await supabase.auth.getSession()).data.session;
      const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-api-settings-env?reveal=${encodeURIComponent(key)}`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${session?.access_token || ''}` } });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || res.statusText);
      if (!json.value) {
        toast.error('No env value set for this key');
        return;
      }
      setDrafts((d) => ({ ...d, [key]: json.value }));
      setRevealed((r) => ({ ...r, [key]: true }));
      toast.success(`Loaded env value into editor. Click Save to persist.`);
    } catch (e: any) {
      toast.error(`Reveal failed: ${e.message || e}`);
    } finally {
      setLoadingEnv(null);
    }
  };

  // --- Health checks ---
  type HealthCheck = {
    name: string; category: string;
    status: 'ok' | 'fail' | 'skipped';
    latency_ms: number; http_status?: number;
    endpoint?: string; method?: string;
    detail?: string; raw_body?: string;
    response_headers?: Record<string, string>;
    error_name?: string; error_stack?: string;
  };
  const [health, setHealth] = useState<HealthCheck[] | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthAt, setHealthAt] = useState<string | null>(null);
  const [expandedHealth, setExpandedHealth] = useState<Record<string, boolean>>({});
  const runHealth = async () => {
    setHealthLoading(true);
    const { data, error } = await supabase.functions.invoke('admin-api-health');
    setHealthLoading(false);
    if (error) { toast.error(`Health check failed: ${error.message}`); return; }
    setHealth(data?.checks || []);
    setHealthAt(data?.generated_at || new Date().toISOString());
  };
  const copyDebug = async (c: HealthCheck) => {
    const dump = JSON.stringify(c, null, 2);
    try { await navigator.clipboard.writeText(dump); toast.success('Debug info copied'); }
    catch { toast.error('Copy failed'); }
  };

  if (roleLoading) return null;

  if (!isSuperAdmin) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-center">
        <ShieldAlert className="h-10 w-10 text-destructive" />
        <h2 className="text-lg font-semibold">Super Admin only</h2>
        <p className="max-w-md text-sm text-muted-foreground">This page exposes sensitive API credentials and is restricted to super admins.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">API Keys</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Live-edit third-party credentials. Backend functions read these on the next request — no redeploy needed.
        </p>
      </div>

      <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs text-amber-700 dark:text-amber-300">
        ⚠️ <strong>Heads up:</strong> Values are stored in the database (encrypted at rest by the platform). Rotate keys here only — never paste them into the codebase.
      </div>

      <AiGatewayFailoverPanel
        rows={rows}
        onSaved={(key, value) => setRows((prev) => {
          const existing = prev.find((r) => r.key === key);
          if (existing) return prev.map((r) => (r.key === key ? { ...r, value, updated_at: new Date().toISOString() } : r));
          return [...prev, { key, value, category: 'ai', description: null, is_secret: key.endsWith('API_KEY'), updated_at: new Date().toISOString(), updated_by: null }];
        })}
      />

      {/* API Health */}
      <section className="rounded-lg border border-border bg-card">
        <header className="flex items-center gap-3 border-b border-border px-4 py-3">
          <div className="grid h-9 w-9 place-items-center rounded-md bg-primary/10 text-primary">
            <Activity className="h-4 w-4" />
          </div>
          <div className="flex-1">
            <h2 className="text-sm font-semibold">API Health</h2>
            <p className="text-xs text-muted-foreground">
              {healthAt ? `Last checked ${formatDistanceToNow(new Date(healthAt))} ago` : 'Pings each provider with the currently active key.'}
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={runHealth} disabled={healthLoading}>
            {healthLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <><RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Run</>}
          </Button>
        </header>
        {health && (
          <ul className="divide-y divide-border">
            {health.map((c) => {
              const isOpen = !!expandedHealth[c.name];
              const hasDetails = !!(c.endpoint || c.raw_body || c.error_stack || c.response_headers);
              const defaultOpen = c.status === 'fail';
              const open = expandedHealth[c.name] === undefined ? defaultOpen : isOpen;
              return (
                <li key={c.name} className="text-sm">
                  <button
                    type="button"
                    onClick={() => hasDetails && setExpandedHealth((s) => ({ ...s, [c.name]: !open }))}
                    className={`flex w-full items-center gap-3 px-4 py-2.5 text-left ${hasDetails ? 'hover:bg-muted/40' : 'cursor-default'}`}
                    disabled={!hasDetails}
                  >
                    {c.status === 'ok' && <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />}
                    {c.status === 'fail' && <XCircle className="h-4 w-4 text-destructive shrink-0" />}
                    {c.status === 'skipped' && <MinusCircle className="h-4 w-4 text-muted-foreground shrink-0" />}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-medium">{c.name}</span>
                        <Badge variant="outline" className="text-[10px] uppercase">{c.category}</Badge>
                      </div>
                      {c.detail && <p className="truncate text-xs text-muted-foreground">{c.detail}</p>}
                    </div>
                    <div className="text-xs text-muted-foreground tabular-nums shrink-0">
                      {c.http_status ? `${c.http_status} · ` : ''}{c.latency_ms}ms
                    </div>
                    {hasDetails && (
                      <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform shrink-0 ${open ? 'rotate-180' : ''}`} />
                    )}
                  </button>

                  {open && hasDetails && (
                    <div className="space-y-3 border-t border-border bg-muted/30 px-4 py-3 text-xs">
                      {(c.endpoint || c.method) && (
                        <div>
                          <div className="mb-1 font-semibold text-muted-foreground">Request</div>
                          <code className="block break-all rounded bg-background px-2 py-1.5 font-mono">
                            <span className="text-primary">{c.method || 'GET'}</span> {c.endpoint}
                          </code>
                        </div>
                      )}

                      {c.response_headers && Object.keys(c.response_headers).length > 0 && (
                        <div>
                          <div className="mb-1 font-semibold text-muted-foreground">Response headers</div>
                          <pre className="overflow-x-auto rounded bg-background px-2 py-1.5 font-mono text-[11px] leading-relaxed">
{Object.entries(c.response_headers).map(([k, v]) => `${k}: ${v}`).join('\n')}
                          </pre>
                        </div>
                      )}

                      {c.raw_body && (
                        <div>
                          <div className="mb-1 flex items-center justify-between">
                            <span className="font-semibold text-muted-foreground">Raw response{c.raw_body.length >= 1500 ? ' (truncated)' : ''}</span>
                            <button
                              type="button"
                              onClick={(e) => { e.stopPropagation(); navigator.clipboard.writeText(c.raw_body || '').then(() => toast.success('Copied')); }}
                              className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                            >
                              <Copy className="h-3 w-3" /> Copy
                            </button>
                          </div>
                          <pre className="max-h-64 overflow-auto rounded bg-background px-2 py-1.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all">
{c.raw_body}
                          </pre>
                        </div>
                      )}

                      {c.error_stack && (
                        <div>
                          <div className="mb-1 font-semibold text-destructive">Error{c.error_name ? ` · ${c.error_name}` : ''}</div>
                          <pre className="max-h-48 overflow-auto rounded bg-destructive/5 px-2 py-1.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-all text-destructive">
{c.error_stack}
                          </pre>
                        </div>
                      )}

                      <div className="flex justify-end">
                        <Button size="sm" variant="ghost" onClick={(e) => { e.stopPropagation(); copyDebug(c); }} className="h-7 text-[11px]">
                          <Copy className="mr-1.5 h-3 w-3" /> Copy full debug JSON
                        </Button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {!health && !healthLoading && (
          <p className="px-4 py-6 text-center text-xs text-muted-foreground">Click <strong>Run</strong> to test all integrations.</p>
        )}
      </section>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading…</div>
      ) : (
        <div className="space-y-6">
          {Object.entries(grouped).map(([category, items]) => {
            const meta = CATEGORY_META[category] || { label: category, icon: KeyRound, description: '' };
            const Icon = meta.icon;
            return (
              <section key={category} className="rounded-lg border border-border bg-card">
                <header className="flex items-center gap-3 border-b border-border px-4 py-3">
                  <div className="grid h-9 w-9 place-items-center rounded-md bg-primary/10 text-primary">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="flex-1">
                    <h2 className="text-sm font-semibold">{meta.label}</h2>
                    <p className="text-xs text-muted-foreground">{meta.description}</p>
                  </div>
                  <Badge variant="outline" className="text-[10px] uppercase">{items.length} keys</Badge>
                </header>
                <div className="divide-y divide-border">
                  {items.map((row) => {
                    const draftValue = drafts[row.key];
                    const isDirty = draftValue !== undefined && draftValue !== (row.value || '');
                    const isRevealed = revealed[row.key];
                    const env = envFallback[row.key];
                    const hasDbValue = !!row.value;
                    const usingEnv = !hasDbValue && env?.has_env;
                    const dbMasked = hasDbValue && row.is_secret && row.value
                      ? `${'•'.repeat(Math.max(4, Math.min(20, (row.value.length || 12) - 4)))}${row.value.slice(-4)}`
                      : '';
                    const placeholder = usingEnv
                      ? `${env.masked} (from env)`
                      : hasDbValue
                        ? (row.is_secret ? dbMasked : (row.value || ''))
                        : 'Not set';
                    return (
                      <div key={row.key} className="grid gap-2 p-4 md:grid-cols-[260px_1fr_auto] md:items-end">
                        <div>
                          <Label htmlFor={row.key} className="font-mono text-xs">{row.key}</Label>
                          {row.description && <p className="mt-1 text-xs text-muted-foreground">{row.description}</p>}
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            {hasDbValue ? (
                              <Badge variant="secondary" className="text-[10px]">DB · Updated {formatDistanceToNow(new Date(row.updated_at))} ago</Badge>
                            ) : usingEnv ? (
                              <Badge variant="outline" className="text-[10px]">Using env fallback ({env.length} chars)</Badge>
                            ) : (
                              <Badge variant="destructive" className="text-[10px]">Not configured</Badge>
                            )}
                          </div>
                        </div>
                        <div className="relative">
                          <Input
                            id={row.key}
                            type={row.is_secret && !isRevealed && draftValue === undefined ? 'password' : 'text'}
                            placeholder={placeholder}
                            value={draftValue !== undefined ? draftValue : (hasDbValue && (!row.is_secret || isRevealed) ? (row.value || '') : '')}
                            onChange={(e) => setDrafts((d) => ({ ...d, [row.key]: e.target.value }))}
                            className="pr-10 font-mono text-xs"
                            autoComplete="off"
                          />
                          {row.is_secret && hasDbValue && (
                            <button
                              type="button"
                              onClick={() => setRevealed((r) => ({ ...r, [row.key]: !r[row.key] }))}
                              className="absolute inset-y-0 right-0 grid w-9 place-items-center text-muted-foreground hover:text-foreground"
                              tabIndex={-1}
                            >
                              {isRevealed ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                          )}
                        </div>
                        <div className="flex gap-2 md:flex-col md:items-stretch">
                          {env?.has_env && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={loadingEnv === row.key}
                              onClick={() => handleLoadFromEnv(row.key)}
                              title="Pull the existing env value into the editor so you can view/edit/save it to DB"
                              className="md:w-32"
                            >
                              {loadingEnv === row.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Download className="mr-1.5 h-3.5 w-3.5" /> Load env</>}
                            </Button>
                          )}
                          <Button
                            size="sm"
                            disabled={!isDirty || saving === row.key}
                            onClick={() => handleSave(row.key)}
                            className="md:w-32"
                          >
                            {saving === row.key ? <Loader2 className="h-4 w-4 animate-spin" /> : <><Save className="mr-1.5 h-3.5 w-3.5" /> Save</>}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Top-of-page failover panel. One preset click swaps every AI feature's
 *  upstream — the shared helpers (`getAiGatewayBase`, `getApiSetting`)
 *  make it so `AI_GATEWAY_BASE_URL` + `LOVABLE_API_KEY` are both
 *  database-first with env fallback, and all AI edge functions read
 *  them on each request (60 s cache). Pick a preset, paste the new
 *  key, Apply — every AI call site uses the new gateway on the next
 *  request. */
function AiGatewayFailoverPanel({ rows, onSaved }: { rows: ApiSetting[]; onSaved: (key: string, value: string) => void }) {
  const PRESETS = useMemo(() => [
    { id: 'lovable', label: 'Lovable AI Gateway (default)', baseUrl: 'https://ai.gateway.lovable.dev/v1', note: 'Project default. Routes to OpenAI/Google/Anthropic models.' },
    { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', note: 'Multi-provider gateway. Get a key at openrouter.ai.' },
    { id: 'openai', label: 'OpenAI (direct)', baseUrl: 'https://api.openai.com/v1', note: 'OpenAI models only. Model names change to `gpt-4o-mini`, etc.' },
    { id: 'gemini', label: 'Google Gemini (OpenAI-compat)', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', note: 'Google AI Studio key.' },
    { id: 'custom', label: 'Custom (any OpenAI-compatible)', baseUrl: '', note: 'Self-hosted or other OpenAI-compatible gateway.' },
  ], []);
  const currentUrl = rows.find((r) => r.key === 'AI_GATEWAY_BASE_URL')?.value ?? null;
  const currentKey = rows.find((r) => r.key === 'LOVABLE_API_KEY')?.value ?? null;
  const activePreset = PRESETS.find((p) => (currentUrl ?? PRESETS[0].baseUrl) === p.baseUrl) ?? PRESETS[PRESETS.length - 1];

  const [preset, setPreset] = useState(activePreset.id);
  const [url, setUrl] = useState(currentUrl ?? PRESETS[0].baseUrl);
  const [key, setKey] = useState('');
  const [revealKey, setRevealKey] = useState(false);
  const [saving, setSaving] = useState(false);

  const pickPreset = (id: string) => {
    setPreset(id);
    const p = PRESETS.find((x) => x.id === id);
    if (p && p.id !== 'custom') setUrl(p.baseUrl);
  };

  const apply = async () => {
    const cleanUrl = url.trim().replace(/\/+$/, '');
    if (!cleanUrl) { toast.error('Base URL is required'); return; }
    if (!/^https?:\/\//.test(cleanUrl)) { toast.error('Base URL must start with https://'); return; }
    setSaving(true);
    try {
      const { data: userData } = await supabase.auth.getUser();
      const updates: Array<Promise<{ error: { message?: string } | null }>> = [];
      updates.push(Promise.resolve(supabase.from('api_settings').upsert(
        { key: 'AI_GATEWAY_BASE_URL', value: cleanUrl, category: 'ai', description: 'AI gateway base URL (admin-swappable failover).', is_secret: false, updated_by: userData.user?.id || null },
        { onConflict: 'key' },
      )));
      if (key.trim()) {
        updates.push(Promise.resolve(supabase.from('api_settings').upsert(
          { key: 'LOVABLE_API_KEY', value: key.trim(), category: 'ai', description: 'AI gateway API key (used by every AI feature).', is_secret: true, updated_by: userData.user?.id || null },
          { onConflict: 'key' },
        )));
      }
      const results = await Promise.all(updates);
      for (const r of results) {
        const err = (r as { error?: { message?: string } }).error;
        if (err) throw new Error(err.message ?? 'Save failed');
      }
      onSaved('AI_GATEWAY_BASE_URL', cleanUrl);
      if (key.trim()) {
        onSaved('LOVABLE_API_KEY', key.trim());
        setKey('');
      }
      toast.success('AI gateway updated. New requests use it within 60 s.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-lg border border-primary/40 bg-primary/5 p-4">
      <header className="mb-3 flex items-center gap-3">
        <div className="grid h-9 w-9 place-items-center rounded-md bg-primary/15 text-primary">
          <Brain className="h-4 w-4" />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-sm font-semibold">AI Gateway (failover)</h2>
          <p className="text-xs text-muted-foreground">
            One switch for every AI feature (Insight, Explain, Strategy Builder, Algo Bot, Journal Review, Chart AI). If Lovable goes down, pick another preset + paste a key.
          </p>
        </div>
      </header>

      <div className="mb-2 text-[11px] text-muted-foreground">
        Active: <span className="font-mono text-foreground">{currentUrl || PRESETS[0].baseUrl}</span>
        {' · '}
        Key: <span className="font-mono text-foreground">{currentKey ? '••• set (DB)' : 'env fallback only'}</span>
      </div>

      <div className="grid gap-3 md:grid-cols-[1fr_1fr] md:items-end">
        <div>
          <Label htmlFor="ai-preset" className="text-xs">Preset</Label>
          <select
            id="ai-preset"
            value={preset}
            onChange={(e) => pickPreset(e.target.value)}
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-2 text-sm"
          >
            {PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <p className="mt-1 text-[11px] text-muted-foreground">{PRESETS.find((p) => p.id === preset)?.note}</p>
        </div>
        <div>
          <Label htmlFor="ai-base-url" className="text-xs">Base URL</Label>
          <Input
            id="ai-base-url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://..."
            className="mt-1 font-mono text-xs"
          />
        </div>
      </div>

      <div className="mt-3 grid gap-3 md:grid-cols-[1fr_auto] md:items-end">
        <div>
          <Label htmlFor="ai-api-key" className="text-xs">New API key (optional — leave blank to keep current)</Label>
          <div className="relative mt-1">
            <Input
              id="ai-api-key"
              type={revealKey ? 'text' : 'password'}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder={currentKey ? '••• keep current' : 'Paste key from your gateway dashboard'}
              className="pr-10 font-mono text-xs"
            />
            <button
              type="button"
              onClick={() => setRevealKey((r) => !r)}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              aria-label={revealKey ? 'Hide key' : 'Show key'}
            >
              {revealKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>
        <Button onClick={apply} disabled={saving} className="min-h-10">
          {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
          Apply failover
        </Button>
      </div>

      <p className="mt-3 text-[11px] text-muted-foreground">
        All AI edge functions read these values on each request (60 s cache). No redeploy needed. Env vars still serve as fallback when DB values are unset.
      </p>
    </section>
  );
}
