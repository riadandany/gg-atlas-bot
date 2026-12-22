-- ATLAS Supabase schema (safe to re-run; never drops user data)
-- Run in Supabase SQL Editor. Keep service_role in server-side environment only.
create extension if not exists pgcrypto;

create table if not exists public.site_settings (
  key text primary key check (length(key) between 1 and 80),
  value jsonb not null default '{}'::jsonb,
  is_public boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.features (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 100),
  description text not null default '' check (length(description) <= 500),
  icon text not null default 'sparkles',
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique check (length(username) between 3 and 100),
  password_hash text not null,
  role text not null default 'editor' check (role in ('owner','admin','editor','analyst')),
  permissions jsonb not null default '[]'::jsonb,
  must_change_password boolean not null default true,
  is_active boolean not null default true,
  last_login_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Additive compatibility for an older ATLAS admin table if one already exists.
alter table if exists public.admin_users add column if not exists username text;
alter table if exists public.admin_users add column if not exists password_hash text not null default '';
alter table if exists public.admin_users add column if not exists created_at timestamptz not null default now();
alter table if exists public.admin_users add column if not exists role text not null default 'editor';
alter table if exists public.admin_users add column if not exists permissions jsonb not null default '[]'::jsonb;
alter table if exists public.admin_users add column if not exists must_change_password boolean not null default true;
alter table if exists public.admin_users add column if not exists is_active boolean not null default true;
alter table if exists public.admin_users add column if not exists last_login_at timestamptz;
alter table if exists public.admin_users add column if not exists updated_at timestamptz not null default now();

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  actor_admin_id text,
  action text not null check (length(action) <= 100),
  target_type text check (length(target_type) <= 80),
  target_id text check (length(target_id) <= 120),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists features_active_sort_idx on public.features(is_active,sort_order);
create index if not exists audit_logs_created_idx on public.audit_logs(created_at desc);
create index if not exists admin_users_active_idx on public.admin_users(is_active,role);

create or replace function public.atlas_set_updated_at() returns trigger language plpgsql as $$
begin new.updated_at=now(); return new; end; $$;
drop trigger if exists site_settings_updated_at on public.site_settings;
create trigger site_settings_updated_at before update on public.site_settings for each row execute function public.atlas_set_updated_at();
drop trigger if exists features_updated_at on public.features;
create trigger features_updated_at before update on public.features for each row execute function public.atlas_set_updated_at();
drop trigger if exists admin_users_updated_at on public.admin_users;
create trigger admin_users_updated_at before update on public.admin_users for each row execute function public.atlas_set_updated_at();

alter table public.site_settings enable row level security;
alter table public.features enable row level security;
alter table public.admin_users enable row level security;
alter table public.audit_logs enable row level security;

drop policy if exists "ATLAS public settings read" on public.site_settings;
create policy "ATLAS public settings read" on public.site_settings for select to anon,authenticated using(is_public=true);
drop policy if exists "ATLAS active features read" on public.features;
create policy "ATLAS active features read" on public.features for select to anon,authenticated using(is_active=true);
-- No anon/authenticated writes or reads for admin accounts or audit history.
-- Trusted server routes validate signed admin sessions, then use server-only service_role.
-- No public INSERT/UPDATE/DELETE policies are created.

-- Explicit grants are required for PostgREST; RLS remains the row-level boundary.
grant usage on schema public to anon, authenticated, service_role;
grant select on table public.site_settings, public.features to anon, authenticated;
grant select, insert, update, delete
  on table public.site_settings, public.features, public.admin_users, public.audit_logs
  to service_role;
do $$
declare audit_sequence text;
begin
  audit_sequence := pg_get_serial_sequence('public.audit_logs', 'id');
  if audit_sequence is not null then
    execute format('grant usage, select on sequence %s to service_role', audit_sequence::regclass);
  end if;
end $$;

insert into public.site_settings(key,value,is_public) values
 ('brand_name',to_jsonb('ATLAS'::text),true),
 ('brand_description',to_jsonb('ATLAS Bot — رفيق سيرفرك الذكي.'::text),true),
 ('bot_invite_url',to_jsonb('https://discord.com/oauth2/authorize?client_id=1584606026991403131&permissions=8&integration_type=0&scope=bot'::text),true),
 ('discord_server_url',to_jsonb(''::text),true),
 ('hero_title',to_jsonb('عالمٌ أكثر تنظيمًا.'::text),true)
on conflict(key) do nothing;

-- The first owner is created lazily by the server from protected environment values.
-- Passwords are scrypt hashes only; never insert or commit a plaintext bootstrap password.
