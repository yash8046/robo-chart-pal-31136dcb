# Database

Two live databases, see [Two backends](ARCHITECTURE.md#two-backends). The structure below was read on 2026-12-24 from Lovable Cloud (Postgres 17.6: 125 tables in `public`, all with row level security, 263 functions, 89 triggers, 43 scheduled jobs). The own project (Postgres 17.12) is a copy from early December with 126 tables and the differences listed under [Migrations](#migrations).

- [Rules](#rules) · [Main relationships](#main-relationships) · [Tables](#tables) · [Columns](#columns)
- [Functions the app calls directly](#functions-the-app-calls-directly) · [Server functions](#server-functions) · [Triggers](#triggers)
- [Scheduled jobs](#scheduled-jobs) · [Status values](#status-values) · [Storage and live updates](#storage-and-live-updates)
- [Migrations](#migrations) · [Dependencies to know before a change](#dependencies-to-know-before-a-change)

## Rules

1. **Row level security is the only barrier for the app.** `anon` and `authenticated` hold table grants, and the public key ships in every app. A new table needs policies in the same migration.
2. **Every function in `public` can be called through the API** until its rights are revoked. A `SECURITY DEFINER` function that trusts its arguments must revoke `PUBLIC, anon, authenticated` and grant `service_role`, or check `auth.uid()`.
3. **Money tables are written by the server only:** cash, positions, trades, orders, SIP holdings, credits, entitlements, purchases.
4. **Practice amounts are account rupees.** `currency = 'USD'` is a display setting. Never multiply a stored amount by an exchange rate because of it.
5. **`credit_ledger`, `admin_audit_logs` and `abuse_events` cannot be changed,** only extended.
6. **Do not drop a table or column that holds data** without the owner's approval. Installed older app versions keep using old tables for months.
7. **Read the live definition before changing a function** (`select pg_get_functiondef('public.name(args)'::regprocedure)`). About two dozen functions differ from their last migration file, because some were changed by patch migrations.

## Main relationships

Lines without a foreign key in the database are marked "by id".

```mermaid
erDiagram
  AUTH_USERS ||--|| profiles : "id"
  AUTH_USERS ||--o| user_subscriptions : "by id"
  AUTH_USERS ||--o| user_entitlements : "by id"
  AUTH_USERS ||--o| user_credit_balances : "by id"
  AUTH_USERS ||--o{ credit_ledger : "by id"
  AUTH_USERS ||--o{ user_roles : "user_id"
  user_roles }o--o{ role_permissions : "role"
  AUTH_USERS ||--o| portfolio_balance : "user_id"
  AUTH_USERS ||--o{ paper_positions : "user_id"
  AUTH_USERS ||--o{ paper_trades : "user_id"
  AUTH_USERS ||--o{ limit_orders : "by id"
  AUTH_USERS ||--o{ sip_plans : "by id"
  sip_plans ||--o{ sip_transactions : "sip_id"
  sip_holdings ||--o{ limit_orders : "sip_holding_id"
  AUTH_USERS ||--o| fno_paper_accounts : "by id"
  AUTH_USERS ||--o{ fno_orders : "by id"
  fno_orders ||--o{ executions : "order_id"
  AUTH_USERS ||--o{ purchases : "by id"
  AUTH_USERS ||--o{ google_play_purchases : "by id"
  AUTH_USERS ||--o{ apple_purchases : "user_id"
  AUTH_USERS ||--o{ apple_subscriptions : "user_id"
  billing_provider_events }o--o| AUTH_USERS : "by id"
  pricing_tiers ||--o{ country_pricing_map : "tier_code"
  country_pricing_map ||--o{ plan_prices : "country_code"
  ai_analysis_jobs ||--o{ ai_analysis_unlocks : "job_id"
  push_alerts ||--o{ push_deliveries : "alert_key"
```

Many tables refer to a user without a foreign key. Deleting an account therefore needs the explicit list in `supabase/functions/_shared/accountDeletion.ts`; add a new user table there.

## Tables

"Client access" is what a signed-in user (own), staff with the right role (staff) or everyone may do through the API. The server can do everything. `↓` means newest first. ¹ State after migration `20261223130000_close_client_writes.sql`.

### Accounts and access

| Table | What it holds | Key | Links to | Client access | Other indexes |
|---|---|---|---|---|---|
| `profiles` | One row per user: name, account country and currency, onboarding state, achievement profit. Country and profit columns are protected by triggers. | `id` | id → users cascade | own: read, write | `(created_at↓)` |
| `user_roles` | Staff roles. Regular users have no row. | `id` | granted_by → users, user_id → users cascade | own: read · staff: read, write | unique `(user_id, role)`; `(user_id, role)` |
| `role_permissions` | Which role holds which permission; read by `has_permission()`. | `role,permission` | — | staff: read, write | `(role)` |
| `user_bans` | Active and past suspensions. | `user_id` | banned_by → users, user_id → users cascade | own: read · staff: read, write | — |
| `user_ip_log` | Hashed addresses seen per user, for abuse review. | `user_id,ip_hash` | user_id → users cascade | staff: read | `(ip_hash, last_seen↓)`, `(user_id, last_seen↓)` |
| `user_signup_platform` | First platform per user, filled by triggers. | `user_id` | — | server only | — |
| `account_deletion_requests` | 30-day deletion requests. | `id` | user_id → users cascade | own: read · staff: read | unique `(user_id) WHERE (status = 'pending')`; `(scheduled_purge_at) WHERE (status = 'pending')` |
| `profile_onboarding_audit` | Log of onboarding changes. | `id` | — | staff: read | `(user_id, created_at↓)`, `(transition, created_at↓)` |

### Practice trading

Amounts are **account rupees**. `currency` only says how the account shows them. Profit is in `paper_trades.pnl`; `realized_pnl` is empty on old rows.

| Table | What it holds | Key | Links to | Client access | Other indexes |
|---|---|---|---|---|---|
| `portfolio_balance` | One cash pool per user (`market = stock`) for stocks, crypto and F&O. `locked_balance` is reserved by waiting orders, stock shorts and F&O margin; `pt_expected_lock` calculates it. A trigger refuses a crypto row. | `id` | user_id → users cascade | own: read¹ | unique `(user_id, market)` |
| `paper_positions` | Open stock and crypto positions with margin snapshot. | `id` | user_id → users cascade | own: read | `(symbol)`, `(user_id)` |
| `paper_trades` | Every fill, with charges and `pnl`. | `id` | user_id → users cascade | own: read | `(user_id, market, created_at↓)`, `(created_at↓)` |
| `limit_orders` | Waiting and finished stock orders, bracket legs and queued SIP sales (`order_kind`). | `id` | sip_holding_id → sip_holdings cascade | own: read | `(user_id, order_kind, status)`, `(user_id, status, created_at↓)`, `(status, timeout_at, expires_at) WHERE (status = ANY (ARRAY['pending', 'open']))`, `(bracket_group_id) WHERE (bracket_group_id IS NOT NULL)` +2 |
| `crypto_limit_orders` | Waiting and finished crypto orders. | `id` | — | own: read | `(user_id, status)`, `(bracket_group_id) WHERE (bracket_group_id IS NOT NULL)` |
| `crypto_pairs` | Tradable crypto pairs. | `symbol` | — | everyone: read | — |
| `order_execution_runs` | One row per run of the order job. | `id` | — | staff: read | `(started_at↓)` |
| `order_execution_events` | What each run did with each order. | `id` | run_id → order_execution_runs cascade | own: read | `(run_id, created_at↓)`, `(order_id, created_at↓)` |
| `idempotency_keys` | Keys that make a repeated request a no-op. | `scope,key` | — | server only | `(user_id, created_at↓)`, `(expires_at)` |
| `custom_margin_settings` | Margin settings of Pro and Elite users, Indian and US shares apart. | `user_id` | — | own: read | — |
| `custom_margin_audit` | Before and after of each margin change. | `id` | — | staff: read | — |

### SIP

| Table | What it holds | Key | Links to | Client access | Other indexes |
|---|---|---|---|---|---|
| `sip_plans` | Recurring practice investments with next run time. A trigger limits the count per plan. | `id` | — | own: read, write | `(next_run_at) WHERE (status = 'active')` |
| `sip_holdings` | Units held through SIPs. | `id` | — | own: read¹ | unique `(user_id, symbol)`, `(user_id, symbol, asset_type)`; `(symbol)` |
| `sip_transactions` | SIP buys and sales; `execution_key` stops a double run. | `id` | sip_id → sip_plans cascade | own: read | unique `(execution_key) WHERE (execution_key IS NOT NULL)` |
| `sip_sell_orders` | Old queue for SIP sales, empty. New sales use `limit_orders`. | `id` | — | own: read¹ | `(user_id, status)`, `(status, created_at)`, `(holding_id)` |

### F&O

`fno_*` tables are written only through version-checked server functions. The cash is in `portfolio_balance`.

| Table | What it holds | Key | Links to | Client access | Other indexes |
|---|---|---|---|---|---|
| `fno_paper_accounts` | F&O practice account: margin, positions (JSON) and `version`. `state.cash` is only a copy from the last F&O change; `net_cash` is what F&O added to the shared cash since the last F&O reset. | `user_id` | — | own: read | — |
| `fno_orders` | F&O limit, bracket and after-market orders. | `id` | — | own: read | `(user_id, created_at↓) WHERE (status = ANY (ARRAY['pending', 'open']))`, `(user_id, updated_at↓)`, `(user_id) WHERE (status = ANY (ARRAY['pending', 'open']))`, `(amo_status, release_at) WHERE (amo_status = 'parked')` |
| `gtt_orders` | Good-till-triggered orders, pairs share `group_id`. | `id` | — | own: read | `(status, instrument) WHERE (status = 'active'::gtt_status)`, `(user_id, created_at↓)` |
| `paper_fno_trades` | Closed F&O trades. | `id` | — | own: read | unique `(position_id)`; `(user_id, closed_at↓)` |
| `executions` | Individual fills, streamed to the app. | `execution_id` | order_id → fno_orders cascade | own: read | `(order_id, created_at)`, `(user_id, created_at↓)` |
| `fno_order_events` | Outbox for order pushes. | `event_key` | — | server only | `(created_at) WHERE (status = ANY (ARRAY['pending', 'sending']))` |
| `fno_order_worker_config` | Lease and switch of the order worker. | `id` | — | server only | — |
| `processed_executions` | Executions already handled. | `execution_id` | — | server only | — |
| `fno_instrument_specs` | Contract terms: lot size, strike step, expiry rule, review date. Edited in Admin → F&O. | `symbol` | — | staff: write · everyone: read | — |
| `fno_instruments` | Instruments found at a market data provider. | `source,symbol` | — | server only | — |
| `fno_latest_snapshots` | Latest option chain and futures snapshot. | `cache_key` | — | server only | — |
| `fno_snapshot_history` | Short history of snapshots. | `cache_key,fingerprint` | — | server only | `(cache_key, release_at↓)`, `(expires_at)` |
| `fno_ingestion_state` | Leases for snapshot reads. | `cache_key` | — | server only | — |
| `replay_datasets` | Stored days of real candles for replay. | `id` | — | server only | `(trading_date)`, `(underlying, trading_date↓)` |
| `replay_sessions` | Server replay sessions of older app versions. | `id` | user_id → profiles cascade | own: read | `(user_id, updated_at↓)`, `(user_id, dataset_id, updated_at↓)` |
| `trading_holidays` | Exchange holidays, the shared calendar. | `holiday_date,exchange` | — | staff: write · everyone: read | — |
| `special_sessions` | Days with their own hours: Muhurat trading, half days, commodity evenings. Edited in Admin → F&O. From migration `20261226100000`. | `segment,session_date` | — | staff: write · everyone: read | — |

### Plans and credits

| Table | What it holds | Key | Links to | Client access | Other indexes |
|---|---|---|---|---|---|
| `user_subscriptions` | The plan the app shows, website subscription ids and daily counters. | `id` | — | own: read, daily counters¹ | unique `(user_id)`; `(razorpay_subscription_id) WHERE (razorpay_subscription_id IS NOT NULL)`, `(is_test)` |
| `user_entitlements` | What the user is entitled to and why (`source`, `status`, `current_period_end`). Server decisions use this. | `id` | — | own: read | unique `(user_id)`; `(trial_ends_at) WHERE ((status = 'trial') AND (trial_reminder_sent_at IS NULL))` |
| `user_credit_balances` | The real credit balance: daily, monthly, bonus, topup. | `user_id` | — | own: read | unique `(user_id)` |
| `user_credits` | Old mirror of the balance. | `id` | — | own: read¹ | unique `(user_id)` |
| `credit_ledger` | Append-only list of every credit change, unique per user and key. | `id` | — | own: read · staff: read | unique `(user_id, idempotency_key)`; `(created_at↓) WHERE (source = 'daily_login_reward')`, `(user_id, created_at↓)`, `(source, created_at↓)` |
| `credit_refill_audit` | Refill log. | `id` | — | own: read · staff: read | `(user_id, created_at↓)` |
| `credit_reconciliation_failures` | Differences between ledger and balance. | `id` | — | staff: read | `(user_id, detected_at↓)` |
| `pricing_tiers` | Price groups. | `id` | — | staff: read, write · everyone: read | unique `(code)` |
| `country_pricing_map` | Country → currency and price group. | `country_code` | tier_code → pricing_tiers | staff: read, write · everyone: read | — |
| `plan_prices` | Displayed prices. The stores and `razorpayPolicy.ts` decide what is charged. | `id` | country_code → country_pricing_map | staff: read, write | unique `(plan_code, billing_period, country_code)`; `(country_code)`, `(plan_code, billing_period)` |
| `pricing_country_audit` | Country detection log. | `id` | user_id → users cascade | own: read · staff: read, write | `(user_id, created_at↓)`, `(mismatch, created_at↓) WHERE (mismatch = true)` |

### Payments

See [PAYMENT_DOCUMENTATION.md](PAYMENT_DOCUMENTATION.md). `purchases.amount` holds the **credits** of a store purchase, not money; use `paid_amount` or `admin_product_revenue_amount()`.

| Table | What it holds | Key | Links to | Client access | Other indexes |
|---|---|---|---|---|---|
| `purchases` | One row per purchase from any store, unique per token. | `id` | — | own: read | unique `(purchase_token)`; `(user_id)`, `(expiry_time) WHERE (expiry_time IS NOT NULL)`, `(order_id) WHERE (order_id IS NOT NULL)`, `(environment) WHERE (is_test = false)` +2 |
| `google_play_purchases` | Google purchase tokens with state and expiry. Website cycles share it as `razorpay:<sub>:<cycle>`. | `id` | — | own: read | unique `(purchase_token)` |
| `orphan_play_purchases` | Google purchases whose buyer was unknown at first. | `id` | — | staff: read | unique `(purchase_token)`; `(last_seen_at↓) WHERE (claimed_by IS NULL)` |
| `play_renewal_revenue` | One row per confirmed Google renewal order. | `id` | — | server only | unique `(order_id)` |
| `apple_purchases` | App Store transactions. | `id` | user_id → users cascade | own: read | unique `(transaction_id)`; `(user_id)`, `(original_transaction_id)` |
| `apple_subscriptions` | App Store subscriptions by original transaction. | `id` | user_id → users cascade | own: read | unique `(original_transaction_id)`; `(user_id)` |
| `billing_provider_events` | Inbox for webhook events, with retries. | `id` | — | server only | unique `(provider, provider_event_id) WHERE (provider_event_id IS NOT NULL)`; `(status, next_retry_at) WHERE (status = 'retry_pending')`, `(provider, provider_subscription_id, status)` |
| `purchase_fraud_log` | Refused or suspicious purchase attempts. | `id` | — | staff: read | — |
| `purchase_testers` | Accounts whose purchases count as tests. | `user_id` | — | staff: read, write | — |
| `promo_campaigns` | In-app offers with audience and dates. | `id` | — | own: read · staff: read, write | `(enabled, priority↓, created_at↓)` |

### AI

| Table | What it holds | Key | Links to | Client access | Other indexes |
|---|---|---|---|---|---|
| `ai_usage` | One row per AI call: model, tokens, cost, status. | `id` | — | own: read · staff: read | `(request_id)`, `(ip_hash, created_at↓)`, `(created_at↓)`, `(user_id, created_at↓)` +1 |
| `ai_daily_quotas` | Tokens used per user and day. | `user_id,day` | — | own: read | — |
| `ai_rate_limits` | Requests for rate limiting. | `id` | — | server only | `(scope, key, request_at↓)` |
| `ai_insights_cache` | Short-lived server cache of AI answers. | `id` | — | everyone: read | unique `(cache_key)`; `(cache_key)`, `(expires_at)` |
| `ai_analysis_jobs` | Analysis jobs and their results, one per user. | `id` | — | own: read, write | unique `(user_id, asset_key) WHERE (status = ANY (ARRAY['queued', 'processing']))`; `(asset_key, status, completed_at↓)`, `(user_id, asset_key, created_at↓)` |
| `ai_analysis_unlocks` | Record of a paid analysis. | `id` | job_id → ai_analysis_jobs cascade | own: read | unique `(user_id, job_id)`; `(user_id, asset_key)` |
| `strategy_definitions` | Saved backtest strategies. | `id` | — | own: read, write · everyone: read | unique `(user_id, name)`; `(user_id, updated_at↓)`, `(is_public, updated_at↓) WHERE (is_public = true)`, `(preset_id, preset_version) WHERE (preset_id IS NOT NULL)` |

### Tools and journal

| Table | What it holds | Key | Links to | Client access | Other indexes |
|---|---|---|---|---|---|
| `tool_closed_trades` | Closed trades prepared for the journal, filled by triggers. | `user_id,journal_key` | — | own: read | `(user_id, closed_at↓)` |
| `trade_journals` | Notes, tags, screenshots and AI review per trade. | `user_id,journal_key` | — | own: read, write | `(user_id, parent_trade_id)` |
| `journal_tags` | A user's own tags. | `user_id,name` | — | own: read, write | — |
| `market_breadth_snapshots` | Advance and decline counts. | `market,bucket_at` | — | everyone: read | — |
| `market_breadth_leases` | Lease so only one caller counts. | `market` | — | server only | — |

### Notifications

| Table | What it holds | Key | Links to | Client access | Other indexes |
|---|---|---|---|---|---|
| `notifications` | In-app notification list per user. | `id` | — | own: read, write | unique `(user_id, category, ((data ->> 'dedupe_key'))) WHERE (data ? 'dedupe_key')`; `(user_id, created_at↓)`, `(user_id, read)` |
| `broadcast_notifications` | Messages to everyone. | `id` | — | staff: read · everyone: read | unique `(category, ((data ->> 'dedupe_key'))) WHERE (data ? 'dedupe_key')`; `(created_at↓)` |
| `broadcast_notification_reads` | Who has read which broadcast. | `id` | broadcast_id → broadcast_notifications cascade | own: read, write | unique `(broadcast_id, user_id)`; `(user_id)` |
| `notification_preferences` | Switches and quiet hours per user. | `id` | — | own: read, write | unique `(user_id)` |
| `price_alerts` | Price alerts of an account, at most 50 active. New in `20261224180000`. | `id` | user_id → auth.users cascade | own: read, add, delete | see the migration |
| `device_tokens` | Push tokens per device. | `id` | — | own: read, write | unique `(user_id, token)`, `(token)`; `(user_id)`, `(token)` |
| `push_alerts` | One row per tracked push. | `alert_key` | — | staff: read | `(updated_at)` |
| `push_deliveries` | Result per device. | `id` | alert_key → push_alerts cascade | staff: read | unique `(alert_key, user_id, device_id)`; `(alert_key, device_id)`, `(created_at)` |
| `notification_job_runs` | Runs of the notification jobs. | `id` | — | staff: read | `(job, started_at↓)` |
| `notification_job_meta` | Names and descriptions of the jobs for the admin page. | `job_name` | — | staff: read, write | — |
| `notification_job_checkpoints` | Where a paged job stopped. | `job` | — | server only | — |
| `pending_push_notifications` | No longer used. | `id` | token_id → device_tokens cascade | server only | `(next_retry_at) WHERE (attempts < max_attempts)` |
| `promo_popups` | In-app popups. | `id` | — | staff: read, write · everyone: read | `(active, priority↓, created_at↓)` |

### Email

| Table | What it holds | Key | Links to | Client access | Other indexes |
|---|---|---|---|---|---|
| `email_dispatches` | One claim per email key, prevents duplicates. | `idempotency_key` | — | server only | `(recipient_email, first_attempt_at↓)` |
| `email_send_log` | Every attempt with status. | `id` | — | server only | unique `(message_id) WHERE (status = 'sent')`; `(created_at↓)`, `(recipient_email)`, `(message_id)` |
| `email_send_state` | Rate limit state of the queue. | `id` | — | server only | — |
| `email_unsubscribe_tokens` | Unsubscribe links. | `id` | — | server only | unique `(token)`, `(email)`; `(token)` |
| `suppressed_emails` | Addresses that must not be written to. | `id` | — | server only | unique `(email)`; `(email)` |

### Progress and rewards

Daily missions and daily XP caps belong to the retired daily rewards; installed older apps still write missions.

| Table | What it holds | Key | Links to | Client access | Other indexes |
|---|---|---|---|---|---|
| `user_levels` | XP and level. | `id` | — | own: read, write | unique `(user_id)`; `(level↓, xp↓)` |
| `user_achievements` | Unlocked achievements, written by `claim_achievement` only. | `id` | — | own: read | unique `(user_id, achievement_id)` |
| `user_streaks` | Login streak. | `id` | — | own: read | unique `(user_id)` |
| `user_milestones` | Milestones already announced. | `id` | user_id → users cascade | own: read | unique `(user_id, milestone_key)`; `(user_id)` |
| `user_tracking_counters` | Counters for achievements. | `user_id,key` | user_id → users cascade | own: read, write · staff: read, write | — |
| `cash_reward_claims` | Practice cash rewards claimed. | `id` | — | own: read | `(user_id, claimed_at↓)` |
| `daily_missions` | Daily missions of older apps. | `id` | — | own: read, write | unique `(user_id, mission_date, mission_id)`; `(user_id, mission_date)` |
| `user_daily_missions_state` | Unused, empty. | `user_id,mission_date,mission_id` | user_id → users cascade | own: read, write · staff: read, write | — |
| `daily_xp_caps` | Daily XP caps of older apps. | `id` | — | own: read | unique `(user_id, cap_date, action_type)` |

### Market data and content

| Table | What it holds | Key | Links to | Client access | Other indexes |
|---|---|---|---|---|---|
| `watchlist_stocks` | The stock list: symbol, Yahoo symbol, exchange, logo and fundamentals status. | `id` | — | everyone: read | unique `(symbol)`; `(logo_status, logo_checked_at)`, `(fundamentals_status, fundamentals_checked_at)`, `(yahoo_symbol)` |
| `user_watchlist` | First watchlist per user, also read by the alert jobs. The extra lists of Pro and Elite and the saved baskets are in `profiles.chart_ui_prefs` (`watchlists`, `baskets`). | `id` | — | own: read, write | unique `(user_id, symbol)`; `(user_id, sort_order)`, `(upper(btrim(symbol)), user_id)` |
| `stock_quotes_cache` | Cached quotes. | `cache_key` | — | server only | `(expires_at)` |
| `invalid_stock_fundamentals` | Fundamentals that failed a check. | `id` | — | staff: read | unique `(symbol)`; `(status, last_checked_at↓)`, `(detected_at↓)` |
| `stock_logo_domains` | Company website for logo search. | `id` | — | staff: read | unique `(symbol)`; `(domain)` |
| `stock_logo_fetch_logs` | Logo search log. | `id` | — | staff: read | `(symbol, created_at↓)` |
| `news_stories` | News articles. The news jobs are switched off. | `id` | source_id → news_sources set null | everyone: read | unique `(canonical_url)`, `(content_hash)`; `(published_at↓, id↓) WHERE (status = 'published')`, `(category, published_at↓) WHERE (status = 'published')`, `(expires_at)`, `(next_attempt_at) WHERE (status = 'pending')` +1 |
| `news_sources` | News feeds. | `id` | — | server only | unique `(feed_url)` |
| `news_config` | News settings. | `key` | — | server only | — |
| `seo_pages` | Search terms and pages for the website. | `id` | — | staff: read, write | unique `(slug)`; `(kind)`, `(symbol)`, `(indexable) WHERE (indexable = true)` |
| `contact_requests` | Contact form messages. | `id` | — | staff: read | `(created_at↓)` |

### Configuration and admin

| Table | What it holds | Key | Links to | Client access | Other indexes |
|---|---|---|---|---|---|
| `feature_flags` | Switches. `*_kill` stops a feature when on, `*_enabled` when off. `rollout_percentage` and `target_roles` are read by nothing. | `key` | updated_by → users | staff: read, write · everyone: read | — |
| `system_settings` | General server settings. | `key` | — | staff: read, write | — |
| `api_settings` | Provider addresses and keys, readable by super admins only. | `key` | — | staff: read, write | — |
| `ad_system_config` | Ad placement settings. | `id` | — | staff: write · everyone: read | — |
| `app_releases` | Releases for the update prompt, one active per platform. | `id` | — | staff: read, write · everyone: read | unique `(platform) WHERE active`; `(platform, build_number↓)` |
| `app_update_events` | Update prompt events. | `id` | — | staff: read · everyone: write | `(created_at↓)` |
| `user_update_dismissals` | Prompts a user closed. | `id` | — | own: read, write | unique `(user_id, build_number)` |
| `experiments` | A/B tests. No screen uses one yet. | `id` | — | staff: read · everyone: read | unique `(key)` |
| `experiment_variants` | Variants of a test. | `id` | experiment_id → experiments cascade | staff: read · everyone: read | unique `(experiment_id, key)`; `(experiment_id)` |
| `experiment_assignments` | Variant per user. | `id` | experiment_id → experiments cascade, variant_id → experiment_variants cascade | own: read · staff: read | unique `(experiment_id, user_id)`; `(user_id)`, `(variant_id)` |
| `experiment_events` | Exposure and result events. | `id` | experiment_id → experiments cascade, variant_id → experiment_variants cascade | staff: read | unique `(experiment_id, user_id, (((created_at AT TIME ZONE 'UTC'))::date)) WHERE (event_type = 'exposure')`; `(experiment_id, event_type)`, `(variant_id, event_type)` |
| `admin_audit_logs` | Append-only log of admin actions. | `id` | — | staff: read, write | `(actor_id, created_at↓)`, `(action, created_at↓)` |
| `admin_daily_stats` | Daily totals for the admin charts. | `day` | — | staff: read | — |
| `analytics_events` | Product analytics. | `id` | user_id → users set null | own: write · staff: read | `(occurred_at↓)`, `(user_id, occurred_at↓)`, `(event_name, occurred_at↓)`, `(session_id, occurred_at)` +2 |
| `abuse_events` | Suspicious behaviour, append-only. | `id` | — | staff: read | `(user_id, created_at↓)`, `(ip_hash, created_at↓)`, `(event_type, created_at↓)` |
| `abuse_reports` | Reports from users and checks. | `id` | — | own: read, write · staff: read, write | `(status, created_at↓)` |
## Columns

Columns per table, without `id`, `created_at` and `updated_at`. The exact types are in `src/integrations/supabase/types.ts`, which is generated from the live database; never edit it by hand. `?` means the column can be empty.

<details><summary>Accounts and access</summary>

- **profiles:** account_country?, account_country_locked_at?, achievement_profit_last_recalc?, age?, avatar_preset?, billing_country?, chart_ui_prefs, contact_number?, country?, current_achievement_profit, display_currency, email?, full_name?, gender?, highest_achievement_profit, last_ip_country?, minimal_personal_data_setup, notification_markets, notification_timezone, onboarding_completed, onboarding_completed_at?, preferred_language, region_chosen_at?, theme_preference, user_region
- **user_roles:** granted_at, granted_by?, role, user_id
- **role_permissions:** permission, role
- **user_bans:** auth_lockout_at?, auto_banned, ban_source, banned_at, banned_by?, detection_signals, expires_at?, reason?, user_id
- **user_ip_log:** country?, first_seen, hit_count, ip_hash, last_seen, ua_hash?, user_id
- **user_signup_platform:** first_seen_at, platform, user_id
- **account_deletion_requests:** cancel_reason?, cancelled_at?, cancelled_by?, completed_at?, email?, platform?, reason?, requested_at, scheduled_purge_at, status, user_id
- **profile_onboarding_audit:** account_country?, after_completed?, after_values?, before_completed?, before_values?, db_role, db_user, op, transition, user_id, user_region?, validation_result

</details>

<details><summary>Practice trading</summary>

- **portfolio_balance:** balance, currency, initial_balance, locked_balance, market, user_id
- **paper_positions:** borrowed_notional, collateral, currency, current_price, entry_price, margin_settings, market, quantity, side, symbol, total_buy_charges, unpledge_remaining, user_id
- **paper_trades:** charges, charges_breakdown, currency, market, mode, net_amount?, pnl?, price, quantity, realized_pnl?, side, symbol, total, user_id
- **limit_orders:** allow_market_fallback, avg_fill_price?, bracket_group_id?, cancelled_at?, cost_basis_inr?, executed_at?, executed_price?, expires_at?, filled_quantity, fx_rate_at_placement?, last_status_reason?, limit_price, locked_amount, margin_settings, metadata, order_category, order_kind, order_type, parent_order_id?, price_currency, quantity, remaining_quantity?, side, sip_holding_id?, status, stock_name, stop_loss_price?, symbol, target_price?, time_in_force, timeout_at?, user_id, yahoo_symbol?
- **crypto_limit_orders:** account_price_inr, bracket_group_id?, cancel_reason?, display_currency, expires_at, fill_price_usd?, filled_at?, limit_price_usd, locked_amount, margin_settings, order_category, pair, parent_order_id?, quantity, side, status, stop_loss_price_usd?, target_price_usd?, user_id
- **crypto_pairs:** base_asset, is_active, label, quote_asset, sort_order, symbol
- **order_execution_runs:** error?, error_count, failed_count, filled_count, finished_at?, force, indian_market_open, metadata, pending_count, skipped_count, source, started_at, status, triggered_count, us_market_open
- **order_execution_events:** current_price?, error?, limit_price?, market_open?, metadata, order_category?, order_id?, rpc_name?, rpc_result?, run_id?, side?, stage, symbol?, trigger_result?, user_id?, yahoo_symbol?
- **idempotency_keys:** completed_at?, expires_at, http_status?, key, request_hash?, response?, scope, status, user_id?
- **custom_margin_settings:** crypto_leverage, fno_margin_pct?, pledge_charge, stock_interest_pct, stock_leverage, unpledge_charge, us_stock_interest_pct², us_stock_leverage², user_id (² from `20261224170000`)
- **custom_margin_audit:** actor_id?, new_settings?, old_settings?, user_id

</details>

<details><summary>SIP</summary>

- **sip_plans:** asset_type, last_execution_at?, last_execution_status?, monthly_budget, next_run_at?, next_target_date?, original_sip_day?, remaining_budget, risk_level, sip_type, start_date, status, strategy?, symbol, user_id
- **sip_holdings:** asset_type, avg_price, symbol, total_invested, total_qty, user_id
- **sip_transactions:** action, executed_at, execution_key?, metadata, price, quantity, reason?, sip_id, status, symbol, total, user_id
- **sip_sell_orders:** asset_type, cancelled_at?, fill_price?, filled_at?, holding_id, last_attempt_at?, last_error?, limit_price, quantity, status, symbol, user_id

</details>

<details><summary>F&O</summary>

- **fno_paper_accounts:** initial_cash, net_cash, state, user_id, version
- **fno_orders:** amo_group_id?, amo_status?, avg_fill_price?, bracket_group_id?, cancel_reason?, cancelled_at?, executed_at?, executed_price?, expiry, filled_qty, instrument, is_amo, kind, limit_price?, locked_amount, lot_size, lots, metadata, option_type?, order_category, parent_order_id?, parked_session?, position_id?, release_at?, remaining_qty?, side, status, stop_loss_price?, strike?, target_price?, time_in_force, trading_day, user_id
- **gtt_orders:** expires_at, expiry, group_id, gtt_type, instrument, kind, last_reason?, limit_price?, lot_size, lots, option_type?, order_type, side, status, strike?, trigger_dir, trigger_price, triggered_at?, user_id
- **paper_fno_trades:** charges, closed_at, exit_prices, expiry, instrument, legs, opened_at?, position_id, realized, reason, settle_spot?, strategy_name?, user_id
- **executions:** execution_id, order_id, price, qty, snapshot_json?, user_id
- **fno_order_events:** attempts, claim_token?, claimed_at?, completed_at?, event, event_key, last_error?, status, user_id
- **fno_order_worker_config:** callback_url?, cursor_user_id?, lease_token?, lease_until?
- **processed_executions:** execution_id
- **fno_instrument_specs:** contract_months, effective_from?, exchange, expiry_weekday, fallback_iv, is_active, iv_factor, kind, lot_size, name, notes?, review_due?, sort_order, source_retrieved_at?, source_url?, strike_step, symbol, tick_size, underlying_yahoo, updated_by?, weekly_expiry
- **fno_instruments:** category, discovered_at, enabled, metadata, name, source, symbol
- **fno_latest_snapshots:** cache_key, exchange_at, fingerprint, ingested_at, kind, payload, permission_evidence, release_at, source, symbol
- **fno_snapshot_history:** cache_key, exchange_at, expires_at, fingerprint, ingested_at, payload, permission_evidence, release_at
- **fno_ingestion_state:** attempts, cache_key, failures, last_duration_ms?, last_error?, last_success_at?, lease_until?, next_attempt_at, owner?, restricted, upstream_requests, writes
- **replay_datasets:** available_after, bar_count?, interval_seconds?, min_plan, payload, permission_evidence, source, trading_date, underlying?, validated_at, version
- **replay_sessions:** contract_id, cursor, dataset_id, initial_cash, speed, state, timeframe, user_id, version
- **trading_holidays:** exchange, holiday_date, is_full_day, name, updated_by?
- **special_sessions:** closes, created_at, name, opens, segment (`IN`, `FNO`, `MCX`, `US`), session_date, updated_by?

</details>

<details><summary>Plans and credits</summary>

- **user_subscriptions:** billing_cycle_end?, billing_cycle_start?, bonus_credits, bonus_credits_expiry?, daily_backtest_count, daily_credits, daily_credits_reset_at, daily_credits_used, daily_insight_count, daily_reward_streak, daily_us_insight_count, environment, is_test, last_daily_claim?, monthly_credits, monthly_credits_used, plan, platform?, purchased_credits, razorpay_customer_id?, razorpay_subscription_id?, razorpay_subscription_status?, subscription_cancel_at_cycle_end, user_id
- **user_entitlements:** current_period_end?, current_period_start?, last_credit_allocation_period?, plan, product_id?, purchase_token?, source, status, trial_ends_at?, trial_reminder_sent_at?, user_id
- **user_credit_balances:** bonus_credits, bonus_expires_at?, daily_credit_date?, daily_credits, monthly_credits, monthly_period_key?, topup_credits, user_id
- **user_credits:** credits, user_id
- **credit_ledger:** balance_after, bucket, delta, idempotency_key, kind, metadata, reference_id?, request_hash?, source, user_id
- **credit_refill_audit:** billing_cycle_end?, billing_cycle_start?, monthly_credits_after?, monthly_credits_before?, new_month_key, plan?, previous_month_key?, reason, user_id
- **credit_reconciliation_failures:** balance_total, detected_at, diff, ledger_total, metadata, user_id
- **pricing_tiers:** code, description?, name, rank
- **country_pricing_map:** country_code, country_name, currency_code, currency_symbol, tier_code
- **plan_prices:** active, amount, billing_period, country_code, currency_code, plan_code, play_product_id?
- **pricing_country_audit:** account_country?, billing_country?, ip_country?, mismatch, notes?, payment_country?, resolved_country?, resolved_tier?, source?, user_id?

</details>

<details><summary>Payments</summary>

- **purchases:** amount?, environment, expiry_time?, is_test, order_id?, paid_amount?, platform?, product_id, purchase_time, purchase_token, purchase_type, quantity, raw_provider_response?, raw_response, status, type, user_id, verified_server_side
- **google_play_purchases:** acknowledged, consumed, consumed_at?, environment, expires_at?, finalized_at?, is_test, order_id?, paid_amount?, platform, product_id, product_type, purchase_state, purchase_token, purchase_type, quantity, raw_provider_response?, raw_response, user_id, verified_at?, verified_server_side
- **orphan_play_purchases:** claimed_at?, claimed_by?, currency_code?, estimated_amount?, expiry_time?, first_seen_at, last_seen_at, notification_type?, order_id?, play_state?, product_id, product_type, purchase_time?, purchase_token, raw, region_code?
- **play_renewal_revenue:** amount, currency, date_source, environment, is_test, order_id, product_id, provider_evidence, purchase_time, user_id
- **apple_purchases:** credits_added, environment?, expires_at?, original_transaction_id?, product_id, product_type, purchase_state, purchase_time, raw_response, transaction_id, user_id
- **apple_subscriptions:** auto_renew, environment?, expires_at?, last_transaction_id?, original_transaction_id, product_id, raw_response, status, user_id
- **billing_provider_events:** attempt_count, event_type, last_error?, last_error_category?, next_retry_at?, payload, processed_at?, provider, provider_event_id?, provider_payment_id?, provider_subscription_id?, received_at, status, user_id?
- **purchase_fraud_log:** details, product_id?, purchase_token?, reason, severity, user_id?
- **purchase_testers:** added_by?, note?, user_id
- **promo_campaigns:** badge?, body, created_by?, cta_label?, cta_url?, enabled, ends_at?, image_url?, priority, starts_at?, target_mode, target_plan, target_plans, target_region, target_user_ids, title

</details>

<details><summary>AI</summary>

- **ai_usage:** completion_tokens?, cost_estimate_usd?, country?, credits_cost?, error?, fingerprint_hash?, function_name, ip_hash?, latency_ms?, metadata, mode?, model?, prompt_tokens?, rate_limit_hit, replayed, request_id?, status, total_tokens?, ua_hash?, upstream_status?, user_id?
- **ai_daily_quotas:** day, requests, tokens_used, user_id
- **ai_rate_limits:** key, request_at, scope
- **ai_insights_cache:** cache_key, expires_at, pair, result, timeframe
- **ai_analysis_jobs:** asset_key, asset_type, completed_at?, data_timestamp?, display_symbol?, error?, expiration_reason?, expires_at?, failed_at?, generated_at?, market_session?, market_state?, notified_at?, progress, result?, started_at?, status, symbol, timeframe?, user_id, volatility_snapshot?
- **ai_analysis_unlocks:** asset_key, credits_charged, job_id, user_id
- **strategy_definitions:** definition, description, is_public, market, name, preset_id?, preset_version?, source, user_id

</details>

<details><summary>Tools and journal</summary>

- **tool_closed_trades:** closed_at, currency, details, entry_price?, exit_price?, initial_risk?, journal_key, market, opened_at?, quantity?, realized_pnl, source_trade_id, symbol, user_id
- **trade_journals:** ai_review?, journal_key, journal_key_type, note, parent_trade_id?, pattern_data_id?, pattern_id?, reflection, reviewed_at?, screenshot_path?, setup_label, tags, user_id
- **journal_tags:** name, user_id
- **market_breadth_snapshots:** advancers, bucket_at, cumulative_ad, decliners, details, expected, ingested_at, market, missing, net, session_date, source_at?, source_to?, unchanged
- **market_breadth_leases:** last_attempt_at?, lease_until, market, owner?

</details>

<details><summary>Notifications</summary>

- **notifications:** body, category, data?, read, title, user_id
- **broadcast_notifications:** body, category, data?, published, title
- **broadcast_notification_reads:** broadcast_id, read_at, user_id
- **notification_preferences:** ai_insights, announcements, breaking_news, daily_cap, daily_summary, education, limit_filled, major_price_moves, market_close, market_insights, market_open, market_schedule_preferences, notification_schedules, notifications_enabled, portfolio_updates, price_alerts, quiet_hours_end, quiet_hours_start, selected_notification_markets, sip_updates, stop_loss_hit, take_profit_hit, top_gainers_frequency, top_losers_frequency, user_id, user_timezone, watchlist_alerts
- **device_tokens:** device_info?, last_seen_at, platform, token, user_id
- **push_alerts:** alert_key, attempts, category?, claim_token?, claimed_at?, completed_at?, last_error?, stats?, status
- **push_deliveries:** alert_key, attempt_count, device_id, last_error?, provider_message_id?, sent_at?, status, user_id
- **notification_job_runs:** completed_at?, details?, devices_found, error?, failed, job, notifications_queued, recipients_found, records_examined, records_processed, sent, started_at, status, suppressed
- **notification_job_meta:** category, description?, job_name, label
- **notification_job_checkpoints:** cursor_at?, job
- **pending_push_notifications:** attempts, body, data, last_error?, max_attempts, next_retry_at, title, token_id
- **promo_popups:** active, audience, body?, created_by?, cta_text, cta_url, ends_at?, frequency, image_url?, n_opens, priority, starts_at?, title

</details>

<details><summary>Email</summary>

- **email_dispatches:** attempts, first_attempt_at, idempotency_key, last_error?, lease_until?, owner_token?, payload_hash, provider_message_id?, recipient_email, sent_at?, status, template_name
- **email_send_log:** error_message?, message_id?, metadata?, recipient_email, status, template_name
- **email_send_state:** auth_email_ttl_minutes, batch_size, retry_after_until?, send_delay_ms, transactional_email_ttl_minutes
- **email_unsubscribe_tokens:** email, token, used_at?
- **suppressed_emails:** email, metadata?, reason

</details>

<details><summary>Progress and rewards</summary>

- **user_levels:** level, tag, user_id, xp
- **user_achievements:** achievement_id, unlocked_at, user_id
- **user_streaks:** current_streak, last_login_date, longest_streak, user_id
- **user_milestones:** achieved_at, milestone_key, user_id, value_inr
- **user_tracking_counters:** key, user_id, value
- **cash_reward_claims:** amount, claimed_at, user_id
- **daily_missions:** completed, completed_at?, description, mission_date, mission_id, progress, target, title, user_id, xp_reward
- **user_daily_missions_state:** completed_at?, mission_date, mission_id, progress, target, user_id
- **daily_xp_caps:** action_type, cap_date, count, user_id

</details>

<details><summary>Market data and content</summary>

- **watchlist_stocks:** company_domain?, dividend_yield?, eps?, fundamentals_checked_at?, fundamentals_source_symbol?, fundamentals_status, is_active, logo_checked_at?, logo_path?, logo_source?, logo_source_url?, logo_status, logo_url?, market_cap?, name, pe_ratio?, revenue?, search_keywords, stock_type, symbol, yahoo_symbol
- **user_watchlist:** added_at, sort_order, symbol, user_id
- **stock_quotes_cache:** cache_key, expires_at, payload
- **invalid_stock_fundamentals:** attempted_symbols, detected_at, last_checked_at, last_error?, missing_fields, retry_count, status, stock_name?, symbol, yahoo_symbol?
- **stock_logo_domains:** company_name?, domain, last_resolved_at, logo_source_url?, source, symbol
- **stock_logo_fetch_logs:** attempt_count, company_name?, domain?, failure_reason?, metadata, source_used, status, symbol
- **news_stories:** attempts, canonical_url, category, content_hash, expires_at, freshness_class, image_credit?, image_license?, image_url?, last_error?, next_attempt_at, original_excerpt?, original_title, published_at, related_symbols, source_id?, source_name, source_url, status, summary?, title?, title_hash
- **news_sources:** default_category, enabled, feed_url, max_items_per_run, name
- **news_config:** key, value
- **seo_pages:** changefreq, description, indexable, kind, last_generated_at?, metadata, priority, slug, symbol?, title
- **contact_requests:** company?, email, ip_hash?, message, name, request_type, source?, user_agent?

</details>

<details><summary>Configuration and admin</summary>

- **feature_flags:** category, description?, enabled, is_internal, is_kill_switch, key, name, rollout_percentage, target_roles, updated_by?, value
- **system_settings:** key, value
- **api_settings:** category, description?, is_secret, key, updated_by?, value?
- **ad_system_config:** config, updated_by?, version
- **app_releases:** activation_date, active, build_number, force_update, minimum_supported_build, platform, release_notes?, store_url?, update_type, version
- **app_update_events:** client_build?, client_version?, event, latest_build?, metadata?, platform?, update_type?, user_id?
- **user_update_dismissals:** build_number, dismissed_at, user_id
- **experiments:** created_by?, description?, end_at?, hypothesis?, key, name, primary_metric?, start_at?, status, traffic_percentage
- **experiment_variants:** experiment_id, is_control, key, name, payload, weight
- **experiment_assignments:** assigned_at, experiment_id, user_id, variant_id
- **experiment_events:** event_type, experiment_id, metadata, metric_key?, user_id, value, variant_id
- **admin_audit_logs:** action, actor_id?, ip_address?, metadata, target_id?, target_type?
- **admin_daily_stats:** computed_at, dau, day, events, new_users, returning_users, reward_claimers, reward_claims, sessions, traders, trades
- **analytics_events:** app_version?, duration_ms?, event_name, occurred_at, path?, platform?, properties, referrer?, session_id, user_id?
- **abuse_events:** country?, event_type, fingerprint_hash?, function_name?, ip_hash?, metadata, severity, ua_hash?, user_id?
- **abuse_reports:** category, context, reason, reporter_id?, resolution_notes?, resolved_at?, resolved_by?, status, target_user_id?

</details>

## Functions the app calls directly

Called with `supabase.rpc()` from `src/`. All need a signed-in user and act on that user only.

| Area | Functions |
|---|---|
| Account | `ensure_my_account`, `complete_minimal_account_setup`, `request_account_deletion`, `cancel_my_account_deletion`, `my_account_deletion_request`, `check_my_ban_status`, `current_user_roles` |
| Practice cash | `pt_ensure_balance`, `pt_resync_locked_balance`, `pt_claim_cash_reward` |
| Orders | `place_limit_buy_order`, `place_limit_sell_order`, `cancel_limit_order`, `expire_limit_order`, `reschedule_limit_order`, `modify_sl_tp`, `record_limit_order_currency`, `pt_crypto_cancel_order` |
| SIP | `preview_sip_fifo_sell`, `queue_sip_sell_order` |
| Margin | `save_custom_margin` |
| Progress | `award_xp`, `check_in_streak`, `claim_achievement`, `recalc_achievement_profit` |
| AI jobs | `ai_analysis_start_job`, `ai_analysis_complete_job`, `ai_analysis_fail_job`, `ai_analysis_release_job`, `ai_analysis_latest` |
| Plan | `sync_expired_google_play_entitlement` (ends a lapsed plan, never extends one) |
| Devices, tests | `register_device_token`, `detach_device_token`, `assign_experiment_variant`, `record_experiment_event` |
| Admin pages | the `admin_*` functions, each with `assert_permission()` or `is_admin()` inside; see [ADMIN_AUDIT.md](ADMIN_AUDIT.md) |

Limit orders are the one trade that is placed straight in the database. The function checks cash, plan limits, onboarding and the pause switch itself.

## Server functions

| Purpose | Functions |
|---|---|
| Stock and crypto fills | `pt_market_buy_v2`, `pt_market_sell_v2`, `pt_crypto_*`, `fill_sip_sell_order`, `execute_sip_sell_order`, `sell_sip_units`, `execute_sip_allocation` |
| F&O | `fno_load_account` (account with the shared cash), `fno_commit_account`, `fno_commit_order_account` (compare `version`, write account, orders and trades together, add the change to the shared cash), `fno_order_candidates`, `fno_settlement_candidates`, `fno_claim_order_tick` |
| Credits | `ensure_credit_balance`, `consume_credits_v2`, `grant_credits_v2`, `record_ledger_entry`, `renew_monthly_credits_for_all`, `reverse_topup_purchase` |
| Payments | `process_google_play_payment` (also website purchases), `mark_google_play_entitlement_state`, `process_apple_payment`, `sync_apple_subscription_state`, `claim_billing_events`, `record_orphan_play_purchase`, `claim_orphan_play_purchase` |
| Plans | `effective_paid_plan`, `current_plan_id` (returns `basic`/`pro`/`elite`), `can_cloud_sync`, `expire_lapsed_plans`, `expire_overdue_subscriptions` |
| Access | `has_role`, `is_admin`, `has_permission`, `assert_permission`, `is_user_banned`, `not_banned` |
| Reserved cash | `pt_expected_lock` (waiting orders, stock shorts and F&O margin of one user) |
| Moving device data | `migrate_local_trading_data` |

**Credits are spent in this order:** daily, monthly, bonus, topup.

## Triggers

| Trigger function | Tables | Effect |
|---|---|---|
| `block_banned_account_mutation` | 35 tables | A suspended account cannot change anything |
| `protect_subscription_sensitive_fields` | `user_subscriptions` | Only the server changes plan, period and provider fields |
| `protect_account_country`, `protect_achievement_profit_columns`, `enforce_onboarding_profile_completeness` | `profiles` | Country is fixed once set; profit is server-only; setup must be complete |
| `credit_ledger_immutable`, `prevent_audit_mutation`, `abuse_events_immutable` | logs | No later change |
| `sync_user_credits_to_balance`, `sync_user_subscriptions_bonus_to_balance` | old credit mirrors | Copy changes to the real balance |
| `tools_snapshot_order_margin` | order tables | Freezes the margin settings in the order |
| `portfolio_balance_reject_crypto` | `portfolio_balance` | One cash pool |
| `enforce_sip_plan_limit` | `sip_plans` | Plan limits |
| `capture_paper_journal_trade`, `capture_fno_journal_trade` | trades | Fill `tool_closed_trades` |
| `trg_recalc_achievement_on_trade`, `detect_rapid_trades` | `paper_trades` | Profit for achievements, abuse signal |
| `capture_play_renewal_revenue`, `auto_claim_orphan_play_purchase`, `tag_tester_purchase` | purchases | Renewal income, lost purchases, test purchases |
| `fno_order_schedule_changed`, `gtt_schedule_changed`, `crypto_sip_schedule_changed` | orders, SIPs | Switch the minute jobs on and off |
| `gtt_validate` | `gtt_orders` | Rules for GTT orders |
| `app_releases_single_active` | `app_releases` | One active release per platform |
| `set_user_signup_platform` | analytics, devices | First platform per user |

## Scheduled jobs

`pg_cron` in UTC (India time is 5:30 ahead). Jobs that call a function send `x-cron-secret` through `pg_net`. `pg_net` stops listening after 5 seconds unless the call names `timeout_milliseconds`, so a "timeout" in its log does not mean that the job failed; look at the job's own records. Migration `20261224150000` sets 55 seconds for all jobs (live on the own project). Name the time in every new job.

This is the full list, as on Lovable Cloud. What runs on the own project today: [Two backends](ARCHITECTURE.md#two-backends). `arm_crypto_sip_dispatch()` copies the command of `sip-india-execution`; while that job is missing, creating or changing a crypto SIP fails.

| Job | Schedule | Does |
|---|---|---|
| `execute-limit-orders-hourly-24x7` | every 5 min | function `execute-limit-orders` |
| `fno-check-orders`, `gtt-eval` | each minute, `3-10 * * 1-5`, only while needed; own project `3-18`, after the NSE close only for commodities | F&O orders and GTTs |
| `watch-prices` | every minute, calls the function only while an alert or a crypto order is active; added by `20261224180000` | price alerts, crypto orders |
| `amo-release` | 03:42, 03:50 weekdays | after-market orders |
| `fno-settle-expiries-close`, `-catchup` | 10:20, 03:50 weekdays | F&O expiry |
| `fno-replay-ingest-daily` | 10:35 weekdays | replay data |
| `sip-india-execution` | every 10 min, `3-10`, weekdays | function `sip-cron` |
| `sip-us-execution` | every 10 min, `13-21`, weekdays | function `sip-cron` |
| `sip-crypto-due` | moves to the next due date | function `sip-cron` |
| `refresh-paper-position-prices-daily` | 02:30 | stored position prices |
| `process-billing-events-every-5min` | every 5 min | webhook inbox |
| `retry-pending-purchases-every-15min` | every 15 min | Google purchases to confirm |
| `reconcile-play-subscriptions-hourly` | :07 | Google subscriptions |
| `reconcile-razorpay-subscriptions-hourly` | :23 | website subscriptions |
| `reconcile-apple-subscriptions-hourly` | :37, added by `20261223100000` | App Store subscriptions |
| `expire-lapsed-plans-hourly` | :15 | ends lapsed plans |
| `expire-overdue-subscriptions-daily` | 00:00 | same, daily pass |
| `renew-monthly-subscription-credits` | 18:40 | monthly credits |
| `allocate-daily-subscription-credits` | 18:35 | daily credits |
| `notify-education-daily` | 13:00 | learning tip |
| `notify-market-sessions-weekday-window` | every 5 min, `3-22`, weekdays | session reminders |
| `notify-milestones-nightly` | 11:30 | milestones |
| `notify-plan-expiry-daily` | 03:30 | plan reminder |
| `notify-portfolio-movers-hourly`, `notify-watchlist-movers-hourly` | :15, :45 in market hours | price moves |
| `purge-account-deletions-daily` | 03:20 | account deletion |
| `rollup-admin-daily-stats-hourly`, `-nightly` | :25, 18:45 | admin charts |
| `backfill-stock-fundamentals-weekly`, `validate-stock-fundamentals-weekly` | Mon 03:00, 02:30 | fundamentals |
| `fetch-stock-logos-daily-backfill` | 02:45 | logos |
| `seo-keyword-expansion-daily` | 03:30 | website search terms |
| `cleanup-*`, `delete-expired-notifications` (11 jobs) | daily, rate limits hourly | old logs and caches |
| `news-ingest`, `news-cleanup` | switched off | news |

## Status values

| Column | Values |
|---|---|
| `app_role` (type) | super_admin, admin, moderator, support, analyst |
| `user_subscriptions.plan`, `user_entitlements.plan` | starter (Free), starter_plus (Basic), trader (Pro), pro (Elite) |
| `user_entitlements.status` | active, trial, grace, on_hold, paused, cancelled, expired, revoked |
| `user_entitlements.source` | free, google_play, apple_app_store, razorpay, admin_grant, legacy |
| `limit_orders.status` | pending, open, triggered, executing, partially_filled, filled, cancelled, rejected, failed |
| `crypto_limit_orders.status` | pending, filled, cancelled, expired, failed |
| `fno_orders.status` / `amo_status` | pending, open, partially_filled, filled, cancelled, rejected / parked, released, rejected, expired, cancelled |
| `gtt_status` (type) | active, triggered, cancelled, expired, rejected |
| `credit_ledger.bucket` / `kind` | daily, monthly, bonus, topup, mixed / grant, consume, refund, adjust, rollback |
| `billing_provider_events.status` | received, processing, processed, retry_pending, failed_permanent |
| `purchases.platform` | playstore, appstore, razorpay, stripe (unused) |
| `email_dispatches.status` | sending, sent, failed, unknown, suppressed, needs_review |

The plan keys are historical: the database key `pro` is the **Elite** plan and `trader` is **Pro**. Use `src/lib/planNames.ts` and never show a key to a user.

## Storage and live updates

- **Buckets:** `stock-logos` (public), `seo-cache` and `journal-screenshots` (private, one folder per user).
- **Live updates** (`supabase_realtime`): paper_positions, paper_trades, sip_plans, sip_holdings, sip_transactions, sip_sell_orders, fno_orders, executions, notifications, broadcast_notifications, feature_flags, ad_system_config, app_releases, user_bans.
- **Extensions:** pg_cron, pg_net, pgmq (email queues), pgcrypto, supabase_vault, uuid-ossp, pg_stat_statements.

## Migrations

There are two folders:

| Folder | Files | Use |
|---|---|---|
| `drizzle/migrations` | 47, up to `0045` | Applied by the Lovable agent. Two files start with `0011`; both are applied, do not rename them. |
| `supabase/migrations` | 347 | Main history. Lovable Cloud is at `20261007082807`. |

**State on 2026-12-24,** in the order in which the files belong:

| File | Purpose | Own project |
|---|---|---|
| `20261126120000_fno_tiered_cadence` | F&O refresh speed per plan | yes |
| `20261215120000_pt_market_v2_product` | `pt_market_buy_v2`, `pt_market_sell_v2`. **Needed before `paper-trade` is deployed,** otherwise every stock trade fails | yes |
| `20261215140000_drop_daily_rewards` | Removes daily rewards. **Deletes data.** Skip it until old app versions are retired and the owner agrees. It also leaves a scheduled job and an XP function that use what it removes | no |
| `20261215150000_remove_daily_grant_in_ensure_balance` | No daily credits | yes |
| `20261215170000`, `20261215190000` | Move device data after an upgrade. Replaced by `20261223150000` | yes |
| `20261216100000_ai_gateway_failover_settings` | AI gateway settings | yes |
| `20261222235320_lock_privileged_functions` | Revokes rights on server functions | yes |
| `20261223100000_payment_state_repairs` | Plans, refunds, renewals, webhook inbox, Apple job. Before the payment functions | yes |
| `20261223110000_admin_repairs` | Roles, totals, audit log, user list. Before the admin functions and the app | yes |
| `20261223120000_trading_repairs` | Order end, renamed symbols, profit, GTT, pause switch. Before the order job | yes |
| `20261223130000_close_client_writes` | Money tables become server-only, AI analyses per user | yes |
| `20261223140000_achievement_markets` | US and Indian achievements | yes |
| `20261223150000_device_ledger_sync` | Correct cash when device data moves | yes |
| `20261224120000_order_and_sip_jobs` | Schedules the limit order and SIP jobs for the project it runs in. **Applying it switches them on**: waiting orders past their end are cancelled and overdue SIPs buy once at the current price. Deploy `sip-cron` first | yes |
| `20261224121000_fno_shared_cash` | One cash for stocks, crypto and F&O; removes `fno_sync_portfolio_balance`. Own project only: it stops on Lovable Cloud. Before the five F&O functions `fno-paper`, `fno-check-orders`, `fno-settle-expiries`, `gtt-eval` and `amo-release` | yes |
| `20261224130000_short_cover_cash` | Closing a short costs its loss and the charges, not the price of the shares; only an intraday sale opens a short; limit sales count owned shares only. Own project only: it stops on Lovable Cloud | yes |
| `20261224140000_reserved_cash_and_short_pnl` | SIP purchases leave reserved cash alone; leaderboards, admin user page and milestones count shorts the right way round. Both backends | yes |
| `20261224150000_job_http_timeout` | Scheduled calls wait up to 55 seconds. Changes only the text of the jobs. Both backends | yes |
| `20261224160000_commodity_hours_and_fno_jobs` | Commodity orders and GTTs are checked until 23:30 IST; adds the jobs for after-market orders and expiry settlement. **Applying it switches the jobs on.** After the functions `fno-check-orders`, `gtt-eval`, `amo-release`, `fno-settle-expiries` | yes, own project |
| `20261224170000_margin_per_market` | Own margin settings for US shares; only the values sent are saved. Before the new app. Both backends | yes, own project |
| `20261224180000_price_alerts_and_notices` | Table `price_alerts`, inbox text of filled orders, switch `market_notices_enabled`, jobs `watch-prices` and `notify-plan-expiry`. **Applying it switches the jobs on.** After the functions `send-push`, `watch-prices`, `notify-plan-expiry` | yes, own project |
| `20261224190000_watchlist_and_portfolio_notices` | Optional: jobs for big moves in the watchlist and the practice portfolio, three times on a weekday. After `send-push` and the two functions | **no** |
| `20261225100000_fno_closing_times` | The two minute jobs for F&O orders and GTTs run until the new closing times: 15:45 IST for NSE and BSE, 23:55 for MCX in winter. Own project. After the functions `fno-check-orders` and `gtt-eval` | yes, own project (25 December 2026) |
| `20261226100000_special_sessions` | Table `special_sessions`; NSE holidays 2027 as announced (Muharram on 16 June); the F&O order and GTT jobs also run during a special session. Sends nothing. Functions work with and without it | yes, own project (26 December 2026) |
| `20261226110000_market_messages_on` | New default times for market messages, F&O added to the markets of a user, job `notify-market-sessions`, switch `market_notices_enabled` on. **Applying it switches the messages on.** After the Firebase secret, after switching the same job off on Lovable Cloud, after `20261226100000`, `send-push` and `notify-market-sessions` (both deployed). `notify-market-sessions` also needs `verify_jwt = false` in `supabase/config.toml` and one more deploy: the job sends only `x-cron-secret`, and the gateway answers 401 otherwise | **no** |
| `20261226120000_google_play_checks` | Jobs that ask Google again about unconfirmed purchases (every 15 minutes) and follow renewals, pauses and ends of Google Play plans (every hour). **Applying it switches both on.** Own project only, Lovable Cloud has them. After the secret `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | yes, own project (26 December 2026) |

Some versions have another number in the own project, because they were applied by hand. Three migrations of 4 December 2026 exist **only there** and have no file: `pt_short_sell_and_cover`, `pt_market_buy_covers_short_first` and `unify_fno_cash_with_portfolio_balance` (it also changed balances once, so never run it again). Read them with `select statements from supabase_migrations.schema_migrations where version like '202612042%'`.

The six `20261223*` files can be run twice without harm and stop with an error if a function they patch looks different from what they expect. They were tested on throwaway Postgres databases built from the live definitions, then applied to the own project on 24 December 2026 after a rehearsal that was rolled back.

**Database tests.** `src/test/db/` runs the live definitions and a migration on an empty Postgres 17 that is deleted afterwards. It is skipped in a normal `npm test`, because its two packages are not part of the project. To run it, install them in any other folder and name that folder:

```bash
npm install --prefix /path/to/folder embedded-postgres@17 pg@8
THROWAWAY_PG_DIR=/path/to/folder npx vitest run src/test/db
```

`fnoSharedCash.test.ts` covers the shared F&O cash. `marginAndJobs.test.ts` covers margin per market and the commodity hours, `notices.test.ts` price alerts, inbox texts and their jobs. `marketMessages.test.ts` special sessions and the switch-on of the market messages. `practiceMoney.test.ts` covers shorts, reserved cash, leaderboards and job timeouts, and compares a few hundred random orders on the server with the same orders on the device. `fnoLiveDefinitions.sql` and `practiceMoneyLiveDefinitions.sql` are copies of the live tables and functions that touch the cash, without data. Take new copies before you test a later change.

**Writing a migration:** new file in `supabase/migrations`, safe to run twice, policies and rights included, no data change without approval, then update this file. More steps: [docs/05-migration-runbook.md](05-migration-runbook.md).

## Dependencies to know before a change

- `src/integrations/supabase/types.ts` is generated; new columns are missing there until it is generated again.
- The app reads `user_subscriptions`; the server decides with `user_entitlements`. Payment code writes both.
- `google_play_purchases` is shared by Google and the website. A query for Google only needs `purchase_token not like 'razorpay:%'`.
- `watchlist_stocks` decides the exchange and market of a symbol. A renamed symbol also needs `_shared/market/symbols.ts`.
- `fno_instrument_specs` and `trading_holidays` override the constants in the code, in the app and on the server.
- Deleting an account keeps `ai_usage`, `email_send_log`, the credit ledger and billing records on purpose. `apple_purchases` rows disappear with the account.
- `VITE_FNO_SUPABASE_URL` can point to a project that serves F&O market data only; its functions then run with `FNO_STORELESS`. Today it is the own project.
- `fno_order_worker_config.callback_url` holds the address of `fno-check-orders` in the **same** project. `gtt_sync_eval_schedule()` derives the address of `gtt-eval` from it. After a copy of the database this row must be changed, otherwise the copy keeps calling the old project. `email_queue_wake()` and `email_queue_dispatch()` still contain the Lovable address.
