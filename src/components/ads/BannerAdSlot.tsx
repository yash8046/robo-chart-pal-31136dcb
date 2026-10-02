import { useEffect, useState } from 'react';
import NativeAdSlot, { areAdSlotsSuppressed } from '@/components/ads/NativeAdSlot';
import { subscribeBannerAllowed } from '@/lib/adLifecycle';

/**
 * AdMob **adaptive banner** placed inline between content sections.
 *
 * The screen never decides on its own whether an ad may load: the centralized
 * ad lifecycle (`src/lib/adLifecycle.ts`) is the single authority. This
 * component simply mounts/unmounts the native banner as that authority allows,
 * which guarantees no banner exists during splash, auth screens, onboarding,
 * navigation transitions, backgrounding, or while a full-screen ad is showing.
 *
 * - Reserves the adaptive-banner height before the ad loads → no layout jump.
 * - Collapses to zero height on no-fill/failure → no blank block.
 * - Positioned/clipped natively against the same safe zones as native ads, so
 *   it can never cover headers, action bars, the AlgoBot bubble or the tab bar.
 * - Renders nothing on web, for ad-free users, or when ads are killed remotely.
 */
export default function BannerAdSlot({
  placement,
  className = '',
  /** Screen-level opt-out. The lifecycle can still veto when this is true. */
  showBanner = true,
}: {
  placement: string;
  className?: string;
  showBanner?: boolean;
}) {
  const [allowed, setAllowed] = useState(false);
  // Starts empty: no padding is ever rendered before an ad actually exists,
  // and it collapses again on no-fill. Ad-free users never render anything.
  const [empty, setEmpty] = useState(true);

  // Eligibility is state, not a per-render check: read once (cached/local
  // status, so ad-free users never see a flash), then updated only when the
  // ad-free status actually changes or the lifecycle gate flips (account switch).
  const [suppressed, setSuppressed] = useState(() => areAdSlotsSuppressed());

  useEffect(() => subscribeBannerAllowed(setAllowed), []);
  useEffect(() => {
    const recheck = () => setSuppressed(areAdSlotsSuppressed());
    recheck();
    window.addEventListener('adfree-changed', recheck);
    return () => window.removeEventListener('adfree-changed', recheck);
  }, [allowed]);

  if (!showBanner || !allowed || suppressed) return null;

  return (
    <div className={empty ? undefined : `py-2.5 ${className}`} style={empty ? { display: 'contents' } : undefined}>
      {/* Stable key per placement → one instance, no duplicates on re-render. */}
      <NativeAdSlot key={placement} placement={placement} variant="banner" onEmpty={setEmpty} />
    </div>
  );
}
