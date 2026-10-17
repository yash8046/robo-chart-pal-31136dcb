import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getYahooBase } from "../_shared/apiSettings.ts";
import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

type StockRow = {
  id?: string;
  symbol: string;
  name: string;
  yahoo_symbol: string;
};

type FundamentalResult = {
  peRatio: number | null;
  marketCap: number | null;
  eps: number | null;
  revenue: number | null;
  dividendYield: number | null;
};

type InvalidStock = {
  symbol: string;
  missing: string[];
  attempted_symbols: string[];
  error?: string;
};

const REQUIRED_FIELDS: Array<{ key: keyof FundamentalResult; label: string }> = [
  { key: "peRatio", label: "PE Ratio" },
  { key: "marketCap", label: "Market Cap" },
  { key: "eps", label: "EPS" },
  { key: "revenue", label: "Revenue" },
];

const OPTIONAL_FIELDS: Array<{ key: keyof FundamentalResult; label: string }> = [
  { key: "dividendYield", label: "Dividend Yield" },
];

const SYMBOL_ALIAS: Record<string, string> = {
  ZOMATO: "ETERNAL.NS",
  "ZOMATO.NS": "ETERNAL.NS",
  TATAMOTORS: "TMPV.NS",
  "TATAMOTORS.NS": "TMPV.NS",
  "TATAMOTORS.BO": "TMPV.BO",
  "M_M.NS": "M&M.NS",
  M_M: "M&M.NS",
  "M%26M.NS": "M&M.NS",
  "M%26M": "M&M.NS",
  "BRK.B": "BRK-B",
  "BRK.A": "BRK-A",
  SQ: "XYZ",
  FB: "META",
};

function normalizeSymbolInput(value: string) {
  let decoded = value.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {}
  return decoded
    .replace(/^M_MFIN(?=\.|$)/i, "M&MFIN")
    .replace(/^M_M(?=\.|$)/i, "M&M");
}

function uniq(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

function symbolCandidates(stock: StockRow) {
  const rawSymbol = normalizeSymbolInput(stock.symbol);
  const rawYahoo = normalizeSymbolInput(stock.yahoo_symbol || stock.symbol);
  const base = rawSymbol.replace(/\.NS$|\.BO$/i, "");
  const yahooBase = rawYahoo.replace(/\.NS$|\.BO$/i, "");
  const mappedRaw = SYMBOL_ALIAS[rawSymbol.toUpperCase()] || SYMBOL_ALIAS[rawYahoo.toUpperCase()];
  const preferNs = !rawYahoo.includes(".") && !rawYahoo.startsWith("^") && !/^[A-Z]{1,5}$/.test(rawYahoo);

  return uniq([
    mappedRaw,
    preferNs ? `${rawYahoo}.NS` : rawYahoo,
    rawSymbol,
    rawYahoo.includes(".") || rawYahoo.startsWith("^") ? rawYahoo : `${rawYahoo}.NS`,
    rawSymbol.includes(".") || rawSymbol.startsWith("^") ? rawSymbol : `${rawSymbol}.NS`,
    `${base}.NS`,
    `${base}.BO`,
    `NSE:${base}`,
    `BSE:${base}`,
    `${yahooBase}.NS`,
    `${yahooBase}.BO`,
    rawSymbol.replace(/-/g, "."),
    rawSymbol.replace(/&/g, "_"),
  ]).map((s) => SYMBOL_ALIAS[s.toUpperCase()] || s);
}

const getRaw = (obj: any): number | null => {
  const value = obj?.raw ?? obj;
  return typeof value === "number" && Number.isFinite(value) ? value : null;
};

function parseNumber(value: string | null | undefined) {
  if (!value) return null;
  const parsed = Number(value.replace(/,/g, "").trim());
  return Number.isFinite(parsed) ? parsed : null;
}

function extractRatio(html: string, label: string) {
  const re = new RegExp(`<span class="name">\\s*${label}\\s*</span>[\\s\\S]*?<span class="number">([^<]+)</span>`, "i");
  return parseNumber(html.match(re)?.[1]);
}

async function fetchJson(url: string) {
  const res = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 Algo InsightFundamentalsValidator/1.0" },
  });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

