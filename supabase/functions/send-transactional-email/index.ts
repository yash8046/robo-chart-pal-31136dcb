import * as React from 'npm:react@18.3.1'
import { renderAsync } from 'npm:@react-email/components@0.0.22'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors'
import { TEMPLATES } from '../_shared/transactional-email-templates/registry.ts'

const SITE_NAME = 'Algo Insight'

// Who may send what. The public (anon) key is NOT a credential: it ships in
// every app bundle, so anon callers are always rejected.
//  - Server callers (service-role key) may send any server template.
//  - A signed-in user may only trigger their own welcome email, to their own
//    verified address, with a fixed per-user idempotency key.
const SERVER_TEMPLATES = new Set(['sip-confirmation', 'sip-execution', 'sip-failure', 'welcome', 'admin-auto-ban-alert'])
const USER_TEMPLATES = new Set(['welcome'])

const RATE_LIMIT_PER_RECIPIENT_PER_HOUR = 20
const LEASE_SECONDS = 60
const PROVIDER_TIMEOUT_MS = 15_000
const EMAIL_RE = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,}$/
const KEY_RE = /^[A-Za-z0-9:._\-]{8,200}$/

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

function jwtClaims(token: string): Record<string, unknown> | null {
  try {
    const p = token.split('.')[1]
    if (!p) return null
    const b = p.replace(/-/g, '+').replace(/_/g, '/')
    return JSON.parse(atob(b + '='.repeat((4 - (b.length % 4)) % 4)))
  } catch { return null }
}

function safeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function generateToken(): string {
  const bytes = new Uint8Array(32)
  crypto.getRandomValues(bytes)
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

// templateData: flat object of short primitives only.
function validTemplateData(v: unknown): v is Record<string, string | number | boolean | null> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false
  const entries = Object.entries(v as Record<string, unknown>)
  if (entries.length > 20) return false
  for (const [k, val] of entries) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(k)) return false
    if (val === null || typeof val === 'boolean') continue
    if (typeof val === 'number' && Number.isFinite(val)) continue
    if (typeof val === 'string' && val.length <= 500) continue
    return false
  }
  return JSON.stringify(v).length <= 4000
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceKey) return json(500, { error: 'Server configuration error' })
  const supabase = createClient(supabaseUrl, serviceKey)

  // ── 1. Authenticate (before parsing or touching the provider) ──────────
  // verify_jwt=true makes the platform reject unsigned/forged tokens, so the
  // role claim of a token that reaches us is trustworthy.
  // Server callers may present the service-role key as a Bearer token or (new
  // sb_secret keys via supabase-js) only in the apikey header.
  const auth = req.headers.get('Authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  const apikey = (req.headers.get('apikey') || '').trim()
  const isServer = safeEqual(token, serviceKey) || safeEqual(apikey, serviceKey) || jwtClaims(token)?.role === 'service_role'
  if (!isServer && !token) {
    console.warn('rejected caller: no bearer token')
    return json(401, { error: 'Unauthorized' })
  }
  let user: { id: string; email: string } | null = null
  if (!isServer) {
    const { data, error } = await supabase.auth.getUser(token)
    if (error || !data.user?.email) {
      console.warn('rejected caller', { role: jwtClaims(token)?.role ?? null, tokenKind: token.startsWith('sb_') ? token.slice(0, 10) : 'jwt-or-other', envKind: serviceKey.startsWith('sb_') ? 'sb' : 'jwt' })
      return json(401, { error: 'Unauthorized' })
    }
    user = { id: data.user.id, email: data.user.email }
  }

  // ── 2. Validate input ──────────────────────────────────────────────────
  let body: any
  try { body = await req.json() } catch { return json(400, { error: 'Invalid JSON' }) }
  if (!body || typeof body !== 'object') return json(400, { error: 'Invalid body' })

  const templateName = String(body.templateName ?? body.template_name ?? '')
  const template = TEMPLATES[templateName]
  if (!template) return json(400, { error: 'Unknown template' })
  if (!(isServer ? SERVER_TEMPLATES : USER_TEMPLATES).has(templateName)) return json(403, { error: 'Template not allowed' })

  let recipient: string
  let idempotencyKey: string
  let templateData: Record<string, unknown>
  const rawData = body.templateData ?? {}
  if (!validTemplateData(rawData)) return json(400, { error: 'Invalid templateData' })

  if (isServer) {
    recipient = String(template.to || body.recipientEmail || body.recipient_email || '').trim().toLowerCase()
    idempotencyKey = String(body.idempotencyKey ?? body.idempotency_key ?? '')
    if (!KEY_RE.test(idempotencyKey)) return json(400, { error: 'idempotencyKey required (8-200 chars, A-Z a-z 0-9 : . _ -)' })
    templateData = rawData
  } else {
    // Signed-in users: everything except the first name is fixed server-side.
    recipient = user!.email.toLowerCase()
    idempotencyKey = `welcome-${user!.id}`
    const name = typeof rawData.name === 'string' ? rawData.name.slice(0, 60) : undefined
    templateData = name ? { name } : {}
  }
  if (recipient.length > 254 || !EMAIL_RE.test(recipient)) return json(400, { error: 'Invalid recipient' })

  // ── 3. Rate limit per recipient (counts logical emails, not retries) ──
  const { count: recent, error: rlErr } = await supabase
    .from('email_dispatches').select('idempotency_key', { count: 'exact', head: true })
    .eq('recipient_email', recipient).gte('first_attempt_at', new Date(Date.now() - 3600_000).toISOString())
    .neq('idempotency_key', idempotencyKey)
  if (rlErr) return json(500, { error: 'Rate limit check failed' })
  if ((recent ?? 0) >= RATE_LIMIT_PER_RECIPIENT_PER_HOUR) return json(429, { success: false, reason: 'rate_limited' })

  // ── 4. Claim this logical email atomically ────────────────────────────
  const payloadHash = await sha256(JSON.stringify({ templateName, recipient, templateData }))
  const owner = crypto.randomUUID()
  const { data: claim, error: claimErr } = await supabase.rpc('email_dispatch_claim', {
    _key: idempotencyKey, _template: templateName, _recipient: recipient,
    _payload_hash: payloadHash, _owner: owner, _lease_seconds: LEASE_SECONDS,
  })
  if (claimErr) {
    console.error('dispatch claim failed', claimErr)
    return json(500, { error: 'Failed to claim email' })
  }
  if (claim !== 'send') {
    // Duplicate / in-flight / blocked request: no new history row is written.
    if (claim === 'already_sent') return json(200, { success: true, duplicate: true, provider: 'resend' })
    if (claim === 'in_progress') return json(409, { success: false, reason: 'in_progress' })
    if (claim === 'conflict') return json(409, { success: false, reason: 'idempotency_key_reused_with_different_payload' })
    return json(200, { success: false, reason: claim })
  }

  // History uses the idempotency key as message_id, so one logical email is
  // one message with a pending → sent/failed trail.
  const log = (status: string, error_message?: string, metadata?: Record<string, unknown>) =>
    supabase.from('email_send_log').insert({
      message_id: idempotencyKey, template_name: templateName, recipient_email: recipient, status, error_message, metadata,
    })
  const finish = (status: 'sent' | 'failed' | 'unknown' | 'suppressed', providerId?: string, err?: string) =>
    supabase.rpc('email_dispatch_finish', {
      _key: idempotencyKey, _owner: owner, _status: status, _provider_message_id: providerId ?? null, _error: err ?? null,
    })
  const fail = async (msg: string, httpStatus = 500) => {
    await finish('failed', undefined, msg)
    await log('failed', msg)
    return json(httpStatus, { success: false, error: msg })
  }

  // ── 5. Suppression (fail closed) ──────────────────────────────────────
  const { data: suppressed, error: supErr } = await supabase
    .from('suppressed_emails').select('id').eq('email', recipient).maybeSingle()
  if (supErr) return await fail('Failed to verify suppression status')
  if (suppressed) {
    await finish('suppressed')
    await log('suppressed')
    return json(200, { success: false, reason: 'email_suppressed' })
  }

  // ── 6. Unsubscribe token (one per address) ────────────────────────────
  let unsubscribeToken: string
  const { data: existing, error: tokErr } = await supabase
    .from('email_unsubscribe_tokens').select('token, used_at').eq('email', recipient).maybeSingle()
  if (tokErr) return await fail('Failed to look up unsubscribe token')
  if (existing?.used_at) {
    await finish('suppressed', undefined, 'unsubscribe token used')
    await log('suppressed', 'Unsubscribe token used but email missing from suppressed list')
    return json(200, { success: false, reason: 'email_suppressed' })
  }
  if (existing) {
    unsubscribeToken = existing.token
  } else {
    const { error: upErr } = await supabase.from('email_unsubscribe_tokens')
      .upsert({ token: generateToken(), email: recipient }, { onConflict: 'email', ignoreDuplicates: true })
    if (upErr) return await fail('Failed to create unsubscribe token')
    const { data: stored } = await supabase.from('email_unsubscribe_tokens').select('token').eq('email', recipient).maybeSingle()
    if (!stored) return await fail('Failed to confirm unsubscribe token storage')
    unsubscribeToken = stored.token
  }

  // ── 7. Render ─────────────────────────────────────────────────────────
  const html = await renderAsync(React.createElement(template.component, templateData))
  const plainText = await renderAsync(React.createElement(template.component, templateData), { plainText: true })
  const subject = typeof template.subject === 'function' ? template.subject(templateData) : template.subject
  const unsubscribeUrl = `https://www.algoinsight.in/#/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}`
  const footerHtml = `<div style="font-family:Arial,sans-serif;font-size:11px;color:#9ca3af;text-align:center;padding:16px 0">You received this email because of activity on your Algo Insight account. <a href="${unsubscribeUrl}" style="color:#6b7280">Unsubscribe</a></div>`
  const finalHtml = html.includes('</body>') ? html.replace('</body>', `${footerHtml}</body>`) : html + footerHtml

  const lovableKey = Deno.env.get('LOVABLE_API_KEY')
  const resendKey = Deno.env.get('RESEND_API_KEY')
  if (!lovableKey || !resendKey) return await fail('Email provider not configured', 503)

  await log('pending')

  // ── 8. Deliver via Resend (same Idempotency-Key on every retry; Resend
  //       dedupes identical payloads for 24h — our claim table is the
  //       primary guard, this is the second layer) ─────────────────────
  let res: Response
  let resBody = ''
  try {
    res = await fetch('https://connector-gateway.lovable.dev/resend/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${lovableKey}`,
        'X-Connection-Api-Key': resendKey,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        from: Deno.env.get('RESEND_FROM_ADDRESS') || `${SITE_NAME} <noreply@algoinsight.in>`,
        to: [recipient],
        subject,
        html: finalHtml,
        text: `${plainText}\n\nUnsubscribe: ${unsubscribeUrl}`,
        headers: { 'List-Unsubscribe': `<${unsubscribeUrl}>` },
      }),
    })
    resBody = await res.text()
  } catch (e) {
    // Timeout / network: Resend may or may not have accepted it. Mark unknown;
    // a retry within 23h reuses the key so Resend returns the original result.
    const msg = `outcome unknown: ${(e as Error).message}`.slice(0, 300)
    await finish('unknown', undefined, msg)
    await log('failed', msg, { outcome: 'unknown' })
    return json(502, { success: false, reason: 'outcome_unknown' })
  }

  if (res.ok) {
    let providerId: string | undefined
    try { providerId = JSON.parse(resBody)?.id } catch { /* ignore */ }
    await finish('sent', providerId)
    await log('sent', undefined, providerId ? { provider_message_id: providerId } : undefined)
    return json(200, { success: true, provider: 'resend' })
  }

  const errMsg = `Resend ${res.status}: ${resBody}`.slice(0, 500)
  console.error(errMsg, { templateName })
  // 5xx and "concurrent request" 409 are ambiguous; other 4xx were definitely not sent.
  const ambiguous = res.status >= 500 || resBody.includes('concurrent_idempotent_requests')
  await finish(ambiguous ? 'unknown' : 'failed', undefined, errMsg)
  await log('failed', errMsg, ambiguous ? { outcome: 'unknown' } : undefined)
  return json(502, { success: false, error: 'Failed to send email', status: res.status, details: resBody })
})
