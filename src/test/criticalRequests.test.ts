import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isCriticalRequest } from '@/lib/criticalRequests';

describe('requests that keep full-screen ads away', () => {
  it('knows orders, purchases and AI answers on both addresses', () => {
    expect(isCriticalRequest('https://x.supabase.co/functions/v1/paper-trade')).toBe(true);
    expect(isCriticalRequest('https://api.algoinsight.in/fn/verify-payment?x=1')).toBe(true);
    expect(isCriticalRequest('https://x.supabase.co/functions/v1/ai-analysis')).toBe(true);
    expect(isCriticalRequest('https://x.supabase.co/functions/v1/market-movers')).toBe(false);
    expect(isCriticalRequest('https://x.supabase.co/rest/v1/paper-trade')).toBe(false);
  });
  it('does not count F&O price checks as orders', () => {
    const url = 'https://x.supabase.co/functions/v1/fno-paper';
    expect(isCriticalRequest(url, '{"action":"quote","symbol":"NIFTY"}')).toBe(false);
    expect(isCriticalRequest(url, '{"action":"open","legs":[]}')).toBe(true);
  });
});

describe('fetch interceptor', () => {
  const original = window.fetch;
  beforeEach(() => { vi.resetModules(); });
  afterEach(() => { window.fetch = original; });

  it('blocks ads from the start of an order until its answer or failure', async () => {
    let finish: (r: Response) => void = () => {}; let fail: (e: Error) => void = () => {};
    window.fetch = vi.fn(() => new Promise<Response>((ok, no) => { finish = ok; fail = no; })) as unknown as typeof fetch;
    const { getAdEngineStats } = await import('@/services/adDecisionEngine');
    const { installFetchInterceptor } = await import('@/lib/fetchInterceptor');
    installFetchInterceptor();
    const order = window.fetch('https://x.supabase.co/functions/v1/paper-trade', { method: 'POST', body: '{}' });
    expect(getAdEngineStats().criticalActionDepth).toBe(1);
    finish(new Response('{}')); await order;
    expect(getAdEngineStats().criticalActionDepth).toBe(0);
    const second = window.fetch('https://x.supabase.co/functions/v1/paper-trade', { method: 'POST', body: '{}' });
    expect(getAdEngineStats().criticalActionDepth).toBe(1);
    fail(new Error('offline')); await expect(second).rejects.toThrow('offline');
    expect(getAdEngineStats().criticalActionDepth).toBe(0);
  });
});
