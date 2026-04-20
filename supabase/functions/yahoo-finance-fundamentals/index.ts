import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { symbol } = await req.json();
    if (!symbol) {
      return new Response(JSON.stringify({ error: "symbol required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Yahoo uses dashes, not dots, for share-class tickers (BRK.B → BRK-B).
    // Mirror the alias map from yahoo-finance/index.ts so fundamentals
    // never get a 404 for known renames/share-classes.
    const SYMBOL_ALIAS: Record<string, string> = {
      'BRK.B': 'BRK-B',
      'BRK.A': 'BRK-A',
      'BRK.B.NS': 'BRK-B',
      'BRK.A.NS': 'BRK-A',
      'BF.B': 'BF-B',
      'BF.A': 'BF-A',
      'SQ': 'XYZ',
      'FB': 'META',
    };
    const resolvedSymbol = SYMBOL_ALIAS[symbol] || symbol;

    const modules = "summaryDetail,defaultKeyStatistics,assetProfile,financialData";
    const encodedSymbol = encodeURIComponent(resolvedSymbol);
    const requestHeaders = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    };

    const fetchJson = async (url: string) => {
      const response = await fetch(url, { headers: requestHeaders });
      if (!response.ok) return null;
      return response.json().catch(() => null);
    };

    let result: any = null;

    for (const url of [
      `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodedSymbol}?modules=${modules}`,
      `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodedSymbol}?modules=${modules}`,
    ]) {
      const data = await fetchJson(url);
      result = data?.quoteSummary?.result?.[0] ?? null;
      if (result) break;
    }

    const getRaw = (obj: any) => obj?.raw ?? obj?.fmt ?? null;

    if (result) {
      const summary = result.summaryDetail || {};
      const keyStats = result.defaultKeyStatistics || {};
      const profile = result.assetProfile || {};

      return new Response(JSON.stringify({
        marketCap: getRaw(summary.marketCap),
        peRatio: getRaw(summary.trailingPE),
        eps: getRaw(keyStats.trailingEps),
        high52w: getRaw(summary.fiftyTwoWeekHigh),
        low52w: getRaw(summary.fiftyTwoWeekLow),
        sector: profile.sector || null,
        industry: profile.industry || null,
        volume: getRaw(summary.volume),
        avgVolume: getRaw(summary.averageVolume),
        dividendYield: getRaw(summary.dividendYield),
        beta: getRaw(summary.beta),
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    for (const url of [
      `https://query1.finance.yahoo.com/v7/finance/quote?symbols=${encodedSymbol}`,
      `https://query2.finance.yahoo.com/v7/finance/quote?symbols=${encodedSymbol}`,
      `https://query1.finance.yahoo.com/v6/finance/quote?symbols=${encodedSymbol}`,
    ]) {
      const fallbackData = await fetchJson(url);
      const q = fallbackData?.quoteResponse?.result?.[0];
      if (!q) continue;

      return new Response(JSON.stringify({
        marketCap: q.marketCap ?? null,
        peRatio: q.trailingPE ?? null,
        eps: q.epsTrailingTwelveMonths ?? null,
        high52w: q.fiftyTwoWeekHigh ?? null,
        low52w: q.fiftyTwoWeekLow ?? null,
        sector: q.sector ?? null,
        industry: q.industry ?? null,
        volume: q.regularMarketVolume ?? null,
        avgVolume: q.averageDailyVolume3Month ?? null,
        dividendYield: q.trailingAnnualDividendYield ?? null,
        beta: q.beta ?? null,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Failed to fetch fundamentals" }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("Fundamentals error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
