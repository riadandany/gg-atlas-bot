-- ATLAS scoped plan entitlements + Discord poster ledger. Additive, rerunnable, no data deletion.
-- Apply manually in the Supabase SQL Editor; this file is not executed by the application.
-- The existing atlas_* subscription tables were inspected: no poster/user entitlement/post ledger tables exist.

-- Widen only the plan_key CHECK constraint(s) whose expression actually restricts atlas_subscription_plans.plan_key.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.atlas_subscription_plans'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%plan_key%'
      and pg_get_constraintdef(oid) ilike '%free%'
  loop
    execute format('alter table public.atlas_subscription_plans drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.atlas_subscription_plans
  add column if not exists scope text not null default 'guild',
  add column if not exists page_entitlements jsonb not null default '[]'::jsonb,
  add column if not exists feature_entitlements jsonb not null default '[]'::jsonb;

do $$ begin
  if not exists (select 1 from pg_constraint where conrelid='public.atlas_subscription_plans'::regclass and conname='atlas_subscription_plans_scope_check') then
    alter table public.atlas_subscription_plans add constraint atlas_subscription_plans_scope_check check (scope in ('guild','user'));
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.atlas_subscription_plans'::regclass and conname='atlas_subscription_plans_entitlements_array_check') then
    alter table public.atlas_subscription_plans add constraint atlas_subscription_plans_entitlements_array_check check (jsonb_typeof(page_entitlements)='array' and jsonb_typeof(feature_entitlements)='array');
  end if;
  if not exists (select 1 from pg_constraint where conrelid='public.atlas_subscription_plans'::regclass and conname='atlas_subscription_plans_plan_key_check') then
    alter table public.atlas_subscription_plans add constraint atlas_subscription_plans_plan_key_check check (plan_key ~ '^[a-z][a-z0-9_]{0,63}$');
  end if;
end $$;

-- Account subscriptions are global to the signed-in user, not tied to a Discord guild.
-- Keep this idempotent assignment here as well so rerunning Poster after account subscriptions
-- cannot silently revert the core plans to guild scope.
update public.atlas_subscription_plans set scope='user' where plan_key in ('free','pro','pro_max');
insert into public.atlas_subscription_plans (plan_key,name,price_cents,currency,billing_interval,is_active,scope,page_entitlements,feature_entitlements)
values ('poster','Poster',0,'USD','month',true,'user','[]'::jsonb,'[]'::jsonb)
on conflict (plan_key) do update set scope='user';

-- Event id is the durable replay key for webhook delivery retries across instances.
create table if not exists public.atlas_discord_post_events (
  event_id text primary key,
  event_type text not null check (event_type in ('create','delete','bulk_delete')),
  created_at timestamptz not null default now()
);

-- One ledger row per message. deleted_at keeps an auditable tombstone and makes repeated deletes harmless.
create table if not exists public.atlas_discord_posts (
  message_id text primary key,
  guild_id text not null,
  channel_id text not null,
  author_discord_id text not null,
  author_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint atlas_discord_posts_snowflakes check (message_id ~ '^[0-9]{17,20}$' and guild_id ~ '^[0-9]{17,20}$' and channel_id ~ '^[0-9]{17,20}$' and author_discord_id ~ '^[0-9]{17,20}$')
);
create index if not exists atlas_discord_posts_active_author_idx on public.atlas_discord_posts(author_user_id, created_at desc) where deleted_at is null;
create index if not exists atlas_discord_posts_active_discord_author_idx on public.atlas_discord_posts(author_discord_id) where deleted_at is null;

alter table public.atlas_discord_post_events enable row level security;
alter table public.atlas_discord_posts enable row level security;
revoke all on table public.atlas_discord_post_events, public.atlas_discord_posts from public, anon, authenticated;
grant select, insert, update, delete on table public.atlas_subscription_plans, public.atlas_discord_post_events, public.atlas_discord_posts to service_role;
