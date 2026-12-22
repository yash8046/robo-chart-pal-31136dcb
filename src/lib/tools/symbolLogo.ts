// Builds the logo-proxy URL for a heatmap/search tile. The upstream path
// convention is country/<slug>.svg (e.g. country/IN.svg) or
// {provider}/{slug}.svg. The caller supplies the slug; the server validates
// the path against an allow-listed regex.

const BASE = import.meta.env.VITE_SUPABASE_URL as string | undefined;

export function symbolLogoUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  const cleaned = path.replace(/^\/+/, '');
  if (!/^[a-z0-9][a-z0-9._/-]{0,96}\.(svg|png|webp)$/i.test(cleaned)) return null;
  if (!BASE) return null;
  return `${BASE}/functions/v1/tools-symbol-logo?path=${encodeURIComponent(cleaned)}`;
}

/** Best-guess slug for an Indian cash equity ticker (lowercased, no suffix). */
export function nseLogoPath(symbol: string): string {
  const slug = symbol.replace(/\.(NS|BO)$/i, '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  return `country/IN/${slug}.svg`;
}
