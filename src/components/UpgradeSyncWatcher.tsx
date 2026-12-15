// Mounts the upgrade-sync hook at app root. When a signed-in user's
// plan flips from free to paid, the hook POSTs their on-device Dexie
// state to migrate-local-data and marks a localStorage flag so the
// sync only runs once per browser per user.
//
// Renders nothing. Must mount under AuthProvider + the React Query
// provider that useSubscription depends on.

import { useUpgradeSync } from '@/lib/localDb/upgradeSync';

export default function UpgradeSyncWatcher() {
  useUpgradeSync();
  return null;
}
