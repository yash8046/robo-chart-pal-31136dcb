import { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { useIsMobile } from '@/hooks/use-mobile';
import DesktopSidebar from '@/components/DesktopSidebar';
import { ArrowLeft } from 'lucide-react';

interface DesktopLayoutProps {
  children: ReactNode;
  /** Hide left sidebar (e.g. for detail pages or fullscreen charts) */
  hideSidebar?: boolean;
  /** Hide the desktop floating back button when the child page already has one */
  hideBackButton?: boolean;
}

/**
 * Wraps page content with the desktop left-sidebar navigation.
 * On mobile, renders children directly (no sidebar).
 */
export default function DesktopLayout({ children, hideSidebar, hideBackButton }: DesktopLayoutProps) {
  const isMobile = useIsMobile();
  const navigate = useNavigate();

  if (isMobile) return <>{children}</>;

  return (
    <div className="flex h-[100dvh] overflow-hidden bg-background">
      {!hideSidebar && <DesktopSidebar />}
      {hideSidebar && !hideBackButton && (
        <button
          onClick={() => navigate('/')}
          className="fixed top-4 left-4 z-50 flex items-center gap-2 px-3 py-2 rounded-xl glass-surface hover:bg-card/60 transition-colors text-sm font-medium text-foreground/80"
        >
          <ArrowLeft className="w-4 h-4" />
          Back
        </button>
      )}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {children}
      </div>
    </div>
  );
}
