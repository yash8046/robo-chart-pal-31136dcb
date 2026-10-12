# 15 — Backup and Disaster Recovery

## 1. What exists [REPO/LIVE]
- One backend instance serves preview **and** production [LIVE] — there is no staging copy; a bad migration hits production directly.
- Database 319 MB; storage 469 MB in 2 buckets [LIVE].
- Platform-managed backups: schedule, retention and point-in-time recovery are **[UNVERIFIED]** — not visible from this workspace. Confirm with Lovable support before relying on them.
- No app-owned backup job exists in pg_cron [LIVE: none of 39 jobs export data].

## 2. Rebuild limits [LIVE, doc 05]
- 326 tracked migrations vs 324 files — replaying files cannot rebuild the schema exactly.
- Drizzle 0000–0008 objects are not in `supabase/migrations`.
- **Rebuild must start from a schema dump, not file replay.**

## 3. Data criticality
| Tier | Tables | Loss impact |
|---|---|---|
| Critical | profiles, user_roles, portfolio_balance, paper_positions, paper_trades, credit_ledger, subscriptions/billing tables, purchases | Accounts, balances, paid access |
| High | sip plans, orders, watchlists, push devices, email_dispatches, suppressed_emails | User setup, delivery safety |
| Rebuildable | stock_quotes_cache, logos, fundamentals, analytics_events, logs | Refetched or disposable |

## 4. Recommended manual backup procedure
1. Schema: `pg_dump --schema-only --schema=public` (needs DB connection — not available on Lovable Cloud to the owner; request via support or export through Cloud UI) [UNVERIFIED path].
2. Data: export Critical-tier tables as CSV from Cloud → Database weekly.
3. Storage: list buckets and download objects to offline storage monthly.
4. Store exports encrypted, outside Lovable.

## 5. Recovery targets (proposed, not agreed)
RPO 24 h, RTO 4 h. Not achievable or tested until §1 backups are confirmed.

## 6. Restore drill — not performed
No restore has ever been tested. First drill: restore a schema dump + Critical-tier CSVs into a fresh project and run doc 04 health queries.

## 7. Known external dependencies to re-establish after a disaster
Resend domain DNS (algoinsight.in DKIM/SPF/MX), Google/Apple OAuth redirect allow-list, Play/App Store billing credentials, FCM, AdMob IDs, `assetlinks.json` for Android App Links.
