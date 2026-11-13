// Send Firebase Cloud Messaging push notifications + write to in-app notification center.
// Enforces per-user quiet hours, daily caps, and smart per-topic deduplication.
// Broadcast categories (market_insight, education) write to broadcast_notifications (single row).
// Personal categories (price_alert, sip, announcement) write per-user to notifications.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

import { classifyFcm } from './fcmClassify.ts';
import { shouldSendTrackedDevice, isCompletedPersonalClaim } from './personalTracking.ts';
const BROADCAST_CATEGORIES = new Set(['market_insight', 'education', 'top_gainers', 'top_losers', 'crypto_movers']);

// Runs an .in() query over an explicit caller-supplied id list in slices and
// concatenates rows; throws on error so a failed lookup is never mistaken for
// "no rows". All-user sends do not use this — they page in the database.
async function chunkedIn(ids: string[], run: (slice: string[]) => PromiseLike<{ data: any[] | null; error: any }>, size = 150): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += size) {
    const { data, error } = await run(ids.slice(i, i + size));
    if (error) throw new Error(`lookup_failed: ${error.message ?? error}`);
    if (data) out.push(...data);
  }
  return out;
}

// Inbox rows have no per-user name; drop the {name} token instead of storing it raw.
const stripNameToken = (s: string) => (s || '').replace(/,\s*\{name\}/g, '').replace(/\{name\},?\s*/g, '').trim();

const PREF_COLUMN: Record<string, string> = {
  price_alert: 'price_alerts', sip: 'sip_updates', announcement: 'announcements',
  market_insight: 'market_insights', education: 'education', portfolio_update: 'portfolio_updates',
  market_session: 'market_open', market_open: 'market_open', market_close: 'market_close',
  watchlist: 'watchlist_alerts', top_gainers: 'market_insights', top_losers: 'market_insights',
  crypto_movers: 'market_insights', ai_insight: 'ai_insights', breaking_news: 'breaking_news',
  major_price_move: 'major_price_moves', daily_summary: 'daily_summary', limit_filled: 'limit_filled',
  stop_loss_hit: 'stop_loss_hit', take_profit_hit: 'take_profit_hit', sip_update: 'sip_updates',
  sip_sell_filled: 'sip_updates',
};

function preferenceColumn(category: string | undefined, data: any): string | null {
  if (!category) return null;
  let col = PREF_COLUMN[category] ?? null;
  if (category === 'market_session') {
    const s = typeof data?.preference_category === 'string' ? data.preference_category : undefined;
    if (s && ['market_open', 'market_close', 'daily_summary'].includes(s)) col = s;
  }
  return col;
}

const ALL_USERS_PAGE = 500; // users per page; device join stays in the database
const MAX_DEVICE_ATTEMPTS = 3; // per alert+device
const MAX_ALERT_ATTEMPTS = 4;  // initial run + 3 resumes
const MAX_BATCH_ITEMS = 50;
const ALERT_LEASE_SECONDS = 900; // > edge wall-clock limit; a crashed owner's claim can be taken over after this

const jsonResponse = (obj: unknown, status = 200) => new Response(JSON.stringify(obj), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});

