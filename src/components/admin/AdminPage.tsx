// Header, refresh button and error box used by every admin page.
import type { ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export function AdminPageHeader({ title, description, children }: { title: string; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1>{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}

export function RefreshButton({ onClick, loading }: { onClick: () => void; loading: boolean }) {
  return (
    <Button onClick={onClick} variant="outline" size="sm" disabled={loading}>
      <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin motion-reduce:animate-none')} /> Refresh
    </Button>
  );
}

export function AdminError({ message, onRetry }: { message: string | null | undefined; onRetry?: () => void }) {
  if (!message) return null;
  return (
    <Card role="alert" className="flex flex-wrap items-center justify-between gap-3 border-destructive/40 p-4 text-sm">
      <span className="flex min-w-0 items-center gap-2 text-destructive"><AlertTriangle className="h-4 w-4 shrink-0" />{message}</span>
      {onRetry && <Button size="sm" variant="outline" onClick={onRetry}>Try again</Button>}
    </Card>
  );
}
