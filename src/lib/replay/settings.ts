// User-tunable replay settings. All values are persisted per-user in
// localStorage; they only affect the client-side replay ledger and never
// propagate to server-side paper trading (which uses its own brokerage and
// margin rules).
//
// Defaults mirror what historical.ts builds into the dataset so the user
// never sees a change until they open the Replay Settings sheet.

import type { ReplayDataset } from '../../../supabase/functions/_shared/replay/types';

export interface ReplayOverrides {
  /** ₹ per order on open/close. Dataset default is 20. */
  feePerOrder: number;
  /** Fraction of notional locked on 'margin' collateral. 0.12 = 12%. */
  marginPct: number;
  /** When true, future datasets use 'margin' collateral regardless of what was shipped. */
  preferMarginCollateral: boolean;
}

export const DEFAULT_REPLAY_OVERRIDES: ReplayOverrides = {
  feePerOrder: 20,
  marginPct: 0.12,
  preferMarginCollateral: true,
};

const KEY = 'replay:overrides:v1';

export function readReplayOverrides(): ReplayOverrides {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
    if (!raw) return DEFAULT_REPLAY_OVERRIDES;
    const parsed = JSON.parse(raw) as Partial<ReplayOverrides>;
    return {
      feePerOrder: clampFee(parsed.feePerOrder ?? DEFAULT_REPLAY_OVERRIDES.feePerOrder),
      marginPct: clampMargin(parsed.marginPct ?? DEFAULT_REPLAY_OVERRIDES.marginPct),
      preferMarginCollateral: parsed.preferMarginCollateral !== false,
    };
  } catch {
    return DEFAULT_REPLAY_OVERRIDES;
  }
}

export function writeReplayOverrides(next: ReplayOverrides): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(KEY, JSON.stringify({
      feePerOrder: clampFee(next.feePerOrder),
      marginPct: clampMargin(next.marginPct),
      preferMarginCollateral: !!next.preferMarginCollateral,
    }));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('replay-overrides-changed'));
    }
  } catch {
    /* quota or private mode — silently skip */
  }
}

export function clampFee(v: number): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_REPLAY_OVERRIDES.feePerOrder;
  return Math.min(5000, Math.round(n * 100) / 100);
}

export function clampMargin(v: number): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_REPLAY_OVERRIDES.marginPct;
  return Math.min(1, Math.max(0.01, Math.round(n * 1000) / 1000));
}

/**
 * Returns a dataset with the user's brokerage/margin overrides applied to its
 * execution block. `preferMarginCollateral` flips a `full_notional` dataset
 * over to `margin` (with `marginPct`) so legacy datasets get the new behaviour
 * too. Signed, idempotent, and does not mutate the original.
 */
export function applyReplayOverrides(dataset: ReplayDataset, overrides: ReplayOverrides = readReplayOverrides()): ReplayDataset {
  const exec = dataset.execution;
  const collateral = overrides.preferMarginCollateral ? 'margin' : exec.collateral;
  const marginPct = collateral === 'margin' ? overrides.marginPct : exec.marginPct;
  if (exec.collateral === collateral && exec.feePerOrder === overrides.feePerOrder && (collateral === 'full_notional' || exec.marginPct === marginPct)) {
    return dataset;
  }
  return {
    ...dataset,
    execution: { ...exec, collateral, feePerOrder: overrides.feePerOrder, marginPct },
  };
}
