-- =====================================================================
-- Migration 3: Edge function abuse controls, rate limiting, telemetry
-- =====================================================================
-- Adds:
--   1. ai_rate_limits   sliding-window counters per (scope, key)
--   2. abuse_events     append-only log of suspicious events
--   3. ai_usage         enriched columns (request_id, ip_hash, fingerprint, etc.)
--   4. ai_daily_quotas  per-user daily token caps
--   5. RPCs: check_rate_limit, record_abuse_event, check_ai_daily_token_quota
-- =====================================================================

-- ---------- 1. Rate limit counters (sliding window) ----------
create table if not exists public.ai_rate_limits (
  id           bigserial primary key,
  scope        text   not null,        -- e.g. 'user:ai', 'ip:ai', 'user:burst'
  key          text   not null,        -- e.g. user_id::text or ip_hash
  request_at   timestamptz not null default now()
);

create index if not exists idx_ai_rate_limits_lookup
  on public.ai_rate_limits(scope, key, request_at desc);

alter table public.ai_rate_limits enable row level security;

create policy "service role manages ai_rate_limits"
  on public.ai_rate_limits for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

-- ---------- 2. Abuse events (append-only) ----------
create table if not exists public.abuse_events (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid,
  ip_hash          text,
  fingerprint_hash text,
  ua_hash          text,
  country          text,
  event_type       text not null,    -- 'rate_limit_hit', 'auth_fail', 'invalid_payload', 'token_cap_hit', 'suspicious_burst'
  severity         text not null default 'low' check (severity in ('low','medium','high','critical')),
  function_name    text,
  metadata         jsonb not null default '{}'::jsonb,
  created_at       timestamptz not null default now()
);

create index if not exists idx_abuse_events_user_time
  on public.abuse_events(user_id, created_at desc);
create index if not exists idx_abuse_events_ip_time
  on public.abuse_events(ip_hash, created_at desc);
create index if not exists idx_abuse_events_type_time
  on public.abuse_events(event_type, created_at desc);

alter table public.abuse_events enable row level security;

create policy "admins read abuse_events"
  on public.abuse_events for select
  to authenticated
  using (public.is_admin(auth.uid()));

create policy "service role manages abuse_events"
  on public.abuse_events for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

-- Immutable: no updates / deletes from anyone except via direct SQL (no policy = denied)
create or replace function public.abuse_events_immutable()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  raise exception 'abuse_events is append-only' using errcode = '42501';
end;
$$;

drop trigger if exists abuse_events_no_update on public.abuse_events;
create trigger abuse_events_no_update
  before update or delete on public.abuse_events
  for each row execute function public.abuse_events_immutable();

-- ---------- 3. Enrich ai_usage with telemetry columns ----------
alter table public.ai_usage
  add column if not exists request_id        uuid,
  add column if not exists ip_hash           text,
  add column if not exists fingerprint_hash  text,
  add column if not exists ua_hash           text,
  add column if not exists country           text,
  add column if not exists upstream_status   integer,
  add column if not exists rate_limit_hit    boolean not null default false,
  add column if not exists replayed          boolean not null default false,
  add column if not exists cost_estimate_usd numeric(12,6);

create index if not exists idx_ai_usage_request_id on public.ai_usage(request_id);
create index if not exists idx_ai_usage_ip_time    on public.ai_usage(ip_hash, created_at desc);

