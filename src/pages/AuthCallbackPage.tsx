import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import BrandLogo from '@/components/BrandLogo';
import { appleAuthErrorMessage, completeOAuthCallback, debugAppleAuth } from '@/lib/appleAuthFlow';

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
          const tokens = `access_token=${encodeURIComponent(accessToken)}&refresh_token=${encodeURIComponent(refreshToken)}`;
          // Chrome / Custom Tabs on Android silently ignore a script-initiated
          // jump to a bare custom scheme once the page finished async work, so
          // the user was left on the website. An Android `intent://` URL bound
          // to the app package is honoured, and the visible button below gives
          // a user-gesture fallback. Tokens go in the query because the
          // fragment is reserved for the Intent parameters.
          const isAndroid = /android/i.test(navigator.userAgent);
          const deepLink = isAndroid
            ? `intent://auth/callback?${tokens}#Intent;scheme=com.algo.insight;package=com.algo.insight;end`
            : `com.algo.insight://auth/callback#${tokens}`;
          debugAppleAuth('deep link handoff', { isAndroid });
          setAppLink(deepLink);
          window.location.replace(deepLink);
          return;
        }

        debugAppleAuth('final navigation', { destination: 'web-app' });
        window.location.replace('/#/');
      } catch (e: any) {
        const message = appleAuthErrorMessage(e);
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
        </>
      )}
    </div>
  );
}
