import { useState, useEffect, useRef } from 'react';
import { Info, X, AlertTriangle, Target, BookOpen } from 'lucide-react';
import { createPortal } from 'react-dom';
import { getTermEducation, recordTermTap, shouldShowHint, TRADING_TERMS } from '@/lib/tradingEducation';
import { useGamificationContext } from '@/contexts/GamificationContext';
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
} from '@/components/ui/drawer';

interface InfoButtonProps {
  term: string;
  size?: number;
  className?: string;
  showLearningHint?: boolean;
}

export default function InfoButton({ term, size = 12, className = '', showLearningHint = true }: InfoButtonProps) {
  const [open, setOpen] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [hintPos, setHintPos] = useState({ top: 0, left: 0 });
  const education = getTermEducation(term);
  const { unlockAchievement } = useGamificationContext();

  useEffect(() => {
    if (!showLearningHint) return;
    if (shouldShowHint(term)) {
      const timer = setTimeout(() => setShowHint(true), 2000);
      return () => clearTimeout(timer);
    }
  }, [term, showLearningHint]);

  useEffect(() => {
    if (!showHint || !buttonRef.current) return;
    const update = () => {
      const rect = buttonRef.current!.getBoundingClientRect();
      setHintPos({ top: Math.max(8, rect.top - 34), left: rect.left + rect.width / 2 });
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [showHint]);

  if (!education) return null;

  const handleOpen = () => {
    const progress = recordTermTap(term);
    const normalized = term.toLowerCase().replace(/[^a-z]/g, '');
    const viewedCount = Object.keys(TRADING_TERMS).filter(k => (progress[k]?.taps || 0) >= 1).length;
    const fundamentalKeys = ['marketcap', 'peratio', 'eps', 'revenue', 'dividendyield', 'beta'];
    const fundamentalsViewed = fundamentalKeys.filter(k => (progress[k]?.taps || 0) >= 1).length;
    if (normalized.includes('rsi')) unlockAchievement('learn_rsi').catch(() => {});
    if (normalized.includes('adx')) unlockAchievement('learn_ema').catch(() => {});
    if (viewedCount >= 5) unlockAchievement('learn_5').catch(() => {});
    if (viewedCount >= 10) unlockAchievement('learn_10').catch(() => {});
    if (viewedCount >= Object.keys(TRADING_TERMS).length) unlockAchievement('learn_all').catch(() => {});
    const maxRepeat = Object.keys(TRADING_TERMS).reduce((m, k) => Math.max(m, progress[k]?.taps || 0), 0);
    if (maxRepeat >= 3) unlockAchievement('concept_repeat').catch(() => {});
    if (fundamentalKeys.includes(normalized) && fundamentalsViewed >= 5) unlockAchievement('fundamentals_info_5').catch(() => {});
    if (fundamentalKeys.includes(normalized) && fundamentalsViewed >= fundamentalKeys.length) unlockAchievement('fundamentals_info_all').catch(() => {});
    setShowHint(false);
    setOpen(true);
  };

  return (
    <>
      <div className={`relative inline-flex ${className}`}>
        <button
          ref={buttonRef}
          onClick={handleOpen}
          className="p-0.5 rounded-full hover:bg-accent/50 transition-colors text-muted-foreground hover:text-primary"
          title={`Learn about ${education.term}`}
        >
          <Info style={{ width: size, height: size }} />
        </button>
        {showLearningHint && showHint && createPortal(
          <div className="fixed -translate-x-1/2 whitespace-nowrap px-2 py-1 rounded bg-primary text-primary-foreground text-[8px] font-medium shadow-lg animate-in fade-in-0 slide-in-from-bottom-2" style={{ top: hintPos.top, left: hintPos.left, zIndex: 2147483647 }}>
            Tap ⓘ to learn
            <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-primary" />
          </div>,
          document.body
        )}
      </div>

      <Drawer open={open} onOpenChange={setOpen}>
        <DrawerContent className="max-h-[80dvh]">
          <DrawerHeader className="text-left pb-2">
            <DrawerTitle className="text-sm flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-primary" />
              {education.term}
            </DrawerTitle>
            <DrawerDescription className="text-[10px]">
              Quick reference guide
            </DrawerDescription>
          </DrawerHeader>

          <div className="px-4 pb-6 space-y-3 overflow-y-auto">
            {/* Definition */}
            <div className="p-2.5 rounded-lg bg-primary/5 border border-primary/20">
              <div className="flex items-center gap-1.5 mb-1">
                <span className="text-[10px] font-semibold text-primary">📌 Definition</span>
              </div>
              <p className="text-[11px] text-foreground leading-relaxed">{education.definition}</p>
            </div>

            {/* Why it matters */}
            <div className="p-2.5 rounded-lg bg-gain/5 border border-gain/20">
              <div className="flex items-center gap-1.5 mb-1">
                <span className="text-[10px] font-semibold text-gain">📊 Why It Matters</span>
              </div>
              <p className="text-[11px] text-foreground leading-relaxed">{education.whyItMatters}</p>
            </div>

            {/* Common mistake */}
            <div className="p-2.5 rounded-lg bg-loss/5 border border-loss/20">
              <div className="flex items-center gap-1.5 mb-1">
                <AlertTriangle className="w-3 h-3 text-loss" />
                <span className="text-[10px] font-semibold text-loss">Common Mistake</span>
              </div>
              <p className="text-[11px] text-foreground leading-relaxed">{education.commonMistake}</p>
            </div>

            {/* Pro tip */}
            <div className="p-2.5 rounded-lg bg-warning/5 border border-warning/20">
              <div className="flex items-center gap-1.5 mb-1">
                <Target className="w-3 h-3 text-warning" />
                <span className="text-[10px] font-semibold text-warning">🎯 Pro Tip</span>
              </div>
              <p className="text-[11px] text-foreground leading-relaxed">{education.proTip}</p>
            </div>

            <p className="text-[8px] text-muted-foreground/50 text-center pt-1">
              For educational purposes only. Not financial advice.
            </p>
          </div>
        </DrawerContent>
      </Drawer>
    </>
  );
}
