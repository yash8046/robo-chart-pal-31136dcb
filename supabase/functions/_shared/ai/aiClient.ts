// _shared/ai/aiClient.ts
// Canonical Lovable AI Gateway provider factory. Wraps the boilerplate
// currently duplicated across ai-analysis, ai-explanation, explain-chart,
// explain-trade, compare-charts, nl-to-strategy, algo-bot.
//
// Usage:
//   import { getAiGateway, DEFAULT_CHAT_MODEL, mapAiError } from "../_shared/ai/aiClient.ts";
//   const gw = getAiGateway();
//   const { text } = await generateText({ model: gw(DEFAULT_CHAT_MODEL), prompt });

import { createOpenAICompatible } from "npm:@ai-sdk/openai-compatible@0.2.14";
import { HttpError } from "../http/errors.ts";

const BASE_URL = "https://ai.gateway.lovable.dev/v1";

/** Project default chat model. Override per call-site when needed. */
export const DEFAULT_CHAT_MODEL = "google/gemini-3.1-flash-lite";

/**
 * Build an AI SDK provider bound to Lovable AI Gateway. `structuredOutputs`
 * only matters for OpenAI ✓ models — safe to leave true for others.
 */
export function getAiGateway(opts: { structuredOutputs?: boolean } = {}) {
  const apiKey = Deno.env.get("LOVABLE_API_KEY");
  if (!apiKey) {
    throw new HttpError(
      500,
      "AI gateway not configured",
      "ai_gateway_missing_key",
    );
  }
  return createOpenAICompatible({
    name: "lovable-ai-gateway",
    baseURL: BASE_URL,
    headers: { "Lovable-API-Key": apiKey },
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