// All-user fan-out: eligible users come from an indexed keyset query that
// already applies the category + market opt-in and joins devices, one page at a
// time. A failed page is reported as targeting_failed — never "0 recipients".
async function sendToAllEligible(admin: any, o: {
  projectId: string; serviceAccount: any; title: string; body: string; data: any;
  category?: string; phase?: string; skip_push: boolean; skip_center: boolean;
  ignore_daily_cap: boolean; market_region?: string; isBroadcast: boolean;
  dry_run: boolean; simulate_lookup_failure: boolean;
  /** Idempotent per-device tracking key (category:dedupe_key); null = untracked. */
  alertKey?: string | null;
  /** Owner token from push_alert_claim; status writes only apply while we still own the claim. */
  claimToken?: string | null;
  test?: { pageSize: number; failPage: number | null; transientEvery: number; attempt: number } | null;
}): Promise<Response> {
  const started = Date.now();
  const col = preferenceColumn(o.category, o.data);
  const market = o.market_region && ['IN', 'US', 'CRYPTO'].includes(o.market_region) ? o.market_region : null;
  const stats = {
    status: 'completed' as string, category: o.category ?? null, phase: o.phase ?? null,
    preference_column: col, market, pages: 0, eligible_users: 0, devices: 0,
    users_without_devices: 0, sent: 0, failed: 0, stale: 0, retry_queued: 0,
    center_written: 0, broadcast: o.isBroadcast, dry_run: o.dry_run,
    alert_key: o.alertKey ?? null, skipped_already_sent: 0, skipped_retry_exhausted: 0, retried_devices: 0, retryable_failed: 0, permanent: 0, inline_retried: 0,
  };
  const pageSize = o.test?.pageSize ?? ALL_USERS_PAGE;
  const track = !!o.alertKey && !o.dry_run;
  // Test sender: never contacts FCM; fails every Nth device on the first attempt.
  let testCounter = 0;
  const testSend = o.test ? async (_row: any) => {
    testCounter++;
    if (o.test!.transientEvery > 0 && o.test!.attempt === 1 && testCounter % o.test!.transientEvery === 0) {
      return { ok: false, status: 503, body: 'simulated transient FCM failure' };
    }
    return { ok: true, status: 200, body: JSON.stringify({ name: `test-msg-${crypto.randomUUID()}` }) };
  } : undefined;

  if (!o.isBroadcast && !o.skip_center && !o.ignore_daily_cap) {
    return jsonResponse({ error: 'all_users personal sends must set ignore_daily_cap or skip_center' }, 400);
  }

  const notifData = { ...(o.data || {}), ...(o.phase ? { phase: o.phase } : {}) };
  const notifPayload = Object.keys(notifData).length ? notifData : null;
  const storedCategory = (() => {
    if (o.category === 'market_session') {
      const s = typeof o.data?.preference_category === 'string' ? o.data.preference_category : undefined;
      if (s && ['market_open', 'market_close', 'daily_summary'].includes(s)) return s;
    }
    return o.category || 'announcement';
  })();

  // Broadcast feed row: one global row, written once before fan-out (unchanged behaviour).
  if (o.isBroadcast && !o.skip_center && !o.dry_run && !o.test) {
    const { error } = await admin.from('broadcast_notifications').insert({
      category: storedCategory, title: o.title, body: o.body, data: notifPayload,
    });
    if (error && error.code !== '23505') console.warn('[send-push] broadcast insert err', error);
    stats.center_written = 1;
  }

  let after: string | null = null;
  try {
    for (;;) {
      const res: any = o.simulate_lookup_failure
        ? { data: null, error: { message: 'simulated lookup failure (dry run)' } }
        : await admin.rpc('notif_eligible_devices', {
            p_col: col, p_market: market, p_after: after, p_limit: pageSize,
          });
      if (res.error) throw new Error(`lookup_failed: eligible users page ${stats.pages + 1}: ${res.error.message ?? res.error}`);
      const rows: any[] = res.data ?? [];
      if (!rows.length) break;
      stats.pages++;

      const users = new Set<string>();
      const withDevice = new Set<string>();
      const nameByUser = new Map<string, string>();
      const tokenRows: any[] = [];
      for (const r of rows) {
        users.add(r.user_id);
        if (r.first_name) nameByUser.set(r.user_id, r.first_name);
        if (r.token_id && r.token) {
          tokenRows.push({ id: r.token_id, user_id: r.user_id, token: r.token, platform: r.platform });
          withDevice.add(r.user_id);
        }
      }
      stats.eligible_users += users.size;
      stats.devices += tokenRows.length;
      stats.users_without_devices += users.size - withDevice.size;

      if (o.test?.failPage && stats.pages === o.test.failPage && o.test.attempt === 1) {
        throw new Error(`simulated batch failure at page ${stats.pages}`);
      }

      if (!o.isBroadcast && !o.skip_center && !o.dry_run && !o.test) {
        const centerRows = [...users].map((uid) => ({ user_id: uid, category: storedCategory, title: stripNameToken(o.title), body: stripNameToken(o.body), data: notifPayload }));
        const { error } = await admin.from('notifications').insert(centerRows);
        if (error && error.code !== '23505') console.warn('[send-push] notif insert err', error);
        stats.center_written += centerRows.length;
      }

      // Idempotency: skip devices already delivered (or exhausted) for this alert.
      let toSend = tokenRows;
      const prev = new Map<string, { status: string; attempt_count: number }>();
      if (track && tokenRows.length) {
        const ids = tokenRows.map((t) => t.id);
        for (let i = 0; i < ids.length; i += 150) {
          const { data: ex, error } = await admin.from('push_deliveries')
            .select('device_id, status, attempt_count').eq('alert_key', o.alertKey).in('device_id', ids.slice(i, i + 150));
          if (error) throw new Error(`lookup_failed: push_deliveries page ${stats.pages}: ${error.message}`);
          for (const d of ex || []) prev.set(d.device_id, d);
        }
        toSend = tokenRows.filter((t) => {
          const p = prev.get(t.id);
          if (!p) return true;
          if (p.status === 'sent' || p.status === 'stale' || p.status === 'permanent') { stats.skipped_already_sent++; return false; }
          if (p.attempt_count >= MAX_DEVICE_ATTEMPTS) { stats.skipped_retry_exhausted++; return false; }
          stats.retried_devices++;
          return true;
        });
      }

      if (!o.skip_push && !o.dry_run && toSend.length) {
        const r = await deliverTokens(admin, {
          projectId: o.projectId, serviceAccount: o.serviceAccount, title: o.title, body: o.body,
          notifData, category: o.category, skip_center: o.skip_center,
        }, toSend, nameByUser, { send: testSend, retryInline: !track && !o.test });
        stats.sent += r.sent; stats.failed += r.failed; stats.stale += r.stale; stats.permanent += r.permanent; stats.inline_retried += r.inline_retried;
        if (track) {
          const nowIso = new Date().toISOString();
          const recs = r.outcomes.map((x) => {
            const attempts = (prev.get(x.row.id)?.attempt_count ?? 0) + 1;
            if (x.result === 'failed' && attempts < MAX_DEVICE_ATTEMPTS) stats.retryable_failed++;
            let msgId: string | null = null;
            if (x.result === 'sent') { try { msgId = JSON.parse(x.body)?.name ?? null; } catch { /* none */ } }
            return {
              alert_key: o.alertKey, user_id: x.row.user_id, device_id: x.row.id, status: x.result,
              attempt_count: attempts, provider_message_id: msgId,
              last_error: x.result === 'sent' ? null : `${x.status}: ${x.body.slice(0, 200)}`,
              updated_at: nowIso, sent_at: x.result === 'sent' ? nowIso : null,
            };
          });
          for (let i = 0; i < recs.length; i += 200) {
            const { error } = await admin.from('push_deliveries')
              .upsert(recs.slice(i, i + 200), { onConflict: 'alert_key,user_id,device_id' });
            if (error) throw new Error(`push_deliveries write page ${stats.pages}: ${error.message}`);
          }
        }
      }

      after = rows[rows.length - 1].user_id;
      if (users.size < pageSize) break;
    }
  } catch (e) {
    stats.status = 'targeting_failed';
    const msg = String((e as any)?.message || e);
    if (track) await admin.from('push_alerts').update({ status: 'failed', last_error: msg.slice(0, 500), stats, updated_at: new Date().toISOString() }).eq('alert_key', o.alertKey).eq('claim_token', o.claimToken);
    console.error(JSON.stringify({ fn: 'send-push', mode: 'all_users', ...stats, error: msg, ms: Date.now() - started }));
    return jsonResponse({ error: msg, ...stats, ms: Date.now() - started }, 500);
  }

  let why: string | undefined;
  if (stats.eligible_users === 0) {
    const { count, error } = await admin.from('notification_preferences').select('id', { count: 'exact', head: true });
    why = error
      ? `no eligible users; preference row count unavailable: ${error.message}`
      : `no eligible users: 0 of ${count ?? 0} preference rows have ${col ?? '(any)'} on${market ? ` with market ${market} selected` : ''}`;
  }
  if (track) {
    const status = stats.retryable_failed > 0 ? 'partial' : 'completed';
    stats.status = status === 'partial' ? 'completed_with_retryable_failures' : stats.status;
    await admin.from('push_alerts').update({
      status, stats, last_error: null, updated_at: new Date().toISOString(),
      completed_at: status === 'completed' ? new Date().toISOString() : null,
    }).eq('alert_key', o.alertKey).eq('claim_token', o.claimToken);
  }
  const out = { ...stats, ...(why ? { why_zero: why } : {}), ms: Date.now() - started };
  console.log(JSON.stringify({ fn: 'send-push', mode: 'all_users', ...out }));
  return jsonResponse(out);
}

