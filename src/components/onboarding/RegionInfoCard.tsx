import { Sparkles, X } from 'lucide-react';
import { useUserRegion } from '@/hooks/useUserRegion';

export default function RegionInfoCard({ onClose }: { onClose: () => void }) {
  const { dismissLegacyInfo } = useUserRegion();

  const handleDismiss = async () => {
    await dismissLegacyInfo();
    onClose();
  };

  return (
    <div className="mx-4 my-3 rounded-2xl p-4 relative overflow-hidden"
      style={{
        background: 'linear-gradient(135deg, hsl(var(--primary)/0.12) 0%, hsl(var(--background)) 100%)',
        border: '1px solid hsl(var(--primary)/0.3)',
      }}>
      <button
        onClick={handleDismiss}
        className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-card/40 hover:bg-card/60 active:scale-95 transition-all"
        aria-label="Dismiss"
      >
        <X className="w-3.5 h-3.5 text-muted-foreground" />
      </button>
      <div className="flex items-start gap-3 pr-6">
        <div className="shrink-0 w-9 h-9 rounded-xl bg-primary/15 grid place-items-center">
          <Sparkles className="w-4 h-4 text-primary" />
        </div>
        <div className="min-w-0">
          <p className="text-[12px] font-extrabold text-foreground">Now supporting Global mode 🌍</p>
          <p className="text-[10px] text-muted-foreground/80 leading-snug mt-1">
            Your account stays on Indian (₹) — balance and trade history unchanged.
            Switch to Global ($) anytime from <span className="text-primary font-bold">Settings → Account Region</span>.
          </p>
        </div>
      </div>
    </div>
  );
}