async function fetchYahooTimeseriesFundamentals(candidate: string): Promise<FundamentalResult | null> {
  if (/\.NS$|\.BO$/i.test(candidate)) return null;
  const cleanSymbol = candidate.replace(/\.us$/i, "");
  if (!cleanSymbol || cleanSymbol.startsWith("^") || /[^A-Z0-9.-]/i.test(cleanSymbol)) return null;
  const types = [
    "trailingPeRatio", "trailingMarketCap", "quarterlyMarketCap", "annualMarketCap",
    "trailingDilutedEPS", "trailingBasicEPS", "annualDilutedEPS",
    "trailingTotalRevenue", "annualTotalRevenue", "quarterlyTotalRevenue", "trailingDividendYield",
  ].join(",");
  const period2 = Math.floor(Date.now() / 1000);
  const period1 = period2 - 3 * 365 * 24 * 60 * 60;
  const data = await fetchJson(`${await getYahooBase()}/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(cleanSymbol)}?type=${types}&merge=false&period1=${period1}&period2=${period2}`);
  const result = data?.timeseries?.result;
  if (!Array.isArray(result)) return null;
  const latestRaw = (field: string) => {
    const item = result.find((entry: any) => entry?.meta?.type?.includes(field) && Array.isArray(entry[field]));
    const latest = item?.[field]?.filter((v: any) => typeof v?.reportedValue?.raw === "number" || typeof v?.dataValue === "number").at(-1);
    return latest?.reportedValue?.raw ?? latest?.dataValue ?? null;
  };
  const out = {
    peRatio: latestRaw("trailingPeRatio"),
    marketCap: latestRaw("trailingMarketCap") ?? latestRaw("quarterlyMarketCap") ?? latestRaw("annualMarketCap"),
    eps: latestRaw("trailingDilutedEPS") ?? latestRaw("trailingBasicEPS") ?? latestRaw("annualDilutedEPS"),
    revenue: latestRaw("trailingTotalRevenue") ?? latestRaw("annualTotalRevenue") ?? latestRaw("quarterlyTotalRevenue"),
    dividendYield: latestRaw("trailingDividendYield"),
  };
  return Object.values(out).some((v) => v != null) ? out : null;
}