// Personalises, sends via FCM and removes permanently invalid tokens.
async function deliverTokens(admin: any, c: {
  projectId: string; serviceAccount: any; title: string; body: string;
  notifData: Record<string, any>; category?: string; skip_center: boolean;
}, tokenRows: any[], nameByUser: Map<string, string>, opts: {
  send?: (row: any) => Promise<{ ok: boolean; status: number; body: string }>;
  retryInline?: boolean;
} = {}) {
  const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const personalizeTitle = (raw: string, uid: string) => {
    const name = nameByUser.get(uid) || '';
    const t = (raw || '').split('{name}').join(name || 'there').trim();
    if (!name || !t) return t;
    if (new RegExp(`\\b${escapeRe(name)}\\b`, 'i').test(t)) return t;
    const head = t.charAt(0);
    const firstWord = t.split(/\s+/)[0] || '';
    const lead = firstWord === firstWord.toUpperCase() && firstWord.length > 1 ? head : head.toLowerCase();
    return `${name}, ${lead}${t.slice(1)}`;
  };
  const personalizeBody = (raw: string, uid: string) => (raw || '').split('{name}').join(nameByUser.get(uid) || 'there');

  const accessToken = opts.send ? '' : await getAccessToken(c.serviceAccount);
  const uids = Array.from(new Set(tokenRows.map((r: any) => r.user_id))) as string[];
  const unreadByUser = await computeUnreadCounts(admin, uids);
  const badgeFor = (uid: string) => {
    const n = unreadByUser.get(uid) ?? 0;
    return c.skip_center && n < 1 ? 1 : n;
  };

  let sent = 0, failed = 0, inlineRetried = 0, permanent = 0;
  const stale: string[] = [];
  const outcomes: { row: any; result: 'sent' | 'stale' | 'failed' | 'permanent'; status: number; body: string; transient: boolean }[] = [];
  const stringData: Record<string, string> = {};
  for (const [k, v] of Object.entries(c.notifData)) stringData[k] = String(v);
  if (c.category) stringData.category = c.category;

  const doSend = (row: any) => opts.send ? opts.send(row) : sendFcm(
    c.projectId, accessToken, row.token,
    personalizeTitle(c.title, row.user_id), personalizeBody(c.body, row.user_id),
    stringData, badgeFor(row.user_id),
  );
  // Untracked sends (personal alerts, untracked all-user sends) get ONE bounded
  // inline retry for transient errors. Tracked broadcasts retry via resume.
  const retryInline = opts.retryInline === true;

  for (let i = 0; i < tokenRows.length; i += 50) {
    const batch = tokenRows.slice(i, i + 50);
    const results = await Promise.all(batch.map(async (row: any) => {
      let r = await doSend(row);
      if (retryInline && classifyFcm(r) === 'transient') {
        inlineRetried++;
        await new Promise((res) => setTimeout(res, 1500 + Math.floor(Math.random() * 1000)));
        r = await doSend(row);
      }
      return r;
    }));
    results.forEach((r, idx) => {
      const kind = classifyFcm(r);
      const result = kind === 'ok' ? 'sent' : kind === 'invalid_token' ? 'stale' : kind === 'permanent' ? 'permanent' : 'failed';
      outcomes.push({ row: batch[idx], result, status: r.status, body: r.body || '', transient: kind === 'transient' });
      if (kind === 'ok') { sent++; return; }
      failed++;
      if (kind === 'invalid_token') stale.push(batch[idx].id);
      else if (kind === 'permanent') { permanent++; console.warn(`[send-push] permanent failure ${r.status}: ${(r.body || '').slice(0, 300)}`); }
      else console.warn(`[send-push] ${kind} failure ${r.status}: ${(r.body || '').slice(0, 200)}`);
    });
  }

  // Permanently invalid tokens: the device row is removed (device_tokens has no active flag).
  for (let i = 0; i < stale.length; i += 150) {
    if (opts.send) break; // test sender never deletes real tokens
    await admin.from('device_tokens').delete().in('id', stale.slice(i, i + 150));
  }
  return { sent, failed, stale: stale.length, permanent, inline_retried: inlineRetried, retry_queued: 0, outcomes };
}

