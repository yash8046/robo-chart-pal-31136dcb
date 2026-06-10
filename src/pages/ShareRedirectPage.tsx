import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { Smartphone, Download, ExternalLink, ArrowRight } from 'lucide-react';
import { APP_SCHEME, PLAY_STORE_URL } from '@/lib/shareAsset';

/**
 * Amazon-style smart link landing page.
 *
 * /r/stock/:symbol  → tries com.algo.insight://stock/:symbol
 * /r/crypto/:pair   → tries com.algo.insight://crypto/:pair
 *
 * Behaviour:
 *  - If we're inside the installed Capacitor app, navigate directly in-app.
 *  - On Android web, attempt the custom-scheme deep link; if the user
 *    doesn't have the app, the navigation silently fails and we show a
 *    Play Store download CTA + "Continue on web" link.
 *  - On any other platform (iOS not launched, desktop), show the CTA.
 */
export default function ShareRedirectPage() {
  const { kind, id } = useParams<{ kind: 'stock' | 'crypto'; id: string }>();
  const navigate = useNavigate();
  const [attempted, setAttempted] = useState(false);

  const inAppPath = kind === 'crypto' ? `/crypto/${id}` : `/stock/${id}`;
  const isAndroidWeb =
    typeof navigator !== 'undefined' &&
    /android/i.test(navigator.userAgent) &&
    !Capacitor.isNativePlatform();

  // If we're already inside the native app, skip the landing page.
  useEffect(() => {
    if (!kind || !id) return;
    if (Capacitor.isNativePlatform()) {
      navigate(inAppPath, { replace: true });
    }
  }, [kind, id, inAppPath, navigate]);

  // On Android web, try to open the installed app immediately.
  useEffect(() => {
    if (!kind || !id) return;
    if (!isAndroidWeb || attempted) return;
    setAttempted(true);
    const deepLink = `${APP_SCHEME}://${kind}/${id}`;
    // Brief delay so the page renders the fallback UI behind the attempt.
    const t = window.setTimeout(() => {
      try {
        window.location.href = deepLink;
      } catch {
        /* noop */
      }
    }, 100);
    return () => window.clearTimeout(t);
  }, [kind, id, isAndroidWeb, attempted]);

  if (!kind || !id) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-background text-foreground p-6">
        <p className="text-sm text-muted-foreground">Invalid share link.</p>
      </div>
    );
  }

  const prettyId = decodeURIComponent(id);
  const label = kind === 'crypto' ? 'crypto pair' : 'stock';

  return (
    <div className="min-h-[100dvh] bg-background text-foreground flex flex-col">
      <header className="px-5 pt-6 pb-4 safe-area-top">
        <h1 className="text-xl font-bold tracking-tight">Algo Insight</h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          AI-powered paper trading & market insights
        </p>
      </header>

      <main className="flex-1 px-5 py-8 max-w-md w-full mx-auto flex flex-col gap-6">
        <div className="rounded-3xl bg-card/60 border border-border/20 p-6 text-center space-y-3">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center">
            <Smartphone className="w-7 h-7 text-primary" />
          </div>
          <h2 className="text-lg font-bold">
            Open <span className="text-primary">{prettyId}</span>
          </h2>
          <p className="text-xs text-muted-foreground">
            {isAndroidWeb
              ? 'Trying to open this in the Algo Insight app…'
              : `View this ${label} on Algo Insight.`}
          </p>
        </div>

        {isAndroidWeb && (
          <a
            href={`${APP_SCHEME}://${kind}/${id}`}
            className="h-12 rounded-2xl bg-primary text-primary-foreground font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
          >
            <ExternalLink className="w-4 h-4" />
            Open in App
          </a>
        )}

        <a
          href={PLAY_STORE_URL}
          target="_blank"
          rel="noreferrer"
          className="h-12 rounded-2xl bg-gradient-to-r from-emerald-500 to-emerald-600 text-white font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform shadow-lg shadow-emerald-500/20"
        >
          <Download className="w-4 h-4" />
          Get the App on Google Play
        </a>

        <Link
          to={inAppPath}
          replace
          className="h-12 rounded-2xl border border-border/30 bg-card/40 text-foreground font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
        >
          Continue on Web
          <ArrowRight className="w-4 h-4" />
        </Link>

        <p className="text-[10px] text-center text-muted-foreground/70 leading-relaxed pt-2">
          iOS app coming soon. Paper trading only — Algo Insight does not provide
          investment advice.
        </p>
      </main>
    </div>
  );
}
