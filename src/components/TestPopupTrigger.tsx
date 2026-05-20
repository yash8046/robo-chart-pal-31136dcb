/**
 * TEST-ONLY component. Shows Rate-app and Upgrade popups on every click
 * anywhere in the app. Alternates between the two so both are seen.
 * Remove by deleting the <TestPopupTrigger /> mount in App.tsx.
 */
import { useEffect, useState, useRef } from 'react';
import { Star, Sparkles, Crown, Check } from 'lucide-react';
import GlassPopup from '@/components/ui/glass-popup';

type Kind = 'rate' | 'upgrade' | null;

export default function TestPopupTrigger() {
  const [kind, setKind] = useState<Kind>(null);
  const [rating, setRating] = useState(0);
  const toggleRef = useRef<'rate' | 'upgrade'>('rate');
  const suppressRef = useRef(false);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (suppressRef.current) return;
      // Ignore clicks inside our own popups
      const t = e.target as HTMLElement | null;
      if (t?.closest('[data-test-popup]')) return;
      const next = toggleRef.current;
      toggleRef.current = next === 'rate' ? 'upgrade' : 'rate';
      setRating(0);
      setKind(next);
    };
    window.addEventListener('click', onClick, true);
    return () => window.removeEventListener('click', onClick, true);
  }, []);

  const close = () => {
    // Prevent the closing click from immediately reopening
    suppressRef.current = true;
    setKind(null);
    setTimeout(() => { suppressRef.current = false; }, 350);
  };

  return (
    <div data-test-popup>
      {/* RATE POPUP */}
      <GlassPopup
        open={kind === 'rate'}
        onClose={close}
        title="Enjoying AlgoInsight?"
        subtitle="Your rating helps other traders find us"
        icon={<Star className="w-5 h-5 text-yellow-400" fill="currentColor" />}
        centered
        maxWidth={340}
      >
        <div className="flex flex-col items-center gap-4 py-2">
          <div className="flex items-center gap-1.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                onClick={() => setRating(n)}
                className="p-1 transition-transform active:scale-90"
              >
                <Star
                  className="w-8 h-8"
                  fill={n <= rating ? 'hsl(48 96% 53%)' : 'transparent'}
                  stroke={n <= rating ? 'hsl(48 96% 53%)' : 'hsl(var(--muted-foreground))'}
                  strokeWidth={1.5}
                />
              </button>
            ))}
          </div>
          <div className="flex gap-2 w-full">
            <button
              onClick={close}
              className="flex-1 py-2.5 rounded-xl text-[13px] font-medium text-muted-foreground"
              style={{ background: 'hsl(var(--bg-secondary) / 0.6)', border: '1px solid hsl(var(--border-color))' }}
            >
              Maybe later
            </button>
            <button
              onClick={close}
              className="flex-1 py-2.5 rounded-xl text-[13px] font-semibold text-white"
              style={{ background: 'linear-gradient(135deg, hsl(48 96% 53%), hsl(38 92% 50%))' }}
            >
              Rate on Play Store
            </button>
          </div>
        </div>
      </GlassPopup>

      {/* UPGRADE POPUP */}
      <GlassPopup
        open={kind === 'upgrade'}
        onClose={close}
        title="Upgrade to Pro"
        subtitle="Unlock the full power of AlgoInsight"
        icon={<Crown className="w-5 h-5 text-amber-400" />}
        centered
        maxWidth={340}
      >
        <div className="flex flex-col gap-3 py-1">
          <div className="flex flex-col gap-2">
            {[
              'Unlimited AI analysis',
              'Advanced indicators & drawings',
              'Priority data refresh',
              'Ad-free experience',
            ].map((f) => (
              <div key={f} className="flex items-center gap-2 text-[12px] text-foreground">
                <div className="w-5 h-5 rounded-full flex items-center justify-center"
                  style={{ background: 'hsl(142 76% 36% / 0.18)' }}>
                  <Check className="w-3 h-3" style={{ color: 'hsl(142 76% 46%)' }} strokeWidth={3} />
                </div>
                {f}
              </div>
            ))}
          </div>
          <div className="flex gap-2 w-full mt-2">
            <button
              onClick={close}
              className="flex-1 py-2.5 rounded-xl text-[13px] font-medium text-muted-foreground"
              style={{ background: 'hsl(var(--bg-secondary) / 0.6)', border: '1px solid hsl(var(--border-color))' }}
            >
              Not now
            </button>
            <button
              onClick={close}
              className="flex-1 py-2.5 rounded-xl text-[13px] font-semibold text-white flex items-center justify-center gap-1"
              style={{ background: 'linear-gradient(135deg, hsl(280 80% 55%), hsl(220 90% 55%))' }}
            >
              <Sparkles className="w-3.5 h-3.5" /> Upgrade
            </button>
          </div>
        </div>
      </GlassPopup>
    </div>
  );
}
