import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import BrandLogo from '@/components/BrandLogo';
import { appleAuthErrorMessage, completeOAuthCallback, debugAppleAuth } from '@/lib/appleAuthFlow';

export default function AuthCallbackPage() {
  const [status, setStatus] = useState<'processing' | 'redirecting' | 'error'>('processing');
  const [errorMsg, setErrorMsg] = useState('');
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
          const deepLink = `com.algo.insight://auth/callback#access_token=${encodeURIComponent(accessToken)}&refresh_token=${encodeURIComponent(refreshToken)}`;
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
