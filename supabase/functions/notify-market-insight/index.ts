// Generates opening and closing bell market notifications and broadcasts via send-push.
// Phases: open (9:30 AM IST), close (3:30 PM IST)
//
// Body: { phase?: 'open'|'close' } — auto-detects from IST hour if not provided.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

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

type Phase = 'open' | 'close';

type NotificationKind = 'summary' | 'gainers' | 'losers' | 'trending' | 'insight';

const PHASE_CONFIG: Record<Phase, { label: string; emoji: string; prompt: string; mix: NotificationKind[] }> = {
  open: {
    label: 'Opening Bell',
    emoji: '🔔',
    prompt: 'Opening bell update: state current NIFTY and SENSEX prices with early market tone.',
    mix: ['summary'],
  },
  close: {
    label: 'Closing Bell',
    emoji: '🔔',
    prompt: 'Closing bell update: state closing NIFTY and SENSEX prices with final market tone.',
    mix: ['summary'],
  },
};

function sparkline(seed: number, up = true) {
  return Array.from({ length: 7 }, (_, i) => Math.round((seed + i * (up ? 1.3 : -0.9) + Math.sin(i + seed) * 1.8) * 10) / 10);
}

function selectKind(phase: Phase): NotificationKind {
  const mix = PHASE_CONFIG[phase].mix;
  const day = Math.floor((Date.now() + 330 * 60_000) / 86_400_000);
  return mix[day % mix.length];
}

