import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { X, Send, StopCircle, Sparkles, Trash2, Coins } from 'lucide-react';
import AlgoBotFace from './AlgoBotFace';
import { useAlgoBot, COST_BY_MODE, type BotMode, type BotCard } from '@/hooks/useAlgoBot';
import { classifyRequest, reconcileMode } from '@/lib/algoBotClassifier';
import { useCredits } from '@/hooks/useCredits';
import MessageBubble from './MessageBubble';
import QuickActions, { type QuickAction } from './QuickActions';
import { buildPortfolioContext } from '@/lib/algoBotContext';
import { useSipHoldingsLive } from '@/hooks/useSipLivePrices';
import { detectRedFlags } from '@/lib/redFlagDetector';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';
import { useAuth } from '@/contexts/AuthContext';
import { incrementUserCounter } from '@/lib/userLocalStorage';
import ForensicSymbolPicker, { buildForensicPrompt, type ForensicPick } from './ForensicSymbolPicker';
import NativeAdSlot from '@/components/ads/NativeAdSlot';

export default function AlgoBotPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { messages, send, streaming, cancel, clearHistory } = useAlgoBot();
  const { credits } = useCredits();
  const { user } = useAuth();
  const { holdings: sipHoldings } = useSipHoldingsLive();
  const [input, setInput] = useState('');
  const [pickedMode, setPickedMode] = useState<BotMode>('chat');
  const [pendingConfirm, setPendingConfirm] = useState<null | { text: string; mode: BotMode; cards?: BotCard[] }>(null);
  const [forensicOpen, setForensicOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Mount/unmount with animation lifecycle.
  // - `mounted`: keep nodes in the DOM during exit transition
  // - `visible`: drives the CSS transform/opacity (set on next frame for clean enter)
  // - `contentReady`: defer heavy chat content paint until after the shell finishes sliding in
  const [mounted, setMounted] = useState(open);
  const [visible, setVisible] = useState(false);
  const [contentReady, setContentReady] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      setContentReady(false);
      // double rAF -> guarantees initial styles flushed before transitioning
      const r1 = requestAnimationFrame(() => {
        const r2 = requestAnimationFrame(() => setVisible(true));
        (window as any).__abp_r2 = r2;
      });
      // Mount messages/composer after the open transition (~200ms)
      const t = window.setTimeout(() => setContentReady(true), 220);
      return () => {
        cancelAnimationFrame(r1);
        cancelAnimationFrame((window as any).__abp_r2 || 0);
        clearTimeout(t);
      };
    } else if (mounted) {
      setVisible(false);
      const t = window.setTimeout(() => setMounted(false), 200);
      return () => clearTimeout(t);
    }
  }, [open]);


  // Live classification — auto-upgrades the displayed cost as the user types.
  const effectiveMode = useMemo<BotMode>(() => {
    if (!input.trim()) return pickedMode;
    return reconcileMode(pickedMode, classifyRequest(input).mode);
  }, [input, pickedMode]);
  const effectiveCost = COST_BY_MODE[effectiveMode];

  // Auto-follow newest messages while streaming, unless the user has scrolled up.
  // Once they scroll back near the bottom, re-engage auto-follow.
  //
  // BEHAVIOR (matches user request):
  //   - Default reaction when a new message starts streaming: auto-scroll down.
  //   - The MOMENT the user manually scrolls up, auto-follow is overridden and
  //     the stream stops dragging them back down — even mid-stream.
  //   - If the user scrolls back to within 80px of the bottom, follow resumes.
  const stickToBottom = useRef(true);
  const scrollPending = useRef(0);
  const followTimer = useRef(0);
  // Tracks the last scrollTop we set programmatically so we can distinguish
  // "user-initiated" scroll events from our own auto-follow writes.
  const lastAutoScrollTop = useRef(-1);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 80;
    // Ignore the synthetic scroll we just triggered ourselves.
    if (lastAutoScrollTop.current >= 0 && Math.abs(el.scrollTop - lastAutoScrollTop.current) < 2) {
      lastAutoScrollTop.current = -1;
      return;
    }
    lastAutoScrollTop.current = -1;
    // User-initiated scroll: update stickiness from current position.
    // If they swiped up → stickToBottom becomes false → follow timer stops
    // forcing them down. If they came back near bottom → resume follow.
    stickToBottom.current = nearBottom;
  };

  const scrollToBottom = (force = false) => {
    if (scrollPending.current) cancelAnimationFrame(scrollPending.current);
    scrollPending.current = requestAnimationFrame(() => {
      scrollPending.current = 0;
      const el = scrollRef.current;
      if (!el) return;
      if (force || stickToBottom.current) {
        lastAutoScrollTop.current = el.scrollHeight;
        el.scrollTop = el.scrollHeight;
        stickToBottom.current = true;
      }
    });
  };

  useLayoutEffect(() => {
    // Respect stickiness — don't yank the user back down if they've scrolled up.
    scrollToBottom();
    return () => {
      if (scrollPending.current) {
        cancelAnimationFrame(scrollPending.current);
        scrollPending.current = 0;
      }
    };
  }, [messages, open, streaming]);

  // Always jump to latest chat when panel opens
  useEffect(() => {
    if (!open) return;
    stickToBottom.current = true;
    const t1 = window.setTimeout(() => scrollToBottom(true), 0);
    const t2 = window.setTimeout(() => scrollToBottom(true), 80);
    const t3 = window.setTimeout(() => scrollToBottom(true), 250);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [open]);

  useEffect(() => {
    if (!streaming) {
      if (followTimer.current) window.clearInterval(followTimer.current);
      followTimer.current = 0;
      return;
    }
    if (followTimer.current) window.clearInterval(followTimer.current);
    // Pass force=false: respect stickToBottom so a manual swipe-up wins.
    followTimer.current = window.setInterval(() => scrollToBottom(false), 80);
    return () => {
      if (followTimer.current) window.clearInterval(followTimer.current);
      followTimer.current = 0;
    };
  }, [streaming]);

  const dispatchSend = (text: string, mode: BotMode, cards?: BotCard[], displayText?: string) => {
    // Re-arm sticky-follow when WE send a new message — user clearly wants
    // to see the new response. If they then swipe up mid-stream, the scroll
    // handler will flip stickToBottom off and stop dragging them back down.
    stickToBottom.current = true;
    send(text, mode, cards, displayText ? { displayText } : undefined);
    if (user) {
      try { incrementUserCounter(user.id, 'algobot_messages'); } catch {}
    }
    scrollToBottom(true);
  };

  const handleSend = () => {
    if (!input.trim() || streaming) return;
    const text = input.trim();
    const cls = classifyRequest(text);
    const mode = reconcileMode(pickedMode, cls.mode);
    setInput('');
    dispatchSend(text, mode);
  };

  const handleQuickAction = (a: QuickAction) => {
    if (streaming) return;
    if (a.requiresSymbol) {
      setForensicOpen(true);
      return;
    }
    const cards: BotCard[] = [];
    if (a.attachHealth) cards.push({ type: 'health', data: buildPortfolioContext(sipHoldings) });
    if (a.attachRedFlags) cards.push({ type: 'redFlags', data: detectRedFlags(buildPortfolioContext(sipHoldings)) });
    const finalMode = reconcileMode(a.mode, classifyRequest(a.prompt).mode);
    dispatchSend(a.prompt, finalMode, cards.length ? cards : undefined);
  };

  const handleForensicPick = (pick: ForensicPick) => {
    setForensicOpen(false);
    const prompt = buildForensicPrompt(pick);
    const finalMode = reconcileMode('report', classifyRequest(prompt).mode);
    // Hide the long engineered prompt from the chat — show a clean label only.
    const display = `🛡️ Forensic Risk Audit — ${pick.label}`;
    dispatchSend(prompt, finalMode, undefined, display);
  };

  const autoUpgraded = effectiveMode !== pickedMode;

  if (!mounted) return null;

  return (
    <>
      <div
        onClick={onClose}
        data-native-ad-blocker
        className="fixed inset-0 z-[10010] bg-black/40"
        style={{
          opacity: visible ? 1 : 0,
          transition: 'opacity 160ms linear',
          willChange: 'opacity',
        }}
      />
      <div
        className="fixed left-0 right-0 bottom-0 z-[10011] mx-auto sm:right-4 sm:left-auto sm:bottom-4 sm:max-w-md sm:rounded-2xl rounded-t-2xl border border-border/60 bg-background shadow-2xl flex flex-col"
        style={{
          height: 'min(88dvh, 720px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          transform: visible ? 'translate3d(0,0,0)' : 'translate3d(0,100%,0)',
          opacity: visible ? 1 : 0,
          transition: 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms linear',
          willChange: 'transform, opacity',
          contain: 'layout paint' as any,
        }}
      >
        {/* Header */}
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border/60">
          <div className="relative">
            <div className="w-9 h-9 rounded-full bg-gradient-to-br from-primary via-primary/70 to-primary/30 flex items-center justify-center shadow-[0_0_14px_hsl(var(--primary)/0.5)] text-primary-foreground">
              <AlgoBotFace size={26} />
            </div>
            <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-background" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              Algo Bot
              <Sparkles className="w-3 h-3 text-primary" />
            </div>
            <div className="text-[10px] text-muted-foreground">AI copilot · paper trading</div>
          </div>
          <div className="flex items-center gap-1 rounded-full bg-primary/10 border border-primary/30 px-2 py-1 text-[11px] text-primary">
            <Coins className="w-3 h-3" />
            <span className="font-medium">{credits ?? '—'}</span>
          </div>
          <button
            onClick={clearHistory}
            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
            title="Clear history"
            aria-label="Clear history"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onClose}
            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Disclaimer */}
        <div className="px-3 py-1.5 text-[10px] text-muted-foreground bg-muted/30 border-b border-border/60">
          AI Insight — educational only. Not financial advice.
        </div>

        {/* Messages — defer heavy paint until shell finishes sliding in */}
        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="flex-1 overflow-y-auto px-3 py-3 space-y-3 overscroll-contain"
          style={{ WebkitOverflowScrolling: 'touch', contain: 'layout paint' as any }}
        >
          {contentReady && messages.length === 0 && <EmptyState />}
          {contentReady && (() => {
            // Insert one native ad after every 5th assistant reply.
            // Counter resets naturally on clearHistory() because `messages` is emptied.
            let assistantCount = 0;
            const nodes: React.ReactNode[] = [];
            for (const m of messages) {
              nodes.push(<MessageBubble key={m.id} msg={m} />);
              const isAssistant = (m as any).role === 'assistant' || (m as any).role === 'bot' || (m as any).author === 'assistant';
              if (isAssistant) {
                assistantCount++;
                if (assistantCount > 0 && assistantCount % 5 === 0) {
                  nodes.push(
                    <NativeAdSlot key={`ad-${m.id}`} placement={`algobot_${Math.floor(assistantCount / 5)}`} />
                  );
                }
              }
            }
            return nodes;
          })()}
        </div>

        {/* Composer */}
        <div className="border-t border-border/60 px-3 py-2 space-y-2">
          {contentReady && <QuickActions onPick={handleQuickAction} disabled={streaming} />}
          <div className="flex items-end gap-2">
            <textarea aria-label="Message to Algo Bot"
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Ask Algo Bot anything…"
              className="flex-1 resize-none rounded-xl border border-border/60 bg-muted/40 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40 max-h-32"
            />
            {streaming ? (
              <button
                onClick={cancel}
                className="shrink-0 w-10 h-10 rounded-full bg-rose-500 text-white flex items-center justify-center shadow-lg active:scale-95 transition-transform"
                aria-label="Stop"
              >
                <StopCircle className="w-4 h-4" />
              </button>
            ) : (
              <button
                onClick={handleSend}
                disabled={!input.trim() || (credits ?? 0) < effectiveCost}
                className="shrink-0 w-10 h-10 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-[0_0_14px_hsl(var(--primary)/0.45)] active:scale-95 transition-transform disabled:opacity-40 disabled:shadow-none"
                aria-label="Send"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </div>
          <div className="flex items-center justify-between text-[10px] text-muted-foreground">
            <span className={autoUpgraded ? 'text-amber-700 dark:text-amber-400' : ''}>
              {autoUpgraded ? `Auto-upgraded → ${effectiveMode}` : input.trim() ? 'Cost is auto-detected from your prompt' : 'Quick actions show their own cost'}
            </span>
            <span>
              {input.trim()
                ? `Est. ${effectiveCost} credit${effectiveCost > 1 ? 's' : ''} · ${credits ?? 0} available`
                : `${credits ?? 0} credits available`}
            </span>
          </div>
        </div>
      </div>
      <ForensicSymbolPicker
        open={forensicOpen}
        onClose={() => setForensicOpen(false)}
        onConfirm={handleForensicPick}
      />
      <CreditConfirmPopup
        open={!!pendingConfirm}
        onClose={() => setPendingConfirm(null)}
        onConfirm={() => {
          if (!pendingConfirm) return;
          const p = pendingConfirm;
          setPendingConfirm(null);
          dispatchSend(p.text, p.mode, p.cards);
        }}
        credits={credits}
        cost={pendingConfirm ? COST_BY_MODE[pendingConfirm.mode] : 3}
        featureName="Generate Advanced AI Report"
      />
    </>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center text-center py-8 px-4 gap-2">
      <div className="w-14 h-14 rounded-full bg-gradient-to-br from-primary to-primary/30 flex items-center justify-center shadow-[0_0_22px_hsl(var(--primary)/0.5)] mb-1 text-primary-foreground">
        <AlgoBotFace size={36} />
      </div>
      <div className="text-sm font-semibold text-foreground">Hi, I'm Algo Bot</div>
      <div className="text-xs text-muted-foreground max-w-xs">
        Your AI copilot for paper-trading. Tap a quick action above or ask me anything about your portfolio, the markets, or trading concepts.
      </div>
    </div>
  );
}
