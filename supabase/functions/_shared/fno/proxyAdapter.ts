/**
 * Proxy source adapter for the fno-live edge function.
 *
 * Routes F&O data requests through a configured HTTPS proxy instead of directly
 * to a provider. The proxy is responsible for authentication, rate-limiting, and
 * returning an NSE-compatible JSON payload that normalizeNse() can parse.
 *
 * Required env vars (all must be set to activate; a URL alone is not enough):
 *   FNO_PROXY_URL                – HTTPS endpoint the proxy listens on
 *   FNO_PROXY_RIGHTS_EVIDENCE    – Non-empty string describing the data licence / authorization
 *   FNO_PROXY_RIGHTS_AUTOMATED   – 'true' if the licence covers automated/programmatic access
 *   FNO_PROXY_RIGHTS_DISPLAY     – 'true' if the licence covers display to end users
 *   FNO_PROXY_RIGHTS_STORAGE     – 'true' if the licence covers server-side storage
 *
 * Optional env vars:
 *   FNO_PROXY_RIGHTS_DELAYED     – 'true' if the licence covers delayed data delivery
 *   FNO_PROXY_RIGHTS_HISTORICAL  – 'true' if the licence covers historical/replay data
 *   FNO_PROXY_RIGHTS_MIN_INTERVAL – Minimum fetch interval in seconds (default: 300)
 *   FNO_PROXY_SECRET             – Bearer token sent in Authorization header to the proxy
 *   FNO_PROXY_TIMEOUT_MS         – Request timeout in milliseconds (default: 25000)
 *
 * Proxy contract (request → response):
 *   POST FNO_PROXY_URL
 *   Body: { "operation": "underlyings" }
 *   Response: { "instruments": [{ "symbol": "NIFTY", "name": "Nifty 50", "category": "index", "enabled": true }, ...] }
 *
 *   POST FNO_PROXY_URL
 *   Body: { "operation": "option-chain" | "futures", "symbol": "NIFTY", "kind": "options" | "futures" }
 *   Response: NSE-compatible JSON that normalizeNse() accepts.
 */

import { classifyResponse, type SourceAdapter } from './adapter.ts';
import { SourceError, type ContractKind, type Instrument, type Rights, type Snapshot } from './model.ts';
import { normalizeNse } from './normalize.ts';

function boolEnv(name: string): boolean {
  return Deno.env.get(name) === 'true';
}

function intEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = Deno.env.get(name);
  if (raw === undefined) return fallback;
  const v = parseInt(raw, 10);
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
}

export function proxyRights(): Rights | null {
  const evidence = Deno.env.get('FNO_PROXY_RIGHTS_EVIDENCE') ?? '';
  if (!evidence) return null;
  return {
    evidence,
    automatedAccess: boolEnv('FNO_PROXY_RIGHTS_AUTOMATED'),
    display: boolEnv('FNO_PROXY_RIGHTS_DISPLAY'),
    storage: boolEnv('FNO_PROXY_RIGHTS_STORAGE'),
    delayed: boolEnv('FNO_PROXY_RIGHTS_DELAYED'),
    historical: boolEnv('FNO_PROXY_RIGHTS_HISTORICAL'),
    minIntervalSeconds: intEnv('FNO_PROXY_RIGHTS_MIN_INTERVAL', 300, 30, 86400),
  };
}

export function createProxyAdapter(proxyUrl: string, rights: Rights): SourceAdapter {
  let adapterId: string;
  try {
    adapterId = new URL(proxyUrl).hostname;
  } catch {
    throw new Error('FNO_PROXY_URL is not a valid URL.');
  }

  const secret = Deno.env.get('FNO_PROXY_SECRET');
  const timeoutMs = intEnv('FNO_PROXY_TIMEOUT_MS', 25000, 3000, 60000);

  async function proxyPost(body: Record<string, unknown>): Promise<unknown> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (secret) headers['Authorization'] = `Bearer ${secret}`;
    let res: Response;
    try {
      res = await fetch(proxyUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new SourceError('unavailable', `Proxy request failed: ${error instanceof Error ? error.message : 'network error'}`);
    }
    const contentType = res.headers.get('content-type') ?? '';
    const text = await res.text().catch(() => '');
    classifyResponse(res.status, contentType, text);
    try {
      return JSON.parse(text);
    } catch {
      throw new SourceError('schema_changed', 'Proxy returned non-JSON response.');
    }
  }

  return {
    id: adapterId,
    rights,
    testOnly: false,

    async discover(): Promise<Instrument[]> {
      const data = await proxyPost({ operation: 'underlyings' }) as Record<string, unknown>;
      if (!Array.isArray(data.instruments)) return [];
      return (data.instruments as unknown[]).filter((r): r is Instrument =>
        r !== null && typeof r === 'object' &&
        typeof (r as Record<string, unknown>).symbol === 'string' &&
        typeof (r as Record<string, unknown>).name === 'string',
      ).map(r => ({ ...r, enabled: (r as Record<string, unknown>).enabled !== false }));
    },

    async fetch(instrument: Instrument, kind: ContractKind, ingestedAt: string): Promise<Snapshot> {
      const operation = kind === 'options' ? 'option-chain' : 'futures';
      const data = await proxyPost({ operation, symbol: instrument.symbol, kind });
      return normalizeNse(data, instrument, kind, adapterId, ingestedAt);
    },
  };
}
