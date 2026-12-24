// The only way to read and write an F&O practice account. The cash lives in
// portfolio_balance, shared with stocks and crypto; the account row holds positions, margin
// and a version. Reading fno_paper_accounts.state directly gives an old copy of the cash.
import { availableCash, createFnoAccount, type FnoAccount } from './ledger.ts';
import type { BookResult } from './orders.ts';

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the backend has no generated table types
type Answer = { data: any; error: { code?: string; message: string } | null };
/** The part of the Supabase client used here, so tests can pass a plain Postgres connection. */
export interface AccountDb {
  rpc: (name: string, args: Record<string, unknown>) => PromiseLike<Answer>;
  // deno-lint-ignore no-explicit-any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- query builder of the client
  from: (table: string) => any;
}

export interface StoredFnoAccount {
  /** `state.cash` is the shared cash without what waiting stock and crypto orders reserve. */
  state: FnoAccount;
  version: number;
  initialCash: number;
  /** What F&O added to the shared cash since the last F&O reset. */
  netCash: number;
  /** False on a database that still keeps F&O cash apart (Lovable Cloud). */
  shared: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The user reads the message of this error, so the database text only goes to the log. */
function failed(what: 'loaded' | 'saved', error: { code?: string; message: string }): Error {
  console.error(`F&O account not ${what}`, error.code, error.message);
  return new Error(`Practice account could not be ${what}.`);
}

export async function loadFnoAccount(db: AccountDb, userId: string): Promise<StoredFnoAccount | null> {
  const { data, error } = await db.rpc('fno_load_account', { _user_id: userId });
  if (!error) return data ? { state: data.state, version: data.version, initialCash: Number(data.initial_cash), netCash: Number(data.net_cash), shared: true } : null;
  if (error.code !== 'PGRST202') throw failed('loaded', error);

  // The function does not exist: this database has separate F&O cash in the account itself.
  const own: Answer = await db.from('fno_paper_accounts').select('state,version,initial_cash').eq('user_id', userId).maybeSingle();
  if (own.error) throw failed('loaded', own.error);
  if (!own.data) return null;
  const state = own.data.state as FnoAccount;
  const initialCash = Number(own.data.initial_cash);
  return { state, version: own.data.version, initialCash, netCash: r2(state.cash - initialCash), shared: false };
}

/** Saves a result that was calculated from `from.state`. Null means that the account, or the
 *  cash it relied on, changed in the meantime: load again. */
export async function commitFnoAccount(
  db: AccountDb, userId: string, from: StoredFnoAccount,
  result: Pick<BookResult, 'account'> & Partial<Pick<BookResult, 'changed' | 'trades' | 'events'>>,
): Promise<StoredFnoAccount | null> {
  const { data, error } = await db.rpc('fno_commit_order_account', {
    _user_id: userId, _expected_version: from.version, _state: result.account,
    _orders: result.changed ?? [], _trades: result.trades ?? [], _events: result.events ?? [],
    ...(from.shared ? { _base_cash: from.state.cash } : {}),
  });
  if (error) throw failed('saved', error);
  if (typeof data !== 'number') return null;
  return { ...from, state: result.account, version: data, netCash: r2(from.netCash + result.account.cash - from.state.cash) };
}

/** A fresh F&O account. Takes back what F&O earned or lost and leaves other cash alone. */
export function resetFnoAccount(from: StoredFnoAccount): FnoAccount {
  const fresh = { ...createFnoAccount(from.initialCash), cash: r2(from.state.cash - from.netCash) };
  if (from.netCash > 0 && availableCash(fresh) < 0) {
    throw new Error('Your F&O profit is already in use for other practice trades. Close one of them, then reset.');
  }
  return fresh;
}
