import { createContext, useContext, type ReactNode } from 'react';
import { useGamification, type CelebrationEvent, type GamificationState } from '@/hooks/useGamification';
import CelebrationModal from '@/components/CelebrationModal';
import type { XPAction } from '@/lib/gamificationEngine';

interface GamificationContextType extends GamificationState {
  loading: boolean;
  celebration: CelebrationEvent | null;
  awardXP: (action: XPAction) => Promise<void>;
  unlockAchievement: (id: string) => Promise<void>;
  dismissCelebration: () => void;
  allAchievements: typeof import('@/lib/gamificationEngine').ACHIEVEMENTS;
}

const GamificationContext = createContext<GamificationContextType | null>(null);

export function GamificationProvider({ children }: { children: ReactNode }) {
  const gamification = useGamification();

  return (
    <GamificationContext.Provider value={gamification}>
      {children}
      <CelebrationModal event={gamification.celebration} onDismiss={gamification.dismissCelebration} />
    </GamificationContext.Provider>
  );
}

export function useGamificationContext() {
  const ctx = useContext(GamificationContext);
  if (!ctx) throw new Error('useGamificationContext must be used within GamificationProvider');
  return ctx;
}
