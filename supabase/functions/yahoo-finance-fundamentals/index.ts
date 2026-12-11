import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getYahooBase } from "../_shared/apiSettings.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// Every upstream (Yahoo, Screener, Stooq) can hang for minutes. Without a
// per-request timeout the whole function sits idle until the 150s platform
// IDLE_TIMEOUT fires. 6s per call keeps the worst case well under that.
const FETCH_TIMEOUT_MS = 6000;
function fetchWithTimeout(input: string, init: RequestInit = {}, ms = FETCH_TIMEOUT_MS) {
  return fetch(input, { ...init, signal: AbortSignal.timeout(ms) });
}

// Whitelist for any value interpolated into a PostgREST .or() filter string.
// PostgREST treats `,` `(` `)` `.` as syntax — an unsanitised symbol like
// "AAPL,id.not.is.null" would let a caller widen the UPDATE to other rows.
// Tickers only ever contain A-Z, 0-9, `.`, `-`, `&`, `^`. Anything else is rejected.
const SAFE_FILTER_TOKEN = /^[A-Z0-9.&^-]{1,16}$/i;
function safeFilterToken(value: string): string {
  const v = (value || "").trim();
  if (!SAFE_FILTER_TOKEN.test(v)) {
    throw new Error(`Unsafe symbol token: ${v.slice(0, 32)}`);
  }
  return v;
}

async function persistFundamentals(supabase: any, inputSymbol: string, sourceSymbol: string, data: any) {
  const requiredMissing = [
    data.peRatio == null ? "PE Ratio" : null,
    data.marketCap == null ? "Market Cap" : null,
    data.eps == null ? "EPS" : null,
    data.revenue == null ? "Revenue" : null,
  ].filter(Boolean);

  const update = {
    pe_ratio: data.peRatio ?? null,
    market_cap: data.marketCap ?? null,
    eps: data.eps ?? null,
    revenue: data.revenue ?? null,
    dividend_yield: data.dividendYield ?? null,
    fundamentals_status: requiredMissing.length ? "partial" : "valid",
    fundamentals_checked_at: new Date().toISOString(),
    fundamentals_source_symbol: sourceSymbol,
  };

  // Sanitise both interpolated values before they hit the PostgREST filter.
  const safeInput = safeFilterToken(inputSymbol.replace(/\.NS$|\.BO$/i, ""));
  const safeSource = safeFilterToken(sourceSymbol);

  await supabase
    .from("watchlist_stocks")
    .update(update)
    .or(`symbol.eq.${safeInput},yahoo_symbol.eq.${safeSource}`);
}

