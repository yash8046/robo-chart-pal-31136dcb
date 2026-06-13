import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, X, RotateCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface Props {
  title: string;
  body: string;
  index: number;
  total: number;
  onNext: () => void;
  onPrev: () => void;
  onSkip: () => void;
  onRestart: () => void;
  nextLabel?: string;
}

/**
 * Floating coach-mark card. Lives inside the tour overlay (never touches production UI)
 * so it does not depend on any real component position.
 */
export function TutorialTooltip({
  title, body, index, total, onNext, onPrev, onSkip, onRestart, nextLabel,
}: Props) {
  const isLast = index === total - 1;
  return (
    <motion.div
      key={index}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12 }}
      transition={{ duration: 0.22 }}
      className="pointer-events-auto w-full max-w-sm rounded-2xl border bg-card/95 backdrop-blur p-4 shadow-2xl"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1">
          <div className="text-[11px] font-semibold tracking-wider text-primary uppercase">
            Step {index + 1} of {total}
          </div>
          <h3 className="mt-1 text-base font-semibold text-foreground">{title}</h3>
        </div>
        <button
          onClick={onSkip}
          aria-label="Skip tour"
          className="text-muted-foreground hover:text-foreground transition"
        >
          <X size={18} />
        </button>
      </div>

      <p className="mt-2 text-sm text-muted-foreground leading-relaxed">{body}</p>

      {/* Progress bar */}
      <div className="mt-3 h-1.5 w-full rounded-full bg-muted overflow-hidden">
        <motion.div
          className="h-full bg-primary"
          initial={false}
          animate={{ width: `${((index + 1) / total) * 100}%` }}
          transition={{ type: 'spring', stiffness: 120, damping: 20 }}
        />
      </div>

      <div className="mt-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={onRestart}
            className="text-muted-foreground"
          >
            <RotateCw size={14} className="mr-1.5" />
            Restart
          </Button>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={onPrev}
            disabled={index === 0}
          >
            <ChevronLeft size={16} />
            Back
          </Button>
          <Button size="sm" onClick={onNext} className="min-w-[88px]">
            {nextLabel ?? (isLast ? 'Finish' : 'Next')}
            {!isLast && <ChevronRight size={16} className="ml-1" />}
          </Button>
        </div>
      </div>
    </motion.div>
  );
}
