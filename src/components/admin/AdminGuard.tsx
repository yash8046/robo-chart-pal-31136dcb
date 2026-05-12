import { Navigate } from 'react-router-dom';
import { useAdminRole, AppRole } from '@/hooks/useAdminRole';
import AppSkeleton from '@/components/AppSkeleton';
import { ShieldAlert } from 'lucide-react';

export default function AdminGuard({ children, require }: { children: React.ReactNode; require?: AppRole }) {
  const { isAdmin, has, loading } = useAdminRole();
  if (loading) return <AppSkeleton />;
  if (!isAdmin) return <Navigate to="/" replace />;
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
