// The device ledger for code that runs at the start of the app. Dexie is large, so it
// loads with the first read instead of holding up the first screen.
import type * as Repo from './tradingRepo';

let loading: Promise<typeof Repo> | undefined;

/** One import for everyone who asks. A failed one is forgotten, so the next read tries again. */
const repo = () => loading ??= import('./tradingRepo').catch((error) => {
  loading = undefined;
  throw error;
});

export const DEFAULT_INITIAL_BALANCE_INR = 10_000_000;

export const ensureLocalBalance: typeof Repo.ensureLocalBalance = async (...a) => (await repo()).ensureLocalBalance(...a);
export const getLocalBalance: typeof Repo.getLocalBalance = async (...a) => (await repo()).getLocalBalance(...a);
export const listLocalPositions: typeof Repo.listLocalPositions = async (...a) => (await repo()).listLocalPositions(...a);
export const listLocalTrades: typeof Repo.listLocalTrades = async (...a) => (await repo()).listLocalTrades(...a);
export const placeLocalMarketBuy: typeof Repo.placeLocalMarketBuy = async (...a) => (await repo()).placeLocalMarketBuy(...a);
export const placeLocalMarketSell: typeof Repo.placeLocalMarketSell = async (...a) => (await repo()).placeLocalMarketSell(...a);
export const exportLocalStateForSync: typeof Repo.exportLocalStateForSync = async (...a) => (await repo()).exportLocalStateForSync(...a);
export const rewriteLocalUserId: typeof Repo.rewriteLocalUserId = async (...a) => (await repo()).rewriteLocalUserId(...a);
