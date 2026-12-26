import { useMemo, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, ListOrdered, Plus, ShoppingBasket, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import ToolLayout from '@/components/tools/ToolLayout';
import BasketSheet from '@/components/fno/BasketSheet';
import { NameDialog } from '@/components/watchlist/WatchlistTabs';
import { Button } from '@/components/ui/button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { useSubscription } from '@/hooks/useSubscription';
import { isStockLeg, legExpired } from '@/lib/fno/basket';
import { MAX_BASKETS, MAX_LEGS, maySaveBaskets, QUICK_LEGS } from '@/lib/fno/basketPolicy';
import { basketsVersion, createBasket, deleteBasket, readBaskets, subscribeBaskets, updateBasket, type SavedBasket } from '@/lib/fno/savedBaskets';

function summary({ legs }: SavedBasket): string {
  const shares = legs.filter(isStockLeg).length, contracts = legs.length - shares, expired = legs.filter(l => legExpired(l)).length;
  return [`${legs.length}/${MAX_LEGS} legs`, contracts && `${contracts} F&O`, shares && `${shares} ${shares === 1 ? 'share' : 'shares'}`, expired && `${expired} expired`].filter(Boolean).join(' · ');
}

export default function BasketsPage() {
  const { plan } = useSubscription();
  const allowed = maySaveBaskets(plan);
  const version = useSyncExternalStore(subscribeBaskets, basketsVersion, () => '');
  const baskets = useMemo(() => readBaskets(), [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const [openId, setOpenId] = useState<string | null>(null);
  const [naming, setNaming] = useState<'new' | 'rename' | null>(null);
  const [deleting, setDeleting] = useState<SavedBasket | null>(null);
  const open = baskets.find(b => b.id === openId);

  const create = () => {
    if (baskets.length >= MAX_BASKETS) toast.error(`You can save up to ${MAX_BASKETS} baskets.`);
    else setNaming('new');
  };

  return (
    <ToolLayout title="Basket Orders">
      <div className="mx-auto w-full max-w-2xl space-y-3">
        {allowed && baskets.length > 0 && <div className="flex items-center justify-between gap-3 px-1"><p className="text-[12px] tabular-nums text-muted-foreground">{baskets.length} of {MAX_BASKETS} baskets</p><Button variant="outline" className="min-h-10 rounded-full px-4 text-[13px]" onClick={create}><Plus className="h-4 w-4" />New basket</Button></div>}

        {baskets.length > 0 && <ul className="space-y-2">
          {baskets.map(b => (
            <li key={b.id} className="flex items-center rounded-2xl border border-border/40 bg-card/80 pr-1.5 shadow-sm">
              <button type="button" disabled={!allowed} onClick={() => setOpenId(b.id)} className="flex min-h-[72px] min-w-0 flex-1 items-center gap-3 px-3.5 text-left active:scale-[0.99] disabled:opacity-60">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><ShoppingBasket className="h-5 w-5" /></span>
                <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-semibold">{b.name}</span><span className="block truncate text-[12px] tabular-nums text-muted-foreground">{summary(b)}</span></span>
                {allowed && <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />}
              </button>
              <button type="button" aria-label={`Delete ${b.name}`} onClick={() => setDeleting(b)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-loss active:scale-95"><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>}

        {(!allowed || !baskets.length) && (
          <section className="flex flex-col items-center rounded-3xl border border-border/40 bg-card/60 px-6 py-10 text-center">
            <span className="grid h-16 w-16 place-items-center rounded-full bg-primary/10 text-primary"><ShoppingBasket className="h-7 w-7" /></span>
            <h2 className="mt-4 text-base font-semibold">{allowed ? 'Create your first basket' : baskets.length ? 'Your baskets are kept' : 'Save baskets with Pro or Elite'}</h2>
            <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
              {allowed ? 'Put shares, futures and options together under one name and send them with one swipe.'
                : `Saved baskets hold up to ${MAX_LEGS} orders and can be sent again any time. The quick basket on the option chain is free, with up to ${QUICK_LEGS} legs.`}
            </p>
            {allowed ? <Button className="mt-5 min-h-12 rounded-full px-7" onClick={create}><Plus className="h-4 w-4" />Create basket</Button>
              : <div className="mt-5 flex flex-wrap justify-center gap-2.5"><Button asChild className="min-h-11 rounded-full px-6"><Link to="/credits">See plans</Link></Button><Button asChild variant="outline" className="min-h-11 rounded-full px-5"><Link to="/fno?tab=chain&from=tools"><ListOrdered className="h-4 w-4" />Option chain</Link></Button></div>}
          </section>
        )}
        <p className="px-1 pt-1 text-center text-[11px] leading-snug text-muted-foreground">Practice orders with virtual money. Each order is priced when it is sent.</p>
      </div>

      {open && <BasketSheet open onOpenChange={next => { if (!next) setOpenId(null); }} title={open.name} legs={open.legs} maxLegs={MAX_LEGS} keep onLegs={legs => updateBasket(open.id, { legs })} onRename={() => setNaming('rename')} />}
      <NameDialog open={naming !== null} title={naming === 'rename' ? 'Rename basket' : 'New basket'} initial={naming === 'rename' ? open?.name ?? '' : ''} taken={baskets.filter(b => naming !== 'rename' || b.id !== openId).map(b => b.name)} onClose={() => setNaming(null)}
        onSave={name => { if (naming === 'rename' && openId) updateBasket(openId, { name }); else setOpenId(createBasket(name)); setNaming(null); }} />
      <ConfirmDialog open={!!deleting} tone="danger" icon={<Trash2 className="h-6 w-6" />} title="Delete basket?" description={`“${deleting?.name ?? ''}” and its saved legs are removed. Orders you already sent are not affected.`} confirmLabel="Delete" onClose={() => setDeleting(null)} onConfirm={() => { if (deleting) deleteBasket(deleting.id); setDeleting(null); }} />
    </ToolLayout>
  );
}
