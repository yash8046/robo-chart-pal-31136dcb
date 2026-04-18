// On-demand premium logo seeder.
// Pipeline: Firecrawl branding (best) -> Wikipedia REST -> Clearbit 512 -> fail
// Successful logos are uploaded to the public 'stock-logos' bucket as {SYMBOL}.png|svg
import { createClient } from 'jsr:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const BUCKET = 'stock-logos';
const MIN_BYTES = 800; // reject suspiciously tiny "placeholder" responses

interface SeedResult {
  success: boolean;
  source?: 'firecrawl' | 'wikipedia' | 'clearbit';
  url?: string;
  ext?: string;
  error?: string;
}

async function fetchAsBlob(url: string): Promise<{ blob: Blob; ext: string } | null> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 LogoSeeder/1.0' },
      redirect: 'follow',
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (blob.size < MIN_BYTES) return null;
    const ct = (blob.type || res.headers.get('content-type') || '').toLowerCase();
    let ext = 'png';
    if (ct.includes('svg')) ext = 'svg';
    else if (ct.includes('jpeg') || ct.includes('jpg')) ext = 'jpg';
    else if (ct.includes('webp')) ext = 'webp';
    else if (ct.includes('png')) ext = 'png';
    else {
      // Try inferring from URL
      const m = url.match(/\.(svg|png|jpg|jpeg|webp)(\?|$)/i);
      if (m) ext = m[1].toLowerCase().replace('jpeg', 'jpg');
    }
    return { blob, ext };
  } catch {
    return null;
  }
}

// 1. Firecrawl scrape with `branding` format — extracts the official logo URL
async function tryFirecrawl(domain: string): Promise<string | null> {
  const apiKey = Deno.env.get('FIRECRAWL_API_KEY');
  if (!apiKey) return null;
  try {
    const res = await fetch('https://api.firecrawl.dev/v2/scrape', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url: `https://${domain}`,
        formats: ['branding'],
        onlyMainContent: false,
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const branding = data?.data?.branding ?? data?.branding;
    return branding?.logo || branding?.images?.logo || null;
  } catch {
    return null;
  }
}

// 2. Wikipedia REST: search for company page, extract infobox image
async function tryWikipedia(companyName: string): Promise<string | null> {
  try {
    // Search for the company page
    const searchRes = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(companyName + ' company')}&format=json&origin=*&srlimit=1`
    );
    if (!searchRes.ok) return null;
    const searchData = await searchRes.json();
    const title = searchData?.query?.search?.[0]?.title;
    if (!title) return null;

    // Get page images (the lead image is usually the logo)
    const imgRes = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(title)}&prop=pageimages&piprop=original&format=json&origin=*`
    );
    if (!imgRes.ok) return null;
    const imgData = await imgRes.json();
    const pages = imgData?.query?.pages;
    if (!pages) return null;
    const pageId = Object.keys(pages)[0];
    return pages[pageId]?.original?.source || null;
  } catch {
    return null;
  }
}

// 3. Clearbit at high res
function clearbitUrl(domain: string): string {
  return `https://logo.clearbit.com/${domain}?size=512`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const { symbol, domain, name } = await req.json();
    if (!symbol || typeof symbol !== 'string') {
      return new Response(JSON.stringify({ success: false, error: 'symbol required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const sym = symbol.replace(/[^A-Z0-9_]/gi, '_').toUpperCase();
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    // Build candidate URL list in priority order
    const candidates: Array<{ source: SeedResult['source']; url: string }> = [];

    if (domain) {
      const fc = await tryFirecrawl(domain);
      if (fc) candidates.push({ source: 'firecrawl', url: fc });
    }
    if (name) {
      const wiki = await tryWikipedia(name);
      if (wiki) candidates.push({ source: 'wikipedia', url: wiki });
    }
    if (domain) {
      candidates.push({ source: 'clearbit', url: clearbitUrl(domain) });
    }

    // Try each candidate, upload first one that yields a valid blob
    for (const c of candidates) {
      const fetched = await fetchAsBlob(c.url);
      if (!fetched) continue;

      const path = `${sym}.${fetched.ext}`;
      const { error: upErr } = await supabase.storage
        .from(BUCKET)
        .upload(path, fetched.blob, {
          cacheControl: '31536000',
          upsert: true,
          contentType: fetched.blob.type || `image/${fetched.ext}`,
        });

      if (upErr) {
        console.error(`Upload failed for ${path}:`, upErr.message);
        continue;
      }

      const { data: pub } = supabase.storage.from(BUCKET).getPublicUrl(path);
      return new Response(
        JSON.stringify({
          success: true,
          source: c.source,
          url: pub.publicUrl,
          ext: fetched.ext,
        } satisfies SeedResult),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Return 200 with success:false so supabase.functions.invoke doesn't throw.
    // The frontend checks `data.success` and gracefully falls back to gradient initials.
    return new Response(
      JSON.stringify({ success: false, error: 'No valid logo source found' } satisfies SeedResult),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'unknown';
    return new Response(JSON.stringify({ success: false, error: msg } satisfies SeedResult), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
