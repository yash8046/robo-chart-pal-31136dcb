// _shared/http/response.ts
// Standard JSON response envelopes. Callers get consistent shape and
// automatic CORS headers.

import { corsHeaders } from "./cors.ts";

const JSON_HEADERS = { ...corsHeaders, "Content-Type": "application/json" };

/** Successful JSON response. Data is echoed as-is; no envelope wrapping. */
export function json<T>(data: T, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status: init.status ?? 200,
    headers: { ...JSON_HEADERS, ...(init.headers ?? {}) },
  });
}

/** Error response with a stable { error, code?, details? } shape. */
export function error(
  message: string,
  opts: { status?: number; code?: string; details?: unknown } = {},
): Response {
  const body: Record<string, unknown> = { error: message };
  if (opts.code) body.code = opts.code;
  if (opts.details !== undefined) body.details = opts.details;
  return new Response(JSON.stringify(body), {
    status: opts.status ?? 500,
    headers: JSON_HEADERS,
  });
}

/** 204-style empty ok. */
export function ok(): Response {
  return new Response("ok", { headers: corsHeaders });
}
