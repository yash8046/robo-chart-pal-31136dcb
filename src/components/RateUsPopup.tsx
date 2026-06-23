import { useEffect, useState } from 'react';
import { Star, Heart } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import GlassPopup, { GlassButton } from '@/components/ui/glass-popup';

// Native Android → open the Play Store listing directly via the market:// deep
// link (falls back to https Play Store URL inside the system browser). Web /
// iOS users continue to the public website where they can leave a review.
const ANDROID_PACKAGE = 'com.algo.insight';
const PLAY_MARKET_URL = `market://details?id=${ANDROID_PACKAGE}`;
const PLAY_WEB_URL = `https://play.google.com/store/apps/details?id=${ANDROID_PACKAGE}`;
const APP_STORE_URL = ''; // TODO: set once iOS app is published
const WEB_URL = 'https://algoinsight.in';
const KEY = 'rateUs:v1';


function markRated() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    localStorage.setItem(KEY, JSON.stringify({ ...s, rated: true }));
  } catch {}
}
function markDismissed() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    localStorage.setItem(KEY, JSON.stringify({ ...s, dismissedCount: (s.dismissedCount || 0) + 1 }));
  } catch {}
}

export default function RateUsPopup() {
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(0);
  const [hover, setHover] = useState(0);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    const handler = () => {
      setRating(0);
      setHover(0);
      setSubmitted(false);
      setOpen(true);
    };
    window.addEventListener('algoinsight:rate-us-show', handler);
    return () => window.removeEventListener('algoinsight:rate-us-show', handler);
  }, []);

  const close = () => {
    if (!submitted) markDismissed();
    setOpen(false);
  };

  const submit = () => {
    if (rating === 0) return;
    markRated();
    setSubmitted(true);
    if (rating >= 4) {
      // Native Android → Play Store app via market:// (App.openUrl, since
      // @capacitor/browser only handles http/https). Fallback to https Play
      // Store in the system browser. iOS → App Store when available. Web →
      // public marketing site.
      const isNative = Capacitor.isNativePlatform();
      const platform = Capacitor.getPlatform();
      const openHttps = async (url: string) => {
        try {
          if (isNative) {
            const { Browser } = await import('@capacitor/browser');
            await Browser.open({ url });
          } else {
            window.open(url, '_blank');
          }
        } catch {
          try { window.open(url, '_blank'); } catch {}
        }
      };
      setTimeout(async () => {
        if (isNative && platform === 'android') {
          // market:// must be opened via the App plugin (system intent),
          // because @capacitor/browser only supports http/https schemes.
          try {
            const { App } = await import('@capacitor/app');
            const res: any = await (App as any).openUrl({ url: PLAY_MARKET_URL });
            if (!res?.completed) {
              await openHttps(PLAY_WEB_URL);
            }
          } catch {
            await openHttps(PLAY_WEB_URL);
          }
        } else if (isNative && platform === 'ios' && APP_STORE_URL) {
          await openHttps(APP_STORE_URL);
        } else {
          await openHttps(WEB_URL);
        }
      }, 600);
    }
    setTimeout(() => setOpen(false), 1600);
  };

  const display = hover || rating;

  return (
    <GlassPopup
      open={open}
      onClose={close}
      centered
      maxWidth={340}
      zIndex={9000}
      showClose={!submitted}
      title={submitted ? (rating >= 4 ? 'Thank you!' : 'We hear you') : 'Enjoying Algo Insight?'}
      subtitle={
        submitted
          ? (rating >= 4 ? (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android' ? 'Opening the Play Store — your support means the world.' : 'Opening algoinsight.in — your support means the world.') : 'Thanks for the honest feedback. We\u2019ll keep improving.')
          : 'Tap to rate — it only takes a second.'
      }
      icon={
        submitted ? (
          <Heart className="w-4 h-4 text-loss" fill="currentColor" />
        ) : (
          <Star className="w-4 h-4" style={{ color: '#FFB800' }} fill="currentColor" />
        )
      }
    >
      {!submitted && (
        <>
          <div className="flex justify-center gap-1.5 py-4">
            {[1, 2, 3, 4, 5].map((n) => {
              const active = n <= display;
              return (
                <button
                  key={n}
                  onMouseEnter={() => setHover(n)}
                  onMouseLeave={() => setHover(0)}
                  onClick={() => setRating(n)}
                  className="p-1 active:scale-90 transition-transform"
                  style={{
                    animation: `starPop 0.4s ${n * 0.08}s cubic-bezier(0.34, 1.56, 0.64, 1) backwards`,
                  }}
                  aria-label={`${n} stars`}
                >
                  <Star
                    className="transition-all duration-200"
                    style={{
                      width: 36,
                      height: 36,
                      color: active ? '#FFB800' : 'hsl(var(--muted-foreground) / 0.35)',
                      fill: active ? '#FFB800' : 'transparent',
                      filter: active ? 'drop-shadow(0 0 8px rgba(255,184,0,0.55))' : 'none',
                      transform: active && n === display ? 'scale(1.15)' : 'scale(1)',
                    }}
                    strokeWidth={1.8}
                  />
                </button>
              );
            })}
          </div>

          <div className="text-center min-h-[18px] mb-3">
            {rating > 0 && (
              <p
                key={rating}
                className="text-[12px] font-semibold animate-fade-in"
                style={{ color: rating >= 4 ? '#FFB800' : 'hsl(var(--muted-foreground))' }}
              >
                {['', 'Could be better', 'Not great', 'It\u2019s okay', 'Love it!', 'Absolutely love it!'][rating]}
              </p>
            )}
          </div>

          <GlassButton variant="primary" disabled={rating === 0} onClick={submit}>
            {rating >= 4 ? (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android' ? 'Rate on Play Store' : 'Rate on Website') : 'Submit'}
          </GlassButton>
          <button
            onClick={close}
            className="w-full mt-2 py-2 text-[11.5px] font-semibold text-muted-foreground/70 active:text-foreground"
          >
            Maybe later
          </button>
        </>
      )}

      {submitted && (
        <div className="flex justify-center gap-1.5 py-2">
          {[1, 2, 3, 4, 5].map((n) => (
            <Star
              key={n}
              style={{
                width: 28,
                height: 28,
                color: n <= rating ? '#FFB800' : 'hsl(var(--muted-foreground) / 0.25)',
                fill: n <= rating ? '#FFB800' : 'transparent',
                filter: n <= rating ? 'drop-shadow(0 0 6px rgba(255,184,0,0.5))' : 'none',
              }}
              strokeWidth={1.8}
            />
          ))}
        </div>
      )}

      <style>{`
        @keyframes starPop {
          0% { opacity: 0; transform: scale(0.3) rotate(-20deg); }
          100% { opacity: 1; transform: scale(1) rotate(0); }
        }
      `}</style>
    </GlassPopup>
  );
}