const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const IST_OFFSET_MIN = 330;

let cachedToken: { token: string; expiresAt: number } | null = null;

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
  title: string, body: string, data: Record<string, string>,
  badge = 1,
) {
  const url = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;
  const message = {
    message: {
      token,
      notification: { title, body },
      data,
      android: { priority: 'HIGH', notification: { sound: 'default' } },
      // iOS needs an explicit APNs block: without apns-priority + a sound/badge
      // aps payload, APNs silently throttles or drops the alert.
      // `badge` MUST be the user's CURRENT unread count (server is the source of
      // truth) — APNs overwrites the icon badge with this exact number, so a
      // hardcoded 1 pinned every iPhone badge at 1 no matter how many arrived.
      apns: {
        headers: { 'apns-priority': '10' },
        payload: { aps: { sound: 'default', badge, 'mutable-content': 1 } },
      },
      webpush: { headers: { Urgency: 'high' } },
    },
  };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
    });
    return { ok: res.ok, status: res.status, body: await res.text() };
  } catch (e) {
    // Network error → treat as transient (status 0).
    return { ok: false, status: 0, body: String((e as any)?.message || e) };
  }
}

// H2 fix: evaluate quiet hours in the USER's notification_timezone (from
// profiles), not hardcoded IST. A Global user in NY had a 10.5h offset bug.
function isQuietHourInZone(startHour: number, endHour: number, timeZone: string): boolean {
  if (startHour === endHour) return false;
  let localHour: number;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: timeZone || 'Asia/Kolkata',
      hour: 'numeric',
      hour12: false,
    }).formatToParts(new Date());
    const h = parts.find((p) => p.type === 'hour')?.value ?? '0';
    localHour = parseInt(h, 10);
    if (!Number.isFinite(localHour)) localHour = 0;
    // Intl returns "24" for midnight in some locales — normalize.
    if (localHour === 24) localHour = 0;
  } catch {
    // Fallback to IST if the timezone string is invalid.
    const istMinutes = (new Date().getUTCHours() * 60 + new Date().getUTCMinutes() + IST_OFFSET_MIN) % 1440;
    localHour = Math.floor(istMinutes / 60);
  }
  if (startHour < endHour) return localHour >= startHour && localHour < endHour;
  return localHour >= startHour || localHour < endHour;
}


// ─── Deduplication: check broadcast_notifications or notifications ───
async function isDuplicateBroadcast(
  admin: any,
  category: string,
  phase: string | undefined,
  dedupeKey?: string,
  windowMinutes = 360
): Promise<boolean> {
  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString();
  const table = BROADCAST_CATEGORIES.has(category) ? 'broadcast_notifications' : 'notifications';

  if (dedupeKey) {
    const { count } = await admin
      .from(table)
      .select('id', { count: 'exact', head: true })
      .eq('category', category)
      .contains('data', { dedupe_key: dedupeKey })
      .gte('created_at', since);
    return (count ?? 0) > 0;
  }

  const now = new Date();
  const istMs = now.getTime() + IST_OFFSET_MIN * 60_000;
  const istDate = new Date(istMs);
  const dateStr = istDate.toISOString().slice(0, 10);
  const istDayStart = new Date(`${dateStr}T00:00:00+05:30`);
  const istDayEnd = new Date(`${dateStr}T23:59:59+05:30`);

  let query = admin
    .from(table)
    .select('id', { count: 'exact', head: true })
    .eq('category', category)
    .gte('created_at', istDayStart.toISOString())
    .lte('created_at', istDayEnd.toISOString());

  if (phase) {
    query = query.contains('data', { phase });
  }

  const { count } = await query;
  return (count ?? 0) > 0;
}

// ─── iOS badge: the server-side unread count is the single source of truth ───
// Mirrors exactly what the in-app notification center counts as unread
// (src/hooks/useNotifications.ts): unread personal rows within the 7-day
// retention window + broadcasts in that window the user hasn't read yet.
const NOTIFICATION_RETENTION_DAYS = 7;

async function computeUnreadCounts(admin: any, userIds: string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const id of userIds) counts.set(id, 0);
  if (!userIds.length) return counts;

  const cutoff = new Date(Date.now() - NOTIFICATION_RETENTION_DAYS * 86_400_000).toISOString();

  try {
    // Personal unread rows (chunked so a large fan-out stays within URL limits).
    for (let i = 0; i < userIds.length; i += 200) {
      const slice = userIds.slice(i, i + 200);
      const { data: rows, error } = await admin
        .from('notifications')
        .select('user_id')
        .in('user_id', slice)
        .eq('read', false)
        .gte('created_at', cutoff);
      if (error) throw error;
      for (const r of rows || []) counts.set(r.user_id, (counts.get(r.user_id) || 0) + 1);
    }

    // Broadcasts in the window, minus each user's read receipts.
    const { data: bRows } = await admin
      .from('broadcast_notifications')
      .select('id')
      .gte('created_at', cutoff);
    const broadcastIds = (bRows || []).map((r: any) => r.id);
    if (broadcastIds.length) {
      const readCounts = new Map<string, number>();
      for (let i = 0; i < userIds.length; i += 200) {
        const slice = userIds.slice(i, i + 200);
        const { data: readRows } = await admin
          .from('broadcast_notification_reads')
          .select('user_id, broadcast_id')
          .in('user_id', slice)
          .in('broadcast_id', broadcastIds);
        for (const r of readRows || []) readCounts.set(r.user_id, (readCounts.get(r.user_id) || 0) + 1);
      }
      for (const id of userIds) {
        const unreadBroadcasts = Math.max(0, broadcastIds.length - (readCounts.get(id) || 0));
        counts.set(id, (counts.get(id) || 0) + unreadBroadcasts);
      }
    }
  } catch (e) {
    // Never let badge maths block delivery — fall back to 1 (previous behaviour).
    console.warn('[send-push] unread count failed, using fallback badge', e);
    for (const id of userIds) if (!counts.get(id)) counts.set(id, 1);
  }

  return counts;
}

