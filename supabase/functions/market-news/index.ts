// market-news — thin, cached proxy for public market headlines.
//
// Reuses the existing Yahoo Finance data path the app already relies on for
// quotes and movers. No database writes, no new tables: results are held in an
// in-isolate cache for 10 minutes so repeated feed opens cost nothing.
//
// Attribution: the publisher name, publication time and original link are
// returned untouched so the client can credit the source.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const TTL_MS = 10 * 60_000;
let cache: { items: unknown[]; ts: number } | null = null;

// A small, stable set of broad-market feeds — index level, not per-symbol, so
// one fetch serves every user.
const FEEDS = [
  "https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5EGSPC&region=US&lang=en-US",
  "https://feeds.finance.yahoo.com/rss/2.0/headline?s=%5ENSEI&region=IN&lang=en-IN",
  "https://feeds.finance.yahoo.com/rss/2.0/headline?s=BTC-USD&region=US&lang=en-US",
];

function tag(xml: string, name: string): string | undefined {
  const m = xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  if (!m) return undefined;
  return m[1]
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function hostName(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./, "");
  } catch {
    return "Yahoo Finance";
  }
}

async function fetchFeed(url: string, timeoutMs = 4500): Promise<string | null> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        Accept: "application/rss+xml, application/xml, text/xml",
      },
    });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

function parseItems(xml: string) {
  const out: {
    id: string;
    title: string;
    summary?: string;
    link: string;
    source: string;
    publishedAt?: string;
  }[] = [];
  const blocks = xml.split(/<item[\s>]/i).slice(1);
  for (const block of blocks) {
    const body = block.slice(0, block.search(/<\/item>/i));
    const title = tag(body, "title");
    const link = tag(body, "link");
    if (!title || !link) continue;
    const pub = tag(body, "pubDate");
    out.push({
      id: (tag(body, "guid") || link).slice(0, 180),
      title,
      summary: tag(body, "description")?.slice(0, 400),
      link,
      source: hostName(link),
      publishedAt: pub ? new Date(pub).toISOString() : undefined,
    });
  }
  return out;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  let limit = 12;
  try {
    const body = await req.json();
    const n = Number(body?.limit);
    if (Number.isFinite(n)) limit = Math.min(30, Math.max(1, Math.floor(n)));
  } catch {
    /* body optional */
  }

  if (cache && Date.now() - cache.ts < TTL_MS) {
    return json({ items: cache.items.slice(0, limit), cached: true });
  }

  const feeds = await Promise.all(FEEDS.map((u) => fetchFeed(u)));
  const merged = feeds.filter(Boolean).flatMap((xml) => parseItems(xml as string));

  // De-duplicate by link, newest first.
  const seen = new Set<string>();
  const items = merged
    .filter((i) => (seen.has(i.link) ? false : (seen.add(i.link), true)))
    .sort((a, b) => (b.publishedAt || "").localeCompare(a.publishedAt || ""))
    .slice(0, 30);

  if (items.length > 0) cache = { items, ts: Date.now() };

  return json({ items: items.slice(0, limit), cached: false });
});
