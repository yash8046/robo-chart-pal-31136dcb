// Generates opening and closing bell market notifications and broadcasts via send-push.
// Phases: open / close. Region: IN (default) or US.
//
// Body: { phase?: 'open'|'close', region?: 'IN'|'US' }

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

function sparkline(seed: number, up = true) {
  return Array.from({ length: 7 }, (_, i) => Math.round((seed + i * (up ? 1.3 : -0.9) + Math.sin(i + seed) * 1.8) * 10) / 10);
}

async function fetchIndexMeta(symbol: string) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`,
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
  const url = `https://query1.finance.yahoo.com/v8/finance/spark?symbols=${symbols}&range=1d&interval=1d`;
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
  const titlePrefix = phase === 'open' ? 'Opening Bell' : 'Closing Bell';
  const flag = region === 'US' ? '🇺🇸' : '🇮🇳';
  const idx1Name = region === 'US' ? 'S&P 500' : 'NIFTY';
  const idx2Name = region === 'US' ? 'NASDAQ' : 'SENSEX';
  const currency = region === 'US' ? '$' : '';
  const fmtIdx = (v: number | null) => typeof v === 'number'
    ? (region === 'US' ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : Math.round(v).toLocaleString('en-IN'))
    : 'unavailable';
  const idx1Txt = movers.idx1Change !== null
    ? `${idx1Name} ${fmtIdx(movers.idx1Price)} (${movers.idx1Change >= 0 ? '+' : ''}${movers.idx1Change.toFixed(2)}%)`
    : `${idx1Name} ${fmtIdx(movers.idx1Price)}`;
  const idx2Txt = movers.idx2Change !== null
    ? `${idx2Name} ${fmtIdx(movers.idx2Price)} (${movers.idx2Change >= 0 ? '+' : ''}${movers.idx2Change.toFixed(2)}%)`
    : `${idx2Name} ${fmtIdx(movers.idx2Price)}`;
  const bellBody = `${idx1Txt} · ${idx2Txt}`;
  const primaryChange = movers.idx1Change ?? movers.idx2Change;
  const topGain = movers.gainers[0];
  const topLose = movers.losers[0];
  const symbols = [topGain?.symbol, topLose?.symbol].filter(Boolean);

  const fallback = {
    title: `${flag} 🔔 ${titlePrefix}`,
    body: bellBody + (topGain && topLose
      ? ` · Top: ${topGain.name} +${topGain.change.toFixed(1)}%, ${topLose.name} ${topLose.change.toFixed(1)}%`
      : ''),
    change: typeof primaryChange === 'number' ? primaryChange : null,
    badge: phase === 'open' ? 'Open' : 'Close',
    importance: Math.min(99, Math.max(60, Math.round(Math.abs(primaryChange ?? 0) * 16 + 60))),
    symbols,
    dedupe_key: `${region}:${phase}:bell`,
    sparkline: sparkline(Math.abs(primaryChange ?? 1) + 3, (primaryChange ?? 0) >= 0),
  };

  if (!apiKey) return { ...fallback, body: fallback.body.slice(0, 160) };

  try {
    const marketName = region === 'US' ? 'US' : 'Indian';
    const prompt = `You are a non-advisory market commentator for ${marketName} stocks. Write ONE high-retention push notification.
Phase: ${titlePrefix} (${region})
${idx1Txt}
${idx2Txt}
Top gainers: ${movers.gainers.map((g: any) => `${g.name} ${g.change >= 0 ? '+' : ''}${g.change.toFixed(1)}%`).join(', ')}
Top losers: ${movers.losers.map((l: any) => `${l.name} ${l.change.toFixed(1)}%`).join(', ')}

Return STRICT JSON: {"title":"...","body":"..."}
- title: max 55 chars, start with ${flag} 🔔 and say ${titlePrefix}.
- body: max 150 chars, MUST include both ${idx1Name} and ${idx2Name} levels AND mention the top gainer and top loser by name with %. Observational tone, no advice, no buy/sell/target words.`;

    const r = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash-lite',
        messages: [{ role: 'user', content: prompt }],
        response_format: { type: 'json_object' },
      }),
    });
    if (!r.ok) return fallback;
    const j = await r.json();
    const txt = j.choices?.[0]?.message?.content;
    if (!txt) return fallback;
    const parsed = JSON.parse(txt);
    if (parsed.title && parsed.body) return { ...fallback, title: String(parsed.title).slice(0, 70), body: String(parsed.body).slice(0, 160) };
    return fallback;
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

    console.log(`[notify-market-insight] region=${region} phase=${phase} ts=${new Date().toISOString()}`);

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
