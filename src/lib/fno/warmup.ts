import type { QueryClient } from '@tanstack/react-query';
import { activeInstruments } from '../../../supabase/functions/_shared/options/instruments';
import { loadFnoQuote } from './api';
import './config'; // applies the instruments and holidays saved on this device
import { fetchFullChain, fetchFutures } from './liveChain';
import { saveExpiries, savedNearExpiry } from './nearExpiry';

/**
 * Loads what the F&O start screen shows, under the same keys as its own queries: the screen then opens
 * with prices instead of a skeleton. Failures are left to the screen, which asks again and says so.
 */
export async function warmFno(client: QueryClient): Promise<void> {
  const symbol = activeInstruments()[0]?.symbol ?? 'NIFTY';
  const chain = (expiry: string) => client.prefetchQuery({ queryKey: ['fno-live-chain', symbol, expiry], queryFn: () => fetchFullChain(symbol, expiry), staleTime: 60_000 });
  const guess = savedNearExpiry(symbol);
  const quote = client.fetchQuery({ queryKey: ['fno-quote', symbol], queryFn: () => loadFnoQuote(symbol), staleTime: 60_000 }).then(result => {
    if (result.status !== 'available') return;
    saveExpiries(symbol, result.quote.expiries);
    const nearest = result.quote.expiries[0];
    if (nearest && nearest !== guess) return chain(nearest);
  });
  await Promise.allSettled([
    quote,
    ...(guess ? [chain(guess)] : []),
    client.prefetchQuery({ queryKey: ['fno-live-futures', symbol], queryFn: () => fetchFutures(symbol), staleTime: 60_000 }),
  ]);
}
