import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useCredits, adjustCreditsLocal, setCreditsLocal, refreshCredits } from '@/hooks/useCredits';
import { buildPortfolioContext, summarizeContextForPrompt, buildUserContext, summarizeUserContextForPrompt, type BotFullUserContext, type DisplayCurrency } from '@/lib/algoBotContext';
import { detectRedFlags } from '@/lib/redFlagDetector';
import { classifyRequest, reconcileMode, COST_BY_MODE as CLASSIFIER_COST, type BotMode } from '@/lib/algoBotClassifier';
import { toast } from 'sonner';
import { isFeatureEnabled } from '@/lib/featureFlags';
import { useSipHoldingsLive } from '@/hooks/useSipLivePrices';

export type { BotMode };
export { classifyRequest, reconcileMode };

export interface BotMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  /** Optional friendly label displayed instead of `content` (used to hide
   *  internal engineered prompts such as the Forensic audit prompt). */
  displayText?: string;
  cards?: BotCard[];
  ts: number;
  streaming?: boolean;
  cost?: number;
  aiTier?: 'free' | 'standard' | 'advanced' | null;
  /** Mode the assistant message was generated under — used by the UI to
   *  pick the right renderer (e.g. structured report vs plain markdown). */
  mode?: BotMode;
}

export interface SendOptions {
  /** When provided, the user message bubble shows this label instead of
   *  the engineered prompt. The engineered prompt itself is still what
   *  the model receives. */
  displayText?: string;
}

export type BotCard =
  | { type: 'health'; data: ReturnType<typeof buildPortfolioContext> }
  | { type: 'redFlags'; data: ReturnType<typeof detectRedFlags> };

const HISTORY_LIMIT = 30;

function storageKey(userId?: string | null) {
  return userId ? `u:${userId}:algobot:history` : null;
}

function loadHistory(userId?: string | null): BotMessage[] {
  const k = storageKey(userId);
  if (!k) return [];
  try {
    const raw = localStorage.getItem(k);
    if (raw) return JSON.parse(raw);
  } catch {}
  return [];
}

function saveHistory(userId: string | null | undefined, msgs: BotMessage[]) {
  const k = storageKey(userId);
  if (!k) return;
  try {
    localStorage.setItem(k, JSON.stringify(msgs.slice(-HISTORY_LIMIT)));
  } catch {}
}

export const COST_BY_MODE = CLASSIFIER_COST;

