# Payment audit

Audit and repair of Google Play, App Store and website payments, December 2026. How payments work: [PAYMENT_DOCUMENTATION.md](PAYMENT_DOCUMENTATION.md).

> **Status: repaired and, since 24 December 2026, deployed on the own Supabase project. No purchase can be confirmed there yet, because the store and Razorpay keys are missing.** No real or sandbox purchase was made during this audit. The new code is covered by unit tests and by database tests on a throwaway Postgres. **No store integration may be called "working" until the [checks that need a store account](#not-verified) are done.**
>
> This repository is public. Problems that still exist in production are named by type and fix only.

- [Result](#result) · [Google Play](#google-play) · [App Store](#app-store) · [Website](#website-razorpay) · [All stores](#all-stores-and-accounts)
- [Test matrix](#test-matrix) · [Not verified](#not-verified) · [What is needed](#what-is-needed) · [Release order](#release-order) · [Remaining points](#remaining-points)

## Result

| Area | Before | Now, in code |
|---|---|---|
| Who decides what was bought | Partly the app | The store or our own order |
| Lost purchases (app or tab closed) | Google mostly, website never recovered | Webhook, inbox and hourly check for all three |
| Refunds | Access and credits mostly stayed | End access or take the pack back, once |
| Plans past their end | Could stay active or stuck | Ended by check and by a database job |
| Two stores on one account | An old event could end a newer plan | Each event touches only its own purchase |
| Cancelling a website plan | Not possible in the app | Button on the credits page |
| Webhook delivery | No Google or Razorpay webhook has ever arrived in production | Code ready, **setup in the consoles still missing** |

## Google Play

| # | Severity | Problem | Fix |
|---|---|---|---|
| G1 | Critical | Values that decide what the user receives were taken from the request | Product, quantity, order and time come only from Google (`googlePlayPolicy.ts`) |
| G2 | High | Credit packs bought in another currency were refused, because the local price was compared with the rupee price | Comparison removed; Google confirms the product |
| G3 | High | The webhook refused subscription events, because it expected a field that Google does not send | Product comes from the stored purchase or from Google |
| G4 | High | The webhook could not check the login that Google Pub/Sub uses | Google-signed token is verified for our audience and service account |
| G5 | High | Refunds and chargebacks were not reversed | Notification and hourly sweep end the plan or take the pack back |
| G6 | High | A subscription recovered after a failed payment did not get its plan back | `mark_google_play_entitlement_state` restores plan and credits |
| G7 | Medium | Entitlements could stay in grace or active after their end | Hourly check looks for them, however old they are |
| G8 | Medium | A Google outage ended in an error or an unconfirmed grant | Stored as waiting, nothing granted, tried every 15 minutes |
| G9 | Medium | Credit packs were acknowledged only by the app | The server acknowledges after granting |
| G10 | Medium | A purchase was credited to whoever sent the token | Account id in the purchase decides |
| G11 | Low | Purchase tokens in logs and notifications | Shortened or hashed |
| G12 | Low | Android had no way to the cancel page | "Manage or cancel subscription" opens the Play Store |

## App Store

| # | Severity | Problem | Fix |
|---|---|---|---|
| A1 | High | A refund did not end access | State is read from Apple; the refunded period ends at once |
| A2 | High | An old Apple event could shorten a plan from another store | The function changes only its own subscription |
| A3 | High | Refunded credit packs were not taken back | `reverse_topup_purchase` |
| A4 | High | Errors were answered with success, so Apple never tried again | `500` on failure, Apple repeats |
| A5 | High | The hourly check existed as code but was not scheduled | Job added in the migration |
| A6 | Medium | With several subscription groups the wrong one could be read | The exact subscription is looked up |
| A7 | Medium | Grace period ended with the paid period | Runs until the date Apple gives |
| A8 | Medium | The bundle check was skipped when the setting was missing | Missing setting stops the request |
| A9 | Medium | A refunded transaction could be granted again | Refused in the database |
| A10 | Low | The app showed "failed" without the reason | Server message is shown |

## Website (Razorpay)

| # | Severity | Problem | Fix |
|---|---|---|---|
| R1 | Critical | The product given was not tied to the product paid | Read from the order our server created; amount, currency, status and owner are checked |
| R2 | High | "Subscription activated" was shown without asking the server | Success only after verification; otherwise "activates shortly" |
| R3 | High | The verification of subscriptions could never succeed | Uses the subscription signature that Razorpay documents |
| R4 | High | Credits were lost when the tab was closed after paying | `order.paid` webhook with the same key |
| R5 | High | A saved payment method counted as a payment | At least one charged cycle is required |
| R6 | High | An abandoned checkout could hide a running subscription | The stored id changes only after payment; the old one is cancelled then |
| R7 | High | No way to cancel in the app | Button and `razorpay-cancel-subscription` |
| R8 | High | A lapsed website plan never ended, because it was stored as a Google plan | Own source `razorpay` |
| R9 | Medium | Refunds had no effect | `refund.processed`; only full refunds |
| R10 | Medium | Keys were read from two different places | One reader: Admin → API Keys first, then the secret |
| R11 | Medium | Events stuck in "processing" were never repeated | Taken back after a pause |
| R12 | Medium | Error type was guessed from numbers in the text | HTTP status decides |
| R13 | Low | Provider error text was sent to the browser | Own messages |

## All stores and accounts

| # | Severity | Problem | Fix |
|---|---|---|---|
| X1 | Critical | Credits could be added by a request that was meant for ad rewards | One credit per watched ad, daily limit, minimum pause |
| X2 | High | Some credit and plan columns could be written by the app | Rights removed, limited to what the app needs |
| X3 | High | Deleting an account left the website subscription charging | It is cancelled first; if that fails, the account stays |
| X4 | Medium | Revenue of Apple and Razorpay was shown as Google | Split by store |
| X5 | Medium | Two database jobs ended plans in different tables | Both tables are changed together |
| X6 | Medium | Renewal notices could repeat | One key per renewal |

## Test matrix

| Mark | Meaning |
|---|---|
| **Flow** | The real function handler runs in Vitest (`src/test/payments/*Flow.test.ts`). Only the database client and the answers of the store are replaced |
| **Rule** | The decision is tested on its own (`*Policy.test.ts`, `razorpayService.test.ts`) |
| **DB** | The real database functions run on a throwaway Postgres with the migration applied |
| **Read** | Checked by reading the code only |

None of these replaces a purchase with a store test account. That is still open for every row.

| Scenario | Google Play | App Store | Razorpay |
|---|---|---|---|
| Successful purchase | Flow, DB | DB | Flow, DB |
| Product or amount differs from what was paid | Flow, Rule | Read | Rule |
| Failed payment | Flow | Read | Flow, Rule |
| Cancelled in the dialog | Read | Read | Rule |
| Pending payment | Flow, Rule | Read | Flow, Rule |
| Same purchase twice | Flow, DB | DB | Flow, DB |
| Token the store does not know | Flow | Read | Read |
| Caller not signed in, or another customer's purchase | Flow | Read | Flow |
| Invalid signature | Flow, Rule | Flow, Rule | Flow, Rule |
| Expired | Flow, DB | DB | DB |
| Renewal | Flow | Flow | Flow |
| Grace period | Rule | Flow, Rule | not used |
| Hold and recovery | Flow (hold), DB | Read | Read |
| Renewal cancelled, period still paid | Rule, DB | Read | Flow |
| Full refund | Flow, DB | Flow, DB | Flow, DB |
| Partial refund | not requested from Google | Read | Flow |
| Refund reported twice | Flow, DB | DB | DB |
| Restore on another device | Flow (repeat) | Read | not needed |
| Store unreachable | Flow | Flow | Flow |
| Database fails | Read | Flow | Flow |
| Notification repeated | Flow (renewal key), DB | DB | Flow |
| App or tab closed after paying | Flow | Read | Flow |
| Old event of another store | DB | DB | Flow |
| Plan id not set up | – | – | Flow |
| Account deletion | – | – | Rule |

**Results on 2026-12-24**
- `npx vitest run src/test/payments`: 119 of 119 passed.
- Six deliberate faults (owner check removed, signature check skipped, duplicate event processed and so on) were each noticed by at least one test; the files were restored.
- Payment migration on a throwaway Postgres: 40 of 40 checks passed, with the migration applied twice.
- One harmless check against production: a request without a login to `finalize-google-play-purchase` is refused by the platform.

## Not verified

- A real or sandbox purchase, renewal, refund or restore in any store
- Delivery of any webhook to the new code
- A complete payment run on the server. The deployed functions start and refuse strangers, more was not tried
- The iOS plugin (no Mac available) and the Android plugin on a device (it compiles)
- The payment functions with real store keys on the own project

## What is needed

| Needed | For |
|---|---|
| License tester account and an internal test track build | Google purchase, renewal, refund |
| "View financial data" for the Google service account | Refund sweep |
| Pub/Sub push subscription with authentication, two new secrets | Google notifications |
| Apple sandbox account, iPhone, Xcode build | Apple purchase and refund |
| Notification URL version 2 in App Store Connect | Apple notifications |
| Razorpay test keys, six plan ids, webhook with three event groups | Website payments |

Exact steps: [Setup outside the code](PAYMENT_DOCUMENTATION.md#setup-outside-the-code).

## Release order

1. Function `manage-credits` (needs no migration).
2. Migrations in the order of [DATABASE.md](DATABASE.md#migrations), without `20261215140000_drop_daily_rewards`.
3. Payment functions: `verify-payment`, `finalize-google-play-purchase`, `payment-webhook`, `reconcile-play-subscriptions`, `retry-pending-purchases`, `verify-apple-purchase`, `apple-notifications`, `reconcile-apple-subscriptions`, all `razorpay-*`, `process-billing-events`, `reconcile-razorpay-subscriptions`, `purge-account-deletions`.
4. Secrets and console settings.
5. Test purchases in each store, following the [checklist](PAYMENT_DOCUMENTATION.md#testing).
6. App release.

Installed app versions keep working with the new functions: request fields they still send are ignored, and the answers keep their old fields. Expect some old entitlements to end at the first run of the hourly jobs, because their paid period is over.

## Remaining points

| Point | Suggestion |
|---|---|
| Ad rewards rely on limits, not on proof from the ad network | AdMob server-side verification |
| A reversed refund of a credit pack needs manual work | Handle it when it happens for the first time |
| One Apple sandbox purchase is stored as a real sale | Owner decides; production records were not touched |
| Apple purchase rows disappear with the account | Keep an anonymous copy if accounting needs it |
| Website and store use different ids for yearly plans | Leave as is; both are mapped |
| `purchases.platform` allows `stripe`, which nothing uses | Harmless |
