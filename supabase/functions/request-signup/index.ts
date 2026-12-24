// Algo Insight email sign-up: the account system creates the (unconfirmed)
// account and a one-time verification token; this function builds the link to
// our own verify page and delivers it through Resend. Answers are generic so
// they never reveal whether an email is already registered.
import * as React from 'npm:react@18.3.1'
import { renderAsync } from 'npm:@react-email/components@0.0.22'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { z } from 'npm:zod@3.23.8'
import { SignupEmail } from '../_shared/email-templates/signup.tsx'
import { featureOn } from '../_shared/featureFlags.ts'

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

const Body = z.object({
  email: z.string().trim().toLowerCase().email().max(255),
  // Absent password = "resend my verification email".
  password: z.string().min(6).max(72).optional(),
  full_name: z.string().trim().max(100).optional(),
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const GENERIC = { ok: true, message: 'Check your inbox for a verification link.' }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const parsed = Body.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return json({ error: 'invalid_request', message: 'Enter a valid email and a password of at least 6 characters.' }, 400)
  const { email, password, full_name } = parsed.data
  // Without a password this only sends the link again for an existing account.
  if (password && !await featureOn('signup_enabled', true)) {
    return json({ error: 'signup_disabled', message: 'New sign-ups are paused right now. Please try again later.' }, 403)
  }

  const origin = req.headers.get('origin') ?? ''
  const appOrigin = ALLOWED_ORIGINS.has(origin) ? origin : DEFAULT_ORIGIN
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  const since = new Date(Date.now() - 15 * 60_000).toISOString()
  const { count } = await admin.from('email_send_log').select('id', { count: 'exact', head: true })
    .eq('template_name', 'signup').eq('recipient_email', email).gte('created_at', since)
  if ((count ?? 0) >= MAX_PER_15_MIN) {
    return json({ error: 'rate_limited', message: 'Too many attempts. Please wait 15 minutes and try again.' }, 429)
  }

  const messageId = crypto.randomUUID()
  const log = (status: string, error_message?: string) =>
    admin.from('email_send_log').insert({ message_id: messageId, template_name: 'signup', recipient_email: email, status, error_message })

  let tokenHash: string | undefined
  let otpType: 'signup' | 'magiclink' = 'signup'

  if (password) {
    const { data, error } = await admin.auth.admin.generateLink({
      type: 'signup', email, password, options: { data: { full_name: full_name || null } },
    })
    if (!error) tokenHash = data?.properties?.hashed_token
    else if (!/already|registered|exists/i.test(error.message)) {
      await log('failed', `signup_link: ${error.message}`.slice(0, 300))
      return json({ error: 'signup_failed', message: error.message }, 400)
    }
  }

  if (!tokenHash) {
    // Existing account: only unverified ones get a (re)sent verification link.
    const { data, error } = await admin.auth.admin.generateLink({ type: 'magiclink', email })
    if (error || !data?.user || data.user.email_confirmed_at) {
      await log('suppressed', error ? `resend_link: ${error.message}`.slice(0, 300) : 'already_verified_or_missing')
      return json(GENERIC)
    }
    tokenHash = data.properties?.hashed_token
    otpType = 'magiclink'
  }
  if (!tokenHash) { await log('failed', 'missing token'); return json(GENERIC) }

  const verifyUrl = `${appOrigin}/#/verify-email?token_hash=${encodeURIComponent(tokenHash)}&type=${otpType}`
  const props = { siteName: SITE_NAME, siteUrl: DEFAULT_ORIGIN, recipient: email, confirmationUrl: verifyUrl }
  const html = await renderAsync(React.createElement(SignupEmail, props))
  const text = await renderAsync(React.createElement(SignupEmail, props), { plainText: true })

  const resendKey = Deno.env.get('RESEND_API_KEY')
  if (!resendKey) {
    await log('failed', 'email provider not configured')
    return json({ error: 'email_unavailable', message: 'Email service is not available right now.' }, 503)
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': `signup-${messageId}` },
    body: JSON.stringify({
      from: Deno.env.get('RESEND_FROM_ADDRESS') || `${SITE_NAME} <noreply@algoinsight.in>`,
      to: [email],
      subject: 'Verify your Algo Insight email',
      html, text,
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
