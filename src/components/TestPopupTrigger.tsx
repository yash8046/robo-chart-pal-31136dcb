/**
 * TEST-ONLY component. Shows Rate-app and Upgrade popups on every click
 * anywhere in the app. Alternates between the two so both are seen.
 * Remove by deleting the <TestPopupTrigger /> mount in App.tsx.
 */
import { useEffect, useState, useRef } from 'react';
import { Star, Sparkles, Crown, Check } from 'lucide-react';
import GlassPopup, { GlassButton } from '@/components/ui/glass-popup';

type Kind = 'rate' | 'upgrade' | null;

const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.algo.insight';
const PLAY_STORE_MARKET = 'market://details?id=com.algo.insight';

function openPlayStore() {
  // Try native market scheme first (works on Android device)
  try { window.location.href = PLAY_STORE_MARKET; } catch {}
  // Break out of preview iframe so Play Store isn't blocked by X-Frame-Options
  setTimeout(() => {
    try {
      (window.top ?? window).open(PLAY_STORE_URL, '_blank', 'noopener,noreferrer');
    } catch {
      window.open(PLAY_STORE_URL, '_blank', 'noopener,noreferrer');
    }
  }, 250);
}

function goToUpgrade() {
  // HashRouter — navigate to credits/upgrade page
  window.location.hash = '#/credits';
}

export default function TestPopupTrigger() {
  const [kind, setKind] = useState<Kind>(null);
  const [rating, setRating] = useState(0);
  const toggleRef = useRef<'rate' | 'upgrade'>('rate');
  const suppressRef = useRef(false);

  const kindRef = useRef<Kind>(null);
  kindRef.current = kind;

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (suppressRef.current) return;
      // If a popup is already open, ignore all clicks (popup is portaled to body)
      if (kindRef.current !== null) return;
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
        icon={<Star className="w-5 h-5 text-warning" fill="currentColor" />}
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
                  fill={n <= rating ? 'hsl(var(--warning))' : 'transparent'}
                  stroke={n <= rating ? 'hsl(var(--warning))' : 'hsl(var(--muted-foreground))'}
                  strokeWidth={1.5}
                />
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-2 w-full">
            <GlassButton
              onClick={() => { openPlayStore(); close(); }}
            >
              <Star className="w-3.5 h-3.5" fill="currentColor" /> Rate on Play Store
            </GlassButton>
            <button
              onClick={close}
              className="w-full py-2 text-[12px] font-medium text-muted-foreground transition-colors"
            >
              Maybe later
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
        icon={<Crown className="w-5 h-5 text-warning" />}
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
                  style={{ background: 'hsl(var(--gain) / 0.18)' }}>
                  <Check className="w-3 h-3 text-gain" strokeWidth={3} />
                </div>
                {f}
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-2 w-full mt-2">
            <GlassButton
              onClick={() => { goToUpgrade(); close(); }}
            >
              <Sparkles className="w-3.5 h-3.5" /> Upgrade Now
            </GlassButton>
            <button
              onClick={close}
              className="w-full py-2 text-[12px] font-medium text-muted-foreground transition-colors"
            >
              Not now
            </button>
          </div>
        </div>
      </GlassPopup>
    </div>
  );
}
