// In-memory Store for fno-live when the function runs on a Supabase that does
// NOT have the fno_latest_snapshots / fno_snapshot_history / fno_ingestion_state
// tables. Set FNO_STORELESS=true in the function env to enable it.
//
// Every per-instance state lives in process memory: snapshots cache for the
// policy's refreshSeconds, claims for lease duration, no history replay. This
// is the right mode when you deploy fno-live to its own Supabase project to
// proxy the upstream data without running migrations.

import type { State, Store, Stored } from '../_shared/fno/pipeline.ts';

interface Claim { owner: string; until: number }

const snapshots = new Map<string, Stored>();
const state = new Map<string, State>();
const claims = new Map<string, Claim>();

export const storelessStore: Store = {
  latest(key) { return Promise.resolve(snapshots.get(key) ?? null); },
  history(_key, _cutoff, _now) { return Promise.resolve(null); },
  state(key) { return Promise.resolve(state.get(key) ?? null); },
  claim(key, owner) {
    const now = Date.now();
    const current = claims.get(key);
    if (current && current.until > now && current.owner !== owner) return Promise.resolve(false);
    claims.set(key, { owner, until: now + 45_000 });
    return Promise.resolve(true);
  },
  finish(input) {
    const current = claims.get(input.key);
    if (!current || current.owner !== input.owner) return Promise.resolve(false);
    claims.delete(input.key);
    if (input.value) snapshots.set(input.key, input.value);
    state.set(input.key, {
      restricted: input.restricted,
      nextAttemptAt: Date.now() + Math.max(input.intervalSeconds, 5) * 1000,
      lastError: input.error,
    });
    // Keep memory bounded.
    if (snapshots.size > 200) snapshots.delete(snapshots.keys().next().value ?? '');
    if (state.size > 200) state.delete(state.keys().next().value ?? '');
    return Promise.resolve(true);
  },
};
