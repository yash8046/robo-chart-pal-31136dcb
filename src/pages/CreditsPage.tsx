import { useState, useEffect } from 'react';
import { Coins, Play, ShoppingCart, History, ArrowLeft, AlertTriangle, Zap, Gift } from 'lucide-react';
import { Link } from 'react-router-dom';
import TopBar from '@/components/TopBar';
import { useCredits } from '@/hooks/useCredits';
import { useRewardedAd } from '@/hooks/useRewardedAd';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

interface CreditTransaction {
  id: string;
  amount: number;
  action: string;
  description: string | null;
  created_at: string;
}

export default function CreditsPage() {
  const { credits, loading, addCredits, fetchCredits } = useCredits();
  const { gateWithAd } = useRewardedAd('Credits');
  const { user } = useAuth();
  const [transactions, setTransactions] = useState<CreditTransaction[]>([]);
  const [adLoading, setAdLoading] = useState(false);

  useEffect(() => {
    if (!user) return;
    supabase
      .from('credit_transactions')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(20)
      .then(({ data }) => {
        if (data) setTransactions(data as unknown as CreditTransaction[]);
      });
  }, [user, credits]);

  const handleWatchAd = () => {
    setAdLoading(true);
    gateWithAd(async () => {
      await addCredits(2, 'ad_reward');
      setAdLoading(false);
    });
    // If ad fails, gateWithAd still calls callback (grants silently)
    setTimeout(() => setAdLoading(false), 10000);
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
          <Coins className="w-5 h-5 text-primary" />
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
            Each AI Insight or Backtest costs <span className="font-bold text-foreground">2 credits</span>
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
                <Coins className="w-5 h-5 text-primary" />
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

        {/* Transaction History */}
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
            <History className="w-4 h-4 text-primary" />
            Recent Activity
          </h2>

          {transactions.length === 0 ? (
            <div className="text-center py-6 text-[11px] text-muted-foreground">
              No transactions yet
            </div>
          ) : (
            <div className="space-y-1">
              {transactions.map((tx) => (
                <div key={tx.id} className="flex items-center justify-between px-3 py-2 rounded-md bg-secondary/20 border border-border/50">
                  <div className="flex items-center gap-2">
                    <Zap className={`w-3 h-3 ${tx.amount > 0 ? 'text-gain' : 'text-loss'}`} />
                    <div>
                      <div className="text-[11px] text-foreground capitalize">
                        {tx.description === 'ad_reward' ? 'Ad Reward' : tx.description || tx.action}
                      </div>
                      <div className="text-[9px] text-muted-foreground">
                        {new Date(tx.created_at).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <span className={`text-xs font-mono font-bold ${tx.amount > 0 ? 'text-gain' : 'text-loss'}`}>
                    {tx.amount > 0 ? '+' : ''}{tx.amount}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="text-center mt-6 pb-4">
          <p className="text-[10px] text-muted-foreground/50 font-mono">AlgoInsight v1.1 • Credit System</p>
        </div>
      </div>
    </div>
  );
}
