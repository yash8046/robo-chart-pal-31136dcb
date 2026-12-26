// The row above every watchlist: its lists, "+" for another one (Pro and Elite) and how full it is.
import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useSubscription } from '@/hooks/useSubscription';
import { useWatchlist } from '@/hooks/useWatchlist';
import { checkListName, MAX_NAME, symbolLimit } from '@/lib/watchlistPolicy';
import { FIRST_LIST, type WatchMarket } from '@/lib/watchlists';
import { cn } from '@/lib/utils';

export default function WatchlistTabs({ market, className }: { market: WatchMarket; className?: string }) {
  const w = useWatchlist(market);
  const { plan } = useSubscription();
  const [editing, setEditing] = useState<'new' | 'rename' | null>(null);
  const [deleting, setDeleting] = useState(false);
  const open = w.lists.find(l => l.id === w.openId) ?? w.lists[0];

  return (
    <div className={cn('flex items-center gap-2', className)}>
      <div role="tablist" aria-label="Your watchlists" className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto scrollbar-none">
        {w.lists.map(list => {
          const active = list.id === open.id;
          return (
            <button key={list.id} type="button" role="tab" aria-selected={active} onClick={() => { if (!active) w.open(list.id); }}
              className={cn('min-h-9 max-w-[160px] shrink-0 truncate rounded-full border px-3.5 text-[12px] font-medium transition-colors active:scale-[0.98]', active ? 'border-primary/30 bg-primary/15 text-primary' : 'border-border/50 bg-card/60 text-muted-foreground')}>
              {list.name}
            </button>
          );
        })}
        <button type="button" aria-label="New watchlist" onClick={() => { if (w.mayCreate()) setEditing('new'); }} className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-dashed border-border/70 text-muted-foreground active:scale-95"><Plus className="h-4 w-4" /></button>
      </div>
      <span className={cn('shrink-0 text-[11px] tabular-nums', w.items.length >= symbolLimit(plan) ? 'text-warning' : 'text-muted-foreground')} aria-label={`${w.items.length} of ${symbolLimit(plan)} symbols`}>{w.items.length}/{symbolLimit(plan)}</span>
      {w.lists.length > 1 && <>
        <button type="button" aria-label={`Rename ${open.name}`} onClick={() => setEditing('rename')} className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground active:scale-95"><Pencil className="h-4 w-4" /></button>
        {open.id !== FIRST_LIST && <button type="button" aria-label={`Delete ${open.name}`} onClick={() => setDeleting(true)} className="-ml-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted-foreground active:scale-95"><Trash2 className="h-4 w-4" /></button>}
      </>}

      <NameDialog
        open={editing !== null}
        title={editing === 'rename' ? 'Rename watchlist' : 'New watchlist'}
        initial={editing === 'rename' ? open.name : ''}
        taken={w.lists.filter(l => editing !== 'rename' || l.id !== open.id).map(l => l.name)}
        onClose={() => setEditing(null)}
        onSave={name => { if (editing === 'rename') w.rename(open.id, name); else w.create(name); setEditing(null); }}
      />
      <ConfirmDialog open={deleting} tone="danger" icon={<Trash2 className="h-6 w-6" />} title={`Delete “${open.name}”?`} description="The list and its symbols are removed. Your other lists stay." confirmLabel="Delete" onClose={() => setDeleting(false)} onConfirm={() => { w.remove(open.id); setDeleting(false); }} />
    </div>
  );
}

/** Asks for a short unique name. Used for watchlists and saved baskets. */
export function NameDialog({ open, title, initial, taken, onClose, onSave }: { open: boolean; title: string; initial: string; taken: readonly string[]; onClose: () => void; onSave: (name: string) => void }) {
  return (
    <Dialog open={open} onOpenChange={next => { if (!next) onClose(); }}>
      <DialogContent className="max-w-[340px] rounded-3xl">
        <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription className="sr-only">Enter a name.</DialogDescription></DialogHeader>
        {open && <NameForm initial={initial} taken={taken} onClose={onClose} onSave={onSave} />}
      </DialogContent>
    </Dialog>
  );
}
function NameForm({ initial, taken, onClose, onSave }: { initial: string; taken: readonly string[]; onClose: () => void; onSave: (name: string) => void }) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState('');
  return (
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); const checked = checkListName(name, taken); if ('error' in checked) setError(checked.error); else onSave(checked.name); }}>
      <div>
        <Input autoFocus value={name} maxLength={MAX_NAME + 8} aria-label="Name" aria-invalid={!!error} placeholder="Name" onChange={e => { setName(e.target.value); setError(''); }} className="min-h-12 rounded-2xl text-base" />
        {error && <p role="alert" className="mt-1.5 text-[12px] text-warning">{error}</p>}
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <Button type="button" variant="outline" className="min-h-11 rounded-full" onClick={onClose}>Cancel</Button>
        <Button type="submit" className="min-h-11 rounded-full" disabled={!name.trim()}>Save</Button>
      </div>
    </form>
  );
}
