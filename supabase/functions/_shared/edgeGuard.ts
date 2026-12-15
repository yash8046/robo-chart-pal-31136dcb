// Shared edge function guard utilities.
//
// Provides:
//   - authenticateRequest: verifies JWT via Supabase, returns userId.
//   - getClientFingerprint: derives stable hashes for IP / UA / device fingerprint.
//   - rateLimitCheck: thin wrapper around public.check_rate_limit RPC.
//   - withTimeout: AbortController helper that throws on timeout.
//   - recordAbuse: fire-and-forget abuse_event insert.
//   - checkDailyTokenQuota: per-user/day token+request cap.
//
// All helpers are intentionally framework-light and dependency-free except for
// the Supabase JS client (already available in every edge function).

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

let _admin: ReturnType<typeof createClient> | null = null;
export function adminClient() {
  if (_admin) return _admin;
  _admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  return _admin;
}

// ---------------- Auth ----------------

export interface AuthResult {
  userId: string | null;
  error: Response | null;
}

export function bannedResponse(corsHeaders: Record<string, string>): Response {
  return new Response(JSON.stringify({ error: "Account suspended", code: "account_banned" }), {
    status: 403,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export async function isUserBanned(userId: string): Promise<boolean> {
  const { data, error } = await adminClient().rpc("is_user_banned", { _user_id: userId });
  if (error) {
    console.error("[auth] ban check failed:", error.message);
    return false;
  }
  return data === true;
}

/**
 * Verifies the Bearer JWT and returns the user id from the *token* (never trust
 * a body-supplied user_id). On failure returns a ready-to-return Response.
 */
export async function authenticateRequest(
  req: Request,
  corsHeaders: Record<string, string>,
): Promise<AuthResult> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return {
      userId: null,
      error: new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }),
    };
  }
  try {
    const c = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data, error } = await c.auth.getUser();
    if (error || !data?.user?.id) {
      return {
        userId: null,
        error: new Response(JSON.stringify({ error: "Invalid token" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }),
      };
    }
    if (await isUserBanned(data.user.id)) {
      return { userId: null, error: bannedResponse(corsHeaders) };
    }
    return { userId: data.user.id, error: null };
  } catch (_e) {
    return {
      userId: null,
      error: new Response(JSON.stringify({ error: "Auth error" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }),
    };
  }
}

/**
 * Like authenticateRequest but tolerant of anonymous callers and JWTs issued
 * by a different Supabase project. Used by data-relay functions (fno-live,
 * fno-replay) that this project deploys to its OWN Supabase while the user
 * signs in on Lovable's Supabase — the Lovable JWT cannot be verified here,
 * so we fall back to anonymous and let the caller rate-limit by IP.
 * Returns { userId: null, error: null } for anonymous; never a 401 unless the
 * JWT came from THIS project and was explicitly invalid or the user is banned.
 */
export async function authenticateOptional(req: Request, corsHeaders: Record<string, string>): Promise<AuthResult> {
  // Prefer Authorization header; fall back to ?access_token= query param so
  // browser WebSocket clients (which cannot set custom headers on the
  // handshake) can still authenticate the signed-in user. Matches what
  // Supabase Realtime does for its own WS auth.
  let token: string | null = null;
  const authHeader = req.headers.get("Authorization");
  if (authHeader?.startsWith("Bearer ")) {
    token = authHeader.slice(7);
  } else {
    try {
      const url = new URL(req.url);
      const q = url.searchParams.get("access_token");
      if (q && q.length > 20) token = q;
    } catch { /* malformed URL — stay anonymous */ }
  }
  if (!token) return { userId: null, error: null };
  // Try to verify against our project; on failure treat as anonymous, don't 401.
  try {
    const c = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data } = await c.auth.getUser();
    if (!data?.user?.id) return { userId: null, error: null };
    if (await isUserBanned(data.user.id)) return { userId: null, error: bannedResponse(corsHeaders) };
    return { userId: data.user.id, error: null };
  } catch {
    return { userId: null, error: null };
  }
}

