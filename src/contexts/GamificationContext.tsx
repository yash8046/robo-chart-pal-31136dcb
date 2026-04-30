import { createContext, useContext, type ReactNode } from 'react';
import { useGamification, type CelebrationEvent, type GamificationState, type XPGainEvent } from '@/hooks/useGamification';
import { useAchievementMigration } from '@/hooks/useAchievementMigration';
import CelebrationModal from '@/components/CelebrationModal';
import XPFloatingToast from '@/components/XPFloatingToast';
import type { XPAction } from '@/lib/gamificationEngine';
import type { TrackingKey } from '@/lib/userLocalStorage';
import type { StreakState } from '@/hooks/useStreak';
import type { DailyMission } from '@/hooks/useDailyMissions';

interface GamificationContextType extends GamificationState {
  loading: boolean;
  trackingVersion: number;
  celebration: CelebrationEvent | null;
  xpGainEvent: XPGainEvent | null;
  streak: StreakState;
  missions: DailyMission[];
  awardXP: (action: XPAction) => Promise<void>;
  unlockAchievement: (id: string) => Promise<void>;
  dismissCelebration: () => void;
  dismissXPGain: () => void;
  allAchievements: typeof import('@/lib/gamificationEngine').ACHIEVEMENTS;
  refetchMissions: () => Promise<void>;
  trackFeatureUse: (key: TrackingKey) => Promise<number>;
}

const GamificationContext = createContext<GamificationContextType | null>(null);

export function GamificationProvider({ children }: { children: ReactNode }) {
  const gamification = useGamification();
  useAchievementMigration(gamification);

  return (
    <GamificationContext.Provider value={gamification}>
      {children}
      <CelebrationModal event={gamification.celebration} onDismiss={gamification.dismissCelebration} />
      <XPFloatingToast event={gamification.xpGainEvent} onDismiss={gamification.dismissXPGain} />
    </GamificationContext.Provider>
  );
}

export function useGamificationContext() {
  const ctx = useContext(GamificationContext);
  if (!ctx) throw new Error('useGamificationContext must be used within GamificationProvider');
  return ctx;
}
