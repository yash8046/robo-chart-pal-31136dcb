import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { z } from 'zod';
import { supabase } from '@/integrations/supabase/client';
import { Mail, Lock, User, ArrowRight, UserCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { isNative, nativeGoogleSignIn, nativeAppleSignIn } from '@/lib/capacitorAuth';
import { lovable } from '@/integrations/lovable/index';
import { Browser } from '@capacitor/browser';
import { suppressAdsFor } from '@/lib/adService';
import { useFeatureEnabled } from '@/lib/featureFlags';
import { useAuth } from '@/contexts/AuthContext';
import BrandLogo from '@/components/BrandLogo';
import BrandWordmark from '@/components/BrandWordmark';
import { appleAuthErrorMessage, assertAppleReachable, debugAppleAuth, getAppleAuthRuntime, getNativeBridgeCallbackUrl, getWebAppleCallbackUrl } from '@/lib/appleAuthFlow';
import { usesLocalIosPreferences } from '@/lib/iosPrivacy';

// ReDoS-safe input validation with bounded length caps.
// zod's .email() uses a linear-time matcher; we additionally cap length
// BEFORE validation to keep worst-case cost trivially bounded.
const emailSchema = z.string().trim().min(3).max(254).email('Enter a valid email');
const passwordSchema = z.string().min(6, 'Password must be at least 6 characters').max(128, 'Password too long');
const fullNameSchema = z.string().trim().min(1, 'Name is required').max(50, 'Name too long');

export default function AuthPage() {
  const [isLogin, setIsLogin] = useState(true);
  const [showForgot, setShowForgot] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [appleLoading, setAppleLoading] = useState(false);
  const signupEnabled = useFeatureEnabled('signup_enabled');
  const emailVerificationEnabled = useFeatureEnabled('email_verification_enabled');
  const { enterGuestMode } = useAuth();

  // Explain an automatic sign-out caused by an expired/invalid session.
  useEffect(() => {
    try {
      if (window.localStorage.getItem('session_expired_notice')) {
        window.localStorage.removeItem('session_expired_notice');
        toast.error('Your session expired. Please sign in again.');
      }
    } catch {}
  }, []);

  useEffect(() => {
    const handleNativeAuthError = (event: Event) => {
      const message = (event as CustomEvent<{ message?: string }>).detail?.message;
      setAppleLoading(false);
      toast.error(appleAuthErrorMessage(message));
    };
    const handleNativeAuthSuccess = () => setAppleLoading(false);
    window.addEventListener('algo:auth-error', handleNativeAuthError);
    window.addEventListener('algo:auth-success', handleNativeAuthSuccess);
    return () => {
      window.removeEventListener('algo:auth-error', handleNativeAuthError);
      window.removeEventListener('algo:auth-success', handleNativeAuthSuccess);
    };
  }, []);

  const handleContinueAsGuest = () => {
    enterGuestMode();
    try {
      window.location.hash = '#/';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    } catch {}
  };


  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = emailSchema.safeParse(forgotEmail);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Invalid email');
      return;
    }
    setForgotLoading(true);
    try {
      // Algo Insight reset email, delivered through Resend (not the default account email).
      const { data, error } = await supabase.functions.invoke('request-password-reset', { body: { email: parsed.data } });
      if (error) {
        let msg = 'Failed to send reset link';
        try { msg = (await (error as any).context?.json?.())?.message || msg; } catch { /* ignore */ }
        throw new Error(msg);
      }
      toast.success(data?.message || 'If an account exists for this email, a reset link is on its way.');
      setShowForgot(false);
      setForgotEmail('');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to send reset link');
    } finally {
      setForgotLoading(false);
    }
  };


  // No redirect completion needed — Lovable Cloud managed OAuth handles it automatically.

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    // Suppress ads for 60s during Google account picker flow (app goes to bg and back)
    suppressAdsFor(60_000);
    try {
      if (isNative()) {
        // Native: uses Capacitor Google Auth plugin (native account selector)
        const { error } = await nativeGoogleSignIn();
        if (error) throw error;
        toast.success('Signed in with Google!');
      } else {
        const result = await lovable.auth.signInWithOAuth("google", {
          redirect_uri: window.location.origin,
          extraParams: { prompt: 'select_account' },
        });
        if (result.error) throw result.error;
        if (!result.redirected) {
          toast.success('Signed in with Google!');
        }
      }
    } catch (error: any) {
      const msg = error?.message || 'Google sign-in failed';
      if (/cancelled|cancel/i.test(msg)) {
        // User cancelled — no toast needed
      } else if (/network/i.test(msg)) {
        toast.error('Network error. Please check your connection and try again.');
      } else if (/no google account/i.test(msg)) {
        toast.error('No Google account found. Please add one in your device Settings.');
      } else if (/play.?services/i.test(msg)) {
        toast.error('Please update Google services on your device and try again.');
      } else if (/not available|not.?supported|unavailable/i.test(msg)) {
        toast.error('Google Sign-In is not available on this device. Please use email/password.');
      } else {
        toast.error(msg);
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleAppleSignIn = async () => {
    setAppleLoading(true);
    suppressAdsFor(60_000);
    let waitingForAndroidCallback = false;
    try {
      const runtime = getAppleAuthRuntime();
      debugAppleAuth('OAuth initiated', { platform: runtime });
      if (runtime === 'ios-native') {
        const { error } = await nativeAppleSignIn();
        if (error) throw error;
        toast.success('Signed in with Apple!');
      } else if (runtime === 'android-native') {
        // Android uses the project's configured Apple Services ID through the
        // backend, then returns to THIS installed app.
        //
        // The custom scheme is not used as `redirectTo`: unless the scheme is in
        // the backend redirect allow-list the backend falls back to the Site URL
        // and sign-in finishes on the website. The https callback page is always
        // allow-listed and immediately forwards the tokens to
        // com.algo.insight://auth/callback, which the manifest intent-filter
        // hands to this app — the identical route Google sign-in already uses.
        // PKCE: only a one-time code returns via the deep link; the verifier
        // never leaves this device (see androidApplePkce.ts).
        const { startAndroidApplePkce } = await import('@/lib/androidApplePkce');
        const data = { url: await startAndroidApplePkce() };
        waitingForAndroidCallback = true;
        // If the user closes the sign-in tab without finishing, release the
        // button instead of leaving it stuck on "Signing in...".
        const finished = await Browser.addListener('browserFinished', () => {
          void finished.remove();
          window.setTimeout(async () => {
            const { data: current } = await supabase.auth.getSession();
            if (!current.session) setAppleLoading(false);
          }, 1500);
        });
        await Browser.open({ url: data.url, presentationStyle: 'popover' });
      } else {
        // Every browser, including Safari on iPhone/iPad, uses standard hosted
        // OAuth. The backend keeps the Apple Services ID and secret private and
        // redirects the browser to appleid.apple.com.
        const callbackUrl = getWebAppleCallbackUrl();
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider: 'apple',
          options: {
            redirectTo: callbackUrl,
            skipBrowserRedirect: true,
          },
        });
        if (error) throw error;
        await assertAppleReachable(data.url);
        debugAppleAuth('browser redirect requested', {
          callbackOrigin: new URL(callbackUrl).origin,
          providerUrlAvailable: Boolean(data.url),
        });
        window.location.assign(data.url);
      }
    } catch (error: any) {
      toast.error(appleAuthErrorMessage(error));
    } finally {
      if (!waitingForAndroidCallback) setAppleLoading(false);
    }
  };


  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    // Validate with bounded-length, linear-time schemas before any network call.
    const emailParsed = emailSchema.safeParse(email);
    if (!emailParsed.success) {
      toast.error(emailParsed.error.issues[0]?.message || 'Invalid email');
      return;
    }
    const passwordParsed = passwordSchema.safeParse(password);
    if (!passwordParsed.success) {
      toast.error(passwordParsed.error.issues[0]?.message || 'Invalid password');
      return;
    }
    let safeFullName = '';
    if (!isLogin && !usesLocalIosPreferences()) {
      const nameParsed = fullNameSchema.safeParse(fullName);
      if (!nameParsed.success) {
        toast.error(nameParsed.error.issues[0]?.message || 'Invalid name');
        return;
      }
      safeFullName = nameParsed.data;
    }

    setLoading(true);
    try {
      if (isLogin) {
        const { error } = await supabase.auth.signInWithPassword({
          email: emailParsed.data,
          password: passwordParsed.data,
        });
        if (error) throw error;
        toast.success('Welcome back!');
      } else {
        if (!signupEnabled) {
          toast.error('New signups are temporarily disabled.');
          return;
        }
        // Custom verification: account + one-time link created server-side,
        // email delivered through Resend (never the default sender).
        const { data, error } = await supabase.functions.invoke('request-signup', {
          body: { email: emailParsed.data, password: passwordParsed.data, ...(usesLocalIosPreferences() ? {} : { full_name: safeFullName }) },
        });
        if (error) {
          let msg = error.message;
          try { msg = JSON.parse(await (error as any).context.text()).message || msg; } catch {}
          throw new Error(msg);
        }
        if (data?.error) throw new Error(data.message || 'Sign up failed');
        if (emailVerificationEnabled) {
          toast.success('Check your inbox to verify your email!');
        } else {
          toast.success('Account created!');
        }
      }
    } catch (error: any) {
      toast.error(error.message);
    } finally {
      setLoading(false);
    }
  };

  if (showForgot) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="w-full max-w-md">
          <div className="flex items-center justify-center gap-2 mb-8">
            <BrandLogo className="h-11 w-11 rounded-xl" priority />
            <BrandWordmark className="text-2xl" />
          </div>
          <div className="bg-card border border-border rounded-xl p-8">
            <h2 className="text-xl font-bold text-foreground text-center mb-1">Reset Password</h2>
            <p className="text-sm text-muted-foreground text-center mb-6">
              Enter your email and we'll send you a reset link.
            </p>
            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <input aria-label="Email"
                  type="email"
                  placeholder="Email"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 bg-secondary border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
                  required
                  autoFocus
                  maxLength={254}
                />
              </div>
              <button type="submit" disabled={forgotLoading}
                className="w-full py-2.5 bg-primary text-primary-foreground font-semibold rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center justify-center gap-2 text-sm">
                {forgotLoading ? 'Sending...' : (<>Send Reset Link <ArrowRight className="w-4 h-4" /></>)}
              </button>
            </form>
            <div className="mt-6 text-center">
              <button onClick={() => { setShowForgot(false); setForgotEmail(''); }}
                className="text-sm text-muted-foreground hover:text-primary transition-colors">
                ← Back to sign in
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="flex items-center justify-center gap-2 mb-8">
          <BrandLogo className="h-11 w-11 rounded-xl" priority />
          <BrandWordmark className="text-2xl" />
        </div>

        <div className="bg-card border border-border rounded-xl p-8">
          <h2 className="text-xl font-bold text-foreground text-center mb-1">
            {isLogin ? 'Welcome Back' : 'Create Account'}
          </h2>
          <p className="text-sm text-muted-foreground text-center mb-6">
            {isLogin ? 'Sign in to access your portfolio' : 'Start paper trading with ₹1,00,00,000'}
          </p>

          <>

              <button onClick={handleGoogleSignIn} disabled={googleLoading}
                className="w-full py-2.5 bg-secondary border border-border font-medium rounded-lg hover:bg-accent transition-colors disabled:opacity-50 flex items-center justify-center gap-3 text-sm text-foreground mb-4">
                <svg className="w-4 h-4" viewBox="0 0 24 24">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
                {googleLoading ? 'Signing in...' : 'Continue with Google'}
              </button>

              <button onClick={handleAppleSignIn} disabled={appleLoading}
                className="w-full py-2.5 bg-secondary border border-border font-medium rounded-lg hover:bg-accent transition-colors disabled:opacity-50 flex items-center justify-center gap-3 text-sm text-foreground mb-4">
                <svg className="w-4 h-4 shrink-0 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.79 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.53 4.1M12.03 7.25C11.88 5.02 13.69 3.18 15.77 3c.29 2.58-2.34 4.5-3.74 4.25Z" />
                </svg>
                {appleLoading ? 'Signing in...' : 'Continue with Apple'}
              </button>



              <div className="relative mb-4">
                <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-border" /></div>
                <div className="relative flex justify-center text-xs"><span className="px-2 bg-card text-muted-foreground">or</span></div>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
            {!isLogin && signupEnabled && !usesLocalIosPreferences() && (
                  <div className="relative">
                    <User className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <input aria-label="Full name" type="text" placeholder="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)}
                      className="w-full pl-10 pr-4 py-2.5 bg-secondary border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50" required maxLength={50} />
                  </div>
                )}
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <input aria-label="Email" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 bg-secondary border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50" required maxLength={254} />
                </div>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <input aria-label="Password" type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)}
                    className="w-full pl-10 pr-4 py-2.5 bg-secondary border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50" required minLength={6} maxLength={128} />
                </div>
                <button type="submit" disabled={loading || (!isLogin && !signupEnabled)}
                  className="w-full py-2.5 bg-primary text-primary-foreground font-semibold rounded-lg hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center justify-center gap-2 text-sm">
                  {loading ? 'Please wait...' : (<>{isLogin ? 'Sign In' : signupEnabled ? 'Create Account' : 'Signups Disabled'}<ArrowRight className="w-4 h-4" /></>)}
                </button>
              </form>
            </>

          {isLogin && (
            <div className="mt-4 text-center">
              <button onClick={() => setShowForgot(true)}
                className="text-xs text-muted-foreground hover:text-primary transition-colors">
                Forgot your password?
              </button>
            </div>
          )}

          <div className="mt-4 text-center">
            <button onClick={() => setIsLogin(!isLogin)}
              disabled={isLogin && !signupEnabled}
              className="text-sm text-muted-foreground hover:text-primary transition-colors">
              {isLogin ? (signupEnabled ? "Don't have an account? Sign up" : 'New signups are disabled') : 'Already have an account? Sign in'}
            </button>
          </div>
        </div>

        <button
          onClick={handleContinueAsGuest}
          className="mt-4 w-full py-2.5 bg-secondary/60 border border-border rounded-lg text-sm text-foreground hover:bg-accent transition-colors flex items-center justify-center gap-2"
        >
          <UserCircle2 className="w-4 h-4" />
          Continue as guest
        </button>
        <p className="text-[11px] text-muted-foreground text-center mt-4">
          <Link to="/privacy" className="hover:text-primary underline-offset-2 hover:underline">Privacy Policy</Link>
          <span className="mx-2">·</span>
          <Link to="/terms" className="hover:text-primary underline-offset-2 hover:underline">Terms of Service</Link>
          <Link to="/disclaimer" className="ml-4 hover:text-primary underline-offset-2 hover:underline">Disclaimer</Link>
        </p>
      </div>
    </div>
  );
}
