// Algo Insight password reset for signed-out visitors. Responses are always
// generic so they never reveal whether an account exists.
import { createClient } from 'npm:@supabase/supabase-js@2'
import { z } from 'npm:zod@3.23.8'
import { sendRecoveryEmail } from '../_shared/auth/recoveryEmail.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
}

const Body = z.object({ email: z.string().trim().toLowerCase().email().max(255) })

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const parsed = Body.safeParse(await req.json().catch(() => ({})))
  if (!parsed.success) return json({ error: 'invalid_email', message: 'Enter a valid email address.' }, 400)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const result = await sendRecoveryEmail(admin, parsed.data.email, req.headers.get('origin'))
  if (result === 'rate_limited') {
    return json({ error: 'rate_limited', message: 'Too many reset requests. Please wait 15 minutes and try again.' }, 429)
  }
  if (result === 'unavailable') {
    return json({ error: 'email_unavailable', message: 'We could not send the email right now. Please try again later.' }, 503)
  }
  return json({ ok: true, message: 'If an account exists for this email, a reset link is on its way.' })
})
