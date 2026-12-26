// How many watchlists and symbols a plan has. Counted per market: stocks, crypto and F&O each on their own.
// A limit only stops adding. Lists that are already longer, or were made on a higher plan, are kept.
import type { PlanType } from '@/hooks/useSubscription';

export const FREE_SYMBOLS = 5;
export const MAX_SYMBOLS = 50;
export const MAX_LISTS = 10;
export const MAX_NAME = 24;

/** Free and guest: 5 symbols. Every paid plan: 50. */
export const symbolLimit = (plan: PlanType) => (plan === 'starter' ? FREE_SYMBOLS : MAX_SYMBOLS);
/** Pro and Elite. */
export const severalLists = (plan: PlanType) => plan === 'trader' || plan === 'pro';

export interface Refusal { message: string; upgrade: boolean }

export function addRefusal(plan: PlanType, count: number, firstList: boolean): Refusal | null {
  if (!firstList && !severalLists(plan)) return { message: 'This list is kept, but adding to it needs Pro or Elite.', upgrade: true };
  if (count < symbolLimit(plan)) return null;
  return plan === 'starter'
    ? { message: `The free plan holds ${FREE_SYMBOLS} symbols in each watchlist. Remove one or upgrade to add more.`, upgrade: true }
    : { message: `A watchlist holds up to ${MAX_SYMBOLS} symbols.`, upgrade: false };
}

export function newListRefusal(plan: PlanType, lists: number): Refusal | null {
  if (!severalLists(plan)) return { message: 'More than one watchlist is part of Pro and Elite.', upgrade: true };
  return lists >= MAX_LISTS ? { message: `You can have up to ${MAX_LISTS} watchlists here.`, upgrade: false } : null;
}

/** The trimmed name, or what is wrong with it. */
export function checkListName(name: string, others: readonly string[]): { name: string } | { error: string } {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) return { error: 'Enter a name.' };
  if (clean.length > MAX_NAME) return { error: `Use up to ${MAX_NAME} characters.` };
  if (others.some(o => o.toLowerCase() === clean.toLowerCase())) return { error: 'You already have a list with this name.' };
  return { name: clean };
}
