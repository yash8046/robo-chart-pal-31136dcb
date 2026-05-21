import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Zap } from 'lucide-react';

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
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        let accessToken = hashParams.get('access_token');
        let refreshToken = hashParams.get('refresh_token');

        if (accessToken && refreshToken) {
          await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
        } else {
          const { data, error } = await supabase.auth.getSession();
          if (error) throw error;
          accessToken = data.session?.access_token ?? null;
          refreshToken = data.session?.refresh_token ?? null;
        }

        if (!accessToken || !refreshToken) {
          throw new Error('No authentication session was returned.');
        }

        // Fire-and-forget welcome email (idempotency key prevents duplicates).
        try {
          const { data: userData } = await supabase.auth.getUser();
          const user = userData?.user;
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

        window.location.replace('/#/');
      } catch (e: any) {
        console.error('Failed to complete auth callback', e);
        setErrorMsg(e.message || 'Authentication failed');
        setStatus('error');
      }
    };

    handleCallback();
  }, [isNativeBridge]);

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4">
      <div className="p-3 rounded-xl bg-primary/20 animate-pulse">
        <Zap className="w-8 h-8 text-primary" />
      </div>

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
