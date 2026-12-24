// Requests the admin pages share. Two things kept going wrong when each page
// did this itself: server messages were lost, and a blocked update (row rules
// change nothing and return no error) was reported as saved.
import { supabase } from '@/integrations/supabase/client';
import { readSupabaseErrorPayload, supabaseErrorStatus } from '@/lib/supabaseErrorPayload';

export function errorMessage(error: unknown): string {
  const message = (error as { message?: unknown } | null)?.message;
  const text = typeof message === 'string' && message ? message : 'Something went wrong. Please try again.';
  if (/failed to fetch|networkerror|load failed/i.test(text)) return 'No connection. Check your internet and try again.';
  if (/missing permission|permission denied|row-level security|^forbidden$/i.test(text)) return 'Your role does not allow this.';
  return text;
}

/** Calls a database function and throws a readable error. */
export async function adminRpc<T = unknown>(name: string, args?: Record<string, unknown>): Promise<T> {
  // The admin functions are not all in the generated types.
  const { data, error } = await (supabase as unknown as { rpc: (n: string, a?: object) => Promise<{ data: T; error: unknown }> }).rpc(name, args);
  if (error) throw new Error(errorMessage(error));
  return data;
}

/** Calls an admin edge function and throws the message the server sent. */
export async function adminFunction<T = unknown>(name: string, body?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, body ? { body } : undefined);
  if (error) {
    const payload = await readSupabaseErrorPayload(error);
    if (payload?.error || payload?.message) throw new Error(payload.error || payload.message);
    throw new Error(supabaseErrorStatus(error) === 0 ? 'No connection. Check your internet and try again.' : 'The server could not do this. Please try again.');
  }
  return data as T;
}

/** For `.update()`/`.delete()`/`.insert()` followed by `.select()`: no returned row means nothing was changed. */
export async function savedRows<T>(request: PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const { data, error } = await request;
  if (error) throw new Error(errorMessage(error));
  if (!data?.length) throw new Error('Nothing was changed. The entry no longer exists or your role does not allow this.');
  return data;
}
