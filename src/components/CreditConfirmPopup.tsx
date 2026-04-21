import { Brain, Wallet } from 'lucide-react';
import GlassPopup, { GlassButton, CreditsPill } from '@/components/ui/glass-popup';

interface Props {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  credits: number | null;
  cost: number;
  featureName: string;
}

export default function CreditConfirmPopup({ open, onClose, onConfirm, credits, cost, featureName }: Props) {
  const remaining = (credits ?? 0) - cost;

  return (
    <GlassPopup
      open={open}
      onClose={onClose}
      title={`Get ${featureName}?`}
      subtitle={`Uses ${cost} credit${cost !== 1 ? 's' : ''} · ${credits ?? 0} available`}
      icon={<Brain className="w-4 h-4 text-primary" />}
      creditsBadge={<CreditsPill credits={credits} />}
      maxWidth={340}
    >
      <div className="space-y-2.5">
        <GlassButton onClick={onConfirm}>
          <Brain className="w-4 h-4" />
          Continue — {cost} Credit{cost !== 1 ? 's' : ''}
        </GlassButton>

        <div className="flex items-center justify-center gap-1.5 text-[10px] text-foreground/40">
          <Wallet className="w-3 h-3" />
          <span>Remaining: <span className="font-mono font-semibold text-foreground/70">{remaining}</span></span>
        </div>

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
