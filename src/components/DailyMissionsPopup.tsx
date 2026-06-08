import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import DailyMissionsCard from '@/components/DailyMissionsCard';
import type { DailyMission } from '@/hooks/useDailyMissions';
import { Target } from 'lucide-react';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  missions: DailyMission[];
}

export default function DailyMissionsPopup({ open, onOpenChange, missions }: Props) {
  const completed = missions.filter(m => m.completed).length;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-3xl p-0 overflow-hidden border-border/40">
        <DialogHeader className="px-5 pt-5 pb-2">
          <DialogTitle className="flex items-center gap-2 text-base">
            <div className="p-1.5 rounded-xl bg-primary/10">
              <Target className="w-4 h-4 text-primary" />
            </div>
            <span>Today's Missions</span>
            <span className="ml-auto text-[11px] font-mono text-primary/70">
              {completed}/{missions.length}
            </span>
          </DialogTitle>
        </DialogHeader>
        <div className="pb-4 -mx-4">
          {missions.length > 0 ? (
            <DailyMissionsCard missions={missions} />
          ) : (
            <div className="px-6 py-8 text-center text-sm text-muted-foreground/60">
              No missions yet — check back soon.
            </div>
          )}
        </div>
        <div className="px-5 pb-5 -mt-1">
          <p className="text-[10px] text-muted-foreground/55 text-center leading-relaxed">
            Complete missions to earn XP, level up, and unlock achievements.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
