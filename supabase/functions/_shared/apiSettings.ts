// Shared helper to read API credentials from the api_settings table first,
// then fall back to environment variables. Cached in-memory for 60 seconds
// per key so we don't hit the DB on every request.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { fixedAiModelForSetting } from './ai/modelPolicy.ts';

const cache = new Map<string, { value: string | null; expiresAt: number }>();
const TTL_MS = 60_000;

let _client: ReturnType<typeof createClient> | null = null;
function client() {
  if (_client) return _client;
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  _client = createClient(url, key, { auth: { persistSession: false } });
  return _client;
}

/**
 * Returns the value of an API setting. Looks up the api_settings table first
 * (admin-managed, hot-reloadable) and falls back to Deno.env.get(key).
 */
export async function getApiSetting(key: string): Promise<string | null> {
  const fixedModel = fixedAiModelForSetting(key);
  if (fixedModel) return fixedModel;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  let value: string | null = null;
  try {
    const { data } = await client()
      .from('api_settings')
      .select('value')
      .eq('key', key)
      .maybeSingle();
    value = (data?.value as string | null) ?? null;
  } catch (_err) {
    // ignore — fall back to env
  }

  if (!value) {
    value = Deno.env.get(key) ?? null;
  }

  cache.set(key, { value, expiresAt: Date.now() + TTL_MS });
  return value;
}

/** Force the next read of `key` to skip the in-memory cache. */
export function invalidateApiSetting(key: string) {
  cache.delete(key);
}

/** Yahoo Finance base URL (admin-swappable). Strips trailing slashes. */
export async function getYahooBase(): Promise<string> {
  const v = (await getApiSetting('YAHOO_FINANCE_BASE')) || 'https://query1.finance.yahoo.com';
  return v.replace(/\/+$/, '');
}

/** Binance REST base URL (admin-swappable). Strips trailing slashes. */
export async function getBinanceBase(): Promise<string> {
  const v = (await getApiSetting('BINANCE_BASE')) || 'https://api.binance.com';
  return v.replace(/\/+$/, '');
}

/** AI gateway base URL. Defaults to Lovable AI Gateway; admin can swap to
 *  any OpenAI-compatible chat/completions endpoint (OpenRouter, Together,
 *  self-hosted, etc.) via the `AI_GATEWAY_BASE_URL` api_setting without
 *  a redeploy. Trailing slashes stripped so callers can concatenate
 *  `/chat/completions`. If Lovable ever goes down, change this value
 *  (and `AI_GATEWAY_API_KEY` below) in Admin → API Keys → AI Gateway
 *  and every AI feature switches on the next request (60 s cache TTL). */
export async function getAiGatewayBase(): Promise<string> {
  const v = (await getApiSetting('AI_GATEWAY_BASE_URL')) || 'https://ai.gateway.lovable.dev/v1';
  return v.replace(/\/+$/, '');
}

/** AI gateway API key. Reads `AI_GATEWAY_API_KEY` first, falls back to
 *  `LOVABLE_API_KEY` for backward compatibility — existing deployments
 *  keep working with their current env var. */
export async function getAiGatewayKey(): Promise<string | null> {
  return (await getApiSetting('AI_GATEWAY_API_KEY')) || (await getApiSetting('LOVABLE_API_KEY'));
}

/** Auth header name. Lovable uses a custom `Lovable-API-Key` header;
 *  OpenAI / OpenRouter / most OpenAI-compatible gateways use
 *  `Authorization: Bearer <key>`. Default matches Lovable; admin flips
 *  this to `Authorization` when pointing at a Bearer gateway. */
export async function getAiGatewayAuthHeader(): Promise<string> {
  return (await getApiSetting('AI_GATEWAY_AUTH_HEADER')) || 'Lovable-API-Key';
}

/** Build the `{ authHeader: keyValue }` headers object for an outbound
 *  AI gateway call. Returns null when no key is configured — caller
 *  should return a 503. For `Authorization` header the value is
 *  prefixed with `Bearer `; any other header gets the raw key. */
export async function aiGatewayAuthHeaders(): Promise<Record<string, string> | null> {
  const [key, name] = await Promise.all([getAiGatewayKey(), getAiGatewayAuthHeader()]);
  if (!key) return null;
  const value = name.toLowerCase() === 'authorization' ? `Bearer ${key}` : key;
  return { [name]: value };
}
