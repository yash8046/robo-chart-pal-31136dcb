import { beforeEach, describe, expect, it, vi } from 'vitest';

const jobs = vi.hoisted(() => ({ startJob: vi.fn(), completeJob: vi.fn(), releaseJob: vi.fn(async () => {}), failJob: vi.fn(async () => {}) }));
const notifyAiReady = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('@/lib/aiAnalysisJobs', () => jobs);
vi.mock('@/lib/localAiNotifications', () => ({ notifyAiReady, isUserViewingAi: () => true }));
import { runAiJob } from '@/lib/aiJobRunner';

type Result = { text: string; aiUnavailable?: string };
let key = 0;
const run = (task: () => Promise<Result>) => runAiJob(`job-${++key}`,
  { assetType: 'stock', symbol: 'TCS', assetKey: 'STOCK:TCS' }, task,
  { computeExpiry: () => ({}) as never, isAiResult: (r) => !r.aiUnavailable });

describe('runAiJob', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    jobs.startJob.mockResolvedValue({ id: 'job', status: 'processing' });
    jobs.completeJob.mockResolvedValue({ id: 'job', status: 'completed' });
  });

  it('stores and announces a real AI answer', async () => {
    await run(async () => ({ text: 'ai' }));
    expect(jobs.completeJob).toHaveBeenCalledTimes(1);
    expect(jobs.releaseJob).not.toHaveBeenCalled();
    expect(notifyAiReady).toHaveBeenCalledTimes(1);
  });

  it('returns a stand-in result without storing or announcing it', async () => {
    const result = await run(async () => ({ text: 'rules', aiUnavailable: 'Not enough AI credits.' }));
    expect(result.text).toBe('rules');
    expect(jobs.completeJob).not.toHaveBeenCalled();
    expect(jobs.releaseJob).toHaveBeenCalledTimes(1);
    expect(notifyAiReady).not.toHaveBeenCalled();
  });

  it('frees the job when the server refuses to store the result', async () => {
    jobs.completeJob.mockResolvedValue({ id: 'job', status: 'expired' });
    await run(async () => ({ text: 'ai' }));
    expect(jobs.releaseJob).toHaveBeenCalledTimes(1);
  });
});
