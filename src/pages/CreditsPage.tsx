import { useState } from 'react';
import { Wallet, Play, ShoppingCart, ArrowLeft, AlertTriangle, Gift } from 'lucide-react';
import { Link } from 'react-router-dom';
import TopBar from '@/components/TopBar';
import { useCredits } from '@/hooks/useCredits';
import { showRewardedAd } from '@/lib/adService';
import { toast } from 'sonner';

export default function CreditsPage() {
  const { credits, loading, addCredits } = useCredits();
  const [adLoading, setAdLoading] = useState(false);

  const handleWatchAd = async () => {
    if (adLoading || loading) return;
    setAdLoading(true);
    try {
      // Try to show ad first
      try {
        await showRewardedAd('Credits');
      } catch {
        // Ad not available on web — grant anyway
      }
      // Add credits server-side (anti-abuse cooldown enforced server-side)
      const success = await addCredits(2, 'ad_reward');
      if (success) {
        toast.success('Earned 2 credits!');
      } else {
        toast.error('Please wait before watching another ad.');
      }
    } catch {
      toast.error('Something went wrong. Try again.');
    } finally {
      setAdLoading(false);
    }
  };

  const isLowCredits = (credits ?? 0) <= 4;

  return (
    <div className="flex h-[calc(100dvh-1.75rem)] max-h-[calc(100dvh-1.75rem)] min-h-0 flex-col overflow-hidden overscroll-none">
      <TopBar />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pt-3 pb-[calc(5rem+env(safe-area-inset-bottom,0px))] sm:p-4">
        {/* Header */}
        <div className="flex items-center gap-2 mb-4">
          <Link to="/more" className="p-1.5 rounded-md hover:bg-accent text-muted-foreground">
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <Wallet className="w-5 h-5 text-primary" />
          <h1 className="text-base font-bold text-foreground">Credits</h1>
        </div>

        {/* Credit Balance Card */}
        <div className="p-4 rounded-xl bg-gradient-to-br from-primary/20 to-primary/5 border border-primary/20 mb-4">
          <div className="text-center">
            <div className="text-[10px] text-muted-foreground mb-1 uppercase tracking-wider">Available Credits</div>
            <div className="text-4xl font-bold text-primary font-mono">
              {credits === null ? '...' : credits}
            </div>
            {isLowCredits && credits !== null && (
              <div className="flex items-center justify-center gap-1 mt-2 text-warning text-[11px]">
                <AlertTriangle className="w-3 h-3" />
                <span>Low credits — earn more below</span>
              </div>
            )}
          </div>
          <div className="mt-3 pt-3 border-t border-primary/10 text-center text-[10px] text-muted-foreground">
            AI Insight costs <span className="font-bold text-foreground">2 credits</span> • Preset Backtest <span className="font-bold text-foreground">1 credit</span> • Custom Backtest <span className="font-bold text-foreground">2 credits</span>
          </div>
        </div>

        {/* Earn Credits */}
        <div className="space-y-2 mb-4">
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            <Gift className="w-4 h-4 text-primary" />
            Earn Credits
          </h2>

          <button
            onClick={handleWatchAd}
            disabled={adLoading || loading}
            className="w-full flex items-center gap-3 p-3 rounded-lg border border-gain/20 bg-gain/5 hover:bg-gain/10 transition-colors disabled:opacity-50 active:scale-[0.98]"
            style={{ minHeight: 56 }}
          >
            <div className="p-2 rounded-lg bg-gain/20">
              <Play className="w-5 h-5 text-gain" />
            </div>
            <div className="flex-1 text-left">
              <div className="text-sm font-semibold text-foreground">Watch Ad</div>
              <div className="text-[10px] text-muted-foreground">Watch a short ad to earn 2 credits</div>
            </div>
            <div className="text-sm font-bold text-gain">+2</div>
          </button>
        </div>

        {/* Buy Credits */}
        <div className="space-y-2 mb-4">
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            <ShoppingCart className="w-4 h-4 text-primary" />
            Buy Credits
          </h2>

          {[
            { credits: 50, label: 'Starter Pack', price: '₹49' },
            { credits: 150, label: 'Pro Pack', price: '₹129' },
            { credits: 500, label: 'Ultimate Pack', price: '₹349' },
          ].map((pack) => (
            <button
              key={pack.credits}
              className="w-full flex items-center gap-3 p-3 rounded-lg border border-border bg-secondary/30 hover:bg-secondary/50 transition-colors opacity-60 cursor-not-allowed"
              disabled
              style={{ minHeight: 56 }}
            >
              <div className="p-2 rounded-lg bg-primary/10">
                <Wallet className="w-5 h-5 text-primary" />
              </div>
              <div className="flex-1 text-left">
                <div className="text-sm font-semibold text-foreground">{pack.label}</div>
                <div className="text-[10px] text-muted-foreground">{pack.credits} credits</div>
              </div>
              <div className="text-right">
                <div className="text-sm font-bold text-foreground">{pack.price}</div>
                <div className="text-[9px] text-muted-foreground">Coming soon</div>
              </div>
            </button>
          ))}
        </div>

        <div className="text-center mt-6 pb-4">
          <p className="text-[10px] text-muted-foreground/50 font-mono">AlgoInsight v1.1 • Credit System</p>
        </div>
      </div>
    </div>
  );
}
