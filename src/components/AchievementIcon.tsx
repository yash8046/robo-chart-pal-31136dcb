import { LucideProps, icons, HelpCircle } from 'lucide-react';

interface AchievementIconProps extends Omit<LucideProps, 'ref'> {
  name: string;
}

/**
 * Renders a Lucide icon by name using the static `icons` map.
 * Avoids dynamic imports (which break on stale chunk hashes after rebuilds).
 */
export default function AchievementIcon({ name, ...props }: AchievementIconProps) {
  // Convert kebab-case (e.g. "graduation-cap") to PascalCase (e.g. "GraduationCap")
  const pascal = name
    .split('-')
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join('');

  const LucideIcon = (icons as Record<string, React.ComponentType<LucideProps>>)[pascal];

  if (!LucideIcon) {
    return <HelpCircle {...props} />;
  }

  return <LucideIcon {...props} />;
}
