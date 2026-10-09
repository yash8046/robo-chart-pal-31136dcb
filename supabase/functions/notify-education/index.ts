import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
// Daily 6:30 PM IST learning tip — rotates through a curated list (1 per day, deterministic by day-of-year).
// Includes deduplication via phase='education_daily' in send-push.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const TIPS: { title: string; body: string }[] = [
  { title: '🎓 What is SIP?', body: 'Systematic Investment Plans average your cost over time — small amounts, regular intervals.' },
  { title: '📐 Understanding CAGR', body: 'CAGR shows your true annual return — better than simple average for multi-year investments.' },
  { title: '⚖️ P/E Ratio basics', body: 'Price-to-Earnings tells you how much you pay per ₹1 of company profit. Lower isn\'t always better.' },
  { title: '🛡️ Diversification', body: 'Spreading investments across sectors reduces single-stock risk. Don\'t put all eggs in one basket.' },
  { title: '📊 Reading RSI', body: 'RSI above 70 = potentially overbought, below 30 = oversold. Use with other signals.' },
  { title: '🔁 What is MACD?', body: 'MACD shows momentum changes when its line crosses the signal line. Confirms trend shifts.' },
  { title: '📈 Support & Resistance', body: 'Support: price level buyers step in. Resistance: where sellers cap upside. Watch breakouts.' },
  { title: '💡 Stop-loss discipline', body: 'A stop-loss caps your downside. Define it before you enter, not after a loss.' },
  { title: '🪙 Dollar-cost averaging', body: 'Investing fixed amounts regularly smooths out volatility — especially useful in crypto.' },
  { title: '🌊 Volume confirms price', body: 'A breakout on high volume is more reliable than one on thin volume.' },
  { title: '📏 Position sizing', body: 'Risk only 1-2% of your capital per trade. Survival > big wins.' },
  { title: '🧮 Sharpe Ratio', body: 'Measures return per unit of risk. Higher = better risk-adjusted performance.' },
  { title: '🔍 Bollinger Bands', body: 'Price touching the upper band ≠ sell. Trends often ride bands. Look for context.' },
  { title: '🏦 What is dividend yield?', body: 'Annual dividend ÷ share price. A 4% yield means ₹4/year for every ₹100 invested.' },
  { title: '📅 Market timing trap', body: 'Time *in* the market beats timing the market. Long-term compounding wins.' },
  { title: '🧠 Fear & greed cycle', body: 'Markets swing on emotion. Buy when others fear, stay calm when others get greedy.' },
  { title: '🔄 Rebalancing', body: 'Periodically restore your target allocation — sells winners, buys laggards. Locks in discipline.' },
  { title: '🎯 EMA vs SMA', body: 'EMA reacts faster to recent price; SMA is smoother. Both have their place.' },
  { title: '🌐 Beta explained', body: 'Beta > 1 = stock moves more than market. Beta < 1 = less volatile. Useful for portfolio risk.' },
  { title: '📓 Journal your trades', body: 'Logging entries, exits, and reasons turns experience into a data-driven edge.' },
];

Deno.serve(async (req) => {
  // Scheduler/backend-only job: reject anonymous and ordinary signed-in callers.
  if (req.method !== "OPTIONS") {
    const denied = await rejectUntrustedJobCaller(req, corsHeaders);
    if (denied) return denied;
  }
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    // F-12: day-of-year in IST (cron fires at 13:00 UTC = 18:30 IST). Using
    // UTC would shift the tip index by 1 every Dec 31 UTC / Jan 1 IST.
    const istParts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date());
    const ist = Object.fromEntries(istParts.map((p) => [p.type, p.value])) as Record<string, string>;
    const istYear = Number(ist.year);
    const istMonth = Number(ist.month) - 1;
    const istDay = Number(ist.day);
    const start = Date.UTC(istYear, 0, 0);
    const dayOfYear = Math.floor((Date.UTC(istYear, istMonth, istDay) - start) / 86_400_000);
    const tip = TIPS[dayOfYear % TIPS.length];
    const now = new Date();

    console.log(`[notify-education] day=${dayOfYear} tip="${tip.title}" ts=${now.toISOString()}`);

    const r = await fetch(`${SUPABASE_URL}/functions/v1/send-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SERVICE_ROLE}` },
      body: JSON.stringify({
        all_users: true,
        title: tip.title, body: tip.body,
        category: 'education',
        phase: 'education_daily',
        ignore_daily_cap: true,
        dedupe_window_minutes: 720,
        data: { phase: 'education_daily', url: '/', dedupe_key: `education:daily:${dayOfYear}` },
      }),
    });
    const result = await r.json();

    console.log(`[notify-education] result=${JSON.stringify(result)}`);

    return new Response(JSON.stringify({ tip, push: result }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('[notify-education]', err);
    return new Response(JSON.stringify({ error: String((err as any)?.message || err) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
