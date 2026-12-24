import { beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteAccount, PERSONAL_TABLES } from '../../../supabase/functions/_shared/accountDeletion.ts';
import { RazorpayApiError } from '../../../supabase/functions/_shared/payments/razorpayPolicy.ts';

const USER = 'user-1';
const razorpay = { fetchRazorpaySubscription: vi.fn(), cancelRazorpaySubscription: vi.fn(), razorpayKeys: vi.fn() };

function fakeAdmin(opts: { subscriptionId?: string | null; status?: string; failTable?: string; failCode?: string; screenshots?: string[] } = {}) {
  const log: string[] = [];
  let files = [...(opts.screenshots ?? [])];
  return {
    log,
    from: (table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { razorpay_subscription_id: opts.subscriptionId ?? null, razorpay_subscription_status: opts.status ?? null }, error: null }) }) }),
      delete: () => ({ eq: async (_column: string, id: string) => {
        log.push(`delete ${table} ${id}`);
        return { error: table === opts.failTable ? { message: 'boom', code: opts.failCode ?? '55000' } : null };
      } }),
    }),
    storage: { from: () => ({
      list: async () => ({ data: files.map((name) => ({ name })), error: null }),
      remove: async (paths: string[]) => { log.push(`remove ${paths.join(',')}`); files = []; return { error: null }; },
    }) },
    auth: { admin: { deleteUser: async (id: string) => { log.push(`auth ${id}`); return { error: null }; } } },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  razorpay.razorpayKeys.mockResolvedValue({ keyId: 'k', keySecret: 's' });
});

describe('deleteAccount', () => {
  it('stops website billing first and removes the sign-in account last', async () => {
    razorpay.fetchRazorpaySubscription.mockResolvedValue({ id: 'sub_1', status: 'active', notes: { user_id: USER } });
    const admin = fakeAdmin({ subscriptionId: 'sub_1', status: 'active', screenshots: ['a.png'] });
    await deleteAccount(admin, USER, razorpay);
    expect(razorpay.cancelRazorpaySubscription).toHaveBeenCalledWith('sub_1', false, expect.anything());
    expect(admin.log[0]).toBe(`remove ${USER}/a.png`);
    expect(admin.log.at(-1)).toBe(`auth ${USER}`);
    expect(admin.log).toHaveLength(PERSONAL_TABLES.length + 2);
  });

  it('keeps the account when billing cannot be stopped, so the next run tries again', async () => {
    razorpay.fetchRazorpaySubscription.mockResolvedValue({ id: 'sub_1', status: 'active' });
    razorpay.cancelRazorpaySubscription.mockRejectedValue(new RazorpayApiError('cancel_subscription', 502));
    const admin = fakeAdmin({ subscriptionId: 'sub_1' });
    await expect(deleteAccount(admin, USER, razorpay)).rejects.toThrow(/cancel_subscription/);
    expect(admin.log).toEqual([]);
  });

  it('refuses when a live plan exists but the payment keys are missing', async () => {
    razorpay.razorpayKeys.mockResolvedValue(null);
    await expect(deleteAccount(fakeAdmin({ subscriptionId: 'sub_1', status: 'active' }), USER, razorpay)).rejects.toThrow(/keys are missing/);
    await expect(deleteAccount(fakeAdmin({ subscriptionId: 'sub_1', status: 'created' }), USER, razorpay)).resolves.toBeUndefined();
  });

  it('does not touch a finished, unknown or foreign subscription', async () => {
    razorpay.fetchRazorpaySubscription.mockResolvedValueOnce({ id: 'sub_1', status: 'cancelled' })
      .mockRejectedValueOnce(new RazorpayApiError('fetch_subscription', 400))
      .mockResolvedValueOnce({ id: 'sub_1', status: 'active', notes: { user_id: 'someone-else' } });
    for (let i = 0; i < 3; i++) await deleteAccount(fakeAdmin({ subscriptionId: 'sub_1' }), USER, razorpay);
    expect(razorpay.cancelRazorpaySubscription).not.toHaveBeenCalled();
  });

  it('keeps the sign-in account when a table cannot be cleared, but ignores a table that does not exist', async () => {
    const failing = fakeAdmin({ failTable: 'fno_orders' });
    await expect(deleteAccount(failing, USER, razorpay)).rejects.toThrow(/fno_orders/);
    expect(failing.log).not.toContain(`auth ${USER}`);
    const missing = fakeAdmin({ failTable: 'fno_orders', failCode: 'PGRST205' });
    await deleteAccount(missing, USER, razorpay);
    expect(missing.log).toContain(`auth ${USER}`);
  });

  it('never deletes payment records', () => {
    for (const table of ['purchases', 'google_play_purchases', 'play_renewal_revenue', 'credit_ledger', 'billing_provider_events', 'purchase_fraud_log']) {
      expect(PERSONAL_TABLES).not.toContain(table);
    }
  });
});
