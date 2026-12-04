import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { useTradingStore } from '@/stores/tradingStore';
import { supabase } from '@/integrations/supabase/client';
import { promptAuth } from '@/lib/guestMode';
import { cn } from '@/lib/utils';
import { CRYPTO_WATCHLIST_EVENT, loadFavorites, saveFavorites } from '@/lib/cryptoWatchlist';

export default function WatchlistStar({ symbol, name, crypto = false }: { symbol: string; name: string; crypto?: boolean }) {
  const { user, isGuest } = useAuth();
  const watchlist = useTradingStore(s => s.watchlist);
  const watchlistLoaded = useTradingStore(s => s.watchlistLoaded);
  const loadUserWatchlist = useTradingStore(s => s.loadUserWatchlist);
  const [favorites, setFavorites] = useState(loadFavorites);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!crypto) return;
    const refresh = () => setFavorites(loadFavorites());
    window.addEventListener(CRYPTO_WATCHLIST_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => { window.removeEventListener(CRYPTO_WATCHLIST_EVENT, refresh); window.removeEventListener('storage', refresh); };
  }, [crypto]);
  const saved = crypto ? favorites.includes(symbol) : watchlist.some(item => item.symbol === symbol);
  const label = `${saved ? 'Remove' : 'Add'} ${name} ${saved ? 'from' : 'to'} watchlist`;
  const toggle = async () => {
    if (crypto) {
      const current = loadFavorites();
      saveFavorites(current.includes(symbol) ? current.filter(s => s !== symbol) : [...current, symbol]);
      return;
    }
    if (!user || isGuest) { promptAuth('Watchlist', 'Sign in to save your stocks.'); return; }
    setBusy(true);
    try {
      const result = saved
        ? await supabase.from('user_watchlist').delete().eq('user_id', user.id).eq('symbol', symbol)
        : await supabase.from('user_watchlist').insert({ user_id: user.id, symbol, sort_order: watchlist.length });
      if (result.error && result.error.code !== '23505') throw result.error;
      await loadUserWatchlist();
    } catch { toast.error('Could not update watchlist. Please try again.'); }
    finally { setBusy(false); }
  };
  return <Button variant="ghost" size="icon" aria-label={label} title={label} aria-pressed={saved} disabled={busy || (!crypto && !!user && !isGuest && !watchlistLoaded)}
    onClick={event => { event.stopPropagation(); void toggle(); }}
    className="absolute right-1 top-1 z-10 h-11 w-11 rounded-lg text-muted-foreground hover:bg-muted/60">
    <Star className={cn('h-4 w-4', saved && 'fill-primary/20 text-primary')} />
  </Button>;
}