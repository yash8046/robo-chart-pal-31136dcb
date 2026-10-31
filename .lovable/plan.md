# F&O shared ingestion

## Scope
Extend the existing read-only F&O workspace and authenticated `fno-live` function. Preserve replay, charts, trading and unrelated pages.

## Source decision
NSE website interfaces do not establish automated collection or commercial redistribution rights. Disable the existing unapproved public request. Production returns an explicit source-not-configured state; synthetic adapters are test-only. No paid provider or new service is provisioned.

## Implementation
1. Add a provider-neutral normalized snapshot model, strict date/number validation and contract discovery from provider payloads. Preserve missing values and separate exchange/ingestion timestamps.
2. Add permission-gated source adapters and configurable snapshot/delayed/replay policies. Enforce actual delay across the entire snapshot. Use bounded transient retries, stop on restrictions and preserve last valid data.
3. Add service-only PostgreSQL latest-snapshot, optional retained-snapshot and ingestion-state storage, atomic leases and deduplication. Warm memory caching reduces database reads. No scheduled polling until a provider and refresh window are approved.
4. Extend `fno-live` with underlyings, expiries, option-chain, futures and status operations, dynamic provider-approved discovery, validation, authentication, rate limits and bounded pages.
5. Update the existing F&O table with CE/PE strike rows, available statistics, expiry selection and accurate freshness/degraded states. NIFTY/HDFCBANK are initial requested coverage, not claimed eligible contracts.
6. Add synthetic automated tests for parsing, missing fields, concurrency, leases, delay, stale data, expiry, failures and UI states. Deploy the function and verify signed-in unavailable behavior.

## Technical details
Use existing React/Vite, edge functions, auth guards, PostgreSQL and structured logger. No Redis. New storage is isolated from replay datasets. Record counters on ingestion attempts rather than writing one metrics row per viewer. Latest snapshots are one row per source/symbol/kind; expiry views derive from one full-chain fetch. History remains opt-in with permission and bounded retention.

## Deliverables
Repository audit, investigated source evidence, exact files/database objects, measured test request counts, conditional frequency/cost estimates, deployment/configuration guide and unresolved provider/device verification in one project document.

## Blocker
Real quotes and licensed recorded replay cannot be verified until an authorized provider grants the intended display, storage, delay and reuse rights and supplies credentials/specification.