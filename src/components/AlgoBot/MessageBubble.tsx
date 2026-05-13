import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { User } from 'lucide-react';
import AlgoBotFace from './AlgoBotFace';
import { motion } from 'framer-motion';
import type { BotMessage } from '@/hooks/useAlgoBot';
import PortfolioHealthCard from './cards/PortfolioHealthCard';
import RedFlagCard from './cards/RedFlagCard';

export default function MessageBubble({ msg }: { msg: BotMessage }) {
  const isUser = msg.role === 'user';

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
      className={`flex gap-2 ${isUser ? 'justify-end' : 'justify-start'}`}
    >
      {!isUser && (
        <div className="shrink-0 w-7 h-7 rounded-full bg-gradient-to-br from-primary to-primary/40 flex items-center justify-center shadow-[0_0_12px_hsl(var(--primary)/0.4)]">
          <Bot className="w-3.5 h-3.5 text-primary-foreground" />
        </div>
      )}
      <div className={`max-w-[82%] space-y-2 ${isUser ? 'items-end' : 'items-start'}`}>
        {msg.cards?.map((c, i) => {
          if (c.type === 'health') return <PortfolioHealthCard key={i} ctx={c.data} />;
          if (c.type === 'redFlags') return <RedFlagCard key={i} flags={c.data} />;
          return null;
        })}
        {(msg.content || msg.streaming) && (
          <div
            className={
              isUser
                ? 'rounded-2xl rounded-tr-sm bg-primary text-primary-foreground px-3 py-2 text-sm shadow-sm'
                : 'rounded-2xl rounded-tl-sm bg-card/80 backdrop-blur border border-border/60 px-3 py-2 text-sm text-foreground'
            }
          >
            {msg.streaming && !msg.content ? (
              <TypingDots />
            ) : isUser ? (
              <div className="whitespace-pre-wrap leading-relaxed">{msg.content}</div>
            ) : (
              <div className="prose prose-sm dark:prose-invert max-w-none prose-p:my-1.5 prose-headings:my-2 prose-ul:my-1.5 prose-li:my-0 prose-strong:text-foreground prose-headings:text-foreground prose-p:text-foreground prose-li:text-foreground">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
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
    </motion.div>
  );
}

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
