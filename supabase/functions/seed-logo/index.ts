// On-demand premium logo seeder.
// Pipeline: Firecrawl branding (best) -> Wikipedia REST -> fail
// Raster results are AI-upscaled to crisp 512x512 PNGs via Lovable AI (Gemini image)
// before being uploaded to the public 'stock-logos' bucket as {SYMBOL}.png|svg
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const BUCKET = 'stock-logos';
const MIN_BYTES = 800; // reject suspiciously tiny "placeholder" responses
const UPSCALE_THRESHOLD_BYTES = 40_000; // anything under ~40KB likely benefits from upscaling

// ---------------------------------------------------------------------------
// AI Upscaler: turn a low-res raster logo into a sharp 512x512 PNG.
// Uses Lovable AI Gateway (free Gemini image model) — no extra API key needed.
// ---------------------------------------------------------------------------
async function blobToDataUrl(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
  const b64 = btoa(bin);
  const mime = blob.type || 'image/png';
  return `data:${mime};base64,${b64}`;
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const m = dataUrl.match(/^data:(.+);base64,(.+)$/);
    if (!m) return null;
    const mime = m[1];
    const bin = atob(m[2]);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  } catch {
    return null;
  }
}

async function aiUpscale(blob: Blob): Promise<Blob | null> {
  const key = Deno.env.get('LOVABLE_API_KEY');
  if (!key) return null;
  try {
    const dataUrl = await blobToDataUrl(blob);
    const res = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash-image',
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text: 'Upscale this company logo to a crisp, high-resolution 512x512 PNG. Preserve the EXACT original design, colors, typography and proportions — do not redesign, do not add or remove elements. Center it on a clean transparent background with subtle padding. Output only the upscaled logo image.',
              },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
        modalities: ['image', 'text'],
      }),
    });
    if (!res.ok) {
      console.warn('AI upscale failed:', res.status, await res.text().catch(() => ''));
      return null;
    }
    const data = await res.json();
    const outUrl = data?.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    if (!outUrl) return null;
    const outBlob = dataUrlToBlob(outUrl);
    if (!outBlob || outBlob.size < 1000) return null;
    return outBlob;
  } catch (e) {
    console.warn('AI upscale error:', e instanceof Error ? e.message : e);
    return null;
  }
}

interface SeedResult {
  success: boolean;
  source?: 'firecrawl' | 'wikipedia' | 'direct' | 'crypto-cdn';
  url?: string;
  ext?: string;
  upscaled?: boolean;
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
  const apiKey = Deno.env.get('FIRECRAWL_API_KEY_1') || Deno.env.get('FIRECRAWL_API_KEY');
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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const { symbol, domain, name, assetType = 'stock', sourceUrls = [] } = await req.json();
    if (!symbol || typeof symbol !== 'string') {
      return new Response(JSON.stringify({ success: false, error: 'symbol required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const sym = symbol.replace(/[^A-Z0-9_]/gi, '_').replace(/_+/g, '_').toUpperCase();
    const isCrypto = assetType === 'crypto';
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    // Build candidate URL list in priority order
    const candidates: Array<{ source: SeedResult['source']; url: string }> = [];

    if (isCrypto && Array.isArray(sourceUrls)) {
      for (const url of sourceUrls) {
        if (typeof url === 'string' && /^https:\/\//i.test(url)) candidates.push({ source: 'crypto-cdn', url });
      }
    }
    if (!isCrypto && domain) {
      const fc = await tryFirecrawl(domain);
      if (fc) candidates.push({ source: 'firecrawl', url: fc });
      candidates.push({ source: 'direct', url: `https://www.google.com/s2/favicons?domain=${domain}&sz=256` });
      candidates.push({ source: 'direct', url: `https://icons.duckduckgo.com/ip3/${domain}.ico` });
    }
    if (!isCrypto && name) {
      const wiki = await tryWikipedia(name);
      if (wiki) candidates.push({ source: 'wikipedia', url: wiki });
    }
    // Try each candidate, upload first one that yields a valid blob
    for (const c of candidates) {
      const fetched = await fetchAsBlob(c.url);
      if (!fetched) continue;

      // AI upscale low-res raster logos to a crisp 512x512 PNG.
      // Skip SVGs (already vector) and already-large images.
      let finalBlob: Blob = fetched.blob;
      let finalExt = fetched.ext;
      let upscaled = false;
      if (fetched.ext !== 'svg' && fetched.blob.size < UPSCALE_THRESHOLD_BYTES) {
        const hi = await aiUpscale(fetched.blob);
        if (hi) {
          finalBlob = hi;
          finalExt = 'png';
          upscaled = true;
          console.log(`Upscaled ${sym}: ${fetched.blob.size}B -> ${hi.size}B`);
        }
      }

      const path = isCrypto ? `crypto/${sym}.${finalExt}` : `${sym}.${finalExt}`;
      const { error: upErr } = await supabase.storage
        .from(BUCKET)
        .upload(path, finalBlob, {
          cacheControl: '31536000',
          upsert: true,
          contentType: finalBlob.type || `image/${finalExt}`,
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
          ext: finalExt,
          upscaled,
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