// Personal (explicit user_ids) send. Behaviour identical to the former inline path;
// extracted so `batch` requests can run several personal sends in one invocation.
async function personalSend(ctx: any): Promise<Response> {
    const { admin, projectId, serviceAccount, user_ids, title, body, data = {}, category, phase,
      skip_push = false, skip_center = false, ignore_daily_cap = false,
      dedupe_window_minutes = 360, market_region, isBroadcast, trackedAlertKey = null } = ctx;
    // ─── Resolve target user IDs (explicit list) ───
    let targetUserIds: string[] = [];
    if (Array.isArray(user_ids) && user_ids.length) {
      targetUserIds = user_ids;
    }

    if (!targetUserIds.length) {
      return new Response(JSON.stringify({ sent: 0, skipped: 'no targets' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ─── Personal dedupe: only remove users who already got THIS key. ───
    if (!trackedAlertKey && category && data?.dedupe_key && targetUserIds.length) {
      const since = new Date(Date.now() - dedupe_window_minutes * 60_000).toISOString();
      const dupRows = await chunkedIn(targetUserIds, (slice) => admin
        .from('notifications')
        .select('user_id')
        .in('user_id', slice)
        .eq('category', category)
        .contains('data', { dedupe_key: data.dedupe_key })
        .gte('created_at', since));
      const dupUsers = new Set((dupRows || []).map((r: any) => r.user_id));
      targetUserIds = targetUserIds.filter((id) => !dupUsers.has(id));
      if (!targetUserIds.length) {
        return new Response(JSON.stringify({ sent: 0, skipped: 'dedup' }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    // ─── Load preferences ───
    // Chunked: a single .in() with hundreds of UUIDs exceeds the request URL
    // limit, returns no rows, and silently filtered every user as opted-out.
    const prefs = await chunkedIn(targetUserIds, (slice) => admin
      .from('notification_preferences')
      .select('user_id, price_alerts, ai_insights, sip_updates, announcements, market_insights, education, portfolio_updates, market_open, market_close, daily_summary, watchlist_alerts, limit_filled, stop_loss_hit, take_profit_hit, breaking_news, major_price_moves, quiet_hours_start, quiet_hours_end, daily_cap, notifications_enabled, selected_notification_markets')
      .in('user_id', slice));
    const prefMap = new Map<string, any>((prefs || []).map((p: any) => [p.user_id, p]));

    // H2 fix: also load per-user notification_timezone from profiles so quiet
    // hours can be evaluated in the user's local zone (was hardcoded IST).
    const profileTzRows = await chunkedIn(targetUserIds, (slice) => admin
      .from('profiles')
      .select('id, notification_timezone')
      .in('id', slice));
    const tzMap = new Map<string, string>(
      (profileTzRows || []).map((r: any) => [r.id, r.notification_timezone || 'Asia/Kolkata']),
    );


    // ─── Filter by category opt-in ───
    if (category) {
      const col = preferenceColumn(category, data);

      if (col) {
        // F-06: require an explicit pref row with the category opted-in.
        // Missing row = no explicit consent → suppress (defense-in-depth;
        // token registration auto-creates the row with all-true defaults).
        targetUserIds = targetUserIds.filter((id) => {
          const p = prefMap.get(id);
          return !!p && p[col] === true;
        });
      }
    }

    // Filter by per-user market opt-in (selected_notification_markets:
    // ['IN','US','CRYPTO']). Callers that target a specific market pass
    // `market_region` — users who haven't opted into that market are dropped
    // BEFORE any push or center write. Required row = explicit consent.
    if (market_region && ['IN', 'US', 'CRYPTO'].includes(market_region)) {
      targetUserIds = targetUserIds.filter((id) => {
        const p = prefMap.get(id);
        if (!p) return false;
        const list = Array.isArray(p.selected_notification_markets)
          ? p.selected_notification_markets
          : ['IN', 'US', 'CRYPTO'];
        return list.includes(market_region);
      });
    }

    // ─── Daily cap (for personal notifications only) ───
    if (!ignore_daily_cap && !isBroadcast && targetUserIds.length) {
      // NEW-04 fix: anchor day boundary to IST (Asia/Kolkata), not UTC, so the
      // cap doesn't reset between 00:00–05:30 UTC mid-IST-day.
      const istParts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric', month: '2-digit', day: '2-digit',
      }).formatToParts(new Date());
      const y = istParts.find(p => p.type === 'year')!.value;
      const m = istParts.find(p => p.type === 'month')!.value;
      const d = istParts.find(p => p.type === 'day')!.value;
      // IST midnight = 18:30 UTC previous day
      const startOfDay = new Date(`${y}-${m}-${d}T00:00:00+05:30`);
      // Small slices keep each response well under the 1,000-row cap
      // (rows per slice ≈ users × today's notifications).
      const todayCounts = await chunkedIn(targetUserIds, (slice) => admin
        .from('notifications')
        .select('user_id')
        .in('user_id', slice)
        .gte('created_at', startOfDay.toISOString()), 40);
      const counts = new Map<string, number>();
      for (const row of todayCounts || []) {
        counts.set(row.user_id, (counts.get(row.user_id) || 0) + 1);
      }
      targetUserIds = targetUserIds.filter((id) => {
        const cap = prefMap.get(id)?.daily_cap ?? 4;
        return (counts.get(id) || 0) < cap;
      });
    }

    // P0 fix: for market_session pushes, if the caller signalled a
    // preference sub-type (market_open / market_close / daily_summary) in
    // data.preference_category, persist THAT as the stored category so the
    // in-app notification center can filter by the actual event type.
    let storedCategory = category || 'announcement';
    if (category === 'market_session') {
      const sessionPref = typeof data?.preference_category === 'string' ? data.preference_category : undefined;
      if (sessionPref && ['market_open', 'market_close', 'daily_summary'].includes(sessionPref)) {
        storedCategory = sessionPref;
      }
    }

    // For broadcasts, write the notification-center row unconditionally —
    // the in-app feed (broadcast_notifications) is a global feed shown to all
    // users regardless of per-user category opt-in or daily cap. Per-user
    // filtering below only gates the FCM push fan-out, not the stored row.
    if (isBroadcast && !skip_center) {
      const notifData0 = { ...(data || {}), ...(phase ? { phase } : {}) };
      const notifPayload0 = Object.keys(notifData0).length ? notifData0 : null;
      const { error: insErr0 } = await admin.from('broadcast_notifications').insert({
        category: storedCategory,
        title, body,
        data: notifPayload0,
      });
      // 23505 = unique violation from the dedupe partial index — safe to ignore.
      if (insErr0 && (insErr0 as any).code !== '23505') {
        console.warn('[send-push] broadcast insert err (early)', insErr0);
      }
    }

    if (!targetUserIds.length) {
      return new Response(JSON.stringify({ sent: 0, skipped: 'opt-out or capped', broadcast_stored: isBroadcast }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // ─── Write to notification center ───
    const notifData = { ...(data || {}), ...(phase ? { phase } : {}) };
    if (!skip_center) {
      const notifPayload = Object.keys(notifData).length ? notifData : null;
      // F-DEDUPE: defense-in-depth — a unique partial index on
      // (user_id, category, data->>'dedupe_key') (and the broadcast equivalent)
      // makes parallel writers with the same dedupe_key idempotent. We swallow
      // unique-violation (23505) so the second concurrent invocation is a
      // silent no-op instead of an error.
      const isUniqueViolation = (err: any) => err?.code === '23505';
      if (isBroadcast) {
        // Already written unconditionally above — skip to avoid a duplicate row
        // (the unique partial index would reject it anyway).
      } else {
        const rows = targetUserIds.map((uid) => ({
          user_id: uid,
          category: storedCategory,
          title: stripNameToken(title), body: stripNameToken(body),
          data: notifPayload,
        }));
        for (let i = 0; i < rows.length; i += 500) {
          const slice = rows.slice(i, i + 500);
          const { error: insErr } = await admin.from('notifications').insert(slice);
          if (insErr && isUniqueViolation(insErr)) {
            // One or more rows in the batch were duplicates. Retry one-by-one
            // so the non-duplicate rows still land.
            for (const row of slice) {
              const { error: rowErr } = await admin.from('notifications').insert(row);
              if (rowErr && !isUniqueViolation(rowErr)) console.warn('[send-push] notif insert err', rowErr);
            }
          } else if (insErr) {
            console.warn('[send-push] notif insert err', insErr);
          }
        }
      }
    }

    // ─── Quiet hours: feature removed from the app, no longer enforced. ───
    const pushTargets = targetUserIds;



    if (skip_push || !pushTargets.length) {
      console.log(`[send-push] ${category}/${phase || '-'}: center=${skip_center ? 0 : (isBroadcast ? '1 broadcast' : targetUserIds.length)}, push=0 (quiet/skip)`);
      return new Response(JSON.stringify({
        sent: 0, center_written: skip_center ? 0 : (isBroadcast ? 1 : targetUserIds.length),
        broadcast: isBroadcast,
        skipped_quiet: targetUserIds.length - pushTargets.length,
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // ─── Fetch tokens ───
    const tokenRows = await chunkedIn(pushTargets, (slice) => admin
      .from('device_tokens')
      .select('id, user_id, token, platform')
      .in('user_id', slice));

    if (!tokenRows?.length) {
      console.log(`[send-push] ${category}/${phase || '-'}: no device tokens found`);
      return new Response(JSON.stringify({
        sent: 0, center_written: skip_center ? 0 : (isBroadcast ? 1 : targetUserIds.length),
        broadcast: isBroadcast, skipped: 'no tokens',
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    // ─── Display names (chunked explicit list) ───
    const nameByUser = new Map<string, string>();
    const uids = Array.from(new Set(tokenRows.map((r: any) => r.user_id))) as string[];
    const profileRows = await chunkedIn(uids, (slice) => admin
      .from('profiles').select('id, full_name').in('id', slice));
    for (const p of profileRows || []) {
      const full = (p as any).full_name?.trim();
      if (full) nameByUser.set((p as any).id, full.split(/\s+/)[0]);
    }

    const previous = new Map<string, { status: string; attempt_count: number }>();
    if (trackedAlertKey) {
      const { data: deliveries, error } = await admin.from('push_deliveries')
        .select('device_id,status,attempt_count').eq('alert_key', trackedAlertKey);
      if (error) throw new Error(`push delivery lookup: ${error.message}`);
      for (const delivery of deliveries ?? []) previous.set(delivery.device_id, delivery);
    }
    const eligibleTokens = trackedAlertKey ? tokenRows.filter((t: any) => {
      const prior = previous.get(t.id);
      return shouldSendTrackedDevice(prior, MAX_DEVICE_ATTEMPTS);
    }) : tokenRows;
    const r = await deliverTokens(admin, {
      projectId, serviceAccount, title, body, notifData, category, skip_center,
    }, eligibleTokens, nameByUser, { retryInline: !trackedAlertKey });
    if (trackedAlertKey && r.outcomes.length) {
      const deliveries = r.outcomes.map(x => ({
        alert_key: trackedAlertKey, user_id: x.row.user_id, device_id: x.row.id,
        status: x.result, attempt_count: (previous.get(x.row.id)?.attempt_count ?? 0) + 1,
        last_error: x.result === 'sent' ? null : `${x.status}: ${x.body.slice(0, 200)}`,
        updated_at: new Date().toISOString(), sent_at: x.result === 'sent' ? new Date().toISOString() : null,
      }));
      const { error } = await admin.from('push_deliveries').upsert(deliveries, { onConflict: 'alert_key,user_id,device_id' });
      if (error) throw new Error(`push delivery save: ${error.message}`);
    }

    console.log(`[send-push] ${category}/${phase || '-'}: users=${targetUserIds.length} devices=${tokenRows.length} sent=${r.sent} failed=${r.failed} stale=${r.stale} permanent=${r.permanent} inline_retried=${r.inline_retried} center=${skip_center ? 0 : targetUserIds.length}`);

    return new Response(JSON.stringify({
      sent: r.sent, failed: r.failed, stale: r.stale, permanent: r.permanent, inline_retried: r.inline_retried, devices: tokenRows.length,
      center_written: skip_center ? 0 : (isBroadcast ? 1 : targetUserIds.length),
      broadcast: isBroadcast,
      skipped_quiet: targetUserIds.length - pushTargets.length,
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

// Service-only personal outbox sends reuse the broadcast claim and per-device receipts.
// An inbox row is not proof that every device received its push.
async function trackedPersonalSend(ctx: any): Promise<Response> {
  const key = `personal:${ctx.category}:${ctx.data?.dedupe_key}:${ctx.user_ids?.join(',')}`;
  const token = crypto.randomUUID();
  const { data, error } = await ctx.admin.rpc('push_alert_claim', {
    p_key: key, p_category: ctx.category, p_token: token,
    p_max_attempts: MAX_ALERT_ATTEMPTS, p_lease_seconds: 120,
  });
  if (error) throw new Error(`personal push claim: ${error.message}`);
  const claim = Array.isArray(data) ? data[0] : data;
  if (!claim?.claimed) return jsonResponse(isCompletedPersonalClaim(claim?.reason)
    ? { sent: 0, skipped: 'completed' } : { error: 'Personal push already claimed or exhausted' });
  try {
    const response = await personalSend({ ...ctx, trackedAlertKey: key });
    const stats = await response.json();
    const ok = response.ok && !stats.error && !(stats.failed > 0);
    const { error: saveError } = await ctx.admin.from('push_alerts').update({
      status: ok ? 'completed' : 'failed', stats, updated_at: new Date().toISOString(),
      completed_at: ok ? new Date().toISOString() : null,
    }).eq('alert_key', key).eq('claim_token', token);
    if (saveError) throw new Error(saveError.message);
    return jsonResponse(stats, response.status);
  } catch (e) {
    await ctx.admin.from('push_alerts').update({ status: 'failed', last_error: String(e).slice(0, 300) })
      .eq('alert_key', key).eq('claim_token', token);
    throw e;
  }
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const SERVICE_ACCOUNT_RAW = Deno.env.get('FIREBASE_SERVICE_ACCOUNT_JSON');
    const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
    const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') || '';

    // F-07: function deploys with verify_jwt=false. Reject unauthenticated
    // callers — at minimum require the anon key (or a logged-in user JWT, or
    // service role). Broadcast / cross-user sends require service role to
    // prevent push spam via a leaked function URL.
    const authHeader = req.headers.get('authorization') || req.headers.get('Authorization') || '';
    const bearer = authHeader.replace(/^Bearer\s+/i, '').trim();
    const apikey = req.headers.get('apikey') || '';
    const isServiceRole = !!bearer && bearer === SERVICE_ROLE;
    const hasAnyKey = isServiceRole
      || (!!bearer && (bearer === SUPABASE_ANON_KEY || bearer.split('.').length === 3))
      || (!!apikey && (apikey === SUPABASE_ANON_KEY || apikey === SERVICE_ROLE));
    if (!hasAnyKey) {
      return new Response(JSON.stringify({ error: 'unauthorized' }), {
        status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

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
      user_ids, all_users, title, body, data = {}, category, phase,
      skip_push = false, skip_center = false,
      ignore_quiet_hours = false, ignore_daily_cap = false,
      dedupe_window_minutes = 360,
      market_region,
    } = payload || {};

    if (!Array.isArray(payload?.batch) && (!title || !body)) {
      return new Response(JSON.stringify({ error: 'title and body required' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // F-07: only service role (or admin user) may broadcast or push to
    // arbitrary user_ids. Authenticated users may only push to themselves.
    if (!isServiceRole) {
      let callerUid: string | null = null;
      let callerIsAdmin = false;
      try {
        const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
          global: { headers: { Authorization: `Bearer ${bearer}` } },
        });
        const { data: ures } = await userClient.auth.getUser();
        callerUid = ures?.user?.id || null;
        if (callerUid) {
          const { data: roleOk } = await admin.rpc('is_admin', { _user_id: callerUid });
          callerIsAdmin = !!roleOk;
        }
      } catch { /* ignore — handled below */ }

      if (all_users && !callerIsAdmin) {
        return new Response(JSON.stringify({ error: 'admin required for broadcast push' }), {
          status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      if (Array.isArray(user_ids) && user_ids.length > 0 && !callerIsAdmin) {
        const onlySelf = callerUid && user_ids.length === 1 && user_ids[0] === callerUid;
        if (!onlySelf) {
          return new Response(JSON.stringify({ error: 'can only push to self without service role' }), {
            status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
      }
    }


    const { data: pushFlag } = await admin
      .from('feature_flags')
      .select('enabled')
      .eq('key', 'push_notifications_enabled')
      .maybeSingle();
    if (pushFlag?.enabled === false) {
      return new Response(JSON.stringify({ sent: 0, skipped: 'feature_disabled' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const isBroadcast = all_users && category && BROADCAST_CATEGORIES.has(category);

    // ─── Idempotent all-user sends keyed by category + dedupe_key ───
    // A completed alert is never re-sent; a failed/partial one resumes and only
    // delivers to devices without a successful delivery record.
    const testMode = isServiceRole && payload?.test_mode === true;
    const dedupeKeyStr = typeof data?.dedupe_key === 'string' && data.dedupe_key ? data.dedupe_key : null;
    const alertKey = all_users && category && dedupeKeyStr && payload?.dry_run !== true
      ? `${testMode ? 'test:' : ''}${category}:${dedupeKeyStr}` : null;
    let alertAttempt = 1;
    let claimToken: string | null = null;
    if (alertKey) {
      const { data: existing, error: aErr } = await admin.from('push_alerts')
        .select('status').eq('alert_key', alertKey).maybeSingle();
      if (aErr) return jsonResponse({ error: `lookup_failed: push_alerts: ${aErr.message}` }, 500);
      if (!existing && !testMode && await isDuplicateBroadcast(admin, category, phase, dedupeKeyStr, dedupe_window_minutes)) {
        // Sent before delivery tracking existed — keep legacy dedupe.
        return jsonResponse({ sent: 0, skipped: 'dedup' });
      }
      // Atomic claim (insert-or-conditional-update under row lock): exactly one
      // concurrent caller owns the run; others exit without sending.
      claimToken = crypto.randomUUID();
      const { data: cl, error: cErr } = await admin.rpc('push_alert_claim', {
        p_key: alertKey, p_category: category, p_token: claimToken,
        p_max_attempts: MAX_ALERT_ATTEMPTS, p_lease_seconds: ALERT_LEASE_SECONDS,
      });
      if (cErr) return jsonResponse({ error: `push_alert_claim: ${cErr.message}` }, 500);
      const c0 = Array.isArray(cl) ? cl[0] : cl;
      if (!c0?.claimed) return jsonResponse({ sent: 0, skipped: c0?.reason ?? 'not_claimed', alert_key: alertKey, attempts: c0?.attempts ?? null });
      alertAttempt = c0.attempts;
    }

    // ─── Broadcast dedupe: global categories should only publish once per phase/key. ───
    if (category && all_users && !alertKey) {
      const dup = await isDuplicateBroadcast(admin, category, phase, data?.dedupe_key, dedupe_window_minutes);
      if (dup) {
        console.log(`[send-push] DEDUP: ${category}/${data?.dedupe_key || phase || 'all'} already sent recently, skipping.`);
        return new Response(JSON.stringify({ sent: 0, skipped: 'dedup' }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    // ─── All-user sends: database-filtered keyset pages, never "load everyone" ───
    if (all_users) {
      return await sendToAllEligible(admin, {
        projectId, serviceAccount, title, body, data, category, phase,
        skip_push, skip_center, ignore_daily_cap, market_region,
        isBroadcast: !!isBroadcast, dry_run: payload?.dry_run === true,
        simulate_lookup_failure: payload?.dry_run === true && payload?.simulate_lookup_failure === true,
        alertKey, claimToken,
        test: testMode ? {
          pageSize: Math.min(Math.max(Number(payload?.test_page_size) || 100, 10), 500),
          failPage: Number(payload?.test_fail_page) || null,
          transientEvery: Number(payload?.test_transient_every) || 0,
          attempt: alertAttempt,
        } : null,
      });
    }

    if (Array.isArray(payload?.batch)) {
      // Batch of independent personal sends (service role only). Each item runs the
      // exact personal path; one item failing never aborts the others. Exists because
      // the platform rate-limits function-to-function calls (~30 per trace), which
      // silently dropped per-user mover alerts after the 30th call.
      if (!isServiceRole) return jsonResponse({ error: "service role required for batch" }, 403);
      const items = payload.batch as any[];
      if (items.length > MAX_BATCH_ITEMS) return jsonResponse({ error: `batch too large (max ${MAX_BATCH_ITEMS})` }, 400);
      const results: any[] = [];
      for (const it of items) {
        if (!it || it.all_users || !Array.isArray(it.user_ids) || !it.title || !it.body) { results.push({ error: "invalid batch item" }); continue; }
        try {
          const context = { ...it, trackedAlertKey: null, admin, projectId, serviceAccount, isBroadcast: false };
          const res = it.server_track === true && it.category && it.data?.dedupe_key
            ? await trackedPersonalSend(context) : await personalSend(context);
          const j = await res.json();
          results.push(res.ok ? j : { error: j?.error ?? `status ${res.status}` });
        } catch (e) { results.push({ error: String((e as any)?.message || e) }); }
      }
      return jsonResponse({ batch: true, results });
    }

    return await personalSend({ admin, projectId, serviceAccount, user_ids, title, body, data, category, phase,
      skip_push, skip_center, ignore_daily_cap, dedupe_window_minutes, market_region, isBroadcast });
  } catch (err) {
    console.error('[send-push]', err);
    return new Response(JSON.stringify({ error: String((err as any)?.message || err) }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
