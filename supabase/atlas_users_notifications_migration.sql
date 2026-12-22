-- ATLAS Discord account snapshots, access blocks and in-site notifications.
-- Additive and safe to re-run. Application access uses server-only service_role.
create table if not exists public.atlas_discord_users (
  user_id uuid primary key,
  discord_id text not null unique check (discord_id ~ '^[0-9]{5,30}$'),
  username text not null check (length(username) between 1 and 100),
  display_name text not null check (length(display_name) between 1 and 100),
  avatar_url text not null default '' check (length(avatar_url) <= 500),
  is_banned boolean not null default false,
  ban_reason text not null default '' check (length(ban_reason) <= 500),
  created_at timestamptz not null default now(),
  last_login_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.atlas_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.atlas_discord_users(user_id) on delete cascade,
  title text not null check (length(title) between 1 and 160),
  body_html text not null check (length(body_html) between 1 and 12000),
  created_by text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index if not exists atlas_discord_users_last_login_idx on public.atlas_discord_users(last_login_at desc);
create index if not exists atlas_discord_users_banned_idx on public.atlas_discord_users(is_banned) where is_banned;
create index if not exists atlas_notifications_user_created_idx on public.atlas_notifications(user_id, created_at desc);

create or replace function public.atlas_users_notifications_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end; $$;
drop trigger if exists atlas_discord_users_updated_at on public.atlas_discord_users;
create trigger atlas_discord_users_updated_at before update on public.atlas_discord_users for each row execute function public.atlas_users_notifications_updated_at();

alter table public.atlas_discord_users enable row level security;
alter table public.atlas_notifications enable row level security;
revoke all on table public.atlas_discord_users, public.atlas_notifications from public, anon, authenticated;
grant select, insert, update, delete on table public.atlas_discord_users, public.atlas_notifications to service_role;
