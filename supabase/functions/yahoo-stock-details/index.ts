// Yahoo quoteSummary proxy for the stock detail Fundamentals + Financials tabs.
// Returns a compact JSON payload with company profile, valuation metrics,
// key stats, and 4-period income/balance/cashflow statements (annual + quarterly).
//
// Yahoo's quoteSummary endpoint has been intermittently gated since 2024
// (requires cookie/crumb from some IPs). We retry across query1/query2 with a
// desktop UA + Accept header and fall back to whatever partial data comes back.
// The client tolerates any subset of fields being null.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { getYahooBase } from "../_shared/apiSettings.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const FETCH_TIMEOUT_MS = 8000;
function fetchWithTimeout(input: string, init: RequestInit = {}, ms = FETCH_TIMEOUT_MS) {
  return fetch(input, { ...init, signal: AbortSignal.timeout(ms) });
}

// Simple in-memory cache (per isolate) — 10 minutes.
const CACHE_TTL_MS = 10 * 60_000;
const cache = new Map<string, { data: any; expires: number }>();

const SYMBOL_ALIAS: Record<string, string> = {
  "ZOMATO.NS": "ETERNAL.NS",
  ZOMATO: "ETERNAL.NS",
  "M_M.NS": "M&M.NS",
  M_M: "M&M.NS",
  "M_MFIN.NS": "M&MFIN.NS",
  M_MFIN: "M&MFIN.NS",
  "M%26M.NS": "M&M.NS",
  "M%26M": "M&M.NS",
  "M%26MFIN.NS": "M&MFIN.NS",
  "M%26MFIN": "M&MFIN.NS",
  TATAMOTORS: "TMPV.NS",
  "TATAMOTORS.NS": "TMPV.NS",
  "TATAMOTORS.BO": "TMPV.BO",
  "BRK.B": "BRK-B",
  "BRK.A": "BRK-A",
  "BF.B": "BF-B",
  "BF.A": "BF-A",
  SQ: "XYZ",
  FB: "META",
};

function normalizeSymbol(raw: string): string {
  let decoded = raw.trim();
  try { decoded = decodeURIComponent(decoded); } catch {}
  decoded = decoded
    .replace(/^M_MFIN(?=\.|$)/i, "M&MFIN")
    .replace(/^M_M(?=\.|$)/i, "M&M");
  const upper = decoded.toUpperCase();
  return SYMBOL_ALIAS[upper] || decoded;
}

const raw = (o: any) => (o == null ? null : (typeof o === "number" ? o : (o.raw ?? null)));
const str = (o: any) => (typeof o === "string" ? o : (o?.fmt ?? null));

interface StatementRow {
  endDate: number | null; // unix seconds
  totalRevenue?: number | null;
  costOfRevenue?: number | null;
  grossProfit?: number | null;
  operatingIncome?: number | null;
  netIncome?: number | null;
  ebit?: number | null;
  ebitda?: number | null;
  eps?: number | null;
  // balance sheet
  totalAssets?: number | null;
  totalLiab?: number | null;
  totalStockholderEquity?: number | null;
  cash?: number | null;
  totalCurrentAssets?: number | null;
  totalCurrentLiabilities?: number | null;
  longTermDebt?: number | null;
  // cashflow
  operatingCashflow?: number | null;
  investingCashflow?: number | null;
  financingCashflow?: number | null;
  capitalExpenditures?: number | null;
  freeCashflow?: number | null;
}

function mapIncome(rows: any[]): StatementRow[] {
  return (rows || []).map((r) => ({
    endDate: raw(r.endDate),
    totalRevenue: raw(r.totalRevenue),
    costOfRevenue: raw(r.costOfRevenue),
    grossProfit: raw(r.grossProfit),
    operatingIncome: raw(r.operatingIncome),
    netIncome: raw(r.netIncome),
    ebit: raw(r.ebit),
    ebitda: raw(r.ebitda),
    eps: raw(r.dilutedEPS) ?? raw(r.basicEPS),
  }));
}

function mapBalance(rows: any[]): StatementRow[] {
  return (rows || []).map((r) => ({
    endDate: raw(r.endDate),
    totalAssets: raw(r.totalAssets),
    totalLiab: raw(r.totalLiab),
    totalStockholderEquity: raw(r.totalStockholderEquity),
    cash: raw(r.cash),
    totalCurrentAssets: raw(r.totalCurrentAssets),
    totalCurrentLiabilities: raw(r.totalCurrentLiabilities),
    longTermDebt: raw(r.longTermDebt),
  }));
}

