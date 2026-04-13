import { BookOpen, Trophy, Star } from 'lucide-react';
import { getOverallMastery, TRADING_TERMS } from '@/lib/tradingEducation';
import { Progress } from '@/components/ui/progress';

export default function LearningProgress() {
  const mastery = getOverallMastery();
  const totalTerms = Object.keys(TRADING_TERMS).length;
  const masteredCount = mastery.filter(m => m.mastered).length;
  const overallPercent = Math.round((masteredCount / totalTerms) * 100);

  return (
    <div className="rounded-lg border border-primary/20 bg-primary/5 overflow-hidden">
      <div className="flex items-center gap-3 p-3">
        <div className="p-1.5 rounded-lg bg-card border border-border">
          <Trophy className="w-4 h-4 text-primary" />
        </div>
        <div className="flex-1">
          <h3 className="text-sm font-semibold text-foreground">Indicator Mastery</h3>
          <p className="text-[10px] text-muted-foreground">
            {masteredCount}/{totalTerms} mastered · Tap ⓘ icons to learn
          </p>
        </div>
        <span className="text-xs font-bold text-primary">{overallPercent}%</span>
      </div>

      <div className="px-3 pb-1">
        <Progress value={overallPercent} className="h-1.5" />
      </div>

      <div className="px-3 pb-3 pt-2 space-y-1.5">
        {mastery.map(item => {
          const progress = Math.min((item.taps / 5) * 100, 100);
          return (
            <div key={item.term} className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between mb-0.5">
                  <span className="text-[10px] font-medium text-foreground truncate">
                    {item.mastered && <Star className="w-2.5 h-2.5 text-warning inline mr-1" />}
                    {item.label.split('(')[0].trim()}
                  </span>
                  <span className="text-[9px] text-muted-foreground font-mono ml-1">
                    {item.taps}/5
                  </span>
                </div>
                <div className="h-1 bg-secondary rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      item.mastered ? 'bg-gain' : item.taps > 0 ? 'bg-primary' : 'bg-muted-foreground/20'
                    }`}
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
