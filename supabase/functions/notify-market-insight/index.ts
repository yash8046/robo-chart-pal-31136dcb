// Generates opening and closing bell market notifications and broadcasts via send-push.
// On closed days (weekends, holidays) sends engagement notifications instead.
// Phases: open / close. Region: IN (default) or US.
//
// Body: { phase?: 'open'|'close', region?: 'IN'|'US' }

import { getApiSetting, getYahooBase } from '../_shared/apiSettings.ts';
import { isTradingDay } from '../_shared/tradingCalendar.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

type Region = 'IN' | 'US';
type Phase = 'open' | 'close';

const NSE_POOL = [
  'RELIANCE','TCS','HDFCBANK','INFY','ICICIBANK','SBIN','BHARTIARTL','ITC',
  'KOTAKBANK','LT','AXISBANK','BAJFINANCE','MARUTI','HCLTECH','TATAMOTORS',
  'SUNPHARMA','TITAN','ADANIENT','NTPC','POWERGRID','ASIANPAINT','WIPRO',
  'JSWSTEEL','TATASTEEL','TECHM','ONGC','COALINDIA','HINDUNILVR',
];
const NSE_NAMES: Record<string, string> = {
  RELIANCE:'Reliance',TCS:'TCS',HDFCBANK:'HDFC Bank',INFY:'Infosys',ICICIBANK:'ICICI',
  SBIN:'SBI',BHARTIARTL:'Airtel',ITC:'ITC',KOTAKBANK:'Kotak',LT:'L&T',
  AXISBANK:'Axis',BAJFINANCE:'Bajaj Fin',MARUTI:'Maruti',HCLTECH:'HCL',
  TATAMOTORS:'Tata Motors',SUNPHARMA:'Sun Pharma',TITAN:'Titan',ADANIENT:'Adani Ent',
  NTPC:'NTPC',POWERGRID:'Power Grid',ASIANPAINT:'Asian Paints',WIPRO:'Wipro',
  JSWSTEEL:'JSW Steel',TATASTEEL:'Tata Steel',TECHM:'Tech M',ONGC:'ONGC',
  COALINDIA:'Coal India',HINDUNILVR:'HUL',
};

const US_POOL = [
  'AAPL','MSFT','NVDA','GOOGL','AMZN','META','TSLA','AVGO','BRK-B','JPM',
  'LLY','V','UNH','XOM','MA','HD','PG','COST','JNJ','ABBV',
  'BAC','WMT','KO','PEP','MRK','ADBE','CRM','NFLX','AMD','PFE',
];
const US_NAMES: Record<string, string> = {
  AAPL:'Apple',MSFT:'Microsoft',NVDA:'Nvidia',GOOGL:'Google',AMZN:'Amazon',
  META:'Meta',TSLA:'Tesla',AVGO:'Broadcom','BRK-B':'Berkshire',JPM:'JPMorgan',
  LLY:'Eli Lilly',V:'Visa',UNH:'UnitedHealth',XOM:'Exxon',MA:'Mastercard',
  HD:'Home Depot',PG:'P&G',COST:'Costco',JNJ:'J&J',ABBV:'AbbVie',
  BAC:'Bank of America',WMT:'Walmart',KO:'Coca-Cola',PEP:'PepsiCo',MRK:'Merck',
  ADBE:'Adobe',CRM:'Salesforce',NFLX:'Netflix',AMD:'AMD',PFE:'Pfizer',
};

