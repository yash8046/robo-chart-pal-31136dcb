import AdModeSettings from '@/components/AdModeSettings';

export default function AdminAdsPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Ad Monetization</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Centralized control for presets, placements, cooldowns, caps & feature flags.
        </p>
      </div>
      <AdModeSettings />
    </div>
  );
}
