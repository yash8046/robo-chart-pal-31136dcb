import { DEFAULT_POLICY, type Policy } from '../_shared/fno/model.ts';
import { disabledSource, type SourceAdapter } from '../_shared/fno/adapter.ts';
import { createGrowwAdapter } from '../_shared/fno/growwAdapter.ts';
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
// AGENTS.md exception: Groww public web SSR is an unlicensed data source.
// It serves the same option chain data visible to any browser user.
// No API key, no login; Groww can block this without notice.
// Activated by GROWW_ADAPTER_ENABLED=true; without it, source stays disabled.
function resolveSource(): SourceAdapter {
  if (Deno.env.get('GROWW_ADAPTER_ENABLED') === 'true') return createGrowwAdapter();
  return disabledSource;
}
export const source = resolveSource();