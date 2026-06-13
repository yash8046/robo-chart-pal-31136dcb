import { ReactNode } from 'react';
import { Search, Bell } from 'lucide-react';

/**
 * Consistent “phone frame” shell that wraps every mock screen so the tutorial
 * looks like a real device walkthrough independent of the actual app chrome.
 */
export function TutorialScreen({
  title,
  children,
  bottomBar,
}: {
  title: string;
  children: ReactNode;
  bottomBar?: ReactNode;
}) {
  return (
    <div className="flex h-full w-full flex-col bg-background">
      {/* Mock top bar */}
      <div className="flex items-center justify-between border-b border-border/60 px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="h-7 w-7 rounded-lg bg-gradient-to-br from-primary to-primary/60" />
          <div className="text-sm font-semibold">{title}</div>
        </div>
        <div className="flex items-center gap-3 text-muted-foreground">
          <Search size={16} />
          <Bell size={16} />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3">{children}</div>

      {bottomBar && (
        <div className="border-t border-border/60 bg-card/60 px-3 py-2">{bottomBar}</div>
      )}
    </div>
  );
}
