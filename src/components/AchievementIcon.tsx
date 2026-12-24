import type { LucideProps } from 'lucide-react';
import { ACHIEVEMENT_ICONS, type AchievementIconName } from '@/lib/achievementIcons';

interface AchievementIconProps extends Omit<LucideProps, 'ref' | 'name'> {
  name: AchievementIconName;
}

export default function AchievementIcon({ name, ...props }: AchievementIconProps) {
  const Icon = ACHIEVEMENT_ICONS[name];
  return <Icon {...props} />;
}
