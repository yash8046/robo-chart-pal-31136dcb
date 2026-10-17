// Centralized SEO config for programmatic SEO pages.
// Keep BASE_URL in sync with the canonical project domain.

export const SEO_BASE_URL = "https://algoinsight.in";
export const SEO_SITE_NAME = "Algo Insight";
export const SEO_ORG_NAME = "Algo Insight";
export const SEO_ORG_LOGO = `${SEO_BASE_URL}/app-icon.png`;
export const SEO_DEFAULT_OG_IMAGE = `${SEO_BASE_URL}/og-image.jpg?v=2`;

/** Public URL of the dynamic OG image edge function. */
export const OG_IMAGE_ENDPOINT =
  "https://wfqgedgfwyfnqporblww.supabase.co/functions/v1/og-image";

type OgImageKind = "stock" | "crypto" | "index" | "etf" | "generic";

/**
 * Build a URL to the dynamic OG image generator. Returns a stable URL per
 * asset so social platforms cache it correctly.
 */
export function ogImageUrl(params: {
  kind: OgImageKind;
  symbol?: string;
  title?: string;
  subtitle?: string;
  badge?: string;
}): string {
  const q = new URLSearchParams();
  q.set("kind", params.kind);
  if (params.symbol) q.set("symbol", params.symbol);
  if (params.title) q.set("title", params.title);
  if (params.subtitle) q.set("subtitle", params.subtitle);
  if (params.badge) q.set("badge", params.badge);
  return `${OG_IMAGE_ENDPOINT}?${q.toString()}`;
}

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
  "/directory",
  "/about",
  "/contact",
  "/editorial-policy",
  "/privacy",
  "/terms",
  "/disclaimer",
] as const;

export function isSeoPath(pathname: string): boolean {
  return SEO_PATH_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
}

/**
 * The site root is a public content homepage on the web build. The
 * authenticated app keeps living behind the hash router ("/#/…"), so the SEO
 * shell only owns "/" when there is no app hash present.
 */
export function isSeoRoot(pathname: string, hash: string): boolean {
  const h = (hash || "").replace(/^#/, "");
  // `/#/` is the authenticated app's home route. Only a genuinely hashless
  // root URL belongs to the public website shell.
  return pathname === "/" && h === "";
}

/** True when the web build should mount the public content shell. */
export function shouldMountSeoShell(pathname: string, hash: string): boolean {
  return isSeoPath(pathname) || isSeoRoot(pathname, hash);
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
