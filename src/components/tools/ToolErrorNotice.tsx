import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { promptAuth } from '@/lib/guestMode';

/** Failed-tool banner: guests get a way to sign in, everyone else a retry. */
export default function ToolErrorNotice({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { user } = useAuth();
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning">
      <span>{message}</span>
      <Button variant="outline" size="sm" className="min-h-11" onClick={user ? onRetry : () => promptAuth()}>{user ? 'Retry' : 'Sign in'}</Button>
    </div>
  );
}
