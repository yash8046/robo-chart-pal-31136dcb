// Send Firebase Cloud Messaging push notifications via FCM HTTP v1 API.
// Called from other edge functions (server-to-server) or by admins for broadcasts.
//
// Body:
//   { user_ids?: string[], all_users?: boolean, title: string, body: string,
//     data?: Record<string,string>, category?: 'price_alerts'|'ai_insights'|'sip_updates'|'announcements' }

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

let cachedToken: { token: string; expiresAt: number } | null = null;

// ─── Build a Google OAuth2 access token from the service account JSON ───
async function getAccessToken(serviceAccount: any): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token;

  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT' };
  const claim = {
    iss: serviceAccount.client_email,
    scope: FCM_SCOPE,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  };

  const enc = (obj: object) =>
    btoa(JSON.stringify(obj)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

  const unsigned = `${enc(header)}.${enc(claim)}`;

  // Import the PEM private key
  const pem = (serviceAccount.private_key as string)
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\s/g, '');
  const keyDer = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    keyDer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', cryptoKey, new TextEncoder().encode(unsigned));
  const sig = btoa(String.fromCharCode(...new Uint8Array(sigBuf)))
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  const jwt = `${unsigned}.${sig}`;

  const tokRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
  });
  if (!tokRes.ok) throw new Error(`OAuth token failed: ${await tokRes.text()}`);
  const tokJson = await tokRes.json();
  cachedToken = { token: tokJson.access_token, expiresAt: Date.now() + (tokJson.expires_in - 60) * 1000 };
  return cachedToken.token;
}

async function sendFcm(
  projectId: string,
  accessToken: string,
  token: string,
  title: string,
  body: string,
  data: Record<string, string>
) {
  const url = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;
  const message = {
    message: {
      token,
      notification: { title, body },
      data,
      android: { priority: 'HIGH', notification: { sound: 'default' } },
      webpush: { headers: { Urgency: 'high' } },
    },
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(message),
  });
  return { ok: res.ok, status: res.status, body: await res.text() };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const SERVICE_ACCOUNT_RAW = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    if (!SERVICE_ACCOUNT_RAW) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON not set');

    // Accept either raw JSON or base64-encoded JSON
    let serviceAccountText = SERVICE_ACCOUNT_RAW.trim();
    if (!serviceAccountText.startsWith('{')) {
      try {
        serviceAccountText = atob(serviceAccountText);
      } catch (_) {
        throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is neither valid JSON nor valid base64');
      }
    }
    const serviceAccount = JSON.parse(serviceAccountText);
    const projectId = serviceAccount.project_id;

    const payload = await req.json();
    const { user_ids, all_users, title, body, data = {}, category } = payload || {};

    if (!title || !body) {
      return new Response(JSON.stringify({ error: 'title and body required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // ─── Resolve target user IDs ───
    let targetUserIds: string[] = [];
    if (all_users) {
      const { data: rows } = await admin.from('device_tokens').select('user_id');
      targetUserIds = Array.from(new Set((rows || []).map((r: any) => r.user_id)));
    } else if (Array.isArray(user_ids) && user_ids.length) {
      targetUserIds = user_ids;
    }

    if (!targetUserIds.length) {
      return new Response(JSON.stringify({ sent: 0, skipped: 'no targets' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ─── Filter by notification preferences (if category given) ───
    if (category) {
      const { data: prefs } = await admin
        .from('notification_preferences')
        .select('user_id, price_alerts, ai_insights, sip_updates, announcements')
        .in('user_id', targetUserIds);
      const allowed = new Set(
        (prefs || [])
          .filter((p: any) => p[category] === true)
          .map((p: any) => p.user_id)
      );
      // Users without a prefs row default to allowed
      targetUserIds = targetUserIds.filter((id) => allowed.has(id) || !(prefs || []).some((p: any) => p.user_id === id));
    }

    // ─── Fetch tokens ───
    const { data: tokenRows } = await admin
      .from('device_tokens')
      .select('id, user_id, token, platform')
      .in('user_id', targetUserIds);

    if (!tokenRows?.length) {
      return new Response(JSON.stringify({ sent: 0, skipped: 'no tokens' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const accessToken = await getAccessToken(serviceAccount);

    // ─── Send (in parallel batches of 50) ───
    let sent = 0, failed = 0;
    const stale: string[] = [];
    const stringData: Record<string, string> = {};
    for (const [k, v] of Object.entries(data || {})) stringData[k] = String(v);

    for (let i = 0; i < tokenRows.length; i += 50) {
      const batch = tokenRows.slice(i, i + 50);
      const results = await Promise.all(
        batch.map((row: any) => sendFcm(projectId, accessToken, row.token, title, body, stringData))
      );
      results.forEach((r, idx) => {
        if (r.ok) sent++;
        else {
          failed++;
          // 404 / 410 = unregistered token — clean up
          if (r.status === 404 || r.status === 410 || /UNREGISTERED|INVALID_ARGUMENT/.test(r.body)) {
            stale.push(batch[idx].id);
          }
        }
      });
    }

    if (stale.length) {
      await admin.from('device_tokens').delete().in('id', stale);
    }

    return new Response(JSON.stringify({ sent, failed, stale: stale.length }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    console.error('[send-push]', err);
    return new Response(JSON.stringify({ error: String(err?.message || err) }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
