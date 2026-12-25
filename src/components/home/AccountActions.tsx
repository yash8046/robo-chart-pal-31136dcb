import { Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { Zap } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useCredits } from '@/hooks/useCredits';
import NotificationCenter from '@/components/NotificationCenter';
import AchievementIcon from '@/components/AchievementIcon';
import { getAvatarPreset } from '@/lib/gamificationEngine';
import { getCurrentAvatarPresetId } from '@/lib/currentAvatar';
import { promptAuth } from '@/lib/guestMode';
import { lazyWithRetry } from '@/lib/lazyWithRetry';

const loadProfile = () => import('@/components/ProfileSidebar');
const ProfileSidebar = lazyWithRetry(loadProfile);

/** Credits, notifications and profile: the right side of every app header. `large` is the desktop size. */
export default function AccountActions({ large = false }: { large?: boolean }) {
  const { user, isGuest } = useAuth();
  const { credits } = useCredits();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarUsed, setSidebarUsed] = useState(false);
  const signedIn = !!user && !isGuest;
  // A guest has no credits; the dots are only for an account whose balance is still loading.
  const shown = credits ?? (signedIn ? '…' : 0);
  const low = credits !== null && credits <= 4;
  const avatar = getAvatarPreset(getCurrentAvatarPresetId(user));
  return (
    <>
      <div className={`flex items-center flex-shrink-0 ${large ? 'gap-3' : 'gap-2'}`}>
        <Link
          data-tour="credits"
          to="/credits"
          aria-label={`Credits: ${shown === '…' ? 'loading' : shown}`}
          className={`flex items-center rounded-full transition-all ${large ? 'gap-1.5 px-3 py-2' : 'gap-1 px-2.5 py-1.5'} ${low ? 'bg-warning/10 text-warning' : 'bg-primary/10 text-primary'}`}
        >
          <Zap className={large ? 'w-3.5 h-3.5' : 'w-3 h-3'} />
          <span className={`font-mono font-bold ${large ? 'text-xs' : 'text-[11px]'}`}>{shown}</span>
        </Link>
        <NotificationCenter />
        <button
          type="button"
          aria-label="Profile and menu"
          onPointerDown={() => { if (signedIn) void loadProfile().catch(() => {}); }}
          onClick={() => signedIn
            ? (setSidebarUsed(true), setSidebarOpen(true))
            : promptAuth('Profile', 'Sign in to view your profile, track your progress, and manage settings.')}
          className={`relative flex items-center justify-center rounded-full active:scale-95 transition-transform ${large ? 'w-9 h-9' : 'w-8 h-8'}`}
          style={{ background: 'hsl(var(--primary) / 0.15)' }}
        >
          <div className={`w-full h-full rounded-full bg-gradient-to-br ${avatar.gradient} flex items-center justify-center`}>
            <AchievementIcon name={avatar.icon} className="w-4 h-4 text-primary" />
          </div>
          <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-gain border-2 border-background shadow-[0_0_6px_hsl(142_71%_45%/0.4)]" />
        </button>
      </div>
      {sidebarUsed && <Suspense fallback={null}><ProfileSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} /></Suspense>}
    </>
  );
}
