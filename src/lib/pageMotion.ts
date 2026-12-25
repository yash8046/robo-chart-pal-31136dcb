import type { NavigationType } from 'react-router-dom';

export type PageMotion = 'none' | 'forward' | 'back';

/** The screens of the bottom bar. Switching between them is a change of place, not a step deeper. */
const TAB_ROOTS = ['/', '/crypto', '/fno', '/tools', '/portfolio'];

/**
 * How a new screen comes in. Deeper: from the right. Back: from the left. Between two tabs, and for the
 * first screen: at once, as Android and iOS do.
 */
export function pageMotion(from: string | null, to: string, type: `${NavigationType}`): PageMotion {
  if (from === null || from === to) return 'none';
  if (TAB_ROOTS.includes(from) && TAB_ROOTS.includes(to)) return 'none';
  if (type === 'POP') return 'back';
  // A link up to a tab, such as the arrow of a tool, is a way back too.
  return TAB_ROOTS.includes(to) ? 'back' : 'forward';
}
