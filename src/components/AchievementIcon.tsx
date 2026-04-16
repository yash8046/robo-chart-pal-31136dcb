import { lazy, Suspense, useMemo } from 'react';
import { LucideProps } from 'lucide-react';
import dynamicIconImports from 'lucide-react/dynamicIconImports';

interface AchievementIconProps extends Omit<LucideProps, 'ref'> {
  name: string;
}

const fallback = <div className="w-5 h-5 rounded bg-muted/20 animate-pulse" />;

export default function AchievementIcon({ name, ...props }: AchievementIconProps) {
  const iconName = name as keyof typeof dynamicIconImports;
  const LucideIcon = useMemo(() => {
    if (dynamicIconImports[iconName]) {
      return lazy(dynamicIconImports[iconName]);
    }
    return null;
  }, [iconName]);

  if (!LucideIcon) {
    return <div className="w-5 h-5 rounded-full bg-muted/20 flex items-center justify-center text-[10px]">?</div>;
  }

  return (
    <Suspense fallback={fallback}>
      <LucideIcon {...props} />
    </Suspense>
  );
}
