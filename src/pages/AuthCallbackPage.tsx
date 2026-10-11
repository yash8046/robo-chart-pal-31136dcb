import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import BrandLogo from '@/components/BrandLogo';
import { appleAuthErrorMessage, buildNativeAppLink, clearBrowserBridgeSession, completeOAuthCallback, debugAppleAuth, readOAuthParams } from '@/lib/appleAuthFlow';

export default function AuthCallbackPage() {
  const [status, setStatus] = useState<'processing' | 'redirecting' | 'error'>('processing');
  const [errorMsg, setErrorMsg] = useState('');
  const [appLink, setAppLink] = useState('');
  const isNativeBridge = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('native') === '1';
  }, []);

  useEffect(() => {
    const handleCallback = async () => {
      // Android Apple PKCE handoff: forward ONLY the one-time code to the app.
      // The verifier lives in the app, so this page cannot (and must not)
      // exchange it, and no tokens ever appear in the deep link.
      const early = readOAuthParams();
      if (isNativeBridge && early.code && !early.accessToken && !early.error) {
        const isAndroid = /android/i.test(navigator.userAgent);
        const deepLink = buildNativeAppLink({ code: early.code }, isAndroid);
        setStatus('redirecting');
        setAppLink(deepLink);
        window.location.replace(deepLink);
        return;
      }
      try {
        const session = await completeOAuthCallback();
        const accessToken = session.access_token;
        const refreshToken = session.refresh_token;

        // Fire-and-forget welcome email (idempotency key prevents duplicates).
        try {
          const user = session.user;
          if (user?.id && user?.email) {
            const name = (user.user_metadata?.full_name || '').toString().split(' ')[0] || undefined;
            supabase.functions.invoke('send-transactional-email', {
              body: {
                templateName: 'welcome',
                recipientEmail: user.email,
                idempotencyKey: `welcome-${user.id}`,
                templateData: name ? { name } : {},
              },
            }).catch((e) => console.warn('welcome email enqueue failed', e));
          }
        } catch (e) {
          console.warn('welcome email skipped', e);
        }

        if (isNativeBridge) {
          setStatus('redirecting');
          const isAndroid = /android/i.test(navigator.userAgent);
          const deepLink = buildNativeAppLink({ accessToken, refreshToken }, isAndroid);
          // The installed app owns this session from here on. Drop the browser
          // copy (without revoking it) so this tab can never refresh — and
          // thereby rotate — the refresh token the app is about to use.
          clearBrowserBridgeSession();
          debugAppleAuth('deep link handoff', { isAndroid });
          setAppLink(deepLink);
          window.location.replace(deepLink);
          return;
        }

        debugAppleAuth('final navigation', { destination: 'web-app' });
        window.location.replace('/#/');
      } catch (e: any) {
        const message = appleAuthErrorMessage(e);
        if (isNativeBridge) {
          // Cancelled / failed sign-in: hand the error back to the installed
          // app so it returns to its login screen instead of stranding the
          // user on the website.
          const isAndroid = /android/i.test(navigator.userAgent);
          const raw = readOAuthParams().error || message;
          const deepLink = buildNativeAppLink({ error: raw }, isAndroid);
          setAppLink(deepLink);
          setErrorMsg(message);
          setStatus('error');
          window.location.replace(deepLink);
          return;
        }
        if (import.meta.env.DEV) console.error('[AppleAuth] callback failed', { message });
        setErrorMsg(message);
        setStatus('error');
      }
    };

    handleCallback();
  }, [isNativeBridge]);

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4">
      <BrandLogo className="h-14 w-14 rounded-xl animate-pulse" priority />

      {status === 'processing' && (
        <p className="text-sm text-muted-foreground animate-pulse">
          Signing you in...
        </p>
      )}

      {status === 'redirecting' && (
        <>
          <p className="text-sm text-foreground font-medium">Sign-in successful!</p>
          <p className="text-xs text-muted-foreground animate-pulse">
            Returning to Algo Insight app...
          </p>
          {appLink && (
            <a href={appLink} className="mt-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium">
              Open Algo Insight app
            </a>
          )}
        </>
      )}

      {status === 'error' && (
        <>
          <p className="text-sm text-destructive font-medium">Sign-in failed</p>
          <p className="text-xs text-muted-foreground text-center max-w-xs">{errorMsg}</p>
          {appLink && (
            <a href={appLink} className="mt-2 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium">
              Back to Algo Insight app
            </a>
          )}
        </>
      )}
    </div>
  );
}
