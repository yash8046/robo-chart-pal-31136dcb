import { Play, Wallet, Sparkles, AlertTriangle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import GlassPopup from '@/components/ui/glass-popup';

interface Props {
  open: boolean;
  onClose: () => void;
  onWatchAd: () => void;
  credits: number | null;
  needed: number;
}

function OptionRow({ icon, iconBg, label, desc, right, onClick }: {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  desc: string;
  right?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-3 p-3 rounded-xl transition-all active:scale-[0.97] text-foreground"
      style={{
        background: 'hsl(var(--bg-secondary) / 0.72)',
        border: '1px solid hsl(var(--border-color))',
      }}
    >
      <div
        className="w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0"
        style={{ background: iconBg }}
      >
        {icon}
      </div>
      <div className="flex-1 text-left">
        <div className="text-[12px] font-semibold text-foreground">{label}</div>
        <div className="text-[10px] text-muted-foreground">{desc}</div>
      </div>
      {right}
    </button>
  );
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
      maxWidth={340}
    >
      <div className="space-y-2 pt-1">
        <OptionRow
          icon={<Play className="w-3.5 h-3.5 text-gain" />}
          iconBg="hsl(var(--gain) / 0.1)"
          label="Watch Ad"
          desc="Earn 1 free credit"
          right={<span className="text-[11px] font-semibold text-gain font-mono">+1</span>}
          onClick={onWatchAd}
        />

        <OptionRow
          icon={<Wallet className="w-3.5 h-3.5 text-primary" />}
          iconBg="hsl(var(--primary) / 0.08)"
          label="Buy Credits"
          desc="Top up instantly"
          onClick={() => { onClose(); navigate('/credits'); }}
        />

        <OptionRow
          icon={<Sparkles className="w-3.5 h-3.5 text-primary" />}
          iconBg="hsl(var(--primary) / 0.08)"
          label="Upgrade Plan"
          desc="Daily credits & premium"
          onClick={() => { onClose(); navigate('/credits'); }}
        />

        <button
          onClick={onClose}
          className="w-full py-1.5 text-[11px] transition-colors mt-1"
          style={{ color: 'hsl(var(--muted-foreground))' }}
        >
          Cancel
        </button>
      </div>
    </GlassPopup>
  );
}
