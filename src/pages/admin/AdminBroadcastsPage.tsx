import { useCallback, useEffect, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { AdminError, AdminPageHeader, RefreshButton } from '@/components/admin/AdminPage';
import { useConfirm } from '@/components/admin/useConfirm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { toast } from '@/hooks/use-toast';
import { useAdminRole } from '@/hooks/useAdminRole';
import { adminFunction, adminRpc, errorMessage } from '@/lib/adminRequests';

type Broadcast = { id: string; created_at: string; title: string; body: string; category: string; read_count: number };
type Message = { id: string; title: string; body: string };
const CATEGORIES: [value: string, label: string][] = [['announcement', 'Announcement'], ['product', 'Product'], ['market', 'Market'], ['maintenance', 'Maintenance'], ['promo', 'Offer']];

export default function AdminBroadcastsPage() {
  const { isSuperAdmin } = useAdminRole();
  const [list, setList] = useState<Broadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setList((await adminRpc<Broadcast[] | null>('admin_list_broadcasts', { _limit: 50 })) ?? []); setError(null); } catch (e) { setError(errorMessage(e)); }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <div className="space-y-4">
      <AdminPageHeader title="Broadcasts" description="Messages that go to every user."><RefreshButton onClick={load} loading={loading} /></AdminPageHeader>
      {isSuperAdmin ? <Composer onSent={load} /> : <Card className="border-border/50 bg-muted/30 p-4 text-sm text-muted-foreground">Only a super admin can send a broadcast.</Card>}
      <AdminError message={error} onRetry={load} />
      <Card className="overflow-hidden border-border/50 bg-muted/30">
        <h2 className="border-b border-border/50 px-4 py-3 text-sm font-semibold">Latest 50, automatic ones included</h2>
        {list.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">{loading ? 'Loading…' : error ? 'Could not load the broadcasts.' : 'No broadcasts yet.'}</p> : (
          <ul className="divide-y divide-border/50">
            {list.map((b) => (
              <li key={b.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{b.title}</span><Badge variant="outline" className="text-[10px] font-normal">{b.category.replace(/_/g, ' ')}</Badge></div>
                <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{b.body}</p>
                <p className="mt-1 text-xs text-muted-foreground">{new Date(b.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}, read by {Number(b.read_count).toLocaleString('en-IN')}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function Composer({ onSent }: { onSent: () => void }) {
  const { confirm, dialog } = useConfirm();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState('announcement');
  const [sending, setSending] = useState(false);
  // In the inbox already, but the push did not go out. Sending again is safe:
  // the server skips every phone that already got this broadcast.
  const [unpushed, setUnpushed] = useState<Message | null>(null);

  const push = async (message: Message) => {
    try {
      const result = await adminFunction<{ sent?: number; skipped?: string }>('send-push', {
        all_users: true, title: message.title, body: message.body, category: 'announcement', skip_center: true, ignore_daily_cap: true, ignore_quiet_hours: false,
        data: { broadcast_id: message.id, source: 'admin_broadcast', dedupe_key: `admin_broadcast_${message.id}` },
      });
      setUnpushed(null);
      const sent = result?.sent ?? 0;
      toast({ title: 'Broadcast sent', description: sent ? `In every inbox and pushed to ${sent.toLocaleString('en-IN')} phones.` : `In every inbox. No phone got a push${result?.skipped ? ` (${result.skipped.replace(/_/g, ' ')})` : ''}.` });
    } catch (e) {
      setUnpushed(message);
      toast({ title: 'In every inbox, but the push failed', description: errorMessage(e), variant: 'destructive' });
    }
  };

  const send = async () => {
    const message = { title: title.trim(), body: body.trim() };
    const reach = await adminRpc<{ users: number }>('admin_push_reach').catch(() => null);
    const answer = await confirm({
      title: 'Send this to every user?', confirmLabel: 'Send to everyone',
      description: <><strong className="block text-foreground">{message.title}</strong><span className="block whitespace-pre-line">{message.body}</span><span className="mt-2 block">It appears in every inbox{reach ? ` and is pushed to up to ${reach.users.toLocaleString('en-IN')} people` : ' and as a push'}. It cannot be taken back.</span></>,
    });
    if (answer === null) return;
    setSending(true);
    try {
      const { id } = await adminRpc<{ id: string }>('admin_send_broadcast', { _title: message.title, _body: message.body, _category: category, _data: {} });
      setTitle('');
      setBody('');
      await push({ id, ...message });
      onSent();
    } catch (e) { toast({ title: 'Broadcast not sent', description: errorMessage(e), variant: 'destructive' }); }
    setSending(false);
  };
  const retry = async () => { if (unpushed) { setSending(true); await push(unpushed); setSending(false); } };

  return (
    <Card className="space-y-4 border-border/50 bg-muted/30 p-4">
      {unpushed && <AdminError message={`The push for "${unpushed.title}" did not go out.`} onRetry={retry} />}
      <div className="space-y-1.5"><Label htmlFor="broadcast-title">Title</Label><Input id="broadcast-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} /></div>
      <div className="space-y-1.5">
        <div className="flex justify-between"><Label htmlFor="broadcast-body">Message</Label><span className="text-xs tabular-nums text-muted-foreground">{body.length} of 500</span></div>
        <Textarea id="broadcast-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} rows={4} />
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Type of message">
        {CATEGORIES.map(([value, label]) => <Button key={value} size="sm" variant={category === value ? 'secondary' : 'outline'} aria-pressed={category === value} onClick={() => setCategory(value)}>{label}</Button>)}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">People who turned announcements off get no push. Quiet hours are respected.</p>
        <Button size="sm" onClick={send} disabled={sending || !title.trim() || !body.trim()}>{sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send</Button>
      </div>
      {dialog}
    </Card>
  );
}
