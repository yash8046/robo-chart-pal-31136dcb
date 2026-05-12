import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Send, StopCircle, Sparkles, Trash2, Coins, Bot } from 'lucide-react';
import { useAlgoBot, COST_BY_MODE, type BotMode, type BotCard } from '@/hooks/useAlgoBot';
import { classifyRequest, reconcileMode } from '@/lib/algoBotClassifier';
import { useCredits } from '@/hooks/useCredits';
import MessageBubble from './MessageBubble';
import QuickActions, { type QuickAction } from './QuickActions';
import { buildPortfolioContext } from '@/lib/algoBotContext';
import { detectRedFlags } from '@/lib/redFlagDetector';
import CreditConfirmPopup from '@/components/CreditConfirmPopup';

export default function AlgoBotPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { messages, send, streaming, cancel, clearHistory } = useAlgoBot();
  const { credits } = useCredits();
  const [input, setInput] = useState('');
  const [pickedMode, setPickedMode] = useState<BotMode>('chat');
  const [pendingConfirm, setPendingConfirm] = useState<null | { text: string; mode: BotMode; cards?: BotCard[] }>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Live classification — auto-upgrades the displayed cost as the user types.
  const effectiveMode = useMemo<BotMode>(() => {
    if (!input.trim()) return pickedMode;
    return reconcileMode(pickedMode, classifyRequest(input).mode);
  }, [input, pickedMode]);
  const effectiveCost = COST_BY_MODE[effectiveMode];

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open]);

  const dispatchSend = (text: string, mode: BotMode, cards?: BotCard[]) => {
    send(text, mode, cards);
  };

  const handleSend = () => {
    if (!input.trim() || streaming) return;
    const text = input.trim();
    const cls = classifyRequest(text);
    const mode = reconcileMode(pickedMode, cls.mode);
    setInput('');
    if (COST_BY_MODE[mode] >= 3) {
      setPendingConfirm({ text, mode });
      return;
    }
    dispatchSend(text, mode);
  };

  const handleQuickAction = (a: QuickAction) => {
    if (streaming) return;
    const cards: BotCard[] = [];
    if (a.attachHealth) cards.push({ type: 'health', data: buildPortfolioContext() });
    if (a.attachRedFlags) cards.push({ type: 'redFlags', data: detectRedFlags(buildPortfolioContext()) });
    const finalMode = reconcileMode(a.mode, classifyRequest(a.prompt).mode);
    if (COST_BY_MODE[finalMode] >= 3) {
      setPendingConfirm({ text: a.prompt, mode: finalMode, cards: cards.length ? cards : undefined });
      return;
    }
    dispatchSend(a.prompt, finalMode, cards.length ? cards : undefined);
  };

  const autoUpgraded = effectiveMode !== pickedMode;

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="bg"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 z-[180] bg-black/40 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            key="panel"
            initial={{ y: '100%', opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0.6 }}
            transition={{ type: 'spring', damping: 28, stiffness: 280 }}
            className="fixed left-0 right-0 bottom-0 z-[181] mx-auto sm:right-4 sm:left-auto sm:bottom-4 sm:max-w-md sm:rounded-2xl rounded-t-2xl border border-border/60 bg-background/95 backdrop-blur-xl shadow-2xl flex flex-col"
            style={{
              height: 'min(88dvh, 720px)',
              paddingBottom: 'env(safe-area-inset-bottom, 0px)',
            }}
          >
            {/* Header */}
            <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border/60">
              <div className="relative">
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-primary via-primary/70 to-primary/30 flex items-center justify-center shadow-[0_0_14px_hsl(var(--primary)/0.5)]">
                  <Bot className="w-4 h-4 text-primary-foreground" />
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
              AI Insight — educational only. Not financial advice. Use LONG/SHORT terminology in paper trading.
            </div>

            {/* Quick actions */}
            <QuickActions onPick={handleQuickAction} disabled={streaming} />

            {/* Messages */}
            <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-3 space-y-3">
              {messages.length === 0 && (
                <EmptyState />
              )}
              {messages.map((m) => (
                <MessageBubble key={m.id} msg={m} />
              ))}
            </div>

            {/* Composer */}
            <div className="border-t border-border/60 px-3 py-2 space-y-2">
              <div className="flex gap-1">
                {(['chat', 'analyze', 'report'] as BotMode[]).map((m) => {
                  const isPicked = pickedMode === m;
                  const isAuto = !isPicked && effectiveMode === m && autoUpgraded;
                  return (
                    <button
                      key={m}
                      onClick={() => setPickedMode(m)}
                      className={`flex-1 text-[10px] rounded-md py-1 border transition-colors ${
                        isPicked
                          ? 'bg-primary/15 border-primary/40 text-primary'
                          : isAuto
                          ? 'bg-amber-500/10 border-amber-400/40 text-amber-400'
                          : 'border-border/60 bg-card/40 text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {m === 'chat' ? 'Chat · 1cr' : m === 'analyze' ? 'Analyze · 2cr' : 'Report · 3cr'}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-end gap-2">
                <textarea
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
              <div className="flex items-center justify-between text-[9px] text-muted-foreground">
                <span className={autoUpgraded ? 'text-amber-400' : ''}>
                  {autoUpgraded ? `Auto-upgraded → ${effectiveMode}` : 'Cost is auto-detected from your prompt'}
                </span>
                <span>
                  Est. {effectiveCost} credit{effectiveCost > 1 ? 's' : ''} · {credits ?? 0} available
                </span>
              </div>
            </div>
          </motion.div>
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
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-col items-center justify-center text-center py-8 px-4 gap-2">
      <div className="w-12 h-12 rounded-full bg-gradient-to-br from-primary to-primary/30 flex items-center justify-center shadow-[0_0_22px_hsl(var(--primary)/0.5)] mb-1">
        <Bot className="w-6 h-6 text-primary-foreground" />
      </div>
      <div className="text-sm font-semibold text-foreground">Hi, I'm Algo Bot</div>
      <div className="text-xs text-muted-foreground max-w-xs">
        Your AI copilot for paper-trading. Tap a quick action above or ask me anything about your portfolio, the markets, or trading concepts.
      </div>
    </div>
  );
}