async function fetchFundamentals(candidate: string): Promise<FundamentalResult | null> {
  const encoded = encodeURIComponent(candidate);
  const modules = "summaryDetail,defaultKeyStatistics,financialData";

  for (const host of ["query1.finance.yahoo.com", "query2.finance.yahoo.com"]) {
    const data = await fetchJson(`https://${host}/v10/finance/quoteSummary/${encoded}?modules=${modules}`);
    const result = data?.quoteSummary?.result?.[0];
    if (!result) continue;

    return {
      peRatio: getRaw(result.summaryDetail?.trailingPE) ?? getRaw(result.defaultKeyStatistics?.trailingPE),
      marketCap: getRaw(result.summaryDetail?.marketCap) ?? getRaw(result.price?.marketCap),
      eps: getRaw(result.defaultKeyStatistics?.trailingEps) ?? getRaw(result.financialData?.epsTrailingTwelveMonths),
      revenue: getRaw(result.financialData?.totalRevenue),
      dividendYield: getRaw(result.summaryDetail?.dividendYield),
    };
  }

  for (const host of ["query1.finance.yahoo.com", "query2.finance.yahoo.com"]) {
    const data = await fetchJson(`https://${host}/v7/finance/quote?symbols=${encoded}`);
    const q = data?.quoteResponse?.result?.[0];
    if (!q) continue;

    return {
      peRatio: typeof q.trailingPE === "number" ? q.trailingPE : null,
      marketCap: typeof q.marketCap === "number" ? q.marketCap : null,
      eps: typeof q.epsTrailingTwelveMonths === "number" ? q.epsTrailingTwelveMonths : null,
      revenue: typeof q.revenue === "number" ? q.revenue : null,
      dividendYield: typeof q.trailingAnnualDividendYield === "number" ? q.trailingAnnualDividendYield : null,
    };
  }

  const base = candidate.replace(/\.NS$|\.BO$/i, "").replace(/&/g, "").replace(/[^A-Z0-9-]/gi, "").toUpperCase();
  if (base && !/^[A-Z]{1,5}$/.test(base)) {
    const htmlRes = await fetch(`https://www.screener.in/company/${encodeURIComponent(base)}/consolidated/`, {
      headers: { "User-Agent": "Mozilla/5.0 Algo InsightFundamentalsValidator/1.0" },
    }).catch(() => null);
    if (htmlRes?.ok) {
      const html = await htmlRes.text();
      const marketCapCr = extractRatio(html, "Market Cap");
      const peRatio = extractRatio(html, "Stock P/E");
      const currentPrice = extractRatio(html, "Current Price");
      const dividendYieldPct = extractRatio(html, "Dividend Yield");
      const revenueCr = parseNumber(html.match(/Revenue:\s*([\d,]+)\s*Cr/i)?.[1]);
      return {
        peRatio,
        marketCap: marketCapCr != null ? marketCapCr * 1e7 : null,
        eps: currentPrice != null && peRatio && peRatio > 0 ? currentPrice / peRatio : null,
        revenue: revenueCr != null ? revenueCr * 1e7 : null,
        dividendYield: dividendYieldPct != null ? dividendYieldPct / 100 : null,
      };
    }
  }

  // Non-Indian (US/global) fallback via Stooq CSV — Yahoo's quoteSummary
  // returns 401 for these without a crumb cookie since 2024.
  const isIndian = /\.NS$|\.BO$/i.test(candidate);
  if (!isIndian) {
    const timeseries = await fetchYahooTimeseriesFundamentals(candidate).catch(() => null);
    if (timeseries && !missingFields(timeseries, false).length) return timeseries;

    const stooqBase = candidate.replace(/\./g, "-").toLowerCase();
    if (stooqBase && !/[^a-z0-9-]/.test(stooqBase)) {
      const url = `https://stooq.com/q/l/?s=${encodeURIComponent(stooqBase)}.us&f=sd2t2ohlcvpedym1&h&e=csv`;
      const csvRes = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 Algo InsightFundamentalsValidator/1.0" },
      }).catch(() => null);
      if (csvRes?.ok) {
        const text = await csvRes.text();
        const lines = text.trim().split(/\r?\n/);
        if (lines.length >= 2) {
          const headers = lines[0].split(",").map((h) => h.trim().toLowerCase());
          const values = lines[1].split(",").map((v) => v.trim());
          const row: Record<string, string> = {};
          headers.forEach((h, i) => { row[h] = values[i]; });
          if (row.symbol && row.symbol.toUpperCase() !== "N/D") {
            const num = (v?: string) => {
              if (!v || v === "N/D" || v === "-") return null;
              const n = Number(v);
              return Number.isFinite(n) ? n : null;
            };
            const dy = num(row["dividendyield"]) ?? num(row["dy"]);
            return {
              peRatio: num(row["pe"]) ?? num(row["p/e"]),
              marketCap: num(row["marketcap"]) ?? num(row["m1"]),
              eps: num(row["eps"]),
              revenue: null,
              dividendYield: dy != null ? dy / 100 : null,
            };
          }
        }
      }
    }
  }

  return null;
}

function missingFields(data: FundamentalResult | null, includeOptional: boolean) {
  const requiredMissing = REQUIRED_FIELDS
    .filter((field) => data?.[field.key] == null)
    .map((field) => field.label);
  const optionalMissing = includeOptional
    ? OPTIONAL_FIELDS.filter((field) => data?.[field.key] == null).map((field) => field.label)
    : [];
  return [...requiredMissing, ...optionalMissing];
}

async function validateStock(stock: StockRow, retries: number, includeOptional: boolean) {
  const candidates = symbolCandidates(stock);
  let lastError = "No fundamentals data returned";
  let bestData: FundamentalResult | null = null;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    for (const candidate of candidates) {
      try {
        const fundamentals = await fetchFundamentals(candidate);
        if (fundamentals) bestData = fundamentals;
        const missing = missingFields(fundamentals, includeOptional);
        if (!missing.length) {
          return { valid: true, data: fundamentals, missing, attempted_symbols: candidates, resolved_symbol: candidate, retry_count: attempt };
        }
        lastError = `Missing ${missing.join(", ")}`;
      } catch (e) {
        lastError = e instanceof Error ? e.message : "Unknown fetch error";
      }
    }
  }

  const finalData = bestData ?? await fetchFundamentals(candidates[0]).catch(() => null);
  return {
    valid: false,
    data: finalData,
    missing: missingFields(finalData, includeOptional),
    attempted_symbols: candidates,
    resolved_symbol: candidates[0],
    retry_count: retries,
    error: lastError,
  };
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

