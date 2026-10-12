// Nightly job that expands the pSEO keyword surface based on real search
// demand. Pulls the last 28 days of Google Search Console queries for
// algoinsight.in, matches each to a known asset/indicator/strategy, and
// upserts a corresponding row into public.seo_pages so it appears in the
// sitemap and gets flagged as indexable.
//
// verify_jwt = false — invoked by pg_cron. Requires the GSC_ACCESS_TOKEN
// secret (OAuth access token for a user with access to the site property)
// or a Google Service Account JSON in GSC_SERVICE_ACCOUNT_JSON. If neither
// is set the job runs in "fallback mode" and just re-syncs seo_pages from
// the static asset catalog so the table stays populated.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GSC_SITE = Deno.env.get("GSC_SITE_URL") ?? "sc-domain:algoinsight.in";
const GSC_TOKEN = Deno.env.get("GSC_ACCESS_TOKEN"); // optional

const admin = createClient(SUPABASE_URL, SERVICE_KEY, {
  auth: { persistSession: false },
});

type SeoRow = {
  slug: string;
  kind: string;
  symbol?: string;
  title: string;
  description: string;
  priority?: number;
  changefreq?: string;
  indexable?: boolean;
  metadata?: Record<string, unknown>;
};

// ---- Static asset catalog (kept in sync with src/lib/seo/assetCatalog.ts) ----

const CRYPTO = [
  "bitcoin","ethereum","solana","bnb","xrp","cardano","dogecoin","avalanche",
  "polkadot","polygon","chainlink","tron","litecoin","shiba-inu","uniswap",
  "cosmos","arbitrum","optimism","aptos","near","sui","pepe","toncoin",
  "stellar","hedera","filecoin","ethereum-classic","vechain","algorand",
  "internet-computer",
];

const INDIA = [
  "reliance","tcs","hdfcbank","infy","icicibank","hindunilvr","itc","sbin",
  "bhartiartl","kotakbank","lt","axisbank","asianpaint","maruti","sunpharma",
  "titan","wipro","hcltech","ultracemco","nestleind","bajfinance","adaniports",
  "powergrid","ntpc","tatamotors","tatasteel","coalindia","grasim","jsw-steel",
];

const US = [
  "aapl","msft","googl","amzn","meta","nvda","tsla","brk-b","jpm","v","wmt",
  "xom","unh","ma","pg","jnj","hd","lly","abbv","cost","avgo","orcl","adbe",
  "nflx","crm","amd","intc","dis","ko","pep",
];

const INDICATORS = [
  "rsi","macd","moving-average","bollinger-bands","fibonacci","adx","atr",
  "supertrend","stochastic","cci","obv","vwap","support-resistance",
  "pivot-points","ichimoku",
];

const STRATEGIES = [
  "golden-cross","death-cross","breakout","macd-crossover","rsi-divergence",
  "bollinger-squeeze","moving-average-crossover","supertrend-flip",
  "gap-and-go","opening-range-breakout",
];

// ---- Baseline sync from the catalog ----

function baselineRows(): SeoRow[] {
  const rows: SeoRow[] = [];
  for (const t of US) {
    rows.push({
      slug: `/stocks/${t}`,
      kind: "stock_us",
      symbol: t.toUpperCase(),
      title: `${t.toUpperCase()} stock analysis, price and AI insight`,
      description: `${t.toUpperCase()} live price, technicals, fundamentals and AI-generated observational insight.`,
      priority: 0.7,
    });
  }
  for (const t of INDIA) {
    rows.push({
      slug: `/stocks/${t}`,
      kind: "stock_in",
      symbol: `${t.toUpperCase()}.NS`,
      title: `${t.toUpperCase()} share price, technicals and AI insight`,
      description: `${t.toUpperCase()} NSE live price, technical indicators and AI-generated observational insight.`,
      priority: 0.8,
    });
  }
  for (const s of CRYPTO) {
    rows.push({
      slug: `/crypto-asset/${s}`,
      kind: "crypto",
      symbol: s,
      title: `${s.replace(/-/g, " ")} price, chart and AI insight`,
      description: `${s.replace(/-/g, " ")} live price, 24h change, technicals and AI observational insight.`,
      priority: 0.7,
    });
  }
  for (const s of INDICATORS) {
    rows.push({
      slug: `/indicator/${s}`,
      kind: "indicator",
      title: `${s.replace(/-/g, " ")} — how it works and how traders read it`,
      description: `Guide to ${s.replace(/-/g, " ")}: formula, signals, and how to combine it with other indicators.`,
      priority: 0.6,
    });
  }
  for (const s of STRATEGIES) {
    rows.push({
      slug: `/strategy/${s}`,
      kind: "strategy",
      title: `${s.replace(/-/g, " ")} strategy — rules, backtest and examples`,
      description: `Definition, rules and worked example for the ${s.replace(/-/g, " ")} strategy.`,
      priority: 0.6,
    });
  }
  return rows;
}

// ---- GSC pull ----

interface GscRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  position: number;
}

