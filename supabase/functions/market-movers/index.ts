import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getYahooBase } from "../_shared/apiSettings.ts";
import { US_POOL as US_POOL_SHARED, US_NAMES as US_NAMES_SHARED } from "../_shared/usStockUniverse.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-app-version, x-app-build, x-app-platform, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const jsonResponse = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const clampCount = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(50, Math.max(1, Math.floor(parsed))) : 10;
};

async function fetchWithTimeout(url: string, timeoutMs = 4500) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept": "application/json",
      },
    });
  } finally {
    clearTimeout(timeout);
  }
}

// Large pool of popular NSE stocks across sectors
const NSE_POOL = [
  "RELIANCE","TCS","HDFCBANK","INFY","ICICIBANK","HINDUNILVR","SBIN","BHARTIARTL",
  "ITC","KOTAKBANK","LT","AXISBANK","BAJFINANCE","MARUTI","HCLTECH","TATAMOTORS",
  "SUNPHARMA","TITAN","ADANIENT","NTPC","POWERGRID","ULTRACEMCO","ASIANPAINT",
  "NESTLEIND","WIPRO","JSWSTEEL","TATASTEEL","TECHM","ONGC","COALINDIA",
  "CIPLA","DRREDDY","BPCL","HEROMOTOCO","APOLLOHOSP",
  "TATAPOWER","ADANIGREEN","ADANIPORTS","ZOMATO","PAYTM","JIOFIN","IRFC","NHPC",
  "SUZLON","POLYCAB","DIXON","PERSISTENT","HAL","BEL","IRCTC",
  "PIDILITIND","SIEMENS","DABUR","INDIGO","TRENT","VEDL","HINDALCO",
  "BANKBARODA","PNB","IOC","GAIL"
];

const NSE_NAMES: Record<string, string> = {
  RELIANCE:"Reliance",TCS:"TCS",HDFCBANK:"HDFC Bank",INFY:"Infosys",ICICIBANK:"ICICI Bank",
  HINDUNILVR:"Hindustan Unilever",SBIN:"SBI",BHARTIARTL:"Bharti Airtel",ITC:"ITC",
  KOTAKBANK:"Kotak Bank",LT:"L&T",AXISBANK:"Axis Bank",BAJFINANCE:"Bajaj Finance",
  MARUTI:"Maruti Suzuki",HCLTECH:"HCL Tech",TATAMOTORS:"Tata Motors",SUNPHARMA:"Sun Pharma",
  TITAN:"Titan",ADANIENT:"Adani Ent",NTPC:"NTPC",POWERGRID:"Power Grid",
  ULTRACEMCO:"UltraTech Cement",ASIANPAINT:"Asian Paints",NESTLEIND:"Nestle India",
  WIPRO:"Wipro",JSWSTEEL:"JSW Steel",TATASTEEL:"Tata Steel",TECHM:"Tech Mahindra",
  ONGC:"ONGC",COALINDIA:"Coal India",CIPLA:"Cipla",DRREDDY:"Dr Reddy's",
  BPCL:"BPCL",HEROMOTOCO:"Hero MotoCorp",APOLLOHOSP:"Apollo Hospitals",
  TATAPOWER:"Tata Power",ADANIGREEN:"Adani Green",ADANIPORTS:"Adani Ports",
  ZOMATO:"Zomato",PAYTM:"Paytm",JIOFIN:"Jio Financial",IRFC:"IRFC",NHPC:"NHPC",
  SUZLON:"Suzlon Energy",POLYCAB:"Polycab",DIXON:"Dixon Tech",PERSISTENT:"Persistent Sys",
  HAL:"HAL",BEL:"BEL",IRCTC:"IRCTC",PIDILITIND:"Pidilite",SIEMENS:"Siemens",
  DABUR:"Dabur",INDIGO:"IndiGo",TRENT:"Trent",VEDL:"Vedanta",HINDALCO:"Hindalco",
  BANKBARODA:"Bank of Baroda",PNB:"PNB",IOC:"IOC",GAIL:"GAIL"
};

