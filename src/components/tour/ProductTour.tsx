import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { TutorialMockDataProvider } from './TutorialMockDataProvider';
import { TutorialHighlight } from './TutorialHighlight';
import { TutorialTooltip } from './TutorialTooltip';
import type { TutorialStepDef } from './types';
import { MockDashboard } from './screens/MockDashboard';
import { MockMarketAnalysis } from './screens/MockMarketAnalysis';
import { MockStockDetail } from './screens/MockStockDetail';
import { MockAIInsights } from './screens/MockAIInsights';
import { MockPaperTrading } from './screens/MockPaperTrading';
import { MockPortfolio } from './screens/MockPortfolio';
import { MockSubscription } from './screens/MockSubscription';

const TOUR_KEY = 'product_tour_v1';

/** Public helper — call from anywhere to (re)launch the tour. */
export function openProductTour() {
  window.dispatchEvent(new Event('open-product-tour'));
}

const STEPS: TutorialStepDef[] = [
  {
    id: 'welcome',
    screen: MockDashboard,
    title: 'Welcome to Algo Insight AI',
    body: 'Take a 60-second tour of your AI-powered paper trading and market analysis cockpit.',
    placement: 'center',
    nextLabel: 'Start Tour',
  },
  {
    id: 'stock-card',
    screen: MockDashboard,
    highlightId: 'stock-card',
    title: 'Tap any stock for AI analysis',
    body: 'Open any symbol from your watchlist or movers to dive into detailed AI-powered analysis.',
    placement: 'bottom',
  },
  {
    id: 'market',
    screen: MockMarketAnalysis,
    highlightId: 'movers-panel',
    title: 'Read the market at a glance',
    body: 'Sector heatmaps, indices and top movers help you spot where momentum is shifting.',
    placement: 'top',
  },
  {
    id: 'ai-button',
    screen: MockStockDetail,
    highlightId: 'ai-button',
    title: 'Generate AI Insight',
    body: 'This button creates an advanced AI analysis using technical indicators, patterns and trend detection. Each insight costs 1 credit.',
    placement: 'bottom',
  },
  {
    id: 'ai-summary',
    screen: MockAIInsights,
    highlightId: 'ai-summary',
    title: 'Your AI Insight preview',
    body: 'You get an observational bias (Bullish / Bearish / Neutral) with a confidence score — never a buy/sell recommendation.',
    placement: 'bottom',
  },
  {
    id: 'ai-levels',
    screen: MockAIInsights,
    highlightId: 'levels',
    title: 'Support & Resistance levels',
    body: 'Key price zones are auto-detected so you can plan entries, exits and risk on your own terms.',
    placement: 'bottom',
  },
  {
    id: 'paper-trade',
    screen: MockStockDetail,
    highlightId: 'paper-trade-button',
    title: 'Practice with Paper Trade',
    body: 'Trade with virtual money before risking real capital. No fees, no account, just learning.',
    placement: 'top',
  },
  {
    id: 'order',
    screen: MockPaperTrading,
    highlightId: 'place-order',
    title: 'Place virtual orders',
    body: 'Buy / Sell labels reflect your own position direction. Place virtual orders to test ideas instantly.',
    placement: 'top',
  },
  {
    id: 'portfolio',
    screen: MockPortfolio,
    highlightId: 'portfolio-summary',
    title: 'Track your performance',
    body: 'Watch your virtual portfolio grow, monitor win rate, returns and every open position in one place.',
    placement: 'bottom',
  },
  {
    id: 'plans',
    screen: MockSubscription,
    highlightId: 'pro-plan',
    title: 'Upgrade when you’re ready',
    body: 'Unlock unlimited AI insights, advanced indicators and risk analytics with Pro — or stay free forever.',
    placement: 'top',
    nextLabel: 'Finish Tour',
  },
];

export default function ProductTour() {
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const screenRef = useRef<HTMLDivElement>(null);

  // Mount triggers: localStorage flag, ?tour=1, and the open-product-tour event.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const force = params.get('tour') === '1';
    const seen = localStorage.getItem(TOUR_KEY) === '1';
    if (force || !seen) {
      const t = setTimeout(() => setOpen(true), 600);
      return () => clearTimeout(t);
    }
  }, []);

  useEffect(() => {
    const launch = () => {
      setIndex(0);
      setOpen(true);
    };
    window.addEventListener('open-product-tour', launch);
    return () => window.removeEventListener('open-product-tour', launch);
  }, []);

  const step = STEPS[index];
  const total = STEPS.length;

  const close = useCallback(() => {
    localStorage.setItem(TOUR_KEY, '1');
    setOpen(false);
  }, []);

  const next = useCallback(() => {
    if (index >= total - 1) close();
    else setIndex((i) => i + 1);
  }, [index, total, close]);

  const prev = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);
  const restart = useCallback(() => setIndex(0), []);

  // Keyboard nav
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') prev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, next, prev, close]);

  const ScreenComp = useMemo(() => step?.screen, [step]);
  const placement = step?.placement ?? 'bottom';

  if (!open || !step) return null;

  // Tooltip placement around the phone frame.
  const tooltipPositionClass =
    placement === 'top' ? 'items-start pt-6'
      : placement === 'center' ? 'items-center'
        : 'items-end pb-6';

  return (
    <TutorialMockDataProvider>
      <div className="fixed inset-0 z-[9999] flex flex-col bg-background/80 backdrop-blur-sm">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b bg-background/90">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-primary font-semibold">Interactive Product Tour</div>
            <div className="text-sm font-semibold">{step.title}</div>
          </div>
          <button
            onClick={close}
            className="text-xs text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-md border"
          >
            Skip Tutorial
          </button>
        </div>

        {/* Body: phone-frame mock screen + floating tooltip */}
        <div className="relative flex-1 overflow-hidden">
          <div className={`absolute inset-0 flex justify-center p-4 sm:p-6`}>
            <div className="relative flex h-full w-full max-w-[420px] flex-col">
              {/* Mock device frame */}
              <div className="relative flex-1 overflow-hidden rounded-[28px] border-2 border-border bg-card shadow-2xl">
                <div ref={screenRef} className="relative h-full w-full overflow-hidden">
                  <AnimatePresence mode="wait">
                    <motion.div
                      key={step.id}
                      initial={{ opacity: 0, x: 24 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -24 }}
                      transition={{ duration: 0.25 }}
                      className="h-full w-full"
                    >
                      <ScreenComp highlightId={step.highlightId} />
                    </motion.div>
                  </AnimatePresence>

                  <TutorialHighlight containerRef={screenRef} targetId={step.highlightId} />
                </div>
              </div>

              {/* Tooltip — overlays the frame, never the real app */}
              <div className={`pointer-events-none absolute inset-0 flex justify-center ${tooltipPositionClass} px-3`}>
                <AnimatePresence mode="wait">
                  <TutorialTooltip
                    key={step.id}
                    title={step.title}
                    body={step.body}
                    index={index}
                    total={total}
                    onNext={next}
                    onPrev={prev}
                    onSkip={close}
                    onRestart={restart}
                    nextLabel={step.nextLabel}
                  />
                </AnimatePresence>
              </div>
            </div>
          </div>
        </div>
      </div>
    </TutorialMockDataProvider>
  );
}
