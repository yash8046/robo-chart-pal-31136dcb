// F&O orders for phone, desktop and the portfolio. One list with four views: waiting orders,
// price triggers, after-market orders and what is done.
import { useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { InstrumentLogo } from '@/components/fno/ContractLogo';
import FnoLoadFailed from '@/components/fno/FnoLoadFailed';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { haptics } from '@/lib/haptics';
import { cn } from '@/lib/utils';
import { fmtExpiry, inr, useFnoAccount, useGttOrders, type FnoOrder, type GttOrder } from '@/lib/fno/api';
import { historyText, openCount, splitOrders, type BracketGroup, type OrdersTab } from '@/lib/fno/orders';
import { lotsText, rupees } from '@/lib/fno/positions';
import { contractLabel } from '../../../supabase/functions/_shared/options/orders';

const EMPTY: Record<OrdersTab, string> = {
  open: 'No waiting orders. A limit order or a stop-loss and target you set shows here.',
  gtt: 'No triggers. A GTT waits up to a year for a price and then places your order.',
  amo: 'No after-market orders. They can be placed while the market is closed.',
  history: 'Nothing yet. Filled, cancelled and expired orders show here.',
};
const istTime = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const istDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });

interface Level { key: string; label: string; value: number }
interface Edit { title: string; levels: Level[]; save: (values: Record<string, number>) => Promise<unknown> }

function Row({ symbol, side, name, detail, value, note, children }: { symbol: string; side: 'buy' | 'sell'; name: string; detail: ReactNode; value: ReactNode; note?: ReactNode; children?: ReactNode }) {
  return (
    <li className="px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <InstrumentLogo symbol={symbol} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold"><span className={side === 'buy' ? 'text-gain' : 'text-loss'}>{side === 'buy' ? 'Buy' : 'Sell'}</span> {name}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
        </div>
        <div className="shrink-0 text-right text-sm tabular-nums">{value}</div>
      </div>
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
      {children && <div className="mt-2 flex gap-2">{children}</div>}
    </li>
  );
}

function Actions({ name, busy, onEdit, onCancel }: { name: string; busy: boolean; onEdit: () => void; onCancel?: () => void }) {
  return (
    <>
      <Button variant="outline" className="min-h-9 rounded-full px-4 text-[13px]" disabled={busy} onClick={onEdit} aria-label={`Change ${name}`}>Change</Button>
      {onCancel && <Button variant="ghost" className="min-h-9 rounded-full px-4 text-[13px] text-muted-foreground" disabled={busy} onClick={onCancel} aria-label={`Cancel ${name}`}>{busy && <Loader2 className="animate-spin" />}Cancel order</Button>}
    </>
  );
}

