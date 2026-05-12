import { useState } from 'react';
import { useAdminRole, AppRole } from '@/hooks/useAdminRole';
import { useAuth } from '@/contexts/AuthContext';
import AppSkeleton from '@/components/AppSkeleton';
import { supabase } from '@/integrations/supabase/client';
import { ShieldAlert, LogOut, Home, Lock, Mail, ArrowRight, Shield } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

function AdminLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      toast.success('Admin login successful');
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm rounded-xl border border-border bg-card p-6 shadow-lg">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <div className="rounded-lg bg-primary/15 p-3">
            <Shield className="h-7 w-7 text-primary" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-foreground">Admin Login</h1>
            <p className="mt-1 text-sm text-muted-foreground">Sign in with your admin email and password.</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Admin email"
              className="w-full rounded-lg border border-border bg-secondary py-2.5 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
              required
            />
          </div>
          <div className="relative">
            <Lock className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              className="w-full rounded-lg border border-border bg-secondary py-2.5 pl-10 pr-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50"
              required
            />
          </div>
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? 'Signing in...' : <>Sign in <ArrowRight className="ml-2 h-4 w-4" /></>}
          </Button>
        </form>
      </div>
    </div>
  );
}

export default function AdminGuard({ children, require }: { children: React.ReactNode; require?: AppRole }) {
  const { isAdmin, has, loading } = useAdminRole();
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  if (loading) return <AppSkeleton />;

  if (!user) return <AdminLogin />;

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
              navigate('/admin', { replace: true });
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
