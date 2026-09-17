import { useEffect, useState } from 'react';
import DartboardIcon from '@/components/DartboardIcon';
import { useAuth } from '@/contexts/AuthContext';
import { useGamificationContext } from '@/contexts/GamificationContext';
import DailyMissionsPopup from '@/components/DailyMissionsPopup';

export default function DailyMissionsButton() {
  const { user } = useAuth();
  const { missions, bonusAwarded } = useGamificationContext();
  const [missionsOpen, setMissionsOpen] = useState(false);

  useEffect(() => {
    if (!user || missions.length === 0) return;
    // Auto-open is a mobile-only nicety. On desktop web the bottom drawer's
    // full-screen dim reads as a "blacked out" home page, so only the explicit
    // button opens it there.
    const isCompact =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(max-width: 767px)').matches;
    if (!isCompact) return;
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
          <span
            className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-[3px] rounded-full text-[9px] font-extrabold text-white flex items-center justify-center leading-none ring-2 ring-background shadow-sm"
            style={{ background: 'linear-gradient(135deg, hsl(var(--primary)), hsl(var(--primary) / 0.7))' }}
          >
            {pendingMissions}
          </span>
        )}
      </button>
      <DailyMissionsPopup
        open={missionsOpen}
        onOpenChange={setMissionsOpen}
        missions={missions}
        bonusAwarded={bonusAwarded}
      />
    </>
  );
}