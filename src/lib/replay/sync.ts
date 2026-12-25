import type { ReplayAction, ReplaySession } from '../../../supabase/functions/_shared/replay/types';

/** IDs alone do not establish compatibility: a modified fill is a different history. */
export function replayActionPrefix(prefix: ReplayAction[], actions: ReplayAction[]): boolean {
  return prefix.length <= actions.length && prefix.every((a, i) => {
    const b = actions[i];
    return b?.id === a.id && b.index === a.index && b.type === a.type && b.contractId === a.contractId && b.side === a.side && b.lots === a.lots && b.positionId === a.positionId && !b.match === !a.match;
  });
}

export type ReplayCheckpointResult = { session: ReplaySession; status?: 'conflict'; code?: 'session_conflict' };
export class ReplaySyncConflict extends Error {
  constructor() { super('Replay changed in another window. Device progress is retained; cloud sync is paused.'); }
}

/** One bounded CAS retry, only if no remote trade would be overwritten. */
export async function saveReplayCheckpoint(
  base: ReplaySession,
  actions: ReplayAction[],
  send: (version: number) => Promise<ReplayCheckpointResult>,
  active: () => boolean,
): Promise<ReplaySession | null> {
  let result = await send(base.version);
  if (!active()) return null;
  if (result.status !== 'conflict') return result.session;
  const remote = result.session;
  const unchanged = remote.state.actions.length === base.state.actions.length && replayActionPrefix(base.state.actions, remote.state.actions);
  if (!unchanged && !replayActionPrefix(remote.state.actions, actions)) throw new ReplaySyncConflict();
  result = await send(remote.version);
  if (!active()) return null;
  if (result.status === 'conflict') throw new ReplaySyncConflict();
  return result.session;
}