import { useSyncExternalStore } from 'react';

// Only a mounted, initialized replay can bypass the global offline shield.
const active = new Set<symbol>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());
export function registerOfflineReplay(): () => void {
  const id = Symbol('loaded-replay'); active.add(id); notify();
  return () => { active.delete(id); notify(); };
}
export const replayAvailableOffline = () => active.size > 0;
export function useReplayAvailableOffline(): boolean {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, replayAvailableOffline, () => false);
}