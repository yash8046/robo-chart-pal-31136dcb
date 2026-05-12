import { useState } from 'react';
import { Megaphone, Check, Zap, Gauge, Snail } from 'lucide-react';
import { getAdMode, setAdMode, type AdMode } from '@/lib/adService';

const OPTIONS: { id: AdMode; label: string; desc: string; icon: React.ReactNode; tone: string }[] = [
  { id: 'normal',     label: 'Normal',     desc: 'Fewer ads · longer cooldowns',   icon: <Snail className="w-3.5 h-3.5" />,  tone: 'emerald' },
  { id: 'medium',     label: 'Medium',     desc: 'Balanced (recommended)',         icon: <Gauge className="w-3.5 h-3.5" />,  tone: 'sky' },
  { id: 'aggressive', label: 'Aggressive', desc: 'More ads · supports the app',    icon: <Zap className="w-3.5 h-3.5" />,    tone: 'amber' },
];

export default function AdModeSettings() {
  const [mode, setMode] = useState<AdMode>(getAdMode());

  const pick = (m: AdMode) => {
    setAdMode(m);
    setMode(m);
  };

  return (
    <div className="mx-4 mb-4 rounded-2xl p-4" style={{
      background: 'linear-gradient(135deg, hsl(var(--card) / 0.96) 0%, hsl(var(--secondary) / 0.72) 100%)',
      border: '1px solid hsl(var(--border) / 0.5)',
    }}>
      <div className="flex items-center gap-2 mb-3">
        <Megaphone className="w-4 h-4 text-primary" />
        <p className="text-xs font-bold text-foreground">Ad Frequency</p>
        <span className="ml-auto text-[9px] text-muted-foreground/60 uppercase tracking-wider">{mode}</span>
      </div>

      <div className="space-y-1.5">
        {OPTIONS.map((opt) => {
          const active = opt.id === mode;
          return (
            <button
              key={opt.id}
              onClick={() => pick(opt.id)}
              className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-left active:scale-[0.99] transition-all"
              style={{
                background: active ? 'hsl(var(--primary) / 0.10)' : 'hsl(var(--card) / 0.6)',
                border: active ? '1px solid hsl(var(--primary) / 0.45)' : '1px solid hsl(var(--border) / 0.4)',
                boxShadow: active ? '0 0 14px hsl(var(--primary) / 0.18)' : 'none',
              }}
            >
              <div className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0" style={{
                background: active ? 'hsl(var(--primary) / 0.18)' : 'hsl(var(--muted) / 0.4)',
                color: active ? 'hsl(var(--primary))' : 'hsl(var(--muted-foreground))',
              }}>
                {opt.icon}
              </div>
              <div className="flex-1 min-w-0">
                <p className={`text-[11px] font-bold ${active ? 'text-foreground' : 'text-foreground/85'}`}>{opt.label}</p>
                <p className="text-[9px] text-muted-foreground/60 leading-snug">{opt.desc}</p>
              </div>
              {active && (
                <div className="w-5 h-5 rounded-full bg-primary/20 flex items-center justify-center shrink-0">
                  <Check className="w-3 h-3 text-primary" />
                </div>
              )}
            </button>
          );
        })}
      </div>

      <p className="mt-2.5 text-[9px] text-muted-foreground/50 leading-snug">
        Ads keep Algo Insight free. Pro users never see ads regardless of this setting.
      </p>
    </div>
  );
}
