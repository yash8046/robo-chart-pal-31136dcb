import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Zap } from 'lucide-react';

export default function AuthCallbackPage() {
  const navigate = useNavigate();

  useEffect(() => {
    const handleCallback = async () => {
      // Parse tokens from URL hash (Supabase puts them there)
      const hash = window.location.hash;
      const params = new URLSearchParams(hash.replace('#', ''));
      const accessToken = params.get('access_token');
      const refreshToken = params.get('refresh_token');

      if (accessToken && refreshToken) {
        try {
          await supabase.auth.setSession({
            access_token: accessToken,
            refresh_token: refreshToken,
          });
        } catch (e) {
          console.error('Failed to set session from callback', e);
        }
      }

      // If native auth flow is pending, redirect to relay page to trigger deep link
      if (localStorage.getItem('native_auth_pending') === 'true') {
        localStorage.removeItem('native_auth_pending');
        navigate('/native-auth', { replace: true });
        return;
      }

      // Small delay to let auth state propagate
      setTimeout(() => navigate('/', { replace: true }), 500);
    };

    handleCallback();
  }, [navigate]);

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4">
      <div className="p-3 rounded-xl bg-primary/20 animate-pulse">
        <Zap className="w-8 h-8 text-primary" />
      </div>
      <p className="text-sm text-muted-foreground animate-pulse">Signing you in...</p>
    </div>
  );
}
