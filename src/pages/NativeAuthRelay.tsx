import { useEffect, useState } from 'react';
import { lovable } from '@/integrations/lovable/index';
import { supabase } from '@/integrations/supabase/client';
import { Zap } from 'lucide-react';

/**
 * NativeAuthRelay — This page acts as a bridge between the native Capacitor app
 * and Lovable Cloud managed Google OAuth.
 * 
 * Flow:
 * 1. Native app opens this page in the system browser (on published domain)
 * 2. This page auto-triggers Google OAuth via Lovable Cloud managed flow
 * 3. After successful auth, it extracts the session tokens
 * 4. Redirects to com.algo.insight://auth/callback with tokens in the URL
 * 5. Android intercepts the deep link and opens the native app
 * 6. Native app's deep link listener captures tokens and sets session
 */
const NATIVE_SCHEME = 'com.algo.insight';
const CALLBACK_PATH = 'auth/callback';

export default function NativeAuthRelay() {
  const [status, setStatus] = useState<'initiating' | 'waiting' | 'redirecting' | 'error'>('initiating');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const initiateAuth = async () => {
      try {
        setStatus('initiating');

        // First check if we already have a session (OAuth just completed and redirected back)
        const { data: sessionData } = await supabase.auth.getSession();
        
        if (sessionData.session) {
          // We have tokens! Redirect to native app via deep link
          setStatus('redirecting');
          const { access_token, refresh_token } = sessionData.session;
          const deepLink = `${NATIVE_SCHEME}://${CALLBACK_PATH}#access_token=${encodeURIComponent(access_token)}&refresh_token=${encodeURIComponent(refresh_token)}`;
          
          // Small delay so user sees "Redirecting..." message
          setTimeout(() => {
            window.location.href = deepLink;
          }, 500);
          return;
        }

        // No session yet — trigger Google OAuth
        setStatus('waiting');
        const result = await lovable.auth.signInWithOAuth("google", {
          redirect_uri: window.location.origin,
        });

        if (result.error) {
          throw result.error;
        }

        // If redirected, the page will reload after OAuth completes
        // and the session check above will catch it
        if (!result.redirected) {
          // OAuth completed without redirect (tokens returned directly)
          // This means we have the session set already
          const { data: newSession } = await supabase.auth.getSession();
          if (newSession.session) {
            setStatus('redirecting');
            const { access_token, refresh_token } = newSession.session;
            const deepLink = `${NATIVE_SCHEME}://${CALLBACK_PATH}#access_token=${encodeURIComponent(access_token)}&refresh_token=${encodeURIComponent(refresh_token)}`;
            setTimeout(() => {
              window.location.href = deepLink;
            }, 500);
          }
        }
      } catch (e: any) {
        console.error('Native auth relay error:', e);
        setErrorMsg(e.message || 'Authentication failed');
        setStatus('error');
      }
    };

    initiateAuth();
  }, []);

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4 p-6">
      <div className="p-3 rounded-xl bg-primary/20 animate-pulse">
        <Zap className="w-8 h-8 text-primary" />
      </div>
      
      {status === 'initiating' && (
        <p className="text-sm text-muted-foreground animate-pulse">
          Starting Google Sign-In...
        </p>
      )}
      
      {status === 'waiting' && (
        <p className="text-sm text-muted-foreground animate-pulse">
          Completing sign-in...
        </p>
      )}
      
      {status === 'redirecting' && (
        <>
          <p className="text-sm text-foreground font-medium">
            Sign-in successful!
          </p>
          <p className="text-xs text-muted-foreground animate-pulse">
            Returning to Algo Insight app...
          </p>
        </>
      )}
      
      {status === 'error' && (
        <>
          <p className="text-sm text-destructive font-medium">
            Sign-in failed
          </p>
          <p className="text-xs text-muted-foreground">{errorMsg}</p>
          <button 
            onClick={() => window.location.reload()} 
            className="mt-4 px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-medium"
          >
            Try Again
          </button>
        </>
      )}
    </div>
  );
}