// ─── US market holidays (NYSE/NASDAQ) – fixed dates + observed rules ───
// Returns true if the given date (ET timezone) is a US market holiday
function isUSMarketHoliday(date: Date): boolean {
  const etMs = date.getTime() + (-5 * 60 * 60_000); // approximate ET
  const et = new Date(etMs);
  const month = et.getUTCMonth(); // 0-indexed
  const day = et.getUTCDate();
  const dow = et.getUTCDay(); // 0=Sun

  // New Year's Day (Jan 1, observed)
  if (month === 0 && day === 1) return true;
  if (month === 0 && day === 2 && dow === 1) return true; // observed Mon

  // MLK Day (3rd Mon Jan)
  if (month === 0 && dow === 1 && day >= 15 && day <= 21) return true;

  // Presidents Day (3rd Mon Feb)
  if (month === 1 && dow === 1 && day >= 15 && day <= 21) return true;

  // Good Friday — approximate (varies by year)
  // We'll skip complex Easter calc; the function will still catch weekends

  // Memorial Day (last Mon May)
  if (month === 4 && dow === 1 && day >= 25) return true;

  // Juneteenth (Jun 19, observed)
  if (month === 5 && day === 19) return true;
  if (month === 5 && day === 20 && dow === 1) return true;
  if (month === 5 && day === 18 && dow === 5) return true;

  // Independence Day (Jul 4, observed)
  if (month === 6 && day === 4) return true;
  if (month === 6 && day === 5 && dow === 1) return true;
  if (month === 6 && day === 3 && dow === 5) return true;

  // Labor Day (1st Mon Sep)
  if (month === 8 && dow === 1 && day <= 7) return true;

  // Thanksgiving (4th Thu Nov)
  if (month === 10 && dow === 4 && day >= 22 && day <= 28) return true;

  // Christmas (Dec 25, observed)
  if (month === 11 && day === 25) return true;
  if (month === 11 && day === 26 && dow === 1) return true;
  if (month === 11 && day === 24 && dow === 5) return true;

  return false;
}

// ─── Indian market holidays (NSE/BSE) – major ones ───
function isIndianMarketHoliday(date: Date): boolean {
  const istMs = date.getTime() + (5.5 * 60 * 60_000);
  const ist = new Date(istMs);
  const month = ist.getUTCMonth();
  const day = ist.getUTCDate();

  // Republic Day
  if (month === 0 && day === 26) return true;
  // Independence Day
  if (month === 7 && day === 15) return true;
  // Gandhi Jayanti
  if (month === 9 && day === 2) return true;
  // Christmas
  if (month === 11 && day === 25) return true;

  return false;
}

function isMarketClosed(region: Region, now: Date): { closed: boolean; reason: 'weekend' | 'holiday' | null } {
  const zone = region === 'US' ? 'America/New_York' : 'Asia/Kolkata';
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short' }).format(now);
  if (weekday === 'Sat' || weekday === 'Sun') return { closed: true, reason: 'weekend' };
  // Use the shared NSE/NYSE trading-calendar so holidays like Diwali,
  // Maharashtra Day, Thanksgiving, etc. correctly suppress market-insight
  // pushes (and trigger the engagement-tip fallback instead).
  if (!isTradingDay(now.getTime(), region)) return { closed: true, reason: 'holiday' };
  return { closed: false, reason: null };
}

// ─── Engagement tips for closed days ───
const CLOSED_DAY_TIPS: { title: string; body: string; cta: string }[] = [
  { title: '📊 Markets closed — time to review!', body: 'Use the weekend to analyze your portfolio, review trades, and plan your next moves.', cta: 'Review Portfolio' },
  { title: '🧠 Sharpen your edge while markets rest', body: 'Explore chart patterns, backtest strategies, and learn new indicators in Algo Insight.', cta: 'Explore Charts' },
  { title: '📈 Weekend prep: set your watchlist', body: 'Add stocks you want to track next week. Be ready when the bell rings!', cta: 'Update Watchlist' },
  { title: '🔍 Did you check your P&L this week?', body: 'Review your simulated trades — what worked, what didn\'t? Journaling builds discipline.', cta: 'View Trade History' },
  { title: '🎯 Practice makes profit (virtual!)', body: 'Backtest a new strategy while the markets are quiet. No risk, all learning.', cta: 'Run Backtest' },
  { title: '💡 AI Insights are always available', body: 'Markets may be closed but AI analysis never sleeps. Check signals for next week.', cta: 'View AI Insights' },
  { title: '🏆 Check your achievements & level up', body: 'Have you unlocked new achievements? Complete daily missions to earn bonus XP.', cta: 'View Profile' },
  { title: '📱 Set price alerts for Monday', body: 'Don\'t miss key levels — set alerts now and get notified when markets open.', cta: 'Set Alerts' },
];

