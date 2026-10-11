// Sends a registered Algo Insight email template through the project's Resend
// account (connector gateway). Respects suppressed addresses, logs every
// attempt to email_send_log, and passes an idempotency key so retries never
// deliver twice.
import * as React from 'npm:react@18.3.1'
import { renderAsync } from 'npm:@react-email/components@0.0.22'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { TEMPLATES } from './transactional-email-templates/registry.ts'

export interface ResendSendResult { ok: boolean; skipped?: string; status?: number; error?: string }

export async function sendTemplateViaResend(
  admin: SupabaseClient,
  opts: { templateName: string; to: string; data: Record<string, unknown>; idempotencyKey: string },
): Promise<ResendSendResult> {
  const entry = TEMPLATES[opts.templateName]
  if (!entry) return { ok: false, error: `unknown template ${opts.templateName}` }
  const to = opts.to.trim().toLowerCase()
  const messageId = crypto.randomUUID()
  const log = (status: string, error_message?: string) =>
    admin.from('email_send_log').insert({ message_id: messageId, template_name: opts.templateName, recipient_email: to, status, error_message })

  const { data: suppressed } = await admin.from('suppressed_emails').select('id').eq('email', to).limit(1)
  if (suppressed && suppressed.length > 0) {
    await log('suppressed')
    return { ok: false, skipped: 'suppressed' }
  }

  const lovableKey = Deno.env.get('LOVABLE_API_KEY')
  const resendKey = Deno.env.get('RESEND_API_KEY')
  if (!lovableKey || !resendKey) {
    await log('failed', 'email provider not configured')
    return { ok: false, error: 'email provider not configured' }
  }

  const element = React.createElement(entry.component, opts.data)
  const html = await renderAsync(element)
  const text = await renderAsync(element, { plainText: true })
  const subject = typeof entry.subject === 'function' ? entry.subject(opts.data) : entry.subject

  const res = await fetch('https://connector-gateway.lovable.dev/resend/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${lovableKey}`,
      'X-Connection-Api-Key': resendKey,
      'Content-Type': 'application/json',
      'Idempotency-Key': opts.idempotencyKey.slice(0, 256),
    },
    body: JSON.stringify({
      from: Deno.env.get('RESEND_FROM_ADDRESS') || 'Algo Insight <noreply@algoinsight.in>',
      to: [to],
      subject,
      html,
      text,
    }),
  })
  const body = await res.text()
  if (!res.ok) {
    console.error(`Resend send failed [${res.status}]: ${body}`)
    await log('failed', `Resend ${res.status}: ${body}`.slice(0, 500))
    return { ok: false, status: res.status, error: body.slice(0, 300) }
  }
  await log('sent')
  return { ok: true }
}
