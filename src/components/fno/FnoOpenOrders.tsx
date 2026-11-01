import { useState } from 'react';
import { Loader2, Pencil, Timer, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { contractLabel } from '../../../supabase/functions/_shared/options/orders';
import { fmtExpiry, inr, useFnoAccount, useGttOrders, type FnoOrder, type GttOrder } from '@/lib/fno/api';

const STATUS_CLS: Record<string, string> = { open: 'bg-primary/15 text-primary', pending: 'bg-warning/15 text-warning', filled: 'bg-gain/15 text-gain', cancelled: 'bg-muted text-muted-foreground', rejected: 'bg-loss/15 text-loss', partially_filled: 'bg-warning/15 text-warning' };
const REASON: Record<string, string> = { user: 'cancelled', day_expired: 'expired at close', ioc_not_triggered: 'IOC not filled', contract_expired: 'contract expired', position_closed: 'position closed', oco: 'other leg filled' };
const GTT_STATUS_CLS: Record<GttOrder['status'], string> = { active: 'bg-primary/15 text-primary', triggered: 'bg-gain/15 text-gain', cancelled: 'bg-muted text-muted-foreground', expired: 'bg-muted text-muted-foreground', rejected: 'bg-loss/15 text-loss' };

const gttLabel = (g: GttOrder) => `${g.instrument} ${g.kind === 'future' ? 'FUT' : `${g.strike} ${g.option_type}`}`;

function GttCard({ group }: { group: GttOrder[] }) {
  const gtt = useGttOrders();
  const first = group[0];
  const [editing, setEditing] = useState<string | null>(null);
  const [triggerV, setTriggerV] = useState('');
  const [limitV, setLimitV] = useState('');
  const active = first.status === 'active';
  const save = (g: GttOrder) => gtt.modify.mutate({ gttId: g.id, patch: { triggerPrice: Number(triggerV) || undefined, limitPrice: g.order_type === 'limit' ? Number(limitV) || undefined : undefined } }, { onSuccess: () => setEditing(null) });
  return (
    <article className="glass-card rounded-2xl p-3 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-1.5 font-semibold">
            <span className={first.side === 'buy' ? 'text-gain' : 'text-loss'}>{first.side === 'buy' ? 'Buy' : 'Sell'}</span>
            {gttLabel(first)} · {fmtExpiry(first.expiry)}
            {first.gtt_type === 'oco' && <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-normal text-primary">OCO</span>}
            <span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-normal capitalize', GTT_STATUS_CLS[first.status])}>{first.status}{first.last_reason && first.status !== 'active' ? ` · ${first.last_reason.replaceAll('_', ' ')}` : ''}</span>
          </p>
          <p className="mt-0.5 text-muted-foreground">{first.lots} lot{first.lots > 1 ? 's' : ''} · expires {new Date(first.expires_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}</p>
        </div>
        {active && <Button variant="outline" size="sm" className="min-h-11 shrink-0 rounded-full" disabled={gtt.cancel.isPending} onClick={() => gtt.cancel.mutate({ groupId: first.group_id })}><X />Cancel</Button>}
      </div>
      <div className="mt-2 space-y-1.5">
        {group.map(g => (
          <div key={g.id} className="rounded-xl bg-muted/40 p-2">
            {editing === g.id ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-muted-foreground">Trigger ({g.trigger_dir})<Input inputMode="decimal" value={triggerV} onChange={e => setTriggerV(e.target.value)} className="mt-1 min-h-11 rounded-xl font-mono" /></label>
                  {g.order_type === 'limit' && <label className="text-muted-foreground">Limit<Input inputMode="decimal" value={limitV} onChange={e => setLimitV(e.target.value)} className="mt-1 min-h-11 rounded-xl font-mono" /></label>}
                </div>
                <div className="flex gap-2">
                  <Button className="btn-gradient-primary min-h-11 flex-1 rounded-full" disabled={gtt.modify.isPending} onClick={() => save(g)}>{gtt.modify.isPending && <Loader2 className="animate-spin" />}Save</Button>
                  <Button variant="outline" className="min-h-11 rounded-full" onClick={() => setEditing(null)}>Back</Button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 font-mono">
                <p><span className="text-muted-foreground">{g.trigger_dir === 'above' ? '↑' : '↓'} </span>{g.trigger_price.toFixed(2)}<span className="text-muted-foreground"> → {g.order_type}</span>{g.limit_price ? ` @ ${g.limit_price.toFixed(2)}` : ''}</p>
                {active && <Button variant="ghost" size="sm" className="min-h-11" aria-label="Modify GTT leg" onClick={() => { setEditing(g.id); setTriggerV(String(g.trigger_price)); setLimitV(String(g.limit_price ?? '')); }}><Pencil /></Button>}
              </div>
            )}
          </div>
        ))}
      </div>
    </article>
  );
}

function AmoCard({ order }: { order: FnoOrder }) {
  const account = useFnoAccount();
  const [editing, setEditing] = useState(false);
  const [priceV, setPriceV] = useState(String(order.limit_price ?? ''));
  const release = order.release_at ? new Date(order.release_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'next open';
  const save = () => account.modifyAmo.mutate({ orderId: order.id, limitPrice: Number(priceV) }, {
    onSuccess: () => { toast.success('After-market order updated'); setEditing(false); },
    onError: e => toast.error(e.message),
  });
  return (
    <article className="glass-card rounded-2xl p-3 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-1.5 font-semibold"><span className={order.side === 'buy' ? 'text-gain' : 'text-loss'}>{order.side === 'buy' ? 'Buy' : 'Sell'}</span>{contractLabel(order)} · {fmtExpiry(order.expiry)}<span className="rounded-full bg-warning/15 px-1.5 py-0.5 text-[10px] font-normal text-warning">AMO · parked</span></p>
          <p className="mt-0.5 font-mono text-muted-foreground">{order.lots} lot{order.lots > 1 ? 's' : ''} @ {order.limit_price?.toFixed(2)} · locked {inr(order.locked_amount, 0)}</p>
          <p className="mt-0.5 flex items-center gap-1 text-[11px] text-muted-foreground"><Timer className="h-3 w-3" />Releases {release} IST</p>
        </div>
        <div className="flex shrink-0 flex-col gap-1">
          <Button variant="ghost" size="sm" className="min-h-11" aria-label="Modify after-market order" onClick={() => setEditing(v => !v)}><Pencil /></Button>
          <Button variant="outline" size="sm" className="min-h-11 rounded-full" disabled={account.cancelOrder.isPending} onClick={() => account.cancelOrder.mutate(order.id, { onSuccess: () => toast.success('After-market order cancelled'), onError: e => toast.error(e.message) })}><X /></Button>
        </div>
      </div>
      {editing && <div className="mt-2 flex gap-2">
        <Input inputMode="decimal" value={priceV} onChange={e => setPriceV(e.target.value)} className="min-h-11 rounded-xl font-mono" aria-label="AMO limit price" />
        <Button className="btn-gradient-primary min-h-11 rounded-full" disabled={account.modifyAmo.isPending} onClick={save}>{account.modifyAmo.isPending && <Loader2 className="animate-spin" />}Save</Button>
      </div>}
    </article>
  );
}

function BracketCard({ group, marketOpen }: { group: FnoOrder[]; marketOpen: boolean }) {
  const account = useFnoAccount();
  const sl = group.find(o => o.order_category === 'stop_loss')!;
  const tgt = group.find(o => o.order_category === 'target')!;
  const [editing, setEditing] = useState(false);
  const [slV, setSlV] = useState(String(sl.limit_price ?? ''));
  const [tgV, setTgV] = useState(String(tgt.limit_price ?? ''));
  const save = () => account.modifySlTp.mutate({ groupId: sl.bracket_group_id!, stopLoss: Number(slV), target: Number(tgV) }, {
    onSuccess: () => { toast.success('Stop-loss and target updated'); setEditing(false); },
    onError: e => toast.error(e.message),
  });
  return (
    <article className="glass-card rounded-2xl p-3 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0"><p className="font-semibold">Bracket · {contractLabel(sl)}</p><p className="text-muted-foreground">{fmtExpiry(sl.expiry)} · {sl.lots} lot{sl.lots > 1 ? 's' : ''} · exits on {sl.side === 'sell' ? 'long' : 'short'} premium</p></div>
        <Button variant="ghost" size="sm" className="min-h-11" aria-label="Modify stop-loss and target" onClick={() => setEditing(v => !v)}><Pencil />Modify</Button>
      </div>
      {!editing ? <div className="mt-2 grid grid-cols-2 gap-2 font-mono">
        <p><span className="text-muted-foreground">SL </span><span className="text-loss">{sl.limit_price?.toFixed(2)}</span></p>
        <p className="text-right"><span className="text-muted-foreground">Target </span><span className="text-gain">{tgt.limit_price?.toFixed(2)}</span></p>
      </div> : <div className="mt-2 space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <label className="text-muted-foreground">Stop-loss<Input inputMode="decimal" value={slV} onChange={e => setSlV(e.target.value)} className="mt-1 min-h-11 rounded-xl font-mono" /></label>
          <label className="text-muted-foreground">Target<Input inputMode="decimal" value={tgV} onChange={e => setTgV(e.target.value)} className="mt-1 min-h-11 rounded-xl font-mono" /></label>
        </div>
        <Button className="btn-gradient-primary min-h-11 w-full rounded-full" disabled={account.modifySlTp.isPending} onClick={save}>{account.modifySlTp.isPending && <Loader2 className="animate-spin" />}Save levels</Button>
      </div>}
      {!marketOpen && <p className="mt-2 text-[11px] text-muted-foreground">Exits are checked during market hours.</p>}
    </article>
  );
}

export default function FnoOpenOrders({ orders, marketOpen }: { orders: FnoOrder[]; marketOpen: boolean }) {
  const account = useFnoAccount();
  const gtt = useGttOrders();
  const [cancelling, setCancelling] = useState<string | null>(null);
  const active = orders.filter(o => o.status === 'pending' || o.status === 'open');
  const amos = active.filter(o => o.amo_status === 'parked');
  const limits = active.filter(o => o.order_category === 'limit' && o.amo_status !== 'parked');
  const brackets = Object.values(active.filter(o => o.bracket_group_id && (o.order_category === 'stop_loss' || o.order_category === 'target')).reduce<Record<string, FnoOrder[]>>((acc, o) => { (acc[o.bracket_group_id!] ??= []).push(o); return acc; }, {})).filter(g => g.some(o => o.order_category === 'stop_loss') && g.some(o => o.order_category === 'target'));
  const recent = orders.filter(o => !(o.status === 'pending' || o.status === 'open') && o.order_category === 'limit').slice(0, 8);
  const gttGroups = Object.values((gtt.data?.gtts ?? []).reduce<Record<string, GttOrder[]>>((acc, g) => { (acc[g.group_id] ??= []).push(g); return acc; }, {}));
  const activeGtts = gttGroups.filter(g => g[0].status === 'active');
  const pastGtts = gttGroups.filter(g => g[0].status !== 'active').slice(0, 5);
  const cancel = (o: FnoOrder) => { setCancelling(o.id); account.cancelOrder.mutate(o.id, { onSuccess: () => toast.success(`Order cancelled · ${inr(o.locked_amount)} released`), onError: e => toast.error(e.message), onSettled: () => setCancelling(null) }); };
  return (
    <section aria-label="Open orders" className="space-y-2">
      <h2 className="text-sm font-semibold">Open orders ({limits.length + brackets.length})</h2>
      {limits.length + brackets.length === 0 && <p className="text-sm text-muted-foreground">No open F&O orders. Choose Limit or Bracket in the order ticket.</p>}
      {amos.length > 0 && <div className="space-y-2 pt-1">
        <h3 className="text-xs font-semibold text-muted-foreground">AMO · parked ({amos.length})</h3>
        {amos.map(o => <AmoCard key={o.id} order={o} />)}
      </div>}
      {(activeGtts.length > 0 || pastGtts.length > 0) && <div className="space-y-2 pt-1">
        <h3 className="text-xs font-semibold text-muted-foreground">GTT ({activeGtts.length} active)</h3>
        {activeGtts.map(g => <GttCard key={g[0].group_id} group={g} />)}
        {pastGtts.length > 0 && <details className="text-xs"><summary className="min-h-11 cursor-pointer py-3 text-muted-foreground">Past GTTs ({pastGtts.length})</summary><div className="space-y-2">{pastGtts.map(g => <GttCard key={g[0].group_id} group={g} />)}</div></details>}
      </div>}
      {limits.map(o => (
        <article key={o.id} className="glass-card flex items-center justify-between gap-2 rounded-2xl p-3 text-xs">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-1.5 font-semibold"><span className={o.side === 'buy' ? 'text-gain' : 'text-loss'}>{o.side === 'buy' ? 'Buy' : 'Sell'}</span>{contractLabel(o)} · {fmtExpiry(o.expiry)}<span className={cn('rounded-full px-1.5 py-0.5 text-[10px] font-normal capitalize', STATUS_CLS[o.status])}>{o.status === 'pending' ? `queued ${fmtExpiry(o.trading_day)}` : o.status}</span></p>
            <p className="font-mono text-muted-foreground">{o.lots} lot{o.lots > 1 ? 's' : ''} @ {o.limit_price?.toFixed(2)} · {o.time_in_force} · locked {inr(o.locked_amount, 0)}</p>
          </div>
          <Button variant="outline" size="sm" className="min-h-11 shrink-0 rounded-full" disabled={cancelling === o.id} onClick={() => cancel(o)}>{cancelling === o.id ? <Loader2 className="animate-spin" /> : <X />}Cancel</Button>
        </article>
      ))}
      {brackets.map(g => <BracketCard key={g[0].bracket_group_id} group={g} marketOpen={marketOpen} />)}
      {recent.length > 0 && <details className="text-xs"><summary className="min-h-11 cursor-pointer py-3 text-muted-foreground">Recent orders ({recent.length})</summary>
        <ul className="space-y-1">{recent.map(o => <li key={o.id} className="flex justify-between gap-2 font-mono"><span className="truncate">{o.side === 'buy' ? 'B' : 'S'} {contractLabel(o)} @ {o.limit_price?.toFixed(2)}</span><span className={cn('shrink-0 rounded-full px-1.5', STATUS_CLS[o.status])}>{o.status === 'filled' ? `filled ${o.executed_price?.toFixed(2)}` : REASON[o.cancel_reason ?? ''] ?? o.status}</span></li>)}</ul>
      </details>}
    </section>
  );
}
