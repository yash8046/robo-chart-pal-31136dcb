import { useEffect, useState } from 'react';
import DartboardIcon from '@/components/DartboardIcon';
import { useAuth } from '@/contexts/AuthContext';
import { useGamificationContext } from '@/contexts/GamificationContext';
import DailyMissionsPopup from '@/components/DailyMissionsPopup';

export default function DailyMissionsButton() {
  const { user } = useAuth();
  const { missions } = useGamificationContext();
  const [missionsOpen, setMissionsOpen] = useState(false);

  useEffect(() => {
    if (!user || missions.length === 0) return;
    const today = new Date().toISOString().slice(0, 10);
    const key = `missions_popup_shown:${user.id}:${today}`;
    if (localStorage.getItem(key)) return;
    const t = setTimeout(() => {
      setMissionsOpen(true);
      localStorage.setItem(key, '1');
    }, 1200);
    return () => clearTimeout(t);
  }, [user, missions.length]);

  if (!user) return null;

  const pendingMissions = missions.filter(m => !m.completed).length;

  return (
    <>
      <button
        type="button"
        onClick={() => setMissionsOpen(true)}
        className="relative flex items-center justify-center w-8 h-8 rounded-full bg-primary/10 hover:bg-primary/15 transition-all active:scale-90"
        aria-label="Daily missions"
        title="Daily missions"
      >
        <DartboardIcon className="w-4 h-4 text-primary" />
        {pendingMissions > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-[14px] px-1 rounded-full bg-warning text-[8px] font-bold text-warning-foreground flex items-center justify-center border border-background">
            {pendingMissions}
          </span>
        )}
      </button>
      <DailyMissionsPopup open={missionsOpen} onOpenChange={setMissionsOpen} missions={missions} />
    </>
  );
}