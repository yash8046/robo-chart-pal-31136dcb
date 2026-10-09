import { supabase } from '@/integrations/supabase/client';

/**
 * Every paper trade goes through the `paper-trade` backend function, which
 * prices the order itself and updates cash/holdings atomically. The app never
 * sends prices or writes balances directly.
 */
export class PaperTradeError extends Error {
  constructor(public code: string, message: string, public details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'PaperTradeError';
  }
}

export type PaperTradeResult = Record<string, any> & { result?: string };

export async function paperTrade(body: Record<string, unknown>): Promise<PaperTradeResult> {
  const { data, error } = await supabase.functions.invoke('paper-trade', { body });
  if (error) {
    // Non-2xx: the function returns { error, message } in the body.
    let payload: any = null;
    try { payload = await (error as any).context?.json?.(); } catch { /* ignore */ }
    const code = String(payload?.error || 'network_error');
    const message = String(payload?.message || (code === 'network_error' ? 'Network error. Please try again.' : code.replace(/_/g, ' ')));
    throw new PaperTradeError(code, message, payload ?? {});
  }
  return (data ?? {}) as PaperTradeResult;
}

export const isTradeSuccess = (r: PaperTradeResult | null | undefined) =>
  r?.result === 'success' || r?.result === 'duplicate';