serve(async (req) => {
  if (req.method !== "OPTIONS") {
    const deny = await rejectUntrustedJobCaller(req, corsHeaders);
    if (deny) return deny;
  }

  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const batchSize = Math.min(Math.max(Number(body.batchSize ?? 50), 1), 50);
    const retries = Math.min(Math.max(Number(body.retries ?? 2), 0), 3);
    const includeOptional = Boolean(body.includeOptional ?? true);
    const symbols = Array.isArray(body.symbols) ? body.symbols.map(String) : null;

    let query = supabase
      .from("watchlist_stocks")
      .select("id, symbol, name, yahoo_symbol")
      .eq("is_active", true)
      .order("symbol", { ascending: true });

    if (symbols?.length) query = query.in("symbol", symbols);
    else query = query.or("fundamentals_checked_at.is.null,fundamentals_status.neq.valid").limit(batchSize);

    const { data: stocks, error } = await query;
    if (error) return json({ error: error.message }, 500);

    const rows = (stocks || []) as StockRow[];
    const invalidStocks: InvalidStock[] = [];
    let valid = 0;

    for (let start = 0; start < rows.length; start += batchSize) {
      const batch = rows.slice(start, start + batchSize);
      const results = await Promise.all(batch.map((stock) => validateStock(stock, retries, includeOptional)));

      for (let i = 0; i < batch.length; i += 1) {
        const stock = batch[i];
        const result = results[i];

        if (result.valid) {
          valid += 1;
          await supabase.from("watchlist_stocks").update({
            pe_ratio: result.data?.peRatio ?? null,
            market_cap: result.data?.marketCap ?? null,
            eps: result.data?.eps ?? null,
            revenue: result.data?.revenue ?? null,
            dividend_yield: result.data?.dividendYield ?? null,
            fundamentals_status: "valid",
            fundamentals_checked_at: new Date().toISOString(),
            fundamentals_source_symbol: result.resolved_symbol,
          }).eq("symbol", stock.symbol);
          await supabase.from("invalid_stock_fundamentals").upsert({
            symbol: stock.symbol,
            yahoo_symbol: result.resolved_symbol,
            stock_name: stock.name,
            missing_fields: [],
            attempted_symbols: result.attempted_symbols,
            retry_count: result.retry_count,
            status: "valid",
            last_error: null,
            last_checked_at: new Date().toISOString(),
          }, { onConflict: "symbol" });
        } else {
          invalidStocks.push({
            symbol: stock.symbol,
            missing: result.missing,
            attempted_symbols: result.attempted_symbols,
            error: result.error,
          });
          await supabase.from("invalid_stock_fundamentals").upsert({
            symbol: stock.symbol,
            yahoo_symbol: result.resolved_symbol,
            stock_name: stock.name,
            missing_fields: result.missing,
            attempted_symbols: result.attempted_symbols,
            retry_count: result.retry_count,
            status: "invalid",
            last_error: result.error,
            detected_at: new Date().toISOString(),
            last_checked_at: new Date().toISOString(),
          }, { onConflict: "symbol" });
          await supabase.from("watchlist_stocks").update({
            pe_ratio: result.data?.peRatio ?? null,
            market_cap: result.data?.marketCap ?? null,
            eps: result.data?.eps ?? null,
            revenue: result.data?.revenue ?? null,
            dividend_yield: result.data?.dividendYield ?? null,
            fundamentals_status: "invalid",
            fundamentals_checked_at: new Date().toISOString(),
            fundamentals_source_symbol: result.resolved_symbol,
          }).eq("symbol", stock.symbol);
        }
      }
    }

    const output = {
      total_checked: rows.length,
      valid,
      invalid: invalidStocks.length,
      invalid_stocks: invalidStocks.map(({ symbol, missing }) => ({ symbol, missing })),
    };

    console.log("Stock fundamentals validation summary", output);
    return json(output);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Unknown validation error" }, 500);
  }
});
