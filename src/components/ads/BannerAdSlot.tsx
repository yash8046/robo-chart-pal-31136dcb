import NativeAdSlot from '@/components/ads/NativeAdSlot';

/**
 * AdMob **adaptive banner** placed inline between content sections.
 *
 * - Reserves the adaptive-banner height before the ad loads → no layout jump.
 * - Collapses to zero height on no-fill/failure → no blank block.
 * - Positioned/clipped natively against the same safe zones as native ads, so
 *   it can never cover headers, action bars, the AlgoBot bubble or the tab bar.
 * - Renders nothing on web, for ad-free users, or when ads are killed remotely.
 *
 * Spacing: an 8–12px gutter around the ad, matching the app's section rhythm.
 */
export default function BannerAdSlot({
  placement,
  className = '',
}: {
  placement: string;
  className?: string;
}) {
  return (
    <div className={`px-4 py-2.5 ${className}`}>
      <NativeAdSlot placement={placement} variant="banner" />
    </div>
  );
}