-- ---------- 4. Daily token quotas (per user, per day) ----------
create table if not exists public.ai_daily_quotas (
  user_id     uuid not null,
  day         date not null,        -- IST date (yyyy-mm-dd)
  tokens_used bigint not null default 0,
  requests    integer not null default 0,
  updated_at  timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.ai_daily_quotas enable row level security;

create policy "users read own ai_daily_quotas"
  on public.ai_daily_quotas for select
  to authenticated
  using (auth.uid() = user_id);

create policy "service role manages ai_daily_quotas"
  on public.ai_daily_quotas for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

-- ---------- 5. RPC: check_rate_limit ----------
-- Sliding window: counts requests in the last _window_seconds for (scope,key).
-- If under _max, inserts a row and returns allowed=true.
-- If at/over _max, returns allowed=false (no insert).
create or replace function public.check_rate_limit(
  _scope          text,
  _key            text,
  _max            integer,
  _window_seconds integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_cutoff timestamptz := now() - make_interval(secs => _window_seconds);
begin
  if _scope is null or _key is null or _max is null or _window_seconds is null then
    raise exception 'check_rate_limit: required argument is null' using errcode = '22004';
  end if;

  select count(*) into v_count
  from public.ai_rate_limits
  where scope = _scope
    and key = _key
    and request_at >= v_cutoff;

  if v_count >= _max then
    return jsonb_build_object(
      'allowed', false,
      'count', v_count,
      'limit', _max,
      'window_seconds', _window_seconds,
      'retry_after_seconds', _window_seconds
    );
  end if;

  insert into public.ai_rate_limits(scope, key) values (_scope, _key);

  return jsonb_build_object(
    'allowed', true,
    'count', v_count + 1,
    'limit', _max,
    'remaining', _max - (v_count + 1),
    'window_seconds', _window_seconds
  );
end;
$$;

revoke all on function public.check_rate_limit(text, text, integer, integer) from public;
grant execute on function public.check_rate_limit(text, text, integer, integer) to service_role;

-- ---------- 6. RPC: record_abuse_event ----------
create or replace function public.record_abuse_event(
  _user_id          uuid,
  _ip_hash          text,
  _fingerprint_hash text,
  _ua_hash          text,
  _country          text,
  _event_type       text,
  _severity         text,
  _function_name    text,
  _metadata         jsonb default '{}'::jsonb
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  insert into public.abuse_events(
    user_id, ip_hash, fingerprint_hash, ua_hash, country,
    event_type, severity, function_name, metadata
  ) values (
    _user_id, _ip_hash, _fingerprint_hash, _ua_hash, _country,
    _event_type, coalesce(_severity, 'low'), _function_name, coalesce(_metadata, '{}'::jsonb)
  )
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.record_abuse_event(uuid, text, text, text, text, text, text, text, jsonb) from public;
grant execute on function public.record_abuse_event(uuid, text, text, text, text, text, text, text, jsonb) to service_role;

-- ---------- 7. RPC: check_ai_daily_token_quota ----------
-- Atomically increments per-user daily token usage. Returns allowed=false if cap exceeded.
create or replace function public.check_ai_daily_token_quota(
  _user_id      uuid,
  _tokens       integer,
  _max_tokens   integer default 200000,   -- per day default cap
  _max_requests integer default 200
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_day date;
  v_row public.ai_daily_quotas%rowtype;
begin
  if _user_id is null then
    return jsonb_build_object('allowed', true, 'reason', 'anonymous');
  end if;

  -- IST day
  v_day := (now() at time zone 'Asia/Kolkata')::date;

  insert into public.ai_daily_quotas(user_id, day, tokens_used, requests)
  values (_user_id, v_day, 0, 0)
  on conflict (user_id, day) do nothing;

  select * into v_row
    from public.ai_daily_quotas
   where user_id = _user_id and day = v_day
   for update;

  if v_row.tokens_used + coalesce(_tokens, 0) > _max_tokens
     or v_row.requests + 1 > _max_requests then
    return jsonb_build_object(
      'allowed', false,
      'tokens_used', v_row.tokens_used,
      'requests', v_row.requests,
      'max_tokens', _max_tokens,
      'max_requests', _max_requests
    );
  end if;

  update public.ai_daily_quotas
     set tokens_used = tokens_used + coalesce(_tokens, 0),
         requests    = requests + 1,
         updated_at  = now()
   where user_id = _user_id and day = v_day;

  return jsonb_build_object(
    'allowed', true,
    'tokens_used', v_row.tokens_used + coalesce(_tokens, 0),
    'requests', v_row.requests + 1,
    'max_tokens', _max_tokens,
    'max_requests', _max_requests
  );
end;
$$;

revoke all on function public.check_ai_daily_token_quota(uuid, integer, integer, integer) from public;
grant execute on function public.check_ai_daily_token_quota(uuid, integer, integer, integer) to service_role;

-- ---------- 8. Cleanup helper for ai_rate_limits (older than 24h) ----------
create or replace function public.cleanup_ai_rate_limits()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer;
begin
  delete from public.ai_rate_limits
   where request_at < now() - interval '24 hours';
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.cleanup_ai_rate_limits() from public;
grant execute on function public.cleanup_ai_rate_limits() to service_role;

-- Schedule hourly cleanup (idempotent)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('cleanup-ai-rate-limits-hourly')
      where exists (select 1 from cron.job where jobname = 'cleanup-ai-rate-limits-hourly');
    perform cron.schedule(
      'cleanup-ai-rate-limits-hourly',
      '23 * * * *',
      $cron$ select public.cleanup_ai_rate_limits(); $cron$
    );
  end if;
exception when others then
  raise notice 'pg_cron schedule skipped: %', sqlerrm;
end $$;
