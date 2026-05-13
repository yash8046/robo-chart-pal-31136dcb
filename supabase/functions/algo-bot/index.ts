import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { logAiUsage } from "../_shared/aiUsageLogger.ts";
import {
  authenticateRequest,
  getClientFingerprint,
  enforceLimits,
  recordAbuse,
  fetchWithTimeout,
  TimeoutError,
  newRequestId,
  checkDailyTokenQuota,
} from "../_shared/edgeGuard.ts";
import { precheckBalance, consumeAfterSuccess, aiIdempotencyKey } from "../_shared/aiCredits.ts";

const FN = "algo-bot";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY');

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}
function fpToLog(fp: any) { return { ip_hash: fp.ipHash, ua_hash: fp.uaHash, fingerprint_hash: fp.fingerprintHash, country: fp.country }; }
function fpToAbuse(fp: any) { return { ipHash: fp.ipHash, uaHash: fp.uaHash, fingerprintHash: fp.fingerprintHash, country: fp.country }; }

const SYSTEM_PROMPT = `You are Algo Bot, the AI copilot inside AlgoInsight — an Indian paper-trading and market research app.

ABSOLUTE COMPLIANCE RULES (never break):
- You are NOT a financial advisor. You provide observational, educational AI insights only.
- Never give buy/sell recommendations. Use neutral terms: LONG, SHORT, WATCH, REDUCE EXPOSURE, HOLD.
- Never guarantee returns or use phrases like "will profit", "guaranteed", "sure shot", "definitely".
- Always remind users this is for paper trading and education only when context warrants.
- Format all monetary values in Indian Rupees (₹) with Indian number formatting. Crypto and US stocks are auto-converted to INR.
- Tag every analysis as "AI Insight" when relevant.

STYLE:
- Concise, friendly, professional. Use markdown (bold, bullets, short headings) for readability.
- Be specific to the user's actual portfolio context when provided.
- If user asks about something not in their portfolio, answer educationally.
- Use simple language a beginner can understand. Explain jargon briefly.

APP KNOWLEDGE — guide users when they ask "how do I…", "where is…", or seem stuck:

Navigation (5-tab bottom bar):
- Home: market overview, watchlist, top movers, AI signals, recently viewed.
- Portfolio: paper-trading positions, P&L, performance charts, trade history, open/limit orders, SIPs, price alerts.
- Charts: full TradingView-style charting with 63 drawing tools, 30+ indicators, multi-timeframes, magnet mode, fullscreen, multi-chart split-screen comparison.
- Crypto: Binance-powered live crypto with watchlists, top movers, paper trading, fundamentals.
- Profile: account, gamification (XP, levels, achievements, daily missions, streaks), credits, region toggle (India/US), settings, notifications.

Paper Trading:
- Tap any stock/crypto → "Trade" to open a position. Choose LONG or SHORT, quantity, optional Stop-Loss / Take-Profit (bracket order), or place a Limit order that auto-executes when price is hit.
- Virtual starting balance is set on first sign-up. All P&L is virtual. Indian stocks need ".NS" suffix internally; US stocks no suffix.
- Positions update live; close from Portfolio → Positions or via SL/TP lines on the chart.

Backtest & Strategy Builder:
- Profile → Backtest: pick a symbol, timeframe, date range, and a strategy preset (EMA crossover, RSI, MACD, Bollinger, etc.). Run to get equity curve, win rate, max drawdown, Sharpe, trade list. Indicators warm up dynamically.
- Strategy Builder: combine entry/exit rules from indicators. Save and re-run on different symbols/timeframes. Export results to CSV.

AI tools:
- AI Analysis (Home/Detail page): full AI Insight with confidence gauge, technical summary, candlestick patterns, risk via Kelly Criterion + ATR. Cached 10 min.
- Explain Chart: tap on any chart for an AI-generated plain-English breakdown.
- Algo Bot (this chat): general questions, portfolio analysis, red flags, market mood, trading psychology.

Credits & Plans:
- Credits power AI features. Free daily credits via Profile → Daily Reward. Higher-cost actions (Reports) cost more credits; tier shown before sending.
- Watch a rewarded ad for bonus credits, or upgrade plan via Profile → Credits.

Personalization & Region:
- Profile → toggle India/US market. Watchlist, movers, and signals filter by active region. Crypto is global.

If asked "how to do X", give clear step-by-step navigation: e.g. "Profile tab → Backtest → pick NIFTY 50 → 1D timeframe → choose 'EMA 20/50 Crossover' → Run".
If the user asks for actions you cannot take (placing real trades, withdrawing money), explain that AlgoInsight is paper-trading only.`;

