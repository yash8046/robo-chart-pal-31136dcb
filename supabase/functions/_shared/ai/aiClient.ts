// _shared/ai/aiClient.ts
// Canonical AI Gateway provider factory. Default upstream is Lovable AI
// Gateway; admin can swap to any OpenAI-compatible endpoint (OpenRouter,
// OpenAI, Together, self-hosted, …) via api_settings without a redeploy:
//   AI_GATEWAY_BASE_URL      base URL     (default: Lovable)
//   AI_GATEWAY_API_KEY       key          (falls back to LOVABLE_API_KEY)
//   AI_GATEWAY_AUTH_HEADER   header name  (default: "Lovable-API-Key";
//                                          use "Authorization" for Bearer)
//
// Usage:
//   const gw = await getAiGateway();
//   const { text } = await generateText({ model: gw(DEFAULT_CHAT_MODEL), prompt });

import { createOpenAICompatible } from "npm:@ai-sdk/openai-compatible@0.2.14";
import { HttpError } from "../http/errors.ts";
import { getAiGatewayAuthHeader, getAiGatewayBase, getAiGatewayKey } from "../apiSettings.ts";

/** Project default chat model. Override per call-site when needed. */
export const DEFAULT_CHAT_MODEL = "google/gemini-3.1-flash-lite";

/**
 * Build an AI SDK provider bound to the admin-configured gateway.
 * `structuredOutputs` only matters for OpenAI ✓ models — safe to leave
 * true for others.
 */
export async function getAiGateway(opts: { structuredOutputs?: boolean } = {}) {
  const [baseURL, apiKey, headerName] = await Promise.all([
    getAiGatewayBase(),
    getAiGatewayKey(),
    getAiGatewayAuthHeader(),
  ]);
  if (!apiKey) {
    throw new HttpError(500, "AI gateway not configured", "ai_gateway_missing_key");
  }
  const headerValue = headerName.toLowerCase() === "authorization" ? `Bearer ${apiKey}` : apiKey;
  return createOpenAICompatible({
    name: baseURL.includes("lovable") ? "lovable-ai-gateway" : "ai-gateway",
    baseURL,
    headers: { [headerName]: headerValue },
    includeUsage: true,
    ...(opts.structuredOutputs !== undefined
      ? { structuredOutputs: opts.structuredOutputs }
      : {}),
  });
}

/** Map AI SDK / gateway errors to typed HttpErrors clients can render. */
export function mapAiError(e: unknown): HttpError {
  if (e instanceof HttpError) return e;
  const msg = e instanceof Error ? e.message : String(e);
  const status = (e as { statusCode?: number; status?: number })?.statusCode
              ?? (e as { statusCode?: number; status?: number })?.status;
  if (status === 429) {
    return new HttpError(429, "AI rate limit exceeded", "ai_rate_limited");
  }
  if (status === 402) {
    return new HttpError(402, "AI credits exhausted", "ai_credits_exhausted");
  }
  if (status === 401 || status === 403) {
    return new HttpError(status, "AI gateway auth error", "ai_auth_error");
  }
  return new HttpError(502, `AI upstream: ${msg}`, "ai_upstream_error");
}
