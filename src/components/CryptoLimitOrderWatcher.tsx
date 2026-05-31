import { useEffect } from 'react';
import { useCryptoStore } from '@/stores/cryptoStore';

/**
 * Polls Binance every 15s to check whether any pending crypto limit
 * buy orders should be filled. Only runs while at least one pending
 * order exists. Also flips expired orders to 'expired' state.
 */
export default function CryptoLimitOrderWatcher() {
  const limitOrders = useCryptoStore((s) => s.limitOrders);
  const checkLimitOrders = useCryptoStore((s) => s.checkLimitOrders);
  const hasActive = limitOrders.some((o) => o.status === 'pending');

  useEffect(() => {
    if (!hasActive) return;
    let cancelled = false;
    const tick = () => { if (!cancelled) checkLimitOrders().catch(() => {}); };
    tick();
    const interval = window.setInterval(tick, 15_000);
    const onVisible = () => { if (document.visibilityState === 'visible') tick(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [hasActive, checkLimitOrders]);

  return null;
}