function mapCashflow(rows: any[]): StatementRow[] {
  return (rows || []).map((r) => ({
    endDate: raw(r.endDate),
    operatingCashflow: raw(r.totalCashFromOperatingActivities),
    investingCashflow: raw(r.totalCashflowsFromInvestingActivities),
    financingCashflow: raw(r.totalCashFromFinancingActivities),
    capitalExpenditures: raw(r.capitalExpenditures),
    freeCashflow:
      raw(r.totalCashFromOperatingActivities) != null && raw(r.capitalExpenditures) != null
        ? (raw(r.totalCashFromOperatingActivities) as number) + (raw(r.capitalExpenditures) as number)
        : null,
  }));
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const body = await req.json().catch(() => ({}));
    const symbolRaw: string = body?.symbol;
    if (!symbolRaw) {
      return new Response(JSON.stringify({ error: "symbol required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const symbol = normalizeSymbol(symbolRaw);
    const cacheKey = symbol.toUpperCase();
    const cached = cache.get(cacheKey);
    if (cached && cached.expires > Date.now()) {
      return new Response(JSON.stringify(cached.data), {
        headers: { ...corsHeaders, "Content-Type": "application/json", "x-cache": "hit" },
      });
    }

    const modules = [
      "summaryDetail",
      "defaultKeyStatistics",
      "financialData",
      "assetProfile",
      "price",
      "incomeStatementHistory",
      "incomeStatementHistoryQuarterly",
      "balanceSheetHistory",
      "balanceSheetHistoryQuarterly",
      "cashflowStatementHistory",
      "cashflowStatementHistoryQuarterly",
      "earnings",
    ].join(",");

    const encoded = encodeURIComponent(symbol);
    const yahooBase = await getYahooBase();
    const urls = [
      `${yahooBase}/v10/finance/quoteSummary/${encoded}?modules=${modules}`,
      `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encoded}?modules=${modules}`,
      `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encoded}?modules=${modules}`,
    ];
    const headers = {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      Accept: "application/json,text/plain,*/*",
    };

    let result: any = null;
    for (const url of urls) {
      try {
        const res = await fetchWithTimeout(url, { headers });
        if (!res.ok) continue;
        const json = await res.json().catch(() => null);
        result = json?.quoteSummary?.result?.[0] ?? null;
        if (result) break;
      } catch { /* try next */ }
    }

    if (!result) {
      return new Response(JSON.stringify({ error: "quoteSummary unavailable", symbol }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const summary = result.summaryDetail || {};
    const keyStats = result.defaultKeyStatistics || {};
    const finData = result.financialData || {};
    const profile = result.assetProfile || {};
    const price = result.price || {};

    const payload = {
      symbol,
      currency: str(price.currency) || null,
      profile: {
        longName: str(price.longName) || str(price.shortName) || null,
        sector: profile.sector || null,
        industry: profile.industry || null,
        website: profile.website || null,
        employees: raw(profile.fullTimeEmployees),
        description: profile.longBusinessSummary || null,
        country: profile.country || null,
        city: profile.city || null,
      },
      valuation: {
        marketCap: raw(summary.marketCap),
        enterpriseValue: raw(keyStats.enterpriseValue),
        trailingPE: raw(summary.trailingPE),
        forwardPE: raw(summary.forwardPE) ?? raw(keyStats.forwardPE),
        pegRatio: raw(keyStats.pegRatio),
        priceToBook: raw(keyStats.priceToBook),
        priceToSales: raw(summary.priceToSalesTrailing12Months),
        evToRevenue: raw(keyStats.enterpriseToRevenue),
        evToEbitda: raw(keyStats.enterpriseToEbitda),
      },
      trading: {
        beta: raw(summary.beta),
        fiftyTwoWeekHigh: raw(summary.fiftyTwoWeekHigh),
        fiftyTwoWeekLow: raw(summary.fiftyTwoWeekLow),
        avgVolume: raw(summary.averageVolume),
        avgVolume10Day: raw(summary.averageVolume10days),
        dividendYield: raw(summary.dividendYield),
        dividendRate: raw(summary.dividendRate),
        payoutRatio: raw(summary.payoutRatio),
        exDividendDate: raw(summary.exDividendDate),
        sharesOutstanding: raw(keyStats.sharesOutstanding),
        floatShares: raw(keyStats.floatShares),
        heldPercentInsiders: raw(keyStats.heldPercentInsiders),
        heldPercentInstitutions: raw(keyStats.heldPercentInstitutions),
      },
      growth: {
        trailingEps: raw(keyStats.trailingEps),
        forwardEps: raw(keyStats.forwardEps),
        earningsQuarterlyGrowth: raw(keyStats.earningsQuarterlyGrowth),
        revenueGrowth: raw(finData.revenueGrowth),
        earningsGrowth: raw(finData.earningsGrowth),
        profitMargins: raw(finData.profitMargins) ?? raw(keyStats.profitMargins),
        operatingMargins: raw(finData.operatingMargins),
        grossMargins: raw(finData.grossMargins),
        returnOnEquity: raw(finData.returnOnEquity),
        returnOnAssets: raw(finData.returnOnAssets),
        totalRevenue: raw(finData.totalRevenue),
        totalCash: raw(finData.totalCash),
        totalDebt: raw(finData.totalDebt),
        debtToEquity: raw(finData.debtToEquity),
        currentRatio: raw(finData.currentRatio),
        quickRatio: raw(finData.quickRatio),
      },
      statements: {
        income: {
          annual: mapIncome(result.incomeStatementHistory?.incomeStatementHistory || []),
          quarterly: mapIncome(result.incomeStatementHistoryQuarterly?.incomeStatementHistory || []),
        },
        balance: {
          annual: mapBalance(result.balanceSheetHistory?.balanceSheetStatements || []),
          quarterly: mapBalance(result.balanceSheetHistoryQuarterly?.balanceSheetStatements || []),
        },
        cashflow: {
          annual: mapCashflow(result.cashflowStatementHistory?.cashflowStatements || []),
          quarterly: mapCashflow(result.cashflowStatementHistoryQuarterly?.cashflowStatements || []),
        },
      },
    };

    cache.set(cacheKey, { data: payload, expires: Date.now() + CACHE_TTL_MS });

    return new Response(JSON.stringify(payload), {
      headers: { ...corsHeaders, "Content-Type": "application/json", "x-cache": "miss" },
    });
  } catch (e) {
    console.error("yahoo-stock-details error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
