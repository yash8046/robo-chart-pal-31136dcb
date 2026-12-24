# 41 · Monetization & Tiering Rewrite — Implementation Plan

> Plan, not the current state. Today every paid plan, Basic included, trades in the cloud, and accounts with older cloud trades stay there. See [AGENTS.md](../AGENTS.md#business-rules).

Scope: Delete daily credits + daily rewards. Keep AI features credit-gated (signed-in free users can still use AI while credits remain). Bring back guest mode as the primary free experience. Free + guest = on-device data only. Paid plans (Pro ₹299 / Elite ₹499) = cloud data + realtime cadence. Server-only features (AMO, limit, bracket, SIP, live streaming) stay paid.

ZeroStake (`libapp.strings` in APK) is the architectural reference. Key patterns pulled from REA inspection:

- Single entitlement boolean `is_pro` plus named entitlements (`subscribe_realtime`, `pro_entitlement_*`). Realtime is its OWN named entitlement, not just "is_pro => realtime".
- Server-driven cadence via one `refreshIntervalInSecs` constant per user. Clients do NOT hardcode cadences per plan.
- `super_entitlement_granted` / `super_entitlement_revoked` events; `super entitlement: unknown tier "..."` → tier is a server-set string, routed by the client.
- Platform-split ad gating (`pro_users_android` / `pro_users_ios`) for rewarded-ad policy compliance.

## Entitlement matrix

| Flag                     | Guest   | Free (signed-in) | Pro ₹299      | Elite ₹499    |
|--------------------------|---------|------------------|---------------|---------------|
| `fno_data`               | ✅ 5 s | ✅ 5 s          | ✅ ~0.4 s · WS| ✅ ~0.4 s · WS|
| `market_realtime`        | —       | —                | ✅            | ✅            |
| `ai_features`            | —       | ✅ while credits | ✅ (100/mo)   | ✅ (250/mo)   |
| `sip`                    | —       | —                | ✅            | ✅            |
| `cloud_sync`             | —       | —                | ✅            | ✅            |
| `amo_orders`             | —       | —                | ✅            | ✅            |
| `limit_orders`           | —       | —                | ✅            | ✅            |
| `bracket_orders`         | —       | —                | ✅            | ✅            |
| `monthly_credits`        | 0       | 0 (keep leftover)| 100           | 250           |
| `data_location`          | device  | device           | cloud         | cloud         |

## Cadence policy (ZS pattern)

New RPC `public.get_user_cadence_policy()` returns one JSON doc per user. Server decides values from plan + entitlements:

```json
{
  "quoteIntervalMs":     5000,
  "chainIntervalMs":     5000,
  "futuresIntervalMs":   5000,
  "streamingAllowed":    false
}
```

- Guest / Free: `{5000, 5000, 5000, false}` — HTTP poll, no WS
- Pro / Elite:  `{400, 400, 400, true}` — WS push, ~12× faster

One hook `useCadencePolicy()` caches 5 min. Every live F&O code path (`useFnoStream`, `useFnoBatchTicks`, `useFnoLiveChain`, `fno-stream`, indices stream) reads from this hook instead of hardcoded constants. Server `fno-stream` validates: guest WS cannot request sub-5 s cadence (429).

## Decisions locked in

1. One cadence constant governs quote + chain + futures: **yes**.
2. Guest cadence = 5 s same as Free: **yes**.
3. Pro cadence ≈ 400 ms (Groww 2.5 Hz): **yes**.
4. Existing paid users: **no change**.
5. Existing free users' cloud data: **leave on cloud as-is**. On upgrade, cloud becomes canonical and newer local rows merge in.

## PR split (ship order)

### PR 1 · Delete daily credits + daily rewards
Pure deletion. Lowest risk; unblocks PR 2.

**Client deletes:**
- `src/pages/CreditsPage.tsx` — strip the "Claim today's free credits" tile + `dailyCreditsAdded` plumbing
- `src/components/DailyMissionsButton.tsx`, `DailyMissionsCard.tsx`, `DailyMissionsPopup.tsx`, `DailyRewardSystem.tsx` → delete
- `src/hooks/useDailyMissions.ts`, `useDailyXPCap.ts`, `useRewardState.ts` → delete
- Keep `src/hooks/useRewardedAd.ts` (AI SL/TP watch-ad flow, separate)
- Remove every mount point of deleted components (home, settings, profile, bottom nav)

**Server deletes:**
- Edge function `grant-daily-credits` + pg_cron entry
- RPCs `claim_daily_credit`, `claim_daily_reward`, `get_daily_streak`
- Tables `daily_credit_claims`, `daily_reward_claims`, `daily_streaks` (cascade drop only after FK audit)

Est.: ~400 LOC removal.

### PR 2 · Monthly credits only + AI stays credit-gated
Subscription grants deposit `100` (Pro) / `250` (Elite) on cycle renewal only. No daily top-ups. AI SL/TP + journal AI stay credit-gated — signed-in free users keep access while they have credits.

- Audit Google Play / Apple IAP webhook handlers — strip in-cycle daily top-up paths
- Simplify `recordSubscriptionRenewal` RPC if it has a "top-up on login" branch
- Update `/credits` and `/pricing` copy

Risk: medium (billing code). Sandbox cross-check required.

### PR 3 · Cadence policy service (ZS-aligned)
Single source of truth for cadence; client stops hardcoding.

**New edge function `user-cadence-policy`:** reads entitlements, returns cadence JSON. Called on boot + plan change.

**Client wiring:**
- New React Query hook `useCadencePolicy()` — cached 5 min
- Replace hardcoded `cadenceMs` in `src/lib/fno/stream.ts`, `batchStream.ts`, `liveChain.ts`, `src/lib/stocks/indicesStream.ts`
- Server-side `fno-stream` validates: guest connection can't request sub-5 s cadence (429)

Est.: ~500 LOC.

### PR 4 · On-device data layer
Foundation for PR 5. No UI change in this PR.

**New: `src/lib/localDb/`:**
- `schema.ts` — Dexie mirror of `paper_positions` (long + short), `paper_trades`, `portfolio_balance`, `limit_orders` (reserved), `watchlist`, `fno_account`, `fno_positions`, `fno_orders`, `fno_closed_trades`, `sip_plans`, `sip_transactions`
- `tradingRepo.ts` — read/write with same shape as Supabase calls
- `fnoRepo.ts` — same for F&O
- `portfolioMath.ts` — TypeScript port of `pt_market_buy_v2`, `pt_market_sell_v2`, charges, margin (reuses `src/lib/tradingCharges.ts`)
- `migrations.ts` — Dexie version migrations

**Risk mitigation:** test file running the same orders through server RPC and on-device port, asserting balance/position parity.

Est.: ~2,000 LOC new, pure addition.

### PR 5 · Guest + Free on-device, F&O data at 5 s, AI stays
Flip data source from Supabase → local DB when guest or free. Remove `requireAuth` gates on paper-trading paths. Guest can see F&O data; signed-in free can use AI.

**Changes:**
- `src/stores/tradingStore.ts`: branch on `isGuest() || plan === 'free'`
- `src/stores/cryptoStore.ts` — same pattern
- `src/lib/fno/api.ts`: practice account → local; live DATA stays server
- `src/components/TradeBottomSheet.tsx`: strip `isGuestMode() && promptAuth(...)` for market orders
- `src/App.tsx`: unwrap paper-trading routes from `ProtectedRoute`

**Stay paid-plan gated:** AMO, limit, bracket, SIP, AI for GUESTS ONLY, cloud sync. Each needs a clear paywall modal.

Est.: ~1,500 LOC. Depends on PR 4.

### PR 6 · Upgrade sync flow
First paid upgrade migrates local data up to cloud.

- New edge function `migrate-local-data` — batch payload, service-role write, idempotent on migration id
- `src/lib/upgradeSync.ts` — reads local DB, posts, marks `migrated=true`
- Conflict rule: cloud wins for positions; local wins for watchlist

Est.: ~600 LOC.

### PR 7 · `/credits` + `/pricing` rewrite
Clear tier table:

| Feature | Guest | Free | Pro ₹299/mo | Elite ₹499/mo |
|---|---|---|---|---|
| Paper trading (equity, crypto, F&O replay) | ✅ device | ✅ device | ✅ cloud | ✅ cloud |
| Live F&O data (chain, futures, depth) | ✅ 5 s | ✅ 5 s | ✅ ~0.4 s · WS | ✅ ~0.4 s · WS |
| Realtime stock quotes | — | — | ✅ | ✅ |
| **Up to 12× faster market data** | — | — | ✅ | ✅ |
| AI SL/TP suggest, journal AI | — | ✅ (uses credits) | ✅ (100/mo) | ✅ (250/mo) |
| Limit orders, AMO, bracket orders | — | — | ✅ | ✅ |
| SIP (scheduled investing) | — | — | ✅ | ✅ |
| Cloud sync across devices | — | — | ✅ | ✅ |
| Daily credits / daily rewards | — | — | — (removed) | — (removed) |

Add: "Data cadence matches your plan — upgrade for realtime streaming."

Est.: ~200 LOC.

## Dependency graph

```
PR 1 (delete daily credits/rewards)   ─┐
PR 2 (subscription cleanup)            ─┤  can land in parallel
PR 3 (cadence policy service)          ─┤
                                        │
PR 4 (on-device data layer)             ├─→ foundation for PR 5
                                        │
PR 5 (guest + free on-device)           ├─→ depends on PR 4
                                        │
PR 6 (upgrade sync)                     ├─→ depends on PR 5
                                        │
PR 7 (cleanup + copy)                   ─┘  last
```

## REA reference points

Key ZS strings from `C:/Users/YASH/AppData/Local/Temp/zs/libapp.strings`:

- `super_entitlement_granted` · `super_entitlement_revoked` · `super entitlement: unknown tier` — entitlement events + string tier
- `is_pro` · `pro_plan` · `pro_plan_selected` · `pro_entitlement_` — single boolean pro flag in client
- `subscribe_realtime` — realtime is a named entitlement, NOT a side effect of is_pro
- `refreshIntervalInSecs` — single cadence constant, server-set
- `market_realtime` — feature flag dimension distinct from is_pro
- `pro_users_android` · `pro_users_ios` — platform-split ad gating
