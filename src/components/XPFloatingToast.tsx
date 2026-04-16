import { useEffect, useState } from 'react';
import { Zap } from 'lucide-react';
import type { XPGainEvent } from '@/hooks/useGamification';

interface Props {
  event: XPGainEvent | null;
  onDismiss: () => void;
}

export default function XPFloatingToast({ event, onDismiss }: Props) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!event) return;
    setVisible(true);
    const timer = setTimeout(() => {
      setVisible(false);
      setTimeout(onDismiss, 300);
    }, 1800);
    return () => clearTimeout(timer);
  }, [event, onDismiss]);

  if (!event || !visible) return null;

  return (
    <div className="fixed top-16 right-4 z-[250] animate-fade-in pointer-events-none">
      <div
        className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold"
        style={{
          background: 'linear-gradient(135deg, hsl(172 66% 50% / 0.2), hsl(190 70% 50% / 0.15))',
          border: '1px solid hsl(172 66% 50% / 0.3)',
          color: 'hsl(172 66% 60%)',
          boxShadow: '0 4px 20px hsl(172 66% 50% / 0.2)',
          animation: 'floatUp 2s ease-out forwards',
        }}
      >
        <Zap className="w-3.5 h-3.5" fill="currentColor" />
        +{event.amount} XP
      </div>
      <style>{`
        @keyframes floatUp {
          0% { opacity: 0; transform: translateY(10px) scale(0.9); }
          15% { opacity: 1; transform: translateY(0) scale(1); }
          80% { opacity: 1; transform: translateY(-8px) scale(1); }
          100% { opacity: 0; transform: translateY(-20px) scale(0.95); }
        }
      `}</style>
    </div>
  );
}
