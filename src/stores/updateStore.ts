import { create } from 'zustand';
import type { AppPlatform } from '@/lib/appVersion';

export type UpdateSeverity = 'none' | 'optional' | 'recommended' | 'mandatory';

export interface ActiveRelease {
  id?: string;
  platform: AppPlatform;
  version: string;
  build_number: number;
  update_type: 'optional' | 'recommended' | 'mandatory';
  force_update: boolean;
  minimum_supported_build: number;
  release_notes: string;
  activation_date: string;
  store_url: string;
  updated_at?: string;
}

interface UpdateState {
  severity: UpdateSeverity;
  release: ActiveRelease | null;
  /** Server returned 426 — hard block regardless of severity field. */
  serverBlocked: boolean;
  /** Last successful check (epoch ms). */
  lastCheckedAt: number;
  /** Specific optional release revisions the user dismissed. */
  dismissedReleaseKeys: Set<string>;
  setFromRelease: (release: ActiveRelease | null, clientBuild: number) => void;
  markServerBlocked: (release: Partial<ActiveRelease> | null) => void;
  dismiss: (release: ActiveRelease) => void;
  reset: () => void;
}

const DISMISS_KEY = 'algoinsight.update.dismissed_release_keys.v2';

export function getReleaseDismissKey(release: ActiveRelease): string {
  return [
    release.platform,
    release.build_number,
    release.update_type,
    release.updated_at || release.activation_date || release.version,
  ].join(':');
}

function loadDismissed(): Set<string> {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) return new Set(arr.map(String).filter(Boolean));
  } catch { /* ignore */ }
  return new Set();
}

function saveDismissed(s: Set<string>) {
  try { localStorage.setItem(DISMISS_KEY, JSON.stringify(Array.from(s))); } catch { /* ignore */ }
}

export const useUpdateStore = create<UpdateState>((set, get) => ({
  severity: 'none',
  release: null,
  serverBlocked: false,
  lastCheckedAt: 0,
  dismissedReleaseKeys: loadDismissed(),

  setFromRelease: (release, clientBuild) => {
    if (!release) {
      set({ severity: 'none', release: null, serverBlocked: false, lastCheckedAt: Date.now() });
      return;
    }
    // User is already on (or ahead of) the latest build → never block, even if
    // force_update / mandatory was left on by the admin. Prevents an unbreakable
    // loop on the very build that satisfies the mandatory release, and clears
    // any stale `serverBlocked` flag from a prior 426 before the app updated.
    const isCurrent = clientBuild >= release.build_number;

    if (isCurrent) {
      set({ severity: 'none', release, serverBlocked: false, lastCheckedAt: Date.now() });
      return;
    }

    const needsMandatory =
      clientBuild < release.minimum_supported_build ||
      (release.force_update && clientBuild < release.build_number) ||
      (release.update_type === 'mandatory' && clientBuild < release.build_number);

    const severity: UpdateSeverity = needsMandatory
      ? 'mandatory'
      : release.update_type === 'recommended' ? 'recommended' : 'optional';

    set({ severity, release, lastCheckedAt: Date.now() });
  },

  markServerBlocked: (partial) => {
    set({
      serverBlocked: true,
      severity: 'mandatory',
      release: partial ? ({ ...(get().release || ({} as any)), ...partial } as ActiveRelease) : get().release,
    });
  },

  dismiss: (release) => {
    const next = new Set(get().dismissedReleaseKeys);
    next.add(getReleaseDismissKey(release));
    saveDismissed(next);
    set({ dismissedReleaseKeys: next });
  },

  reset: () => set({ severity: 'none', release: null, serverBlocked: false, lastCheckedAt: 0 }),
}));

/** Helper used by interceptors: blocking when mandatory or server-rejected. */
export function isUpdateBlocking(): boolean {
  const { severity, serverBlocked } = useUpdateStore.getState();
  return serverBlocked || severity === 'mandatory';
}
