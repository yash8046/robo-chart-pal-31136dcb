// news-ingest — scheduler-only. Fetches configured RSS feeds, dedupes, stores
// pending items, then AI-summarises a bounded batch and publishes only items
// whose summary passes validation. Expired items are never inserted/published.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { rejectUntrustedJobCaller } from "../_shared/auth/cronGuard.ts";

const AI_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";
const CATEGORIES = ["indian_markets", "us_markets", "crypto", "business", "earnings", "economy", "global_markets"] as const;
const FRESHNESS = ["breaking", "routine", "earnings", "macro"] as const;
const DEFAULT_EXPIRY: Record<string, number> = { breaking: 4, routine: 10, earnings: 36, macro: 48 };

type Feed = { id: string; name: string; feed_url: string; default_category: string; max_items_per_run: number };
type RawItem = { title: string; link: string; excerpt: string; published: Date; image: string | null };

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

async function fetchT(url: string, init: RequestInit = {}, ms = 10000) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...init, signal: c.signal }); } finally { clearTimeout(t); }
}

const decode = (s: string) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/\s+/g, " ").trim();

function tag(block: string, name: string): string | null {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"));
  return m ? m[1] : null;
}
function attr(block: string, name: string, a: string): string | null {
  const m = block.match(new RegExp(`<${name}\\s[^>]*${a}=["']([^"']+)["']`, "i"));
  return m ? m[1].replace(/&amp;/g, "&") : null;
}

