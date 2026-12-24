/** Message for a failed Tools request; a 401 means the user is a guest, not that the source is down. */
export function toolErrorMessage(error: unknown, fallback: string): string {
  const status = (error as { context?: { status?: number } } | null)?.context?.status;
  return status === 401 ? 'Sign in to use this tool.' : fallback;
}