// Popular US stocks (~250 names — shared with frontend universe).
const US_POOL = US_POOL_SHARED;
const US_NAMES = US_NAMES_SHARED;
const US_SPARK_CHUNK = 50;

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    const count = clampCount(body?.count);
    const market = body?.market === 'US' ? 'US' : 'IN';

    const isUS = market === 'US';
    const pool = isUS ? US_POOL : NSE_POOL;
    const names = isUS ? US_NAMES : NSE_NAMES;
    const suffix = isUS ? '' : '.NS';

    // Chunk requests so the URL doesn't blow up for the 250-symbol US pool.
    const chunkSize = isUS ? US_SPARK_CHUNK : pool.length;
    const chunks: string[][] = [];
    for (let i = 0; i < pool.length; i += chunkSize) chunks.push(pool.slice(i, i + chunkSize));

    const yahooBase = await getYahooBase();
    const chunkResults = await Promise.allSettled(chunks.map(async (chunk) => {
      const symbols = chunk.map(s => `${s}${suffix}`).join(",");
      const url = `${yahooBase}/v8/finance/spark?symbols=${symbols}&range=1d&interval=5m`;
      const resp = await fetchWithTimeout(url);
      if (!resp.ok) throw new Error(`spark http ${resp.status}`);
      return resp.json();
    }));

    const allEntries: any[] = [];
    chunkResults.forEach((r) => {
      if (r.status === 'fulfilled') {
        const arr = r.value?.spark?.result || [];
        allEntries.push(...arr);
      }
    });

    if (allEntries.length === 0) {
      console.log("Spark API empty across chunks, using individual chart fallback");
      const results = await fetchIndividual(pool.slice(0, 30), suffix, names);
      results.sort((a: any, b: any) => b.change - a.change);
      const losers = [...results].reverse().filter((r: any) => r.change < 0).slice(0, count);
      return jsonResponse({ gainers: results.slice(0, count), losers, fallback: true });
    }

    const results: any[] = [];

    for (const sym of pool) {
      const yahooSym = `${sym}${suffix}`;
      const sparkData = allEntries.find((r: any) => r.symbol === yahooSym);
      if (!sparkData?.response?.[0]) continue;

      const meta = sparkData.response[0].meta;
      const price = meta?.regularMarketPrice;
      const prevClose = meta?.previousClose || meta?.chartPreviousClose;

      // Pull the intraday close series for the sparkline (downsample to ≤32 points).
      const closes: (number | null)[] = sparkData.response[0]?.indicators?.quote?.[0]?.close || [];
      const cleanCloses = closes.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      let spark: number[] = cleanCloses;
      if (cleanCloses.length > 32) {
        const step = Math.ceil(cleanCloses.length / 32);
        spark = cleanCloses.filter((_, i) => i % step === 0);
      }

      if (price && prevClose && prevClose > 0) {
        const change = ((price - prevClose) / prevClose) * 100;
        results.push({
          symbol: sym,
          name: names[sym] || sym,
          price,
          changeAmount: Math.round((price - prevClose) * 100) / 100,
          change: Math.round(change * 100) / 100,
          spark,
        });
      }
    }

    results.sort((a, b) => b.change - a.change);
    const losers = [...results].reverse().filter(r => r.change < 0).slice(0, count);

    return jsonResponse({ gainers: results.slice(0, count), losers, fallback: false });
  } catch (e) {
    console.error("market-movers error:", e);
    return jsonResponse({ error: "SERVICE_UNAVAILABLE", fallback: true, gainers: [], losers: [] });
  }
});

async function fetchIndividual(symbols: string[], suffix: string, names: Record<string, string>) {
  const results: any[] = [];
  const batches = Array.from({ length: Math.ceil(symbols.length / 5) }, (_, index) => symbols.slice(index * 5, index * 5 + 5));

  for (const batch of batches) {
    await Promise.all(batch.map(async (sym) => {
    try {
      // Use intraday range so we also get a sparkline series, not just the meta price.
      const url = `${await getYahooBase()}/v8/finance/chart/${sym}${suffix}?interval=5m&range=1d`;
      const resp = await fetchWithTimeout(url, 3000);
      if (!resp.ok) return;
      const data = await resp.json();
      const result = data?.chart?.result?.[0];
      const meta = result?.meta;
      if (!meta) return;
      const price = meta.regularMarketPrice;
      const prevClose = meta.previousClose || meta.chartPreviousClose;

      const closes: (number | null)[] = result?.indicators?.quote?.[0]?.close || [];
      const cleanCloses = closes.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      let spark: number[] = cleanCloses;
      if (cleanCloses.length > 32) {
        const step = Math.ceil(cleanCloses.length / 32);
        spark = cleanCloses.filter((_, i) => i % step === 0);
      }

      if (price && prevClose && prevClose > 0) {
        results.push({
          symbol: sym,
          name: names[sym] || sym,
          price,
          changeAmount: Math.round((price - prevClose) * 100) / 100,
          change: Math.round(((price - prevClose) / prevClose) * 10000) / 100,
          spark,
        });
      }
    } catch {
      return;
    }
    }));
  }
  return results;
}
