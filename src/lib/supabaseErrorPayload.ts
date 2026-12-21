// Safely extract the JSON error payload from a @supabase/functions-js error.
//
// The SDK's `error.context` is a `Response` ONLY when the server returned an
// HTTP error (4xx/5xx). When the request fails at the network layer — the
// browser's "TypeError: Failed to fetch" — `error.context` is the underlying
// `Error` (or undefined), which does not have a `.json()` method.
//
// Six call sites across the app used to do `await error.context?.json()`
// unconditionally. On a network failure the `.json()` property is absent,
// so the expression threw a synchronous `TypeError: context.json is not a
// function`. Because the throw happened BEFORE the `.catch()` could chain,
// it escaped the handler and surfaced as an unhandled rejection — masking
// the real "Failed to fetch".
//
// This helper duck-types the context before calling `.json()` so a network
// failure yields `null` and the caller falls through to `error.message`.

export interface SupabaseErrorPayload {
  error?: string;
  code?: string;
  message?: string;
}

export async function readSupabaseErrorPayload(
  error: unknown,
): Promise<SupabaseErrorPayload | null> {
  const context = (error as { context?: unknown } | null)?.context;
  if (!context || typeof (context as { json?: unknown }).json !== 'function') return null;
  try {
    return (await (context as Response).json()) as SupabaseErrorPayload;
  } catch {
    return null;
  }
}

/** HTTP status when `error.context` is a Response, 0 for network failures. */
export function supabaseErrorStatus(error: unknown): number {
  const context = (error as { context?: unknown } | null)?.context;
  if (!context || typeof (context as { status?: unknown }).status !== 'number') return 0;
  return (context as Response).status;
}
