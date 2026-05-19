import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getYahooBase } from "../_shared/apiSettings.ts";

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
    const { symbol, interval, range, region, symbolIsYahoo } = await req.json();

    if (!symbol) {
      return new Response(JSON.stringify({ error: "symbol is required" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const INDEX_MAP: Record<string, string> = {
      'NIFTY 50': '^NSEI',
      'SENSEX': '^BSESN',
      'BANKNIFTY': '^NSEBANK',
    };

    // Symbol alias map — fixes delisted/renamed Yahoo tickers.
    // Add entries here whenever Yahoo returns 404 for a symbol we know is valid.
    const SYMBOL_ALIAS: Record<string, string> = {
      'ZOMATO.NS': 'ETERNAL.NS',
      'ZOMATO': 'ETERNAL.NS',
      'AEGISCHEM.NS': 'AEGISLOG.NS',
      'AEGISCHEM': 'AEGISLOG.NS',
      'MOTHERSUMI.NS': 'MOTHERSON.NS',
      'MOTHERSUMI': 'MOTHERSON.NS',
      'M_M.NS': 'M&M.NS',
      'M_M': 'M&M.NS',
      'M_MFIN.NS': 'M&MFIN.NS',
      'M_MFIN': 'M&MFIN.NS',
      'M%26M.NS': 'M&M.NS',
      'M%26M': 'M&M.NS',
      'M%26MFIN.NS': 'M&MFIN.NS',
      'M%26MFIN': 'M&MFIN.NS',
      // US ticker changes / delistings
      'SQ': 'XYZ',          // Block, Inc. renamed SQ → XYZ in 2025
      'FB': 'META',         // Meta rename (legacy)
      // Yahoo uses dashes, not dots, for share-class tickers
      'BRK.B': 'BRK-B',
      'BRK.A': 'BRK-A',
      'BRK.B.NS': 'BRK-B',
      'BRK.A.NS': 'BRK-A',
      'BF.B': 'BF-B',
      'BF.A': 'BF-A',
    };

    const normalizeSymbolInput = (value: string) => {
      let decoded = value.trim();
      try {
        decoded = decodeURIComponent(decoded);
      } catch {}

      return decoded
        .replace(/^M_M(?=\.|$)/i, 'M&M')
        .replace(/^M_MFIN(?=\.|$)/i, 'M&MFIN');
    };

    const normalizedInputSymbol = normalizeSymbolInput(symbol);

    const rawYahooSymbol = symbolIsYahoo
      ? normalizedInputSymbol
      : INDEX_MAP[normalizedInputSymbol] || (normalizedInputSymbol.includes(".") || normalizedInputSymbol.startsWith("^") ? normalizedInputSymbol : (region === 'US' ? normalizedInputSymbol : `${normalizedInputSymbol}.NS`));

    const yahooSymbol = SYMBOL_ALIAS[rawYahooSymbol] || SYMBOL_ALIAS[normalizedInputSymbol] || SYMBOL_ALIAS[symbol] || rawYahooSymbol;

    const yahooBase = await getYahooBase();
    const url = `${yahooBase}/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=${interval || "1d"}&range=${range || "6mo"}&includePrePost=false&_=${Date.now()}`;

    const response = await fetch(url, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Cache-Control": "no-cache",
        "Pragma": "no-cache",
      },
    });

    if (!response.ok) {
      const text = await response.text();
      console.error("Yahoo Finance error:", response.status, text);
      // Try parsing the error for more context
      let errorMsg = `Symbol ${yahooSymbol} not found or unavailable`;
      try {
        const errData = JSON.parse(text);
        errorMsg = errData?.chart?.error?.description || errorMsg;
      } catch {}
      return new Response(JSON.stringify({ error: errorMsg }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const data = await response.json();
    const result = data?.chart?.result?.[0];

    if (!result) {
      return new Response(JSON.stringify({ error: "No data found for symbol" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const timestamps = result.timestamp || [];
    const quote = result.indicators?.quote?.[0] || {};
    const meta = result.meta || {};

    const candles = timestamps.map((ts: number, i: number) => ({
      time: ts,
      open: quote.open?.[i] ?? null,
      high: quote.high?.[i] ?? null,
      low: quote.low?.[i] ?? null,
      close: quote.close?.[i] ?? null,
      volume: quote.volume?.[i] ?? null,
    })).filter((c: any) => c.open !== null && c.close !== null);

    const responseData = {
      symbol: meta.symbol,
      currency: meta.currency || "INR",
      exchangeName: meta.exchangeName,
      regularMarketPrice: meta.regularMarketPrice,
      regularMarketTime: meta.regularMarketTime,
      marketState: meta.marketState,
      previousClose: meta.previousClose || meta.chartPreviousClose,
      candles,
    };

    return new Response(JSON.stringify(responseData), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("Edge function error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