function getClosedDayTip(region: Region, reason: string): { title: string; body: string; cta: string } {
  const now = new Date();
  const seed = now.getUTCFullYear() * 366 + Math.floor((now.getTime() - Date.UTC(now.getUTCFullYear(), 0, 0)) / 86_400_000);
  const regionOffset = region === 'US' ? 3 : 0;
  const idx = (seed + regionOffset) % CLOSED_DAY_TIPS.length;
  const tip = CLOSED_DAY_TIPS[idx];

  const flag = region === 'US' ? '🇺🇸' : '🇮🇳';
  const marketName = region === 'US' ? 'US' : 'Indian';
  const closedReason = reason === 'holiday' ? 'holiday' : 'the weekend';

  return {
    title: `${flag} ${tip.title}`,
    body: `Hey {name}, ${marketName.toLowerCase()} markets are closed for ${closedReason}. ${tip.body}`,
    cta: tip.cta,
  };
}

function sparkline(seed: number, up = true) {
  return Array.from({ length: 7 }, (_, i) => Math.round((seed + i * (up ? 1.3 : -0.9) + Math.sin(i + seed) * 1.8) * 10) / 10);
}

async function fetchIndexMeta(symbol: string) {
  const r = await fetch(`${await getYahooBase()}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`,
    { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!r.ok) return null;
  const j = await r.json();
  return j?.chart?.result?.[0]?.meta ?? null;
}

async function fetchMovers(region: Region) {
  const pool = region === 'US' ? US_POOL : NSE_POOL;
  const names = region === 'US' ? US_NAMES : NSE_NAMES;
  const suffix = region === 'US' ? '' : '.NS';
  const symbols = pool.map((s) => `${s}${suffix}`).join(',');
  const url = `${await getYahooBase()}/v8/finance/spark?symbols=${symbols}&range=1d&interval=1d`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });

  const results: { symbol: string; name: string; change: number }[] = [];
  if (res.ok) {
    const data = await res.json();
    for (const sym of pool) {
      const yahooSym = `${sym}${suffix}`;
      const entry = data?.[yahooSym];
      if (!entry) continue;
      const closeArr: number[] = (entry.close || []).filter((v: any) => typeof v === 'number' && isFinite(v));
      const last = closeArr.length ? closeArr[closeArr.length - 1] : null;
      const prev = entry.previousClose ?? entry.chartPreviousClose ?? null;
      if (last && prev && prev > 0) {
        results.push({ symbol: sym, name: names[sym] || sym, change: ((last - prev) / prev) * 100 });
      }
    }
  }
  results.sort((a, b) => b.change - a.change);

  let idx1Price: number | null = null, idx1Change: number | null = null;
  let idx2Price: number | null = null, idx2Change: number | null = null;
  try {
    const [a, b] = region === 'US'
      ? await Promise.all([fetchIndexMeta('^GSPC'), fetchIndexMeta('^IXIC')]) // S&P 500, NASDAQ
      : await Promise.all([fetchIndexMeta('^NSEI'), fetchIndexMeta('^BSESN')]); // NIFTY, SENSEX
    idx1Price = typeof a?.regularMarketPrice === 'number' ? a.regularMarketPrice : null;
    idx2Price = typeof b?.regularMarketPrice === 'number' ? b.regularMarketPrice : null;
    const aPrev = a?.previousClose ?? a?.chartPreviousClose;
    const bPrev = b?.previousClose ?? b?.chartPreviousClose;
    if (idx1Price && aPrev && aPrev > 0) idx1Change = ((idx1Price - aPrev) / aPrev) * 100;
    if (idx2Price && bPrev && bPrev > 0) idx2Change = ((idx2Price - bPrev) / bPrev) * 100;
  } catch {}

  return {
    gainers: results.slice(0, 3),
    losers: results.slice(-3).reverse(),
    idx1Price, idx1Change, idx2Price, idx2Change,
  };
}

