import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import BrandLogo from '@/components/BrandLogo';
import BrandWordmark from '@/components/BrandWordmark';

/** Handles our own verification links: #/verify-email?token_hash=...&type=signup|magiclink */
export default function VerifyEmailPage() {
  const navigate = useNavigate();
  const [state, setState] = useState<'checking' | 'ok' | 'error'>('checking');

  useEffect(() => {
    const hash = window.location.hash;
    const query = new URLSearchParams(hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '');
    const tokenHash = query.get('token_hash');
    const type = query.get('type') === 'magiclink' ? 'magiclink' : 'signup';
    if (!tokenHash) { setState('error'); return; }
    supabase.auth.verifyOtp({ token_hash: tokenHash, type }).then(({ error }) => {
      window.history.replaceState(null, '', `${window.location.pathname}#/verify-email`);
      setState(error ? 'error' : 'ok');
      if (!error) setTimeout(() => navigate('/'), 1500);
    });
  }, [navigate]);

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-card border border-border rounded-xl p-8 text-center space-y-4">
        <div className="flex items-center justify-center gap-2">
          <BrandLogo className="h-11 w-11 rounded-xl" priority />
          <BrandWordmark className="text-2xl" />
        </div>
        {state === 'checking' && <p className="text-sm text-muted-foreground">Verifying your email…</p>}
        {state === 'ok' && <p className="text-sm text-foreground">Email verified! Taking you to the app…</p>}
        {state === 'error' && (
          <>
            <p className="text-sm text-foreground">This link is invalid, expired or already used. Sign in, or sign up again to get a new link.</p>
            <button onClick={() => navigate('/auth')} className="w-full h-11 rounded-lg bg-primary text-primary-foreground text-sm font-semibold">
              Back to sign in
            </button>
          </>
        )}
      </div>
    </div>
  );
}
