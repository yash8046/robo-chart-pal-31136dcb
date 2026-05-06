import { useEffect, useState } from 'react';
import { ArrowLeft, RefreshCw, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import DesktopLayout from '@/components/DesktopLayout';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/integrations/supabase/client';

export default function AdminDiagnosticsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const { data, error } = await (supabase as any).rpc('get_order_system_diagnostics');
    if (error) setError(error.message);
    else setData(data);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  return (
    <DesktopLayout>
      <div className="min-h-screen bg-background text-foreground px-4 py-6 pb-24">
        <div className="mx-auto max-w-6xl space-y-4">
          <div className="flex items-center justify-between gap-3">
            <Link to="/profile" className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground">
              <ArrowLeft className="h-4 w-4" /> Back
            </Link>
            <Button onClick={load} disabled={loading} variant="outline" size="sm">
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </Button>
          </div>

          <div>
            <h1 className="text-2xl font-semibold tracking-normal">Order System Diagnostics</h1>
            <p className="mt-1 text-sm text-muted-foreground">Temporary production health view for automated order execution and push routing.</p>
          </div>

          {error && (
            <Card className="border-destructive/40 bg-destructive/10">
              <CardContent className="flex gap-2 p-4 text-sm text-destructive">
                <ShieldAlert className="h-4 w-4 shrink-0" /> {error}
              </CardContent>
            </Card>
          )}

          <div className="grid gap-3 md:grid-cols-4">
            {['active', 'pending', 'open', 'executing', 'failed', 'filled'].map((key) => (
              <Card key={key}>
                <CardHeader className="p-4 pb-2"><CardTitle className="text-sm capitalize text-muted-foreground">{key}</CardTitle></CardHeader>
                <CardContent className="p-4 pt-0 text-2xl font-semibold">{data?.orders?.[key] ?? '—'}</CardContent>
              </Card>
            ))}
          </div>

          <Section title="Cron jobs" rows={data?.cron_jobs} />
          <Section title="Recent cron runs" rows={data?.cron_recent_runs} />
          <Section title="Recent HTTP responses" rows={data?.http_recent} />
          <Section title="Execution runs" rows={data?.recent_runs} />
          <Section title="Duplicate push tokens" rows={data?.duplicate_tokens} empty="No duplicate token ownership found" />
          <Section title="Push token mappings" rows={data?.token_mappings} />
        </div>
      </div>
    </DesktopLayout>
  );
}

function Section({ title, rows, empty = 'No rows' }: { title: string; rows?: any[]; empty?: string }) {
  return (
    <Card>
      <CardHeader className="p-4"><CardTitle className="text-base">{title}</CardTitle></CardHeader>
      <CardContent className="space-y-2 p-4 pt-0">
        {!rows?.length ? <p className="text-sm text-muted-foreground">{empty}</p> : rows.map((row, index) => (
          <div key={index} className="overflow-x-auto rounded-md border border-border bg-muted/30 p-3 text-xs">
            <div className="mb-2 flex items-center gap-2">
              <Badge variant="secondary">#{index + 1}</Badge>
              {row.status && <Badge variant={row.status === 'failed' ? 'destructive' : 'outline'}>{row.status}</Badge>}
            </div>
            <pre className="whitespace-pre-wrap break-words font-mono text-muted-foreground">{JSON.stringify(row, null, 2)}</pre>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
