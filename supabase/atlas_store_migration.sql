-- ATLAS global Credits store. Independent of legacy per-guild SQLite balances.
-- Review prerequisites: atlas_users_notifications_migration.sql and atlas_account_subscriptions_migration.sql.
create extension if not exists pgcrypto;

create table if not exists public.atlas_store_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null check (length(name) between 1 and 100),
  description text not null default '',
  sort_order integer not null default 0,
  is_visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Catalog products are cosmetic inventory only. Subscription rewards are handled by codes.
create table if not exists public.atlas_store_products (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.atlas_store_categories(id) on delete set null,
  slug text not null unique,
  name text not null check (length(name) between 1 and 120),
  description text not null default '',
  kind text not null default 'cosmetic' check (kind = 'cosmetic'),
  slot text not null check (slot ~ '^[a-z][a-z0-9_-]{0,39}$'),
  price_credits bigint not null default 0 check (price_credits >= 0),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  is_visible boolean not null default true,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Discord IDs deliberately have no FK to atlas_discord_users: bot members may earn/redeem credits
-- before ever signing into the website. The legacy guild-local economy remains separate.
create table if not exists public.atlas_store_wallets (
  discord_id text primary key check (discord_id ~ '^[0-9]{5,30}$'),
  balance bigint not null default 0 check (balance >= 0),
  last_daily_at timestamptz,
  last_work_at timestamptz,
  updated_at timestamptz not null default now()
);
create table if not exists public.atlas_store_ledger (
  id uuid primary key default gen_random_uuid(),
  discord_id text not null check (discord_id ~ '^[0-9]{5,30}$'),
  delta bigint not null check (delta <> 0),
  balance_after bigint not null check (balance_after >= 0),
  reason text not null,
  reference_id text,
  idempotency_key text not null,
  created_at timestamptz not null default now(),
  unique (discord_id, idempotency_key)
);
create table if not exists public.atlas_store_inventory (
  id uuid primary key default gen_random_uuid(),
  discord_id text not null check (discord_id ~ '^[0-9]{5,30}$'),
  product_id uuid not null references public.atlas_store_products(id),
  acquired_at timestamptz not null default now(),
  source text not null,
  unique (discord_id, product_id)
);
create table if not exists public.atlas_store_equipped (
  discord_id text not null check (discord_id ~ '^[0-9]{5,30}$'),
  slot text not null check (slot ~ '^[a-z][a-z0-9_-]{0,39}$'),
  product_id uuid references public.atlas_store_products(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (discord_id, slot)
);
create table if not exists public.atlas_store_profiles (
  discord_id text primary key check (discord_id ~ '^[0-9]{5,30}$'),
  bio text not null default '' check (length(bio) <= 240),
  updated_at timestamptz not null default now()
);

create table if not exists public.atlas_store_codes (
  id uuid primary key default gen_random_uuid(),
  code_hash text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  code_hint text not null check (length(code_hint) between 1 and 8),
  reward_type text not null check (reward_type in ('credits','product','subscription')),
  credits bigint,
  product_id uuid references public.atlas_store_products(id),
  plan_key text references public.atlas_subscription_plans(plan_key),
  duration_days integer,
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  max_uses integer not null default 1 check (max_uses between 1 and 10000),
  redeemed_count integer not null default 0 check (redeemed_count >= 0 and redeemed_count <= max_uses),
  is_active boolean not null default true,
  created_by text,
  created_at timestamptz not null default now(),
  check (valid_until is null or valid_until > valid_from),
  check ((reward_type='credits' and credits>0 and product_id is null and plan_key is null and duration_days is null) or
         (reward_type='product' and product_id is not null and credits is null and plan_key is null and duration_days is null) or
         (reward_type='subscription' and plan_key is not null and duration_days between 1 and 3650 and credits is null and product_id is null))
);
create table if not exists public.atlas_store_redemptions (
  code_id uuid not null references public.atlas_store_codes(id) on delete restrict,
  discord_id text not null check (discord_id ~ '^[0-9]{5,30}$'),
  user_id uuid references auth.users(id) on delete set null,
  redeemed_at timestamptz not null default now(),
  primary key (code_id, discord_id)
);
create table if not exists public.atlas_store_idempotency (
  discord_id text not null check (discord_id ~ '^[0-9]{5,30}$'),
  idempotency_key text not null,
  operation text not null,
  result jsonb not null,
  created_at timestamptz not null default now(),
  primary key (discord_id, idempotency_key, operation)
);
create table if not exists public.atlas_store_admin_audit (
  id uuid primary key default gen_random_uuid(),
  admin_id text not null,
  action text not null,
  target_type text not null,
  target_id text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists atlas_store_products_public_idx on public.atlas_store_products(is_visible,is_active,sort_order);
create index if not exists atlas_store_codes_redemption_idx on public.atlas_store_codes(code_hash) where is_active;
create index if not exists atlas_store_inventory_user_idx on public.atlas_store_inventory(discord_id,acquired_at desc);
create index if not exists atlas_store_ledger_user_idx on public.atlas_store_ledger(discord_id,created_at desc);
create index if not exists atlas_store_redemptions_user_idx on public.atlas_store_redemptions(discord_id,redeemed_at desc);

alter table public.atlas_store_categories enable row level security;
alter table public.atlas_store_products enable row level security;
alter table public.atlas_store_wallets enable row level security;
alter table public.atlas_store_ledger enable row level security;
alter table public.atlas_store_inventory enable row level security;
alter table public.atlas_store_equipped enable row level security;
alter table public.atlas_store_profiles enable row level security;
alter table public.atlas_store_codes enable row level security;
alter table public.atlas_store_redemptions enable row level security;
alter table public.atlas_store_idempotency enable row level security;
alter table public.atlas_store_admin_audit enable row level security;
revoke all on public.atlas_store_categories,public.atlas_store_products,public.atlas_store_wallets,public.atlas_store_ledger,public.atlas_store_inventory,public.atlas_store_equipped,public.atlas_store_profiles,public.atlas_store_codes,public.atlas_store_redemptions,public.atlas_store_idempotency,public.atlas_store_admin_audit from public,anon,authenticated;
grant select,insert,update,delete on public.atlas_store_categories,public.atlas_store_products,public.atlas_store_wallets,public.atlas_store_ledger,public.atlas_store_inventory,public.atlas_store_equipped,public.atlas_store_profiles,public.atlas_store_codes,public.atlas_store_redemptions,public.atlas_store_idempotency,public.atlas_store_admin_audit to service_role;

create or replace function public.atlas_store_purchase(p_discord_id text,p_product_id uuid,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare w public.atlas_store_wallets%rowtype; p public.atlas_store_products%rowtype; prior jsonb; result jsonb; next_balance bigint;
begin
 if p_discord_id is null or p_discord_id !~ '^[0-9]{5,30}$' or p_product_id is null or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$' then raise exception 'invalid_input' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_discord_id,0));
 select result into prior from public.atlas_store_idempotency where discord_id=p_discord_id and idempotency_key=p_idempotency_key and operation='purchase'; if found then return prior; end if;
 select * into p from public.atlas_store_products where id=p_product_id and is_active and is_visible and kind='cosmetic' for share; if not found then raise exception 'product_unavailable' using errcode='P0001'; end if;
 insert into public.atlas_store_wallets(discord_id,balance) values(p_discord_id,0) on conflict(discord_id) do nothing;
 select * into w from public.atlas_store_wallets where discord_id=p_discord_id for update;
 if exists(select 1 from public.atlas_store_inventory where discord_id=p_discord_id and product_id=p.id) then raise exception 'already_owned' using errcode='P0001'; end if;
 if w.balance<p.price_credits then raise exception 'insufficient_credits' using errcode='P0001'; end if;
 next_balance:=w.balance-p.price_credits; update public.atlas_store_wallets set balance=next_balance,updated_at=now() where discord_id=p_discord_id;
 if p.price_credits>0 then insert into public.atlas_store_ledger(discord_id,delta,balance_after,reason,reference_id,idempotency_key) values(p_discord_id,-p.price_credits,next_balance,'purchase',p.id::text,'purchase:'||p_idempotency_key); end if;
 insert into public.atlas_store_inventory(discord_id,product_id,source) values(p_discord_id,p.id,'purchase');
 result:=jsonb_build_object('product_id',p.id,'balance',next_balance,'owned',true);
 insert into public.atlas_store_idempotency values(p_discord_id,p_idempotency_key,'purchase',result,now()); return result;
end $$;

create or replace function public.atlas_store_equip(p_discord_id text,p_product_id uuid,p_slot text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare p public.atlas_store_products%rowtype;
begin
 if p_discord_id is null or p_discord_id !~ '^[0-9]{5,30}$' or p_slot is null or p_slot !~ '^[a-z][a-z0-9_-]{0,39}$' then raise exception 'invalid_input' using errcode='22023'; end if;
 if p_product_id is not null then
  select pr.* into p from public.atlas_store_products pr join public.atlas_store_inventory i on i.product_id=pr.id and i.discord_id=p_discord_id
  where pr.id=p_product_id and pr.slot=p_slot and pr.kind='cosmetic';
  if not found then raise exception 'not_owned_or_wrong_slot' using errcode='P0001'; end if;
 end if;
 insert into public.atlas_store_equipped(discord_id,slot,product_id,updated_at) values(p_discord_id,p_slot,p_product_id,now())
 on conflict(discord_id,slot) do update set product_id=excluded.product_id,updated_at=now();
 return jsonb_build_object('slot',p_slot,'product_id',p_product_id);
end $$;

create or replace function public.atlas_store_redeem(p_code_hash text,p_user_id uuid,p_discord_id text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare c public.atlas_store_codes%rowtype; bal bigint; substart timestamptz; subend timestamptz; active_plan text; prior boolean;
begin
 if p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$' or p_discord_id is null or p_discord_id !~ '^[0-9]{5,30}$' then raise exception 'invalid_input' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_discord_id,0));
 select * into c from public.atlas_store_codes where code_hash=p_code_hash for update;
 if not found or not c.is_active or c.redeemed_count>=c.max_uses or now()<c.valid_from or (c.valid_until is not null and now()>=c.valid_until) then raise exception 'code_invalid_or_used' using errcode='P0001'; end if;
 select exists(select 1 from public.atlas_store_redemptions where code_id=c.id and discord_id=p_discord_id) into prior;
 if prior then raise exception 'code_invalid_or_used' using errcode='P0001'; end if;
 if p_user_id is not null and not exists(select 1 from public.atlas_discord_users where user_id=p_user_id and discord_id=p_discord_id) then raise exception 'identity_mismatch' using errcode='42501'; end if;
 if c.reward_type='subscription' then
  if p_user_id is null then raise exception 'subscription_requires_website_account' using errcode='P0001'; end if;
  if not exists(select 1 from public.atlas_subscription_plans where plan_key=c.plan_key and scope='user' and is_active) then raise exception 'subscription_plan_unavailable' using errcode='P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,0));
  select case when status='active' and ends_at>now() then plan_key else null end,
         case when status='active' and ends_at>now() and plan_key=c.plan_key then ends_at else now() end
    into active_plan,substart from public.atlas_user_subscriptions where user_id=p_user_id for update;
  if active_plan is not null and active_plan<>c.plan_key then raise exception 'active_subscription_conflict' using errcode='P0001'; end if;
  substart:=coalesce(substart,now()); subend:=substart+make_interval(days=>c.duration_days);
  insert into public.atlas_user_subscriptions(user_id,plan_key,status,starts_at,ends_at,source,updated_at) values(p_user_id,c.plan_key,'active',substart,subend,'store_code',now())
  on conflict(user_id) do update set plan_key=excluded.plan_key,status='active',starts_at=excluded.starts_at,ends_at=excluded.ends_at,source='store_code',updated_at=now();
 elsif c.reward_type='credits' then
  insert into public.atlas_store_wallets(discord_id,balance) values(p_discord_id,c.credits) on conflict(discord_id) do update set balance=atlas_store_wallets.balance+c.credits,updated_at=now() returning balance into bal;
  insert into public.atlas_store_ledger(discord_id,delta,balance_after,reason,reference_id,idempotency_key) values(p_discord_id,c.credits,bal,'code',c.id::text,'code:'||c.id||':'||p_discord_id);
 else
  insert into public.atlas_store_inventory(discord_id,product_id,source) values(p_discord_id,c.product_id,'code');
 end if;
 insert into public.atlas_store_redemptions(code_id,discord_id,user_id) values(c.id,p_discord_id,p_user_id);
 update public.atlas_store_codes set redeemed_count=redeemed_count+1 where id=c.id;
 return jsonb_build_object('type',c.reward_type,'credits_balance',bal,'product_id',c.product_id,'plan_key',c.plan_key,'starts_at',substart,'ends_at',subend);
end $$;

-- Rewards are server-determined and atomically limited: daily once per rolling 24h, work once per 30m.
create or replace function public.atlas_store_earn(p_discord_id text,p_reason text,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $$
declare w public.atlas_store_wallets%rowtype; prior jsonb; b bigint; reward bigint; cooldown_seconds integer; last_claim timestamptz; result jsonb;
begin
 if p_discord_id is null or p_discord_id !~ '^[0-9]{5,30}$' or p_reason is null or p_reason not in ('daily','work') or p_idempotency_key is null or p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$' then raise exception 'invalid_input' using errcode='22023'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_discord_id,0));
 select result into prior from public.atlas_store_idempotency where discord_id=p_discord_id and idempotency_key=p_idempotency_key and operation=p_reason; if found then return prior; end if;
 insert into public.atlas_store_wallets(discord_id,balance) values(p_discord_id,0) on conflict(discord_id) do nothing;
 select * into w from public.atlas_store_wallets where discord_id=p_discord_id for update;
 if p_reason='daily' then last_claim:=w.last_daily_at; cooldown_seconds:=86400; reward:=150+floor(random()*151)::bigint;
 else last_claim:=w.last_work_at; cooldown_seconds:=1800; reward:=40+floor(random()*81)::bigint; end if;
 if last_claim is not null and last_claim>now()-make_interval(secs=>cooldown_seconds) then
  return jsonb_build_object('success',false,'claimed',false,'remaining_seconds',greatest(1,ceil(extract(epoch from (last_claim+make_interval(secs=>cooldown_seconds)-now())))::integer),'reason',p_reason);
 end if;
 b:=w.balance+reward;
 if p_reason='daily' then update public.atlas_store_wallets set balance=b,last_daily_at=now(),updated_at=now() where discord_id=p_discord_id;
 else update public.atlas_store_wallets set balance=b,last_work_at=now(),updated_at=now() where discord_id=p_discord_id; end if;
 insert into public.atlas_store_ledger(discord_id,delta,balance_after,reason,idempotency_key) values(p_discord_id,reward,b,p_reason,'earn:'||p_idempotency_key);
 result:=jsonb_build_object('success',true,'claimed',true,'balance',b,'earned',reward,'reason',p_reason);
 insert into public.atlas_store_idempotency values(p_discord_id,p_idempotency_key,p_reason,result,now()); return result;
end $$;

revoke all on function public.atlas_store_purchase(text,uuid,text),public.atlas_store_equip(text,uuid,text),public.atlas_store_redeem(text,uuid,text),public.atlas_store_earn(text,text,text) from public,anon,authenticated;
grant execute on function public.atlas_store_purchase(text,uuid,text),public.atlas_store_equip(text,uuid,text),public.atlas_store_redeem(text,uuid,text),public.atlas_store_earn(text,text,text) to service_role;