function parseFeed(xml: string): RawItem[] {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  const out: RawItem[] = [];
  for (const b of blocks) {
    const title = decode(tag(b, "title") ?? "");
    const link = decode(tag(b, "link") ?? "") || attr(b, "link", "href") || "";
    const excerpt = decode(tag(b, "description") ?? tag(b, "summary") ?? tag(b, "content:encoded") ?? "").slice(0, 1500);
    const dateStr = decode(tag(b, "pubDate") ?? tag(b, "published") ?? tag(b, "updated") ?? tag(b, "dc:date") ?? "");
    const published = new Date(dateStr);
    let image = attr(b, "media:content", "url") || attr(b, "media:thumbnail", "url") ||
      (/<enclosure[^>]*type=["']image/i.test(b) ? attr(b, "enclosure", "url") : null);
    if (!image) { const m = (tag(b, "description") ?? "").match(/<img[^>]+src=["']([^"']+)["']/i); image = m?.[1] ?? null; }
    if (!title || !/^https?:\/\//.test(link) || isNaN(published.getTime())) continue;
    out.push({ title, link, excerpt, published, image });
  }
  return out;
}

function canonical(u: string): string {
  try {
    const url = new URL(u);
    url.hash = "";
    for (const k of [...url.searchParams.keys()]) if (/^(utm_|ref|source|fbclid|gclid|cmp)/i.test(k)) url.searchParams.delete(k);
    url.hostname = url.hostname.replace(/^www\./, "").toLowerCase();
    url.protocol = "https:";
    return url.toString().replace(/\/$/, "");
  } catch { return u; }
}
const normTitle = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
async function sha(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function imageOk(u: string | null): Promise<string | null> {
  if (!u || !/^https:\/\//.test(u)) return null;
  try {
    const r = await fetchT(u, { method: "HEAD" }, 4000);
    const ct = r.headers.get("content-type") ?? "";
    return r.ok && ct.startsWith("image/") ? u : null;
  } catch { return null; }
}

// Every number in the AI output must appear in the source text — blocks invented figures.
function numbersGrounded(out: string, src: string): boolean {
  const norm = (s: string) => s.replace(/,/g, "");
  const srcN = new Set((norm(src).match(/\d+(?:\.\d+)?/g) ?? []));
  if (!(norm(out).match(/\d+(?:\.\d+)?/g) ?? []).every((n) => srcN.has(n))) return false;
  // Spelled-out quantities must also come from the source (blocks "thirty million" evasion).
  const srcL = src.toLowerCase();
  return (out.toLowerCase().match(NUMBER_WORDS) ?? []).every((w) => srcL.includes(w));
}
const NUMBER_WORDS = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|trillion|lakh|crore|half|double|triple)\b/g;

const SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["relevant", "headline", "summary", "category", "freshness", "symbols"],
  properties: {
    relevant: { type: "boolean" },
    headline: { type: "string" },
    summary: { type: "string" },
    category: { type: "string", enum: [...CATEGORIES] },
    freshness: { type: "string", enum: [...FRESHNESS] },
    symbols: { type: "array", items: { type: "string" } },
  },
};

const SYSTEM = `You rewrite financial news for a non-advisory market app.
Use ONLY facts in the provided source title and excerpt. Write every number with digits exactly as in the source; never spell numbers out. Never add prices, figures, quotes, dates or events not present in the source.
headline: original wording, max 14 words. summary: neutral, factual, 45-70 words, third person, no advice, no buy/sell/target/stop-loss language, no speculation.
symbols: exchange tickers (e.g. RELIANCE, TCS, AAPL, BTC) ONLY for companies/coins explicitly named in the source; otherwise [].
freshness: breaking (fast-moving intraday market move), routine (market update), earnings (results/corporate announcement), macro (central bank, inflation, GDP, policy).
relevant=false if not about markets, business, economy or crypto.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const denied = await rejectUntrustedJobCaller(req, corsHeaders);
  if (denied) return denied;

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const apiKey = Deno.env.get("LOVABLE_API_KEY");

  // Single-flight lease (5 min) on news_config.ingest_lock.updated_at
  await db.from("news_config").upsert({ key: "ingest_lock", value: {}, updated_at: new Date(0).toISOString() }, { onConflict: "key", ignoreDuplicates: true });
  const { data: lock } = await db.from("news_config").update({ updated_at: new Date().toISOString() })
    .eq("key", "ingest_lock").lt("updated_at", new Date(Date.now() - 5 * 60_000).toISOString()).select("key");
  if (!lock?.length) return json({ skipped: "another run in progress" });

  const stats = { feeds: 0, feed_errors: [] as string[], discovered: 0, inserted: 0, published: 0, rejected: 0, retried: 0, failed: 0, ai_paused: null as string | null };
  try {
    const { data: cfgRows } = await db.from("news_config").select("key,value").in("key", ["expiry_hours", "ingest"]);
    const cfg = Object.fromEntries((cfgRows ?? []).map((r) => [r.key, r.value]));
    const expiry: Record<string, number> = { ...DEFAULT_EXPIRY, ...(cfg.expiry_hours ?? {}) };
    const ing = { ai_batch: 12, max_attempts: 3, max_age_hours: 24, model: "google/gemini-3-flash-preview", ...(cfg.ingest ?? {}) };
    const now = Date.now();

    // 1) Discover
    const { data: feeds } = await db.from("news_sources").select("id,name,feed_url,default_category,max_items_per_run").eq("enabled", true);
    await Promise.all((feeds as Feed[] ?? []).map(async (f) => {
      try {
        const r = await fetchT(f.feed_url, { headers: { "User-Agent": "AlgoInsightNewsBot/1.0 (+https://algoinsight.in)" } });
        if (!r.ok) { stats.feed_errors.push(`${f.name}:${r.status}`); return; }
        const items = parseFeed(await r.text())
          .filter((i) => now - i.published.getTime() < ing.max_age_hours * 3600_000 && i.published.getTime() <= now + 600_000)
          .slice(0, f.max_items_per_run);
        stats.feeds++; stats.discovered += items.length;
        for (const it of items) {
          const can = canonical(it.link);
          const nt = normTitle(it.title);
          const titleHash = await sha(nt.split(" ").slice(0, 10).join(" "));
          const { data: dup } = await db.from("news_stories").select("id").eq("title_hash", titleHash).limit(1);
          if (dup?.length) continue;
          const exp = new Date(it.published.getTime() + expiry.routine * 3600_000);
          if (exp.getTime() <= now) continue;
          const { error } = await db.from("news_stories").insert({
            source_id: f.id, original_title: it.title.slice(0, 400), original_excerpt: it.excerpt || null,
            source_name: f.name, source_url: it.link, canonical_url: can,
            image_url: it.image, image_credit: it.image ? f.name : null, image_license: it.image ? "publisher feed image" : null,
            category: f.default_category, published_at: it.published.toISOString(), expires_at: exp.toISOString(),
            content_hash: await sha(nt), title_hash: titleHash, status: "pending",
          });
          if (!error) stats.inserted++;
          else if (error.code !== "23505") console.error("[news-ingest] insert", error.message);
        }
      } catch (e) { stats.feed_errors.push(`${f.name}:${(e as Error).name}`); }
    }));

    // 2) Summarise a bounded batch
    if (!apiKey) { stats.ai_paused = "LOVABLE_API_KEY missing"; return json(stats); }
    const { data: pending } = await db.from("news_stories")
      .select("id,original_title,original_excerpt,source_name,published_at,image_url,attempts,category")
      .eq("status", "pending").lte("next_attempt_at", new Date().toISOString()).gt("expires_at", new Date().toISOString())
      .order("published_at", { ascending: false }).limit(ing.ai_batch);

    for (const p of pending ?? []) {
      const src = `${p.original_title}\n${p.original_excerpt ?? ""}`;
      const bump = async (msg: string, permanent = false) => {
        const attempts = p.attempts + 1;
        const dead = permanent || attempts >= ing.max_attempts;
        await db.from("news_stories").update({
          attempts, last_error: msg.slice(0, 300), status: dead ? "failed" : "pending",
          next_attempt_at: new Date(Date.now() + 2 ** attempts * 10 * 60_000).toISOString(), updated_at: new Date().toISOString(),
        }).eq("id", p.id);
        dead ? stats.failed++ : stats.retried++;
      };
      let res: Response;
      try {
        res = await fetchT(AI_URL, {
          method: "POST",
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: ing.model,
            messages: [{ role: "system", content: SYSTEM }, { role: "user", content: `Source: ${p.source_name}\nTitle: ${p.original_title}\nExcerpt: ${p.original_excerpt ?? "(none)"}` }],
            response_format: { type: "json_schema", json_schema: { name: "news_item", strict: true, schema: SCHEMA } },
          }),
        }, 45000);
      } catch { await bump("ai timeout/network"); continue; }
      if (res.status === 402 || res.status === 403) { stats.ai_paused = `ai ${res.status}`; await res.text(); break; } // leave pending, untouched
      if (res.status === 429 || res.status >= 500) { await res.text(); await bump(`ai ${res.status}`); if (res.status === 429) break; continue; }
      if (!res.ok) { await bump(`ai ${res.status}: ${(await res.text()).slice(0, 120)}`); continue; }

      let out: { relevant: boolean; headline: string; summary: string; category: string; freshness: string; symbols: string[] };
      try { out = JSON.parse((await res.json()).choices?.[0]?.message?.content ?? ""); } catch { await bump("ai malformed json"); continue; }

      if (!out.relevant) {
        await db.from("news_stories").update({ status: "rejected", last_error: "not relevant", updated_at: new Date().toISOString() }).eq("id", p.id);
        stats.rejected++; continue;
      }
      const headline = (out.headline ?? "").trim();
      const summary = (out.summary ?? "").replace(/\s+/g, " ").trim();
      const words = summary.split(" ").length;
      if (headline.length < 10 || headline.length > 140 || words < 35 || words > 90 || summary.length < 120) { await bump(`invalid length h=${headline.length} w=${words}`); continue; }
      if (!numbersGrounded(`${headline} ${summary}`, src)) { await bump("ungrounded numbers"); continue; }
      if (/\b(buy|sell|target price|stop[- ]loss|should invest)\b/i.test(summary)) { await bump("advisory language"); continue; }

      const srcUpper = src.toUpperCase();
      const symbols = [...new Set((out.symbols ?? []).map((s) => s.toUpperCase().replace(/\.(NS|BO)$/, "").trim()))]
        .filter((s) => /^[A-Z0-9&-]{1,15}$/.test(s) && srcUpper.includes(s)).slice(0, 5);
      const fresh = FRESHNESS.includes(out.freshness as never) ? out.freshness : "routine";
      const category = CATEGORIES.includes(out.category as never) ? out.category : p.category;
      const expires = new Date(new Date(p.published_at).getTime() + (expiry[fresh] ?? 10) * 3600_000);
      if (expires.getTime() <= Date.now()) {
        await db.from("news_stories").update({ status: "rejected", last_error: "expired before publish", updated_at: new Date().toISOString() }).eq("id", p.id);
        stats.rejected++; continue;
      }
      const image = await imageOk(p.image_url);
      const { error } = await db.from("news_stories").update({
        title: headline, summary, category, freshness_class: fresh, related_symbols: symbols,
        expires_at: expires.toISOString(), image_url: image, ...(image ? {} : { image_credit: null, image_license: null }),
        status: "published", last_error: null, updated_at: new Date().toISOString(),
      }).eq("id", p.id).eq("status", "pending");
      if (error) await bump(`publish: ${error.message}`); else stats.published++;
    }
    return json(stats);
  } catch (e) {
    console.error("[news-ingest] run failed", (e as Error).message);
    return json({ error: "ingest failed", stats }, 500);
  } finally {
    await db.from("news_config").update({ updated_at: new Date(0).toISOString() }).eq("key", "ingest_lock");
  }
});
