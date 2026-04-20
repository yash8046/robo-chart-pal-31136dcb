// Send Firebase Cloud Messaging push notifications + write to in-app notification center.
// Enforces per-user quiet hours and daily caps.
//
// Body:
//   { user_ids?: string[], all_users?: boolean, title: string, body: string,
//     data?: Record<string,string>,
//     category?: 'price_alert'|'sip'|'announcement'|'market_insight'|'education',
//     skip_push?: boolean,           // only write to notification center
//     skip_center?: boolean,         // only push, no in-app row
//     ignore_quiet_hours?: boolean,  // for testing/critical alerts
//     ignore_daily_cap?: boolean }

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const IST_OFFSET_MIN = 330; // UTC+5:30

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
    .replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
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
  projectId: string, accessToken: string, token: string,
  title: string, body: string, data: Record<string, string>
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

// Returns true if "now" (UTC) falls in [start, end) hours in IST.
function isQuietHourIST(startHour: number, endHour: number): boolean {
  const istMinutes = (new Date().getUTCHours() * 60 + new Date().getUTCMinutes() + IST_OFFSET_MIN) % 1440;
  const istHour = Math.floor(istMinutes / 60);
  if (startHour === endHour) return false;
  if (startHour < endHour) return istHour >= startHour && istHour < endHour;
  // Wrap (e.g. 22 → 7)
  return istHour >= startHour || istHour < endHour;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const SERVICE_ACCOUNT_RAW = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    if (!SERVICE_ACCOUNT_RAW) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON not set');

    let serviceAccountText = SERVICE_ACCOUNT_RAW.trim();
    if (!serviceAccountText.startsWith('{')) {
      try { serviceAccountText = atob(serviceAccountText); }
      catch { throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is neither valid JSON nor valid base64'); }
    }
    const serviceAccount = JSON.parse(serviceAccountText);
    const projectId = serviceAccount.project_id;

    const payload = await req.json();
    const {
      user_ids, all_users, title, body, data = {}, category,
      skip_push = false, skip_center = false,
      ignore_quiet_hours = false, ignore_daily_cap = false,
    } = payload || {};

    if (!title || !body) {
      return new Response(JSON.stringify({ error: 'title and body required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // ─── Resolve target user IDs ───
    let targetUserIds: string[] = [];
    if (all_users) {
      const { data: prefRows } = await admin.from('notification_preferences').select('user_id');
      targetUserIds = Array.from(new Set((prefRows || []).map((r: any) => r.user_id)));
    } else if (Array.isArray(user_ids) && user_ids.length) {
      targetUserIds = user_ids;
    }

    if (!targetUserIds.length) {
      return new Response(JSON.stringify({ sent: 0, skipped: 'no targets' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ─── Load preferences for all targets (single query) ───
    const { data: prefs } = await admin
      .from('notification_preferences')
      .select('user_id, price_alerts, ai_insights, sip_updates, announcements, market_insights, education, quiet_hours_start, quiet_hours_end, daily_cap')
      .in('user_id', targetUserIds);
    const prefMap = new Map<string, any>((prefs || []).map((p: any) => [p.user_id, p]));

    // ─── Filter by category opt-in (default true if no row) ───
    if (category) {
      // Map category → preference column
      const catColumn: Record<string, string> = {
        price_alert: 'price_alerts',
        sip: 'sip_updates',
        announcement: 'announcements',
        market_insight: 'market_insights',
        education: 'education',
      };
      const col = catColumn[category];
      if (col) {
        targetUserIds = targetUserIds.filter((id) => {
          const p = prefMap.get(id);
          return !p || p[col] === true;
        });
      }
    }

    // ─── Daily cap (count today's notifications already sent per user) ───
    if (!ignore_daily_cap && targetUserIds.length) {
      const startOfDay = new Date();
      startOfDay.setUTCHours(0, 0, 0, 0);
      const { data: todayCounts } = await admin
        .from('notifications')
        .select('user_id')
        .in('user_id', targetUserIds)
        .gte('created_at', startOfDay.toISOString());
      const counts = new Map<string, number>();
      for (const row of todayCounts || []) {
        counts.set(row.user_id, (counts.get(row.user_id) || 0) + 1);
      }
      targetUserIds = targetUserIds.filter((id) => {
        const cap = prefMap.get(id)?.daily_cap ?? 5;
        return (counts.get(id) || 0) < cap;
      });
    }

    if (!targetUserIds.length) {
      return new Response(JSON.stringify({ sent: 0, skipped: 'opt-out or capped' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ─── Write to notification center (always, even if push is suppressed) ───
    if (!skip_center) {
      const rows = targetUserIds.map((uid) => ({
        user_id: uid,
        category: category || 'announcement',
        title, body,
        data: Object.keys(data || {}).length ? data : null,
      }));
      // Insert in chunks to avoid request size issues
      for (let i = 0; i < rows.length; i += 500) {
        await admin.from('notifications').insert(rows.slice(i, i + 500));
      }
    }

    // ─── Quiet hours: skip push (but center row remains) ───
    let pushTargets = targetUserIds;
    if (!ignore_quiet_hours) {
      pushTargets = targetUserIds.filter((id) => {
        const p = prefMap.get(id);
        const start = p?.quiet_hours_start ?? 22;
        const end = p?.quiet_hours_end ?? 7;
        return !isQuietHourIST(start, end);
      });
    }

    if (skip_push || !pushTargets.length) {
      return new Response(JSON.stringify({
        sent: 0, center_written: skip_center ? 0 : targetUserIds.length,
        skipped_quiet: targetUserIds.length - pushTargets.length,
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // ─── Fetch tokens for push targets ───
    const { data: tokenRows } = await admin
      .from('device_tokens')
      .select('id, user_id, token, platform')
      .in('user_id', pushTargets);

    if (!tokenRows?.length) {
      return new Response(JSON.stringify({
        sent: 0, center_written: skip_center ? 0 : targetUserIds.length, skipped: 'no tokens',
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const accessToken = await getAccessToken(serviceAccount);

    let sent = 0, failed = 0;
    const stale: string[] = [];
    const stringData: Record<string, string> = {};
    for (const [k, v] of Object.entries(data || {})) stringData[k] = String(v);
    if (category) stringData.category = category;

    for (let i = 0; i < tokenRows.length; i += 50) {
      const batch = tokenRows.slice(i, i + 50);
      const results = await Promise.all(
        batch.map((row: any) => sendFcm(projectId, accessToken, row.token, title, body, stringData))
      );
      results.forEach((r, idx) => {
        if (r.ok) sent++;
        else {
          failed++;
          if (r.status === 404 || r.status === 410 || /UNREGISTERED|INVALID_ARGUMENT/.test(r.body)) {
            stale.push(batch[idx].id);
          }
        }
      });
    }

    if (stale.length) await admin.from('device_tokens').delete().in('id', stale);

    return new Response(JSON.stringify({
      sent, failed, stale: stale.length,
      center_written: skip_center ? 0 : targetUserIds.length,
      skipped_quiet: targetUserIds.length - pushTargets.length,
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
  } catch (err) {
    console.error('[send-push]', err);
    return new Response(JSON.stringify({ error: String((err as any)?.message || err) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