async function aiSummary(phase: Phase, region: Region, movers: any) {
  const apiKey = Deno.env.get('LOVABLE_API_KEY');
  const titlePrefix = phase === 'open' ? 'Opening bell' : 'Closing bell';
  const flag = region === 'US' ? '🇺🇸' : '🇮🇳';
  const idx1Name = region === 'US' ? 'S&P 500' : 'NIFTY';
  const idx2Name = region === 'US' ? 'NASDAQ' : 'SENSEX';
  const fmtIdx = (v: number | null) => typeof v === 'number'
    ? (region === 'US' ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : Math.round(v).toLocaleString('en-IN'))
    : 'unavailable';
  const idx1Txt = movers.idx1Change !== null
    ? `${idx1Name} ${fmtIdx(movers.idx1Price)} (${movers.idx1Change >= 0 ? '+' : ''}${movers.idx1Change.toFixed(2)}%)`
    : `${idx1Name} ${fmtIdx(movers.idx1Price)}`;
  const idx2Txt = movers.idx2Change !== null
    ? `${idx2Name} ${fmtIdx(movers.idx2Price)} (${movers.idx2Change >= 0 ? '+' : ''}${movers.idx2Change.toFixed(2)}%)`
    : `${idx2Name} ${fmtIdx(movers.idx2Price)}`;
  const primaryChange = movers.idx1Change ?? movers.idx2Change;
  const topGain = movers.gainers[0];
  const topLose = movers.losers[0];
  const symbols = [topGain?.symbol, topLose?.symbol].filter(Boolean);

  // High-retention fallback: one standout instead of dense list.
  const star = topGain && topLose
    ? (Math.abs(topGain.change) >= Math.abs(topLose.change) ? topGain : topLose)
    : (topGain || topLose);
  const starName = star?.name || star?.symbol || '';
  const starCh = star?.change ?? 0;
  const starSign = starCh >= 0 ? '+' : '';
  const fallbackTitle = phase === 'open'
    ? (starName ? `${flag} 🔔 ${starName} kicks off the bell for {name}` : `${flag} 🔔 ${titlePrefix} for {name}`)
    : (starName ? `${flag} 🔔 ${starName} closes loud for {name}` : `${flag} 🔔 ${titlePrefix} for {name}`);
  const fallbackBody = star
    ? `${starName} ${starSign}${starCh.toFixed(2)}% · ${idx1Name} ${movers.idx1Change !== null ? `${movers.idx1Change >= 0 ? '+' : ''}${movers.idx1Change.toFixed(2)}%` : 'flat'}. Tap to see what's driving it.`
    : `${idx1Txt} · ${idx2Txt}.`;

  const fallback = {
    title: fallbackTitle.slice(0, 70),
    body: fallbackBody.slice(0, 178),
    change: typeof primaryChange === 'number' ? primaryChange : null,
    badge: phase === 'open' ? 'Open' : 'Close',
    importance: Math.min(99, Math.max(60, Math.round(Math.abs(primaryChange ?? 0) * 16 + 60))),
    symbols,
    dedupe_key: `${region}:${phase}:bell`,
    sparkline: sparkline(Math.abs(primaryChange ?? 1) + 3, (primaryChange ?? 0) >= 0),
  };

  if (!apiKey) return fallback;

  // Detect unfilled placeholders so we never ship the AI's template tokens.
  const looksLikePlaceholder = (s: string) =>
    /\[[^\]]+\]|\bX\.X+\b|\bY\.Y+\b|\{(?!name\})[^}]+\}|\bTop\s+(Gainer|Loser)\s+Name\b/i.test(s);

  try {
    const marketName = region === 'US' ? 'US' : 'Indian';
    const gainersList = movers.gainers.map((g: any) => `${g.name} ${g.change >= 0 ? '+' : ''}${g.change.toFixed(2)}%`).join(', ');
    const losersList = movers.losers.map((l: any) => `${l.name} ${l.change.toFixed(2)}%`).join(', ');

    const prompt = `You are a non-advisory market commentator for ${marketName} stocks. Write ONE high-retention push notification that maximises tap-rate.
Phase: ${titlePrefix} (${region})
${idx1Txt}
${idx2Txt}
Top gainers: ${gainersList}
Top losers: ${losersList}

Return STRICT JSON: {"title":"...","body":"..."}
- title: max 55 chars. MUST contain the literal token {name} (no replacement). Lead with one standout name or a curiosity hook (e.g. "${star?.name ?? ''} stealing the spotlight", "${idx1Name} kicks off the bell"). Include the ${flag} flag emoji and one bell emoji 🔔.
- body: max 160 chars, single sentence. Mention ONE standout (prefer "${star?.name ?? ''}") with its REAL % move plus one index level (${idx1Name} OR ${idx2Name}). End with a curiosity tail like "See what's driving the move." Avoid listing more than 2 names.
- ABSOLUTELY FORBIDDEN: square brackets like [Top Gainer Name], the strings "X.XX", "Y.YY", "Top Gainer Name", "Top Loser Name", or any other placeholder tokens. Use real values only.
- Observational tone. No advice, no buy/sell/target/stop verbs, no profit promises.`;


    const r = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: (await getApiSetting('MODEL_NOTIFY_INSIGHT')) || 'google/gemini-2.5-flash-lite',
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
      }),
    });
    if (!r.ok) return fallback;
    const j = await r.json();
    const txt = j.choices?.[0]?.message?.content;
    if (!txt) return fallback;
    const parsed = JSON.parse(txt);
    if (!parsed?.title || !parsed?.body) return fallback;

    let aiTitle = String(parsed.title).slice(0, 70);
    let aiBody = String(parsed.body).slice(0, 180);

    // Reject AI output containing unfilled placeholders.
    if (looksLikePlaceholder(aiTitle) || looksLikePlaceholder(aiBody)) {
      console.warn('[notify-market-insight] AI returned placeholders, using fallback');
      return fallback;
    }

    // Ensure {name} token is present in title for personalization.
    if (!aiTitle.includes('{name}')) {
      aiTitle = `${aiTitle} for {name}`.slice(0, 70);
    }

    return { ...fallback, title: aiTitle, body: aiBody };
  } catch (e) {
    console.warn('[notify-market-insight] AI failed', e);
    return fallback;
  }
}

