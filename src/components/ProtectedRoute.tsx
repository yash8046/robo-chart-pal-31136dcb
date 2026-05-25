import { useAuth } from '@/contexts/AuthContext';
import { Navigate, useLocation } from 'react-router-dom';
import AuthPage from '@/pages/AuthPage';
import LandingPage from '@/pages/LandingPage';
import AppSkeleton from '@/components/AppSkeleton';

export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <AppSkeleton />;

  if (!user) {
    // Public landing page on root so search engines & Google verification
    // can see app info + privacy/terms links without requiring login.
    if (location.pathname === '/') return <LandingPage />;
    return <AuthPage />;
  }

  return <>{children}</>;
}
