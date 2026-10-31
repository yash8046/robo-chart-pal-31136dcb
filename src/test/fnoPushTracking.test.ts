import { expect, it } from 'vitest';
import { shouldSendTrackedDevice, isCompletedPersonalClaim } from '../../supabase/functions/send-push/personalTracking';

it('never redelivers an F&O push to a device with a success receipt', () => {
  expect(shouldSendTrackedDevice({ status: 'sent', attempt_count: 1 })).toBe(false);
  expect(shouldSendTrackedDevice({ status: 'stale', attempt_count: 1 })).toBe(false);
  expect(shouldSendTrackedDevice({ status: 'permanent', attempt_count: 1 })).toBe(false);
});
it('retries failed devices only, bounded at three attempts', () => {
  expect(shouldSendTrackedDevice(undefined)).toBe(true);
  expect(shouldSendTrackedDevice({ status: 'failed', attempt_count: 2 })).toBe(true);
  expect(shouldSendTrackedDevice({ status: 'failed', attempt_count: 3 })).toBe(false);
});
it('treats a completed claim as deduplicated, never an in-progress claim', () => {
  expect(isCompletedPersonalClaim('dedup')).toBe(true);
  expect(isCompletedPersonalClaim('concurrent_send_in_progress')).toBe(false);
});