function detectPhase(): Phase {
  const istMin = (new Date().getUTCHours() * 60 + new Date().getUTCMinutes() + 330) % 1440;
  return istMin < 12 * 60 ? 'open' : 'close';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    let phase: Phase = detectPhase();
    let region: Region = 'IN';
    try {
      const b = await req.json();
      if (b?.phase && ['open', 'close'].includes(b.phase)) phase = b.phase;
      if (b?.region && ['IN', 'US'].includes(b.region)) region = b.region;
    } catch {}

    const now = new Date();
    const closedStatus = isMarketClosed(region, now);

    console.log(`[notify-market-insight] region=${region} phase=${phase} closed=${closedStatus.closed} reason=${closedStatus.reason} ts=${now.toISOString()}`);

    // ─── Closed day: send engagement notification instead ───
    if (closedStatus.closed) {
      const tip = getClosedDayTip(region, closedStatus.reason!);
      const dedupe_key = `${region}:closed:${closedStatus.reason}`;

      const r = await fetch(`${SUPABASE_URL}/functions/v1/send-push`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SERVICE_ROLE}` },
        body: JSON.stringify({
          all_users: true,
          title: tip.title,
          body: tip.body,
          category: 'market_insight',
          phase: `${region.toLowerCase()}_closed_${closedStatus.reason}`,
          market_region: region,
          ignore_daily_cap: true,
          dedupe_window_minutes: 720, // 12h window to avoid double on same day
          data: {
            region, phase: `${region.toLowerCase()}_closed`,
            url: '/',
            badge: closedStatus.reason === 'holiday' ? 'Holiday' : 'Weekend',
            importance: 50,
            change: null,
            symbols: [],
            dedupe_key,
            cta: tip.cta,
            type: 'insight',
          },
        }),
      });
      const result = await r.json();
      console.log(`[notify-market-insight] CLOSED DAY ${region} result=${JSON.stringify(result)}`);

      return new Response(JSON.stringify({ region, phase, closed: true, reason: closedStatus.reason, push: result }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ─── Normal trading day: send bell notification ───
    const movers = await fetchMovers(region);
    const insight = await aiSummary(phase, region, movers);

    const r = await fetch(`${SUPABASE_URL}/functions/v1/send-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SERVICE_ROLE}` },
      body: JSON.stringify({
        all_users: true,
        title: insight.title,
        body: insight.body,
        category: 'market_insight',
        phase: `${region.toLowerCase()}_${phase}`,
        market_region: region,
        ignore_daily_cap: true,
        dedupe_window_minutes: 360,
        data: {
          region, phase,
          url: '/',
          badge: insight.badge,
          importance: insight.importance,
          change: insight.change,
          symbols: insight.symbols,
          sparkline: insight.sparkline,
          dedupe_key: insight.dedupe_key,
          cta: 'Tap to view full analysis',
        },
      }),
    });
    const result = await r.json();
    console.log(`[notify-market-insight] region=${region} phase=${phase} result=${JSON.stringify(result)}`);

    return new Response(JSON.stringify({ region, phase, push: result }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('[notify-market-insight]', err);
    return new Response(JSON.stringify({ error: String((err as any)?.message || err) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
