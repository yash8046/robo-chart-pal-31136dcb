/**
 * Product analytics tracker.
 *
 * Captures page views with dwell time + arbitrary events into the
 * `analytics_events` table. Batched, throttled, and crash-safe.
 *
 * - Session ID rotates after 30 min of inactivity.
 * - Page view emits when leaving the page so we can record duration.
 * - Events buffered and flushed every 10s (or on hide/unload).
 */
import { Capacitor } from '@capacitor/core';
import { supabase } from '@/integrations/supabase/client';
import { usesLocalIosPreferences } from '@/lib/iosPrivacy';

const SESSION_KEY = 'pa:session';
const SESSION_TTL_MS = 30 * 60 * 1000;
const FLUSH_INTERVAL_MS = 10_000;
const MAX_BUFFER = 50;

type QueuedEvent = {
  session_id: string;
  event_name: string;
  path?: string | null;
  referrer?: string | null;
  duration_ms?: number | null;
  platform?: string | null;
  app_version?: string | null;
  properties?: Record<string, unknown>;
  occurred_at: string;
};

let buffer: QueuedEvent[] = [];
let flushTimer: number | null = null;
let started = false;

function getPlatform(): string {
  try {
    if (Capacitor.isNativePlatform?.()) return Capacitor.getPlatform();
  } catch {}
  return 'web';
}
function getAppVersion(): string {
  try { return (import.meta as any).env?.VITE_APP_VERSION || 'dev'; } catch { return 'dev'; }
}

function readSession(): { id: string; ts: number } {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.id && Date.now() - (parsed.ts || 0) < SESSION_TTL_MS) {
        return parsed;
      }
    }
  } catch {}
  const fresh = { id: crypto.randomUUID(), ts: Date.now() };
  try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(fresh)); } catch {}
  return fresh;
}
function touchSession() {
  try {
    const s = readSession();
    s.ts = Date.now();
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
  } catch {}
}

async function flush() {
  if (usesLocalIosPreferences()) { buffer = []; return; }
  if (!buffer.length) return;
  const items = buffer.splice(0, buffer.length);
  try {
    // Local session read: no auth request per flush. Only signed-in users may
    // insert, so guest events are dropped instead of failing with a 401.
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;
    const payload = items.map((e) => ({ ...e, user_id: session.user.id }));
    await (supabase as any).from('analytics_events').insert(payload);
  } catch {
    // If insert fails, drop silently to avoid runaway buffer.
  }
}

function scheduleFlush() {
  if (flushTimer != null) return;
  flushTimer = window.setTimeout(() => {
    flushTimer = null;
    void flush();
  }, FLUSH_INTERVAL_MS);
}

export function trackEvent(name: string, properties: Record<string, unknown> = {}, durationMs?: number) {
  if (usesLocalIosPreferences()) return;
  try {
    const session = readSession();
    touchSession();
    buffer.push({
      session_id: session.id,
      event_name: name,
      path: window.location.hash?.replace(/^#/, '') || window.location.pathname,
      referrer: document.referrer || null,
      duration_ms: typeof durationMs === 'number' ? Math.max(0, Math.round(durationMs)) : null,
      platform: getPlatform(),
      app_version: getAppVersion(),
      properties,
      occurred_at: new Date().toISOString(),
    });
    if (buffer.length >= MAX_BUFFER) void flush();
    else scheduleFlush();
  } catch {}
}

let currentPath: string | null = null;
let pathEnteredAt = 0;

export function trackPageView(path: string) {
  if (usesLocalIosPreferences()) return;
  const now = Date.now();
  if (currentPath && currentPath !== path) {
    trackEvent('page_view', { path: currentPath }, now - pathEnteredAt);
  }
  if (currentPath !== path) {
    currentPath = path;
    pathEnteredAt = now;
  }
}

/** Initialize global listeners. Idempotent. */
export function initProductAnalytics() {
  if (usesLocalIosPreferences()) return;
  if (started) return;
  started = true;
  readSession(); // ensure session row

  const onHidden = () => {
    if (currentPath) {
      trackEvent('page_view', { path: currentPath }, Date.now() - pathEnteredAt);
      pathEnteredAt = Date.now();
    }
    void flush();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') onHidden();
  });
  window.addEventListener('pagehide', onHidden);
  window.addEventListener('beforeunload', onHidden);
}
