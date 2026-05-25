import { useAuth } from '@/contexts/AuthContext';
import { useLocation } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import AuthPage from '@/pages/AuthPage';
import LandingPage from '@/pages/LandingPage';
import AppSkeleton from '@/components/AppSkeleton';

export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <AppSkeleton />;

  if (!user) {
    // Show public landing page on web only (for Google verification + SEO).
    // Native app users go straight to splash/login.
    const isNative = Capacitor.isNativePlatform();
    if (!isNative && location.pathname === '/') return <LandingPage />;
    return <AuthPage />;
  }

  return <>{children}</>;
}
