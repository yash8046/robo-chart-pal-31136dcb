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
