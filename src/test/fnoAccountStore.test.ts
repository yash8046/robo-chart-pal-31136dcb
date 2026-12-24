import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { commitFnoAccount, loadFnoAccount, resetFnoAccount, type AccountDb, type StoredFnoAccount } from '../../supabase/functions/_shared/options/accountStore';
import { createFnoAccount } from '../../supabase/functions/_shared/options/ledger';

type Answer = { data: unknown; error: { code?: string; message: string } | null };
const fake = (answers: Record<string, Answer>, row?: Answer) => {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const db: AccountDb = {
    rpc: async (name, args) => { calls.push({ name, args }); return answers[name]; },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => row }) }) }),
  };
  return { db, calls };
};
const missing: Answer = { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } };
const stored = (patch: Partial<StoredFnoAccount> = {}): StoredFnoAccount => ({ state: createFnoAccount(1_000_000), version: 4, initialCash: 1_000_000, netCash: 0, shared: true, ...patch });

afterEach(() => vi.restoreAllMocks());

describe('F&O account store', () => {
  it('reads the shared cash and sends it back as the base of the change', async () => {
    const state = { ...createFnoAccount(1_000_000), cash: 400_000 };
    const { db, calls } = fake({ fno_load_account: { data: { state, version: 4, initial_cash: 1_000_000, net_cash: -20_000 }, error: null }, fno_commit_order_account: { data: 5, error: null } });
    const from = (await loadFnoAccount(db, 'u'))!;
    expect(from).toMatchObject({ version: 4, netCash: -20_000, shared: true });
    const next = await commitFnoAccount(db, 'u', from, { account: { ...state, cash: 390_000 } });
    expect(calls[1].args).toMatchObject({ _expected_version: 4, _base_cash: 400_000, _orders: [], _trades: [], _events: [] });
    expect(next).toMatchObject({ version: 5, netCash: -30_000, state: { cash: 390_000 } });
  });

  it('keeps working on a database with separate F&O cash', async () => {
    const state = { ...createFnoAccount(1_000_000), cash: 950_000 };
    const { db, calls } = fake({ fno_load_account: missing, fno_commit_order_account: { data: 8, error: null } }, { data: { state, version: 7, initial_cash: 1_000_000 }, error: null });
    const from = (await loadFnoAccount(db, 'u'))!;
    expect(from).toMatchObject({ version: 7, netCash: -50_000, shared: false });
    await commitFnoAccount(db, 'u', from, { account: state });
    expect(calls[1].args).not.toHaveProperty('_base_cash');
    expect(resetFnoAccount(from).cash).toBe(1_000_000);
  });

  it('tells a missing account from a failed read, without database text', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await loadFnoAccount(fake({ fno_load_account: { data: null, error: null } }).db, 'u')).toBeNull();
    const broken = { data: null, error: { code: '57014', message: 'canceling statement' } };
    await expect(loadFnoAccount(fake({ fno_load_account: broken }).db, 'u')).rejects.toThrow('Practice account could not be loaded.');
    await expect(commitFnoAccount(fake({ fno_commit_order_account: broken }).db, 'u', stored(), { account: stored().state })).rejects.toThrow('Practice account could not be saved.');
    expect(log).toHaveBeenCalledTimes(2);
  });

  it('answers null when the account changed in the meantime', async () => {
    const { db } = fake({ fno_commit_order_account: { data: null, error: null } });
    expect(await commitFnoAccount(db, 'u', stored(), { account: stored().state })).toBeNull();
  });

  it('a reset touches only what F&O earned or lost', () => {
    const state = { ...createFnoAccount(1_000_000), cash: 300_000 };
    expect(resetFnoAccount(stored({ state, netCash: -120_000 })).cash).toBe(420_000);
    expect(resetFnoAccount(stored({ state, netCash: 50_000 })).cash).toBe(250_000);
    expect(() => resetFnoAccount(stored({ state, netCash: 300_001 }))).toThrow('already in use');
    expect(resetFnoAccount(stored({ state: { ...state, cash: -500 }, netCash: -100 })).cash).toBe(-400);
  });

  it('is the only code that reads or commits the account', () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.ts') ? [join(dir, e.name)] : []);
    const direct = files('supabase/functions').filter(f => !f.endsWith('accountStore.ts')
      && /from\(['"]fno_paper_accounts['"]\)\s*\.select|rpc\(['"]fno_commit_/.test(readFileSync(f, 'utf8')));
    expect(direct).toEqual([]);
  });
});
