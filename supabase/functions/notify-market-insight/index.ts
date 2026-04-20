// Generates a daily market insight (open at 09:00 IST, close at 15:30 IST)
// and broadcasts to all opted-in users via send-push.
// Uses ONE AI summary per run, broadcast to all (cost-optimized).
//
// Body: { phase?: 'open'|'close' }  — auto-detects from IST hour if not provided.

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

async function fetchMovers() {
  const symbols = NSE_POOL.map((s) => `${s}.NS`).join(',');
  const url = `https://query1.finance.yahoo.com/v8/finance/spark?symbols=${symbols}&range=1d&interval=1d`;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
  if (!res.ok) return { gainers: [], losers: [], niftyChange: null as number | null };

  const data = await res.json();
  const results: { symbol: string; name: string; change: number }[] = [];
  for (const sym of NSE_POOL) {
    const yahooSym = `${sym}.NS`;
    const sparkData = data?.spark?.result?.find((r: any) => r.symbol === yahooSym);
    if (!sparkData?.response?.[0]) continue;
    const meta = sparkData.response[0].meta;
    const price = meta?.regularMarketPrice;
    const prev = meta?.previousClose || meta?.chartPreviousClose;
    if (price && prev > 0) {
      results.push({ symbol: sym, name: NSE_NAMES[sym] || sym, change: ((price - prev) / prev) * 100 });
    }
  }
  results.sort((a, b) => b.change - a.change);

  // NIFTY 50 index
  let niftyChange: number | null = null;
  try {
    const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/^NSEI?interval=1d&range=1d`,
      { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (r.ok) {
      const j = await r.json();
      const m = j?.chart?.result?.[0]?.meta;
      if (m?.regularMarketPrice && m?.previousClose) {
        niftyChange = ((m.regularMarketPrice - m.previousClose) / m.previousClose) * 100;
      }
    }
  } catch {}

  return {
    gainers: results.slice(0, 3),
    losers: results.slice(-3).reverse(),
    niftyChange,
  };
}

async function aiSummary(phase: 'open' | 'close', movers: any): Promise<{ title: string; body: string }> {
  const apiKey = Deno.env.get('LOVABLE_API_KEY');
  const phaseLabel = phase === 'open' ? 'Market Open' : 'Closing Bell';
  const niftyTxt = movers.niftyChange !== null
    ? `NIFTY ${movers.niftyChange >= 0 ? '+' : ''}${movers.niftyChange.toFixed(2)}%`
    : 'NIFTY data unavailable';
  const topGain = movers.gainers[0];
  const topLose = movers.losers[0];

  // Templated fallback
  const fallback = {
    title: phase === 'open' ? `📈 ${phaseLabel}: ${niftyTxt}` : `📊 ${phaseLabel}: ${niftyTxt}`,
    body: topGain && topLose
      ? `${topGain.name} ${topGain.change >= 0 ? '+' : ''}${topGain.change.toFixed(1)}%, ${topLose.name} ${topLose.change.toFixed(1)}%`
      : 'Markets active — open the app to see top movers.',
  };

  if (!apiKey) return fallback;

  try {
    const prompt = `You are a non-advisory market commentator for Indian stocks. Write a single push notification.
Phase: ${phaseLabel}
${niftyTxt}
Top gainers: ${movers.gainers.map((g: any) => `${g.name} ${g.change >= 0 ? '+' : ''}${g.change.toFixed(1)}%`).join(', ')}
Top losers: ${movers.losers.map((l: any) => `${l.name} ${l.change.toFixed(1)}%`).join(', ')}

Return STRICT JSON: {"title":"...","body":"..."}
- title: max 50 chars, start with one emoji (📈 📊 🔔), include NIFTY %.
- body: max 90 chars, mention 1-2 stocks with %. Observational tone, no advice, no buy/sell/target words.`;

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
    if (parsed.title && parsed.body) return { title: String(parsed.title).slice(0, 60), body: String(parsed.body).slice(0, 110) };
    return fallback;
  } catch (e) {
    console.warn('[notify-market-insight] AI failed', e);
    return fallback;
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

    let phase: 'open' | 'close' = 'open';
    try {
      const body = await req.json();
      if (body?.phase === 'close') phase = 'close';
    } catch {
      // Auto-detect: IST hour
      const istMin = (new Date().getUTCHours() * 60 + new Date().getUTCMinutes() + 330) % 1440;
      const istHour = Math.floor(istMin / 60);
      phase = istHour >= 14 ? 'close' : 'open';
    }

    const movers = await fetchMovers();
    const { title, body } = await aiSummary(phase, movers);

    // Forward to send-push (broadcast to all users opted-in to market_insights)
    const r = await fetch(`${SUPABASE_URL}/functions/v1/send-push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${SERVICE_ROLE}` },
      body: JSON.stringify({
        all_users: true,
        title, body,
        category: 'market_insight',
        data: { phase, url: '/' },
      }),
    });
    const result = await r.json();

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
