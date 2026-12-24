import { useAdminRole, AppRole } from '@/hooks/useAdminRole';
import { useAuth } from '@/contexts/AuthContext';
import AppSkeleton from '@/components/AppSkeleton';
import AuthPage from '@/pages/AuthPage';
import { ShieldAlert, LogOut, Home, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useNavigate, Navigate } from 'react-router-dom';

export default function AdminGuard({ children, require }: { children: React.ReactNode; require?: AppRole | AppRole[] }) {
  const { isAdmin, has, loading, error, retry } = useAdminRole();
  const { user, loading: authLoading, signOut } = useAuth();
  const navigate = useNavigate();

  if (authLoading || loading) return <AppSkeleton />;

  // Not signed in → use the same auth page as the rest of the app
  if (!user) return <AuthPage />;

  if (error) {
    return (
      <div role="alert" className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
        <WifiOff className="h-12 w-12 text-muted-foreground" />
        <h1 className="text-2xl font-semibold">Could not check your access</h1>
        <p className="max-w-md text-sm text-muted-foreground">The server did not answer. Your admin role has not changed.</p>
        <Button onClick={retry}><RefreshCw className="mr-2 h-4 w-4" /> Try again</Button>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
        <ShieldAlert className="h-12 w-12 text-destructive" />
        <h1 className="text-2xl font-semibold">Admin access required</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          You're signed in as <span className="font-medium text-foreground">{user?.email}</span>, which doesn't have admin privileges.
        </p>
        <div className="mt-2 flex gap-2">
          <Button variant="default" onClick={() => navigate('/', { replace: true })}>
            <Home className="mr-2 h-4 w-4" /> Go to app
          </Button>
          <Button
            variant="outline"
            onClick={async () => {
              await signOut();
              navigate('/admin', { replace: true });
            }}
          >
            <LogOut className="mr-2 h-4 w-4" /> Switch account
          </Button>
        </div>
      </div>
    );
  }

  if (require && !has(require)) {
    // Hide the section entirely for roles that lack permission — redirect to
    // the admin dashboard instead of showing a "permission denied" message.
    return <Navigate to="/admin" replace />;
  }
  return <>{children}</>;
}