async function fetchMovers() {
  const symbols = NSE_POOL.map((s) => `${s}.NS`).join(',');
  const url = `https://query1.finance.yahoo.com/v8/finance/spark?symbols=${symbols}&range=1d&interval=1d`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });

  const results: { symbol: string; name: string; change: number }[] = [];

  if (res.ok) {
    const data = await res.json();
    for (const sym of NSE_POOL) {
      const yahooSym = `${sym}.NS`;
      const entry = data?.[yahooSym];
      if (!entry) continue;
      const closeArr: number[] = (entry.close || []).filter(
        (v: any) => typeof v === 'number' && isFinite(v),
      );
      const last = closeArr.length ? closeArr[closeArr.length - 1] : null;
      const prev = entry.previousClose ?? entry.chartPreviousClose ?? null;
      if (last && prev && prev > 0) {
        results.push({ symbol: sym, name: NSE_NAMES[sym] || sym, change: ((last - prev) / prev) * 100 });
      }
    }
  }
  results.sort((a, b) => b.change - a.change);

  let niftyPrice: number | null = null;
  let niftyChange: number | null = null;
  let sensexPrice: number | null = null;
  let sensexChange: number | null = null;
  try {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/^NSEI,^BSESN?interval=1d&range=5d`,
      { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (r.ok) {
      const j = await r.json();
      const indexMeta = (symbol: string) => j?.chart?.result?.find((row: any) => row?.meta?.symbol === symbol)?.meta;
      const nifty = indexMeta('^NSEI') ?? j?.chart?.result?.[0]?.meta;
      const sensex = indexMeta('^BSESN') ?? j?.chart?.result?.[1]?.meta;
      niftyPrice = typeof nifty?.regularMarketPrice === 'number' ? nifty.regularMarketPrice : null;
      sensexPrice = typeof sensex?.regularMarketPrice === 'number' ? sensex.regularMarketPrice : null;
      const niftyPrev = nifty?.previousClose ?? nifty?.chartPreviousClose;
      const sensexPrev = sensex?.previousClose ?? sensex?.chartPreviousClose;
      if (niftyPrice && niftyPrev && niftyPrev > 0) niftyChange = ((niftyPrice - niftyPrev) / niftyPrev) * 100;
      if (sensexPrice && sensexPrev && sensexPrev > 0) sensexChange = ((sensexPrice - sensexPrev) / sensexPrev) * 100;
    }
  } catch {}

  return { gainers: results.slice(0, 3), losers: results.slice(-3).reverse(), niftyPrice, niftyChange, sensexPrice, sensexChange };
}

async function aiSummary(phase: Phase, movers: any, kind: NotificationKind): Promise<{ title: string; body: string; change: number | null; badge: string; importance: number; symbols: string[]; dedupe_key: string; sparkline: number[] }> {
  const apiKey = Deno.env.get('LOVABLE_API_KEY');
  const cfg = PHASE_CONFIG[phase];
  const niftyTxt = movers.niftyChange !== null
    ? `NIFTY ${movers.niftyChange >= 0 ? '+' : ''}${movers.niftyChange.toFixed(2)}%`
    : 'NIFTY data unavailable';
  const topGain = movers.gainers[0];
  const topLose = movers.losers[0];

  const primary = kind === 'losers' ? topLose : topGain;
  const change = kind === 'summary' ? movers.niftyChange : primary?.change ?? movers.niftyChange;
  const symbols = [topGain?.symbol, topLose?.symbol].filter(Boolean);
  const fallback = {
    title: kind === 'gainers' && movers.gainers.length
      ? `🚀 Top Movers Today`
      : kind === 'losers' && movers.losers.length
        ? `⚠️ Pressure List`
        : kind === 'trending'
          ? `🔥 Trending Stocks`
          : kind === 'insight'
            ? `💡 Quick Insight`
            : `${cfg.emoji} Market Summary`,
    body: topGain && topLose
      ? kind === 'gainers'
        ? movers.gainers.map((g: any) => `${g.name} +${g.change.toFixed(1)}%`).join(', ')
        : kind === 'losers'
          ? movers.losers.map((l: any) => `${l.name} ${l.change.toFixed(1)}%`).join(', ')
          : kind === 'insight'
            ? `${topGain.name} showing strength while ${topLose.name} stays weak`
            : `${niftyTxt} · ${topGain.name} leads, ${topLose.name} lags`
      : 'Markets active — tap for full analysis.',
    change: typeof change === 'number' ? change : null,
    badge: kind === 'gainers' || kind === 'trending' ? 'Hot' : kind === 'losers' ? 'Breaking' : kind === 'insight' ? 'Insight' : 'Summary',
    importance: Math.min(99, Math.max(55, Math.round(Math.abs(change ?? 0) * 16 + (kind === 'insight' ? 12 : 0) + 60))),
    symbols,
    dedupe_key: `${phase}:${kind}:${primary?.symbol || 'index'}`,
    sparkline: sparkline(Math.abs(change ?? 1) + 3, (change ?? 0) >= 0),
  };

  if (!apiKey) return fallback;

  try {
    const prompt = `You are a non-advisory market commentator for Indian stocks. Write a single high-retention push notification.
Phase: ${cfg.label}
Notification type: ${kind}
Context: ${cfg.prompt}
${niftyTxt}
Top gainers: ${movers.gainers.map((g: any) => `${g.name} ${g.change >= 0 ? '+' : ''}${g.change.toFixed(1)}%`).join(', ')}
Top losers: ${movers.losers.map((l: any) => `${l.name} ${l.change.toFixed(1)}%`).join(', ')}

Return STRICT JSON: {"title":"...","body":"..."}
- title: max 50 chars, start with one emoji (${cfg.emoji} 📈 🔔), include NIFTY %.
- body: max 95 chars, mention 1-3 stocks with %. Observational tone, no advice, no buy/sell/target words.
- Avoid repetitive index-only text unless NIFTY move is high impact.`;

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
    if (parsed.title && parsed.body) return { ...fallback, title: String(parsed.title).slice(0, 60), body: String(parsed.body).slice(0, 110) };
    return fallback;
  } catch (e) {
    console.warn('[notify-market-insight] AI failed', e);
    return fallback;
  }
}

function detectPhase(): Phase {
  const istMin = (new Date().getUTCHours() * 60 + new Date().getUTCMinutes() + 330) % 1440;
  const istHour = Math.floor(istMin / 60);
  if (istHour < 10) return 'pre_market';
  if (istHour < 15) return 'midday';
  return 'close';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    let phase: Phase = detectPhase();
    try {
      const b = await req.json();
      if (b?.phase && ['pre_market', 'midday', 'close'].includes(b.phase)) phase = b.phase;
    } catch {}

    console.log(`[notify-market-insight] phase=${phase} ts=${new Date().toISOString()}`);

    const movers = await fetchMovers();
    const kind = selectKind(phase);
    const insight = await aiSummary(phase, movers, kind);
    const { title, body } = insight;

    const r = await fetch(`${SUPABASE_URL}/functions/v1/send-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SERVICE_ROLE}` },
      body: JSON.stringify({
        all_users: true,
        title, body,
        category: 'market_insight',
        phase,
        ignore_daily_cap: true,
        dedupe_window_minutes: 360,
        data: {
          phase,
          type: kind,
          url: '/',
          badge: insight.badge,
          importance: insight.importance,
          change: insight.change,
          symbols: insight.symbols,
          sparkline: insight.sparkline,
          dedupe_key: insight.dedupe_key,
          cta: 'Tap to view full analysis',
          snapshot: { NIFTY: movers.niftyChange, SENSEX: null, BANKNIFTY: null },
        },
      }),
    });
    const result = await r.json();

    console.log(`[notify-market-insight] phase=${phase} result=${JSON.stringify(result)}`);

    return new Response(JSON.stringify({ phase, title, body, push: result }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('[notify-market-insight]', err);
    return new Response(JSON.stringify({ error: String((err as any)?.message || err) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
