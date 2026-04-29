import { createClient } from 'jsr:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

const BUCKET = 'stock-logos';
const MAX_BATCH = 50;
const MIN_BYTES = 900;
const MIN_DIMENSION = 100;

const DOMAIN_MAP: Record<string, string> = {
  RELIANCE: 'ril.com', TCS: 'tcs.com', INFY: 'infosys.com', HDFCBANK: 'hdfcbank.com', ICICIBANK: 'icicibank.com',
  WIPRO: 'wipro.com', SBIN: 'sbi.co.in', BHARTIARTL: 'airtel.in', ITC: 'itcportal.com', KOTAKBANK: 'kotak.com',
  LT: 'larsentoubro.com', AXISBANK: 'axisbank.com', BAJFINANCE: 'bajajfinserv.in', BAJAJFINSV: 'bajajfinserv.in',
  MARUTI: 'marutisuzuki.com', HCLTECH: 'hcltech.com', SUNPHARMA: 'sunpharma.com', TITAN: 'titan.co.in',
  TATASTEEL: 'tatasteel.com', TATAMOTORS: 'tatamotors.com', TATACONSUM: 'tataconsumer.com', TECHM: 'techmahindra.com',
  ONGC: 'ongcindia.com', NTPC: 'ntpc.co.in', POWERGRID: 'powergrid.in', ULTRACEMCO: 'ultratechcement.com',
  ADANIENT: 'adani.com', ADANIPORTS: 'adaniports.com', COALINDIA: 'coalindia.in', DRREDDY: 'drreddys.com',
  HINDALCO: 'hindalco.com', NESTLEIND: 'nestle.in', HINDUNILVR: 'hul.co.in', ASIANPAINT: 'asianpaints.com',
  'BAJAJ-AUTO': 'bajajauto.com', BAJAJ_AUTO: 'bajajauto.com', CIPLA: 'cipla.com', EICHERMOT: 'eichermotors.com',
  GRASIM: 'grasim.com', HEROMOTOCO: 'heromotocorp.com', INDUSINDBK: 'indusind.com', JSWSTEEL: 'jsw.in',
  'M&M': 'mahindra.com', M_M: 'mahindra.com', SBILIFE: 'sbilife.co.in', SHRIRAMFIN: 'shriramfinance.in',
  HDFCLIFE: 'hdfclife.com', APOLLOHOSP: 'apollohospitals.com', BEL: 'bel-india.in', JIOFIN: 'jfs.in',
  ETERNAL: 'eternal.com', ZOMATO: 'zomato.com', TRENT: 'trentlimited.com',
  AAPL: 'apple.com', MSFT: 'microsoft.com', GOOGL: 'abc.xyz', GOOG: 'abc.xyz', AMZN: 'amazon.com', TSLA: 'tesla.com',
  META: 'meta.com', NVDA: 'nvidia.com', NFLX: 'netflix.com', JPM: 'jpmorganchase.com', V: 'visa.com', MA: 'mastercard.com',
};

const SYMBOL_ALIAS: Record<string, string> = { ZOMATO: 'ETERNAL.NS', 'ZOMATO.NS': 'ETERNAL.NS', TATAMOTORS: 'TMPV.NS', 'TATAMOTORS.NS': 'TMPV.NS' };

type StockRow = {
  id: string;
  symbol: string;
  name: string;
  yahoo_symbol: string;
  company_domain?: string | null;
  logo_path?: string | null;
  logo_url?: string | null;
  logo_status?: string | null;
};

type LogoCandidate = { source: 'firecrawl' | 'clearbit' | 'api'; url: string; score: number };

type Validation = { ok: boolean; blob?: Blob; contentType?: string; ext?: string; reason?: string; width?: number; height?: number };

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

function cleanSymbol(symbol: string) {
  return symbol.trim().replace(/\.NS$|\.BO$/i, '').replace(/[^A-Z0-9&-]/gi, '_').replace(/_+/g, '_').toUpperCase();
}

function normalizeDomain(value: string | null | undefined) {
  if (!value) return null;
  try {
    const raw = value.trim().replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0].toLowerCase();
    return raw && raw.includes('.') ? raw : null;
  } catch { return null; }
}

function absoluteUrl(src: string, base: string) {
  try { return new URL(src, base).href; } catch { return null; }
}

function looksBadLogoUrl(url: string) {
  return /favicon|apple-touch-icon|sprite|placeholder|blank|transparent|loader|pixel|tracking/i.test(url);
}

async function storageExists(supabase: any, path: string) {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  return !error && data && data.size > MIN_BYTES;
}

