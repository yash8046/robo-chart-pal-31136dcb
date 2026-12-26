# Payments

How subscriptions and credit packs work on Google Play, the App Store and the website. Endpoint details are in [API_DOCUMENTATION.md](API_DOCUMENTATION.md#payments), test results and open points in [PAYMENT_AUDIT.md](PAYMENT_AUDIT.md).

- [Principles](#principles) · [Products](#products) · [Where a plan is stored](#where-a-plan-is-stored)
- [Google Play](#google-play) · [App Store](#app-store) · [Website (Razorpay)](#website-razorpay)
- [Life of a subscription](#life-of-a-subscription) · [Refunds](#refunds) · [Cancelling](#cancelling) · [Restoring](#restoring)
- [Several stores, one account](#several-stores-one-account) · [Setup outside the code](#setup-outside-the-code) · [Testing](#testing) · [When something is wrong](#when-something-is-wrong)

## Principles

1. **The store decides, not the app.** The server asks Google, Apple or Razorpay what was bought and gives exactly that. Product, amount, quantity and price sent by the app are only hints for finding the purchase.
2. **One purchase, one grant.** Each purchase or billing period has one key in the database. Checkout, webhook and hourly check use the same key, so whichever comes first grants and the others find it done.
3. **Not sure means not granted, and not lost.** If a store cannot be reached, the purchase is stored as waiting and tried again.
4. **A webhook is a hint.** The current state is always read from the store again.
5. **Native apps use the store's own billing,** the website uses Razorpay. Do not link to website payment from the native apps.

## Products

| Product | Gives | Android | iOS | Website |
|---|---|---|---|---|
| `algo_99` | Basic, monthly | ✔ | ✔ | ₹99 |
| `algo_299` | Pro, monthly | ✔ | ✔ | ₹299 |
| `algo_499` | Elite, monthly | ✔ | ✔ | ₹499 |
| `base_yearly` / `algo_99_yearly` | Basic, yearly | first | first | second, ₹999 |
| `pro_yearly` / `algo_299_yearly` | Pro, yearly | first | first | second, ₹2,999 |
| `elite_yearly` / `algo_499_yearly` | Elite, yearly | first | first | second, ₹4,999 |
| `credits_25`, `credits_60`, `credits_150` | 25, 60, 150 credits | ✔ | ✔ | ₹49, ₹99, ₹199 |

- Store prices are set in Play Console and App Store Connect. Website prices are set in `_shared/payments/razorpayPolicy.ts` and must match the Razorpay plans.
- `plan_prices` and `country_pricing_map` (Admin → Pricing) change only the price that is **shown** where a store does not supply one.
- Plan names and credits: [AGENTS.md](../AGENTS.md#business-rules). Yearly plans refill credits every month.

## Where a plan is stored

| Table | Role |
|---|---|
| `user_entitlements` | What the user may use, with `source`, `status` and period end. Decides on the server |
| `user_subscriptions` | Same plan for the app, billing period, monthly credits, Razorpay ids |
| `user_credit_balances`, `credit_ledger` | Credits and their history |
| `purchases` | One row per paid purchase, for all stores. `amount` is the number of credits |
| `google_play_purchases` | Google tokens and, with the prefix `razorpay:`, website periods |
| `apple_purchases`, `apple_subscriptions` | Apple transactions and subscriptions |
| `google_play_renewal_revenue` | Renewal income per Google order |
| `billing_provider_events` | Inbox for Razorpay events |
| `orphan_play_purchases` | Google purchases without a known user |

`process_google_play_payment` (Google and website) and `process_apple_payment` (Apple) are the only functions that give a plan or a pack.

## Google Play

```mermaid
sequenceDiagram
  participant App as Android app
  participant Play as Google Play
  participant V as verify-payment
  participant DB
  App->>Play: buy, with the account id attached
  Play-->>App: purchase token
  App->>V: token, product
  V->>Play: read purchase
  alt confirmed
    V->>DB: process_google_play_payment
    V->>Play: acknowledge
    V-->>App: success
    App->>Play: consume a credit pack
  else payment pending or Google unreachable
    V->>DB: store as waiting, grant nothing
    V-->>App: 202, will be tried again
  else rejected
    V-->>App: 400, final
  end
```

| Part | File |
|---|---|
| Native plugin | `android/app/src/main/java/com/algo/insight/BillingPlugin.java` |
| App | `src/lib/billingService.ts`, `src/pages/CreditsPage.tsx` |
| Rules | `_shared/payments/googlePlayPolicy.ts` |
| Verification | `_shared/google-play-payments.ts`, function `verify-payment` |
| Consumption record | function `finalize-google-play-purchase` |
| Notifications | function `payment-webhook`, `_shared/auth/googleOidc.ts` |
| Checks | `retry-pending-purchases` (15 min), `reconcile-play-subscriptions` (hourly) |
| Refunds | `_shared/payments/googlePlayRefunds.ts` |

- **Owner:** the app attaches the account id to the purchase. If it names another existing account, that account is credited and not the caller.
- **Acknowledging:** Google refunds a purchase that is not acknowledged within three days. The server acknowledges after granting, also when the app is never opened again.
- **App closed too early:** the app keeps a queue on the device and also asks Google for open purchases at the next start (`recoverPendingPurchases`).
- **Notifications** must be signed by Google for our audience and service account, or carry the shared header token. A temporary failure answers `503`, so Pub/Sub sends it again.
- **Hourly check:** subscriptions near or just past their end, soft states (grace, hold, paused, cancelled), entitlements past their end, and refunds of the last 7 days.
- **Unknown buyer:** stored in `orphan_play_purchases` and given to the owner once they verify the token.

## App Store

```mermaid
sequenceDiagram
  participant App as iOS app
  participant SK as StoreKit 2
  participant V as verify-apple-purchase
  participant A as App Store Server API
  participant DB
  App->>SK: buy, with appAccountToken
  SK-->>App: transaction id
  App->>V: transaction id
  V->>A: read transaction
  A-->>V: signed transaction
  V->>V: check signature, certificate chain, bundle id
  V->>DB: process_apple_payment
  V-->>App: success, then finish the transaction
```

| Part | File |
|---|---|
| Native plugin | `ios/App/App/AppleBillingPlugin.swift` |
| App | `src/lib/appleBillingService.ts` |
| Rules | `_shared/payments/applePolicy.ts` |
| Verification | `_shared/apple-payments.ts`, function `verify-apple-purchase` |
| Notifications | function `apple-notifications` (version 2) |
| Check | `reconcile-apple-subscriptions`, hourly after migration `20261223100000` |

- The signature chain is pinned to Apple Root CA G3.
- Credit goes to the account in the signed `appAccountToken`.
- A transaction is finished only after the server has answered; open ones are sent again at the next start.
- **Sandbox purchases give real access.** App Review buys in the sandbox and rejects an app that does not deliver. They are marked `is_test` and left out of revenue.
- A reversed refund of a credit pack is only written to the log; correct the credits by hand in Admin → Users.

| Notification | Action |
|---|---|
| SUBSCRIBED, DID_RENEW, OFFER_REDEEMED, ONE_TIME_CHARGE, upgrade | Grant the transaction |
| REFUND, REVOKE | End the subscription period, or take the pack back |
| REFUND_REVERSED | Give the period back |
| EXPIRED, DID_FAIL_TO_RENEW, GRACE_PERIOD_EXPIRED, renewal status changed, RENEWAL_EXTENDED | Read the current state from Apple |

## Website (Razorpay)

**Credit packs** are Razorpay orders, **plans** are Razorpay subscriptions.

```mermaid
sequenceDiagram
  participant W as Website
  participant C as razorpay-create-*
  participant R as Razorpay
  participant V as razorpay-verify-payment
  participant H as razorpay-webhook
  participant DB
  W->>C: product
  C->>R: create order or subscription, with our price, user and product
  C-->>W: id for the checkout
  W->>R: customer pays
  R-->>W: payment id, signature
  W->>V: ids and signature
  V->>V: check signature
  V->>R: read order, payment or subscription
  V->>DB: grant once
  R->>H: event (also when the tab was closed)
  H->>DB: store, then process with the same key
```

| Part | File |
|---|---|
| App | `src/lib/razorpayService.ts`, `src/pages/CreditsPage.tsx`, `src/hooks/useSubscription.ts` |
| Rules | `_shared/payments/razorpayPolicy.ts` |
| Client for Razorpay, request guard | `_shared/payments/razorpay.ts`, `razorpayHttp.ts` |
| One processor for all sources | `_shared/payments/razorpayProcessor.ts` |
| Inbox | `_shared/payments/eventInbox.ts`, `process-billing-events` (5 min) |
| Check | `reconcile-razorpay-subscriptions` (hourly) |

- What the customer receives comes from the notes our server wrote into the order and from the plan id, checked against amount, currency and status.
- A subscription counts as paid only when it is `active` or `completed` **and** has at least one charged cycle. `authenticated` is only a saved payment method.
- Starting a checkout does not replace a running subscription. After a change of plan has been paid, the old subscription is cancelled at Razorpay.
- An event is answered with `200` once it is stored. If processing fails it is repeated with pauses from 1 minute to 24 hours, at most 12 times, then marked `failed_permanent`.
- A paid event for a plan id that is not configured is never dropped. It keeps being repeated and is processed after the plan id is added.
- Only a **full** refund takes something back. A partial refund is treated as goodwill.

## Life of a subscription

| State | Access | Google | Apple | Razorpay |
|---|---|---|---|---|
| Active | Yes | ACTIVE | 1 | active and charged |
| Grace period | Yes, until the grace period ends | IN_GRACE_PERIOD | 4 | – |
| Payment failed | No | ON_HOLD | 3 | halted |
| Paused | Until the paid period ends | PAUSED | – | paused |
| Cancelled | Yes, until the paid period ends | CANCELED | 1, no renewal | cancelled at cycle end |
| Ended | No, account becomes Free | EXPIRED | 2 | completed, expired |
| Refunded | No, at once | REVOKED | 5 | refund.processed |

If every notification is lost, the hourly checks and `expire_lapsed_plans` still end a plan whose period is over. A plan is never lowered because a store could not be asked.

Monthly credits are refilled when a new paid period starts, and each month for yearly plans. Credits from packs stay when a plan ends.

## Refunds

| Purchase | What happens |
|---|---|
| Subscription | Access ends at once, if the refund concerns the current period |
| Credit pack | `reverse_topup_purchase` takes back the credits of that pack, at most what is left of bought credits, never below zero, and only once |
| Pack bought again | Works normally; it is a new purchase |

The refund itself is made in Play Console, by Apple or in the Razorpay dashboard. The app has no refund button, and Admin → Credits does not send money back.

## Cancelling

| Store | Where |
|---|---|
| Google Play | Play Store subscriptions; "Manage or cancel subscription" on the credits page opens them |
| App Store | System sheet, opened by the same button |
| Website | "Cancel subscription renewal" on the credits page; access stays until the period ends |
| Account deletion | A website subscription is cancelled first. If that fails, the account is not deleted and the job tries again. Store subscriptions must be cancelled by the customer in the store |

## Restoring

**Restore purchases** on the credits page asks Google Play or StoreKit for purchases of the device account and sends each to the server. A purchase that belongs to another Algo Insight account is not moved. Website plans need no restore; they belong to the account.

## Several stores, one account

- A plan bought in one place works on all devices after sign-in.
- The website refuses a new plan while a renewing Google Play or App Store plan is active.
- An old purchase from one store cannot end a newer plan from another. A plan given by staff is not removed by a store event.
- Changing the plan of such an account in Admin → Users shows a warning: the store keeps charging and can set the plan back.

## Setup outside the code

**Google Play Console and Google Cloud**
1. Service account with "View app information", "View financial data" and "Manage orders and subscriptions". Key in `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`. Without "View financial data" the refund sweep fails.
2. Pub/Sub topic for real-time developer notifications, entered in Play Console → Monetization setup.
3. Push subscription to `payment-webhook` with authentication switched on. Put its audience in `GOOGLE_PLAY_PUBSUB_AUDIENCE` and its service account in `GOOGLE_PLAY_PUBSUB_SERVICE_ACCOUNT`.
4. Send the test notification from Play Console and look for a `200` in the function log.

**App Store Connect**
1. In-App Purchase key: `APPLE_KEY_ID`, `APPLE_ISSUER_ID`, `APPLE_PRIVATE_KEY`; bundle id in `APPLE_BUNDLE_ID`.
2. App Store Server Notifications **version 2** for production and sandbox, both to `apple-notifications`.
3. Send a test notification; the function answers `{ ok: true, test: true }`.

**Razorpay dashboard**
1. Six plans with the amounts above. Put their ids in `RAZORPAY_PLAN_99`, `_299`, `_499` and the same names with `_YEARLY`.
2. `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
3. Webhook to `razorpay-webhook` with secret `RAZORPAY_WEBHOOK_SECRET` and the events `subscription.*`, `order.paid` and `refund.processed`.

Secrets belong into the secrets of the backend that the app uses or into Admin → API Keys, never into the repository. The two backends do not share them. **On the own project only `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` is set (since 26 December 2026: a test purchase was confirmed, acknowledged and got its plan). The secrets of Apple and Razorpay and those for Google's renewal messages are missing.** An App Store purchase made in a current app build therefore stays pending, and a renewal at Google is noticed only when a check runs (`20261226120000_google_play_checks`) or the app asks again. See [Two backends](ARCHITECTURE.md#two-backends).

## Testing

| What | How |
|---|---|
| Rules and function handlers | `npx vitest run src/test/payments`. `fakeBackend.ts` replaces the database client and the store answers, everything else is the real code |
| Google Play | License tester account, signed build from an internal test track. Test subscriptions renew every few minutes |
| App Store | Sandbox account on a real device, or StoreKit testing in Xcode |
| Razorpay | Test keys and test cards. Grants made with test keys are marked `is_test` |

Checklist before saying that a payment change works: buy, cancel the dialog, lose the network after paying, pay with a pending method, buy twice, restore on a second device, renewal, cancel, refund, webhook sent twice. **Never use production records or a live card for this, and never insert a purchase by hand.**

## When something is wrong

| Symptom | Look at |
|---|---|
| Paid, nothing received | `google_play_purchases.purchase_state = 'pending_verification'`, `billing_provider_events` with `retry_pending`, `orphan_play_purchases` |
| Paid on the website, plan missing | `billing_provider_events.last_error`; often a missing `RAZORPAY_PLAN_*` |
| Plan does not end | Log of the reconcile function of that store |
| Webhooks never arrive | Setup above; `billing_provider_events` stays empty and the function log shows no call |
| Refund not reversed | "View financial data" permission; `credit_ledger.source = 'purchase_refund'` |
| Revenue looks wrong | `is_test`; amounts are in `paid_amount`, not in `amount` |

Fix the cause and let the normal job repeat the purchase. Do not change purchase rows by hand.
