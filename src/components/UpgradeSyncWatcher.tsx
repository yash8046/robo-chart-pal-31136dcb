import { useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useSubscription } from '@/hooks/useSubscription';
import { tradingLedger } from '@/lib/localDb/storeAdapter';
import { hasSyncedLocally, runUpgradeSync } from '@/lib/localDb/upgradeSync';
import { useTradingStore } from '@/stores/tradingStore';
import { useCryptoStore } from '@/stores/cryptoStore';

/**
 * Moves the on-device trades of an account that belongs in the cloud (after an upgrade,
 * for example) and then shows the result. Renders nothing; mounted once in App.
 */
export default function UpgradeSyncWatcher() {
  const { user } = useAuth();
  const { plan } = useSubscription();
  const firedRef = useRef<string | null>(null);

  useEffect(() => {
    const userId = user?.id;
    if (!userId || firedRef.current === userId || hasSyncedLocally(userId)) return;
    (async () => {
      if (await tradingLedger(userId) !== 'cloud' || firedRef.current === userId) return;
      firedRef.current = userId;
      const result = await runUpgradeSync(userId);
      if (result.status !== 'success') return;
      await Promise.all([useTradingStore.getState().loadFromDB(), useCryptoStore.getState().loadFromDB()]);
    })().catch(() => { /* offline: tried again on the next start */ });
  }, [user?.id, plan]);

  return null;
}
