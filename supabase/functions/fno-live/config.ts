import { DEFAULT_POLICY, type Policy } from '../_shared/fno/model.ts';
import { disabledSource } from '../_shared/fno/adapter.ts';
const setting = (name: string, fallback: number, min: number, max: number) => {
  const raw = Deno.env.get(name); const value = raw === undefined ? fallback : Number(raw);
  return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.floor(value))) : fallback;
};
const mode = Deno.env.get('FNO_MODE');
export const policy: Policy = {
  ...DEFAULT_POLICY, mode: mode === 'delayed' || mode === 'replay' ? mode : 'snapshot',
  refreshSeconds: setting('FNO_REFRESH_SECONDS', 300, 30, 86400), memorySeconds: setting('FNO_MEMORY_SECONDS', 30, 5, 300),
  staleSeconds: setting('FNO_STALE_SECONDS', 900, 30, 86400), maxAgeSeconds: setting('FNO_MAX_AGE_SECONDS', 259200, 60, 604800),
  delaySeconds: setting('FNO_DELAY_SECONDS', 0, 0, 86400), retentionSeconds: setting('FNO_RETENTION_SECONDS', 0, 0, 604800),
};
// A model/URL/env switch is deliberately not sufficient to authorize data reuse.
// Replace with a reviewed provider implementation + rights evidence after approval.
export const source = disabledSource;