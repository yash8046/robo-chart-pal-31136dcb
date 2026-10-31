import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), refreshSession: vi.fn(), invoke: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  auth: { getSession: mocks.getSession, refreshSession: mocks.refreshSession },
  functions: { invoke: mocks.invoke },
} }));
import { fnoRequest } from '@/lib/fno/api';

const session = (access_token: string, id = 'owner') => ({ access_token, user: { id } });
const failure = (status: number) => ({ data: null, error: { message: 'Request rejected', context: new Response(JSON.stringify({ error: 'Rejected' }), { status }) } });
describe('F&O authenticated request recovery', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getSession.mockResolvedValue({ data: { session: session('test-original') }, error: null });
    mocks.refreshSession.mockResolvedValue({ data: { session: session('test-refreshed') }, error: null });
  });
  it('refreshes and retries an authentication rejection once', async () => {
    mocks.invoke.mockResolvedValueOnce(failure(401)).mockResolvedValueOnce({ data: { version: 4 }, error: null });
    await expect(fnoRequest({ action: 'account' })).resolves.toEqual({ version: 4 });
    expect(mocks.refreshSession).toHaveBeenCalledTimes(1);
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(mocks.invoke.mock.calls[1][1]).toEqual({ body: { action: 'account' }, headers: { Authorization: 'Bearer test-refreshed' } });
  });
  it('stops after a second 401', async () => {
    mocks.invoke.mockImplementation(async () => failure(401));
    await expect(fnoRequest({ action: 'account' })).rejects.toMatchObject({ code: 'auth_required' });
    expect(mocks.invoke).toHaveBeenCalledTimes(2);
    expect(mocks.refreshSession).toHaveBeenCalledTimes(1);
  });
  it('does not retry when refresh fails', async () => {
    mocks.invoke.mockResolvedValueOnce(failure(401));
    mocks.refreshSession.mockResolvedValue({ data: { session: null }, error: new Error('Expired') });
    await expect(fnoRequest({ action: 'account' })).rejects.toMatchObject({ code: 'auth_required' });
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });
  it('never replays an order for a different signed-in owner', async () => {
    mocks.invoke.mockResolvedValueOnce(failure(401));
    mocks.refreshSession.mockResolvedValue({ data: { session: session('other-test', 'other-owner') }, error: null });
    await expect(fnoRequest({ action: 'open' })).rejects.toMatchObject({ code: 'auth_required' });
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });
  it.each([403, 409, 429, 500])('does not refresh or replay orders on HTTP %s', async status => {
    mocks.invoke.mockResolvedValueOnce(failure(status));
    await expect(fnoRequest({ action: 'open' })).rejects.toThrow('Rejected');
    expect(mocks.refreshSession).not.toHaveBeenCalled();
    expect(mocks.invoke).toHaveBeenCalledTimes(1);
  });
  it('does not send anonymous requests', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await expect(fnoRequest({ action: 'account' })).rejects.toMatchObject({ code: 'auth_required' });
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it('shares a refresh across concurrent authentication failures', async () => {
    let complete: ((value: unknown) => void) | undefined;
    mocks.refreshSession.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
    mocks.invoke.mockImplementation(async (_name, options) => options.headers.Authorization === 'Bearer test-original'
      ? failure(401) : { data: { version: 4 }, error: null });
    const requests = Promise.all([fnoRequest({ action: 'account' }), fnoRequest({ action: 'quote', symbol: 'NIFTY' })]);
    await vi.waitFor(() => expect(mocks.refreshSession).toHaveBeenCalledTimes(1));
    complete?.({ data: { session: session('test-refreshed') }, error: null });
    await expect(requests).resolves.toHaveLength(2);
    expect(mocks.invoke).toHaveBeenCalledTimes(4);
  });
});