/** Best-effort stable key for rate limiting anonymous callers: IP, else UA, else "anon". */
export function anonRateKey(req: Request): string {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    || req.headers.get("cf-connecting-ip")
    || req.headers.get("x-real-ip")
    || null;
  if (ip) return `ip:${ip}`;
  const ua = req.headers.get("user-agent");
  return ua ? `ua:${ua.slice(0, 64)}` : "anon";
}

// ---------------- Fingerprint ----------------

export interface ClientFingerprint {
  ip: string | null;
  ipHash: string | null;
  uaHash: string | null;
  fingerprintHash: string | null;
  country: string | null;
}

async function sha256(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function getClientFingerprint(req: Request): Promise<ClientFingerprint> {
  const xff = req.headers.get("x-forwarded-for") || "";
  const ip = (xff.split(",")[0] || req.headers.get("cf-connecting-ip") || "").trim() || null;
  const ua = req.headers.get("user-agent") || "";
  const country = req.headers.get("cf-ipcountry") || req.headers.get("x-country") || null;
  const explicitFp = req.headers.get("x-device-fingerprint") || "";

  const [ipHash, uaHash, fingerprintHash] = await Promise.all([
    ip ? sha256(`ip:${ip}`) : Promise.resolve(null),
    ua ? sha256(`ua:${ua}`) : Promise.resolve(null),
    (explicitFp || ip || ua)
      ? sha256(`fp:${explicitFp}|${ip}|${ua}`)
      : Promise.resolve(null),
  ]);

  return { ip, ipHash, uaHash, fingerprintHash, country };
}

// ---------------- Rate limit ----------------

export interface RateLimitOpts {
  scope: string;          // e.g. 'user:ai-analysis', 'ip:ai', 'user:burst'
  key: string;            // user_id or ip_hash
  max: number;            // requests allowed in window
  windowSeconds: number;  // sliding window
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  limit: number;
  remaining?: number;
  retryAfterSeconds?: number;
}

// Bounded fail-closed fallback: when the check_rate_limit RPC is unreachable
// (DB outage), enforce the same limits against an in-memory per-isolate window
// instead of allowing everything. This keeps a protective control in place
// during infra failures without permanently blocking users — the fallback is
// approximate (per-isolate) but bounded by the same max/window.
const fallbackWindows = new Map<string, { resetAt: number; count: number }>();

function fallbackRateLimit(opts: RateLimitOpts): RateLimitResult {
  const now = Date.now();
  const k = `${opts.scope}:${opts.key}`;
  const w = fallbackWindows.get(k);
  if (!w || w.resetAt <= now) {
    fallbackWindows.set(k, { resetAt: now + opts.windowSeconds * 1000, count: 1 });
    return { allowed: true, count: 1, limit: opts.max };
  }
  w.count += 1;
  const allowed = w.count <= opts.max;
  return {
    allowed,
    count: w.count,
    limit: opts.max,
    retryAfterSeconds: allowed ? undefined : Math.ceil((w.resetAt - now) / 1000),
  };
}

export async function rateLimitCheck(opts: RateLimitOpts): Promise<RateLimitResult> {
  try {
    const { data, error } = await adminClient().rpc("check_rate_limit", {
      _scope: opts.scope,
      _key: opts.key,
      _max: opts.max,
      _window_seconds: opts.windowSeconds,
    });
    if (error || !data) {
      console.error("[rateLimit] rpc error, using bounded in-memory fallback:", error);
      return fallbackRateLimit(opts);
    }
    return data as RateLimitResult;
  } catch (e) {
    console.error("[rateLimit] threw, using bounded in-memory fallback:", e);
    return fallbackRateLimit(opts);
  }
}

/**
 * Convenience: enforces a small bundle of limits in order. Returns the first
 * one that fails, or null if all pass. Intended layout:
 *   - per-user (steady)
 *   - per-user (burst)
 *   - per-ip (steady)
 */
export async function enforceLimits(
  limits: RateLimitOpts[],
): Promise<{ blocked: RateLimitOpts; result: RateLimitResult } | null> {
  for (const l of limits) {
    if (!l.key) continue;
    const r = await rateLimitCheck(l);
    if (!r.allowed) return { blocked: l, result: r };
  }
  return null;
}

// ---------------- Abuse logger ----------------

export interface AbuseEvent {
  userId?: string | null;
  ipHash?: string | null;
  fingerprintHash?: string | null;
  uaHash?: string | null;
  country?: string | null;
  eventType: "rate_limit_hit" | "auth_fail" | "invalid_payload" | "token_cap_hit" | "suspicious_burst" | "upstream_error";
  severity?: "low" | "medium" | "high" | "critical";
  functionName: string;
  metadata?: Record<string, unknown>;
}

export function recordAbuse(ev: AbuseEvent): void {
  try {
    adminClient().rpc("record_abuse_event", {
      _user_id: ev.userId ?? null,
      _ip_hash: ev.ipHash ?? null,
      _fingerprint_hash: ev.fingerprintHash ?? null,
      _ua_hash: ev.uaHash ?? null,
      _country: ev.country ?? null,
      _event_type: ev.eventType,
      _severity: ev.severity ?? "low",
      _function_name: ev.functionName,
      _metadata: ev.metadata ?? {},
    }).then(({ error }) => {
      if (error) console.error("[abuse] insert failed:", error.message);
    });
  } catch (e) {
    console.error("[abuse] threw:", e);
  }
}

/**
 * Fire-and-forget IP usage logger. Tracks every user/IP pair so the abuse
 * detector can flag multiple accounts on the same network.
 */
export function logUserIp(userId: string | null, fp: ClientFingerprint): void {
  if (!userId || !fp.ipHash) return;
  try {
    adminClient().rpc("log_user_ip", {
      _user_id: userId,
      _ip_hash: fp.ipHash,
      _ua_hash: fp.uaHash,
      _country: fp.country,
    }).then(({ error }) => {
      if (error) console.error("[ip-log] failed:", error.message);
    });
  } catch (e) {
    console.error("[ip-log] threw:", e);
  }
}

// ---------------- Daily token quota ----------------

export async function checkDailyTokenQuota(
  userId: string,
  estimatedTokens: number,
  maxTokensPerDay = 200000,
  maxRequestsPerDay = 200,
): Promise<{ allowed: boolean; tokensUsed?: number; requests?: number }> {
  try {
    const { data, error } = await adminClient().rpc("check_ai_daily_token_quota", {
      _user_id: userId,
      _tokens: estimatedTokens,
      _max_tokens: maxTokensPerDay,
      _max_requests: maxRequestsPerDay,
    });
    if (error || !data) return { allowed: true };
    return {
      allowed: !!(data as any).allowed,
      tokensUsed: (data as any).tokens_used,
      requests: (data as any).requests,
    };
  } catch (e) {
    console.error("[dailyQuota] threw:", e);
    return { allowed: true };
  }
}

// ---------------- Timeout helper ----------------

export class TimeoutError extends Error {
  constructor(public readonly ms: number) {
    super(`timeout after ${ms}ms`);
    this.name = "TimeoutError";
  }
}

/**
 * Wraps fetch with an AbortController-based timeout. Throws TimeoutError on
 * expiry. Caller is responsible for cleanup of the response body.
 */
export async function fetchWithTimeout(
  input: string | URL,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const ms = init.timeoutMs ?? 25000;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(input, { ...init, signal: ctrl.signal });
    return r;
  } catch (e) {
    if ((e as any)?.name === "AbortError") throw new TimeoutError(ms);
    throw e;
  } finally {
    clearTimeout(t);
  }
}

// ---------------- request_id ----------------

export function newRequestId(): string {
  return crypto.randomUUID();
}
