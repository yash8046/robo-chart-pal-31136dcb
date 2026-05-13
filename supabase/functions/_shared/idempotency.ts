// Shared idempotency / hashing helpers.
// IMPORTANT: idempotency keys must always be generated server-side. Never trust
// a client-supplied key for anything that grants or consumes credits.

function canonicalize(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(canonicalize);
  const obj = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const k of Object.keys(obj).sort()) {
    if (obj[k] === undefined) continue;
    sorted[k] = canonicalize(obj[k]);
  }
  return sorted;
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(canonicalize(value));
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function requestHash(value: unknown): Promise<string> {
  return sha256Hex(canonicalJson(value));
}

export async function purchaseIdempotencyKey(purchaseToken: string): Promise<string> {
  return `purchase:${await sha256Hex(purchaseToken)}`;
}

export function dailyClaimIdempotencyKey(userId: string, istDate: string): string {
  return `daily:${userId}:${istDate}`;
}

export function newRequestId(): string {
  return crypto.randomUUID();
}
