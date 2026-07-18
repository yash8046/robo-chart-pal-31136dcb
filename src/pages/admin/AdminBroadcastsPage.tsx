import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, Send, Bell, Eye } from 'lucide-react';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

interface Broadcast {
  id: string; created_at: string; title: string; body: string;
  category: string; data: any; read_count: number;
}
const CATEGORIES = ['announcement', 'product', 'market', 'maintenance', 'promo'];

export default function AdminBroadcastsPage() {
  const [list, setList] = useState<Broadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState('announcement');
  const [sending, setSending] = useState(false);

  const load = async () => {
    setLoading(true);
    const { data, error } = await (supabase as any).rpc('admin_list_broadcasts', { _limit: 50 });
    if (error) toast({ title: 'Failed to load broadcasts', description: error.message, variant: 'destructive' });
    else setList((data as Broadcast[]) || []);
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const send = async () => {
    if (!title.trim() || !body.trim()) {
      toast({ title: 'Title and body required', variant: 'destructive' }); return;
    }
    setSending(true);
    const { data, error } = await (supabase as any).rpc('admin_send_broadcast', {
      _title: title.trim(), _body: body.trim(), _category: category, _data: {},
    });
    if (error) {
      toast({ title: 'Send failed', description: error.message, variant: 'destructive' });
      setSending(false); return;
    }

    // Also fire FCM push to all opted-in users (in-app row already exists from RPC).
    let pushNote = '';
    try {
      const { data: pushRes, error: pushErr } = await supabase.functions.invoke('send-push', {
        body: {
          all_users: true,
          title: title.trim(),
          body: body.trim(),
          category: 'announcement',
          data: { broadcast_id: data, source: 'admin_broadcast', dedupe_key: `admin_broadcast_${data}` },
          skip_center: true,
          ignore_daily_cap: true,
          ignore_quiet_hours: false,
        },
      });
      if (pushErr) pushNote = ` (push failed: ${pushErr.message})`;
      else if (pushRes) pushNote = ` • Push sent to ${pushRes.sent ?? 0} users${pushRes.skipped ? ` (${pushRes.skipped})` : ''}`;
    } catch (e: any) {
      pushNote = ` (push error: ${e?.message || e})`;
    }

    toast({ title: 'Broadcast sent', description: `In-app delivered.${pushNote}` });
    setTitle(''); setBody('');
    setSending(false);
    load();
  };


  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Broadcasts</h1>
        <p className="mt-1 text-sm text-muted-foreground">Send announcements to every user. Stored in-app and (optionally) pushed.</p>
      </div>

      <Card className="border-border/50 bg-muted/30 p-4">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Send className="h-4 w-4" /> Composer</h2>
        <div className="space-y-3">
          <Input placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120}
            className="border-border/50 bg-transparent" />
          <Textarea placeholder="Message body…" value={body} onChange={(e) => setBody(e.target.value)} maxLength={500}
            className="min-h-24 border-border/50 bg-transparent" />
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap gap-1.5">
              {CATEGORIES.map((c) => (
                <button key={c} onClick={() => setCategory(c)}
                  className={cn('rounded-md px-2.5 py-1 text-xs capitalize',
                    category === c ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:bg-muted/40')}>{c}</button>
              ))}
            </div>
            <span className="ml-auto text-xs text-muted-foreground">Sends in-app bell + FCM push to opted-in users.</span>
            <Button size="sm" onClick={send} disabled={sending || !title.trim() || !body.trim()}>
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">{body.length}/500 chars</p>
        </div>
      </Card>

      <Card className="border-border/50 bg-muted/30">
        <div className="flex items-center justify-between border-b border-border/50 px-4 py-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Bell className="h-4 w-4" /> Recent broadcasts</h2>
          <span className="text-xs text-muted-foreground">{list.length}</span>
        </div>
        <div className="divide-y divide-white/5">
          {loading ? (
            <div className="flex items-center justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : list.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">No broadcasts yet.</div>
          ) : list.map((b) => (
            <div key={b.id} className="px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{b.title}</span>
                    <Badge variant="outline" className="h-4 px-1 text-[9px] uppercase">{b.category}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{b.body}</p>
                </div>
                <div className="text-right text-xs text-muted-foreground shrink-0">
                  <div>{new Date(b.created_at).toLocaleString('en-GB')}</div>
                  <div className="mt-1 flex items-center justify-end gap-1"><Eye className="h-3 w-3" /> {b.read_count} reads</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
