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
  market: { label: 'Market Data', icon: LineChart, description: 'Yahoo Finance, Binance and rate-limit configuration.' },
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
