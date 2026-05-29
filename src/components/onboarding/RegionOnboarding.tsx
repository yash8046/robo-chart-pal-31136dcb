import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, ChevronRight, Globe, Bell, TrendingUp } from 'lucide-react';
import { useUserRegion, type NotificationMarket, type UserRegion } from '@/hooks/useUserRegion';
import { toast } from 'sonner';

const MARKET_OPTIONS: { value: NotificationMarket; label: string; emoji: string; desc: string }[] = [
  { value: 'IN_STOCKS', label: 'Indian Stocks', emoji: '🇮🇳', desc: 'NSE & BSE alerts' },
  { value: 'US_STOCKS', label: 'US Stocks',     emoji: '🇺🇸', desc: 'NYSE & NASDAQ alerts' },
  { value: 'CRYPTO',    label: 'Crypto',        emoji: '₿',  desc: '24/7 movement alerts' },
];

export default function RegionOnboarding({ onDone }: { onDone: () => void }) {
  const { completeRegionSelection } = useUserRegion();
  const [step, setStep] = useState<0 | 1>(0);
  const [region, setRegion] = useState<UserRegion | null>(null);
  const [markets, setMarkets] = useState<NotificationMarket[]>([]);
  const [saving, setSaving] = useState(false);

  const toggleMarket = (m: NotificationMarket) =>
    setMarkets((prev) => prev.includes(m) ? prev.filter(x => x !== m) : [...prev, m]);

  const handleFinish = async () => {
    if (!region) return;
    setSaving(true);
    try {
      await completeRegionSelection(region, markets);
      toast.success(`Welcome — your ${region === 'GLOBAL' ? 'Global' : 'Indian'} account is ready.`);
      onDone();
    } catch {
      toast.error('Could not save — try again.');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4"
      style={{
        background: 'radial-gradient(circle at 50% 0%, hsl(var(--primary)/0.12) 0%, hsl(var(--background)) 50%), hsl(var(--background))',
        paddingTop: 'calc(env(safe-area-inset-top,0px) + 16px)',
        paddingBottom: 'calc(env(safe-area-inset-bottom,0px) + 16px)',
      }}>
      <div className="w-full max-w-md glass-card-strong rounded-3xl overflow-hidden border border-border/40 shadow-2xl">
        {/* Header */}
        <div className="px-6 pt-6 pb-4 border-b border-border/20 text-center">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-primary/15 mb-3">
            {step === 0 ? <Globe className="w-6 h-6 text-primary" /> : <Bell className="w-6 h-6 text-primary" />}
          </div>
          <h2 className="text-lg font-black text-foreground">
            {step === 0 ? 'Welcome to Algo Insight' : 'Pick your market interests'}
          </h2>
          <p className="text-xs text-muted-foreground/70 mt-1">
            {step === 0 ? 'Choose your account region to get started' : 'Used only for notifications — you can trade everything'}
          </p>
          <div className="flex justify-center gap-1.5 mt-3">
            {[0, 1].map(i => (
              <div key={i} className={`h-1 rounded-full transition-all ${i === step ? 'w-6 bg-primary' : 'w-1.5 bg-muted/40'}`} />
            ))}
          </div>
        </div>

        <AnimatePresence mode="wait">
          {step === 0 && (
            <motion.div key="region" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="p-5 space-y-3">
              {([
                { v: 'INDIA',  emoji: '🇮🇳', title: 'Indian User',  bal: '₹10,00,000', curr: 'INR (₹)', desc: 'Built for Indian markets — NSE, BSE, INR pricing.' },
                { v: 'GLOBAL', emoji: '🌍', title: 'Global User',  bal: '$100,000',  curr: 'USD ($)', desc: 'Dollar-based trading — US stocks, crypto, INR-converted Indian stocks.' },
              ] as const).map(opt => {
                const active = region === opt.v;
                return (
                  <button
                    key={opt.v}
                    onClick={() => setRegion(opt.v)}
                    className={`w-full p-4 rounded-2xl border-2 transition-all text-left active:scale-[0.98] ${
                      active
                        ? 'border-primary bg-primary/10 shadow-[0_0_24px_hsl(var(--primary)/0.25)]'
                        : 'border-border/30 bg-card/40 hover:border-primary/40'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span className="text-2xl leading-none mt-0.5">{opt.emoji}</span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <p className="text-sm font-bold text-foreground">{opt.title}</p>
                          {active && <Check className="w-4 h-4 text-primary" />}
                        </div>
                        <p className="text-[11px] text-muted-foreground/80 mt-0.5">{opt.desc}</p>
                        <div className="flex items-center gap-3 mt-2">
                          <div>
                            <p className="text-[8px] uppercase tracking-wider text-muted-foreground/50">Starting balance</p>
                            <p className="text-xs font-extrabold text-primary font-mono">{opt.bal}</p>
                          </div>
                          <div className="h-6 w-px bg-border/30" />
                          <div>
                            <p className="text-[8px] uppercase tracking-wider text-muted-foreground/50">Currency</p>
                            <p className="text-xs font-bold text-foreground/80 font-mono">{opt.curr}</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}

              <button
                disabled={!region}
                onClick={() => setStep(1)}
                className="w-full mt-2 py-3.5 rounded-2xl bg-primary text-primary-foreground font-bold text-sm disabled:opacity-40 active:scale-[0.98] transition-all flex items-center justify-center gap-2"
              >
                Continue <ChevronRight className="w-4 h-4" />
              </button>
            </motion.div>
          )}

          {step === 1 && (
            <motion.div key="markets" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="p-5 space-y-2.5">
              {MARKET_OPTIONS.map(opt => {
                const active = markets.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    onClick={() => toggleMarket(opt.value)}
                    className={`w-full p-3.5 rounded-2xl border-2 transition-all flex items-center gap-3 text-left active:scale-[0.98] ${
                      active ? 'border-primary bg-primary/10' : 'border-border/30 bg-card/40'
                    }`}
                  >
                    <span className="text-xl">{opt.emoji}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-foreground">{opt.label}</p>
                      <p className="text-[10px] text-muted-foreground/70">{opt.desc}</p>
                    </div>
                    <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center transition-all ${
                      active ? 'bg-primary border-primary' : 'border-border/50'
                    }`}>
                      {active && <Check className="w-3.5 h-3.5 text-primary-foreground" />}
                    </div>
                  </button>
                );
              })}

              <p className="text-[10px] text-muted-foreground/60 text-center pt-1">
                <TrendingUp className="w-3 h-3 inline mr-1" />
                You can still trade everything — this only filters your notifications.
              </p>

              <div className="flex gap-2 pt-2">
                <button
                  onClick={() => setStep(0)}
                  className="flex-1 py-3 rounded-2xl bg-card/40 border border-border/30 text-foreground font-bold text-sm active:scale-[0.98]"
                >
                  Back
                </button>
                <button
                  onClick={handleFinish}
                  disabled={saving}
                  className="flex-[2] py-3 rounded-2xl bg-primary text-primary-foreground font-bold text-sm disabled:opacity-50 active:scale-[0.98]"
                >
                  {saving ? 'Setting up…' : 'Start trading'}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
