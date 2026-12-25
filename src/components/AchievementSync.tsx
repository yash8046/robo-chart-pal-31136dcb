import { useAchievementMigration } from '@/hooks/useAchievementMigration';

/** Checks earned achievements against the trades. Renders nothing; loads after the first screen. */
export default function AchievementSync(props: { gamification: Parameters<typeof useAchievementMigration>[0] }) {
  useAchievementMigration(props.gamification);
  return null;
}