export function useAlgoBot() {
  const { user } = useAuth();
  const { credits, fetchCredits } = useCredits();
  const { holdings: sipHoldings } = useSipHoldingsLive();
  const lastSendRef = useRef<{ key: string; ts: number } | null>(null);
  const [messages, setMessages] = useState<BotMessage[]>(() => loadHistory(user?.id));
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const userCtxRef = useRef<{ ts: number; ctx: BotFullUserContext } | null>(null);

  useEffect(() => {
    setMessages(loadHistory(user?.id));
  }, [user?.id]);

  // PERF: writing localStorage on every streamed token is the single biggest
  // source of chat jank (sync JSON.stringify of full history per token, then
  // a synchronous write that blocks the main thread for ~5-20ms on Android).
  // Skip writes entirely while streaming — flush once when streaming stops.
  useEffect(() => {
    if (streaming) return;
    saveHistory(user?.id, messages);
  }, [messages, user?.id, streaming]);

  const clearHistory = useCallback(() => {
    setMessages([]);
    const k = storageKey(user?.id);
    if (k) localStorage.removeItem(k);
  }, [user?.id]);

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  }, []);

  const send = useCallback(
    async (input: string, pickedMode: BotMode = 'chat', extraCards?: BotCard[], opts?: SendOptions) => {
      if (!input.trim() || streaming) return;
      if (!user) {
        toast.error('Please sign in to use Algo Bot');
        return;
      }
      if (!isFeatureEnabled('algo_bot_enabled', true) || isFeatureEnabled('ai_global_kill', false)) {
        toast.error('AlgoBot is temporarily disabled.');
        return;
      }

      // Duplicate-send guard (2s window for same prompt+mode).
      const dedupKey = `${pickedMode}:${input.trim()}`;
      const now = Date.now();
      if (lastSendRef.current && lastSendRef.current.key === dedupKey && now - lastSendRef.current.ts < 2000) {
        return;
      }
      lastSendRef.current = { key: dedupKey, ts: now };

      // Auto-classify the prompt and reconcile with the user's picked tier.
      const classified = classifyRequest(input);
      const mode: BotMode = reconcileMode(pickedMode, classified.mode);
      const cost = COST_BY_MODE[mode];

      if ((credits ?? 0) < cost) {
        toast.error(`Need ${cost} credit${cost > 1 ? 's' : ''} — top up to continue.`);
        return;
      }

      const userMsg: BotMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: input,
        displayText: opts?.displayText,
        ts: Date.now(),
        cost,
      };
      const assistantId = `a-${Date.now() + 1}`;
      const assistantStub: BotMessage = {
        id: assistantId,
        role: 'assistant',
        content: '',
        cards: extraCards,
        ts: Date.now() + 1,
        streaming: true,
        mode,
      };
      setMessages((prev) => [...prev, userMsg, assistantStub]);
      setStreaming(true);

      // Resolve + cache user profile/SIP context for this session (refreshes every 5 min).
      let userSummary = '';
      let displayCurrency: DisplayCurrency | undefined;
      try {
        const cached = userCtxRef.current;
        const fresh = cached && Date.now() - cached.ts < 5 * 60 * 1000 ? cached.ctx : null;
        const uctx: BotFullUserContext = fresh ?? (user?.id ? await buildUserContext(user.id) : { profile: null, sip: null });
        if (!fresh && user?.id) userCtxRef.current = { ts: Date.now(), ctx: uctx };
        displayCurrency = uctx.profile?.displayCurrency;
        userSummary = summarizeUserContextForPrompt(uctx);
      } catch {}

      const ctx = buildPortfolioContext(sipHoldings);
      const portfolioSummary = summarizeContextForPrompt(ctx, displayCurrency);
      const flags = detectRedFlags(ctx);
      const redFlagsSummary = flags.length
        ? flags.map((f) => `- [${f.severity.toUpperCase()}] ${f.title}: ${f.description}`).join('\n')
        : '';

      const history = messages
        .filter((m) => m.role !== 'system')
        .slice(-8)
        .map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }));

      const ac = new AbortController();
      abortRef.current = ac;

      try {
        const { supabase } = await import('@/integrations/supabase/client');
        const { data: { session } } = await supabase.auth.getSession();
        if (!session?.access_token) throw new Error('Not authenticated');

        const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/algo-bot`;
        const resp = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ mode, message: input, history, portfolioSummary, redFlagsSummary, userSummary }),
          signal: ac.signal,
        });

        if (!resp.ok) {
          let err = 'AI request failed';
          try { const j = await resp.json(); err = j?.message || j?.error || err; } catch {}
          if (resp.status === 402) err = 'Out of credits. Please top up.';
          if (resp.status === 429) err = 'Too many requests. Please wait.';
          throw new Error(err);
        }
        if (!resp.body) throw new Error('No response body');

        // Server confirmed deduction — instantly sync local credits from response headers.
        // Guard: only trust `X-Credits-Remaining` if it's a finite non-negative integer
        // AND not 0 unless that's plausible (i.e. user actually had `cost` credits).
        // Otherwise the rare "0" header from edge-fn fallbacks would flash credits → 0
        // for the entire stream duration until the finally-block refresh restores it.
        const remainingHeader = resp.headers.get('X-Credits-Remaining');
        const costHeader = resp.headers.get('X-Credits-Cost');
        const tierHeader = resp.headers.get('X-Ai-Tier') as BotMessage['aiTier'] | null;
        const remaining = remainingHeader ? parseInt(remainingHeader, 10) : NaN;
        const c = costHeader ? parseInt(costHeader, 10) : cost;
        const charge = Number.isNaN(c) ? cost : c;
        const prevCredits = credits ?? 0;
        const plausible = !Number.isNaN(remaining) && remaining >= 0 &&
          // Only trust 0 if the user actually had exactly `charge` credits going in.
          (remaining > 0 || prevCredits <= charge);
        if (plausible) {
          setCreditsLocal(remaining);
        } else {
          adjustCreditsLocal(-charge);
        }
        if (tierHeader) {
          setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, aiTier: tierHeader } : m)));
        }

        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let acc = '';
        let done = false;

        // No typing effect: silently accumulate the full response and reveal
        // it in one shot when streaming completes. The bubble shows the
        // animated "thinking" indicator while we wait.
        while (!done) {
          const { value, done: rDone } = await reader.read();
          if (rDone) break;
          buffer += decoder.decode(value, { stream: true });
          let nl: number;
          while ((nl = buffer.indexOf('\n')) !== -1) {
            let line = buffer.slice(0, nl);
            buffer = buffer.slice(nl + 1);
            if (line.endsWith('\r')) line = line.slice(0, -1);
            if (!line.startsWith('data: ')) continue;
            const json = line.slice(6).trim();
            if (json === '[DONE]') { done = true; break; }
            try {
              const parsed = JSON.parse(json);
              const delta = parsed.choices?.[0]?.delta?.content;
              if (delta) acc += delta;
            } catch {
              buffer = line + '\n' + buffer;
              break;
            }
          }
        }

        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: acc, streaming: false } : m)),
        );

        // After a successful credit-spending AI Bot reply, ping the ad tracker.
        // It only fires an interstitial after a randomized 2–3 requests and
        // respects the global decision engine (cooldowns, ad-free, critical
        // actions, suppression windows).
        try {
          const { trackAiBotRequestForAd } = await import('@/lib/adService');
          trackAiBotRequestForAd();
        } catch {}

      } catch (e: any) {
        if (e?.name === 'AbortError') {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, streaming: false, content: m.content || '_(stopped)_' } : m)),
          );
        } else {
          const msg = e?.message || 'Something went wrong';
          toast.error(msg);
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, streaming: false, content: `⚠️ ${msg}` } : m)),
          );
        }
      } finally {
        // Background reconcile with server (authoritative) — silent if value matches.
        refreshCredits();
        abortRef.current = null;
        setStreaming(false);
      }
    },
    [user, credits, messages, streaming, fetchCredits],
  );

  return { messages, send, streaming, cancel, clearHistory };
}