function pngDims(buf: Uint8Array) {
  if (buf.length < 24 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  return { width: dv.getUint32(16), height: dv.getUint32(20) };
}

function jpegDims(buf: Uint8Array) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) { offset += 1; continue; }
    const marker = buf[offset + 1];
    const length = (buf[offset + 2] << 8) + buf[offset + 3];
    if (length < 2) return null;
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
      return { height: (buf[offset + 5] << 8) + buf[offset + 6], width: (buf[offset + 7] << 8) + buf[offset + 8] };
    }
    offset += 2 + length;
  }
  return null;
}

async function svgDims(blob: Blob) {
  const text = await blob.text();
  const viewBox = text.match(/viewBox=["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)/i);
  if (viewBox) return { width: Number(viewBox[1]), height: Number(viewBox[2]) };
  const width = text.match(/\bwidth=["']([\d.]+)/i);
  const height = text.match(/\bheight=["']([\d.]+)/i);
  if (width && height) return { width: Number(width[1]), height: Number(height[1]) };
  return { width: 512, height: 512 };
}

async function imageDimensions(blob: Blob, ext: string) {
  if (ext === 'svg') return svgDims(blob);
  const buf = new Uint8Array(await blob.arrayBuffer());
  return ext === 'png' ? pngDims(buf) : jpegDims(buf);
}

async function validateLogoUrl(url: string): Promise<Validation> {
  if (!/^https:\/\//i.test(url)) return { ok: false, reason: 'non-https logo url' };
  if (looksBadLogoUrl(url)) return { ok: false, reason: 'favicon or placeholder url rejected' };
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 AlgoInsightLogoFetcher/1.0' }, redirect: 'follow' });
    if (!res.ok) return { ok: false, reason: `logo http ${res.status}` };
    const blob = await res.blob();
    if (blob.size < MIN_BYTES) return { ok: false, reason: 'logo file too small' };
    const ct = (blob.type || res.headers.get('content-type') || '').toLowerCase();
    let ext: string | null = null;
    if (ct.includes('png')) ext = 'png';
    else if (ct.includes('svg')) ext = 'svg';
    else if (ct.includes('jpeg') || ct.includes('jpg')) ext = 'jpg';
    else {
      const m = url.match(/\.(png|svg|jpg|jpeg)(\?|#|$)/i);
      ext = m ? m[1].toLowerCase().replace('jpeg', 'jpg') : null;
    }
    if (!ext) return { ok: false, reason: `unsupported logo type: ${ct || 'unknown'}` };
    const dims = await imageDimensions(blob, ext);
    if (!dims) return { ok: false, reason: 'unable to read logo dimensions' };
    if (dims.width < MIN_DIMENSION || dims.height < MIN_DIMENSION) return { ok: false, reason: `logo too small ${dims.width}x${dims.height}` };
    return { ok: true, blob, contentType: ct || blob.type || `image/${ext}`, ext, width: dims.width, height: dims.height };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : 'logo fetch failed' };
  }
}

async function blobToDataUrl(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `data:${blob.type || 'image/png'};base64,${btoa(bin)}`;
}

function dataUrlToBlob(dataUrl: string) {
  const match = dataUrl.match(/^data:(.+);base64,(.+)$/);
  if (!match) return null;
  const bin = atob(match[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: match[1] || 'image/png' });
}

async function convertToPng(blob: Blob) {
  if ((blob.type || '').includes('png')) return blob;
  const key = Deno.env.get('LOVABLE_API_KEY');
  if (!key) return null;
  try {
    const res = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'google/gemini-3.1-flash-image-preview',
        messages: [{ role: 'user', content: [
          { type: 'text', text: 'Convert this company logo into a clean 512x512 PNG. Preserve the exact logo design, colors, typography, and proportions. Use transparent background and do not redesign.' },
          { type: 'image_url', image_url: { url: await blobToDataUrl(blob) } },
        ] }],
        modalities: ['image', 'text'],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    const out = data?.choices?.[0]?.message?.images?.[0]?.image_url?.url;
    const png = out ? dataUrlToBlob(out) : null;
    return png && png.size > MIN_BYTES ? png : null;
  } catch { return null; }
}

async function fetchJson(url: string) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 AlgoInsightLogoFetcher/1.0' } });
  if (!res.ok) return null;
  return res.json().catch(() => null);
}

function getRaw(obj: any) {
  const value = obj?.raw ?? obj;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function symbolCandidates(stock: StockRow) {
  const raw = stock.symbol.trim();
  const yahoo = stock.yahoo_symbol || raw;
  const base = raw.replace(/\.NS$|\.BO$/i, '');
  return Array.from(new Set([SYMBOL_ALIAS[raw.toUpperCase()], yahoo, raw, `${base}.NS`, `${base}.BO`].filter(Boolean)));
}

async function hasValidFundamentals(supabase: any, stock: StockRow) {
  const { data: invalid } = await supabase.from('invalid_stock_fundamentals').select('status, missing_fields').eq('symbol', stock.symbol).maybeSingle();
  if (invalid?.status === 'invalid' || invalid?.status === 'error') return false;
  if (invalid?.status === 'valid') return true;
  // Reuse the validation system as the source of truth: only symbols already
  // marked invalid are skipped. Unknown symbols continue so logo backfill is
  // not blocked by transient finance API failures.
  return true;

  for (const candidate of symbolCandidates(stock)) {
    const encoded = encodeURIComponent(candidate);
    const data = await fetchJson(`https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encoded}?modules=summaryDetail,defaultKeyStatistics,financialData`);
    const r = data?.quoteSummary?.result?.[0];
    if (!r) continue;
    const valid = getRaw(r.summaryDetail?.trailingPE) != null && getRaw(r.summaryDetail?.marketCap) != null && getRaw(r.defaultKeyStatistics?.trailingEps) != null && getRaw(r.financialData?.totalRevenue) != null;
    if (valid) return true;
  }
  return false;
}

async function resolveDomain(supabase: any, stock: StockRow) {
  const sym = cleanSymbol(stock.symbol);
  const existing = normalizeDomain(stock.company_domain);
  if (existing) return existing;

  const { data: cached } = await supabase.from('stock_logo_domains').select('domain').eq('symbol', stock.symbol).maybeSingle();
  const cachedDomain = normalizeDomain(cached?.domain);
  if (cachedDomain) return cachedDomain;

  const mapped = normalizeDomain(DOMAIN_MAP[sym] || DOMAIN_MAP[stock.symbol.toUpperCase()]);
  if (mapped) {
    await supabase.from('stock_logo_domains').upsert({ symbol: stock.symbol, company_name: stock.name, domain: mapped, source: 'mapping', last_resolved_at: new Date().toISOString() }, { onConflict: 'symbol' });
    return mapped;
  }

  const auto = await fetchJson(`https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(stock.name)}`);
  const domain = normalizeDomain(auto?.[0]?.domain);
  if (domain) {
    await supabase.from('stock_logo_domains').upsert({ symbol: stock.symbol, company_name: stock.name, domain, source: 'clearbit_autocomplete', last_resolved_at: new Date().toISOString() }, { onConflict: 'symbol' });
    return domain;
  }
  return null;
}

function extractLogoCandidatesFromHtml(html: string, domain: string) {
  const base = `https://${domain}`;
  const candidates: LogoCandidate[] = [];
  const imgRe = /<img\b[^>]*>/gi;
  for (const [tag] of html.matchAll(imgRe)) {
    const attrs = tag;
    const src = attrs.match(/\s(?:src|data-src|data-lazy-src|srcset)=['\"]([^'\"]+)['\"]/i)?.[1];
    if (!src) continue;
    const firstSrc = src.split(',')[0].trim().split(/\s+/)[0];
    const abs = absoluteUrl(firstSrc, base);
    if (!abs) continue;
    const score = (/logo/i.test(attrs) ? 90 : 0) + (/brand/i.test(attrs) ? 40 : 0) + (/header/i.test(attrs) ? 20 : 0) + (/svg|png/i.test(abs) ? 10 : 0);
    if (score > 0) candidates.push({ source: 'firecrawl', url: abs, score });
  }
  return candidates;
}

async function firecrawlCandidates(domain: string) {
  const key = Deno.env.get('FIRECRAWL_API_KEY_1') || Deno.env.get('FIRECRAWL_API_KEY');
  if (!key) return [] as LogoCandidate[];
  const res = await fetch('https://api.firecrawl.dev/v2/scrape', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: `https://${domain}`, formats: ['branding', 'html', 'links'], onlyMainContent: false, waitFor: 1500 }),
  });
  if (!res.ok) return [];
  const data = await res.json();
  const payload = data?.data ?? data;
  const out: LogoCandidate[] = [];
  const branding = payload?.branding;
  for (const url of [branding?.logo, branding?.images?.logo].filter(Boolean)) {
    const abs = absoluteUrl(String(url), `https://${domain}`);
    if (abs) out.push({ source: 'firecrawl', url: abs, score: 120 });
  }
  if (payload?.html) out.push(...extractLogoCandidatesFromHtml(String(payload.html), domain));
  return out.sort((a, b) => b.score - a.score);
}

async function logAttempt(supabase: any, stock: StockRow, domain: string | null, source: string, status: string, reason: string | null, attemptCount: number, metadata = {}) {
  await supabase.from('stock_logo_fetch_logs').insert({
    symbol: stock.symbol,
    company_name: stock.name,
    domain,
    source_used: source,
    status,
    failure_reason: reason,
    attempt_count: attemptCount,
    metadata,
  });
}

async function processStock(supabase: any, stock: StockRow, retries: number) {
  const sym = cleanSymbol(stock.symbol);
  const storagePath = `logos/${sym}.png`;

  if (stock.logo_path || stock.logo_url || await storageExists(supabase, storagePath)) {
    return { status: 'skipped_existing' as const };
  }

  if (!(await hasValidFundamentals(supabase, stock))) {
    await logAttempt(supabase, stock, null, 'validation', 'skipped_invalid', 'invalid fundamentals data', 0);
    return { status: 'failed' as const, reason: 'invalid fundamentals data' };
  }

  const domain = await resolveDomain(supabase, stock);
  if (!domain) {
    await logAttempt(supabase, stock, null, 'domain_lookup', 'failed', 'domain not found', retries);
    await supabase.from('watchlist_stocks').update({ logo_status: 'failed', logo_checked_at: new Date().toISOString() }).eq('id', stock.id);
    return { status: 'failed' as const, reason: 'domain not found' };
  }

  const byDomain = await supabase.from('stock_logo_domains').select('logo_source_url').eq('domain', domain).not('logo_source_url', 'is', null).limit(1).maybeSingle();
  const cachedLogo = byDomain.data?.logo_source_url ? [{ source: 'api' as const, url: byDomain.data.logo_source_url, score: 130 }] : [];

  let lastReason = 'no valid logo found';
  for (let attempt = 1; attempt <= retries + 1; attempt += 1) {
    const candidates = [
      ...cachedLogo,
      ...(await firecrawlCandidates(domain)),
      { source: 'clearbit' as const, url: `https://logo.clearbit.com/${domain}`, score: 70 },
    ];

    const seen = new Set<string>();
    for (const c of candidates.filter(c => !seen.has(c.url) && seen.add(c.url))) {
      const valid = await validateLogoUrl(c.url);
      if (!valid.ok || !valid.blob) { lastReason = valid.reason || 'invalid logo'; continue; }
      const png = await convertToPng(valid.blob);
      if (!png) { lastReason = 'png conversion failed'; continue; }

      const { error: uploadError } = await supabase.storage.from(BUCKET).upload(storagePath, png, { upsert: true, contentType: 'image/png', cacheControl: '31536000' });
      if (uploadError) { lastReason = uploadError.message; continue; }

      const { data: pub } = supabase.storage.from(BUCKET).getPublicUrl(storagePath);
      await supabase.from('watchlist_stocks').update({
        company_domain: domain,
        logo_path: storagePath,
        logo_url: pub.publicUrl,
        logo_source: c.source,
        logo_source_url: c.url,
        logo_status: 'available',
        logo_checked_at: new Date().toISOString(),
      }).eq('id', stock.id);
      await supabase.from('stock_logo_domains').upsert({ symbol: stock.symbol, company_name: stock.name, domain, source: 'resolved', logo_source_url: c.url, last_resolved_at: new Date().toISOString() }, { onConflict: 'symbol' });
      await logAttempt(supabase, stock, domain, c.source, 'success', null, attempt, { width: valid.width, height: valid.height, source_url: c.url });
      return { status: 'added' as const, source: c.source, domain, logo_url: pub.publicUrl };
    }
  }

  await logAttempt(supabase, stock, domain, 'all', 'failed', lastReason, retries + 1);
  await supabase.from('watchlist_stocks').update({ company_domain: domain, logo_status: 'failed', logo_checked_at: new Date().toISOString() }).eq('id', stock.id);
  return { status: 'failed' as const, reason: lastReason, domain };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
    const batchSize = Math.min(Math.max(Number(body.batchSize ?? 25), 1), MAX_BATCH);
    const retries = Math.min(Math.max(Number(body.retries ?? 2), 0), 3);
    const symbols = Array.isArray(body.symbols) ? body.symbols.map(String) : null;

    let query = supabase.from('watchlist_stocks').select('id, symbol, name, yahoo_symbol, company_domain, logo_path, logo_url, logo_status').eq('is_active', true).order('symbol', { ascending: true }).limit(batchSize);
    if (symbols?.length) query = query.in('symbol', symbols);
    else query = query.or('logo_status.is.null,logo_status.neq.available');

    const { data: stocks, error } = await query;
    if (error) return json({ error: error.message }, 500);

    let logos_added = 0;
    let skipped_existing = 0;
    const failed_symbols: Array<{ symbol: string; reason: string }> = [];

    for (const stock of (stocks || []) as StockRow[]) {
      const result = await processStock(supabase, stock, retries);
      if (result.status === 'added') logos_added += 1;
      else if (result.status === 'skipped_existing') skipped_existing += 1;
      else failed_symbols.push({ symbol: stock.symbol, reason: result.reason || 'no valid logo found' });
    }

    return json({
      total_checked: (stocks || []).length,
      logos_added,
      skipped_existing,
      failed: failed_symbols.length,
      failed_symbols,
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'unknown logo fetch error' }, 500);
  }
});
