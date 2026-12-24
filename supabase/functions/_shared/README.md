# Shared code for edge functions

Look here before writing a helper inside a function. Folders without an `index.ts`
are never deployed on their own.

| Area | File | What it does |
| --- | --- | --- |
| Access | `edgeGuard.ts` | Signed-in user, rate limits, bans, request timeouts |
| | `auth/adminCaller.ts` | `serveAdmin(name, access, handler)`: sign-in, role check, body, audit log for `admin-*` functions |
| | `auth/cronGuard.ts` | Only scheduled jobs that know the job secret |
| | `auth/googleOidc.ts` | Checks the signed token of Google Pub/Sub messages |
| | `auth/recoveryEmail.ts` | One-time password reset link |
| Requests | `http/cors.ts`, `http/response.ts`, `http/errors.ts` | CORS, JSON answers, error answers |
| Settings | `apiSettings.ts` | Keys from the admin page, else the server secret |
| Payments | `google-play-payments.ts`, `apple-payments.ts`, `payments/razorpay.ts` | Calls to each store |
| | `payments/*Policy.ts` | Pure decisions without network, tested by Vitest |
| | `payments/eventInbox.ts`, `payments/razorpayProcessor.ts` | Store every webhook once, then process it |
| | `payments/googlePlayRefunds.ts`, `payments/reconcileGooglePlay.ts` | Refunds and catching up with Google |
| | `idempotency.ts`, `notify-payment.ts` | Keys against double work, payment messages |
| Accounts | `accountDeletion.ts` | Permanent deletion, used by the daily job and the admin page |
| AI | `ai/modelPolicy.ts`, `aiCredits.ts`, `aiTier.ts`, `aiUsageLogger.ts`, `ai/writingQuality.ts` | The one model, credits, plan limits, usage log, writing rules |
| Prices | `market/yahoo.ts`, `market/batchQuotes.ts`, `market/symbols.ts`, `stocksData/`, `upstream/` | Market data |
| Practice trading | `tradingCalendar.ts`, `tradingCharges.ts`, `options/`, `tools/margin.ts` | Calendar, charges, F&O orders and accounts |
| F&O data | `fno/`, `replay/` | Live chains and historical replay |
| Messages | `resendEmail.ts`, `email-templates/`, `transactional-email-templates/`, `notificationCopy.ts`, `notifications/` | Emails and push texts |
| Logs | `telemetry/logger.ts` | One JSON line per event |

Rules:

- Code that Vitest imports must not import Deno, `npm:` or `apiSettings.ts`. Pass such
  things in as arguments.
- `tradingCharges.ts` and `usStockUniverse.ts` are copies of the app files with the same
  name. Change both.