interface ReqBody {
  mode?: 'chat' | 'analyze' | 'report';
  message: string;
  history?: { role: 'user' | 'assistant'; content: string }[];
  portfolioSummary?: string;
  redFlagsSummary?: string;
}

const COST: Record<string, number> = { chat: 1, analyze: 2, report: 3 };

// ----- Server-side classifier (mirrors src/lib/algoBotClassifier.ts) -----
const ADVANCED: RegExp[] = [
  /\b(full|detailed|comprehensive|deep|in[- ]depth|complete)\s+(report|analysis|breakdown|review|plan)\b/i,
  /\b(generate|create|build|make|prepare|produce|export|download)\s+(a\s+)?(report|pdf|document|plan|strategy|summary|brief)\b/i,
  /\b(pdf|downloadable|export(ed)?\s+report)\b/i,
  /\b(trading\s+plan|investment\s+plan|action\s+plan|weekly\s+report|monthly\s+report|performance\s+report)\b/i,
  /\bcompare\b.*\b(stocks?|tickers?|symbols?|holdings?|positions?|portfolios?)\b/i,
  /\b(predict(ion)?|forecast|projection)\b/i,
  /\b(strategy\s+(builder|generation|generator|summary))\b/i,
];
const MEDIUM: RegExp[] = [
  /\b(analyze|analyse|analysis|assess|evaluate|review|audit|scan)\b/i,
  /\b(red\s*flags?|risk(s|y)?|exposure|concentration|drawdown|volatility)\b/i,
  /\b(diversif(y|ication|ied)|allocation|rebalanc(e|ing)|weighting)\b/i,
  /\b(portfolio|holdings?|positions?)\b.*\b(health|check|status|breakdown|overview|summary|underperform|losing|losses|down|gains?)\b/i,
  /\b(detect|find|identify|spot|flag)\b.*\b(red\s*flags?|risks?|issues?|problems?|concerns?)\b/i,
];
function classify(text: string, picked?: string): 'chat' | 'analyze' | 'report' {
  const order = ['chat', 'analyze', 'report'] as const;
  let auto: 'chat' | 'analyze' | 'report' = 'chat';
  if (ADVANCED.some((r) => r.test(text))) auto = 'report';
  else if (MEDIUM.some((r) => r.test(text)) || /\b(my\s+(portfolio|holdings?|positions?))\b/i.test(text)) auto = 'analyze';
  const pickedIdx = picked && order.includes(picked as any) ? order.indexOf(picked as any) : 0;
  const autoIdx = order.indexOf(auto);
  return order[Math.max(pickedIdx, autoIdx)];
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });

  try {
    if (!LOVABLE_API_KEY) {
      return new Response(JSON.stringify({ error: 'AI service not configured' }), {
        status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData } = await userClient.auth.getUser();
    if (!userData?.user?.id) {
      return new Response(JSON.stringify({ error: 'Invalid token' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const body = (await req.json()) as ReqBody;
    if (!body?.message || typeof body.message !== 'string') {
      return new Response(JSON.stringify({ error: 'message required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Server is the source of truth for pricing. Reconcile client mode with classifier.
    const mode = classify(body.message, body.mode);
    const cost = COST[mode];

    // Pre-check balance (cheap GET) to avoid calling AI when user can't pay.
    // We DO NOT deduct here — deduction happens only after AI confirms 200.

    const contextBlock = body.portfolioSummary
      ? `\n\nUSER PORTFOLIO CONTEXT (current snapshot):\n${body.portfolioSummary}`
      : '';
    const flagsBlock = body.redFlagsSummary
      ? `\n\nDETECTED RED FLAGS (rule-based pre-pass):\n${body.redFlagsSummary}`
      : '';
    const modeNote = mode === 'report'
      ? '\n\nThe user requested a DETAILED REPORT. Use markdown headings, sections, and tables. ~500 words. End with an "AI Insight — educational only" disclaimer line.'
      : mode === 'analyze'
      ? '\n\nThe user requested ANALYSIS. Be specific to their portfolio data. Use sections + bullets. ~250-300 words.'
      : '\n\nKeep replies under 150 words. Direct, friendly, educational.';

    const messages = [
      { role: 'system', content: SYSTEM_PROMPT + contextBlock + flagsBlock + modeNote },
      ...(body.history || []).slice(-8),
      { role: 'user', content: body.message },
    ];

    const model = mode === 'report' ? 'google/gemini-2.5-pro' : 'google/gemini-3-flash-preview';
    const startedAt = Date.now();
    const userId = userData.user.id;

    const aiRes = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: true }),
    });

    if (!aiRes.ok) {
      const status = aiRes.status === 429 ? 'rate_limited' : aiRes.status === 402 ? 'credits_exhausted' : 'error';
      logAiUsage({ user_id: userId, function_name: 'algo-bot', model, mode, status,
        latency_ms: Date.now() - startedAt, error: `gateway ${aiRes.status}` });
      if (aiRes.status === 429) {
        return new Response(JSON.stringify({ error: 'Rate limited. Try again in a moment.', cost: 0 }), {
          status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (aiRes.status === 402) {
        return new Response(JSON.stringify({ error: 'AI service quota exhausted. Please contact support.', cost: 0 }), {
          status: 402, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const txt = await aiRes.text();
      console.error('algo-bot AI gateway error', aiRes.status, txt);
      return new Response(JSON.stringify({ error: 'AI service error', cost: 0 }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // AI gateway responded with 200 — safe to deduct credits NOW (before streaming back).
    const deductRes = await fetch(`${SUPABASE_URL}/functions/v1/manage-credits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authHeader },
      body: JSON.stringify({ action: 'deduct', amount: cost, description: `algo-bot:${mode}` }),
    });
    const deductJson = await deductRes.json().catch(() => ({}));
    if (!deductRes.ok || deductJson?.error) {
      try { aiRes.body?.cancel(); } catch {}
      logAiUsage({ user_id: userId, function_name: 'algo-bot', model, mode, status: 'error',
        latency_ms: Date.now() - startedAt, error: deductJson?.error || 'credit deduct failed' });
      const status = deductRes.status === 403 || /insufficient/i.test(deductJson?.error || '') ? 402 : 400;
      return new Response(JSON.stringify({ error: deductJson?.error || 'Could not deduct credits', cost: 0 }), {
        status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const remainingCredits = deductJson?.credits;

    logAiUsage({ user_id: userId, function_name: 'algo-bot', model, mode, status: 'success',
      credits_cost: cost, latency_ms: Date.now() - startedAt });

    return new Response(aiRes.body, {
      headers: {
        ...corsHeaders,
        'Content-Type': 'text/event-stream',
        'X-Credits-Cost': String(cost),
        'X-Credits-Remaining': String(remainingCredits ?? ''),
        'X-Algo-Bot-Mode': mode,
      },
    });
  } catch (e) {
    console.error('algo-bot error', e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'Unknown error', cost: 0 }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
