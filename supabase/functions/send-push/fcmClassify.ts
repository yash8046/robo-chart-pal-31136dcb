// FCM v1 response classification.
//  ok            2xx
//  invalid_token 404/410, UNREGISTERED, invalid registration token, SENDER_ID_MISMATCH → device removed, never retried
//  transient     network (0), 429 rate limit, 5xx provider unavailable → bounded retry
//  permanent     other 4xx except 401/403 auth (e.g. INVALID_ARGUMENT payload) → not retried for this alert
//  unknown       401/403 auth/config and anything else → bounded retry (could be our credentials)
export function classifyFcm(r: { ok: boolean; status: number; body: string }): 'ok' | 'invalid_token' | 'transient' | 'permanent' | 'unknown' {
  if (r.ok) return 'ok';
  const b = r.body || '';
  if (r.status === 404 || r.status === 410 || /UNREGISTERED|registration-token-not-registered|SENDER_ID_MISMATCH/i.test(b) ||
      (r.status === 400 && /valid FCM registration token|Invalid registration token|"token"/i.test(b))) return 'invalid_token';
  if (r.status === 0 || r.status === 429 || r.status >= 500) return 'transient';
  if (r.status === 401 || r.status === 403) return 'unknown';
  if (r.status >= 400 && r.status < 500) return 'permanent';
  return 'unknown';
}