function parseNumber(value: string | null | undefined) {
  if (!value) return null;
  const cleaned = value.replace(/,/g, "").trim();
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

function extractRatio(html: string, label: string) {
  const re = new RegExp(`<span class="name">\\s*${label}\\s*</span>[\\s\\S]*?<span class="number">([^<]+)</span>`, "i");
  return parseNumber(html.match(re)?.[1]);
}

async function fetchScreenerFundamentals(symbol: string) {
  const base = symbol.replace(/\.NS$|\.BO$/i, "").replace(/&/g, "").replace(/[^A-Z0-9-]/gi, "").toUpperCase();
  if (!base || /^[A-Z]{1,5}$/.test(base)) return null;
  const res = await fetchWithTimeout(`https://www.screener.in/company/${encodeURIComponent(base)}/consolidated/`, {
    headers: { "User-Agent": "Mozilla/5.0 AlgoInsightFundamentals/1.0" },
  });
  if (!res.ok) return null;
  const html = await res.text();
  const marketCapCr = extractRatio(html, "Market Cap");
  const peRatio = extractRatio(html, "Stock P/E");
  const currentPrice = extractRatio(html, "Current Price");
  const dividendYieldPct = extractRatio(html, "Dividend Yield");
  const revenueCr = parseNumber(html.match(/Revenue:\s*([\d,]+)\s*Cr/i)?.[1]);
  return {
    marketCap: marketCapCr != null ? marketCapCr * 1e7 : null,
    peRatio,
    eps: currentPrice != null && peRatio && peRatio > 0 ? currentPrice / peRatio : null,
    revenue: revenueCr != null ? revenueCr * 1e7 : null,
    dividendYield: dividendYieldPct != null ? dividendYieldPct / 100 : null,
  };
}

// US (and global non-Indian) fallback. Yahoo's quoteSummary requires auth/crumb
// since 2024, so we use Stooq's lightweight CSV endpoint for marketCap + PE +
// EPS + dividend. Stooq covers US/EU/AU listings.
async function fetchStooqFundamentals(symbol: string) {
  // Stooq uses lowercase + .us suffix for US tickers and dashes for share classes.
  const base = symbol.replace(/\.NS$|\.BO$/i, "").replace(/\./g, "-").toLowerCase();
  // If symbol already has a region suffix (e.g. brk-b), append .us; if user passed
  // an exchange-suffixed ticker we cannot map (e.g. .L, .HK), give up.
  if (!base || /[^a-z0-9-]/.test(base)) return null;
  const stooqSymbol = `${base}.us`;
  // f=sp2pee — symbol, P/E, EPS. Then a separate call for marketCap (m1) + dividend (d).
  const url = `https://stooq.com/q/l/?s=${encodeURIComponent(stooqSymbol)}&f=sd2t2ohlcvpedym1&h&e=csv`;
  try {
    const res = await fetchWithTimeout(url, { headers: { "User-Agent": "Mozilla/5.0 AlgoInsightFundamentals/1.0" } });
    if (!res.ok) return null;
    const text = await res.text();
    const lines = text.trim().split(/\r?\n/);
    if (lines.length < 2) return null;
    const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
    const values = lines[1].split(",").map((v) => v.trim());
    const row: Record<string, string> = {};
    headers.forEach((h, i) => { row[h] = values[i]; });
    if (!row.symbol || row.symbol.toUpperCase() === "N/D") return null;
    const num = (v?: string) => {
      if (!v || v === "N/D" || v === "-") return null;
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    return {
      marketCap: num(row["marketcap"]) ?? num(row["m1"]),
      peRatio: num(row["pe"]) ?? num(row["p/e"]),
      eps: num(row["eps"]),
      revenue: null,
      dividendYield: (() => {
        const d = num(row["dividendyield"]) ?? num(row["dy"]);
        return d != null ? d / 100 : null;
      })(),
    };
  } catch {
    return null;
  }
}

async function fetchYahooTimeseriesFundamentals(symbol: string) {
  const cleanSymbol = symbol.replace(/\.NS$|\.BO$/i, "");
  if (!cleanSymbol || cleanSymbol.startsWith("^") || /[^A-Z0-9.-]/i.test(cleanSymbol)) return null;
  const types = [
    "trailingPeRatio", "trailingMarketCap", "quarterlyMarketCap", "annualMarketCap",
    "trailingDilutedEPS", "trailingBasicEPS", "annualDilutedEPS",
    "trailingTotalRevenue", "annualTotalRevenue", "quarterlyTotalRevenue", "trailingDividendYield",
  ].join(",");
  const period2 = Math.floor(Date.now() / 1000);
  const period1 = period2 - 3 * 365 * 24 * 60 * 60;
  const url = `${await getYahooBase()}/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(cleanSymbol)}?type=${types}&merge=false&period1=${period1}&period2=${period2}`;
  const data = await fetchWithTimeout(url, { headers: { "User-Agent": "Mozilla/5.0 AlgoInsightFundamentals/1.0" } })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  const result = data?.timeseries?.result;
  if (!Array.isArray(result)) return null;

  const latestRaw = (field: string) => {
    const item = result.find((entry: any) => entry?.meta?.type?.includes(field) && Array.isArray(entry[field]));
    const latest = item?.[field]?.filter((v: any) => typeof v?.reportedValue?.raw === "number" || typeof v?.dataValue === "number").at(-1);
    return latest?.reportedValue?.raw ?? latest?.dataValue ?? null;
  };

  return {
    marketCap: latestRaw("trailingMarketCap") ?? latestRaw("quarterlyMarketCap") ?? latestRaw("annualMarketCap"),
    peRatio: latestRaw("trailingPeRatio"),
    eps: latestRaw("trailingDilutedEPS") ?? latestRaw("trailingBasicEPS") ?? latestRaw("annualDilutedEPS"),
    revenue: latestRaw("trailingTotalRevenue") ?? latestRaw("annualTotalRevenue") ?? latestRaw("quarterlyTotalRevenue"),
    dividendYield: latestRaw("trailingDividendYield"),
  };
}

// Combined fallback — Yahoo timeseries works for both Indian (.NS/.BO) and US
// tickers without needing auth/crumb, so we always try it first. Then we layer
// on screener.in (Indian) or Stooq (US) for fields timeseries doesn't return.
async function fetchExtraFundamentals(resolvedSymbol: string) {
  const isIndian = /\.NS$|\.BO$/i.test(resolvedSymbol);
  const [timeseries, regional] = await Promise.all([
    fetchYahooTimeseriesFundamentals(resolvedSymbol).catch(() => null),
    (isIndian ? fetchScreenerFundamentals(resolvedSymbol) : fetchStooqFundamentals(resolvedSymbol)).catch(() => null),
  ]);
  return {
    marketCap: timeseries?.marketCap ?? regional?.marketCap ?? null,
    peRatio: timeseries?.peRatio ?? regional?.peRatio ?? null,
    eps: timeseries?.eps ?? regional?.eps ?? null,
    revenue: timeseries?.revenue ?? regional?.revenue ?? null,
    dividendYield: timeseries?.dividendYield ?? regional?.dividendYield ?? null,
  };
}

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

    const normalizeSymbolInput = (value: string) => {
      let decoded = value.trim();
      try {
        decoded = decodeURIComponent(decoded);
      } catch {}

      return decoded
        .replace(/^M_MFIN(?=\.|$)/i, "M&MFIN")
        .replace(/^M_M(?=\.|$)/i, "M&M");
    };

    // Yahoo uses dashes, not dots, for share-class tickers (BRK.B → BRK-B).
    // Mirror the alias map from yahoo-finance/index.ts so fundamentals
    // never get a 404 for known renames/share-classes.
    const SYMBOL_ALIAS: Record<string, string> = {
      'ZOMATO.NS': 'ETERNAL.NS',
      'ZOMATO': 'ETERNAL.NS',
      'M_M.NS': 'M&M.NS',
      'M_M': 'M&M.NS',
      'M_MFIN.NS': 'M&MFIN.NS',
      'M_MFIN': 'M&MFIN.NS',
      'M%26M.NS': 'M&M.NS',
      'M%26M': 'M&M.NS',
      'M%26MFIN.NS': 'M&MFIN.NS',
      'M%26MFIN': 'M&MFIN.NS',
      'TATAMOTORS': 'TMPV.NS',
      'TATAMOTORS.NS': 'TMPV.NS',
      'TATAMOTORS.BO': 'TMPV.BO',
      'BRK.B': 'BRK-B',
      'BRK.A': 'BRK-A',
      'BRK.B.NS': 'BRK-B',
      'BRK.A.NS': 'BRK-A',
      'BF.B': 'BF-B',
      'BF.A': 'BF-A',
      'SQ': 'XYZ',
      'FB': 'META',
    };
    const normalizedSymbol = normalizeSymbolInput(symbol);
    const upperNormalized = normalizedSymbol.toUpperCase();
    const resolvedSymbol = SYMBOL_ALIAS[upperNormalized] || SYMBOL_ALIAS[symbol] || (normalizedSymbol.includes(".") || normalizedSymbol.startsWith("^") || /^[A-Z]{1,5}$/.test(normalizedSymbol) ? normalizedSymbol : `${normalizedSymbol}.NS`);
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const modules = "summaryDetail,defaultKeyStatistics,assetProfile,financialData";
    const encodedSymbol = encodeURIComponent(resolvedSymbol);
    const requestHeaders = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    };

    const fetchJson = async (url: string) => {
      const response = await fetchWithTimeout(url, { headers: requestHeaders });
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

      // Yahoo's assetProfile — surface company-level info so US stocks get
      // About / CEO / HQ / Website on the detail page, mirroring the upstream for Indian.
      const officers = Array.isArray(profile.companyOfficers) ? profile.companyOfficers : [];
      const findOfficer = (titleRe: RegExp) =>
        officers.find((o: any) => typeof o?.title === "string" && titleRe.test(o.title))?.name || null;
      const hqParts = [profile.address1, profile.city, profile.state, profile.country]
        .filter((p: unknown) => typeof p === "string" && (p as string).trim());
      const headquarters = hqParts.length ? hqParts.join(", ") : null;

      const payload = {
        marketCap: getRaw(summary.marketCap),
        peRatio: getRaw(summary.trailingPE),
        eps: getRaw(keyStats.trailingEps),
        revenue: getRaw(result.financialData?.totalRevenue),
        high52w: getRaw(summary.fiftyTwoWeekHigh),
        low52w: getRaw(summary.fiftyTwoWeekLow),
        sector: profile.sector || null,
        industry: profile.industry || null,
        volume: getRaw(summary.volume),
        avgVolume: getRaw(summary.averageVolume),
        dividendYield: getRaw(summary.dividendYield),
        beta: getRaw(summary.beta),
        about: typeof profile.longBusinessSummary === "string" ? profile.longBusinessSummary : null,
        website: typeof profile.website === "string" ? profile.website : null,
        headquarters,
        ceo: findOfficer(/\bCEO\b|Chief Executive/i),
        foundedYear: null,
        sourceSymbol: resolvedSymbol,
      };
      await persistFundamentals(supabase, normalizedSymbol, resolvedSymbol, payload);
      return new Response(JSON.stringify(payload), {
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

      const payload = {
        marketCap: q.marketCap ?? null,
        peRatio: q.trailingPE ?? null,
        eps: q.epsTrailingTwelveMonths ?? null,
        revenue: q.revenue ?? null,
        high52w: q.fiftyTwoWeekHigh ?? null,
        low52w: q.fiftyTwoWeekLow ?? null,
        sector: q.sector ?? null,
        industry: q.industry ?? null,
        volume: q.regularMarketVolume ?? null,
        avgVolume: q.averageDailyVolume3Month ?? null,
        dividendYield: q.trailingAnnualDividendYield ?? null,
        beta: q.beta ?? null,
        sourceSymbol: resolvedSymbol,
      };
      await persistFundamentals(supabase, normalizedSymbol, resolvedSymbol, payload);
      return new Response(JSON.stringify(payload), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Yahoo's quoteSummary + v7/quote endpoints both return 401 since late 2024
    // (require auth/crumb). Fall back to the public chart endpoint which still
    // works — it gives us 52w high/low + volume so the UI isn't completely empty.
    const chartUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodedSymbol}?interval=1d&range=1y`;
    const chartData = await fetchJson(chartUrl);
    const chartResult = chartData?.chart?.result?.[0];
    if (chartResult) {
      const screener = await fetchExtraFundamentals(resolvedSymbol).catch(() => null);
      const meta = chartResult.meta || {};
      const closes: number[] = (chartResult.indicators?.quote?.[0]?.close || []).filter(
        (v: any) => typeof v === "number" && isFinite(v),
      );
      const highs: number[] = (chartResult.indicators?.quote?.[0]?.high || []).filter(
        (v: any) => typeof v === "number" && isFinite(v),
      );
      const lows: number[] = (chartResult.indicators?.quote?.[0]?.low || []).filter(
        (v: any) => typeof v === "number" && isFinite(v),
      );
      const volumes: number[] = (chartResult.indicators?.quote?.[0]?.volume || []).filter(
        (v: any) => typeof v === "number" && isFinite(v) && v > 0,
      );

      const payload = {
        marketCap: screener?.marketCap ?? null,
        peRatio: screener?.peRatio ?? null,
        eps: screener?.eps ?? null,
        revenue: screener?.revenue ?? null,
        high52w: meta.fiftyTwoWeekHigh ?? (highs.length ? Math.max(...highs) : null),
        low52w: meta.fiftyTwoWeekLow ?? (lows.length ? Math.min(...lows) : null),
        sector: null,
        industry: null,
        volume: meta.regularMarketVolume ?? (volumes.length ? volumes[volumes.length - 1] : null),
        avgVolume: volumes.length
          ? Math.round(volumes.reduce((a, b) => a + b, 0) / volumes.length)
          : null,
        dividendYield: screener?.dividendYield ?? null,
        beta: null,
        sourceSymbol: resolvedSymbol,
      };
      await persistFundamentals(supabase, normalizedSymbol, resolvedSymbol, payload);
      return new Response(JSON.stringify(payload), {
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
