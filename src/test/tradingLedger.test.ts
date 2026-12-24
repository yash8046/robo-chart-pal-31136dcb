import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ plan: 'starter' as string | null, planError: false, rows: {} as Record<string, unknown[]>, tableError: '', asked: [] as string[] }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: (table: string) => {
  h.asked.push(table);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- chainable stand-in for the query builder
  const q: any = { select: () => q, eq: () => q };
  q.maybeSingle = async () => h.planError ? { data: null, error: { message: 'Failed to fetch' } } : { data: h.plan ? { plan: h.plan } : null, error: null };
  q.limit = async () => h.tableError === table ? { data: null, error: { message: 'Failed to fetch' } } : { data: h.rows[table] ?? [], error: null };
  return q;
} } }));

beforeEach(() => { vi.resetModules(); localStorage.clear(); Object.assign(h, { plan: 'starter', planError: false, rows: {}, tableError: '', asked: [] }); });
const ledger = async (id: string | null = 'u1') => (await import('@/lib/localDb/storeAdapter')).tradingLedger(id);

describe('which ledger holds an account', () => {
  it('keeps guests and new free accounts on the device', async () => {
    expect(await ledger()).toBe('device');
    localStorage.setItem('algoinsight_guest_mode', '1');
    expect(await ledger(null)).toBe('device');
  });
  it.each(['starter_plus', 'trader', 'pro'])('keeps the %s plan in the cloud', async (plan) => {
    h.plan = plan;
    expect(await ledger()).toBe('cloud');
  });
  it.each(['paper_trades', 'sip_plans', 'limit_orders', 'crypto_limit_orders'])('keeps free accounts with %s in the cloud, also offline later', async (table) => {
    h.rows[table] = [{ id: 'x' }];
    expect(await ledger()).toBe('cloud');
    h.planError = true;
    expect(await ledger()).toBe('cloud');
  });
  it('never guesses when the account cannot be checked', async () => {
    h.planError = true;
    await expect(ledger()).rejects.toThrow(/connection/);
    h.planError = false; h.tableError = 'sip_plans';
    await expect(ledger()).rejects.toThrow(/connection/);
    await expect(ledger(null)).rejects.toThrow(/connection/);
  });
  it('looks for cloud records once per session', async () => {
    await ledger(); h.asked = []; await ledger();
    expect(h.asked).toEqual(['user_subscriptions']);
  });
});
