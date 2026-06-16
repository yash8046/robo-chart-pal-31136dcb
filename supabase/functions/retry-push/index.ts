// Retry sweep for transient FCM push failures (F-17).
// Drains public.pending_push_notifications, re-fires each entry against the
// original device token, marks stale tokens for deletion, applies exponential
// backoff, and gives up after `max_attempts`.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-app-version, x-app-build, x-app-platform, x-app-env",
};

const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";
let cachedToken: { token: string; expiresAt: number } | null = null;

async function getAccessToken(serviceAccount: any): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token;
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claim = {
    iss: serviceAccount.client_email, scope: FCM_SCOPE,
    aud: "https://oauth2.googleapis.com/token",
    iat: now, exp: now + 3600,
  };
  const enc = (o: object) => btoa(JSON.stringify(o)).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const unsigned = `${enc(header)}.${enc(claim)}`;
  const pem = (serviceAccount.private_key as string)
    .replace(/-----BEGIN PRIVATE KEY-----/, "").replace(/-----END PRIVATE KEY-----/, "").replace(/\s/g, "");
  const keyDer = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", keyDer, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sigBuf = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const sig = btoa(String.fromCharCode(...new Uint8Array(sigBuf))).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
  const jwt = `${unsigned}.${sig}`;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
  });
  if (!r.ok) throw new Error(`OAuth token failed: ${await r.text()}`);
  const j = await r.json();
  cachedToken = { token: j.access_token, expiresAt: Date.now() + (j.expires_in - 60) * 1000 };
  return cachedToken.token;
}

async function sendFcm(projectId: string, accessToken: string, token: string, title: string, body: string, data: Record<string, string>) {
  const url = `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`;
  const msg = { message: { token, notification: { title, body }, data,
    android: { priority: "HIGH", notification: { sound: "default" } },
    webpush: { headers: { Urgency: "high" } } } };
  try {
    const r = await fetch(url, { method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(msg) });
    return { ok: r.ok, status: r.status, body: await r.text() };
  } catch (e) {
    return { ok: false, status: 0, body: String((e as any)?.message || e) };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const SERVICE_ACCOUNT_RAW = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
    if (!SERVICE_ACCOUNT_RAW) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON not set");
    let saText = SERVICE_ACCOUNT_RAW.trim();
    if (!saText.startsWith("{")) saText = atob(saText);
    const serviceAccount = JSON.parse(saText);
    const projectId = serviceAccount.project_id;

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    const { data: due } = await admin
      .from("pending_push_notifications")
      .select("id, token_id, title, body, data, attempts, max_attempts")
      .lte("next_retry_at", new Date().toISOString())
      .lt("attempts", 10) // NEW-06: loose upper bound; per-row max_attempts enforced in code below
      .order("next_retry_at", { ascending: true })
      .limit(200);

    if (!due?.length) {
      return new Response(JSON.stringify({ retried: 0 }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const tokenIds = Array.from(new Set(due.map((r: any) => r.token_id)));
    const { data: tokens } = await admin
      .from("device_tokens")
      .select("id, token")
      .in("id", tokenIds);
    const tokenMap = new Map<string, string>((tokens || []).map((t: any) => [t.id, t.token]));

    const accessToken = await getAccessToken(serviceAccount);

    let success = 0, gaveUp = 0, requeued = 0;
    const staleTokenIds: string[] = [];
    const toDelete: string[] = [];
    const toUpdate: { id: string; attempts: number; next_retry_at: string; last_error: string }[] = [];

    for (const row of due as any[]) {
      const token = tokenMap.get(row.token_id);
      if (!token) {
        toDelete.push(row.id);
        continue;
      }
      const r = await sendFcm(projectId, accessToken, token, row.title, row.body, row.data || {});
      if (r.ok) {
        toDelete.push(row.id);
        success++;
      } else if (r.status === 404 || r.status === 410 || /UNREGISTERED|INVALID_ARGUMENT/.test(r.body)) {
        staleTokenIds.push(row.token_id);
        toDelete.push(row.id);
        gaveUp++;
      } else {
        const nextAttempts = (row.attempts || 0) + 1;
        if (nextAttempts >= (row.max_attempts || 3)) {
          toDelete.push(row.id);
          gaveUp++;
        } else {
          // Exponential backoff: 1m, 5m, 25m
          const delayMs = Math.min(25 * 60_000, 60_000 * Math.pow(5, nextAttempts - 1));
          toUpdate.push({
            id: row.id,
            attempts: nextAttempts,
            next_retry_at: new Date(Date.now() + delayMs).toISOString(),
            last_error: `${r.status}: ${r.body?.slice(0, 200) || ""}`,
          });
          requeued++;
        }
      }
    }

    if (toDelete.length) await admin.from("pending_push_notifications").delete().in("id", toDelete);
    if (staleTokenIds.length) await admin.from("device_tokens").delete().in("id", Array.from(new Set(staleTokenIds)));
    for (const u of toUpdate) {
      await admin.from("pending_push_notifications")
        .update({ attempts: u.attempts, next_retry_at: u.next_retry_at, last_error: u.last_error })
        .eq("id", u.id);
    }

    console.log(`[retry-push] due=${due.length} success=${success} requeued=${requeued} gave_up=${gaveUp} stale_tokens=${staleTokenIds.length}`);
    return new Response(JSON.stringify({ retried: due.length, success, requeued, gave_up: gaveUp }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("[retry-push]", err);
    return new Response(JSON.stringify({ error: String((err as any)?.message || err) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
