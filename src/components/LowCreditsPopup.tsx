import { Play, ShoppingCart, Wallet, AlertTriangle, Sparkles } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import GlassPopup, { CreditsPill } from '@/components/ui/glass-popup';

interface Props {
  open: boolean;
  onClose: () => void;
  onWatchAd: () => void;
  credits: number | null;
  needed: number;
}

export default function LowCreditsPopup({ open, onClose, onWatchAd, credits, needed }: Props) {
  const navigate = useNavigate();

  return (
    <GlassPopup
      open={open}
      onClose={onClose}
      title="Not Enough Credits"
      subtitle={`Need ${needed} · Have ${credits ?? 0}`}
      icon={<AlertTriangle className="w-4 h-4 text-warning" />}
      creditsBadge={<CreditsPill credits={credits} />}
      maxWidth={340}
    >
      <div className="space-y-2">
        {/* Watch Ad */}
        <button
          onClick={onWatchAd}
          className="w-full flex items-center gap-3 p-3 rounded-2xl transition-all active:scale-[0.97] hover:brightness-110"
          style={{
            background: 'rgba(34, 197, 94, 0.08)',
            border: '1px solid rgba(34, 197, 94, 0.15)',
          }}
        >
          <div className="w-8 h-8 rounded-xl flex items-center justify-center bg-gain/15">
            <Play className="w-4 h-4 text-gain" />
          </div>
          <div className="flex-1 text-left">
            <div className="text-[12px] font-semibold text-foreground">Watch Ad</div>
            <div className="text-[10px] text-foreground/40">Earn 1 free credit</div>
          </div>
          <span className="text-[12px] font-bold text-gain font-mono">+1</span>
        </button>

        {/* Buy Credits */}
        <button
          onClick={() => { onClose(); navigate('/credits'); }}
          className="w-full flex items-center gap-3 p-3 rounded-2xl transition-all active:scale-[0.97] hover:brightness-110"
          style={{
            background: 'hsl(var(--primary) / 0.06)',
            border: '1px solid hsl(var(--primary) / 0.12)',
          }}
        >
          <div className="w-8 h-8 rounded-xl flex items-center justify-center bg-primary/10">
            <Wallet className="w-4 h-4 text-primary" />
          </div>
          <div className="flex-1 text-left">
            <div className="text-[12px] font-semibold text-foreground">Buy Credits</div>
            <div className="text-[10px] text-foreground/40">Packs from ₹49</div>
          </div>
          <ShoppingCart className="w-3.5 h-3.5 text-foreground/30" />
        </button>

        {/* Upgrade */}
        <button
          onClick={() => { onClose(); navigate('/pricing'); }}
          className="w-full flex items-center gap-3 p-3 rounded-2xl transition-all active:scale-[0.97] hover:brightness-110"
          style={{
            background: 'rgba(139, 92, 246, 0.06)',
            border: '1px solid rgba(139, 92, 246, 0.12)',
          }}
        >
          <div className="w-8 h-8 rounded-xl flex items-center justify-center bg-purple-500/10">
            <Sparkles className="w-4 h-4 text-purple-400" />
          </div>
          <div className="flex-1 text-left">
            <div className="text-[12px] font-semibold text-foreground">Upgrade Plan</div>
            <div className="text-[10px] text-foreground/40">Daily credits & premium</div>
          </div>
        </button>

        <button
          onClick={onClose}
          className="w-full py-1.5 text-[11px] text-foreground/40 hover:text-foreground transition-colors"
        >
          Cancel
        </button>
      </div>
    </GlassPopup>
  );
}
