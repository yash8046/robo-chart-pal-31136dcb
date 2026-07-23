// _shared/notifications/notifications.ts
// Thin wrapper that invokes the canonical `send-push` edge function.
// Notification-cron services adopt this so they never build a raw fetch
// against FCM directly and category persistence stays consistent.
//
// Existing helpers (notificationCopy.ts, notify-payment.ts) remain the
// source of truth for message copy + payment-specific flows.

import { serviceClient } from "../db/db.ts";

const FN_URL = `${Deno.env.get("SUPABASE_URL")}/functions/v1/send-push`;

export type NotificationCategory =
  | "market_movers"
  | "crypto_movers"
  | "watchlist"
  | "portfolio"
  | "market_sessions"
  | "milestones"
  | "plan_expiry"
  | "education"
  | "payments"
  | "system";

export interface PushPayload {
  userId?: string;         // single-user push
  userIds?: string[];      // batch push
  title: string;
  body: string;
  category: NotificationCategory;
  data?: Record<string, string>;
  deepLink?: string;       // convenience: written into data.deep_link
  dryRun?: boolean;
}

export interface PushResult {
  sent: number;
  skipped: number;
  failed: number;
}

/**
 * Invoke send-push with the service-role key. Returns the parsed result or
 * throws on transport failure. Individual delivery errors are counted in
 * `failed`, not thrown.
 */
export async function sendPush(payload: PushPayload): Promise<PushResult> {
  const body: Record<string, unknown> = { ...payload };
  if (payload.deepLink) {
    body.data = { ...(payload.data ?? {}), deep_link: payload.deepLink };
    delete (body as { deepLink?: string }).deepLink;
  }
  const res = await fetch(FN_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`,
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`send-push ${res.status}: ${text.slice(0, 200)}`);
  try { return JSON.parse(text) as PushResult; }
  catch { return { sent: 0, skipped: 0, failed: 0 }; }
}

/**
 * Look up which users have a given category enabled. Used by notify-cron
 * routers to filter recipient batches BEFORE calling sendPush.
 */
export async function usersOptedIn(category: NotificationCategory): Promise<string[]> {
  const column = categoryToColumn(category);
  if (!column) return [];
  const { data, error } = await serviceClient()
    .from("notification_preferences")
    .select("user_id")
    .eq(column, true);
  if (error || !data) return [];
  return data.map((r) => r.user_id as string);
}

function categoryToColumn(cat: NotificationCategory): string | null {
  switch (cat) {
    case "market_movers":   return "market_movers_enabled";
    case "crypto_movers":   return "crypto_movers_enabled";
    case "watchlist":       return "watchlist_alerts_enabled";
    case "portfolio":       return "portfolio_alerts_enabled";
    case "market_sessions": return "market_sessions_enabled";
    case "milestones":      return "milestones_enabled";
    case "plan_expiry":     return "plan_expiry_enabled";
    case "education":       return "education_enabled";
    case "payments":        return "payments_enabled";
    case "system":          return null; // system messages ignore prefs
  }
}
