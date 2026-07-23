# _shared/ — Edge Function Foundation

Phase 0B foundation. **Nothing here is imported by existing functions yet.**
Adopt these helpers when consolidating each service cluster (Phases 1+).

## Layout

```
_shared/
  auth/authGuard.ts         requireUser | requireAdmin | requireServiceRole | requireHmac
  cache/cache.ts            memGet/Set + memoize + dbCacheGet/Set (stock_quotes_cache)
  db/db.ts                  serviceClient() | anonClient() | userClient(req)
  http/cors.ts              corsHeaders + handlePreflight(req)
  http/response.ts          json() | error() | ok()
  http/errors.ts            HttpError + typed subclasses + handleError()
  ai/aiClient.ts            getAiGateway() + DEFAULT_CHAT_MODEL + mapAiError()
  market/yahoo.ts           fetchChart | fetchLivePrice | fetchQuoteSummary
  notifications/            sendPush() + usersOptedIn(category)
  payments/razorpay.ts      razorpay.* client + verifyPaymentSignature/verifyWebhookSignature
  payments/googlePlay.ts    re-export of google-play-payments.ts
  payments/idempotency.ts   re-export of idempotency.ts
  telemetry/logger.ts       createLogger(service) → structured JSON lines
  telemetry/metrics.ts      Metrics class (counters/timers/gauges + flush())
```

## Legacy helpers still in use

These remain the source of truth until their callers migrate:

- `edgeGuard.ts` — auth / rate-limit / abuse / fetch-timeout
- `apiSettings.ts` — dynamic API tuning
- `notify-payment.ts` — payment notification copy
- `notificationCopy.ts` — push copy templates
- `tradingCalendar.ts`, `tradingCharges.ts` — trading logic
- `aiCredits.ts`, `aiTier.ts`, `aiUsageLogger.ts` — AI billing
- `google-play-payments.ts` — GPlay signing/verify (re-exported above)
- `idempotency.ts` — idempotency keys (re-exported above)
- `regionalPricing.ts`, `usStockUniverse.ts`, `versionGate.ts`
- `email-templates/`, `transactional-email-templates/`

## Adoption template

```ts
// supabase/functions/<name>/index.ts
import { handlePreflight } from "../_shared/http/cors.ts";
import { json } from "../_shared/http/response.ts";
import { handleError } from "../_shared/http/errors.ts";
import { requireUser } from "../_shared/auth/authGuard.ts";
import { createLogger } from "../_shared/telemetry/logger.ts";
import { Metrics } from "../_shared/telemetry/metrics.ts";

Deno.serve(async (req) => {
  const pf = handlePreflight(req);
  if (pf) return pf;

  const log = createLogger("<name>");
  const m = new Metrics("<name>");
  try {
    const user = await requireUser(req);
    // ... work ...
    return json({ ok: true });
  } catch (e) {
    return handleError(e, { service: "<name>", runId: log["ctx"].run_id as string });
  } finally {
    m.flush(log);
  }
});
```

## Migration rule

1. Move a service to the new helpers.
2. Delete its old inline utilities.
3. When the last caller of a legacy helper migrates, delete the legacy file.
