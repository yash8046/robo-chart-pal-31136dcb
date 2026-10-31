import { Link } from 'react-router-dom';
import { GitBranch } from 'lucide-react';
import DesktopLayout from '@/components/DesktopLayout';
import { Button } from '@/components/ui/button';

/** Shown on F&O routes while the admin has the F&O section switched off. */
export default function FnoDisabled() {
  return (
    <DesktopLayout>
      <main className="flex min-h-[100dvh] flex-col items-center justify-center gap-3 bg-background p-6 text-center safe-area-top">
        <div className="glass-card grid h-14 w-14 place-items-center rounded-2xl text-primary"><GitBranch /></div>
        <h1 className="text-lg font-semibold">F&O is unavailable right now</h1>
        <p className="max-w-sm text-sm text-muted-foreground">Futures & Options practice is temporarily turned off. Your positions and history are kept safely.</p>
        <Button asChild className="btn-gradient-primary min-h-11 rounded-full px-6"><Link to="/">Back to home</Link></Button>
      </main>
    </DesktopLayout>
  );
}
