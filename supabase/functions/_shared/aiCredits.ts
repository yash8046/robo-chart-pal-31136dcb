// Server-authoritative credit helpers for AI endpoints.
//
// Pattern: pre-check balance → execute AI → on success only, consume credits
// via grant_credits_v2 / consume_credits_v2 with a deterministic idempotency
// key (so retries / network blips never double-charge).

import { adminClient } from "./edgeGuard.ts";

export interface PrecheckResult {
  ok: boolean;
  total: number;
  balance?: {
    daily?: number;
    monthly?: number;
    bonus?: number;
    topup?: number;
    total?: number;
  };
}

function activeBonus(b: any): number {
  if (!b?.bonus_credits) return 0;
  if (!b?.bonus_expires_at) return b.bonus_credits ?? 0;
  return new Date(b.bonus_expires_at) > new Date() ? b.bonus_credits ?? 0 : 0;
}

function totalOf(b: any): number {
  return (b?.daily_credits ?? 0) + (b?.monthly_credits ?? 0) + (b?.topup_credits ?? 0) + activeBonus(b);
}

/**
 * Cheap read-only balance check. Does NOT deduct.
 * Ensures balance row exists.
 */
export async function precheckBalance(userId: string, required: number): Promise<PrecheckResult> {
  const admin = adminClient();
  await admin.rpc("ensure_credit_balance", { _user_id: userId });
  const { data: b } = await admin
    .from("user_credit_balances")
    .select("*")
    .eq("user_id", userId)
    .single();
  const total = totalOf(b);
  return {
    ok: total >= required,
    total,
    balance: {
      daily: (b as any)?.daily_credits ?? 0,
      monthly: (b as any)?.monthly_credits ?? 0,
      topup: (b as any)?.topup_credits ?? 0,
      bonus: activeBonus(b),
      total,
    },
  };
}

export interface ConsumeResult {
  ok: boolean;
  total: number;
  replayed?: boolean;
  error?: string;
  raw?: any;
}

/**
 * Idempotent post-success consume. Requires an `idempotencyKey` so retries
 * never double-charge. Uses consume_credits_v2 (ledger-backed).
 */
export async function consumeAfterSuccess(
  userId: string,
  amount: number,
  source: string,
  idempotencyKey: string,
  metadata: Record<string, unknown> = {},
): Promise<ConsumeResult> {
  if (amount <= 0) return { ok: true, total: 0 };
  try {
    const admin = adminClient();
    const { data, error } = await admin.rpc("consume_credits_v2", {
      _user_id: userId,
      _amount: Math.floor(amount),
      _source: source,
      _reference_id: idempotencyKey,
      _idempotency_key: idempotencyKey,
      _metadata: metadata,
    });
    if (error) {
      console.error("[consumeAfterSuccess] rpc error:", error.message);
      return { ok: false, total: 0, error: error.message };
    }
    if ((data as any)?.error) {
      return { ok: false, total: (data as any)?.balance?.total ?? 0, error: (data as any).error, raw: data };
    }
    // Best-effort legacy sync
    admin.rpc("sync_legacy_credit_balance", { _user_id: userId }).then(() => {});
    const d = data as any;
    const total =
      d?.balance?.total ??
      d?.balance_after?.total ??
      0;
    return { ok: true, total, replayed: !!d?.replayed, raw: d };
  } catch (e) {
    console.error("[consumeAfterSuccess] threw:", e);
    return { ok: false, total: 0, error: e instanceof Error ? e.message : "unknown" };
  }
}

/**
 * Deterministic idempotency keys for AI operations. Ties the consume to a
 * single request_id so AI retries never double-charge.
 */
export function aiIdempotencyKey(scope: string, userId: string, requestId: string): string {
  return `ai:${scope}:${userId}:${requestId}`;
}
