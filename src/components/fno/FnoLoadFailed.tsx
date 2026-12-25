import { Button } from '@/components/ui/button';
import { FnoRequestError } from '@/lib/fno/api';
import { promptAuth } from '@/lib/guestMode';

/** In place of positions or orders that did not load. For a guest that is no failure: an account is needed. */
export default function FnoLoadFailed({ what, error, onRetry }: { what: string; error: Error; onRetry: () => void }) {
  const signedOut = error instanceof FnoRequestError && error.code === 'unauthorized';
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center text-sm">
      <p className="text-muted-foreground">
        {signedOut
          ? `Sign in to practise futures and options with virtual money. Your ${what} are kept in your account.`
          : `Your ${what} could not be loaded. ${error.message}`}
      </p>
      {signedOut
        ? <Button className="min-h-11 rounded-full px-6" onClick={() => promptAuth('F&O practice', 'Sign in to practise futures and options with virtual money.')}>Sign in</Button>
        : <Button variant="outline" className="min-h-11 rounded-full px-6" onClick={onRetry}>Try again</Button>}
    </div>
  );
}
