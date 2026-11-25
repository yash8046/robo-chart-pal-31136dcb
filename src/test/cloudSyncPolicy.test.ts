import { describe, it, expect, beforeEach } from 'vitest';
import { canSyncToCloud, canSyncCreditBalance, isPaidPlan, needsSyncPolicyHeader, publishCloudSync, cloudSyncAllowedFor } from '@/lib/cloudSyncPolicy';
import { addXp, bumpMission, checkCap, emptyProgress, nextStreak, progressStepsToUpload, xpToUpload, readProgress, writeProgress } from '@/lib/deviceProgress';

describe('cloud sync policy', () => {
  it('free plan does not sync progress to the cloud', () => {
    expect(canSyncToCloud('starter')).toBe(false);
  });
  it('any paid plan, including Basic, syncs', () => {
    expect(canSyncToCloud('starter_plus')).toBe(true);
    expect(canSyncToCloud('pro')).toBe(true);
    expect(isPaidPlan('trader')).toBe(true);
  });
  it('nothing syncs until the verified plan has loaded', () => {
    expect(canSyncToCloud('pro', true)).toBe(false);
  });
  it('credits always sync for every plan', () => {
    expect(canSyncCreditBalance).toBe(true);
  });
  it('only database calls carry the local-first marker', () => {
    expect(needsSyncPolicyHeader('https://x.supabase.co/rest/v1/rpc/award_xp')).toBe(true);
    expect(needsSyncPolicyHeader('https://x.supabase.co/functions/v1/paper-trade')).toBe(false);
  });
  it('counters upload only for the published paid account', () => {
    publishCloudSync('u1', false);
    expect(cloudSyncAllowedFor('u1')).toBe(false);
    publishCloudSync('u1', true);
    expect(cloudSyncAllowedFor('u1')).toBe(true);
    expect(cloudSyncAllowedFor('u2')).toBe(false);
  });
});

describe('device progress', () => {
  beforeEach(() => localStorage.clear());
  it('streak grows after yesterday, resets after a gap, once per day', () => {
    const s = { current: 4, longest: 6, last: '2026-11-24' };
    expect(nextStreak(s, '2026-11-25').streak).toEqual({ current: 5, longest: 6, last: '2026-11-25' });
    expect(nextStreak(s, '2026-11-27').streak.current).toBe(1);
    expect(nextStreak({ ...s, last: '2026-11-25' }, '2026-11-25').alreadyCheckedIn).toBe(true);
  });
  it('XP adds on the device and reports level-ups', () => {
    const r = addXp({ ...emptyProgress(), xp: 40 }, 20);
    expect(r.xp).toBe(60);
    expect(r.level).toBeGreaterThan(r.prevLevel);
  });
  it('mission completes at target and never passes it', () => {
    const items = [{ id: 'a', missionId: 'm1', title: '', description: '', target: 2, progress: 1, xpReward: 30, completed: false }];
    const r = bumpMission(items, ['m1']);
    expect(r.justCompleted).toBe(true);
    expect(r.items[0].progress).toBe(2);
    expect(bumpMission(r.items, ['m1']).mission).toBeNull();
  });
  it('daily XP cap stops at the cap and resets the next day', () => {
    let p = emptyProgress();
    for (let i = 0; i < 3; i++) p = checkCap(p, 'A', 3, '2026-11-25').progress;
    expect(checkCap(p, 'A', 3, '2026-11-25').allowed).toBe(false);
    expect(checkCap(p, 'A', 3, '2026-11-26').allowed).toBe(true);
  });
  it('upgrade uploads only missing XP and mission steps (no duplicates)', () => {
    expect(xpToUpload(500, 300)).toBe(200);
    expect(xpToUpload(300, 500)).toBe(0);
    expect(progressStepsToUpload(3, 1, 2)).toBe(1);
    expect(progressStepsToUpload(2, 2, 5)).toBe(0);
  });
  it('device progress survives a reload and is kept per account', () => {
    writeProgress('u1', { ...emptyProgress(), xp: 120 });
    expect(readProgress('u1').xp).toBe(120);
    expect(readProgress('u2').xp).toBe(0);
  });
});
