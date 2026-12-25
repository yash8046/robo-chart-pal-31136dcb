import { SourceError, type ContractKind, type Instrument, type Policy, type Rights, type Snapshot } from './model.ts';
export interface SourceAdapter {
  id: string; rights: Rights; testOnly?: boolean;
  discover(): Promise<Instrument[]>;
  /** Options come one expiry at a time: the nearest, or the one asked for. */
  fetch(instrument: Instrument, kind: ContractKind, ingestedAt: string, expiry?: string): Promise<Snapshot>;
}
export function requireRights(adapter: SourceAdapter, policy: Policy, test = false) {
  const rights = adapter.rights;
  if (adapter.testOnly && !test) throw new SourceError('not_configured', 'Synthetic sources are disabled in production.');
  if (!rights.evidence || !rights.automatedAccess || !rights.display || !rights.storage) throw new SourceError('not_configured', 'An authorized F&O data source is not configured.');
  // Sub-second min interval is allowed for licensed / public the upstream REST — pro
  // tier targets 400 ms. 100 ms floor is a safety stop to prevent misconfig
  // from turning this into an abusive hot loop.
  if (!Number.isFinite(rights.minIntervalSeconds) || rights.minIntervalSeconds < 0.1) throw new SourceError('not_configured', 'Source frequency permission is missing.');
  if (policy.mode === 'delayed' && (!rights.delayed || policy.delaySeconds <= 0 || policy.retentionSeconds < policy.delaySeconds)) throw new SourceError('not_configured', 'Delayed data needs approved delay and retention.');
  if ((policy.mode === 'replay' || policy.retentionSeconds > 0) && !rights.historical) throw new SourceError('not_configured', 'Historical storage rights are required.');
}
export const disabledSource: SourceAdapter = {
  id: 'unconfigured', rights: { evidence: '', automatedAccess: false, display: false, storage: false, delayed: false, historical: false, minIntervalSeconds: 300 },
  async discover() { return []; }, async fetch() { throw new SourceError('not_configured', 'An authorized F&O data source is not configured.'); },
};
/** No website URL, cookie bootstrapping, CAPTCHA solver or automatic unapproved fallback. */
export async function boundedFetch(load: () => Promise<Snapshot>, sleep: (ms: number) => Promise<void>, onRequest: () => void): Promise<Snapshot> {
  for (let attempt = 0; attempt < 3; attempt++) {
    onRequest();
    try { return await load(); } catch (error) {
      if (!(error instanceof SourceError) || error.code !== 'unavailable' || attempt === 2) throw error;
      await sleep(250 * 2 ** attempt);
    }
  }
  throw new SourceError('unavailable', 'Source unavailable.');
}
export function classifyResponse(status: number, contentType: string, body: string): void {
  if (status === 401 || status === 403 || /captcha|access denied|verify you are human/i.test(body)) throw new SourceError('restricted', 'Source access restricted.');
  if (status === 429) throw new SourceError('rate_limited', 'Source rate limit reached.');
  if (status >= 500) throw new SourceError('unavailable', 'Source unavailable.');
  if (status !== 200 || !contentType.includes('json')) throw new SourceError('schema_changed', 'Unexpected source response.');
}