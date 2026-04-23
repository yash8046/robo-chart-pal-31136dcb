import { ReactNode } from 'react';
import { useIsMobile } from '@/hooks/use-mobile';
import DesktopSidebar from '@/components/DesktopSidebar';

interface DesktopLayoutProps {
  children: ReactNode;
  /** Hide left sidebar (e.g. for detail pages or fullscreen charts) */
  hideSidebar?: boolean;
}

/**
 * Wraps page content with the desktop left-sidebar navigation.
 * On mobile, renders children directly (no sidebar).
 */
export default function DesktopLayout({ children, hideSidebar }: DesktopLayoutProps) {
  const isMobile = useIsMobile();

  if (isMobile) return <>{children}</>;

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-background">
      {!hideSidebar && <DesktopSidebar />}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {children}
      </div>
    </div>
  );
}
