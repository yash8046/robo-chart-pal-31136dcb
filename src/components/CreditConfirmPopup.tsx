import { Brain } from 'lucide-react';
import GlassPopup, { GlassButton } from '@/components/ui/glass-popup';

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
      title={featureName}
      subtitle={`Uses ${cost} credit${cost !== 1 ? 's' : ''} · ${credits ?? 0} remaining`}
      icon={<Brain className="w-4 h-4" style={{ color: 'rgba(255,255,255,0.5)' }} />}
      maxWidth={340}
      closeOnBackdrop={false}
      swipeToClose={false}
    >
      <div className="space-y-3 pt-1">
        <GlassButton onClick={onConfirm}>
          Continue — {cost} Credit{cost !== 1 ? 's' : ''}
        </GlassButton>

        <p className="text-center text-[10px]" style={{ color: 'rgba(255,255,255,0.35)' }}>
          {remaining} credit{remaining !== 1 ? 's' : ''} remaining after this
        </p>

        <button
          onClick={onClose}
          className="w-full py-1 text-[11px] transition-colors"
          style={{ color: 'rgba(255,255,255,0.3)' }}
        >
          Cancel
        </button>
      </div>
    </GlassPopup>
  );
}
