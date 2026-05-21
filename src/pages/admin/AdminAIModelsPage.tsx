import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAdminRole } from '@/hooks/useAdminRole';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Brain, Save, Loader2, ShieldAlert, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { formatDistanceToNow } from 'date-fns';

// Curated list of models available on the Lovable AI Gateway.
// Keep this list aligned with the gateway catalog.
const MODEL_CHOICES: { value: string; label: string; hint: string }[] = [
  { value: 'google/gemini-3-flash-preview',     label: 'Gemini 3 Flash (preview)',  hint: 'Fast, balanced — default' },
  { value: 'google/gemini-3.1-flash-lite-preview', label: 'Gemini 3.1 Flash-Lite',   hint: 'Cheapest, very fast' },
  { value: 'google/gemini-3.1-pro-preview',     label: 'Gemini 3.1 Pro (preview)',  hint: 'Deepest reasoning' },
  { value: 'google/gemini-2.5-pro',             label: 'Gemini 2.5 Pro',            hint: 'Strong, multimodal' },
  { value: 'google/gemini-2.5-flash',           label: 'Gemini 2.5 Flash',          hint: 'Cheaper than Pro' },
  { value: 'google/gemini-2.5-flash-lite',      label: 'Gemini 2.5 Flash-Lite',     hint: 'Cheap, simple tasks' },
  { value: 'openai/gpt-5',                      label: 'GPT-5',                     hint: 'Top-tier, expensive' },
  { value: 'openai/gpt-5-mini',                 label: 'GPT-5 mini',                hint: 'Balanced cost' },
  { value: 'openai/gpt-5-nano',                 label: 'GPT-5 nano',                hint: 'Cheapest GPT-5' },
];

const SLOTS: { key: string; title: string; description: string }[] = [
  {
    key: 'MODEL_AI_ANALYSIS',
    title: 'AI Analysis (LONG / SHORT insight)',
    description: 'Powers the main "AI Insight" card on charts (stocks & crypto). Cost: 5 credits per call.',
  },
  {
    key: 'MODEL_EXPLAIN_CHART',
    title: 'Explain Chart',
    description: 'Powers the Explain Chart button. Short observational summary. Cost: 1 credit per call.',
  },
  {
    key: 'MODEL_ALGO_BOT_CHAT',
    title: 'Algo Bot — Chat',
    description: 'Used for normal Algo Bot chat replies (streaming).',
  },
  {
    key: 'MODEL_ALGO_BOT_REPORT',
    title: 'Algo Bot — Long-form Report',
    description: 'Used when Algo Bot is asked for a deeper report. Slower but richer.',
  },
  {
    key: 'MODEL_NOTIFY_INSIGHT',
    title: 'Hourly Notification Copy',
    description: 'Generates the title/body for opening- and closing-bell push notifications.',
  },
];

interface Row {
  key: string;
  value: string | null;
  description: string | null;
  updated_at: string;
}

export default function AdminAIModelsPage() {
  const { has, loading: roleLoading } = useAdminRole();
  const isSuperAdmin = has('super_admin');
  const [rows, setRows] = useState<Row[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('api_settings')
      .select('key, value, description, updated_at')
      .eq('category', 'ai_models');
    if (error) toast.error(`Failed to load: ${error.message}`);
    else setRows((data || []) as Row[]);
    setLoading(false);
  };

  useEffect(() => {
    if (isSuperAdmin) load();
  }, [isSuperAdmin]);

  const byKey = useMemo(() => {
    const m: Record<string, Row> = {};
    for (const r of rows) m[r.key] = r;
    return m;
  }, [rows]);

  const save = async (key: string) => {
    const value = drafts[key];
    if (!value) return;
    setSaving(key);
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase
      .from('api_settings')
      .update({ value, updated_by: u.user?.id || null })
      .eq('key', key);
    setSaving(null);
    if (error) toast.error(`Save failed: ${error.message}`);
    else {
      toast.success('Model updated. Changes apply within ~60s (server cache).');
      setDrafts((d) => { const n = { ...d }; delete n[key]; return n; });
      load();
    }
  };

  if (roleLoading) {
    return <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  if (!isSuperAdmin) {
    return (
      <Card className="p-8 text-center">
        <ShieldAlert className="h-12 w-12 mx-auto mb-4 text-destructive" />
        <h2 className="text-xl font-semibold mb-2">Super Admin Access Required</h2>
        <p className="text-muted-foreground">Only super admins can change AI models.</p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Brain className="h-6 w-6 text-primary" />
            AI Models
          </h1>
          <p className="text-muted-foreground mt-1">
            Hot-swap which model powers each AI feature. No redeploy needed — server cache refreshes within 60 seconds.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className={`h-4 w-4 mr-2 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : (
        <div className="grid gap-4">
          {SLOTS.map((slot) => {
            const row = byKey[slot.key];
            const current = row?.value || '';
            const draft = drafts[slot.key] ?? current;
            const dirty = draft !== current;
            const choice = MODEL_CHOICES.find((c) => c.value === current);
            return (
              <Card key={slot.key} className="p-5">
                <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-semibold">{slot.title}</h3>
                      <Badge variant="outline" className="text-xs">{slot.key}</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground mt-1">{slot.description}</p>
                    <p className="text-xs text-muted-foreground mt-2">
                      Currently: <span className="font-mono">{current || '— not set —'}</span>
                      {choice && <span className="ml-2">({choice.hint})</span>}
                      {row?.updated_at && (
                        <span className="ml-2">· updated {formatDistanceToNow(new Date(row.updated_at), { addSuffix: true })}</span>
                      )}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 w-full md:w-auto md:shrink-0">
                    <div className="flex-1 md:w-72 md:flex-none min-w-0">
                      <Label className="sr-only">Model</Label>
                      <Select value={draft} onValueChange={(v) => setDrafts((d) => ({ ...d, [slot.key]: v }))}>
                        <SelectTrigger className="w-full"><SelectValue placeholder="Choose a model" /></SelectTrigger>
                        <SelectContent>
                          {MODEL_CHOICES.map((c) => (
                            <SelectItem key={c.value} value={c.value}>
                              <div className="flex flex-col">
                                <span>{c.label}</span>
                                <span className="text-xs text-muted-foreground">{c.hint}</span>
                              </div>
                            </SelectItem>
                          ))}
                          {current && !MODEL_CHOICES.some((c) => c.value === current) && (
                            <SelectItem value={current}>{current} (custom)</SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                    <Button onClick={() => save(slot.key)} disabled={!dirty || saving === slot.key} size="icon" className="shrink-0 md:size-auto md:px-4">
                      {saving === slot.key ? <Loader2 className="h-4 w-4 animate-spin md:mr-2" /> : <Save className="h-4 w-4 md:mr-2" />}
                      <span className="hidden md:inline">Save</span>
                    </Button>
                  </div>

                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Card className="p-4 bg-muted/30">
        <p className="text-xs text-muted-foreground">
          <strong>Tip:</strong> Changes are stored in <span className="font-mono">api_settings</span> and read by edge functions
          via <span className="font-mono">getApiSetting()</span> with a 60-second cache. If you don't see the change immediately,
          wait up to a minute.
        </p>
      </Card>
    </div>
  );
}
