import { useAuth } from '@/contexts/AuthContext';
import AuthPage from '@/pages/AuthPage';
import AppSkeleton from '@/components/AppSkeleton';

export default function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();

  if (loading) return <AppSkeleton />;
  if (!user) return <AuthPage />;

  return <>{children}</>;
}
