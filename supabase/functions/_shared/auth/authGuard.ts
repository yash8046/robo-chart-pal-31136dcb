// _shared/auth/authGuard.ts
// Thin wrapper around the existing edgeGuard.ts. New API shape:
//
//   const user = await requireUser(req);        // throws UnauthorizedError
//   await requireAdmin(user.userId);            // throws ForbiddenError
//   requireServiceRole(req);                    // throws UnauthorizedError
//   requireHmac(req.headers.get("x-signature"), expected); // constant-time
//
// The legacy authenticateRequest() (which returns { userId, error }) is kept
// live under _shared/edgeGuard.ts until every caller has migrated.

import {
  authenticateRequest,
  adminClient,
  isUserBanned,
} from "../edgeGuard.ts";
import { corsHeaders } from "../http/cors.ts";
import {
  ForbiddenError,
  UnauthorizedError,
} from "../http/errors.ts";

export interface AuthedUser {
  userId: string;
  jwt: string;
}

/**
 * Verify caller JWT. Throws UnauthorizedError / ForbiddenError; never returns
 * a Response object (use handleError() in the catch to render one).
 */
export async function requireUser(req: Request): Promise<AuthedUser> {
  const result = await authenticateRequest(req, corsHeaders);
  if (result.error || !result.userId) {
    // authenticateRequest already handled ban → 403 vs 401.
    throw new UnauthorizedError("Not authenticated");
  }
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  return { userId: result.userId, jwt };
}

/** Require the user has role='admin' in public.user_roles. */
export async function requireAdmin(userId: string): Promise<void> {
  const { data, error } = await adminClient().rpc("has_role", {
    _user_id: userId,
    _role: "admin",
  });
  if (error || data !== true) throw new ForbiddenError("Admin required", "admin_required");
}

/**
 * Require the request carries the project service-role key. Use for internal
 * cron / worker invocations, NEVER for user-facing endpoints.
 */
export function requireServiceRole(req: Request): void {
  const expected = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const got = req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "")
    ?? req.headers.get("apikey");
  if (!expected || !got || got !== expected) {
    throw new UnauthorizedError("Service role required");
  }
}

/** Constant-time HMAC compare for provider webhooks. */
export function requireHmac(signature: string | null, expected: string): void {
  if (!signature || signature.length !== expected.length) {
    throw new UnauthorizedError("Invalid signature");
  }
  let diff = 0;
  for (let i = 0; i < signature.length; i++) {
    diff |= signature.charCodeAt(i) ^ expected.charCodeAt(i);
  }
  if (diff !== 0) throw new UnauthorizedError("Invalid signature");
}

/** Re-export ban check for convenience. */
export { isUserBanned };
