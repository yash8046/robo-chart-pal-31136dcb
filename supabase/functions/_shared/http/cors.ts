// _shared/http/cors.ts
// Canonical CORS headers + OPTIONS preflight handler.
// Adopt this in a service when it's being consolidated. Existing
// functions with inline corsHeaders keep working unchanged.

export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-device-fingerprint, x-request-id",
  "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

/**
 * Returns a preflight Response if the request is OPTIONS, else null.
 *
 *   const pf = handlePreflight(req);
 *   if (pf) return pf;
 */
export function handlePreflight(req: Request): Response | null {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  return null;
}
