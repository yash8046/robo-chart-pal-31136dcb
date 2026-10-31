# F&O ingestion audit and implementation

Date: 31 October 2026. Status: provider-independent implementation deployed; real ingestion disabled pending authorized source. No successful live quote or licensing approval is claimed.

## Existing architecture audit

- React 18/Vite 5/TypeScript/Tailwind 3; Capacitor 8 Android/iOS; authenticated edge functions and existing PostgreSQL. No new service, database, Redis or dependency introduced.
- Existing `fno-live` used a single public candidate URL, 8-second timeout and 60-second per-isolate cache. Cross-instance deduplication/storage, full contract metadata and genuine delay were absent. Previous deployed public requests returned no usable data.
- `fno-replay` is a separate deterministic session engine with owned datasets, plan/onboarding checks and server-priced fills. It is unchanged. Live snapshots do not become candle bars or trading prices.
- Reused `edgeGuard` authentication/rate limits, structured logger and the existing exchange holiday calendar. Existing generic stock cache (100 rows at audit) is unsuitable for delay release/history/lease semantics; added isolated tables in the same database.
- Existing schedules were read: no F&O ingestion job existed. No recurring job added. Source-disabled requests perform zero market-data database reads/writes and zero upstream requests, but existing auth/ban/rate-limit checks still incur normal backend work.

## Investigated interfaces and permission evidence

