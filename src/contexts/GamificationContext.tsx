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
  bonusAwarded: boolean;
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
  if (!ctx) {
    // Fallback during HMR / out-of-tree renders — avoids blank screen.
    return {
      xp: 0, level: 1, tag: 'Novice', progress: 0, xpInLevel: 0, xpToNext: 100,
      achievements: [], unlockedAchievementIds: [], loading: false, trackingVersion: 0,
      celebration: null, xpGainEvent: null,
      streak: { currentStreak: 0, longestStreak: 0, lastLoginDate: '', todayCheckedIn: false } as any,
      missions: [],
      bonusAwarded: false,
      awardXP: async () => {}, unlockAchievement: async () => {},
      dismissCelebration: () => {}, dismissXPGain: () => {},
      allAchievements: [] as any,
      refetchMissions: async () => {},
      trackFeatureUse: async () => 0,
    } as any;
  }
  return ctx;
}
