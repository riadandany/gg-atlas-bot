-- ATLAS subscriptions (additive; safe to re-run; never drops existing objects/data).
-- Run manually in the Supabase SQL Editor for the project used by the application.
create extension if not exists pgcrypto;

create table if not exists public.atlas_subscription_plans (
  plan_key text primary key check (plan_key in ('free', 'pro', 'pro_max')),
  name text not null,
  price_cents integer not null check (price_cents >= 0),
  currency text not null default 'USD' check (currency = 'USD'),
  billing_interval text not null default 'month' check (billing_interval = 'month'),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.atlas_subscription_plans (plan_key, name, price_cents, currency, billing_interval, is_active)
values
  ('free', 'Free', 0, 'USD', 'month', true),
  ('pro', 'Pro', 500, 'USD', 'month', true),
  ('pro_max', 'Pro Max', 1000, 'USD', 'month', true)
on conflict (plan_key) do nothing;

create table if not exists public.atlas_subscription_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  code_hint text not null,
  code_ciphertext text,
  plan_key text not null references public.atlas_subscription_plans(plan_key),
  duration_days integer not null check (duration_days > 0),
  valid_from timestamptz not null,
  valid_until timestamptz not null,
  max_uses integer not null check (max_uses > 0),
  redeemed_count integer not null default 0 check (redeemed_count >= 0 and redeemed_count <= max_uses),
  is_active boolean not null default true,
  created_by text,
  created_at timestamptz not null default now(),
  constraint atlas_subscription_codes_valid_window check (valid_until > valid_from)
);

create table if not exists public.atlas_guild_subscriptions (
  guild_id text primary key,
  plan_key text not null references public.atlas_subscription_plans(plan_key),
  status text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  source text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.atlas_subscription_redemptions (
  id uuid primary key default gen_random_uuid(),
  code_id uuid not null references public.atlas_subscription_codes(id),
  guild_id text not null,
  redeemed_by uuid,
  plan_key text not null references public.atlas_subscription_plans(plan_key),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  constraint atlas_subscription_redemptions_code_guild_unique unique (code_id, guild_id)
);

alter table public.atlas_subscription_plans enable row level security;
alter table public.atlas_subscription_codes enable row level security;
alter table public.atlas_guild_subscriptions enable row level security;
alter table public.atlas_subscription_redemptions enable row level security;

-- Explicitly restrict direct table access to the trusted server role. RLS has no client policies.
revoke all on table public.atlas_subscription_plans, public.atlas_subscription_codes,
  public.atlas_guild_subscriptions, public.atlas_subscription_redemptions from public, anon, authenticated;
grant select, insert, update, delete on table public.atlas_subscription_plans,
  public.atlas_subscription_codes, public.atlas_guild_subscriptions,
  public.atlas_subscription_redemptions to service_role;

create or replace function public.atlas_redeem_subscription_code(
  p_code text,
  p_guild_id text,
  p_redeemed_by uuid
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_code_hash text;
  v_normalized_code text;
  v_crypto_schema text;
  v_code public.atlas_subscription_codes%rowtype;
  v_plan_active boolean;
  v_now timestamptz := now();
  v_start timestamptz;
  v_end timestamptz;
begin
  if p_code is null or p_guild_id is null or btrim(p_guild_id) = '' then
    raise exception 'Invalid redemption input' using errcode = '22023';
  end if;

  v_normalized_code := upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g'));
  if v_normalized_code = '' then
    raise exception 'Invalid redemption code' using errcode = '22023';
  end if;

  select ns.nspname into v_crypto_schema
    from pg_catalog.pg_extension ext
    join pg_catalog.pg_namespace ns on ns.oid = ext.extnamespace
    where ext.extname = 'pgcrypto';
  if v_crypto_schema is null then
    raise exception 'pgcrypto extension is not installed' using errcode = '55000';
  end if;
  execute format('select encode(%I.digest(convert_to($1, ''UTF8''), ''sha256''), ''hex'')', v_crypto_schema)
    into v_code_hash using v_normalized_code;

  select * into v_code
    from public.atlas_subscription_codes
    where code_hash = v_code_hash
    for update;
  if not found then
    raise exception 'Invalid redemption code' using errcode = 'P0001';
  end if;

  if not v_code.is_active or v_now < v_code.valid_from or v_now >= v_code.valid_until then
    raise exception 'Redemption code is inactive or outside its validity window' using errcode = 'P0001';
  end if;
  if v_code.redeemed_count >= v_code.max_uses then
    raise exception 'Redemption code has no uses remaining' using errcode = 'P0001';
  end if;

  select is_active into v_plan_active
    from public.atlas_subscription_plans
    where plan_key = v_code.plan_key;
  if not coalesce(v_plan_active, false) then
    raise exception 'Subscription plan is inactive' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.atlas_subscription_redemptions
    where code_id = v_code.id and guild_id = p_guild_id
  ) then
    raise exception 'Code has already been redeemed for this guild' using errcode = '23505';
  end if;

  v_start := v_now;
  select case
      when status = 'active' and ends_at > v_now and plan_key = v_code.plan_key then ends_at
      else v_now
    end
    into v_start
    from public.atlas_guild_subscriptions
    where guild_id = p_guild_id;
  v_start := coalesce(v_start, v_now);
  v_end := v_start + make_interval(days => v_code.duration_days);

  insert into public.atlas_subscription_redemptions
    (code_id, guild_id, redeemed_by, plan_key, starts_at, ends_at)
  values
    (v_code.id, p_guild_id, p_redeemed_by, v_code.plan_key, v_start, v_end);

  insert into public.atlas_guild_subscriptions
    (guild_id, plan_key, status, starts_at, ends_at, source, updated_at)
  values
    (p_guild_id, v_code.plan_key, 'active', v_start, v_end, 'code', v_now)
  on conflict (guild_id) do update set
    plan_key = excluded.plan_key,
    status = excluded.status,
    starts_at = excluded.starts_at,
    ends_at = excluded.ends_at,
    source = excluded.source,
    updated_at = excluded.updated_at;

  update public.atlas_subscription_codes
    set redeemed_count = redeemed_count + 1
    where id = v_code.id;

  return jsonb_build_object(
    'plan_key', v_code.plan_key,
    'guild_id', p_guild_id,
    'starts_at', v_start,
    'ends_at', v_end
  );
end;
$$;

revoke all on function public.atlas_redeem_subscription_code(text, text, uuid) from public, anon, authenticated;
grant execute on function public.atlas_redeem_subscription_code(text, text, uuid) to service_role;
