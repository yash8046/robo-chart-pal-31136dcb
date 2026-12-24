// One readable sentence for a failed AI request, whichever function answered.
import { readSupabaseErrorPayload, supabaseErrorStatus, type SupabaseErrorPayload } from './supabaseErrorPayload';

const BY_CODE: Record<string, string> = {
  AI_PAUSED: 'AI features are paused right now. Please try again later.',
  INSUFFICIENT_CREDITS: 'Not enough AI credits. Top up or upgrade your plan to continue.',
  DAILY_AI_LIMIT_REACHED: "You've reached today's AI limit. Please try again tomorrow.",
  // The service's own balance, not the user's credits.
  AI_CREDITS_EXHAUSTED: 'The AI service is unavailable right now. Please try again later.',
};

/** Message for an answer body; null when it holds nothing a user should read. */
export function aiPayloadMessage(payload: SupabaseErrorPayload | null | undefined): string | null {
  if (!payload) return null;
  const known = BY_CODE[payload.code ?? ''] ?? BY_CODE[payload.error ?? ''];
  if (known) return known;
  if (payload.message) return payload.message;
  // Codes such as "server_error" are for the app, sentences are for people.
  return payload.error && /\s/.test(payload.error) ? payload.error : null;
}

/** Thrown by the app itself while the admin has paused AI. */
export const aiPausedError = () => Object.assign(new Error('AI is paused'), { code: 'AI_PAUSED' });

/** Message for the `error` of `supabase.functions.invoke`, or for an error thrown here. */
export async function aiErrorMessage(error: unknown, fallback: string): Promise<string> {
  const known = BY_CODE[(error as { code?: string } | null)?.code ?? ''];
  if (known) return known;
  const fromBody = aiPayloadMessage(await readSupabaseErrorPayload(error));
  if (fromBody) return fromBody;
  switch (supabaseErrorStatus(error)) {
    case 402: return BY_CODE.INSUFFICIENT_CREDITS;
    case 423: return BY_CODE.AI_PAUSED;
    case 429: return 'Too many requests. Please wait a moment and try again.';
    default: return fallback;
  }
}
