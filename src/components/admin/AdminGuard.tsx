import { useAdminRole, AppRole } from '@/hooks/useAdminRole';
import { useAuth } from '@/contexts/AuthContext';
import AppSkeleton from '@/components/AppSkeleton';
import { ShieldAlert, LogOut, Home } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useNavigate } from 'react-router-dom';

export default function AdminGuard({ children, require }: { children: React.ReactNode; require?: AppRole }) {
  const { isAdmin, has, loading } = useAdminRole();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  if (loading) return <AppSkeleton />;

  if (!isAdmin) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background p-6 text-center">
        <ShieldAlert className="h-12 w-12 text-destructive" />
        <h1 className="text-2xl font-semibold">Admin access required</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          You're signed in as <span className="font-medium text-foreground">{user?.email}</span>, which doesn't have admin privileges.
          Sign out and sign in with an admin account to continue.
        </p>
        <div className="mt-2 flex gap-2">
          <Button
            variant="default"
            onClick={async () => {
              await signOut();
              navigate('/', { replace: true });
            }}
          >
            <LogOut className="mr-2 h-4 w-4" /> Sign out & switch account
          </Button>
          <Button variant="outline" onClick={() => navigate('/', { replace: true })}>
            <Home className="mr-2 h-4 w-4" /> Go home
          </Button>
        </div>
      </div>
    );
  }

  if (require && !has(require)) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center">
        <ShieldAlert className="h-10 w-10 text-destructive" />
        <p className="text-sm text-muted-foreground">You don't have permission for this section.</p>
      </div>
    );
  }
  return <>{children}</>;
}
