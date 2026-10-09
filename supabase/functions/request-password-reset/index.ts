// Algo Insight password reset: the account system creates the one-time reset
// token; this function builds the link to our own reset page and delivers the
// email through the project's Resend account. Responses are always generic so
// they never reveal whether an account exists.
import * as React from 'npm:react@18.3.1'
import { renderAsync } from 'npm:@react-email/components@0.0.22'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { z } from 'npm:zod@3.23.8'
import { RecoveryEmail } from '../_shared/email-templates/recovery.tsx'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
}

const SITE_NAME = 'Algo Insight'
const DEFAULT_ORIGIN = 'https://www.algoinsight.in'
const ALLOWED_ORIGINS = new Set([
  'https://www.algoinsight.in',
  'https://algoinsight.in',
  'https://robo-chart-pal.lovable.app',
  'https://id-preview--a7e49e9c-df92-462b-b2eb-f8503170d316.lovable.app',
])
const MAX_PER_15_MIN = 3

const Body = z.object({ email: z.string().trim().toLowerCase().email().max(255) })

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const GENERIC = { ok: true, message: 'If an account exists for this email, a reset link is on its way.' }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const parsed = Body.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return json({ error: 'invalid_email', message: 'Enter a valid email address.' }, 400)
  const email = parsed.data.email

  const origin = req.headers.get('origin') ?? ''
  const appOrigin = ALLOWED_ORIGINS.has(origin) ? origin : DEFAULT_ORIGIN

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  // Per-address throttle (counts requests already logged in the last 15 minutes).
  const since = new Date(Date.now() - 15 * 60_000).toISOString()
  const { count } = await admin.from('email_send_log').select('id', { count: 'exact', head: true })
    .eq('template_name', 'recovery').eq('recipient_email', email).gte('created_at', since)
  if ((count ?? 0) >= MAX_PER_15_MIN) {
    return json({ error: 'rate_limited', message: 'Too many reset requests. Please wait 15 minutes and try again.' }, 429)
  }

  const messageId = crypto.randomUUID()
  const log = (status: string, error_message?: string) =>
    admin.from('email_send_log').insert({ message_id: messageId, template_name: 'recovery', recipient_email: email, status, error_message })

  const { data: link, error: linkErr } = await admin.auth.admin.generateLink({ type: 'recovery', email })
  const tokenHash = link?.properties?.hashed_token
  if (linkErr || !tokenHash) {
    // Unknown account (or provider error): log it, but answer generically.
    await log('failed', `no_link: ${linkErr?.message ?? 'missing token'}`.slice(0, 300))
    return json(GENERIC)
  }

  const resetUrl = `${appOrigin}/#/reset-password?token_hash=${encodeURIComponent(tokenHash)}&type=recovery`
  const props = { siteName: SITE_NAME, siteUrl: DEFAULT_ORIGIN, recipient: email, email, confirmationUrl: resetUrl }
  const html = await renderAsync(React.createElement(RecoveryEmail, props))
  const text = await renderAsync(React.createElement(RecoveryEmail, props), { plainText: true })

  const lovableKey = Deno.env.get('LOVABLE_API_KEY')
  const resendKey = Deno.env.get('RESEND_API_KEY')
  if (!lovableKey || !resendKey) {
    await log('failed', 'email provider not configured')
    return json({ error: 'email_unavailable', message: 'Email service is not available right now.' }, 503)
  }

  const res = await fetch('https://connector-gateway.lovable.dev/resend/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${lovableKey}`,
      'X-Connection-Api-Key': resendKey,
      'Content-Type': 'application/json',
    },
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
    return json({ error: 'email_unavailable', message: 'We could not send the email right now. Please try again later.' }, 502)
  }
  await log('sent')
  return json(GENERIC)
})