| Interface | Evidence / intended use suitability |
|---|---|
| [NSE option chain](https://www.nseindia.com/option-chain) | Website display/reference. Page prohibits aggregating/copying/duplicating content and invokes terms; no public commercial API grant established. |
| `/api/option-chain-equities?symbol=HDFCBANK` | Candidate website JSON format, required symbol directly evidenced by [NSE response](https://www.nseindia.com/api/option-chain-equities?symbol=). Not a supported licensed developer API. No successful HDFCBANK contract fetch claimed. |
| `/api/option-chain-indices?symbol=NIFTY` | Candidate website implementation interface; no reviewed official developer specification/automation or redistribution permission. Earlier ordinary requests timed out. |
| [Derivatives quotes](https://www.nseindia.com/get-quotes/derivatives?symbol=HDFCBANK) | Futures/contract website reference. Previous `GetQuoteApi/getSymbolDerivativesData` candidate was not verified as stable/working and has been removed from production requests. |
| [Contracts available for trading](https://www.nseindia.com/static/market-data/securities-information-contracts-available-for-trading) | Authoritative reference specifications and files exist; availability alone does not grant bulk/product redistribution rights. |
| [Data vending](https://www.nseindia.com/static/nse-data-and-analytics/data-information-vending), [real-time subscription](https://www.nseindia.com/static/market-data/real-time-data-subscription) | Authorized provider route in principle; exact F&O/display/redistribution/non-display/storage/delay agreement required. No purchase authorized. |

Other primary evidence: [Terms of use](https://www.nseindia.com/static/nse-terms-of-use), [NSE data policy](https://www.nseindia.com/static/market-data/nse-data-policy), [Non-display policy](https://nsearchives.nseindia.com/web/sites/default/files/inline-files/Non_Display_Policy.pdf), [authorized vendor list](https://nsearchives.nseindia.com/web/sites/default/files/inline-files/List%20of%20Authoized%20Data%20Vendors-Redisbutors.pdf). Research evidence does not constitute legal advice or a grant. Wrapper code licences do not license exchange data. No authentication/CAPTCHA/rate-limit circumvention implemented.

## Architecture delivered

```text
Reviewed provider + explicit rights (currently disabled)
  -> SourceAdapter.fetch / discover
  -> raw schema normalization + normalized validation
  -> full-chain shared memory / PostgreSQL latest + optional retained records
  -> authenticated fno-live operations
  -> existing Futures/Options workspace
```

- Source identity and policy are backend-owned. Client cannot choose URLs/providers or trigger arbitrary symbols. NIFTY/HDFCBANK are requested initial coverage, not claims of contract eligibility; approved metadata controls the enabled catalogue.
- One complete chain per source/symbol/kind refresh; expiry and strike views derive from that snapshot. Isolate one-flight plus database lease prevents cross-instance overlaps. Leases expire after 45 seconds; failed owner/expired commits are rejected.
- Complete contract shape: identifier, expiry, type/strike, LTP, previous close, signed price/%/OI changes, bid/ask, volume/OI/IV/lot size, source, quality and timestamps. Missing fields stay null; zero is valid; missing identifier is rejected rather than invented. Partial rows are counted.
- Separate ingestion and exchange timestamps. Fingerprint excludes ingestion-only fields; duplicate market snapshots do not rewrite latest/history. Regressed exchange timestamps do not overwrite latest. Latest and retained data are service-only, with RLS and explicitly revoked anon/authenticated privileges.
- Delayed mode releases the **entire** snapshot only after the newest source/contract timestamp plus configured delay. Retained snapshots are used while the newest is embargoed. Historical replay API never ingests and cannot show fields newer than its selected time.
- Market-closed requests only use cache. Regular weekday NSE 09:15–15:30 IST and existing holidays are honored; special sessions/provider-specific calendars require provider integration before real rollout.
- Retries: at most three transient attempts, waits 250/500ms; no retry of schema errors, 403, 429 or access challenges. Access/rate restrictions latch ingestion off; reviewed backend intervention is required to resume, not automatic repeated probing.
- Failed ingestion retains the last validated snapshot and marks degradation/age. Database errors remain HTTP 500; auth 401/403, invalid inputs 400 and per-user throttling 429 remain errors. Expected unavailable market data returns an explicit HTTP 200 unavailable state.
- Structured ingestion log: request count, duration, outcome, contract count. Persistent state: attempts, failures, upstream requests, changed snapshot writes and last duration. Isolate counters track memory hits, logical cache reads and overlaps. These are not a persistent fleet-wide cache hit dashboard; adding per-viewer metrics writes would conflict with cost goals.
- Authoritative discovery replacement is atomic; absent instruments are disabled. Contract strikes, expiries and lot sizes come from each validated payload, not a permanent manual master. Discovery scheduling is intentionally not active without a provider.

## Exact modified/new files and objects

- `supabase/functions/_shared/fno/{model,normalize,adapter,pipeline}.ts`
- `supabase/functions/fno-live/{index,quotes,store,config}.ts` (`quotes.ts` is now a legacy parser compatibility file, not a live fetcher)
- `src/components/replay/LiveFnoQuotes.tsx`
- `src/test/fnoIngestion.fixture.ts`, `fnoIngestion.test.ts`, `fnoProviderValidation.test.ts`, `fnoLiveUi.test.tsx`
- `drizzle/migrations/0021_fno_shared_snapshot_ingestion.sql`, `0022_fno_service_grants_and_discovery.sql` (applied)
- `AGENTS.md`, `roadmap.md`, this document and project requirements memory. Generated backend types refreshed by migration tooling.
- Tables: `fno_instruments`, `fno_ingestion_state`, `fno_latest_snapshots`, `fno_snapshot_history`.
- Service-only functions: `fno_claim_ingestion`, `fno_finish_ingestion`, `fno_replace_discovery`; latest/history primary keys and history release/retention indexes.

## API contract

Use existing `supabase.functions.invoke('fno-live', { body })`, not invented `/api` routes. POST + bearer session required; 10 requests/minute/user. All responses include CORS.

| Operation | Fields / response |
|---|---|
| `underlyings` | authoritative enabled instruments; empty and unavailable while source is disabled |
| `option-chain` | `underlying`, optional ISO `expiry`, `offset`, `limit`; snapshot + freshness + expiries + pagination |
| `futures` | same fields; futures only |
| `expiries` | `underlying`, `kind`; nonexpired expiries derived from released snapshot |
| `status` | configured source/mode/frequency/delay, market session and supported count; no internal privileged metrics |
| `replay` | `underlying`, `kind`, ISO-zone `at`; approved recorded snapshot at/before selected timestamp |

Page maximum 200 groups (UI requests 50); options pages keep CE and PE together. Expired/missing requested contracts return typed unavailable. Frontend uses manual refresh; countdown is local only. CE/PE rows show LTP, price changes, OI/change, volume, IV and bid/ask, with loading/error/empty/degraded handling. No production fixture prices.

## Cost and frequency estimate

**Measured synthetic tests:** 20 simultaneous viewers -> one adapter fetch, one changed snapshot write, two logical snapshot/state reads; subsequent memory read -> zero additional snapshot reads/upstream calls. A cold second service used persistence without an upstream request. Changed-ingestion-time-only updates produced one total snapshot write. Tests are not production latency/billing benchmarks.

**Conditional estimate, not an enabled schedule:** 375-minute regular market session, 300-second interval, two symbols:

- Options only: about 150 upstream requests/session (75 per symbol), independent of user count. Options plus separately fetched futures: about 300. Maximum transient retries can triple this bound; source minimum interval may reduce it. A batch provider could reduce it further.
- Latest rows: four for two symbols × two kinds. At most about 300 latest changes/session; default retained snapshots **zero**.
- If a licensed one-hour retained mode were approved: roughly 12 records/key at steady five-minute frequency, subject to payload size and continued traffic cleanup. Closed/inactive keys are not swept periodically; timestamp-expired records cannot be served but remain on disk until subsequent ingestion/explicit maintenance. Retention is disabled by default.
- Warm cache: at most two logical snapshot/state reads per viewed key every 30 seconds **per active isolate**, not per strike or necessarily per user. Auth/ban and rate-limit database work still happens each API call; catalogue reads cached five minutes. Read-through ingestion adds claim and finish RPCs; delayed fallback adds one history query.
- No one-second backend polling, always-on sweeper, extra paid cache or provider purchase. Actual currency cost depends on existing Cloud usage/provider tariff and cannot be priced honestly without those measurements.

## Tests and verification

`bunx vitest run src/test/fnoIngestion.test.ts src/test/fnoProviderValidation.test.ts src/test/fnoLiveUi.test.tsx src/test/fnoLive.test.ts src/test/fnoLiveResult.test.ts src/test/fnoReplay.test.ts`

44 tests pass: parsing/futures/missing/signed/zero values; discovery changes; schema errors; request validation; expiry; single/cross-service concurrency; persistent/memory hits; duplicate writes; genuine delay; released history; stale/expired data; closed market; retained source failure; restriction/retry; database/lost lease; production mock prohibition; replay future leakage; UI loading/error/unavailable; replay regression.

Signed-in real deployed API checks: NIFTY Options and HDFCBANK selection/Futures show not-configured state, no table/fake prices; status/underlyings/expiries return HTTP 200 unavailable, malformed symbol HTTP 400. Phone 394×852 and desktop 1280×1800 have no document overflow; no browser page errors. Compilation log: build OK. Tables and privileged functions checked: anon/authenticated denied, service role granted.

Successful real ingestion, approved contract discovery, production data-table rendering, database commit under a real provider, production latency/hit ratios, release Android/iOS devices and source-request rate compliance remain unverified. Synthetic tests establish architecture behavior, not live delivery.

## Deployment and configuration

Migrations already applied; `fno-live` deployed. Frontend publishing not performed.

Runtime-managed auth/storage credentials are reused and never put in frontend. **No new required secret while disabled.** Optional backend settings:

| Setting | Default / bounds |
|---|---|
| `FNO_MODE` | `snapshot`; also `delayed`, `replay` |
| `FNO_REFRESH_SECONDS` | 300; 30–86400; actual source interval is at least its allowed minimum |
| `FNO_MEMORY_SECONDS` | 30; 5–300 |
| `FNO_STALE_SECONDS` | 900; 30–86400 |
| `FNO_MAX_AGE_SECONDS` | 259200; 60–604800 |
| `FNO_DELAY_SECONDS` | 0; 0–86400; delayed mode requires positive value |
| `FNO_RETENTION_SECONDS` | 0; 0–604800; storage rights required, delayed mode needs retention covering delay |

Provider activation requires: obtain written permitted automation/display/redistribution/storage/delay/non-display scope; provider specification and authenticated access; implement a reviewed `SourceAdapter` with bounded HTTP timeouts and restriction classification; store provider credentials as backend secrets; set explicit rights/evidence in provider config (not a client/env-only approval switch); run authoritative discovery using `persistDiscovery`; test real NIFTY/HDFCBANK quotes and timestamps, failure handling and database readback. A successful mock must never be promoted as real data.

Initial source-disabled configuration is deliberate. Continuous capture/scheduled discovery and replay-view UI are not activated; a provider's batch/webhook/stream capabilities and approved access window must determine the least-cost approach. Existing historical replay cannot be populated from occasional option snapshots alone because that does not create contract OHLC bars or trading permissions.

## Remaining blocker / next step

An authorized provider, its terms/specification and any required credentials are missing. No zero-recurring-cost source with confirmed commercial reuse was established. Supply a permitted dataset/provider agreement, or authorize assessment of licensed vendor options; do not silently substitute an NSE website scraper.