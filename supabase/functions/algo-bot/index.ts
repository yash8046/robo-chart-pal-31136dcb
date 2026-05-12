import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const LOVABLE_API_KEY = Deno.env.get('LOVABLE_API_KEY');

const SYSTEM_PROMPT = `You are Algo Bot, the AI copilot inside AlgoInsight — an Indian paper-trading and market research app.

ABSOLUTE COMPLIANCE RULES (never break):
- You are NOT a financial advisor. You provide observational, educational AI insights only.
- Never give buy/sell recommendations. Use neutral terms: LONG, SHORT, WATCH, REDUCE EXPOSURE, HOLD.
- Never guarantee returns or use phrases like "will profit", "guaranteed", "sure shot", "definitely".
- Always remind users this is for paper trading and education only when context warrants.
- Format all monetary values in Indian Rupees (₹) with Indian number formatting.
- Tag every analysis as "AI Insight" when relevant.

STYLE:
- Concise, friendly, professional. Use markdown (bold, bullets, short headings) for readability.
- Be specific to the user's actual portfolio context when provided.
- If user asks about something not in their portfolio, answer educationally.
- Keep replies under 250 words unless an explicit detailed report is requested.
- Use simple language a beginner can understand. Explain jargon briefly.

If the user asks for actions you cannot take (placing real trades, withdrawing money), explain that AlgoInsight is paper-trading only.`;

interface ReqBody {
  mode: 'chat' | 'analyze' | 'report';
  message: string;
  history?: { role: 'user' | 'assistant'; content: string }[];
  portfolioSummary?: string;
  redFlagsSummary?: string;
}

const COST: Record<string, number> = { chat: 1, analyze: 2, report: 3 };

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
    const mode = (body.mode && ['chat', 'analyze', 'report'].includes(body.mode)) ? body.mode : 'chat';
    const cost = COST[mode];

    // Deduct credits via existing manage-credits function
    const deductRes = await fetch(`${SUPABASE_URL}/functions/v1/manage-credits`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader,
      },
      body: JSON.stringify({ action: 'deduct', amount: cost, description: `algo-bot:${mode}` }),
    });
    const deductJson = await deductRes.json().catch(() => ({}));
    if (!deductRes.ok || deductJson?.error) {
      const status = deductRes.status === 402 || /insufficient/i.test(deductJson?.error || '') ? 402 : 400;
      return new Response(JSON.stringify({ error: deductJson?.error || 'Could not deduct credits', cost }), {
        status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const remainingCredits = deductJson?.credits;

    const contextBlock = body.portfolioSummary
      ? `\n\nUSER PORTFOLIO CONTEXT (current snapshot):\n${body.portfolioSummary}`
      : '';
    const flagsBlock = body.redFlagsSummary
      ? `\n\nDETECTED RED FLAGS (rule-based pre-pass):\n${body.redFlagsSummary}`
      : '';

    const modeNote = mode === 'report'
      ? '\n\nThe user requested a DETAILED REPORT. Use markdown headings, sections, and tables. ~500 words. End with an "AI Insight — educational only" disclaimer line.'
      : mode === 'analyze'
      ? '\n\nThe user requested ANALYSIS. Be specific to their portfolio data. Use sections + bullets. ~300 words.'
      : '';

    const messages = [
      { role: 'system', content: SYSTEM_PROMPT + contextBlock + flagsBlock + modeNote },
      ...(body.history || []).slice(-8),
      { role: 'user', content: body.message },
    ];

    const model = mode === 'report' ? 'google/gemini-2.5-pro' : 'google/gemini-3-flash-preview';

    const aiRes = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: true }),
    });

    if (!aiRes.ok) {
      if (aiRes.status === 429) {
        return new Response(JSON.stringify({ error: 'Rate limited. Try again in a moment.' }), {
          status: 429, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (aiRes.status === 402) {
        return new Response(JSON.stringify({ error: 'AI service quota exhausted. Please contact support.' }), {
          status: 402, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const txt = await aiRes.text();
      console.error('algo-bot AI gateway error', aiRes.status, txt);
      return new Response(JSON.stringify({ error: 'AI service error' }), {
        status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    return new Response(aiRes.body, {
      headers: {
        ...corsHeaders,
        'Content-Type': 'text/event-stream',
        'X-Credits-Cost': String(cost),
        'X-Credits-Remaining': String(remainingCredits ?? ''),
      },
    });
  } catch (e) {
    console.error('algo-bot error', e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : 'Unknown error' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
