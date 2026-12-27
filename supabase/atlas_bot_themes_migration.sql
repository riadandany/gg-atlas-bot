create table if not exists public.atlas_bot_themes (
  id text primary key,
  name text not null default '',
  color text not null default '',
  hidden boolean not null default false,
  avatar text, banner text, avatar_hash text, banner_hash text,
  created_at timestamptz not null default now()
);
alter table public.atlas_bot_themes enable row level security;
grant select, insert, update, delete on public.atlas_bot_themes to service_role;
