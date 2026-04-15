import { useEffect, useState } from 'react';
import { lovable } from '@/integrations/lovable/index';
import { Zap } from 'lucide-react';

/**
 * NativeAuthRelay — This page acts as a bridge between the native Capacitor app
 * and Lovable Cloud managed Google OAuth.
 * 
 * Flow:
 * 1. Native app opens this page in the system browser (on published domain)
 * 2. This page auto-triggers Google OAuth via Lovable Cloud managed flow
 * 3. OAuth returns to the hosted /auth/callback page
 * 4. Callback page redirects to com.algo.insight://auth/callback with tokens in the URL
 * 5. Android intercepts the deep link and opens the native app
 * 6. Native app's deep link listener captures tokens and sets session
 */
export default function NativeAuthRelay() {
  const [status, setStatus] = useState<'initiating' | 'waiting' | 'error'>('initiating');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const initiateAuth = async () => {
      try {
        setStatus('initiating');

        setStatus('waiting');
        const result = await lovable.auth.signInWithOAuth("google", {
          redirect_uri: `${window.location.origin}/auth/callback?native=1`,
        });

        if (result.error) {
          throw result.error;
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
