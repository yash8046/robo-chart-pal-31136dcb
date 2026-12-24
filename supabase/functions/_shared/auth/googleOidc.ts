// _shared/auth/googleOidc.ts
// Verifies the Google-signed OIDC token that Pub/Sub attaches to push requests
// (Authorization: Bearer <JWT>). Pub/Sub cannot send a custom shared-secret
// header, so this is how Real-time developer notifications authenticate.
// https://cloud.google.com/pubsub/docs/authenticate-push-subscriptions

const JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const JWKS_TTL_MS = 60 * 60 * 1000;
const CLOCK_SKEW_SECONDS = 60;

export type OidcExpectation = { audience: string; email: string };
export type OidcClaims = { iss?: string; aud?: string; email?: string; email_verified?: boolean; exp?: number; iat?: number };

/** Every claim must match; a missing claim is a failure. */
export function oidcClaimsAccepted(claims: OidcClaims, expected: OidcExpectation, nowMs = Date.now()): boolean {
  const now = Math.floor(nowMs / 1000);
  return Boolean(expected.audience && expected.email)
    && (claims.iss === "https://accounts.google.com" || claims.iss === "accounts.google.com")
    && claims.aud === expected.audience
    && claims.email === expected.email
    && claims.email_verified === true
    && typeof claims.exp === "number" && claims.exp > now - CLOCK_SKEW_SECONDS
    && typeof claims.iat === "number" && claims.iat < now + CLOCK_SKEW_SECONDS;
}

function decodeBase64Url(input: string): Uint8Array<ArrayBuffer> {
  const binary = atob(input.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(input.length / 4) * 4, "="));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

type Jwk = JsonWebKey & { kid?: string };
let cachedKeys: { keys: Jwk[]; at: number } | null = null;

async function signingKey(kid: string): Promise<Jwk | null> {
  const find = () => cachedKeys?.keys.find((key) => key.kid === kid) ?? null;
  if (cachedKeys && Date.now() - cachedKeys.at < JWKS_TTL_MS && find()) return find();
  // Refetch at most once a minute, so unknown key ids cannot cause a request storm.
  if (cachedKeys && Date.now() - cachedKeys.at < 60_000) return find();
  const resp = await fetch(JWKS_URL);
  if (!resp.ok) throw new Error(`Google JWKS fetch failed: ${resp.status}`);
  cachedKeys = { keys: (await resp.json())?.keys ?? [], at: Date.now() };
  return find();
}

/** True only for an unexpired token signed by Google for this exact push subscription. */
export async function verifyGoogleOidcToken(token: string, expected: OidcExpectation): Promise<boolean> {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  let header: { alg?: string; kid?: string };
  let claims: OidcClaims;
  let signature: Uint8Array<ArrayBuffer>;
  try {
    header = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(decodeBase64Url(parts[1])));
    signature = decodeBase64Url(parts[2]);
  } catch {
    return false;
  }
  if (header.alg !== "RS256" || !header.kid || !oidcClaimsAccepted(claims, expected)) return false;
  const jwk = await signingKey(header.kid);
  if (!jwk) return false;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
}