async function pullSearchConsoleQueries(): Promise<GscRow[]> {
  if (!GSC_TOKEN) return [];
  const end = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.now() - 28 * 86400_000).toISOString().slice(0, 10);
  const url = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(GSC_SITE)}/searchAnalytics/query`;
  try {
    const r = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${GSC_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        startDate: start,
        endDate: end,
        dimensions: ["query"],
        rowLimit: 5000,
      }),
    });
    if (!r.ok) {
      console.warn("[seo-keyword-expansion] GSC status", r.status, await r.text());
      return [];
    }
    const j = await r.json();
    return (j.rows ?? []) as GscRow[];
  } catch (e) {
    console.warn("[seo-keyword-expansion] GSC error", e);
    return [];
  }
}

// Very light query → slug mapper. Only creates entries the codebase actually
// has templates for; everything else is skipped so we never publish 404s.
function mapQueryToRow(q: string, impressions: number): SeoRow | null {
  const norm = q.toLowerCase().trim().replace(/\s+/g, "-");
  const indicatorHit = INDICATORS.find((i) => norm.includes(i));
  const strategyHit = STRATEGIES.find((s) => norm.includes(s));
  const cryptoHit = CRYPTO.find((c) => norm.includes(c));
  const indianHit = INDIA.find((t) => norm.includes(t));
  const usHit = US.find((t) => norm.includes(t));

  const boost = Math.min(0.3, Math.log10(impressions + 1) / 20);

  if (indicatorHit && (indianHit || usHit)) {
    const t = indianHit ?? usHit!;
    return {
      slug: `/stocks/${t}/${indicatorHit}`,
      kind: "stock_analysis",
      symbol: (indianHit ? `${t.toUpperCase()}.NS` : t.toUpperCase()),
      title: `${t.toUpperCase()} ${indicatorHit.replace(/-/g, " ")} — live signal and interpretation`,
      description: `${t.toUpperCase()} ${indicatorHit.replace(/-/g, " ")} value, how to read it, and today's observational bias.`,
      priority: 0.5 + boost,
      metadata: { source: "gsc", query: q, impressions },
    };
  }
  if (cryptoHit) {
    return {
      slug: `/crypto-asset/${cryptoHit}`,
      kind: "crypto",
      symbol: cryptoHit,
      title: `${cryptoHit.replace(/-/g, " ")} price, chart and AI insight`,
      description: `${cryptoHit.replace(/-/g, " ")} live price, technicals and observational AI insight.`,
      priority: 0.6 + boost,
      metadata: { source: "gsc", query: q, impressions },
    };
  }
  if (indianHit || usHit) {
    const t = indianHit ?? usHit!;
    return {
      slug: `/stocks/${t}`,
      kind: indianHit ? "stock_in" : "stock_us",
      symbol: indianHit ? `${t.toUpperCase()}.NS` : t.toUpperCase(),
      title: `${t.toUpperCase()} — price, chart and AI insight`,
      description: `${t.toUpperCase()} live quote, technicals and observational AI insight.`,
      priority: 0.6 + boost,
      metadata: { source: "gsc", query: q, impressions },
    };
  }
  if (strategyHit) {
    return {
      slug: `/strategy/${strategyHit}`,
      kind: "strategy",
      title: `${strategyHit.replace(/-/g, " ")} strategy — rules and examples`,
      description: `Definition and worked example for the ${strategyHit.replace(/-/g, " ")} strategy.`,
      priority: 0.55 + boost,
      metadata: { source: "gsc", query: q, impressions },
    };
  }
  return null;
}

async function upsertRows(rows: SeoRow[]) {
  if (!rows.length) return { inserted: 0 };
  const payload = rows.map((r) => ({
    slug: r.slug,
    kind: r.kind,
    symbol: r.symbol ?? null,
    title: r.title,
    description: r.description,
    priority: r.priority ?? 0.5,
    changefreq: r.changefreq ?? "daily",
    indexable: r.indexable ?? true,
    metadata: r.metadata ?? {},
    last_generated_at: new Date().toISOString(),
  }));
  const { error, count } = await admin
    .from("seo_pages")
    .upsert(payload, { onConflict: "slug", count: "exact" });
  if (error) {
    console.error("[seo-keyword-expansion] upsert error", error);
    return { inserted: 0, error: error.message };
  }
  return { inserted: count ?? payload.length };
}

serve(async (req) => {
  if (req.method !== "OPTIONS") {
    const deny = await rejectUntrustedJobCaller(req, {});
    if (deny) return deny;
  }

  const started = Date.now();
  const baseline = baselineRows();
  const baselineRes = await upsertRows(baseline);

  const gscRows = await pullSearchConsoleQueries();
  const seen = new Set<string>();
  const expansions: SeoRow[] = [];
  for (const row of gscRows) {
    if (row.impressions < 5) continue;
    const q = row.keys?.[0];
    if (!q) continue;
    const mapped = mapQueryToRow(q, row.impressions);
    if (mapped && !seen.has(mapped.slug)) {
      seen.add(mapped.slug);
      expansions.push(mapped);
    }
  }
  const expansionRes = await upsertRows(expansions);

  const body = {
    ok: true,
    baseline_upserted: baselineRes.inserted,
    gsc_queries: gscRows.length,
    expansion_upserted: expansionRes.inserted,
    elapsed_ms: Date.now() - started,
  };
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
  });
});
