# Phase A — Billing & Entitlement Forensic Audit

Scope: Google Play (Android) + Razorpay (web) subscriptions, top-ups, credits, entitlements, cross-device.
Output only — **no production code was changed in this phase.**

---

## 1. Data model (source of truth)

| Table | Role | Notes |
|---|---|---|
| `user_subscriptions` | Per-user *current* plan + credit counters (`plan`, `monthly_credits`, `daily_credits`, `bonus_credits`, `billing_cycle_start/end`, `razorpay_subscription_id`, `razorpay_subscription_status`, `subscription_cancel_at_cycle_end`, `platform`, `environment`, `is_test`) | Guarded by trigger `protect_subscription_sensitive_fields` — client cannot mutate plan/credits directly |
| `user_entitlements` | Lifecycle of the *purchase* (`plan`, `status ∈ {active, grace, trial, expired, revoked}`, `current_period_start/end`, `source`, `product_id`, `purchase_token`, `trial_ends_at`, `last_credit_allocation_period`) | Independent of `user_subscriptions`; both must agree |
| `google_play_purchases` | Raw GP transactions keyed by unique `purchase_token`; `purchase_state`, `acknowledged`, `consumed`, `finalized_at`, `order_id`, `quantity` | Advisory-locked in `process_google_play_payment` |
| `purchases` | Unified cross-provider history (`provider`, `purchase_token`, `status`) | Written alongside GP + Razorpay flows |
| `credit_ledger` | Immutable grant/consume log with **UNIQUE(`user_id`, `idempotency_key`)** | The real idempotency boundary |
| `user_credit_balances` | Denormalized totals: `daily_credits`, `monthly_credits`, `topup_credits`, `bonus_credits` | Row-locked via `FOR UPDATE` inside `grant_credits` |
| `credit_reconciliation_failures` | Records ledger-vs-balance drift for retry | Exists but no retry cron discovered |
| `purchase_fraud_log` | Fraud/duplicate signals | Populated inside `verifyAndProcessGooglePlayPurchase` |
| `product_inr_price` | Authoritative INR per product (added recently) | Fixes the ₹0 misclassification bug |
| `plan_prices` / `country_pricing_map` | Regional display pricing | Charge in razorpay-create-order overrides to IN row |

Access to `cron` schema is denied from the runtime psql role, so scheduled jobs were inferred from function names and migration history, not enumerated.

---

## 2. End-to-end flows

### 2A. Google Play — new purchase / renewal
`billing plugin → verify-google-play-purchase → verifyAndProcessGooglePlayPurchase (_shared) → process_google_play_payment (RPC)`

1. Client posts `{ productId, purchaseToken, orderId, productType }`.
2. Shared verifier calls Google `subscriptionsv2.get` or `products.get`, extracts state, `expiryTime`, base plan / offer tag, unit price.
3. RPC executes atomically under `pg_advisory_xact_lock('google_play_payment:' || _purchase_token)`:
   - upserts `google_play_purchases`
   - upserts `purchases` (unified)
   - upserts `user_subscriptions` (plan, cycle end, monthly/daily allowances)
   - upserts `user_entitlements` (source=`google_play`, status=`active`/`trial`)
   - calls `grant_credits` with `_reference_id = purchase_token[:period_index]` (idempotent per cycle)
4. Client calls `finalize_google_play_purchase` after acknowledge/consume.

### 2B. Google Play — RTDN
`payment-webhook (Pub/Sub push) → decode → same RPC for RENEWED, otherwise status-only update`

- `RENEWED (2)`: re-invokes `process_google_play_payment` with a new `_credit_reference_id = purchase_token + ':' + period_start` so ledger unique key differs per period.
- `EXPIRED (13)`, `CANCELED (3)`, `ON_HOLD (5)`, `PAUSED (6)`: updates `user_entitlements.status`; **does not** touch `user_subscriptions.plan` — downgrade happens lazily via `sync_expired_google_play_entitlement`.

### 2C. Razorpay — checkout
`razorpay-create-order` (top-ups + one-shot) **or** `razorpay-create-subscription` (recurring) → Checkout widget → `razorpay-verify-payment` (client-triggered) → **and independently** `razorpay-webhook` (server).

