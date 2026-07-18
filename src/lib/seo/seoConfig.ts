// Centralized SEO config for programmatic SEO pages.
// Keep BASE_URL in sync with the canonical project domain.

export const SEO_BASE_URL = "https://algoinsight.in";
export const SEO_SITE_NAME = "AlgoInsight";
export const SEO_ORG_NAME = "AlgoInsight";
export const SEO_ORG_LOGO = `${SEO_BASE_URL}/app-icon.png`;
export const SEO_DEFAULT_OG_IMAGE = `${SEO_BASE_URL}/og-image.jpg?v=2`;

/**
 * Path prefixes that identify a *public SEO landing surface*.
 * When any of these prefixes matches the current URL on the WEB build (i.e.
 * not running inside Capacitor), we mount the dedicated BrowserRouter-based
 * SEO shell instead of the authenticated HashRouter app. This keeps the
 * native Capacitor build entirely untouched.
 */
export const SEO_PATH_PREFIXES = [
  "/stocks",
  "/crypto-asset", // avoids collision with existing HashRouter /#/crypto
  "/etf",
  "/indices",
  "/indicator",
  "/strategy",
  "/sector",
  "/exchange",
  "/market",
  "/compare",
  "/learn",
] as const;

export function isSeoPath(pathname: string): boolean {
  return SEO_PATH_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
}

/** Absolute canonical URL for the given pathname. */
export function canonicalUrl(pathname: string): string {
  const clean = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return `${SEO_BASE_URL}${clean}`;
}

/** Truncate a string to a max byte-safe length for meta descriptions. */
export function truncate(s: string, max = 158): string {
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${cut.slice(0, lastSpace > 0 ? lastSpace : cut.length)}…`;
}

/** Convert ticker/name to a lowercase slug. */
export function slugify(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}
