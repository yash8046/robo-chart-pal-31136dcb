import { memo, useMemo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { User } from 'lucide-react';
import AlgoBotFace from './AlgoBotFace';
import type { BotMessage } from '@/hooks/useAlgoBot';
import PortfolioHealthCard from './cards/PortfolioHealthCard';
import RedFlagCard from './cards/RedFlagCard';
import AiTierBadge from '@/components/AiTierBadge';
import AlgoReportRenderer, { tryParseReport } from './AlgoReportRenderer';
import ForensicStatus from './ForensicStatus';

/** Links come from an AI answer, so they open outside the app and never replace the page. */
const MARKDOWN: Components = {
  a: ({ href, children }) => <a href={href} target="_blank" rel="noopener noreferrer nofollow">{children}</a>,
};

/**
 * PERF: This bubble re-renders on every streamed token of the *currently
 * streaming* message. We:
 *  - React.memo with a custom comparator so non-streaming bubbles never
 *    re-render when a sibling streams.
 *  - Drop framer-motion entry animation (cheap CSS fade-in instead) — motion
 *    layout-effects + AnimatePresence measurements are the #1 source of
 *    chat jank on Android WebView.
 *  - Drop `backdrop-blur` on the bubble surface — every paint within a
 *    blurred region forces a full GPU compositing pass on Android.
 */
function MessageBubbleImpl({ msg }: { msg: BotMessage }) {
  const isUser = msg.role === 'user';
  const isReport = msg.role === 'assistant' && msg.mode === 'report';


  // Parse structured JSON reports once per content snapshot. Streaming
  // tokens are not parsed until the stream completes — partial JSON would
  // never match. Falls back to markdown if no valid report shape found.
  const report = useMemo(() => {
    if (!isReport || msg.streaming || !msg.content) return null;
    return tryParseReport(msg.content);
  }, [isReport, msg.streaming, msg.content]);

  // What the USER bubble shows: prefer the friendly display label so the
  // internal engineered prompt (e.g. forensic audit prompt) is never
  // exposed to the user.
  const visibleText = isUser ? msg.displayText || msg.content : msg.content;

  return (
    <div
      className={`flex gap-2 anim-rise-in ${isUser ? 'justify-end' : 'justify-start'}`}
      style={{ contain: 'content' }}
    >
      {!isUser && (
        <div className="shrink-0 w-7 h-7 rounded-full bg-gradient-to-br from-primary to-primary/40 flex items-center justify-center text-primary-foreground">
          <AlgoBotFace size={18} />
        </div>
      )}
      <div className={`max-w-[82%] space-y-2 ${isUser ? 'items-end' : 'items-start'}`}>
        {msg.cards?.map((c, i) => {
          if (c.type === 'health') return <PortfolioHealthCard key={i} ctx={c.data} />;
          if (c.type === 'redFlags') return <RedFlagCard key={i} flags={c.data} />;
          return null;
        })}
        {(visibleText || msg.streaming) && (
          <div
            className={
              isUser
                ? 'rounded-2xl rounded-tr-sm bg-primary text-primary-foreground px-3 py-2 text-sm'
                : report
                ? 'w-full'
                : 'rounded-2xl rounded-tl-sm bg-card/95 border border-border/60 px-3 py-2 text-sm text-foreground'
            }
          >
            {msg.streaming && !msg.content ? (
              isReport ? <ForensicStatus /> : <TypingDots />
            ) : isUser ? (
              <div className="whitespace-pre-wrap leading-relaxed">{visibleText}</div>
            ) : report ? (
              <div className="space-y-2">
                {msg.aiTier && msg.aiTier !== 'free' && (
                  <div className="px-1"><AiTierBadge tier={msg.aiTier} /></div>
                )}
                <AlgoReportRenderer report={report} />
              </div>
            ) : (
              <div className="prose prose-sm dark:prose-invert max-w-none prose-p:my-1.5 prose-headings:my-2 prose-ul:my-1.5 prose-li:my-0 prose-strong:text-foreground prose-headings:text-foreground prose-p:text-foreground prose-li:text-foreground">
                {!msg.streaming && msg.aiTier && msg.aiTier !== 'free' && (
                  <div className="mb-1.5 -mt-0.5"><AiTierBadge tier={msg.aiTier} /></div>
                )}
                <ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN}>{msg.content}</ReactMarkdown>
                {msg.streaming && <span className="inline-block w-1 h-3 bg-primary ml-0.5 animate-pulse rounded-sm" />}
              </div>
            )}
          </div>
        )}
        {msg.cost && isUser && (
          <div className="text-[10px] text-primary-foreground/70 text-right pr-1">−{msg.cost} cr</div>
        )}
      </div>
      {isUser && (
        <div className="shrink-0 w-7 h-7 rounded-full bg-muted flex items-center justify-center">
          <User className="w-3.5 h-3.5 text-muted-foreground" />
        </div>
      )}
    </div>
  );
}

// Re-render only when the message's *visible* state actually changes.
// Cards arrays are set once at creation, so reference equality is enough.
const MessageBubble = memo(MessageBubbleImpl, (prev, next) => {
  const a = prev.msg, b = next.msg;
  return (
    a.id === b.id &&
    a.content === b.content &&
    a.streaming === b.streaming &&
    a.cards === b.cards &&
    a.cost === b.cost &&
    a.aiTier === b.aiTier &&
    a.mode === b.mode &&
    a.displayText === b.displayText
  );
});

export default MessageBubble;

function TypingDots() {
  return (
    <div className="flex items-center gap-1 py-1">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="w-1.5 h-1.5 rounded-full bg-primary/70 animate-bounce"
          style={{ animationDelay: `${i * 0.15}s` }}
        />
      ))}
    </div>
  );
}
