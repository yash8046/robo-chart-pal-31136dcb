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

    // Use Yahoo Finance quoteSummary endpoint for fundamentals
    const modules = "summaryDetail,defaultKeyStatistics,assetProfile,financialData";
    const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=${modules}`;

    const response = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
    });

    if (!response.ok) {
      // Fallback: try v6 quote endpoint
      const fallbackUrl = `https://query1.finance.yahoo.com/v6/finance/quote?symbols=${encodeURIComponent(symbol)}`;
      const fallbackRes = await fetch(fallbackUrl, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        },
      });

      if (!fallbackRes.ok) {
        return new Response(JSON.stringify({ error: "Failed to fetch fundamentals" }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const fallbackData = await fallbackRes.json();
      const q = fallbackData?.quoteResponse?.result?.[0];
      if (!q) {
        return new Response(JSON.stringify({ error: "No data" }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      return new Response(JSON.stringify({
        marketCap: q.marketCap || null,
        peRatio: q.trailingPE || null,
        eps: q.epsTrailingTwelveMonths || null,
        high52w: q.fiftyTwoWeekHigh || null,
        low52w: q.fiftyTwoWeekLow || null,
        sector: null,
        industry: null,
        volume: q.regularMarketVolume || null,
        avgVolume: q.averageDailyVolume3Month || null,
        dividendYield: q.trailingAnnualDividendYield || null,
        beta: null,
      }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const data = await response.json();
    const result = data?.quoteSummary?.result?.[0];

    if (!result) {
      return new Response(JSON.stringify({ error: "No fundamentals data" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const summary = result.summaryDetail || {};
    const keyStats = result.defaultKeyStatistics || {};
    const profile = result.assetProfile || {};
    const financial = result.financialData || {};

    const getRaw = (obj: any) => obj?.raw ?? obj?.fmt ?? null;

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
  } catch (e) {
    console.error("Fundamentals error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
