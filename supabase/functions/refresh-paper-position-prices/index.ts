// Daily job that refreshes `paper_positions.current_price` for every open
// position across all users. Without this, unrealized P&L in the admin
// leaderboards is only as fresh as the last time each user opened the app.
//
// - Stocks: always stored in rupees, whatever currency the account shows. The
//   exchange comes from the stock list; US prices are multiplied by USD→INR.
// - Crypto (USD): Binance ticker for `{symbol}` (already USDT)
// - Crypto (INR): Binance USDT price × USD→INR (Yahoo `INR=X`)
//
// Runs safely: batched fetches, per-symbol failure isolation, single UPDATE
// per (symbol, market, currency) group.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { getYahooBase, getBinanceBase } from "../_shared/apiSettings.ts";
import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";
import { providerRegion, resolveStockSymbols } from "../_shared/market/symbols.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const BINANCE_CHUNK = 100;
const FETCH_TIMEOUT_MS = 8000;

async function fetchJson(url: string): Promise<any | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        Accept: "application/json",
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Yahoo price fetch. The batched `/v7/finance/quote` endpoint frequently
 * returns empty results without a crumb/cookie handshake, so we use the
 * more permissive `/v8/finance/chart/{symbol}` endpoint one symbol at a
 * time with bounded concurrency.
 */
async function yahooBatchPrices(symbols: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (symbols.length === 0) return out;
  const base = await getYahooBase();
  const CONCURRENCY = 6;

  async function fetchOne(sym: string) {
    const url = `${base}/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=1d`;
    const json = await fetchJson(url);
    const meta = json?.chart?.result?.[0]?.meta;
    const price = Number(meta?.regularMarketPrice ?? meta?.previousClose);
    if (Number.isFinite(price) && price > 0) out.set(sym, price);
  }

  for (let i = 0; i < symbols.length; i += CONCURRENCY) {
    await Promise.all(symbols.slice(i, i + CONCURRENCY).map(fetchOne));
  }
  return out;
}

/** Binance ticker/price — batched via ?symbols=[...]. */
async function binanceBatchPrices(symbols: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (symbols.length === 0) return out;
  const base = await getBinanceBase();
  for (let i = 0; i < symbols.length; i += BINANCE_CHUNK) {
    const chunk = symbols.slice(i, i + BINANCE_CHUNK);
    const symbolsParam = encodeURIComponent(JSON.stringify(chunk));
    const url = `${base}/api/v3/ticker/price?symbols=${symbolsParam}`;
    const json = await fetchJson(url);
    if (Array.isArray(json)) {
      for (const r of json) {
        const price = Number(r?.price);
        if (r?.symbol && Number.isFinite(price) && price > 0) {
          out.set(String(r.symbol), price);
        }
      }
    }
  }
  return out;
}

async function usdToInrRate(): Promise<number | null> {
  const base = await getYahooBase();
  const json = await fetchJson(`${base}/v8/finance/chart/INR=X?interval=1d&range=1d`);
  const meta = json?.chart?.result?.[0]?.meta;
  const rate = Number(meta?.regularMarketPrice ?? meta?.previousClose);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

serve(async (req) => {
  if (req.method !== "OPTIONS") {
    const deny = await rejectUntrustedJobCaller(req, corsHeaders);
    if (deny) return deny;
  }

  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const started = Date.now();
  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } },
  );

  try {
    // 1. Pull every distinct (symbol, market, currency) that has open positions.
    const { data: rows, error } = await supabase
      .from("paper_positions")
      .select("symbol, market, currency, entry_price");
    if (error) throw error;

    const stockEntry = new Map<string, number>(); // symbol → a price it was bought at
    const cryptoUSD = new Set<string>(); // symbol like BTCUSDT → binance
    const cryptoINR = new Set<string>(); // same, needs FX
    for (const r of rows ?? []) {
      // Skip index labels like "NIFTY 50" — not a tradable position price target.
      if (r.market === "stock" && !/\s/.test(r.symbol)) stockEntry.set(r.symbol, Number(r.entry_price));
      else if (r.market === "crypto") (r.currency === "USD" ? cryptoUSD : cryptoINR).add(r.symbol);
    }

    // 2. Fetch prices in parallel.
    const { map: providerBySymbol, unresolved } = await resolveStockSymbols(supabase, stockEntry.keys());
    const needsFx = cryptoINR.size > 0 || [...providerBySymbol.values()].some((s) => providerRegion(s) === "US");
    const [stockPrices, cryptoPrices, fx] = await Promise.all([
      yahooBatchPrices([...new Set(providerBySymbol.values())]),
      binanceBatchPrices([...new Set([...cryptoUSD, ...cryptoINR])]),
      needsFx ? usdToInrRate() : Promise.resolve(null),
    ]);

    // 3. Write updates one group at a time (small N).
    let updated = 0;
    let skipped = unresolved.length;

    async function apply(symbol: string, market: string, price: number, currency?: string) {
      if (!Number.isFinite(price) || price <= 0) { skipped++; return; }
      let update = supabase
        .from("paper_positions")
        .update({ current_price: price }, { count: "exact" })
        .eq("symbol", symbol)
        .eq("market", market);
      if (currency) update = update.eq("currency", currency);
      const { error: upErr, count } = await update;
      if (upErr) { skipped++; return; }
      updated += count ?? 0;
    }

    const jobs: Promise<void>[] = [];
    for (const [symbol, provider] of providerBySymbol) {
      const rate = providerRegion(provider) === "US" ? fx : 1;
      const price = (stockPrices.get(provider) ?? 0) * (rate ?? 0);
      // The same letters can be another company on the other exchange.
      const factor = price / (stockEntry.get(symbol) || price);
      if (price > 0 && factor > 0.02 && factor < 50) jobs.push(apply(symbol, "stock", price));
      else skipped++;
    }
    // USD-mode crypto positions are stored in the app as `usdPrice * VIRTUAL_USD_INR_RATE`
    // (see src/stores/cryptoStore.ts → cryptoAccountPriceInr). The `currency` column is a
    // *display mode* flag, not a price unit. Mirror that convention here so we don't turn
    // a $60k BTC entry into a raw 60000 current_price and blow up unrealized P&L.
    const VIRTUAL_USD_INR_RATE = 100;
    for (const s of cryptoUSD) {
      const p = cryptoPrices.get(s);
      if (p != null) jobs.push(apply(s, "crypto", p * VIRTUAL_USD_INR_RATE, "USD"));
      else skipped++;
    }
    if (fx) {
      for (const s of cryptoINR) {
        const p = cryptoPrices.get(s);
        if (p != null) jobs.push(apply(s, "crypto", p * fx, "INR"));
        else skipped++;
      }
    } else skipped += cryptoINR.size;

    // Run in small batches to avoid connection pressure.
    const BATCH = 10;
    for (let i = 0; i < jobs.length; i += BATCH) {
      await Promise.all(jobs.slice(i, i + BATCH));
    }

    return new Response(
      JSON.stringify({
        ok: true,
        stocks: stockEntry.size,
        cryptoUSD: cryptoUSD.size,
        cryptoINR: cryptoINR.size,
        rows_updated: updated,
        symbols_skipped: skipped,
        duration_ms: Date.now() - started,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    return new Response(
      JSON.stringify({ ok: false, error: String((e as Error)?.message ?? e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
