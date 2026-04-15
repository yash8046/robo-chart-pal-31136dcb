import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import AuthPage from '@/pages/AuthPage';
import AppSkeleton from '@/components/AppSkeleton';

export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    if (loading) return;
    // If native auth flow completed and redirected to root, bounce to relay page
    if (localStorage.getItem('native_auth_pending') === 'true' && user) {
      localStorage.removeItem('native_auth_pending');
      navigate('/native-auth', { replace: true });
      return;
    }
    setChecking(false);
  }, [loading, user, navigate]);

  if (loading || checking) return <AppSkeleton />;
  if (!user) return <AuthPage />;

  return <>{children}</>;
}
