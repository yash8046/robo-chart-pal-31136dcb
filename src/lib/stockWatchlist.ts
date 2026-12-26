// Where the symbols of the open stock list are: an extra list, the account, or for guests this device.
import { supabase } from '@/integrations/supabase/client';
import { currentUser } from '@/lib/currentUser';
import { readDevice, writeDevice } from '@/lib/deviceCache';
import { openExtraList, setListItems } from '@/lib/watchlists';

const GUEST_KEY = 'algoinsight:guest-stock-watchlist:v1';
const guestSymbols = (): string[] => {
  const saved = readDevice<unknown>(GUEST_KEY);
  return Array.isArray(saved) ? saved.filter((s): s is string => typeof s === 'string') : [];
};

/** What a guest saved here belongs to the account after signing in. Kept on the device until it is stored. */
async function moveGuestSymbols(userId: string, inAccount: string[]): Promise<string[]> {
  const moving = guestSymbols();
  if (!moving.length) return inAccount;
  const added = moving.filter(s => !inAccount.includes(s));
  if (added.length) {
    const { error } = await supabase.from('user_watchlist')
      .upsert(added.map((symbol, i) => ({ user_id: userId, symbol, sort_order: inAccount.length + i })), { onConflict: 'user_id,symbol', ignoreDuplicates: true });
    if (error) return [...inAccount, ...added];
  }
  try { localStorage.removeItem(GUEST_KEY); } catch { /* tried again next time */ }
  return [...inAccount, ...added];
}

/** Symbols of the open list in their order. Throws when the account cannot be read. */
export async function stockListSymbols(userId: string | null): Promise<string[]> {
  const extra = openExtraList('stock');
  if (extra) return extra.items.filter((i): i is string => typeof i === 'string');
  if (!userId) return guestSymbols();
  const { data, error } = await supabase.from('user_watchlist').select('symbol, sort_order').eq('user_id', userId)
    .order('sort_order', { ascending: true }).order('added_at', { ascending: true });
  if (error) throw error;
  return moveGuestSymbols(userId, (data ?? []).map(row => row.symbol));
}

/** Adds or removes one symbol in the open list. `count` is the length of the list, for the order. */
export async function saveStockInList(symbol: string, on: boolean, count: number): Promise<void> {
  const change = (list: string[]) => (on ? [...list.filter(s => s !== symbol), symbol] : list.filter(s => s !== symbol));
  const extra = openExtraList('stock');
  if (extra) { setListItems('stock', extra.id, change(extra.items.filter((i): i is string => typeof i === 'string'))); return; }
  const user = await currentUser();
  if (!user) { writeDevice(GUEST_KEY, change(guestSymbols())); return; }
  const { error } = on
    ? await supabase.from('user_watchlist').insert({ user_id: user.id, symbol, sort_order: count })
    : await supabase.from('user_watchlist').delete().eq('user_id', user.id).eq('symbol', symbol);
  // 23505: it is there already, which is what was asked for.
  if (error && error.code !== '23505') throw error;
}

export async function saveStockOrder(symbols: string[]): Promise<void> {
  const extra = openExtraList('stock');
  if (extra) { setListItems('stock', extra.id, symbols); return; }
  const user = await currentUser();
  if (!user) { writeDevice(GUEST_KEY, symbols); return; }
  await Promise.all(symbols.map((symbol, i) => supabase.from('user_watchlist').update({ sort_order: i }).eq('user_id', user.id).eq('symbol', symbol)));
}
