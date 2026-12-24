# 03 — Database Schema

> Written in October 2026 and corrected in December 2026. Current overview: [DATABASE.md](../DATABASE.md), with every table, job and pending migration.

Snapshot taken 2026-10-12 against the live database [LIVE]. Postgres 17.6, database size 319 MB.

## Totals [LIVE]
| Object | Count |
|---|---|
| Public tables | 97 in October, 125 in December (all RLS-enabled) |
| Tables with RLS but no policies (server-only) | 2: `email_dispatches`, `notification_job_checkpoints` |
| Public functions | 222 (189 `SECURITY DEFINER`) |
| Non-internal triggers on public tables | 74 |
| Enum | `app_role` (super_admin, admin, moderator, support, analyst) |
| Extensions | plpgsql, pg_stat_statements, uuid-ossp, pgcrypto, supabase_vault, pg_net, pg_cron, pgmq |
| pgmq queues | auth_emails, transactional_emails (+ `_dlq` for each) |

Exact columns/types: `src/integrations/supabase/types.ts` (auto-generated from the live schema) is the authoritative typed reference [REPO]. Do not edit it.

## Grants note [LIVE]
`anon` and `authenticated` hold table-level SELECT/INSERT on every public table checked; protection relies entirely on RLS policies. Write rights on money tables are removed by migration `20261223130000_close_client_writes.sql`.

## Domains and principal tables
| Domain | Tables |
|---|---|
| Identity & access | `profiles`, `user_roles`, `role_permissions`, `user_bans`, `user_ip_log`, `account_deletion_requests`, `profile_onboarding_audit` |
| Paper trading | `portfolio_balance`, `paper_positions`, `paper_trades`, `limit_orders`, `crypto_limit_orders`, `crypto_pairs`, `order_execution_runs`, `order_execution_events`, `idempotency_keys` |
| SIP | `sip_plans`, `sip_holdings`, `sip_transactions`, `sip_sell_orders` |
| Credits & plans | `user_credits`, `user_credit_balances`, `credit_ledger`, `credit_refill_audit`, `credit_reconciliation_failures`, `user_subscriptions`, `user_entitlements`, `pricing_tiers`, `plan_prices`, `country_pricing_map`, `pricing_country_audit` |
| Billing | `purchases`, `google_play_purchases`, `orphan_play_purchases`, `apple_purchases`, `apple_subscriptions`, `billing_provider_events`, `purchase_fraud_log`, `purchase_testers`, `promo_campaigns` |
| AI | `ai_usage`, `ai_daily_quotas`, `ai_rate_limits`, `ai_insights_cache`, `ai_analysis_jobs`, `ai_analysis_unlocks`, `strategy_definitions` |
| Notifications | `device_tokens`, `notifications`, `notification_preferences`, `notification_job_runs`, `notification_job_meta`, `notification_job_checkpoints`, `push_alerts`, `push_deliveries`, `pending_push_notifications` (deprecated), `broadcast_notifications`, `broadcast_notification_reads`, `promo_popups` |
| Email | `email_dispatches`, `email_send_log`, `email_send_state`, `email_unsubscribe_tokens`, `suppressed_emails` |
| Gamification | `user_levels`, `user_achievements`, `user_streaks`, `daily_missions`, `user_daily_missions_state`, `daily_xp_caps`, `user_milestones`, `cash_reward_claims`, `user_tracking_counters` |
| Market data & SEO | `stock_quotes_cache`, `watchlist_stocks`, `user_watchlist`, `invalid_stock_fundamentals`, `stock_logo_domains`, `stock_logo_fetch_logs`, `seo_pages` |
| Platform/config | `system_settings`, `api_settings`, `ad_system_config`, `feature_flags`, `experiments`, `experiment_variants`, `experiment_assignments`, `experiment_events`, `app_releases`, `app_update_events`, `user_update_dismissals` |
| Admin & analytics | `admin_audit_logs`, `admin_daily_stats`, `analytics_events`, `abuse_events`, `abuse_reports`, `contact_requests` |

## Largest tables [LIVE, estimated]
| Table | Rows (est.) | Size |
|---|---|---|
| analytics_events | 23.7k | 22 MB |
| profile_onboarding_audit | 9.7k | 20 MB |
| order_execution_events | 4.7k | 20 MB (30-day cron cleanup) |
| notifications | 20.3k | 14 MB |
| stock_quotes_cache | 397 | 5 MB |
| credit_ledger | 2.7k | 2.2 MB |
| paper_trades | 1.8k | 0.8 MB |

## Integrity rules enforced in the database [REPO]
- Ledger immutability: `credit_ledger_immutable`, `abuse_events_immutable` triggers.
- `app_releases_single_active` trigger.
- Banned-account guard: `block_banned_account_mutation`, `assert_not_banned`.
- Trade money moves only inside `pt_*` / order RPCs that lock `portfolio_balance` rows (`FOR UPDATE`).
- Role checks via `has_role`/`assert_permission` (`SECURITY DEFINER`, pinned `search_path`).

## Not yet verified
Per-column constraints, every policy's predicate and every function body have not been individually reviewed; doc 11 covers policy review.
