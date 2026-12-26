import { useState } from 'react';
import { Star } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useWatchlist } from '@/hooks/useWatchlist';
import { cn } from '@/lib/utils';

export default function WatchlistStar({ symbol, name, crypto = false }: { symbol: string; name: string; crypto?: boolean }) {
  const { has, toggle } = useWatchlist(crypto ? 'crypto' : 'stock');
  const [busy, setBusy] = useState(false);
  const saved = has(symbol);
  const label = `${saved ? 'Remove' : 'Add'} ${name} ${saved ? 'from' : 'to'} watchlist`;
  const change = async () => {
    setBusy(true);
    try { await toggle(symbol); }
    catch { toast.error('Could not update watchlist. Please try again.'); }
    finally { setBusy(false); }
  };
  return <Button variant="ghost" size="icon" aria-label={label} title={label} aria-pressed={saved} disabled={busy}
    onClick={event => { event.stopPropagation(); void change(); }}
    className="absolute right-1 top-1 z-10 h-11 w-11 rounded-lg text-muted-foreground hover:bg-muted/60">
    <Star className={cn('h-4 w-4', saved && 'fill-primary/20 text-primary')} />
  </Button>;
}
