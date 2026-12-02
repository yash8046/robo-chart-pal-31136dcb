import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Zap } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useCredits } from '@/hooks/useCredits';
import DailyMissionsButton from '@/components/DailyMissionsButton';
import NotificationCenter from '@/components/NotificationCenter';
import AchievementIcon from '@/components/AchievementIcon';
import ProfileSidebar from '@/components/ProfileSidebar';
import BrandLogo from '@/components/BrandLogo';
import BrandWordmark from '@/components/BrandWordmark';
import { getAvatarPreset } from '@/lib/gamificationEngine';
import { getCurrentAvatarPresetId } from '@/lib/currentAvatar';
import { promptAuth } from '@/lib/guestMode';

/** Mobile app header row shared by Stocks and F&O Explore: logo, credits, missions, notifications, profile. */
export default function HomeHeaderBar() {
  const { user, isGuest } = useAuth();
  const { credits } = useCredits();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const isLowCredits = credits !== null && credits <= 4;
  const avatarPreset = getAvatarPreset(getCurrentAvatarPresetId(user));
  const handleProfileClick = () => {
    if (!user || isGuest) {
      promptAuth('Profile', 'Sign in to view your profile, track your progress, and manage settings.');
      return;
    }
    setSidebarOpen(true);
  };
  return (
    <>
      <div className="flex items-center justify-between mb-2.5">
        <div className="flex items-center gap-1.5">
          <BrandLogo className="h-7 w-7 rounded-lg" priority />
          <BrandWordmark className="text-base" />
        </div>
        <div className="flex items-center gap-2">
          <Link data-tour="credits" to="/credits" className={`flex items-center gap-1 px-2.5 py-1.5 rounded-full transition-all ${isLowCredits ? 'bg-warning/10 text-warning' : 'bg-primary/10 text-primary'}`}>
            <Zap className="w-3 h-3" />
            <span className="text-[11px] font-mono font-bold">{credits === null ? '…' : credits}</span>
          </Link>
          <DailyMissionsButton />
          <NotificationCenter />
          <button
            type="button"
            aria-label="Profile"
            onClick={handleProfileClick}
            className="relative flex items-center justify-center w-8 h-8 rounded-full active:scale-95 transition-transform"
            style={{ background: 'hsl(var(--primary) / 0.15)' }}
          >
            <div className={`w-full h-full rounded-full bg-gradient-to-br ${avatarPreset.gradient} flex items-center justify-center`}>
              <AchievementIcon name={avatarPreset.icon} className="w-4 h-4 text-primary" />
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-gain border-2 border-background shadow-[0_0_6px_hsl(142_71%_45%/0.4)]" />
          </button>
        </div>
      </div>
      <ProfileSidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
    </>
  );
}