function EditSheet({ edit, onClose }: { edit: Edit | null; onClose: () => void }) {
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const value = (l: Level) => draft[l.key] ?? String(l.value);
  const valid = !!edit && edit.levels.every(l => Number(value(l)) > 0);
  const changed = !!edit && edit.levels.some(l => Number(value(l)) !== l.value);
  const close = () => { setDraft({}); onClose(); };
  const save = async () => {
    if (!edit || !valid) return;
    setSaving(true);
    try {
      await edit.save(Object.fromEntries(edit.levels.map(l => [l.key, Number(value(l))])));
      haptics.success();
      toast.success('Order changed');
      close();
    } catch (e) {
      haptics.error();
      toast.error(e instanceof Error ? e.message : 'The order could not be changed.');
    } finally { setSaving(false); }
  };
  return (
    <Sheet open={!!edit} onOpenChange={open => { if (!open && !saving) close(); }}>
      <SheetContent side="bottom" overlayClassName="z-[205]" className="z-[210] mx-auto w-full max-w-lg rounded-t-3xl border-x border-border/60 px-5 pb-[calc(var(--app-safe-area-inset-bottom)+20px)] pt-6">
        <SheetHeader className="pr-10 text-left">
          <SheetTitle className="text-lg leading-tight">{edit?.title}</SheetTitle>
          <SheetDescription>Prices per unit in rupees.</SheetDescription>
        </SheetHeader>
        <form className="mt-5" onSubmit={e => { e.preventDefault(); void save(); }}>
          <div className={cn('grid gap-3', (edit?.levels.length ?? 0) > 1 && 'grid-cols-2')}>
            {edit?.levels.map(l => (
              <label key={l.key} className="block text-xs text-muted-foreground">{l.label}
                <Input inputMode="decimal" autoComplete="off" value={value(l)} onChange={e => setDraft(d => ({ ...d, [l.key]: e.target.value }))} className="mt-1 min-h-11 rounded-xl text-base tabular-nums text-foreground" />
              </label>
            ))}
          </div>
          <Button type="submit" className="mt-5 min-h-12 w-full rounded-full text-base font-semibold" disabled={!valid || !changed || saving}>{saving && <Loader2 className="animate-spin" />}Save</Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}

export default function FnoOrders({ hideWhenEmpty, title }: { /** For a page that shows orders among other things. */ hideWhenEmpty?: boolean; title?: ReactNode }) {
  const account = useFnoAccount();
  const gtt = useGttOrders();
  const [tab, setTab] = useState<OrdersTab>('open');
  const [edit, setEdit] = useState<Edit | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!account.data) {
    if (hideWhenEmpty) return null;
    if (account.error) return <FnoLoadFailed what="orders" error={account.error} onRetry={() => account.refetch()} />;
    return <div className="space-y-3" role="status" aria-label="Loading orders"><Skeleton className="h-11 rounded-full" /><Skeleton className="h-20 rounded-2xl" /><Skeleton className="h-20 rounded-2xl" /></div>;
  }

  const lists = splitOrders(account.data.orders ?? [], gtt.data?.gtts ?? []);
  const counts = { open: openCount(lists), gtt: lists.gtt.length, amo: lists.amo.length };
  if (hideWhenEmpty && !counts.open && !counts.gtt && !counts.amo && !lists.history.length) return null;

  const cancel = (o: FnoOrder) => {
    setBusyId(o.id);
    account.cancelOrder.mutate(o.id, {
      onSuccess: () => { haptics.light(); toast.success('Order cancelled', { description: o.locked_amount > 0 ? `${inr(o.locked_amount)} is available again.` : undefined }); },
      onError: e => { haptics.error(); toast.error(e.message); },
      onSettled: () => setBusyId(null),
    });
  };
  const changeLimit = (o: FnoOrder) => setEdit({
    title: `Change ${contractLabel(o)}`, levels: [{ key: 'limit', label: 'Limit price', value: o.limit_price ?? 0 }],
    save: v => account.modifyAmo.mutateAsync({ orderId: o.id, limitPrice: v.limit }),
  });
  const changeBracket = ({ id, stop, target }: BracketGroup) => setEdit({
    title: `Change ${contractLabel(stop)}`,
    levels: [{ key: 'stop', label: 'Stop-loss', value: stop.limit_price ?? 0 }, { key: 'target', label: 'Target', value: target.limit_price ?? 0 }],
    save: v => account.modifySlTp.mutateAsync({ groupId: id, stopLoss: v.stop, target: v.target }),
  });
  const changeGtt = (group: GttOrder[]) => setEdit({
    title: `Change ${contractLabel(group[0])}`,
    levels: group.flatMap(g => [
      { key: `${g.id}:trigger`, label: g.trigger_dir === 'above' ? 'When it rises to' : 'When it falls to', value: g.trigger_price },
      ...(g.order_type === 'limit' ? [{ key: `${g.id}:limit`, label: 'Limit price', value: g.limit_price ?? 0 }] : []),
    ]),
    save: async v => {
      for (const g of group) {
        const triggerPrice = v[`${g.id}:trigger`], limitPrice = v[`${g.id}:limit`] ?? undefined;
        if (triggerPrice === g.trigger_price && (limitPrice ?? null) === (g.order_type === 'limit' ? g.limit_price : null)) continue;
        await gtt.modify.mutateAsync({ gttId: g.id, patch: { triggerPrice, limitPrice } });
      }
    },
  });
  const cancelGtt = (group: GttOrder[]) => {
    setBusyId(group[0].group_id);
    gtt.cancel.mutate({ groupId: group[0].group_id }, { onSuccess: () => haptics.light(), onSettled: () => setBusyId(null) });
  };

  const empty = tab === 'history' ? !lists.history.length : counts[tab] === 0;
  return (
    <section aria-label="F&O orders" className="space-y-3">
      {title}
      <Segmented label="Orders" value={tab} onChange={setTab} options={[
        { key: 'open', label: 'Open', count: counts.open || undefined },
        { key: 'gtt', label: 'GTT', count: counts.gtt || undefined },
        { key: 'amo', label: 'AMO', count: counts.amo || undefined },
        { key: 'history', label: 'History' },
      ]} />
      {empty ? (
        tab === 'gtt' && gtt.isLoading ? <Skeleton className="h-20 rounded-2xl" />
          : tab === 'gtt' && gtt.error && !gtt.data ? (
            <div className="flex flex-col items-center gap-3 px-6 py-8 text-center text-sm">
              <p className="text-muted-foreground">Your triggers could not be loaded.</p>
              <Button variant="outline" className="min-h-11 rounded-full px-6" onClick={() => gtt.refetch()}>Try again</Button>
            </div>
          ) : <p className="px-6 py-8 text-center text-sm text-muted-foreground">{EMPTY[tab]}</p>
      ) : (
        <ul className="divide-y divide-border/60 rounded-2xl border border-border/60 bg-card">
          {tab === 'open' && <>
            {lists.limits.map(o => (
              <Row key={o.id} symbol={o.instrument} side={o.side} name={contractLabel(o)} detail={`${lotsText(o.lots)} · ${fmtExpiry(o.expiry)}`} value={rupees(o.limit_price ?? 0)}
                note={`${o.status === 'pending' ? `Starts ${fmtExpiry(o.trading_day)}` : 'Waiting for this price'}${o.locked_amount > 0 ? ` · ${inr(o.locked_amount, 0)} set aside` : ''}`}>
                <Actions name={contractLabel(o)} busy={busyId === o.id} onEdit={() => changeLimit(o)} onCancel={() => cancel(o)} />
              </Row>
            ))}
            {lists.brackets.map(g => (
              <Row key={g.id} symbol={g.stop.instrument} side={g.stop.side} name={contractLabel(g.stop)} detail={`Exit of ${lotsText(g.stop.lots)} · ${fmtExpiry(g.stop.expiry)}`}
                value={<><span className="block"><span className="text-xs text-muted-foreground">Target </span>{rupees(g.target.limit_price ?? 0)}</span><span className="block"><span className="text-xs text-muted-foreground">Stop </span>{rupees(g.stop.limit_price ?? 0)}</span></>}>
                <Actions name={contractLabel(g.stop)} busy={false} onEdit={() => changeBracket(g)} />
              </Row>
            ))}
          </>}
          {tab === 'gtt' && lists.gtt.map(group => {
            const g = group[0];
            return (
              <Row key={g.group_id} symbol={g.instrument} side={g.side} name={contractLabel(g)} detail={`${lotsText(g.lots)} · ${fmtExpiry(g.expiry)}`}
                value={group.map(x => <span key={x.id} className="block"><span className="text-xs text-muted-foreground">{x.trigger_dir === 'above' ? 'Rises to ' : 'Falls to '}</span>{rupees(x.trigger_price)}</span>)}
                note={`${g.order_type === 'market' ? 'Then a market order' : `Then a limit order at ${group.map(x => rupees(x.limit_price ?? 0)).join(' or ')}`} · until ${istDay(g.expires_at)}`}>
                <Actions name={contractLabel(g)} busy={busyId === g.group_id} onEdit={() => changeGtt(group)} onCancel={() => cancelGtt(group)} />
              </Row>
            );
          })}
          {tab === 'amo' && lists.amo.map(o => (
            <Row key={o.id} symbol={o.instrument} side={o.side} name={contractLabel(o)} detail={`${lotsText(o.lots)} · ${fmtExpiry(o.expiry)}`} value={rupees(o.limit_price ?? 0)}
              note={`Placed ${o.release_at ? istTime(o.release_at) : 'at the next open'}${o.locked_amount > 0 ? ` · ${inr(o.locked_amount, 0)} set aside` : ''}`}>
              <Actions name={contractLabel(o)} busy={busyId === o.id} onEdit={() => changeLimit(o)} onCancel={() => cancel(o)} />
            </Row>
          ))}
          {tab === 'history' && lists.history.map(item => {
            const h = historyText(item);
            return <Row key={item.id} symbol={(item.kind === 'gtt' ? item.gtt : item.order).instrument} side={h.side} name={h.name} detail={`${lotsText(h.lots)} · ${fmtExpiry(h.expiry)}${item.at ? ` · ${istTime(new Date(item.at).toISOString())}` : ''}`} note={h.reason || undefined}
              value={<><span className="block">{h.price !== null ? rupees(h.price) : ''}</span><span className={cn('block text-xs', h.tone === 'gain' ? 'text-gain' : h.tone === 'loss' ? 'text-loss' : 'text-muted-foreground')}>{h.status}</span></>} />;
          })}
        </ul>
      )}
      <EditSheet edit={edit} onClose={() => setEdit(null)} />
    </section>
  );
}