- `create-subscription` immediately writes `razorpay_subscription_id` on `user_subscriptions` so the webhook can resolve the user later.
- Charge is always taken in INR (India-only Razorpay account); regional pricing table is used for audit only.
- `razorpay-webhook` verifies HMAC (`x-razorpay-signature` vs `RAZORPAY_WEBHOOK_SECRET`) using constant-time compare, then on `subscription.charged` reuses `process_google_play_payment` with `_credit_reference_id = payment.id`.

### 2D. Expiry / downgrade
`sync_expired_google_play_entitlement(_user_id)` is called client-side from `useSubscription` on mount + focus. If `user_entitlements.status ∈ {active,grace}` and `current_period_end <= now`, it flips entitlement to `expired` and downgrades `user_subscriptions` to `starter` (zeroing monthly/daily allowances). No server cron proven for this — relies on the app being opened.

---

## 3. Correctness findings

### 3.1 Confirmed strengths
- **Idempotency is enforced at the ledger level**, not just the webhook: `credit_ledger UNIQUE(user_id, idempotency_key)` + `grant_credits` uses `pg_advisory_xact_lock(hashtext(user_id || ':' || reference_id))`. Duplicate webhook deliveries and client retries cannot double-credit.
- **Purchase-level race protection**: `process_google_play_payment` takes `pg_advisory_xact_lock` on the purchase token, so a webhook and a client verify racing on the same token serialize.
- **Signature verification**: Razorpay webhook uses `crypto.subtle` HMAC-SHA256 + `timingSafeEqual`. Google RTDN is decoded from Pub/Sub push (implicit auth via Google's push subscription).
- **Client trust boundary**: `protect_subscription_sensitive_fields` trigger blocks non-admin clients from mutating `plan` / `*_credits` / `billing_cycle_*` on `user_subscriptions`. Only `service_role` (edge functions) and `credits.grant` permission bypass it.
- **Pricing accuracy fixed**: `product_inr_price` + patched `process_google_play_payment` now record true INR (fixed the ₹0 V2 bug).
- **Retry loop exists** for pending GP verifications: `retry-pending-purchases` picks `pending_verification` / `credited_pending_verification` rows and re-verifies, guarded by `x-retry-secret` and aborts on Google config errors to avoid 504.
- **Ban gate**: every checkout entry point (`razorpay-create-order`, `razorpay-create-subscription`, `razorpay-cancel-subscription`) calls `is_user_banned` before proceeding.

### 3.2 Gaps and risks (ranked by blast radius)

**P0 — Silent revenue loss / stuck entitlements**

1. **Downgrade depends on the user opening the app.** `sync_expired_google_play_entitlement` is only invoked from `useSubscription.ts` on mount/refresh. A user who cancels and never opens the app keeps `user_subscriptions.plan = 'pro'` (and monthly credits) forever from the platform's point of view. No server-side cron was found calling this per user.
2. **Grace period is unmodeled.** GP RTDN `ON_HOLD (5)` / `IN_GRACE_PERIOD (6)` update `user_entitlements.status` but neither Razorpay nor GP paths ever set `status='grace'` with an extended `current_period_end`. The lazy expiry check treats grace identically to active until `current_period_end` passes, then hard-drops to `starter` — no email nudge, no retry window recorded.
3. **Razorpay renewal ledger key can collide across dunning retries.** `subscription.charged` uses `_credit_reference_id = payment.id` for the ledger. That's unique per payment attempt, which is good — but the *same* period can theoretically be credited twice if two `subscription.charged` events fire for the same billing cycle with distinct payment ids (Razorpay retry after failure/refund). Compare with the GP renewal path, which keys on `purchaseToken:periodStart`. Recommend keying Razorpay on `subscription.id + ':' + current_start` to make same-cycle idempotent.
4. **No reconciliation cron for `credit_reconciliation_failures`.** Table exists to record drift between ledger sum and `user_credit_balances`, but no scheduled function was found to drain it. Drift accumulates silently.

**P1 — Correctness edge cases**

5. **`razorpay-webhook` cannot resolve user for pre-`create-subscription` events.** If Razorpay fires `subscription.activated` before the client-triggered `create-subscription` write commits, the fallback is `subscription.notes.user_id`. If a webhook precedes both, it returns 202. No dead-letter/replay queue — Razorpay will retry, but nothing tracks unresolved events.
6. **`sync_expired_google_play_entitlement` name is misleading.** It runs regardless of provider (also downgrades Razorpay users on cycle end). Fine functionally, but hides the fact that Razorpay's `subscription.cancelled` / `completed` events only update `razorpay_subscription_status` — they don't set `user_entitlements.status='cancelled'`, so entitlement remains `active` until period end. That's the intended UX ("keep access until paid period ends") but there's no explicit test.
7. **`razorpay-cancel-subscription` optimistically writes `subscription_cancel_at_cycle_end=true` even if `subscription_cancel_at_cycle_end=false` was requested.** Reading the code: `body?.cancelAtCycleEnd !== false` defaults to true; then it writes back `cancelAtCycleEnd`, which for the immediate-cancel path (`false`) skips scheduling but also leaves the flag consistent — but immediate cancels do not proactively downgrade or refund. Users who "cancel now" keep the plan until entitlement expiry check catches up.
8. **Client-visible `useSubscription` reads `billing_cycle_end` from `user_subscriptions` for premium gating, but `billingService.hasPremium` also inspects `user_entitlements.current_period_end`.** These are two sources of truth. If the sync RPC hasn't run this session, the two can disagree by up to one open.
9. **Trial handling in `grant_credits` treats plan `'trial'` as unknown** (falls through to `_monthly_cap := 0`), so a first-time monthly grant during a Play trial would silently cap to 0 monthly credits. `user_entitlements.status='trial'` is respected for plan lookup but not for cap resolution. Needs an explicit trial → underlying plan mapping.

**P2 — Observability / operational**

10. **No structured event log for `payment-webhook` decisions** (which RTDN code, whether it granted, whether it was a no-op). Only `console.log`. Post-incident forensics rely on Supabase function logs (limited retention).
11. **`retry-pending-purchases`** relies on `RETRY_PENDING_PURCHASES_SECRET`; no rate/backoff metadata on the row itself. Rows stuck in `pending_verification` are picked on every run.
12. **`razorpay-verify-payment`** exists as a client-triggered fallback grant path. When it grants before the webhook arrives, it must use the same `_credit_reference_id` as the webhook to be idempotent. This should be re-verified as part of Phase B.

### 3.3 Security & data hygiene

- `grant_credits` and `process_google_play_payment` reject non–service_role callers correctly.
- All checkout endpoints authenticate via `supabase.auth.getUser(token)` + `is_user_banned` gate.
- No secret material is logged or returned in responses. HMAC/verify errors return generic messages.
- RLS: `user_subscriptions`, `user_entitlements`, `credit_ledger`, `user_credit_balances`, `purchases`, `google_play_purchases` all have policies (per project index).
- `protect_subscription_sensitive_fields` trigger + `credits.grant` permission fence off privilege escalation from a compromised client.
- One notable trust footprint: `finalize_google_play_purchase` accepts `authenticated` callers and only checks `user_id` matches `auth.uid()`. Safe today because it only flips `consumed`/`acknowledged`/`finalized_at`.

### 3.4 Cross-device / restore

- Restore path is implicit — `useSubscription` re-reads `user_subscriptions` on every sign-in and calls `sync_expired_google_play_entitlement`. There is no explicit "restore purchases" button that re-invokes `verifyAndProcessGooglePlayPurchase` for all `purchaseToken`s the Play Store still owns for this account. If the local `user_subscriptions` row is missing/incorrect on a new device (unlikely because it's user-scoped in DB), the user has no manual recovery lever.

---

## 4. Recommended Phase B → E (proposed, awaiting your approval)

- **Phase B — Idempotency & Ledger hardening (P0 #3, P1 #9).** Switch Razorpay renewal reference id to `${subscription.id}:${current_start}`. Add explicit trial→underlying plan mapping in `grant_credits`. Add a defensive unique index on `(user_id, source, reference_id)` in `credit_ledger` if not already present.
- **Phase C — Reconciliation cron (P0 #4).** Nightly job that scans `credit_reconciliation_failures` + does a lightweight ledger-sum vs balance check for recently active users; auto-heals or opens a ticket.
- **Phase D — RTDN / webhook robustness (P0 #1,#2 + P1 #5).** Server cron that runs `sync_expired_google_play_entitlement` for all users whose entitlement `current_period_end < now()` and status still `active`. Persist unresolved Razorpay webhook events for retry.
- **Phase E — Restore purchases & cross-device parity.** Explicit "Restore purchases" action that iterates GP purchase history and calls the verifier; parity check with `user_entitlements` on sign-in.

Report ends here — no code changes made. Confirm which phase to start next.
