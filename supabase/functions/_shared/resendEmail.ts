// Sends a registered Algo Insight email template. All app emails go through
// the single send-transactional-email function, which delivers via Resend,
// checks suppression, adds the unsubscribe footer and logs the attempt.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'

export interface ResendSendResult { ok: boolean; skipped?: string; error?: string }

export async function sendTemplateViaResend(
  admin: SupabaseClient,
  opts: { templateName: string; to: string; data: Record<string, unknown>; idempotencyKey: string },
): Promise<ResendSendResult> {
  const { data, error } = await admin.functions.invoke('send-transactional-email', {
    body: {
      templateName: opts.templateName,
      recipientEmail: opts.to,
      idempotencyKey: opts.idempotencyKey,
      templateData: opts.data,
    },
  })
  if (error) {
    let details = error.message
    try { details = await (error as any).context?.text?.() || details } catch { /* ignore */ }
    return { ok: false, error: details.slice(0, 300) }
  }
  if (data?.success === false) return { ok: false, skipped: String(data.reason || 'skipped') }
  return { ok: true }
}
