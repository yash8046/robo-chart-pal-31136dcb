// Creates a one-time password reset token and emails the link to our own reset
// page through Resend. Used by the public "forgot password" form and by the
// admin panel; the link itself is never returned to a caller.
import * as React from 'npm:react@18.3.1'
import { renderAsync } from 'npm:@react-email/components@0.0.22'
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { RecoveryEmail } from '../email-templates/recovery.tsx'

const SITE_NAME = 'Algo Insight'
const DEFAULT_ORIGIN = 'https://www.algoinsight.in'
const ALLOWED_ORIGINS = new Set([
  'https://www.algoinsight.in',
  'https://algoinsight.in',
  'https://robo-chart-pal.lovable.app',
  'https://id-preview--a7e49e9c-df92-462b-b2eb-f8503170d316.lovable.app',
])
const MAX_PER_15_MIN = 3

export type RecoveryResult = 'sent' | 'rate_limited' | 'no_account' | 'unavailable'

export async function sendRecoveryEmail(admin: SupabaseClient, email: string, requestOrigin: string | null): Promise<RecoveryResult> {
  const appOrigin = requestOrigin && ALLOWED_ORIGINS.has(requestOrigin) ? requestOrigin : DEFAULT_ORIGIN

  // Per-address throttle (counts requests already logged in the last 15 minutes).
  const since = new Date(Date.now() - 15 * 60_000).toISOString()
  const { count } = await admin.from('email_send_log').select('id', { count: 'exact', head: true })
    .eq('template_name', 'recovery').eq('recipient_email', email).gte('created_at', since)
  if ((count ?? 0) >= MAX_PER_15_MIN) return 'rate_limited'

  const messageId = crypto.randomUUID()
  const log = (status: string, error_message?: string) =>
    admin.from('email_send_log').insert({ message_id: messageId, template_name: 'recovery', recipient_email: email, status, error_message })

  const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: 'recovery', email })
  const tokenHash = link?.properties?.hashed_token
  if (linkErr || !tokenHash) {
    await log('failed', `no_link: ${linkErr?.message ?? 'missing token'}`.slice(0, 300))
    return 'no_account'
  }

  const resetUrl = `${appOrigin}/#/reset-password?token_hash=${encodeURIComponent(tokenHash)}&type=recovery`
  const props = { siteName: SITE_NAME, siteUrl: DEFAULT_ORIGIN, recipient: email, email, confirmationUrl: resetUrl }
  const html = await renderAsync(React.createElement(RecoveryEmail, props))
  const text = await renderAsync(React.createElement(RecoveryEmail, props), { plainText: true })

  const resendKey = Deno.env.get('RESEND_API_KEY')
  if (!resendKey) {
    await log('failed', 'email provider not configured')
    return 'unavailable'
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: Deno.env.get('RESEND_FROM_ADDRESS') || `${SITE_NAME} <noreply@algoinsight.in>`,
      to: [email],
      subject: 'Reset your Algo Insight password',
      html,
      text,
    }),
  })
  const resBody = await res.text()
  if (!res.ok) {
    console.error(`Resend send failed [${res.status}]: ${resBody}`)
    await log('failed', `Resend ${res.status}: ${resBody}`.slice(0, 500))
    return 'unavailable'
  }
  await log('sent')
  return 'sent'
}
