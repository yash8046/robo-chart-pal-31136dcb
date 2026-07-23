// _shared/http/errors.ts
// Typed errors + a single handler that maps them to HTTP responses.

import { error } from "./response.ts";

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export class UnauthorizedError extends HttpError {
  constructor(message = "Unauthorized") { super(401, message, "unauthorized"); }
}
export class ForbiddenError extends HttpError {
  constructor(message = "Forbidden", code = "forbidden") { super(403, message, code); }
}
export class ValidationError extends HttpError {
  constructor(details: unknown, message = "Invalid input") {
    super(400, message, "validation_error", details);
  }
}
export class NotFoundError extends HttpError {
  constructor(message = "Not found") { super(404, message, "not_found"); }
}
export class RateLimitError extends HttpError {
  constructor(message = "Rate limited") { super(429, message, "rate_limited"); }
}
export class UpstreamError extends HttpError {
  constructor(message = "Upstream failure") { super(502, message, "upstream_error"); }
}

/**
 * Convert any thrown value into a Response. Use inside a Deno.serve handler:
 *
 *   try { ... } catch (e) { return handleError(e, { service: "market" }); }
 */
export function handleError(
  e: unknown,
  ctx: { service?: string; runId?: string } = {},
): Response {
  if (e instanceof HttpError) {
    console.error(
      JSON.stringify({
        service: ctx.service,
        run_id: ctx.runId,
        stage: "error",
        status: e.status,
        code: e.code,
        message: e.message,
        details: e.details,
      }),
    );
    return error(e.message, { status: e.status, code: e.code, details: e.details });
  }
  const msg = e instanceof Error ? e.message : String(e);
  console.error(
    JSON.stringify({
      service: ctx.service,
      run_id: ctx.runId,
      stage: "unhandled_error",
      message: msg,
      stack: e instanceof Error ? e.stack : undefined,
    }),
  );
  return error("Internal error", { status: 500, code: "internal_error" });
}
