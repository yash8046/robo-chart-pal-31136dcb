import { describe, expect, it, vi, beforeEach } from 'vitest';
import { liveRefreshInterval, RefreshCooldown, refreshLimited } from '../../supabase/functions/_shared/fno/refresh';

const mocks = vi.hoisted(() => ({ invoke: vi.fn(), getSession: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getSession: mocks.getSession } } }));
vi.mock('@/integrations/supabase/fnoClient', () => ({ FNO_ON_SEPARATE_PROJECT: false, fnoSupabase: { functions: { invoke: mocks.invoke } } }));

describe('F&O refresh throttling', () => {
  beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); mocks.getSession.mockResolvedValue({ data: { session: { user: { id: 'owner' }, access_token: 'test-token' } } }); });

  it('returns an explicit unavailable result without an error or invented snapshot', () => {
    expect(refreshLimited(45)).toEqual({ status: 'unavailable', code: 'rate_limited', message: 'Live feed is temporarily rate-limited. Please wait before refreshing.', retryAfterSeconds: 45 });
    expect(refreshLimited()).not.toHaveProperty('error');
    expect(refreshLimited()).not.toHaveProperty('snapshot');
  });

  it('backs off both boards for the full retry window rather than the paid cadence', () => {
    expect(liveRefreshInterval(refreshLimited(60), 0.4, 30)).toBe(60000);
    expect(liveRefreshInterval({ status: 'available', freshness: { marketClosed: true, stale: false } }, 0.4, 30)).toBe(30000);
    expect(liveRefreshInterval({ status: 'available', freshness: { marketClosed: false, stale: false } }, 0.4, 30)).toBe(400);
  });

  it('resumes after cooldown and never carries one account throttle into another', () => {
    let now = 1000;
    const cooldown = new RefreshCooldown(() => now);
    cooldown.pause('a', 60);
    now += 59000;
    expect(cooldown.remaining('a')?.retryAfterSeconds).toBe(1);
    now += 1000;
    expect(cooldown.remaining('a')).toBeNull();
    cooldown.pause('a', 60);
    expect(cooldown.remaining('b')).toBeNull();
  });

  it('shares typed throttling across futures, quote and options without making more requests', async () => {
    const { requestLiveFno } = await import('../lib/fno/liveRequest');
    mocks.invoke.mockResolvedValue({ data: refreshLimited(60), error: null });
    await requestLiveFno({ operation: 'futures' });
    expect((await requestLiveFno<{ status: string }>({ operation: 'quote' }))?.status).toBe('unavailable');
    await requestLiveFno({ operation: 'option-chain' });
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });

  it('also respects legacy HTTP 429 Retry-After responses', async () => {
    const { requestLiveFno } = await import('../lib/fno/liveRequest');
    mocks.invoke.mockResolvedValue({ data: null, error: { context: new Response(JSON.stringify({ error: 'Wait a moment before refreshing.' }), { status: 429, headers: { 'Retry-After': '45' } }) } });
    expect(await requestLiveFno({ operation: 'futures' })).toEqual(refreshLimited(45));
    await requestLiveFno({ operation: 'quote' });
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });
});